package ai.moss.companion;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.ColorSpace;
import android.graphics.Path;
import android.graphics.Point;
import android.graphics.Rect;
import android.hardware.HardwareBuffer;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.AlarmClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.Display;
import android.view.WindowManager;
import android.view.WindowMetrics;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import java.io.ByteArrayOutputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Voo · 小V V4.0 Native Android Phone Control Accessibility Engine (DSH Go / dsh-phone-control grade).
 *
 * Provides 7 core native operations:
 * 1. dumpUiTree()            - Structured UI hierarchy snapshot (up to 80 meaningful nodes + bounds cache)
 * 2. takeScreenSnapshot()    - Android 11+ (API 30+) zero-dialog takeScreenshot -> <=720px JPEG base64
 * 3. tap()                   - Pixel-accurate touch gesture by nodeId / textMatch / (x, y)
 * 4. swipe()                 - Directional or coordinate swipe gesture
 * 5. inputText()             - Clean ACTION_SET_TEXT into editable field (hard password redline)
 * 6. pressKey()              - Global navigation actions (back / home / recents / notifications)
 * 7. openApp()               - 30+ top Chinese & system app dictionary + launcher fuzzy matching
 *
 * MONOTONIC HARD SAFETY REDLINES (cannot be overridden by any prompt):
 * - Never click or input into password fields (node.isPassword() == true)
 * - Never trigger payment, transfer, account deletion, or device wipe keywords
 * - Instant emergency stop via static flag + Red "停" floating operator pill
 */
public class MossAccessibilityService extends AccessibilityService {

    public interface ActionCallback {
        void onResult(JSONObject result);
    }

    public static final String CODE_SAFETY_REDLINE = "SAFETY_REDLINE_BLOCKED";
    public static final String MSG_SAFETY_REDLINE =
        "触发安全红线：涉及支付/密码/转账/注销等敏感操作，已自动刹车并交还主人亲自确认。";

    public static final String CODE_EMERGENCY_STOPPED = "EMERGENCY_STOPPED";
    public static final String MSG_EMERGENCY_STOPPED =
        "已急停！控制权已交还主人，请点击继续或下达新指令。";

    public static final String CODE_NOT_CONNECTED = "ACCESSIBILITY_NOT_CONNECTED";
    public static final String MSG_NOT_CONNECTED =
        "小V 无障碍操控服务未开启，请先在系统无障碍设置中开启。";

    private static final int MAX_UI_NODES = 80;
    private static final int MAX_TRAVERSAL_DEPTH = 36;
    private static final int MAX_VISITED_NODES = 800;
    private static final int MAX_TEXT_SNIPPET = 120;
    private static final int SCREENSHOT_MAX_WIDTH = 720;
    private static final int SCREENSHOT_JPEG_QUALITY = 68;
    private static final long TAP_DURATION_MS = 55L;
    private static final int DEFAULT_SWIPE_DURATION_MS = 320;
    private static final long GESTURE_TIMEOUT_MS = 2800L;

    /**
     * MONOTONIC HARD SAFETY REDLINE KEYWORDS.
     * Matched against normalized (whitespace-stripped, lowercase) node text, contentDescription,
     * hint text, subtree text, and explicit tap textMatch.
     */
    private static final String[] HARD_REDLINE_KEYWORDS = new String[]{
        "确认支付",
        "立即付款",
        "指纹支付",
        "刷脸支付",
        "免密支付",
        "输入支付密码",
        "确认转账",
        "立即转账",
        "注销账号",
        "格式化",
        "恢复出厂"
    };

    /**
     * Built-in dictionary for top 30+ Chinese & system apps (each maps to ordered candidate packages).
     */
    private static final Map<String, String[]> APP_DICTIONARY = new LinkedHashMap<>();

    static {
        // Social & Communication
        registerApp(new String[]{"微信", "wechat", "weixin"}, new String[]{"com.tencent.mm"});
        registerApp(new String[]{"qq", "腾讯qq"}, new String[]{"com.tencent.mobileqq"});
        registerApp(new String[]{"企业微信", "wecom", "wxwork"}, new String[]{"com.tencent.wework"});
        registerApp(new String[]{"飞书", "feishu", "lark"}, new String[]{"com.ss.android.lark"});
        registerApp(new String[]{"钉钉", "dingtalk"}, new String[]{"com.alibaba.android.rimet"});
        registerApp(new String[]{"微博", "新浪微博", "weibo"}, new String[]{"com.sina.weibo"});

        // Local Life, Food & Travel
        registerApp(new String[]{"美团", "meituan"}, new String[]{"com.sankuai.meituan"});
        registerApp(new String[]{"饿了么", "eleme"}, new String[]{"me.ele"});
        registerApp(new String[]{"盒马", "盒马鲜生", "hema"}, new String[]{"com.wudaokou.hippo"});
        registerApp(new String[]{"高德地图", "高德", "amap"}, new String[]{"com.autonavi.minimap"});
        registerApp(new String[]{"百度地图", "baidu map", "baidumap"}, new String[]{"com.baidu.BaiduMap"});
        registerApp(new String[]{"滴滴", "滴滴出行", "didi"}, new String[]{"com.sdu.didi.psnger"});
        registerApp(new String[]{"携程", "携程旅行", "ctrip"}, new String[]{"ctrip.android.view"});
        registerApp(new String[]{"铁路12306", "12306", "中国铁路"}, new String[]{"com.MobileTicket"});

        // Content, Video, Music & Community
        registerApp(new String[]{"小红书", "xiaohongshu", "red"}, new String[]{"com.xingin.xhs"});
        registerApp(new String[]{"抖音", "douyin", "tiktok"}, new String[]{"com.ss.android.ugc.aweme"});
        registerApp(new String[]{"哔哩哔哩", "b站", "bilibili", "bili"}, new String[]{"tv.danmaku.bili"});
        registerApp(new String[]{"网易云音乐", "网易云", "cloudmusic"}, new String[]{"com.netease.cloudmusic"});
        registerApp(new String[]{"qq音乐", "qqmusic"}, new String[]{"com.tencent.qqmusic"});
        registerApp(new String[]{"知乎", "zhihu"}, new String[]{"com.zhihu.android"});
        registerApp(new String[]{"豆瓣", "douban"}, new String[]{"com.douban.frodo"});

        // E-commerce & Finance
        registerApp(new String[]{"淘宝", "taobao"}, new String[]{"com.taobao.taobao"});
        registerApp(new String[]{"京东", "jd", "jingdong"}, new String[]{"com.jingdong.app.mall"});
        registerApp(new String[]{"支付宝", "alipay"}, new String[]{"com.eg.android.AlipayGphone"});
        registerApp(new String[]{"拼多多", "pdd", "pinduoduo"}, new String[]{"com.xunmeng.pinduoduo"});

        // System Apps (multi-OEM package candidates; also backed by Intent & launcher fallbacks)
        registerApp(new String[]{"设置", "系统设置", "settings"}, new String[]{"com.android.settings"});
        registerApp(new String[]{"相机", "照相机", "camera"}, new String[]{
            "com.android.camera",
            "com.huawei.camera",
            "com.hihonor.camera",
            "com.oppo.camera",
            "com.oplus.camera",
            "com.vivo.camera",
            "com.sec.android.app.camera",
            "com.google.android.GoogleCamera"
        });
        registerApp(new String[]{"相册", "图库", "照片", "gallery", "photos"}, new String[]{
            "com.miui.gallery",
            "com.huawei.photos",
            "com.hihonor.photos",
            "com.coloros.gallery3d",
            "com.vivo.gallery",
            "com.sec.android.gallery3d",
            "com.google.android.apps.photos",
            "com.android.gallery3d"
        });
        registerApp(new String[]{"浏览器", "browser", "chrome"}, new String[]{
            "com.android.browser",
            "com.huawei.browser",
            "com.hihonor.browser",
            "com.heytap.browser",
            "com.vivo.browser",
            "com.sec.android.app.sbrowser",
            "com.android.chrome",
            "com.quark.browser",
            "com.UCMobile"
        });
        registerApp(new String[]{"备忘录", "笔记", "便签", "notes"}, new String[]{
            "com.miui.notes",
            "com.example.android.notepad",
            "com.huawei.notepad",
            "com.hihonor.notepad",
            "com.coloros.note",
            "com.vivo.notes",
            "com.samsung.android.app.notes"
        });
        registerApp(new String[]{"日历", "calendar"}, new String[]{
            "com.android.calendar",
            "com.miui.calendar",
            "com.huawei.calendar",
            "com.hihonor.calendar",
            "com.coloros.calendar",
            "com.bbk.calendar",
            "com.samsung.android.calendar",
            "com.google.android.calendar"
        });
        registerApp(new String[]{"时钟", "闹钟", "clock"}, new String[]{
            "com.android.deskclock",
            "com.huawei.deskclock",
            "com.hihonor.deskclock",
            "com.coloros.alarmclock",
            "com.vivo.clock",
            "com.sec.android.app.clockpackage",
            "com.google.android.deskclock"
        });
    }

    private static void registerApp(String[] aliases, String[] packages) {
        for (String alias : aliases) {
            APP_DICTIONARY.put(alias.toLowerCase(Locale.ROOT), packages);
        }
    }

    public static volatile MossAccessibilityService instance = null;
    public static volatile boolean emergencyStopped = false;

    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final AtomicInteger OPERATION_SEQ = new AtomicInteger(0);

    private final Map<Integer, Rect> lastNodeBounds = new ConcurrentHashMap<>();
    private final Map<Integer, String> lastNodeLabels = new ConcurrentHashMap<>();
    private final Set<Integer> lastPasswordNodeIds = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private ExecutorService imageExecutor;
    private volatile String lastKnownPackage = "";

    public static boolean isServiceConnected() {
        return instance != null;
    }

    public static MossAccessibilityService getInstance() {
        return instance;
    }

    public static boolean isEmergencyStopped() {
        return emergencyStopped;
    }

    public static void clearEmergencyStop() {
        emergencyStopped = false;
    }

    public static void triggerEmergencyStop() {
        triggerEmergencyStop(instance);
    }

    public static void triggerEmergencyStop(Context context) {
        emergencyStopped = true;
        OPERATION_SEQ.incrementAndGet();
        Context ctx = context != null ? context : instance;
        if (ctx != null) {
            MossFloatingPetService.hideOperatorOverlay(ctx);
        }
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
        emergencyStopped = false;
        ensureImageExecutor();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event != null && event.getPackageName() != null) {
            lastKnownPackage = event.getPackageName().toString();
        }
    }

    @Override
    public void onInterrupt() {
        // Required override; nothing to tear down
    }

    @Override
    public boolean onUnbind(Intent intent) {
        if (instance == this) {
            instance = null;
        }
        clearNodeCache();
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        if (instance == this) {
            instance = null;
        }
        clearNodeCache();
        if (imageExecutor != null) {
            try {
                imageExecutor.shutdownNow();
            } catch (Throwable ignored) {
                // Safe shutdown
            }
            imageExecutor = null;
        }
        super.onDestroy();
    }

    private void ensureImageExecutor() {
        if (imageExecutor == null || imageExecutor.isShutdown()) {
            imageExecutor = Executors.newSingleThreadExecutor(r -> {
                Thread t = new Thread(r, "moss-a11y-img");
                t.setDaemon(true);
                return t;
            });
        }
    }

    private void clearNodeCache() {
        lastNodeBounds.clear();
        lastNodeLabels.clear();
        lastPasswordNodeIds.clear();
    }

    /**
     * Resolves the foreground target application window, explicitly skipping our own
     * Floating Pet / Operator Stop Pill overlays (`ai.moss.companion`) and SystemUI!
     * Fixes empty/wrong UI trees on WeChat, Meituan, Quark, etc. while the stop pill is visible.
     */
    private AccessibilityNodeInfo resolveTargetAppRoot() {
        String selfPkg = getPackageName();
        AccessibilityNodeInfo fallbackOwnRoot = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            try {
                List<AccessibilityWindowInfo> windows = getWindows();
                if (windows != null && !windows.isEmpty()) {
                    AccessibilityNodeInfo bestAppRoot = null;
                    int bestLayer = -1;
                    for (AccessibilityWindowInfo win : windows) {
                        if (win == null) continue;
                        if (win.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) continue;
                        AccessibilityNodeInfo root = win.getRoot();
                        if (root == null) continue;
                        String pkg = root.getPackageName() != null ? root.getPackageName().toString() : "";
                        if ("com.android.systemui".equals(pkg)) {
                            safeRecycle(root);
                            continue;
                        }
                        if (selfPkg != null && selfPkg.equals(pkg)) {
                            if (fallbackOwnRoot == null) {
                                fallbackOwnRoot = root;
                            } else {
                                safeRecycle(root);
                            }
                            continue;
                        }
                        int layer = win.getLayer();
                        if (bestAppRoot == null || win.isActive() || layer > bestLayer) {
                            if (bestAppRoot != null) safeRecycle(bestAppRoot);
                            bestAppRoot = root;
                            bestLayer = layer;
                        } else {
                            safeRecycle(root);
                        }
                    }
                    if (bestAppRoot != null) {
                        if (fallbackOwnRoot != null) safeRecycle(fallbackOwnRoot);
                        return bestAppRoot;
                    }
                }
            } catch (Throwable ignored) {
                // Fall back to getRootInActiveWindow
            }
        }
        AccessibilityNodeInfo active = getRootInActiveWindow();
        if (active != null) {
            if (fallbackOwnRoot != null && fallbackOwnRoot != active) {
                safeRecycle(fallbackOwnRoot);
            }
            return active;
        }
        return fallbackOwnRoot;
    }

    // -------------------------------------------------------------------------
    // 1. dumpUiTree()
    // -------------------------------------------------------------------------

    public JSONObject dumpUiTree() {
        if (emergencyStopped) {
            return buildError(CODE_EMERGENCY_STOPPED, MSG_EMERGENCY_STOPPED);
        }
        AccessibilityNodeInfo root = resolveTargetAppRoot();
        if (root == null) {
            return buildError("NO_ACTIVE_WINDOW", "当前活跃窗口暂不可读取，请稍后重试。");
        }

        Point screen = getRealScreenSize();
        int screenW = screen.x;
        int screenH = screen.y;

        String pkgName = root.getPackageName() != null
            ? root.getPackageName().toString()
            : lastKnownPackage;

        Map<Integer, Rect> nextBounds = new HashMap<>();
        Map<Integer, String> nextLabels = new HashMap<>();
        Set<Integer> nextPasswords = new HashSet<>();
        JSONArray nodesArray = new JSONArray();
        int[] counters = new int[]{0, 0}; // [0]=collected, [1]=visited

        try {
            traverseUiTree(
                root,
                0,
                screenW,
                screenH,
                nodesArray,
                nextBounds,
                nextLabels,
                nextPasswords,
                counters
            );
        } finally {
            safeRecycle(root);
        }

        lastNodeBounds.clear();
        lastNodeBounds.putAll(nextBounds);
        lastNodeLabels.clear();
        lastNodeLabels.putAll(nextLabels);
        lastPasswordNodeIds.clear();
        lastPasswordNodeIds.addAll(nextPasswords);

        JSONObject res = new JSONObject();
        try {
            res.put("ok", true);
            res.put("packageName", pkgName != null ? pkgName : "");
            res.put("screenWidth", screenW);
            res.put("screenHeight", screenH);
            res.put("nodeCount", nodesArray.length());
            res.put("nodes", nodesArray);
        } catch (JSONException ignored) {
            // Safe
        }
        return res;
    }

    private void traverseUiTree(
        AccessibilityNodeInfo node,
        int depth,
        int screenW,
        int screenH,
        JSONArray out,
        Map<Integer, Rect> boundsMap,
        Map<Integer, String> labelsMap,
        Set<Integer> passwordIds,
        int[] counters
    ) {
        if (node == null || depth > MAX_TRAVERSAL_DEPTH
                || counters[0] >= MAX_UI_NODES || counters[1] >= MAX_VISITED_NODES) {
            return;
        }
        counters[1]++;

        if (!node.isVisibleToUser()) {
            return;
        }

        Rect rect = new Rect();
        node.getBoundsInScreen(rect);
        boolean validBounds = rect.width() > 0 && rect.height() > 0
            && rect.right > 0 && rect.bottom > 0
            && rect.left < screenW && rect.top < screenH;

        boolean isPassword = node.isPassword();
        String rawText = isPassword ? "" : cleanSnippet(charSeqToString(node.getText()));
        String rawDesc = cleanSnippet(charSeqToString(node.getContentDescription()));
        String hintText = "";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            hintText = cleanSnippet(charSeqToString(node.getHintText()));
        }

        boolean clickable = node.isClickable();
        boolean editable = node.isEditable();
        boolean scrollable = node.isScrollable();
        boolean checkable = node.isCheckable();

        boolean meaningful = validBounds && (
            !rawText.isEmpty()
                || !rawDesc.isEmpty()
                || clickable
                || editable
                || scrollable
                || checkable
        );

        if (meaningful && counters[0] < MAX_UI_NODES) {
            int nodeId = ++counters[0];
            String resId = extractShortResId(node.getViewIdResourceName());
            String cls = extractSimpleClassName(charSeqToString(node.getClassName()));

            // Clamp stored bounds inside screen dimensions
            Rect clamped = new Rect(
                Math.max(0, Math.min(screenW, rect.left)),
                Math.max(0, Math.min(screenH, rect.top)),
                Math.max(0, Math.min(screenW, rect.right)),
                Math.max(0, Math.min(screenH, rect.bottom))
            );

            boundsMap.put(nodeId, clamped);
            String combinedLabel = (rawText + " " + rawDesc + " " + hintText).trim();
            if (combinedLabel.isEmpty() && clickable) {
                combinedLabel = collectSubtreeText(node, 2);
            }
            labelsMap.put(nodeId, combinedLabel);
            if (isPassword) {
                passwordIds.add(nodeId);
            }

            try {
                JSONObject item = new JSONObject();
                item.put("id", nodeId);
                item.put("text", rawText);
                item.put("desc", rawDesc);
                item.put("resId", resId);
                item.put("cls", cls);
                item.put("clickable", clickable);
                item.put("editable", editable);
                item.put("scrollable", scrollable);
                if (isPassword) {
                    item.put("password", true);
                }
                JSONArray bArr = new JSONArray();
                bArr.put(clamped.left);
                bArr.put(clamped.top);
                bArr.put(clamped.right);
                bArr.put(clamped.bottom);
                item.put("bounds", bArr);
                out.put(item);
            } catch (JSONException ignored) {
                // Safe
            }
        }

        int childCount = node.getChildCount();
        for (int i = 0; i < childCount; i++) {
            if (counters[0] >= MAX_UI_NODES || counters[1] >= MAX_VISITED_NODES) {
                break;
            }
            AccessibilityNodeInfo child = null;
            try {
                child = node.getChild(i);
            } catch (Throwable ignored) {
                child = null;
            }
            if (child != null) {
                try {
                    traverseUiTree(
                        child,
                        depth + 1,
                        screenW,
                        screenH,
                        out,
                        boundsMap,
                        labelsMap,
                        passwordIds,
                        counters
                    );
                } finally {
                    safeRecycle(child);
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // 2. takeScreenSnapshot(Callback)
    // -------------------------------------------------------------------------

    public void takeScreenSnapshot(@NonNull final ActionCallback callback) {
        if (emergencyStopped) {
            callback.onResult(buildError(CODE_EMERGENCY_STOPPED, MSG_EMERGENCY_STOPPED));
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            callback.onResult(buildError("API_TOO_LOW", "需要 Android 11 及以上系统支持免弹窗截屏"));
            return;
        }
        takeScreenSnapshotApi30(callback);
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private void takeScreenSnapshotApi30(@NonNull final ActionCallback callback) {
        final int seq = OPERATION_SEQ.get();
        ensureImageExecutor();
        try {
            takeScreenshot(
                Display.DEFAULT_DISPLAY,
                getMainExecutor(),
                new TakeScreenshotCallback() {
                    @Override
                    public void onSuccess(@NonNull ScreenshotResult screenshot) {
                        if (emergencyStopped || OPERATION_SEQ.get() != seq) {
                            closeScreenshotBuffer(screenshot);
                            callback.onResult(buildError(CODE_EMERGENCY_STOPPED, MSG_EMERGENCY_STOPPED));
                            return;
                        }
                        imageExecutor.execute(() -> encodeScreenshotResult(screenshot, seq, callback));
                    }

                    @Override
                    public void onFailure(int errorCode) {
                        String msg;
                        if (errorCode == ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT) {
                            msg = "截屏频率过快，请间隔 1 秒后再试";
                        } else if (errorCode == ERROR_TAKE_SCREENSHOT_NO_ACCESSIBILITY_ACCESS) {
                            msg = "无障碍截屏权限未就绪，请重新开启无障碍服务";
                        } else {
                            msg = "截屏失败（可能当前为受保护的安全/密码页面），错误码：" + errorCode;
                        }
                        JSONObject err = buildError("SCREENSHOT_FAILED", msg);
                        try {
                            err.put("errorCode", errorCode);
                        } catch (JSONException ignored) {
                            // Safe
                        }
                        callback.onResult(err);
                    }
                }
            );
        } catch (Throwable t) {
            callback.onResult(buildError("SCREENSHOT_EXCEPTION", "截屏调用异常：" + t.getMessage()));
        }
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private void encodeScreenshotResult(
        @NonNull ScreenshotResult screenshot,
        int seq,
        @NonNull ActionCallback callback
    ) {
        HardwareBuffer buffer = null;
        Bitmap hwBitmap = null;
        Bitmap softBitmap = null;
        Bitmap scaledBitmap = null;
        try {
            buffer = screenshot.getHardwareBuffer();
            ColorSpace colorSpace = screenshot.getColorSpace();
            if (buffer == null) {
                callback.onResult(buildError("SCREENSHOT_EMPTY", "未获取到屏幕图像缓冲区"));
                return;
            }
            hwBitmap = Bitmap.wrapHardwareBuffer(buffer, colorSpace);
            if (hwBitmap == null) {
                callback.onResult(buildError("SCREENSHOT_DECODE_FAILED", "屏幕图像转换失败"));
                return;
            }
            softBitmap = hwBitmap.copy(Bitmap.Config.ARGB_8888, false);
            if (softBitmap == null) {
                callback.onResult(buildError("SCREENSHOT_COPY_FAILED", "屏幕位图拷贝失败"));
                return;
            }

            int origW = softBitmap.getWidth();
            int origH = softBitmap.getHeight();
            Bitmap encodeTarget = softBitmap;
            if (origW > SCREENSHOT_MAX_WIDTH) {
                int targetW = SCREENSHOT_MAX_WIDTH;
                int targetH = Math.max(1, Math.round(origH * ((float) targetW / (float) origW)));
                scaledBitmap = Bitmap.createScaledBitmap(softBitmap, targetW, targetH, true);
                encodeTarget = scaledBitmap;
            }

            if (emergencyStopped || OPERATION_SEQ.get() != seq) {
                callback.onResult(buildError(CODE_EMERGENCY_STOPPED, MSG_EMERGENCY_STOPPED));
                return;
            }

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            encodeTarget.compress(Bitmap.CompressFormat.JPEG, SCREENSHOT_JPEG_QUALITY, baos);
            byte[] jpegBytes = baos.toByteArray();
            String base64 = Base64.encodeToString(jpegBytes, Base64.NO_WRAP);

            Point screen = getRealScreenSize();
            JSONObject res = new JSONObject();
            res.put("ok", true);
            res.put("imageDataUrl", "data:image/jpeg;base64," + base64);
            res.put("width", encodeTarget.getWidth());
            res.put("height", encodeTarget.getHeight());
            res.put("screenWidth", screen.x);
            res.put("screenHeight", screen.y);
            res.put("sizeBytes", jpegBytes.length);
            callback.onResult(res);
        } catch (Throwable t) {
            callback.onResult(buildError("SCREENSHOT_ENCODE_ERROR", "截屏压缩失败：" + t.getMessage()));
        } finally {
            if (scaledBitmap != null && !scaledBitmap.isRecycled()) {
                scaledBitmap.recycle();
            }
            if (softBitmap != null && !softBitmap.isRecycled()) {
                softBitmap.recycle();
            }
            if (hwBitmap != null && !hwBitmap.isRecycled()) {
                hwBitmap.recycle();
            }
            if (buffer != null) {
                try {
                    buffer.close();
                } catch (Throwable ignored) {
                    // Safe close
                }
            }
        }
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private static void closeScreenshotBuffer(ScreenshotResult screenshot) {
        if (screenshot == null) {
            return;
        }
        try {
            HardwareBuffer buf = screenshot.getHardwareBuffer();
            if (buf != null) {
                buf.close();
            }
        } catch (Throwable ignored) {
            // Safe close
        }
    }

    // -------------------------------------------------------------------------
    // 3. tap(nodeId, textMatch, x, y)
    // -------------------------------------------------------------------------

    public void tap(
        Integer nodeId,
        String textMatch,
        Integer x,
        Integer y,
        @NonNull final ActionCallback callback
    ) {
        if (emergencyStopped) {
            callback.onResult(buildError(CODE_EMERGENCY_STOPPED, MSG_EMERGENCY_STOPPED));
            return;
        }

        Point screen = getRealScreenSize();
        int screenW = screen.x;
        int screenH = screen.y;

        int targetX = -1;
        int targetY = -1;
        String matchedBy = "";
        String matchedLabel = "";

        // Priority 1: nodeId from cached dumpUiTree
        if (nodeId != null) {
            if (lastPasswordNodeIds.contains(nodeId)) {
                callback.onResult(buildSafetyRedlineError());
                return;
            }
            String cachedLabel = lastNodeLabels.get(nodeId);
            if (matchesHardRedline(cachedLabel)) {
                callback.onResult(buildSafetyRedlineError());
                return;
            }
            Rect bounds = lastNodeBounds.get(nodeId);
            if (bounds == null) {
                callback.onResult(buildError(
                    "NODE_NOT_FOUND",
                    "未找到节点 ID=" + nodeId + "，请先执行一次 uiDump 刷新界面树。"
                ));
                return;
            }
            targetX = clampCoord(bounds.centerX(), screenW);
            targetY = clampCoord(bounds.centerY(), screenH);
            matchedBy = "nodeId";
            matchedLabel = cachedLabel != null ? cachedLabel : "";

            // Live redline verification at target coordinate before touching screen
            if (isPointRedlinedInActiveWindow(targetX, targetY)) {
                callback.onResult(buildSafetyRedlineError());
                return;
            }
        }
        // Priority 2: fresh textMatch in active window
        else if (!TextUtils.isEmpty(textMatch)) {
            String query = textMatch.trim();
            if (matchesHardRedline(query)) {
                callback.onResult(buildSafetyRedlineError());
                return;
            }
            AccessibilityNodeInfo root = resolveTargetAppRoot();
            if (root == null) {
                callback.onResult(buildError("NO_ACTIVE_WINDOW", "当前活跃窗口暂不可读取。"));
                return;
            }
            AccessibilityNodeInfo matchedNode = null;
            try {
                matchedNode = findBestVisibleNodeByText(root, query);
                if (matchedNode == null) {
                    callback.onResult(buildError(
                        "TEXT_NOT_FOUND",
                        "当前界面未找到包含「" + query + "」的可见元素。"
                    ));
                    return;
                }
                if (isNodeOrContextRedlined(matchedNode)) {
                    callback.onResult(buildSafetyRedlineError());
                    return;
                }
                Rect bounds = new Rect();
                matchedNode.getBoundsInScreen(bounds);
                targetX = clampCoord(bounds.centerX(), screenW);
                targetY = clampCoord(bounds.centerY(), screenH);
                matchedBy = "text";
                matchedLabel = cleanSnippet(extractNodeLabel(matchedNode));
            } finally {
                if (matchedNode != null && matchedNode != root) {
                    safeRecycle(matchedNode);
                }
                safeRecycle(root);
            }
        }
        // Priority 3: explicit (x, y)
        else if (x != null && y != null) {
            targetX = clampCoord(x, screenW);
            targetY = clampCoord(y, screenH);
            matchedBy = "coords";
            if (isPointRedlinedInActiveWindow(targetX, targetY)) {
                callback.onResult(buildSafetyRedlineError());
                return;
            }
        } else {
            callback.onResult(buildError("INVALID_ARGS", "tap 需要提供 nodeId、text 或 (x, y) 坐标。"));
            return;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            callback.onResult(buildError("API_TOO_LOW", "触控手势需要 Android 7.0 及以上系统支持。"));
            return;
        }

        final int finalX = targetX;
        final int finalY = targetY;
        final String finalMatchedBy = matchedBy;
        final String finalLabel = matchedLabel;

        Path path = new Path();
        path.moveTo(finalX, finalY);
        dispatchStrokeGesture(path, TAP_DURATION_MS, (completed, cancelled) -> {
            JSONObject res = new JSONObject();
            try {
                res.put("ok", completed && !cancelled);
                res.put("x", finalX);
                res.put("y", finalY);
                res.put("matchedBy", finalMatchedBy);
                res.put("label", finalLabel);
                if (!completed || cancelled) {
                    res.put("error", "点击手势被系统取消或中断");
                }
            } catch (JSONException ignored) {
                // Safe
            }
            callback.onResult(res);
        });
    }

    // -------------------------------------------------------------------------
    // 4. swipe(direction, x1, y1, x2, y2, durationMs)
    // -------------------------------------------------------------------------

    public void swipe(
        String direction,
        Integer x1,
        Integer y1,
        Integer x2,
        Integer y2,
        int durationMs,
        @NonNull final ActionCallback callback
    ) {
        if (emergencyStopped) {
            callback.onResult(buildError(CODE_EMERGENCY_STOPPED, MSG_EMERGENCY_STOPPED));
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            callback.onResult(buildError("API_TOO_LOW", "滑动手势需要 Android 7.0 及以上系统支持。"));
            return;
        }

        Point screen = getRealScreenSize();
        int screenW = screen.x;
        int screenH = screen.y;

        int sx;
        int sy;
        int ex;
        int ey;
        String resolvedDir = direction != null ? direction.trim().toLowerCase(Locale.ROOT) : "";

        if (x1 != null && y1 != null && x2 != null && y2 != null) {
            sx = clampCoord(x1, screenW);
            sy = clampCoord(y1, screenH);
            ex = clampCoord(x2, screenW);
            ey = clampCoord(y2, screenH);
            if (resolvedDir.isEmpty()) {
                resolvedDir = "custom";
            }
        } else {
            switch (resolvedDir) {
                case "up":
                    // Swipe finger upward -> scrolls content down
                    sx = Math.round(screenW * 0.5f);
                    sy = Math.round(screenH * 0.72f);
                    ex = Math.round(screenW * 0.5f);
                    ey = Math.round(screenH * 0.28f);
                    break;
                case "down":
                    // Swipe finger downward -> scrolls content up
                    sx = Math.round(screenW * 0.5f);
                    sy = Math.round(screenH * 0.28f);
                    ex = Math.round(screenW * 0.5f);
                    ey = Math.round(screenH * 0.72f);
                    break;
                case "left":
                    sx = Math.round(screenW * 0.80f);
                    sy = Math.round(screenH * 0.50f);
                    ex = Math.round(screenW * 0.20f);
                    ey = Math.round(screenH * 0.50f);
                    break;
                case "right":
                    sx = Math.round(screenW * 0.20f);
                    sy = Math.round(screenH * 0.50f);
                    ex = Math.round(screenW * 0.80f);
                    ey = Math.round(screenH * 0.50f);
                    break;
                default:
                    callback.onResult(buildError(
                        "INVALID_SWIPE",
                        "swipe 需要提供有效 direction (up/down/left/right) 或 (x1,y1,x2,y2) 坐标。"
                    ));
                    return;
            }
        }

        int safeDuration = durationMs > 0 ? Math.max(120, Math.min(1800, durationMs)) : DEFAULT_SWIPE_DURATION_MS;
        final int fsx = sx;
        final int fsy = sy;
        final int fex = ex;
        final int fey = ey;
        final String fDir = resolvedDir;

        Path path = new Path();
        path.moveTo(fsx, fsy);
        path.lineTo(fex, fey);

        dispatchStrokeGesture(path, safeDuration, (completed, cancelled) -> {
            JSONObject res = new JSONObject();
            try {
                res.put("ok", completed && !cancelled);
                res.put("direction", fDir);
                res.put("x1", fsx);
                res.put("y1", fsy);
                res.put("x2", fex);
                res.put("y2", fey);
                res.put("durationMs", safeDuration);
                if (!completed || cancelled) {
                    res.put("error", "滑动手势被系统取消或中断");
                }
            } catch (JSONException ignored) {
                // Safe
            }
            callback.onResult(res);
        });
    }

    // -------------------------------------------------------------------------
    // 5. inputText(text, nodeId)
    // -------------------------------------------------------------------------

    public JSONObject inputText(String text, Integer nodeId) {
        if (emergencyStopped) {
            return buildError(CODE_EMERGENCY_STOPPED, MSG_EMERGENCY_STOPPED);
        }
        String safeText = text != null ? text : "";

        if (nodeId != null) {
            if (lastPasswordNodeIds.contains(nodeId) || matchesHardRedline(lastNodeLabels.get(nodeId))) {
                return buildSafetyRedlineError();
            }
        }

        AccessibilityNodeInfo root = resolveTargetAppRoot();
        if (root == null) {
            return buildError("NO_ACTIVE_WINDOW", "当前活跃窗口暂不可读取。");
        }

        AccessibilityNodeInfo target = null;
        try {
            // Check screen-level payment password redline before typing anywhere
            if (windowContainsPaymentPasswordPrompt(root)) {
                return buildSafetyRedlineError();
            }

            if (nodeId != null) {
                Rect cachedRect = lastNodeBounds.get(nodeId);
                if (cachedRect != null) {
                    target = findEditableNodeByBounds(root, cachedRect);
                }
            }
            if (target == null) {
                AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
                if (focused != null) {
                    if (focused.isEditable() || focused.isPassword()) {
                        target = focused;
                    } else {
                        safeRecycle(focused);
                    }
                }
            }
            if (target == null) {
                target = findFirstVisibleEditableNode(root, 0);
            }

            if (target == null) {
                return buildError("EDITABLE_NOT_FOUND", "当前界面未找到可输入的文本框。");
            }

            // MONOTONIC HARD REDLINE: never input into password fields or redlined prompts
            if (target.isPassword() || isNodeOrContextRedlined(target)) {
                return buildSafetyRedlineError();
            }

            target.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            target.performAction(AccessibilityNodeInfo.ACTION_CLICK);

            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, safeText);
            boolean setOk = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);

            JSONObject res = new JSONObject();
            try {
                res.put("ok", setOk);
                res.put("text", safeText);
                if (!setOk) {
                    res.put("error", "文本框未能接受输入（ACTION_SET_TEXT 返回 false），可先点击聚焦输入框后重试。");
                }
            } catch (JSONException ignored) {
                // Safe
            }
            return res;
        } finally {
            if (target != null && target != root) {
                safeRecycle(target);
            }
            safeRecycle(root);
        }
    }

    // -------------------------------------------------------------------------
    // 6. pressKey(key)
    // -------------------------------------------------------------------------

    public JSONObject pressKey(String key) {
        if (emergencyStopped) {
            return buildError(CODE_EMERGENCY_STOPPED, MSG_EMERGENCY_STOPPED);
        }
        String norm = key != null ? key.trim().toLowerCase(Locale.ROOT) : "";
        int action;
        switch (norm) {
            case "back":
                action = GLOBAL_ACTION_BACK;
                break;
            case "home":
                action = GLOBAL_ACTION_HOME;
                break;
            case "recents":
            case "recent":
            case "overview":
                action = GLOBAL_ACTION_RECENTS;
                break;
            case "notifications":
            case "notification":
                action = GLOBAL_ACTION_NOTIFICATIONS;
                break;
            case "quick_settings":
                action = GLOBAL_ACTION_QUICK_SETTINGS;
                break;
            default:
                return buildError(
                    "INVALID_KEY",
                    "不支持的按键：" + norm + "（支持 back / home / recents / notifications）"
                );
        }

        boolean ok = performGlobalAction(action);
        JSONObject res = new JSONObject();
        try {
            res.put("ok", ok);
            res.put("key", norm);
            if (!ok) {
                res.put("error", "系统未能执行按键动作：" + norm);
            }
        } catch (JSONException ignored) {
            // Safe
        }
        return res;
    }

    // -------------------------------------------------------------------------
    // 7. openApp(ctx, appQuery)
    // -------------------------------------------------------------------------

    public static JSONObject openApp(Context ctx, String appQuery) {
        if (emergencyStopped) {
            return buildError(CODE_EMERGENCY_STOPPED, MSG_EMERGENCY_STOPPED);
        }
        if (ctx == null) {
            return buildError("NO_CONTEXT", "Context 不可用");
        }
        String rawQuery = appQuery != null ? appQuery.trim() : "";
        if (rawQuery.isEmpty()) {
            return buildError("INVALID_APP", "请提供要打开的应用名称或包名");
        }

        PackageManager pm = ctx.getPackageManager();
        String lowerQuery = rawQuery.toLowerCase(Locale.ROOT);

        // 1. Direct package name launch
        if (rawQuery.contains(".")) {
            Intent direct = pm.getLaunchIntentForPackage(rawQuery);
            if (direct != null) {
                return launchIntentSafe(ctx, direct, rawQuery, rawQuery, rawQuery);
            }
        }

        // 2. Built-in top 30+ Chinese & system app dictionary
        String[] dictPackages = APP_DICTIONARY.get(lowerQuery);
        if (dictPackages == null) {
            for (Map.Entry<String, String[]> entry : APP_DICTIONARY.entrySet()) {
                String alias = entry.getKey();
                if (lowerQuery.equals(alias) || (alias.length() >= 2 && lowerQuery.contains(alias))) {
                    dictPackages = entry.getValue();
                    break;
                }
            }
        }
        if (dictPackages != null) {
            for (String pkg : dictPackages) {
                Intent launchIntent = pm.getLaunchIntentForPackage(pkg);
                if (launchIntent != null) {
                    String label = resolveAppLabel(pm, pkg, rawQuery);
                    return launchIntentSafe(ctx, launchIntent, rawQuery, pkg, label);
                }
            }
        }

        // 3. Scan installed launcher activities (Android 11+ supported via <queries> MAIN/LAUNCHER)
        try {
            Intent mainIntent = new Intent(Intent.ACTION_MAIN);
            mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> resolved = pm.queryIntentActivities(mainIntent, 0);
            ResolveInfo bestMatch = null;
            int bestScore = 0;
            String bestLabel = "";

            for (ResolveInfo info : resolved) {
                if (info == null || info.activityInfo == null) {
                    continue;
                }
                CharSequence csLabel = info.loadLabel(pm);
                String label = csLabel != null ? csLabel.toString().trim() : "";
                String lowerLabel = label.toLowerCase(Locale.ROOT);
                String pkg = info.activityInfo.packageName != null ? info.activityInfo.packageName : "";
                String lowerPkg = pkg.toLowerCase(Locale.ROOT);

                int score = 0;
                if (lowerLabel.equals(lowerQuery)) {
                    score = 100;
                } else if (lowerLabel.startsWith(lowerQuery)) {
                    score = 85;
                } else if (lowerLabel.contains(lowerQuery)) {
                    score = 70;
                } else if (lowerQuery.length() >= 2 && lowerLabel.length() >= 2 && lowerQuery.contains(lowerLabel)) {
                    score = 60;
                } else if (lowerPkg.contains(lowerQuery)) {
                    score = 50;
                }

                if (score > bestScore) {
                    bestScore = score;
                    bestMatch = info;
                    bestLabel = label;
                }
            }

            if (bestMatch != null && bestMatch.activityInfo != null) {
                String pkg = bestMatch.activityInfo.packageName;
                Intent launchIntent = pm.getLaunchIntentForPackage(pkg);
                if (launchIntent == null) {
                    launchIntent = new Intent(Intent.ACTION_MAIN);
                    launchIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                    launchIntent.setClassName(pkg, bestMatch.activityInfo.name);
                }
                return launchIntentSafe(ctx, launchIntent, rawQuery, pkg, bestLabel);
            }
        } catch (Throwable ignored) {
            // Fall through to system Intent fallbacks
        }

        // 4. Standard Android system Intent fallbacks
        Intent fallback = buildSystemFallbackIntent(lowerQuery);
        if (fallback != null) {
            return launchIntentSafe(ctx, fallback, rawQuery, "", rawQuery);
        }

        return buildError("APP_NOT_FOUND", "未在手机上找到已安装的应用：「" + rawQuery + "」");
    }

    private static Intent buildSystemFallbackIntent(String lowerQuery) {
        if (lowerQuery.contains("设置") || lowerQuery.contains("settings")) {
            return new Intent(Settings.ACTION_SETTINGS);
        }
        if (lowerQuery.contains("相机") || lowerQuery.contains("camera")) {
            return new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA);
        }
        if (lowerQuery.contains("时钟") || lowerQuery.contains("闹钟") || lowerQuery.contains("clock")) {
            return new Intent(AlarmClock.ACTION_SHOW_ALARMS);
        }
        if (lowerQuery.contains("浏览器") || lowerQuery.contains("browser")) {
            Intent intent = new Intent(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_APP_BROWSER);
            return intent;
        }
        if (lowerQuery.contains("日历") || lowerQuery.contains("calendar")) {
            Intent intent = new Intent(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_APP_CALENDAR);
            return intent;
        }
        if (lowerQuery.contains("相册") || lowerQuery.contains("图库") || lowerQuery.contains("gallery")) {
            Intent intent = new Intent(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_APP_GALLERY);
            return intent;
        }
        return null;
    }

    private static JSONObject launchIntentSafe(
        Context ctx,
        Intent intent,
        String appQuery,
        String packageName,
        String appLabel
    ) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
            ctx.startActivity(intent);
            JSONObject res = new JSONObject();
            res.put("ok", true);
            res.put("app", appQuery);
            res.put("packageName", packageName != null ? packageName : "");
            res.put("appLabel", !TextUtils.isEmpty(appLabel) ? appLabel : appQuery);
            return res;
        } catch (Throwable t) {
            return buildError("APP_LAUNCH_FAILED", "打开应用失败：" + t.getMessage());
        }
    }

    private static String resolveAppLabel(PackageManager pm, String pkg, String fallback) {
        try {
            CharSequence label = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0));
            return label != null && label.length() > 0 ? label.toString() : fallback;
        } catch (Throwable ignored) {
            return fallback;
        }
    }

    // -------------------------------------------------------------------------
    // Gesture Dispatcher Helper
    // -------------------------------------------------------------------------

    private interface GestureDone {
        void onDone(boolean completed, boolean cancelled);
    }

    @RequiresApi(Build.VERSION_CODES.N)
    private void dispatchStrokeGesture(Path path, long durationMs, @NonNull final GestureDone done) {
        final int seq = OPERATION_SEQ.get();
        final AtomicBoolean finished = new AtomicBoolean(false);
        final Runnable timeoutRunnable = () -> {
            if (finished.compareAndSet(false, true)) {
                done.onDone(true, false);
            }
        };

        try {
            GestureDescription.StrokeDescription stroke =
                new GestureDescription.StrokeDescription(path, 0L, Math.max(10L, durationMs));
            GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(stroke)
                .build();

            MAIN_HANDLER.postDelayed(timeoutRunnable, Math.max(GESTURE_TIMEOUT_MS, durationMs + 1200L));

            boolean accepted = dispatchGesture(
                gesture,
                new GestureResultCallback() {
                    @Override
                    public void onCompleted(GestureDescription gestureDescription) {
                        MAIN_HANDLER.removeCallbacks(timeoutRunnable);
                        if (finished.compareAndSet(false, true)) {
                            boolean stopped = emergencyStopped || OPERATION_SEQ.get() != seq;
                            done.onDone(!stopped, stopped);
                        }
                    }

                    @Override
                    public void onCancelled(GestureDescription gestureDescription) {
                        MAIN_HANDLER.removeCallbacks(timeoutRunnable);
                        if (finished.compareAndSet(false, true)) {
                            done.onDone(false, true);
                        }
                    }
                },
                MAIN_HANDLER
            );

            if (!accepted) {
                MAIN_HANDLER.removeCallbacks(timeoutRunnable);
                if (finished.compareAndSet(false, true)) {
                    done.onDone(false, true);
                }
            }
        } catch (Throwable t) {
            MAIN_HANDLER.removeCallbacks(timeoutRunnable);
            if (finished.compareAndSet(false, true)) {
                done.onDone(false, true);
            }
        }
    }

    // -------------------------------------------------------------------------
    // MONOTONIC HARD SAFETY REDLINE HELPERS
    // -------------------------------------------------------------------------

    public static boolean matchesHardRedline(String... texts) {
        if (texts == null) {
            return false;
        }
        for (String raw : texts) {
            if (TextUtils.isEmpty(raw)) {
                continue;
            }
            String compact = raw.replaceAll("\\s+", "").toLowerCase(Locale.ROOT);
            for (String kw : HARD_REDLINE_KEYWORDS) {
                if (compact.contains(kw)) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean isNodeOrContextRedlined(AccessibilityNodeInfo node) {
        if (node == null) {
            return false;
        }
        if (node.isPassword()) {
            return true;
        }
        String ownText = charSeqToString(node.getText());
        String ownDesc = charSeqToString(node.getContentDescription());
        String ownHint = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? charSeqToString(node.getHintText())
            : "";
        String ownPane = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? charSeqToString(node.getPaneTitle())
            : "";
        if (matchesHardRedline(ownText, ownDesc, ownHint, ownPane)) {
            return true;
        }

        // Check subtree text (handles clickable container wrapping a TextView like "确认支付")
        String subtree = collectSubtreeText(node, 3);
        if (matchesHardRedline(subtree)) {
            return true;
        }

        // Check immediate parent container if it's clickable or labeled with redline text
        AccessibilityNodeInfo parent = null;
        try {
            parent = node.getParent();
            if (parent != null) {
                if (parent.isPassword()) {
                    return true;
                }
                if (matchesHardRedline(
                        charSeqToString(parent.getText()),
                        charSeqToString(parent.getContentDescription()))) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
            // Safe
        } finally {
            safeRecycle(parent);
        }
        return false;
    }

    private boolean isPointRedlinedInActiveWindow(int x, int y) {
        AccessibilityNodeInfo root = resolveTargetAppRoot();
        if (root == null) {
            return false;
        }
        try {
            return checkPointRedlineRecursive(root, x, y, 0);
        } finally {
            safeRecycle(root);
        }
    }

    private boolean checkPointRedlineRecursive(AccessibilityNodeInfo node, int x, int y, int depth) {
        if (node == null || depth > MAX_TRAVERSAL_DEPTH || !node.isVisibleToUser()) {
            return false;
        }
        Rect r = new Rect();
        node.getBoundsInScreen(r);
        if (!r.contains(x, y)) {
            return false;
        }
        if (node.isPassword()) {
            return true;
        }
        if (matchesHardRedline(
                charSeqToString(node.getText()),
                charSeqToString(node.getContentDescription()))) {
            return true;
        }
        if (node.isClickable() && matchesHardRedline(collectSubtreeText(node, 3))) {
            return true;
        }
        int childCount = node.getChildCount();
        for (int i = 0; i < childCount; i++) {
            AccessibilityNodeInfo child = null;
            try {
                child = node.getChild(i);
            } catch (Throwable ignored) {
                child = null;
            }
            if (child != null) {
                try {
                    if (checkPointRedlineRecursive(child, x, y, depth + 1)) {
                        return true;
                    }
                } finally {
                    safeRecycle(child);
                }
            }
        }
        return false;
    }

    private boolean windowContainsPaymentPasswordPrompt(AccessibilityNodeInfo root) {
        if (root == null) {
            return false;
        }
        String text = collectSubtreeText(root, 4);
        if (TextUtils.isEmpty(text)) {
            return false;
        }
        String compact = text.replaceAll("\\s+", "");
        return compact.contains("输入支付密码") || compact.contains("请输入支付密码");
    }

    private String collectSubtreeText(AccessibilityNodeInfo node, int maxDepth) {
        StringBuilder sb = new StringBuilder();
        collectSubtreeTextInternal(node, 0, maxDepth, sb);
        return sb.toString().trim();
    }

    private void collectSubtreeTextInternal(
        AccessibilityNodeInfo node,
        int depth,
        int maxDepth,
        StringBuilder sb
    ) {
        if (node == null || depth > maxDepth || sb.length() > 300) {
            return;
        }
        String t = charSeqToString(node.getText());
        String d = charSeqToString(node.getContentDescription());
        if (!t.isEmpty()) {
            sb.append(t).append(' ');
        }
        if (!d.isEmpty() && !d.equals(t)) {
            sb.append(d).append(' ');
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = null;
            try {
                child = node.getChild(i);
            } catch (Throwable ignored) {
                child = null;
            }
            if (child != null) {
                try {
                    collectSubtreeTextInternal(child, depth + 1, maxDepth, sb);
                } finally {
                    safeRecycle(child);
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // Node Search & Geometry Helpers
    // -------------------------------------------------------------------------

    private AccessibilityNodeInfo findBestVisibleNodeByText(AccessibilityNodeInfo root, String query) {
        String lowerQuery = query.toLowerCase(Locale.ROOT);
        AccessibilityNodeInfo[] best = new AccessibilityNodeInfo[1];
        int[] bestScore = new int[]{0};
        searchNodeByTextRecursive(root, lowerQuery, 0, best, bestScore);
        return best[0];
    }

    private void searchNodeByTextRecursive(
        AccessibilityNodeInfo node,
        String lowerQuery,
        int depth,
        AccessibilityNodeInfo[] best,
        int[] bestScore
    ) {
        if (node == null || depth > MAX_TRAVERSAL_DEPTH || !node.isVisibleToUser()) {
            return;
        }
        String text = charSeqToString(node.getText()).trim();
        String desc = charSeqToString(node.getContentDescription()).trim();
        String lt = text.toLowerCase(Locale.ROOT);
        String ld = desc.toLowerCase(Locale.ROOT);

        int score = 0;
        if (lt.equals(lowerQuery) || ld.equals(lowerQuery)) {
            score = 100;
        } else if (lt.startsWith(lowerQuery) || ld.startsWith(lowerQuery)) {
            score = 80;
        } else if (lt.contains(lowerQuery) || ld.contains(lowerQuery)) {
            score = 60;
        }
        if (score > 0 && node.isClickable()) {
            score += 10;
        }

        if (score > bestScore[0]) {
            Rect r = new Rect();
            node.getBoundsInScreen(r);
            if (r.width() > 0 && r.height() > 0) {
                if (best[0] != null) {
                    safeRecycle(best[0]);
                }
                best[0] = AccessibilityNodeInfo.obtain(node);
                bestScore[0] = score;
            }
        }

        int childCount = node.getChildCount();
        for (int i = 0; i < childCount; i++) {
            AccessibilityNodeInfo child = null;
            try {
                child = node.getChild(i);
            } catch (Throwable ignored) {
                child = null;
            }
            if (child != null) {
                try {
                    searchNodeByTextRecursive(child, lowerQuery, depth + 1, best, bestScore);
                } finally {
                    safeRecycle(child);
                }
            }
        }
    }

    private AccessibilityNodeInfo findEditableNodeByBounds(AccessibilityNodeInfo root, Rect targetRect) {
        if (root == null || targetRect == null) {
            return null;
        }
        return findEditableNodeByBoundsRecursive(root, targetRect, 0);
    }

    private AccessibilityNodeInfo findEditableNodeByBoundsRecursive(
        AccessibilityNodeInfo node,
        Rect targetRect,
        int depth
    ) {
        if (node == null || depth > MAX_TRAVERSAL_DEPTH || !node.isVisibleToUser()) {
            return null;
        }
        Rect r = new Rect();
        node.getBoundsInScreen(r);
        if ((node.isEditable() || node.isPassword())
                && (r.equals(targetRect) || Rect.intersects(r, targetRect))) {
            return AccessibilityNodeInfo.obtain(node);
        }
        int childCount = node.getChildCount();
        for (int i = 0; i < childCount; i++) {
            AccessibilityNodeInfo child = null;
            try {
                child = node.getChild(i);
            } catch (Throwable ignored) {
                child = null;
            }
            if (child != null) {
                try {
                    AccessibilityNodeInfo found = findEditableNodeByBoundsRecursive(child, targetRect, depth + 1);
                    if (found != null) {
                        return found;
                    }
                } finally {
                    safeRecycle(child);
                }
            }
        }
        return null;
    }

    private AccessibilityNodeInfo findFirstVisibleEditableNode(AccessibilityNodeInfo node, int depth) {
        if (node == null || depth > MAX_TRAVERSAL_DEPTH || !node.isVisibleToUser()) {
            return null;
        }
        if (node.isEditable() || node.isPassword()) {
            return AccessibilityNodeInfo.obtain(node);
        }
        int childCount = node.getChildCount();
        for (int i = 0; i < childCount; i++) {
            AccessibilityNodeInfo child = null;
            try {
                child = node.getChild(i);
            } catch (Throwable ignored) {
                child = null;
            }
            if (child != null) {
                try {
                    AccessibilityNodeInfo found = findFirstVisibleEditableNode(child, depth + 1);
                    if (found != null) {
                        return found;
                    }
                } finally {
                    safeRecycle(child);
                }
            }
        }
        return null;
    }

    @SuppressWarnings("deprecation")
    private Point getRealScreenSize() {
        try {
            WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
            if (wm != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    WindowMetrics metrics = wm.getMaximumWindowMetrics();
                    if (metrics != null && metrics.getBounds().width() > 0 && metrics.getBounds().height() > 0) {
                        return new Point(metrics.getBounds().width(), metrics.getBounds().height());
                    }
                } else {
                    Display display = wm.getDefaultDisplay();
                    if (display != null) {
                        DisplayMetrics dm = new DisplayMetrics();
                        display.getRealMetrics(dm);
                        if (dm.widthPixels > 0 && dm.heightPixels > 0) {
                            return new Point(dm.widthPixels, dm.heightPixels);
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            // Fallback below
        }
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int w = dm != null && dm.widthPixels > 0 ? dm.widthPixels : 1080;
        int h = dm != null && dm.heightPixels > 0 ? dm.heightPixels : 2400;
        return new Point(w, h);
    }

    private static int clampCoord(int val, int maxExclusive) {
        return Math.max(1, Math.min(Math.max(1, maxExclusive - 1), val));
    }

    private static String extractNodeLabel(AccessibilityNodeInfo node) {
        if (node == null) {
            return "";
        }
        String t = charSeqToString(node.getText());
        if (!t.isEmpty()) {
            return t;
        }
        return charSeqToString(node.getContentDescription());
    }

    private static String extractShortResId(String fullResId) {
        if (TextUtils.isEmpty(fullResId)) {
            return "";
        }
        int slash = fullResId.indexOf('/');
        return slash >= 0 && slash + 1 < fullResId.length()
            ? fullResId.substring(slash + 1)
            : fullResId;
    }

    private static String extractSimpleClassName(String fullClass) {
        if (TextUtils.isEmpty(fullClass)) {
            return "";
        }
        int dot = fullClass.lastIndexOf('.');
        return dot >= 0 && dot + 1 < fullClass.length()
            ? fullClass.substring(dot + 1)
            : fullClass;
    }

    private static String charSeqToString(CharSequence cs) {
        return cs != null ? cs.toString() : "";
    }

    private static String cleanSnippet(String raw) {
        if (TextUtils.isEmpty(raw)) {
            return "";
        }
        String compact = raw.replaceAll("\\s+", " ").trim();
        if (compact.length() > MAX_TEXT_SNIPPET) {
            return compact.substring(0, MAX_TEXT_SNIPPET) + "…";
        }
        return compact;
    }

    @SuppressWarnings("deprecation")
    private static void safeRecycle(AccessibilityNodeInfo node) {
        if (node != null && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            try {
                node.recycle();
            } catch (Throwable ignored) {
                // Safe
            }
        }
    }

    public static JSONObject buildSafetyRedlineError() {
        return buildError(CODE_SAFETY_REDLINE, MSG_SAFETY_REDLINE);
    }

    public static JSONObject buildError(String code, String message) {
        JSONObject err = new JSONObject();
        try {
            err.put("ok", false);
            if (!TextUtils.isEmpty(code)) {
                err.put("code", code);
            }
            err.put("error", message != null ? message : "操作失败");
        } catch (JSONException ignored) {
            // Safe
        }
        return err;
    }
}
