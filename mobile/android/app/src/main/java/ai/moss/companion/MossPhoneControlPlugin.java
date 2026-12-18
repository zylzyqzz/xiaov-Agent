package ai.moss.companion;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.text.TextUtils;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Iterator;
import org.json.JSONObject;

/**
 * Capacitor Bridge for Voo · 小V V4.0 Native Phone Control Accessibility Engine.
 *
 * Exposes status, one-tap Accessibility / App-Details settings launch, 7 native phone control
 * operations (openApp, uiDump, screenshot, tap, swipe, inputText, pressKey), emergency stop,
 * and floating Operator Stop Pill overlay controls to the WebView frontend.
 */
@CapacitorPlugin(name = "MossPhoneControl")
public class MossPhoneControlPlugin extends Plugin {

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context context = getContext();
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("enabled", MossAccessibilityService.isServiceConnected());
        res.put("apiLevel", Build.VERSION.SDK_INT);
        res.put("supportsScreenshot", Build.VERSION.SDK_INT >= Build.VERSION_CODES.R);
        res.put("emergencyStopped", MossAccessibilityService.isEmergencyStopped());
        res.put("canDrawOverlays", context != null && MossFloatingPetService.canDrawOverlays(context));
        call.resolve(res);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        Activity activity = getActivity();
        Context context = getContext();
        if (activity == null && context == null) {
            call.resolve(buildErrorJs("CONTEXT_UNAVAILABLE", "无法打开无障碍设置：Context 不可用"));
            return;
        }

        Runnable opener = () -> {
            try {
                Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                if (activity != null) {
                    activity.startActivity(intent);
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                }
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("opened", true);
                call.resolve(res);
            } catch (Throwable t) {
                call.resolve(buildErrorJs("OPEN_SETTINGS_FAILED", "打开无障碍设置失败：" + t.getMessage()));
            }
        };

        if (activity != null) {
            activity.runOnUiThread(opener);
        } else {
            opener.run();
        }
    }

    @PluginMethod
    public void openAppDetailsSettings(PluginCall call) {
        Activity activity = getActivity();
        Context context = getContext();
        if (activity == null && context == null) {
            call.resolve(buildErrorJs("CONTEXT_UNAVAILABLE", "无法打开应用详情：Context 不可用"));
            return;
        }

        final String pkgName = activity != null ? activity.getPackageName() : context.getPackageName();
        Runnable opener = () -> {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", pkgName, null)
                );
                if (activity != null) {
                    activity.startActivity(intent);
                } else {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                }
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("opened", true);
                call.resolve(res);
            } catch (Throwable t) {
                call.resolve(buildErrorJs("OPEN_APP_DETAILS_FAILED", "打开应用详情设置失败：" + t.getMessage()));
            }
        };

        if (activity != null) {
            activity.runOnUiThread(opener);
        } else {
            opener.run();
        }
    }

    @PluginMethod
    public void openApp(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.resolve(buildErrorJs("CONTEXT_UNAVAILABLE", "Context 不可用"));
            return;
        }
        String app = call.getString("app", "");
        if (TextUtils.isEmpty(app)) {
            app = call.getString("appName", "");
        }
        if (TextUtils.isEmpty(app)) {
            app = call.getString("packageName", "");
        }
        JSONObject result = MossAccessibilityService.openApp(context, app);
        call.resolve(toJSObject(result));
    }

    @PluginMethod
    public void uiDump(PluginCall call) {
        MossAccessibilityService svc = MossAccessibilityService.getInstance();
        if (svc == null) {
            call.resolve(toJSObject(MossAccessibilityService.buildError(
                MossAccessibilityService.CODE_NOT_CONNECTED,
                MossAccessibilityService.MSG_NOT_CONNECTED
            )));
            return;
        }
        JSONObject result = svc.dumpUiTree();
        call.resolve(toJSObject(result));
    }

    @PluginMethod
    public void screenshot(PluginCall call) {
        MossAccessibilityService svc = MossAccessibilityService.getInstance();
        if (svc == null) {
            call.resolve(toJSObject(MossAccessibilityService.buildError(
                MossAccessibilityService.CODE_NOT_CONNECTED,
                MossAccessibilityService.MSG_NOT_CONNECTED
            )));
            return;
        }
        svc.takeScreenSnapshot(result -> call.resolve(toJSObject(result)));
    }

    @PluginMethod
    public void tap(PluginCall call) {
        MossAccessibilityService svc = MossAccessibilityService.getInstance();
        if (svc == null) {
            call.resolve(toJSObject(MossAccessibilityService.buildError(
                MossAccessibilityService.CODE_NOT_CONNECTED,
                MossAccessibilityService.MSG_NOT_CONNECTED
            )));
            return;
        }
        Integer nodeId = getNullableInt(call, "nodeId");
        String text = call.getString("text");
        if (TextUtils.isEmpty(text)) {
            text = call.getString("textMatch");
        }
        Integer x = getNullableInt(call, "x");
        Integer y = getNullableInt(call, "y");

        svc.tap(nodeId, text, x, y, result -> call.resolve(toJSObject(result)));
    }

    @PluginMethod
    public void swipe(PluginCall call) {
        MossAccessibilityService svc = MossAccessibilityService.getInstance();
        if (svc == null) {
            call.resolve(toJSObject(MossAccessibilityService.buildError(
                MossAccessibilityService.CODE_NOT_CONNECTED,
                MossAccessibilityService.MSG_NOT_CONNECTED
            )));
            return;
        }
        String direction = call.getString("direction", "");
        Integer x1 = getNullableInt(call, "x1");
        Integer y1 = getNullableInt(call, "y1");
        Integer x2 = getNullableInt(call, "x2");
        Integer y2 = getNullableInt(call, "y2");
        Integer durationObj = getNullableInt(call, "durationMs");
        int durationMs = durationObj != null ? durationObj : 320;

        svc.swipe(direction, x1, y1, x2, y2, durationMs, result -> call.resolve(toJSObject(result)));
    }

    @PluginMethod
    public void inputText(PluginCall call) {
        MossAccessibilityService svc = MossAccessibilityService.getInstance();
        if (svc == null) {
            call.resolve(toJSObject(MossAccessibilityService.buildError(
                MossAccessibilityService.CODE_NOT_CONNECTED,
                MossAccessibilityService.MSG_NOT_CONNECTED
            )));
            return;
        }
        String text = call.getString("text", "");
        Integer nodeId = getNullableInt(call, "nodeId");
        JSONObject result = svc.inputText(text, nodeId);
        call.resolve(toJSObject(result));
    }

    @PluginMethod
    public void pressKey(PluginCall call) {
        MossAccessibilityService svc = MossAccessibilityService.getInstance();
        if (svc == null) {
            call.resolve(toJSObject(MossAccessibilityService.buildError(
                MossAccessibilityService.CODE_NOT_CONNECTED,
                MossAccessibilityService.MSG_NOT_CONNECTED
            )));
            return;
        }
        String key = call.getString("key", "");
        JSONObject result = svc.pressKey(key);
        call.resolve(toJSObject(result));
    }

    @PluginMethod
    public void emergencyStop(PluginCall call) {
        Context context = getContext();
        MossAccessibilityService.triggerEmergencyStop(context);
        if (context != null) {
            MossFloatingPetService.hideOperatorOverlay(context);
        }
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("emergencyStopped", true);
        call.resolve(res);
    }

    @PluginMethod
    public void clearEmergencyStop(PluginCall call) {
        MossAccessibilityService.clearEmergencyStop();
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("emergencyStopped", false);
        call.resolve(res);
    }

    @PluginMethod
    public void showOperatorOverlay(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.resolve(buildErrorJs("CONTEXT_UNAVAILABLE", "Context 不可用"));
            return;
        }
        String statusText = call.getString("statusText", "小V 正在帮主人操作手机…");
        boolean canDraw = MossFloatingPetService.canDrawOverlays(context);
        if (canDraw) {
            MossFloatingPetService.showOperatorOverlay(context, statusText);
        }
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("shown", canDraw);
        res.put("canDrawOverlays", canDraw);
        res.put("statusText", statusText != null ? statusText : "");
        call.resolve(res);
    }

    @PluginMethod
    public void hideOperatorOverlay(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            MossFloatingPetService.hideOperatorOverlay(context);
        }
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("hidden", true);
        call.resolve(res);
    }

    @PluginMethod
    public void syncDeviceId(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.resolve(buildErrorJs("CONTEXT_UNAVAILABLE", "Context 不可用"));
            return;
        }
        String deviceId = call.getString("deviceId", "");
        String serverUrl = call.getString("serverUrl");
        String accessToken = (call.getData() != null && call.getData().has("accessToken"))
            ? call.getString("accessToken", "")
            : null;
        MossFloatingPetService.saveDeviceId(context, deviceId, serverUrl, accessToken);
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("deviceId", MossFloatingPetService.getSavedDeviceId(context));
        call.resolve(res);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private static Integer getNullableInt(PluginCall call, String key) {
        if (call == null || call.getData() == null || !call.getData().has(key) || call.getData().isNull(key)) {
            return null;
        }
        Integer intVal = call.getInt(key);
        if (intVal != null) {
            return intVal;
        }
        Double dblVal = call.getDouble(key);
        if (dblVal != null && !dblVal.isNaN() && !dblVal.isInfinite()) {
            return (int) Math.round(dblVal);
        }
        String strVal = call.getString(key);
        if (!TextUtils.isEmpty(strVal)) {
            try {
                return (int) Math.round(Double.parseDouble(strVal.trim()));
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return null;
    }

    private static JSObject toJSObject(JSONObject src) {
        JSObject out = new JSObject();
        if (src == null) {
            out.put("ok", false);
            out.put("error", "空响应");
            return out;
        }
        Iterator<String> keys = src.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            out.put(key, src.opt(key));
        }
        return out;
    }

    private static JSObject buildErrorJs(String code, String message) {
        JSObject err = new JSObject();
        err.put("ok", false);
        err.put("code", code);
        err.put("error", message);
        return err;
    }
}
