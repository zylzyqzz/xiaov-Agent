package ai.moss.companion;

import android.Manifest;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaPlayer;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.text.TextUtils;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.animation.AccelerateDecelerateInterpolator;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.OvershootInterpolator;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.CheckBox;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Voo · 小V V3.3.0 Android Desktop Floating Pet 2.0 Service.
 *
 * 3 clean visual states:
 * 1. DOCKED_TAB: Ultra-slim 14dp x 54dp matte-silicone edge capsule with miniature V-horn logo.
 * 2. PEEKING_PET: Frameless 60dp x 60dp transparent-background cute mascot peeking from screen edge.
 * 3. MINI_CHAT_OPEN: Compact 236dp frosted-glass Mini Voice Window adjacent to the pet with
 *    real 16kHz ASR -> NDJSON /api/chat/stream -> MediaPlayer TTS & smart card open prompt.
 *
 * Also coordinates MossWakeWordEngine for background name-wake ("小V" / "Voo" / custom petName).
 */
public class MossFloatingPetService extends Service {

    public static final String ACTION_START_OR_UPDATE = "ai.moss.companion.ACTION_FLOATING_PET_START";
    public static final String ACTION_UPDATE_CONFIG = "ai.moss.companion.ACTION_FLOATING_PET_CONFIG";
    public static final String ACTION_STOP = "ai.moss.companion.ACTION_FLOATING_PET_STOP";
    public static final String ACTION_OPERATOR_SHOW = "ai.moss.companion.ACTION_OPERATOR_OVERLAY_SHOW";
    public static final String ACTION_OPERATOR_HIDE = "ai.moss.companion.ACTION_OPERATOR_OVERLAY_HIDE";
    public static final String ACTION_SYNC_CONFIG = "ai.moss.companion.ACTION_FLOATING_PET_SYNC_CONFIG";
    public static final String ACTION_PROACTIVE_ANNOUNCE = "ai.moss.companion.ACTION_PROACTIVE_ANNOUNCE";
    public static final String ACTION_STOP_SPEECH = "ai.moss.companion.ACTION_STOP_SPEECH";
    public static final String EXTRA_OPERATOR_STATUS = "operatorStatus";

    public static final String EXTRA_ANNOUNCE_ID = "announceId";
    public static final String EXTRA_ANNOUNCE_TITLE = "announceTitle";
    public static final String EXTRA_ANNOUNCE_TEXT = "announceText";
    public static final String EXTRA_BAILIAN_API_KEY = "bailianApiKey";
    public static final String EXTRA_TTS_VOICE = "ttsVoice";
    public static final String EXTRA_VOICE_OUTPUT = "voiceOutput";

    public static final String EXTRA_PET_NAME = "petName";
    public static final String EXTRA_SPECIES = "species";
    public static final String EXTRA_STAGE_LEVEL = "stageLevel";
    public static final String EXTRA_STAGE_LABEL = "stageLabel";
    public static final String EXTRA_UI_THEME = "uiTheme";
    public static final String EXTRA_VOICE_INPUT_MODE = "voiceInputMode";
    public static final String EXTRA_WAKE_WORD_ENABLED = "wakeWordEnabled";
    public static final String EXTRA_CARD_OPEN_MODE = "cardOpenMode";
    public static final String EXTRA_SERVER_URL = "serverUrl";
    public static final String EXTRA_ACCESS_TOKEN = "accessToken";
    public static final String EXTRA_DEVICE_ID = "deviceId";

    public static final String EXTRA_PENDING_UI_COMMANDS = "moss_pending_ui_commands";

    public static final String SPECIES_POOP_COOL = "poop_cool";
    public static final String SPECIES_CYBER_CAT = "cyber_cat";
    public static final String SPECIES_STORM_CLOUD = "storm_cloud";

    public static final String THEME_CREAM = "cream";
    public static final String THEME_MINT = "mint";
    public static final String THEME_BLUSH = "blush";
    public static final String THEME_OBSIDIAN = "obsidian";

    public static final String VOICE_MODE_AUTO = "auto";
    public static final String VOICE_MODE_PTT = "ptt";

    public static final String CARD_MODE_ASK = "ask";
    public static final String CARD_MODE_APP = "app";
    public static final String CARD_MODE_OVERLAY = "overlay";

    public static final String DEFAULT_PET_NAME = "\u5C0FV";
    public static final String DEFAULT_SERVER_URL = "https://v.aimj.xin";

    public static final String PREFS_NAME = "moss_floating_pet_prefs";
    public static final String KEY_PET_NAME = "pet_name";
    public static final String KEY_SPECIES = "species";
    public static final String KEY_STAGE_LEVEL = "stage_level";
    public static final String KEY_UI_THEME = "ui_theme";
    public static final String KEY_VOICE_INPUT_MODE = "voice_input_mode";
    public static final String KEY_WAKE_WORD_ENABLED = "wake_word_enabled";
    public static final String KEY_CARD_OPEN_MODE = "card_open_mode";
    public static final String KEY_SERVER_URL = "server_url";
    public static final String KEY_ACCESS_TOKEN = "access_token";
    public static final String KEY_DEVICE_ID = "device_id";
    private static final String KEY_DOCK_RIGHT = "dock_right";
    private static final String KEY_POS_Y_RATIO = "pos_y_ratio";

    private static final String GUARD_CHANNEL_ID = "voo_floating_pet_guard";
    private static final String GUARD_CHANNEL_NAME = "\u5C0FV \u684C\u9762\u5B88\u62A4";
    private static final String GUARD_NOTIFICATION_TEXT =
        "\u5C0FV \u684C\u9762\u5B88\u62A4\u4E2D \u00B7 \u957F\u6309\u8D34\u8FB9\u80F6\u56CA\u6216\u558A\u540D\u5B57\u5373\u53EF\u5BF9\u8BDD";
    private static final int GUARD_NOTIFICATION_ID = 3301;

    private static final long SHORT_TAP_MAX_MS = 340L;
    private static final long LONG_PRESS_MS = 380L;
    private static final long SNAP_DURATION_MS = 240L;
    private static final long AUTO_FOLD_DELAY_MS = 3200L;
    private static final float DRAG_SLOP_DP = 10f;

    // Exact visual dimensions
    private static final float TAB_VISIBLE_W_DP = 14f;
    private static final float TAB_VISIBLE_H_DP = 54f;
    private static final float TAB_WINDOW_W_DP = 20f; // 14dp visual tab + 6dp transparent inner hit cushion
    private static final float TAB_WINDOW_H_DP = 60f; // 54dp visual tab + 3dp top/bottom transparent cushion
    private static final float PET_SIZE_DP = 60f;
    private static final float MINI_CHAT_WIDTH_DP = 236f;
    private static final float MINI_CHAT_GAP_DP = 8f;
    private static final float PTT_CANCEL_SLIDE_DP = 48f;

    private static final int MAX_MINI_HISTORY_ITEMS = 6;
    private static final int CHAT_CONNECT_TIMEOUT_MS = 8000;
    private static final int CHAT_READ_TIMEOUT_MS = 45000;
    private static final int DASHSCOPE_TTS_TIMEOUT_MS = 8000;
    private static final String DASHSCOPE_TTS_URL =
        "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";
    private static final String DEFAULT_TTS_VOICE = "Bella";
    private static final long ANNOUNCE_POST_SPEECH_COLLAPSE_MS = 3000L;
    private static final long ANNOUNCE_FALLBACK_COLLAPSE_MS = 12000L;
    private static final long ANNOUNCE_WAKELOCK_TIMEOUT_MS = 35000L;

    private static final Pattern MOOD_TAG_PATTERN = Pattern.compile("\\[[^\\]]{1,24}\\]");
    private static final Pattern STAGE_ASTERISK_PATTERN = Pattern.compile("\\*[^*]{1,24}\\*");
    private static final Pattern STAGE_PAREN_ZH_PATTERN = Pattern.compile("\uFF08[^0-9\uFF09]{1,16}\uFF09");
    private static final Pattern STAGE_PAREN_EN_PATTERN = Pattern.compile("\\([^0-9)]{1,16}\\)");

    private enum VisualState {
        DOCKED_TAB,
        PEEKING_PET,
        MINI_CHAT_OPEN
    }

    private enum VoiceUiPhase {
        IDLE,
        LISTENING,
        THINKING,
        SPEAKING
    }

    private static volatile boolean running = false;
    private static volatile MossFloatingPetService activeInstance = null;

    private boolean floatingPetEnabled = false;
    private LinearLayout operatorBannerView;
    private WindowManager.LayoutParams operatorBannerLayoutParams;
    private TextView operatorStatusTextView;
    private View operatorPulseDotView;
    private ValueAnimator operatorPulseAnimator;
    private float operatorDragDownRawY = 0f;
    private int operatorDragStartY = 0;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicInteger turnSeq = new AtomicInteger(0);
    private final AtomicInteger speechGen = new AtomicInteger(0);
    private final AtomicBoolean activeCaptureStop = new AtomicBoolean(false);
    private final List<JSONObject> miniHistory = new ArrayList<>();

    private WindowManager windowManager;
    private WindowManager.LayoutParams petLayoutParams;
    private FloatingPetView petView;

    private View dismissBackdropView;
    private FrameLayout miniChatRoot;
    private WindowManager.LayoutParams miniChatLayoutParams;
    private TextView miniTitleView;
    private TextView miniModeBadgeView;
    private View miniSpeciesDotView;
    private LinearLayout miniThinkingRow;
    private TextView miniThinkingTextView;
    private final View[] thinkingDotViews = new View[3];
    private ValueAnimator thinkingDotsAnimator;
    private TextView miniSubtitleView;
    private TextView miniVoiceButton;

    // Inline smart card choice panel inside mini window
    private LinearLayout cardAskContainer;
    private CheckBox cardRememberCheckbox;
    private JSONArray pendingAskUiCommands;

    // Floating desktop card/webpage overlay (86% x 56%)
    private FrameLayout floatingCardRoot;
    private WebView floatingCardWebView;

    private ValueAnimator snapAnimator;
    private ExecutorService networkExecutor;
    private MossWakeWordEngine wakeWordEngine;
    private MediaPlayer activeMediaPlayer;
    private File activeTtsTempFile;
    private Thread activeCaptureThread;

    // Proactive background speech & anti-overlap audio state
    private TextToSpeech nativeAndroidTts;
    private volatile boolean nativeTtsReady = false;
    private volatile String pendingAndroidTtsText = null;
    private volatile int pendingAndroidTtsGen = -1;
    private AudioManager audioManager;
    private AudioFocusRequest activeAudioFocusRequest;
    private AudioManager.OnAudioFocusChangeListener audioFocusListener;
    private PowerManager.WakeLock announceWakeLock;

    // Proactive reminder bubble overlay beside pet
    private FrameLayout announceBubbleRoot;
    private WindowManager.LayoutParams announceBubbleLayoutParams;
    private Runnable announceAutoCollapseRunnable;

    // Persisted configuration
    private String currentPetName = DEFAULT_PET_NAME;
    private String currentSpecies = SPECIES_POOP_COOL;
    private int currentStageLevel = 1;
    private String currentUiTheme = THEME_CREAM;
    private String currentVoiceInputMode = VOICE_MODE_AUTO;
    private boolean currentWakeWordEnabled = false;
    private String currentCardOpenMode = CARD_MODE_ASK;
    private String currentServerUrl = DEFAULT_SERVER_URL;
    private String currentAccessToken = "";
    private String currentDeviceId = "";

    private boolean dockedRight = true;
    private float savedPosYRatio = 0.34f;
    private VisualState visualState = VisualState.DOCKED_TAB;
    private VoiceUiPhase voiceUiPhase = VoiceUiPhase.IDLE;

    private float density = 1f;
    private int tabWindowWidthPx;
    private int tabWindowHeightPx;
    private int petSizePx;
    private int miniChatWidthPx;
    private int miniChatGapPx;
    private float dragSlopPx;
    private float pttCancelSlidePx;

    // Touch gesture tracking on pet/tab
    private long downTimeMs = 0L;
    private float downRawX = 0f;
    private float downRawY = 0f;
    private int startWindowX = 0;
    private int startWindowY = 0;
    private boolean isDragging = false;
    private boolean longPressTriggered = false;

    // PTT gesture tracking
    private float pttDownRawY = 0f;
    private boolean pttRecording = false;
    private boolean pttCancelled = false;
    private long pttStartMs = 0L;
    private final ByteArrayOutputStream pttBuffer = new ByteArrayOutputStream();
    private final Object pttBufferLock = new Object();

    private final Runnable longPressRunnable = new Runnable() {
        @Override
        public void run() {
            if (!running || petView == null || isDragging) {
                return;
            }
            longPressTriggered = true;
            performPetHaptic();
            openMiniVoiceWindow(null);
        }
    };

    private final Runnable autoFoldRunnable = new Runnable() {
        @Override
        public void run() {
            if (!running || visualState != VisualState.PEEKING_PET || isDragging) {
                return;
            }
            transitionToDockedTab();
        }
    };

    public static boolean isRunning() {
        return running;
    }

    /**
     * Immediately stops any active MediaPlayer or Android TextToSpeech playback
     * on the floating pet service without spawning an Intent when already in-process.
     */
    public static void stopActiveSpeech() {
        MossFloatingPetService inst = activeInstance;
        if (inst == null) {
            return;
        }
        final int stopGen = inst.speechGen.incrementAndGet();
        inst.mainHandler.post(() -> {
            if (inst.speechGen.get() == stopGen) {
                inst.stopTtsPlaybackInternal();
            }
        });
    }

    public static void showOperatorOverlay(Context context, String statusText) {
        if (context == null || !canDrawOverlays(context)) {
            return;
        }
        final String safeStatus = !TextUtils.isEmpty(statusText)
            ? statusText.trim()
            : "\u5C0FV \u6B63\u5728\u5E2E\u4E3B\u4EBA\u64CD\u4F5C\u624B\u673A\u2026";
        MossFloatingPetService inst = activeInstance;
        if (inst != null) {
            inst.mainHandler.post(() -> inst.showOperatorBannerInternal(safeStatus));
            return;
        }
        try {
            Intent intent = new Intent(context, MossFloatingPetService.class);
            intent.setAction(ACTION_OPERATOR_SHOW);
            intent.putExtra(EXTRA_OPERATOR_STATUS, safeStatus);
            context.startService(intent);
        } catch (Throwable ignored) {
            // Safe fallback if background service start restricted
        }
    }

    public static void hideOperatorOverlay(Context context) {
        MossFloatingPetService inst = activeInstance;
        if (inst != null) {
            inst.mainHandler.post(() -> {
                inst.hideOperatorBannerInternal();
                if (!inst.floatingPetEnabled) {
                    inst.stopSelf();
                }
            });
            return;
        }
        if (context != null) {
            try {
                Intent intent = new Intent(context, MossFloatingPetService.class);
                intent.setAction(ACTION_OPERATOR_HIDE);
                context.startService(intent);
            } catch (Throwable ignored) {
                // Service not running
            }
        }
    }

    public static void saveDeviceId(Context context, String deviceId) {
        saveDeviceId(context, deviceId, null, null);
    }

    public static void saveDeviceId(
        Context context,
        String deviceId,
        String serverUrl,
        String accessToken
    ) {
        if (context == null) {
            return;
        }
        SharedPreferences.Editor editor = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit();
        if (!TextUtils.isEmpty(deviceId)) {
            editor.putString(KEY_DEVICE_ID, deviceId.trim());
        }
        if (!TextUtils.isEmpty(serverUrl)) {
            editor.putString(KEY_SERVER_URL, MossWakeWordEngine.normalizeServerUrl(serverUrl));
        }
        if (accessToken != null) {
            editor.putString(KEY_ACCESS_TOKEN, accessToken.trim());
        }
        editor.apply();

        MossFloatingPetService inst = activeInstance;
        if (inst != null) {
            inst.mainHandler.post(() -> {
                if (!TextUtils.isEmpty(deviceId)) {
                    inst.currentDeviceId = deviceId.trim();
                }
                if (!TextUtils.isEmpty(serverUrl)) {
                    inst.currentServerUrl = MossWakeWordEngine.normalizeServerUrl(serverUrl);
                }
                if (accessToken != null) {
                    inst.currentAccessToken = accessToken.trim();
                }
                inst.syncWakeWordConfig();
            });
        }
    }

    public static String getSavedDeviceId(Context context) {
        if (context == null) {
            return "";
        }
        return context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE).getString(KEY_DEVICE_ID, "");
    }

    public static boolean canDrawOverlays(Context context) {
        if (context == null) {
            return false;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        return Settings.canDrawOverlays(context);
    }

    public static JSONObject readConfigSnapshot(Context context) {
        JSONObject out = new JSONObject();
        if (context == null) {
            return out;
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        try {
            String petName = prefs.getString(KEY_PET_NAME, DEFAULT_PET_NAME);
            out.put("petName", !TextUtils.isEmpty(petName) ? petName : DEFAULT_PET_NAME);
            out.put("species", normalizeSpecies(prefs.getString(KEY_SPECIES, SPECIES_POOP_COOL)));
            out.put("stageLevel", Math.max(1, Math.min(99, prefs.getInt(KEY_STAGE_LEVEL, 1))));
            out.put("uiTheme", normalizeTheme(prefs.getString(KEY_UI_THEME, THEME_CREAM)));
            out.put("voiceInputMode", normalizeVoiceMode(prefs.getString(KEY_VOICE_INPUT_MODE, VOICE_MODE_AUTO)));
            out.put("wakeWordEnabled", prefs.getBoolean(KEY_WAKE_WORD_ENABLED, false));
            out.put("cardOpenMode", normalizeCardOpenMode(prefs.getString(KEY_CARD_OPEN_MODE, CARD_MODE_ASK)));
            out.put("serverUrl", MossWakeWordEngine.normalizeServerUrl(prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL)));
            out.put("deviceId", prefs.getString(KEY_DEVICE_ID, ""));
            out.put("hasAccessToken", !TextUtils.isEmpty(prefs.getString(KEY_ACCESS_TOKEN, "")));
            out.put("running", running);
        } catch (Exception ignored) {
            // Safe fallback
        }
        return out;
    }

    public static void saveConfigPartial(
        Context context,
        String petName,
        String species,
        Integer stageLevel,
        String uiTheme,
        String voiceInputMode,
        Boolean wakeWordEnabled,
        String cardOpenMode,
        String serverUrl,
        String accessToken,
        String deviceId
    ) {
        if (context == null) {
            return;
        }
        SharedPreferences.Editor editor = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit();
        if (!TextUtils.isEmpty(petName)) {
            editor.putString(KEY_PET_NAME, petName.trim());
        }
        if (!TextUtils.isEmpty(species)) {
            editor.putString(KEY_SPECIES, normalizeSpecies(species));
        }
        if (stageLevel != null) {
            editor.putInt(KEY_STAGE_LEVEL, Math.max(1, Math.min(99, stageLevel)));
        }
        if (!TextUtils.isEmpty(uiTheme)) {
            editor.putString(KEY_UI_THEME, normalizeTheme(uiTheme));
        }
        if (!TextUtils.isEmpty(voiceInputMode)) {
            editor.putString(KEY_VOICE_INPUT_MODE, normalizeVoiceMode(voiceInputMode));
        }
        if (wakeWordEnabled != null) {
            editor.putBoolean(KEY_WAKE_WORD_ENABLED, wakeWordEnabled);
        }
        if (!TextUtils.isEmpty(cardOpenMode)) {
            editor.putString(KEY_CARD_OPEN_MODE, normalizeCardOpenMode(cardOpenMode));
        }
        if (!TextUtils.isEmpty(serverUrl)) {
            editor.putString(KEY_SERVER_URL, MossWakeWordEngine.normalizeServerUrl(serverUrl));
        }
        if (accessToken != null) {
            editor.putString(KEY_ACCESS_TOKEN, accessToken.trim());
        }
        if (!TextUtils.isEmpty(deviceId)) {
            editor.putString(KEY_DEVICE_ID, deviceId.trim());
        }
        editor.apply();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        density = getResources().getDisplayMetrics().density;
        tabWindowWidthPx = dpToPx(TAB_WINDOW_W_DP);
        tabWindowHeightPx = dpToPx(TAB_WINDOW_H_DP);
        petSizePx = dpToPx(PET_SIZE_DP);
        miniChatWidthPx = dpToPx(MINI_CHAT_WIDTH_DP);
        miniChatGapPx = dpToPx(MINI_CHAT_GAP_DP);
        dragSlopPx = DRAG_SLOP_DP * density;
        pttCancelSlidePx = PTT_CANCEL_SLIDE_DP * density;

        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        audioFocusListener = focusChange -> {
            if (focusChange == AudioManager.AUDIOFOCUS_LOSS
                    || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                mainHandler.post(this::stopTtsPlayback);
            }
        };
        networkExecutor = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "voo-mini-net");
            t.setDaemon(true);
            return t;
        });

        loadSavedConfig();
        wakeWordEngine = new MossWakeWordEngine(this, this::handleWakeWordMatched);
        syncWakeWordConfig();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;

        if (ACTION_STOP.equals(action)) {
            floatingPetEnabled = false;
            cleanupAllOverlaysAndMedia();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_STOP_SPEECH.equals(action)) {
            stopTtsPlayback();
            if (!floatingPetEnabled) {
                removeAnnounceBubbleOnly();
                if (operatorBannerView == null) {
                    cleanupAllOverlaysAndMedia();
                    stopSelf();
                }
                return START_NOT_STICKY;
            }
            return START_STICKY;
        }

        if (ACTION_PROACTIVE_ANNOUNCE.equals(action)) {
            // Satisfy Android O+ foreground-service promise immediately with mediaPlayback type
            tryStartForegroundSafely(true);
            handleProactiveAnnounce(intent);
            return floatingPetEnabled ? START_STICKY : START_NOT_STICKY;
        }

        if (ACTION_SYNC_CONFIG.equals(action)) {
            applyConfigFromIntent(intent);
            syncWakeWordConfig();
            if (!floatingPetEnabled && operatorBannerView == null) {
                stopSelf();
                return START_NOT_STICKY;
            }
            return floatingPetEnabled ? START_STICKY : START_NOT_STICKY;
        }

        if (ACTION_OPERATOR_SHOW.equals(action)) {
            if (!canDrawOverlays(this)) {
                if (!floatingPetEnabled) {
                    stopSelf();
                }
                return START_NOT_STICKY;
            }
            String status = intent != null ? intent.getStringExtra(EXTRA_OPERATOR_STATUS) : null;
            showOperatorBannerInternal(status);
            return floatingPetEnabled ? START_STICKY : START_NOT_STICKY;
        }

        if (ACTION_OPERATOR_HIDE.equals(action)) {
            hideOperatorBannerInternal();
            if (!floatingPetEnabled) {
                stopSelf();
            }
            return floatingPetEnabled ? START_STICKY : START_NOT_STICKY;
        }

        if (!canDrawOverlays(this)) {
            floatingPetEnabled = false;
            cleanupAllOverlaysAndMedia();
            stopSelf();
            return START_NOT_STICKY;
        }

        floatingPetEnabled = true;
        tryStartForegroundSafely();

        if (intent != null) {
            applyConfigFromIntent(intent);
        } else {
            loadSavedConfig();
        }

        ensurePetOverlayAttached();
        refreshVisualAppearance();
        syncWakeWordLifecycle();

        return START_STICKY;
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (!running || petView == null || petLayoutParams == null) {
            return;
        }
        mainHandler.post(() -> {
            if (!running || petView == null || petLayoutParams == null) {
                return;
            }
            int screenW = getScreenWidth();
            int screenH = getScreenHeight();
            int curW = petLayoutParams.width;
            int curH = petLayoutParams.height;
            petLayoutParams.x = dockedRight ? Math.max(0, screenW - curW) : 0;
            petLayoutParams.y = clampY(petLayoutParams.y, curH, screenH);
            safeUpdateViewLayout(petView, petLayoutParams);
            if (visualState == VisualState.MINI_CHAT_OPEN) {
                positionMiniChatBesidePet();
            }
            if (announceBubbleRoot != null && announceBubbleLayoutParams != null) {
                int h = announceBubbleRoot.getHeight() > 0 ? announceBubbleRoot.getHeight() : dpToPx(108f);
                computeAnnounceBubblePosition(h);
                safeUpdateViewLayout(announceBubbleRoot, announceBubbleLayoutParams);
            }
        });
    }

    @Override
    public void onDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        running = false;
        floatingPetEnabled = false;
        mainHandler.removeCallbacksAndMessages(null);
        cleanupAllOverlaysAndMedia();
        shutdownAndroidTtsSafely();
        if (wakeWordEngine != null) {
            wakeWordEngine.stop();
            wakeWordEngine = null;
        }
        if (networkExecutor != null) {
            try {
                networkExecutor.shutdownNow();
            } catch (Exception ignored) {
                // Safe shutdown
            }
            networkExecutor = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // -------------------------------------------------------------------------
    // Foreground Service Setup
    // -------------------------------------------------------------------------

    private void tryStartForegroundSafely() {
        tryStartForegroundSafely(false);
    }

    private void tryStartForegroundSafely(boolean forProactiveAnnounce) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    NotificationChannel channel = new NotificationChannel(
                        GUARD_CHANNEL_ID,
                        GUARD_CHANNEL_NAME,
                        NotificationManager.IMPORTANCE_MIN
                    );
                    channel.setDescription(GUARD_NOTIFICATION_TEXT);
                    channel.setSound(null, null);
                    channel.enableVibration(false);
                    channel.setShowBadge(false);
                    nm.createNotificationChannel(channel);
                }
            }

            Intent launchIntent = new Intent(this, MainActivity.class);
            launchIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                GUARD_NOTIFICATION_ID,
                launchIntent,
                pendingFlags
            );

            int smallIcon = getApplicationInfo().icon != 0
                ? getApplicationInfo().icon
                : R.mipmap.ic_launcher;

            Notification notif = new NotificationCompat.Builder(this, GUARD_CHANNEL_ID)
                .setSmallIcon(smallIcon)
                .setContentTitle(currentPetName + " \u684C\u9762\u5B88\u62A4\u4E2D")
                .setContentText(GUARD_NOTIFICATION_TEXT)
                .setOngoing(true)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setContentIntent(contentIntent)
                .build();

            if (forProactiveAnnounce) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    try {
                        startForeground(
                            GUARD_NOTIFICATION_ID,
                            notif,
                            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                        );
                    } catch (Throwable fgsTypeErr) {
                        startForeground(GUARD_NOTIFICATION_ID, notif);
                    }
                } else {
                    startForeground(GUARD_NOTIFICATION_ID, notif);
                }
                return;
            }

            boolean hasMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                if (hasMic) {
                    try {
                        startForeground(
                            GUARD_NOTIFICATION_ID,
                            notif,
                            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                        );
                    } catch (Throwable micFgsErr) {
                        startForeground(
                            GUARD_NOTIFICATION_ID,
                            notif,
                            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                        );
                    }
                } else {
                    startForeground(
                        GUARD_NOTIFICATION_ID,
                        notif,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    );
                }
            } else {
                startForeground(GUARD_NOTIFICATION_ID, notif);
            }
        } catch (Throwable ignored) {
            // Fall back safely as regular overlay service without crashing
        }
    }

    // -------------------------------------------------------------------------
    // Config Persistence & Wake-Word Coordination
    // -------------------------------------------------------------------------

    private void loadSavedConfig() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String savedName = prefs.getString(KEY_PET_NAME, DEFAULT_PET_NAME);
        currentPetName = !TextUtils.isEmpty(savedName) ? savedName.trim() : DEFAULT_PET_NAME;
        currentSpecies = normalizeSpecies(prefs.getString(KEY_SPECIES, SPECIES_POOP_COOL));
        currentStageLevel = Math.max(1, Math.min(99, prefs.getInt(KEY_STAGE_LEVEL, 1)));
        currentUiTheme = normalizeTheme(prefs.getString(KEY_UI_THEME, THEME_CREAM));
        currentVoiceInputMode = normalizeVoiceMode(prefs.getString(KEY_VOICE_INPUT_MODE, VOICE_MODE_AUTO));
        currentWakeWordEnabled = prefs.getBoolean(KEY_WAKE_WORD_ENABLED, false);
        currentCardOpenMode = normalizeCardOpenMode(prefs.getString(KEY_CARD_OPEN_MODE, CARD_MODE_ASK));
        String rawServer = prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL);
        currentServerUrl = !TextUtils.isEmpty(rawServer)
            ? MossWakeWordEngine.normalizeServerUrl(rawServer)
            : DEFAULT_SERVER_URL;
        if (TextUtils.isEmpty(currentServerUrl)) {
            currentServerUrl = DEFAULT_SERVER_URL;
        }
        currentAccessToken = prefs.getString(KEY_ACCESS_TOKEN, "");
        currentDeviceId = prefs.getString(KEY_DEVICE_ID, "");
        if (TextUtils.isEmpty(currentDeviceId)) {
            currentDeviceId = "voo-android-" + UUID.randomUUID().toString().substring(0, 12);
            prefs.edit().putString(KEY_DEVICE_ID, currentDeviceId).apply();
        }
        dockedRight = prefs.getBoolean(KEY_DOCK_RIGHT, true);
        savedPosYRatio = prefs.getFloat(KEY_POS_Y_RATIO, 0.34f);
    }

    private void applyConfigFromIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String petName = intent.getStringExtra(EXTRA_PET_NAME);
        if (!TextUtils.isEmpty(petName)) {
            currentPetName = petName.trim();
        }
        String species = intent.getStringExtra(EXTRA_SPECIES);
        if (!TextUtils.isEmpty(species)) {
            currentSpecies = normalizeSpecies(species);
        }
        if (intent.hasExtra(EXTRA_STAGE_LEVEL)) {
            currentStageLevel = Math.max(1, Math.min(99, intent.getIntExtra(EXTRA_STAGE_LEVEL, currentStageLevel)));
        } else {
            String stageLabel = intent.getStringExtra(EXTRA_STAGE_LABEL);
            int parsed = parseLevelFromLabel(stageLabel);
            if (parsed > 0) {
                currentStageLevel = parsed;
            }
        }
        String theme = intent.getStringExtra(EXTRA_UI_THEME);
        if (!TextUtils.isEmpty(theme)) {
            currentUiTheme = normalizeTheme(theme);
        }
        String voiceMode = intent.getStringExtra(EXTRA_VOICE_INPUT_MODE);
        if (!TextUtils.isEmpty(voiceMode)) {
            currentVoiceInputMode = normalizeVoiceMode(voiceMode);
        }
        if (intent.hasExtra(EXTRA_WAKE_WORD_ENABLED)) {
            currentWakeWordEnabled = intent.getBooleanExtra(EXTRA_WAKE_WORD_ENABLED, currentWakeWordEnabled);
        }
        String cardMode = intent.getStringExtra(EXTRA_CARD_OPEN_MODE);
        if (!TextUtils.isEmpty(cardMode)) {
            currentCardOpenMode = normalizeCardOpenMode(cardMode);
        }
        String serverUrl = intent.getStringExtra(EXTRA_SERVER_URL);
        if (!TextUtils.isEmpty(serverUrl)) {
            currentServerUrl = MossWakeWordEngine.normalizeServerUrl(serverUrl);
        }
        if (intent.hasExtra(EXTRA_ACCESS_TOKEN)) {
            String token = intent.getStringExtra(EXTRA_ACCESS_TOKEN);
            currentAccessToken = token != null ? token.trim() : "";
        }
        String deviceId = intent.getStringExtra(EXTRA_DEVICE_ID);
        if (!TextUtils.isEmpty(deviceId)) {
            currentDeviceId = deviceId.trim();
        }
        persistFullConfig();
    }

    private void persistFullConfig() {
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
            .edit()
            .putString(KEY_PET_NAME, currentPetName)
            .putString(KEY_SPECIES, currentSpecies)
            .putInt(KEY_STAGE_LEVEL, currentStageLevel)
            .putString(KEY_UI_THEME, currentUiTheme)
            .putString(KEY_VOICE_INPUT_MODE, currentVoiceInputMode)
            .putBoolean(KEY_WAKE_WORD_ENABLED, currentWakeWordEnabled)
            .putString(KEY_CARD_OPEN_MODE, currentCardOpenMode)
            .putString(KEY_SERVER_URL, currentServerUrl)
            .putString(KEY_ACCESS_TOKEN, currentAccessToken)
            .putString(KEY_DEVICE_ID, currentDeviceId)
            .apply();
    }

    private void saveDockPosition(boolean dockRight, float yRatio) {
        this.dockedRight = dockRight;
        this.savedPosYRatio = Math.max(0.05f, Math.min(0.88f, yRatio));
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_DOCK_RIGHT, this.dockedRight)
            .putFloat(KEY_POS_Y_RATIO, this.savedPosYRatio)
            .apply();
    }

    private void syncWakeWordConfig() {
        if (wakeWordEngine != null) {
            wakeWordEngine.updateConfig(currentPetName, currentServerUrl, currentAccessToken, currentDeviceId);
        }
    }

    private void syncWakeWordLifecycle() {
        if (wakeWordEngine == null) {
            return;
        }
        syncWakeWordConfig();
        if (!currentWakeWordEnabled || !running) {
            wakeWordEngine.stop();
            return;
        }
        if (visualState == VisualState.MINI_CHAT_OPEN) {
            wakeWordEngine.pause();
            return;
        }
        if (wakeWordEngine.isRunning()) {
            wakeWordEngine.resume();
        } else {
            wakeWordEngine.start();
        }
    }

    private void handleWakeWordMatched(String fullTranscript, String trailingCommand) {
        if (!running || !currentWakeWordEnabled) {
            return;
        }
        performPetHaptic();
        if (visualState == VisualState.MINI_CHAT_OPEN) {
            if (!TextUtils.isEmpty(trailingCommand)) {
                submitTranscriptToChat(trailingCommand);
            }
            return;
        }
        openMiniVoiceWindow(trailingCommand);
    }

    // -------------------------------------------------------------------------
    // State 1 & 2: Docked Matte-Silicone Edge Tab & Frameless Peeking Pet
    // -------------------------------------------------------------------------

    @SuppressWarnings("deprecation")
    private int getOverlayWindowType() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;
    }

    @SuppressLint("ClickableViewAccessibility")
    private void ensurePetOverlayAttached() {
        if (petView != null || windowManager == null || !canDrawOverlays(this)) {
            return;
        }

        visualState = VisualState.DOCKED_TAB;
        petLayoutParams = new WindowManager.LayoutParams(
            tabWindowWidthPx,
            tabWindowHeightPx,
            getOverlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        );
        petLayoutParams.gravity = Gravity.TOP | Gravity.START;

        int screenW = getScreenWidth();
        int screenH = getScreenHeight();
        petLayoutParams.x = dockedRight ? Math.max(0, screenW - tabWindowWidthPx) : 0;
        petLayoutParams.y = clampY(Math.round(screenH * savedPosYRatio), tabWindowHeightPx, screenH);

        petView = new FloatingPetView(this);
        petView.configure(currentPetName, currentSpecies, currentUiTheme, dockedRight, visualState);
        petView.setOnTouchListener((v, event) -> handlePetTouch(event));

        try {
            windowManager.addView(petView, petLayoutParams);
            running = true;
            petView.startBreathing();
        } catch (Exception e) {
            petView = null;
            petLayoutParams = null;
            running = false;
            if (floatingPetEnabled) {
                stopSelf();
            }
        }
    }

    private void refreshVisualAppearance() {
        if (petView != null) {
            petView.configure(currentPetName, currentSpecies, currentUiTheme, dockedRight, visualState);
        }
        if (visualState == VisualState.MINI_CHAT_OPEN && miniChatRoot != null) {
            applyThemeToMiniChatCard();
            if (miniTitleView != null) {
                miniTitleView.setText(currentPetName);
            }
            if (miniModeBadgeView != null) {
                miniModeBadgeView.setText(
                    VOICE_MODE_PTT.equals(currentVoiceInputMode) ? "\u6309\u4F4F\u8BF4" : "\u81EA\u52A8\u542C"
                );
            }
            updateVoiceButtonForCurrentMode();
        }
    }

    private void transitionToDockedTab() {
        mainHandler.removeCallbacks(autoFoldRunnable);
        cancelSnapAnimator();
        visualState = VisualState.DOCKED_TAB;
        if (petView == null || petLayoutParams == null) {
            return;
        }
        int screenW = getScreenWidth();
        int screenH = getScreenHeight();
        int centerY = petLayoutParams.y + (petLayoutParams.height / 2);

        petLayoutParams.width = tabWindowWidthPx;
        petLayoutParams.height = tabWindowHeightPx;
        petLayoutParams.x = dockedRight ? Math.max(0, screenW - tabWindowWidthPx) : 0;
        petLayoutParams.y = clampY(centerY - (tabWindowHeightPx / 2), tabWindowHeightPx, screenH);

        petView.configure(currentPetName, currentSpecies, currentUiTheme, dockedRight, visualState);
        safeUpdateViewLayout(petView, petLayoutParams);
        syncWakeWordLifecycle();
    }

    private void transitionToPeekingPet(boolean scheduleAutoFold) {
        mainHandler.removeCallbacks(autoFoldRunnable);
        cancelSnapAnimator();
        visualState = VisualState.PEEKING_PET;
        if (petView == null || petLayoutParams == null) {
            return;
        }
        int screenW = getScreenWidth();
        int screenH = getScreenHeight();
        int centerY = petLayoutParams.y + (petLayoutParams.height / 2);

        petLayoutParams.width = petSizePx;
        petLayoutParams.height = petSizePx;
        petLayoutParams.x = dockedRight ? Math.max(0, screenW - petSizePx) : 0;
        petLayoutParams.y = clampY(centerY - (petSizePx / 2), petSizePx, screenH);

        petView.configure(currentPetName, currentSpecies, currentUiTheme, dockedRight, visualState);
        safeUpdateViewLayout(petView, petLayoutParams);
        petView.playPeekPopBounce();

        if (scheduleAutoFold) {
            scheduleAutoFoldTimer();
        }
    }

    private void scheduleAutoFoldTimer() {
        mainHandler.removeCallbacks(autoFoldRunnable);
        if (visualState == VisualState.PEEKING_PET) {
            mainHandler.postDelayed(autoFoldRunnable, AUTO_FOLD_DELAY_MS);
        }
    }

    private boolean handlePetTouch(MotionEvent event) {
        if (event == null || petLayoutParams == null || petView == null || windowManager == null) {
            return false;
        }

        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                cancelSnapAnimator();
                mainHandler.removeCallbacks(autoFoldRunnable);
                downTimeMs = SystemClock.uptimeMillis();
                downRawX = event.getRawX();
                downRawY = event.getRawY();
                startWindowX = petLayoutParams.x;
                startWindowY = petLayoutParams.y;
                isDragging = false;
                longPressTriggered = false;
                mainHandler.removeCallbacks(longPressRunnable);
                if (visualState != VisualState.MINI_CHAT_OPEN) {
                    mainHandler.postDelayed(longPressRunnable, LONG_PRESS_MS);
                }
                return true;

            case MotionEvent.ACTION_MOVE:
                if (longPressTriggered) {
                    return true;
                }
                float dx = event.getRawX() - downRawX;
                float dy = event.getRawY() - downRawY;
                if (!isDragging && Math.hypot(dx, dy) > dragSlopPx) {
                    isDragging = true;
                    mainHandler.removeCallbacks(longPressRunnable);
                    removeAnnounceBubbleOnly();
                    if (visualState == VisualState.MINI_CHAT_OPEN) {
                        closeMiniVoiceWindow(false);
                    }
                    if (visualState == VisualState.DOCKED_TAB) {
                        // Expand seamlessly into frameless peeking pet while dragging
                        int prevCenterX = startWindowX + (petLayoutParams.width / 2);
                        int prevCenterY = startWindowY + (petLayoutParams.height / 2);
                        visualState = VisualState.PEEKING_PET;
                        petLayoutParams.width = petSizePx;
                        petLayoutParams.height = petSizePx;
                        startWindowX = prevCenterX - (petSizePx / 2);
                        startWindowY = prevCenterY - (petSizePx / 2);
                        petView.configure(currentPetName, currentSpecies, currentUiTheme, dockedRight, visualState);
                    }
                }
                if (isDragging) {
                    int screenW = getScreenWidth();
                    int screenH = getScreenHeight();
                    int minX = -dpToPx(6f);
                    int maxX = Math.max(minX, screenW - petLayoutParams.width + dpToPx(6f));
                    petLayoutParams.x = Math.max(minX, Math.min(maxX, startWindowX + Math.round(dx)));
                    petLayoutParams.y = clampY(startWindowY + Math.round(dy), petLayoutParams.height, screenH);
                    safeUpdateViewLayout(petView, petLayoutParams);
                }
                return true;

            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                mainHandler.removeCallbacks(longPressRunnable);
                if (longPressTriggered) {
                    longPressTriggered = false;
                    return true;
                }
                long elapsed = SystemClock.uptimeMillis() - downTimeMs;
                if (!isDragging && elapsed < SHORT_TAP_MAX_MS) {
                    if (visualState == VisualState.DOCKED_TAB) {
                        transitionToPeekingPet(true);
                    } else if (visualState == VisualState.PEEKING_PET) {
                        petView.playTapSquashBounce();
                        scheduleAutoFoldTimer();
                    } else if (visualState == VisualState.MINI_CHAT_OPEN) {
                        petView.playTapSquashBounce();
                    }
                } else if (isDragging) {
                    animatePetSnapToEdge();
                } else if (visualState == VisualState.PEEKING_PET) {
                    scheduleAutoFoldTimer();
                }
                isDragging = false;
                return true;

            default:
                return false;
        }
    }

    private void animatePetSnapToEdge() {
        if (petLayoutParams == null || petView == null) {
            return;
        }
        cancelSnapAnimator();

        int screenW = getScreenWidth();
        int screenH = getScreenHeight();
        int curW = petLayoutParams.width;
        int curH = petLayoutParams.height;
        int centerX = petLayoutParams.x + (curW / 2);
        boolean nextRight = centerX >= (screenW / 2);
        int targetX = nextRight ? Math.max(0, screenW - curW) : 0;
        int clampedY = clampY(petLayoutParams.y, curH, screenH);
        petLayoutParams.y = clampedY;

        saveDockPosition(nextRight, screenH > 0 ? ((float) clampedY / (float) screenH) : 0.34f);
        petView.configure(currentPetName, currentSpecies, currentUiTheme, dockedRight, visualState);

        int fromX = petLayoutParams.x;
        if (fromX == targetX) {
            safeUpdateViewLayout(petView, petLayoutParams);
            scheduleAutoFoldTimer();
            return;
        }

        snapAnimator = ValueAnimator.ofInt(fromX, targetX);
        snapAnimator.setDuration(SNAP_DURATION_MS);
        snapAnimator.setInterpolator(new OvershootInterpolator(0.85f));
        snapAnimator.addUpdateListener(anim -> {
            if (petLayoutParams == null || petView == null || !running) {
                return;
            }
            petLayoutParams.x = (Integer) anim.getAnimatedValue();
            safeUpdateViewLayout(petView, petLayoutParams);
        });
        snapAnimator.start();
        scheduleAutoFoldTimer();
    }

    private void cancelSnapAnimator() {
        if (snapAnimator != null) {
            snapAnimator.cancel();
            snapAnimator = null;
        }
    }

    // -------------------------------------------------------------------------
    // State 3: Compact Mini Floating Voice Window Beside the Pet
    // -------------------------------------------------------------------------

    @SuppressLint("ClickableViewAccessibility")
    private void openMiniVoiceWindow(String trailingWakeCommand) {
        if (!running || windowManager == null || petView == null || petLayoutParams == null) {
            return;
        }

        // Pause background wake word immediately so AudioRecord is free for Mini Voice Window
        if (wakeWordEngine != null) {
            wakeWordEngine.pause();
        }
        mainHandler.removeCallbacks(autoFoldRunnable);
        cancelSnapAnimator();
        removeAnnounceBubbleOnly();
        stopActiveCapture();
        stopTtsPlayback();

        // 1. Expand pet cleanly to frameless 60dp x 60dp peeking mascot at screen edge
        int screenW = getScreenWidth();
        int screenH = getScreenHeight();
        int centerY = petLayoutParams.y + (petLayoutParams.height / 2);

        visualState = VisualState.MINI_CHAT_OPEN;
        petLayoutParams.width = petSizePx;
        petLayoutParams.height = petSizePx;
        petLayoutParams.x = dockedRight ? Math.max(0, screenW - petSizePx) : 0;
        petLayoutParams.y = clampY(centerY - (petSizePx / 2), petSizePx, screenH);
        petView.configure(currentPetName, currentSpecies, currentUiTheme, dockedRight, visualState);

        // 2. Attach full-screen transparent dismiss backdrop (tapping anywhere outside closes mini chat)
        attachDismissBackdrop();

        // 3. Build & attach compact 236dp Mini Voice Window adjacent to the pet
        buildAndAttachMiniChatCard();

        // 4. Keep pet above the dismiss backdrop in the same UI frame (zero flicker)
        bringPetAboveBackdrop();
        petView.playPeekPopBounce();

        // 5. Kick off voice turn or listening right away
        if (!TextUtils.isEmpty(trailingWakeCommand)) {
            submitTranscriptToChat(trailingWakeCommand.trim());
        } else if (VOICE_MODE_AUTO.equals(currentVoiceInputMode)) {
            if (MossWakeWordEngine.hasRecordAudioPermission(this)) {
                startAutoVadCapture();
            } else {
                setVoicePhase(VoiceUiPhase.IDLE, "\u8BF7\u5148\u5F00\u542F\u9EA6\u514B\u98CE\u6743\u9650");
            }
        } else {
            setVoicePhase(VoiceUiPhase.IDLE, "\u6309\u4F4F\u4E0B\u65B9\u6309\u94AE\u548C\u6211\u8BF4\u8BDD");
        }
    }

    private void attachDismissBackdrop() {
        if (dismissBackdropView != null || windowManager == null) {
            return;
        }
        View backdrop = new View(this);
        backdrop.setBackgroundColor(Color.TRANSPARENT);
        backdrop.setOnClickListener(v -> closeMiniVoiceWindow(true));

        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            getOverlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        lp.gravity = Gravity.TOP | Gravity.START;

        try {
            windowManager.addView(backdrop, lp);
            dismissBackdropView = backdrop;
        } catch (Exception ignored) {
            dismissBackdropView = null;
        }
    }

    private void bringPetAboveBackdrop() {
        if (windowManager == null || petView == null || petLayoutParams == null) {
            return;
        }
        try {
            windowManager.removeViewImmediate(petView);
            windowManager.addView(petView, petLayoutParams);
        } catch (Exception ignored) {
            safeUpdateViewLayout(petView, petLayoutParams);
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private void buildAndAttachMiniChatCard() {
        removeMiniChatCardOnly();
        if (windowManager == null) {
            return;
        }

        FrameLayout root = new FrameLayout(this);
        root.setClickable(true); // Prevent taps inside card from falling through

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dpToPx(13f), dpToPx(11f), dpToPx(13f), dpToPx(11f));
        col.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        // --- Top Micro-Row: species dot + petName + mode badge + compact ↗ button ---
        LinearLayout topRow = new LinearLayout(this);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);
        topRow.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        View dot = new View(this);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dpToPx(7f), dpToPx(7f));
        dotLp.setMarginEnd(dpToPx(6f));
        dot.setLayoutParams(dotLp);
        miniSpeciesDotView = dot;

        TextView tvName = new TextView(this);
        tvName.setText(currentPetName);
        tvName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvName.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        tvName.setSingleLine(true);
        tvName.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams nameLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        nameLp.setMarginEnd(dpToPx(6f));
        tvName.setLayoutParams(nameLp);
        miniTitleView = tvName;

        TextView tvBadge = new TextView(this);
        tvBadge.setText(VOICE_MODE_PTT.equals(currentVoiceInputMode) ? "\u6309\u4F4F\u8BF4" : "\u81EA\u52A8\u542C");
        tvBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.5f);
        tvBadge.setPadding(dpToPx(6f), dpToPx(2f), dpToPx(6f), dpToPx(2f));
        tvBadge.setSingleLine(true);
        tvBadge.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        miniModeBadgeView = tvBadge;

        View spacer = new View(this);
        spacer.setLayoutParams(new LinearLayout.LayoutParams(0, 1, 1f));

        TextView btnOpenApp = new TextView(this);
        btnOpenApp.setText("\u2197");
        btnOpenApp.setContentDescription("\u6253\u5F00\u4E3B App");
        btnOpenApp.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        btnOpenApp.setTypeface(Typeface.DEFAULT_BOLD);
        btnOpenApp.setGravity(Gravity.CENTER);
        btnOpenApp.setLayoutParams(new LinearLayout.LayoutParams(dpToPx(24f), dpToPx(24f)));
        btnOpenApp.setOnClickListener(v -> {
            closeMiniVoiceWindow(true);
            launchMainApp(null);
        });
        btnOpenApp.setTag("open_app_btn");

        topRow.addView(dot);
        topRow.addView(tvName);
        topRow.addView(tvBadge);
        topRow.addView(spacer);
        topRow.addView(btnOpenApp);
        col.addView(topRow);

        // --- Thinking Indicator Row: 3 animated breathing dots + 1 warm-amber line (10.5sp) ---
        LinearLayout thinkingRow = new LinearLayout(this);
        thinkingRow.setOrientation(LinearLayout.HORIZONTAL);
        thinkingRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams thinkLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        thinkLp.topMargin = dpToPx(9f);
        thinkLp.bottomMargin = dpToPx(2f);
        thinkingRow.setLayoutParams(thinkLp);
        thinkingRow.setVisibility(View.GONE);

        LinearLayout dotsGroup = new LinearLayout(this);
        dotsGroup.setOrientation(LinearLayout.HORIZONTAL);
        dotsGroup.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams dotsGroupLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        dotsGroupLp.setMarginEnd(dpToPx(6f));
        dotsGroup.setLayoutParams(dotsGroupLp);

        for (int i = 0; i < 3; i++) {
            View d = new View(this);
            LinearLayout.LayoutParams dLp = new LinearLayout.LayoutParams(dpToPx(5f), dpToPx(5f));
            if (i < 2) {
                dLp.setMarginEnd(dpToPx(3.5f));
            }
            d.setLayoutParams(dLp);
            thinkingDotViews[i] = d;
            dotsGroup.addView(d);
        }

        TextView tvThinking = new TextView(this);
        tvThinking.setText("\u6B63\u5728\u6574\u7406\u601D\u8DEF\u2026");
        tvThinking.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        tvThinking.setMaxLines(2);
        tvThinking.setEllipsize(TextUtils.TruncateAt.END);
        tvThinking.setLayoutParams(new LinearLayout.LayoutParams(
            0,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            1f
        ));
        miniThinkingTextView = tvThinking;

        thinkingRow.addView(dotsGroup);
        thinkingRow.addView(tvThinking);
        miniThinkingRow = thinkingRow;
        col.addView(thinkingRow);

        // --- Concise 1-2 line Subtitle Area (maxLines = 3, ellipsize END) ---
        TextView tvSub = new TextView(this);
        tvSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvSub.setMaxLines(3);
        tvSub.setEllipsize(TextUtils.TruncateAt.END);
        tvSub.setLineSpacing(0f, 1.22f);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        subLp.topMargin = dpToPx(8f);
        tvSub.setLayoutParams(subLp);
        miniSubtitleView = tvSub;
        col.addView(tvSub);

        // --- Inline Smart Card Choice Panel (hidden unless cardOpenMode == "ask") ---
        LinearLayout askBox = new LinearLayout(this);
        askBox.setOrientation(LinearLayout.VERTICAL);
        askBox.setPadding(dpToPx(9f), dpToPx(8f), dpToPx(9f), dpToPx(8f));
        LinearLayout.LayoutParams askLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        askLp.topMargin = dpToPx(8f);
        askBox.setLayoutParams(askLp);
        askBox.setVisibility(View.GONE);
        askBox.setTag("card_ask_box");

        TextView tvAskPrompt = new TextView(this);
        tvAskPrompt.setText("\u9700\u8981\u5C55\u793A\u8BE6\u60C5\u5361\u7247\uFF0C\u600E\u4E48\u6253\u5F00\uFF1F");
        tvAskPrompt.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.2f);
        tvAskPrompt.setTypeface(Typeface.DEFAULT_BOLD);
        tvAskPrompt.setTag("card_ask_prompt");
        askBox.addView(tvAskPrompt);

        CheckBox cbRemember = new CheckBox(this);
        cbRemember.setText("\u8BB0\u4F4F\u6211\u7684\u9009\u62E9\uFF0C\u4EE5\u540E\u9ED8\u8BA4");
        cbRemember.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        LinearLayout.LayoutParams cbLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cbLp.topMargin = dpToPx(3f);
        cbRemember.setLayoutParams(cbLp);
        cardRememberCheckbox = cbRemember;
        askBox.addView(cbRemember);

        LinearLayout askBtnRow = new LinearLayout(this);
        askBtnRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams btnRowLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        btnRowLp.topMargin = dpToPx(6f);
        askBtnRow.setLayoutParams(btnRowLp);

        TextView btnCardApp = new TextView(this);
        btnCardApp.setText("\u6253\u5F00\u4E3B App");
        btnCardApp.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        btnCardApp.setTypeface(Typeface.DEFAULT_BOLD);
        btnCardApp.setGravity(Gravity.CENTER);
        btnCardApp.setPadding(dpToPx(8f), dpToPx(7f), dpToPx(8f), dpToPx(7f));
        LinearLayout.LayoutParams btnAppLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        btnAppLp.setMarginEnd(dpToPx(6f));
        btnCardApp.setLayoutParams(btnAppLp);
        btnCardApp.setTag("card_btn_app");
        btnCardApp.setOnClickListener(v -> handleCardChoice(CARD_MODE_APP));

        TextView btnCardOverlay = new TextView(this);
        btnCardOverlay.setText("\u684C\u9762\u60AC\u6D6E\u67E5\u770B");
        btnCardOverlay.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        btnCardOverlay.setTypeface(Typeface.DEFAULT_BOLD);
        btnCardOverlay.setGravity(Gravity.CENTER);
        btnCardOverlay.setPadding(dpToPx(8f), dpToPx(7f), dpToPx(8f), dpToPx(7f));
        btnCardOverlay.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        btnCardOverlay.setTag("card_btn_overlay");
        btnCardOverlay.setOnClickListener(v -> handleCardChoice(CARD_MODE_OVERLAY));

        askBtnRow.addView(btnCardApp);
        askBtnRow.addView(btnCardOverlay);
        askBox.addView(askBtnRow);
        cardAskContainer = askBox;
        col.addView(askBox);

        // --- Bottom Voice Control Pill ---
        TextView voiceBtn = new TextView(this);
        voiceBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        voiceBtn.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        voiceBtn.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams voiceLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dpToPx(34f)
        );
        voiceLp.topMargin = dpToPx(10f);
        voiceBtn.setLayoutParams(voiceLp);
        miniVoiceButton = voiceBtn;
        col.addView(voiceBtn);

        root.addView(col);
        miniChatRoot = root;

        miniChatLayoutParams = new WindowManager.LayoutParams(
            miniChatWidthPx,
            WindowManager.LayoutParams.WRAP_CONTENT,
            getOverlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        miniChatLayoutParams.gravity = Gravity.TOP | Gravity.START;

        applyThemeToMiniChatCard();
        updateVoiceButtonForCurrentMode();
        computeMiniChatPosition(dpToPx(124f));

        root.addOnLayoutChangeListener((v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int measuredH = bottom - top;
            if (measuredH > 0 && miniChatRoot != null && miniChatLayoutParams != null) {
                int oldY = miniChatLayoutParams.y;
                computeMiniChatPosition(measuredH);
                if (miniChatLayoutParams.y != oldY) {
                    safeUpdateViewLayout(miniChatRoot, miniChatLayoutParams);
                }
            }
        });

        try {
            windowManager.addView(root, miniChatLayoutParams);
            root.setAlpha(0f);
            root.setScaleX(0.92f);
            root.setScaleY(0.92f);
            root.animate()
                .alpha(1f)
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(190L)
                .setInterpolator(new DecelerateInterpolator(1.6f))
                .start();
        } catch (Exception ignored) {
            miniChatRoot = null;
            miniChatLayoutParams = null;
        }
    }

    private void positionMiniChatBesidePet() {
        if (miniChatRoot == null || miniChatLayoutParams == null) {
            return;
        }
        int h = miniChatRoot.getHeight() > 0 ? miniChatRoot.getHeight() : dpToPx(128f);
        computeMiniChatPosition(h);
        safeUpdateViewLayout(miniChatRoot, miniChatLayoutParams);
    }

    private void computeMiniChatPosition(int cardHeightPx) {
        if (miniChatLayoutParams == null || petLayoutParams == null) {
            return;
        }
        int screenW = getScreenWidth();
        int screenH = getScreenHeight();
        int marginX = dpToPx(8f);

        int chatX;
        if (dockedRight) {
            chatX = petLayoutParams.x - miniChatGapPx - miniChatWidthPx;
            chatX = Math.max(marginX, chatX);
        } else {
            chatX = petLayoutParams.x + petLayoutParams.width + miniChatGapPx;
            chatX = Math.min(Math.max(marginX, screenW - miniChatWidthPx - marginX), chatX);
        }

        int petCenterY = petLayoutParams.y + (petLayoutParams.height / 2);
        int desiredY = petCenterY - (cardHeightPx / 2);
        int minY = dpToPx(36f);
        int maxY = Math.max(minY, screenH - cardHeightPx - dpToPx(48f));
        int chatY = Math.max(minY, Math.min(maxY, desiredY));

        miniChatLayoutParams.x = chatX;
        miniChatLayoutParams.y = chatY;
    }

    private void closeMiniVoiceWindow(boolean foldToDockedTab) {
        turnSeq.incrementAndGet(); // Invalidate any in-flight network turn
        stopActiveCapture();
        stopTtsPlayback();
        stopThinkingDotsAnimation();
        pendingAskUiCommands = null;

        removeMiniChatCardOnly();
        removeDismissBackdropOnly();

        if (foldToDockedTab && running) {
            transitionToDockedTab();
        } else if (running && visualState == VisualState.MINI_CHAT_OPEN) {
            visualState = VisualState.PEEKING_PET;
            if (petView != null) {
                petView.configure(currentPetName, currentSpecies, currentUiTheme, dockedRight, visualState);
            }
            syncWakeWordLifecycle();
        }
    }

    private void removeMiniChatCardOnly() {
        stopThinkingDotsAnimation();
        if (miniChatRoot != null && windowManager != null) {
            try {
                windowManager.removeViewImmediate(miniChatRoot);
            } catch (Exception ignored) {
                try {
                    windowManager.removeView(miniChatRoot);
                } catch (Exception ignoredAgain) {
                    // Already removed
                }
            }
        }
        miniChatRoot = null;
        miniChatLayoutParams = null;
        miniTitleView = null;
        miniModeBadgeView = null;
        miniSpeciesDotView = null;
        miniThinkingRow = null;
        miniThinkingTextView = null;
        miniSubtitleView = null;
        miniVoiceButton = null;
        cardAskContainer = null;
        cardRememberCheckbox = null;
    }

    private void removeDismissBackdropOnly() {
        if (dismissBackdropView != null && windowManager != null) {
            try {
                windowManager.removeViewImmediate(dismissBackdropView);
            } catch (Exception ignored) {
                try {
                    windowManager.removeView(dismissBackdropView);
                } catch (Exception ignoredAgain) {
                    // Already removed
                }
            }
        }
        dismissBackdropView = null;
    }

    // -------------------------------------------------------------------------
    // Theme Styling for Mini Voice Window
    // -------------------------------------------------------------------------

    private boolean isDarkTheme() {
        return THEME_OBSIDIAN.equals(currentUiTheme);
    }

    private int getCardBgColor() {
        if (THEME_MINT.equals(currentUiTheme)) {
            return Color.parseColor("#F7F0FBF6");
        }
        if (THEME_BLUSH.equals(currentUiTheme)) {
            return Color.parseColor("#F7FFF4F7");
        }
        if (THEME_OBSIDIAN.equals(currentUiTheme)) {
            return Color.parseColor("#F2141926");
        }
        return Color.parseColor("#F7FFFBF5"); // cream warm milk
    }

    private int getCardBorderColor() {
        if (THEME_MINT.equals(currentUiTheme)) {
            return Color.parseColor("#2A2D8B68");
        }
        if (THEME_BLUSH.equals(currentUiTheme)) {
            return Color.parseColor("#2AB85B7A");
        }
        if (THEME_OBSIDIAN.equals(currentUiTheme)) {
            return Color.parseColor("#2EFFFFFF");
        }
        return Color.parseColor("#268B6D52");
    }

    private int getCardPrimaryTextColor() {
        if (THEME_MINT.equals(currentUiTheme)) {
            return Color.parseColor("#1B3A30");
        }
        if (THEME_BLUSH.equals(currentUiTheme)) {
            return Color.parseColor("#3C222D");
        }
        if (THEME_OBSIDIAN.equals(currentUiTheme)) {
            return Color.parseColor("#F4F7FF");
        }
        return Color.parseColor("#2B241F");
    }

    private int getCardSecondaryTextColor() {
        if (THEME_MINT.equals(currentUiTheme)) {
            return Color.parseColor("#4F7668");
        }
        if (THEME_BLUSH.equals(currentUiTheme)) {
            return Color.parseColor("#7E5566");
        }
        if (THEME_OBSIDIAN.equals(currentUiTheme)) {
            return Color.parseColor("#9BA8C7");
        }
        return Color.parseColor("#756355");
    }

    private int getAmberThinkingColor() {
        return isDarkTheme() ? Color.parseColor("#FCD34D") : Color.parseColor("#D97706");
    }

    private int getSpeciesAccentColor() {
        if (SPECIES_CYBER_CAT.equals(currentSpecies)) {
            return Color.parseColor("#A855F7");
        }
        if (SPECIES_STORM_CLOUD.equals(currentSpecies)) {
            return Color.parseColor("#F59E0B");
        }
        return isDarkTheme() ? Color.parseColor("#38E8FF") : Color.parseColor("#D97706");
    }

    private void applyThemeToMiniChatCard() {
        if (miniChatRoot == null) {
            return;
        }
        int primary = getCardPrimaryTextColor();
        int secondary = getCardSecondaryTextColor();
        int amber = getAmberThinkingColor();
        int accent = getSpeciesAccentColor();

        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(getCardBgColor());
        cardBg.setCornerRadius(dpToPx(18f));
        cardBg.setStroke(Math.max(1, dpToPx(1f)), getCardBorderColor());
        miniChatRoot.setBackground(cardBg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            miniChatRoot.setElevation(dpToPx(12f));
        }

        if (miniSpeciesDotView != null) {
            GradientDrawable dotBg = new GradientDrawable();
            dotBg.setShape(GradientDrawable.OVAL);
            dotBg.setColor(accent);
            miniSpeciesDotView.setBackground(dotBg);
        }
        if (miniTitleView != null) {
            miniTitleView.setTextColor(primary);
        }
        if (miniModeBadgeView != null) {
            miniModeBadgeView.setTextColor(secondary);
            GradientDrawable badgeBg = new GradientDrawable();
            badgeBg.setColor(isDarkTheme() ? Color.parseColor("#24FFFFFF") : Color.parseColor("#14000000"));
            badgeBg.setCornerRadius(dpToPx(8f));
            miniModeBadgeView.setBackground(badgeBg);
        }

        View openBtn = miniChatRoot.findViewWithTag("open_app_btn");
        if (openBtn instanceof TextView) {
            ((TextView) openBtn).setTextColor(primary);
            GradientDrawable btnBg = new GradientDrawable();
            btnBg.setShape(GradientDrawable.OVAL);
            btnBg.setColor(isDarkTheme() ? Color.parseColor("#1EFFFFFF") : Color.parseColor("#12000000"));
            openBtn.setBackground(btnBg);
        }

        for (View dotView : thinkingDotViews) {
            if (dotView != null) {
                GradientDrawable dBg = new GradientDrawable();
                dBg.setShape(GradientDrawable.OVAL);
                dBg.setColor(amber);
                dotView.setBackground(dBg);
            }
        }
        if (miniThinkingTextView != null) {
            miniThinkingTextView.setTextColor(amber);
        }
        if (miniSubtitleView != null) {
            miniSubtitleView.setTextColor(primary);
        }

        if (cardAskContainer != null) {
            GradientDrawable askBg = new GradientDrawable();
            askBg.setColor(isDarkTheme() ? Color.parseColor("#1CFFFFFF") : Color.parseColor("#0D000000"));
            askBg.setCornerRadius(dpToPx(12f));
            cardAskContainer.setBackground(askBg);

            View prompt = cardAskContainer.findViewWithTag("card_ask_prompt");
            if (prompt instanceof TextView) {
                ((TextView) prompt).setTextColor(primary);
            }
            if (cardRememberCheckbox != null) {
                cardRememberCheckbox.setTextColor(secondary);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    cardRememberCheckbox.setButtonTintList(ColorStateList.valueOf(accent));
                }
            }
            View btnApp = cardAskContainer.findViewWithTag("card_btn_app");
            if (btnApp instanceof TextView) {
                ((TextView) btnApp).setTextColor(Color.WHITE);
                GradientDrawable bg = new GradientDrawable();
                bg.setColor(isDarkTheme() ? Color.parseColor("#2563EB") : Color.parseColor("#D97706"));
                bg.setCornerRadius(dpToPx(10f));
                btnApp.setBackground(bg);
            }
            View btnOverlay = cardAskContainer.findViewWithTag("card_btn_overlay");
            if (btnOverlay instanceof TextView) {
                ((TextView) btnOverlay).setTextColor(primary);
                GradientDrawable bg = new GradientDrawable();
                bg.setColor(isDarkTheme() ? Color.parseColor("#2AFFFFFF") : Color.parseColor("#1A000000"));
                bg.setCornerRadius(dpToPx(10f));
                btnOverlay.setBackground(bg);
            }
        }

        styleVoicePill(false, false);
    }

    private void styleVoicePill(boolean activeHighlight, boolean cancelRed) {
        if (miniVoiceButton == null) {
            return;
        }
        GradientDrawable pillBg = new GradientDrawable();
        pillBg.setCornerRadius(dpToPx(17f));
        if (cancelRed) {
            pillBg.setColor(Color.parseColor("#DC2626"));
            miniVoiceButton.setTextColor(Color.WHITE);
        } else if (activeHighlight) {
            int fill = isDarkTheme() ? Color.parseColor("#3338E8FF") : Color.parseColor("#24D97706");
            int stroke = isDarkTheme() ? Color.parseColor("#AA38E8FF") : Color.parseColor("#AAD97706");
            pillBg.setColor(fill);
            pillBg.setStroke(Math.max(1, dpToPx(1.2f)), stroke);
            miniVoiceButton.setTextColor(isDarkTheme() ? Color.parseColor("#E0F8FF") : Color.parseColor("#9A4A04"));
        } else {
            int fill = isDarkTheme() ? Color.parseColor("#24304A") : Color.parseColor("#14000000");
            pillBg.setColor(fill);
            miniVoiceButton.setTextColor(getCardPrimaryTextColor());
        }
        miniVoiceButton.setBackground(pillBg);
    }

    // -------------------------------------------------------------------------
    // Voice Controls (Auto VAD & Hold-to-Talk PTT)
    // -------------------------------------------------------------------------

    @SuppressLint("ClickableViewAccessibility")
    private void updateVoiceButtonForCurrentMode() {
        if (miniVoiceButton == null) {
            return;
        }
        if (VOICE_MODE_PTT.equals(currentVoiceInputMode)) {
            miniVoiceButton.setOnClickListener(null);
            miniVoiceButton.setText("\u6309\u4F4F\u8BF4\u8BDD");
            styleVoicePill(false, false);
            miniVoiceButton.setOnTouchListener((v, event) -> handlePttTouch(event));
        } else {
            miniVoiceButton.setOnTouchListener(null);
            refreshAutoPillLabel();
            miniVoiceButton.setOnClickListener(v -> handleAutoPillClick());
        }
    }

    private void refreshAutoPillLabel() {
        if (miniVoiceButton == null || !VOICE_MODE_AUTO.equals(currentVoiceInputMode)) {
            return;
        }
        if (voiceUiPhase == VoiceUiPhase.LISTENING) {
            miniVoiceButton.setText("\u6B63\u5728\u542C\u4F60\u8BF4\u2026");
            styleVoicePill(true, false);
        } else if (voiceUiPhase == VoiceUiPhase.THINKING || voiceUiPhase == VoiceUiPhase.SPEAKING) {
            miniVoiceButton.setText("\u70B9\u51FB\u6253\u65AD");
            styleVoicePill(true, false);
        } else {
            miniVoiceButton.setText("\u518D\u8BF4\u4E00\u53E5");
            styleVoicePill(false, false);
        }
    }

    private void handleAutoPillClick() {
        if (voiceUiPhase == VoiceUiPhase.THINKING || voiceUiPhase == VoiceUiPhase.SPEAKING) {
            // Interrupt current turn / TTS and resume listening immediately
            turnSeq.incrementAndGet();
            stopTtsPlayback();
            stopThinkingDotsAnimation();
            hideCardAskPanel();
            startAutoVadCapture();
        } else if (voiceUiPhase == VoiceUiPhase.LISTENING) {
            // Stop waiting early and reset to idle
            stopActiveCapture();
            setVoicePhase(VoiceUiPhase.IDLE, "\u70B9\u51FB\u4E0B\u65B9\u7EE7\u7EED\u804A");
        } else {
            hideCardAskPanel();
            startAutoVadCapture();
        }
    }

    private boolean handlePttTouch(MotionEvent event) {
        if (event == null || miniVoiceButton == null) {
            return false;
        }
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                if (!MossWakeWordEngine.hasRecordAudioPermission(this)) {
                    setVoicePhase(VoiceUiPhase.IDLE, "\u8BF7\u5148\u5F00\u542F\u9EA6\u514B\u98CE\u6743\u9650");
                    return true;
                }
                performPetHaptic();
                turnSeq.incrementAndGet();
                stopTtsPlayback();
                stopActiveCapture();
                hideCardAskPanel();
                pttDownRawY = event.getRawY();
                pttCancelled = false;
                pttRecording = true;
                pttStartMs = SystemClock.uptimeMillis();
                startPttCapture();
                miniVoiceButton.setText("\u677E\u5F00\u53D1\u9001 \u00B7 \u4E0A\u6ED1\u53D6\u6D88");
                styleVoicePill(true, false);
                setVoicePhase(VoiceUiPhase.LISTENING, "\u6B63\u5728\u5F55\u97F3\u2026");
                return true;

            case MotionEvent.ACTION_MOVE:
                if (!pttRecording) {
                    return true;
                }
                float slideUp = pttDownRawY - event.getRawY();
                boolean nowCancel = slideUp > pttCancelSlidePx;
                if (nowCancel != pttCancelled) {
                    pttCancelled = nowCancel;
                    if (pttCancelled) {
                        miniVoiceButton.setText("\u677E\u5F00\u53D6\u6D88\u53D1\u9001");
                        styleVoicePill(false, true);
                    } else {
                        miniVoiceButton.setText("\u677E\u5F00\u53D1\u9001 \u00B7 \u4E0A\u6ED1\u53D6\u6D88");
                        styleVoicePill(true, false);
                    }
                }
                return true;

            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                if (!pttRecording) {
                    return true;
                }
                pttRecording = false;
                boolean cancelled = pttCancelled || event.getActionMasked() == MotionEvent.ACTION_CANCEL;
                long durMs = SystemClock.uptimeMillis() - pttStartMs;
                stopActiveCapture();

                miniVoiceButton.setText("\u6309\u4F4F\u8BF4\u8BDD");
                styleVoicePill(false, false);

                byte[] capturedPcm;
                synchronized (pttBufferLock) {
                    capturedPcm = pttBuffer.toByteArray();
                    pttBuffer.reset();
                }

                if (cancelled) {
                    setVoicePhase(VoiceUiPhase.IDLE, "\u5DF2\u53D6\u6D88\u53D1\u9001");
                } else if (durMs < 220L || capturedPcm.length < 3200) {
                    setVoicePhase(VoiceUiPhase.IDLE, "\u8BF4\u8BDD\u65F6\u95F4\u592A\u77ED\u5566");
                } else {
                    submitPcmToAsrAndChat(capturedPcm);
                }
                return true;

            default:
                return false;
        }
    }

    private void startPttCapture() {
        stopActiveCapture();
        if (wakeWordEngine != null) {
            wakeWordEngine.pause();
        }
        synchronized (pttBufferLock) {
            pttBuffer.reset();
        }
        activeCaptureStop.set(false);

        Thread t = new Thread(() -> {
            AudioRecord recorder = createMiniAudioRecordSafely();
            if (recorder == null) {
                mainHandler.post(() -> setVoicePhase(VoiceUiPhase.IDLE, "\u9EA6\u514B\u98CE\u521D\u59CB\u5316\u5931\u8D25"));
                return;
            }
            try {
                recorder.startRecording();
                short[] buf = new short[640];
                long startMs = SystemClock.uptimeMillis();
                while (!activeCaptureStop.get() && running && visualState == VisualState.MINI_CHAT_OPEN) {
                    if (SystemClock.uptimeMillis() - startMs > 18000L) {
                        break;
                    }
                    int read = recorder.read(buf, 0, buf.length);
                    if (read > 0) {
                        byte[] chunk = MossWakeWordEngine.shortsToLittleEndianBytes(buf, read);
                        synchronized (pttBufferLock) {
                            pttBuffer.write(chunk, 0, chunk.length);
                        }
                    }
                }
            } catch (Throwable ignored) {
                // Safe abort
            } finally {
                releaseAudioRecordSafely(recorder);
            }
        }, "voo-mini-ptt");
        t.setDaemon(true);
        activeCaptureThread = t;
        t.start();
    }

    private void startAutoVadCapture() {
        stopActiveCapture();
        if (!MossWakeWordEngine.hasRecordAudioPermission(this)) {
            setVoicePhase(VoiceUiPhase.IDLE, "\u8BF7\u5148\u5F00\u542F\u9EA6\u514B\u98CE\u6743\u9650");
            return;
        }
        if (wakeWordEngine != null) {
            wakeWordEngine.pause();
        }

        final int seq = turnSeq.incrementAndGet();
        activeCaptureStop.set(false);
        setVoicePhase(VoiceUiPhase.LISTENING, "\u5728\u542C\u5462\uFF0C\u8BF7\u8BF4\u2026");

        Thread t = new Thread(() -> {
            AudioRecord recorder = createMiniAudioRecordSafely();
            if (recorder == null) {
                mainHandler.post(() -> {
                    if (turnSeq.get() == seq) {
                        setVoicePhase(VoiceUiPhase.IDLE, "\u9EA6\u514B\u98CE\u6682\u65F6\u4E0D\u53EF\u7528");
                    }
                });
                return;
            }

            ByteArrayOutputStream pcmOut = new ByteArrayOutputStream(32000);
            ArrayDeque<byte[]> preRoll = new ArrayDeque<>(7);
            boolean capturedValidSpeech = false;

            try {
                recorder.startRecording();
                short[] frame = new short[640]; // 40ms @ 16kHz
                float noiseFloor = 230f;
                boolean inSpeech = false;
                long listenStartMs = SystemClock.uptimeMillis();
                long speechStartMs = 0L;
                long lastVoiceMs = 0L;

                while (!activeCaptureStop.get() && running && visualState == VisualState.MINI_CHAT_OPEN
                        && turnSeq.get() == seq) {
                    int read = recorder.read(frame, 0, frame.length);
                    if (read <= 0) {
                        if (read == AudioRecord.ERROR_INVALID_OPERATION || read == AudioRecord.ERROR_BAD_VALUE) {
                            break;
                        }
                        continue;
                    }
                    long now = SystemClock.uptimeMillis();
                    float rms = MossWakeWordEngine.computeRms(frame, read);
                    byte[] bytes = MossWakeWordEngine.shortsToLittleEndianBytes(frame, read);

                    float startThresh = Math.max(380f, noiseFloor * 2.4f);
                    float contThresh = Math.max(250f, noiseFloor * 1.75f);

                    if (!inSpeech) {
                        if (rms >= startThresh && (now - listenStartMs) >= 120L) {
                            inSpeech = true;
                            speechStartMs = now;
                            lastVoiceMs = now;
                            for (byte[] p : preRoll) {
                                pcmOut.write(p, 0, p.length);
                            }
                            preRoll.clear();
                            pcmOut.write(bytes, 0, bytes.length);
                        } else {
                            noiseFloor = Math.max(90f, Math.min(1600f, noiseFloor * 0.94f + rms * 0.06f));
                            if (preRoll.size() >= 6) {
                                preRoll.pollFirst();
                            }
                            preRoll.offerLast(bytes);
                            if (now - listenStartMs >= 8500L) {
                                break;
                            }
                        }
                    } else {
                        pcmOut.write(bytes, 0, bytes.length);
                        if (rms >= contThresh) {
                            lastVoiceMs = now;
                        }
                        long speechDur = now - speechStartMs;
                        long silenceDur = now - lastVoiceMs;
                        if (silenceDur >= 760L || speechDur >= 12000L) {
                            capturedValidSpeech = speechDur >= 260L && pcmOut.size() >= 6400;
                            break;
                        }
                    }
                }
            } catch (Throwable ignored) {
                capturedValidSpeech = false;
            } finally {
                releaseAudioRecordSafely(recorder);
            }

            if (activeCaptureStop.get() || !running || visualState != VisualState.MINI_CHAT_OPEN
                    || turnSeq.get() != seq) {
                return;
            }

            if (capturedValidSpeech) {
                final byte[] pcm = pcmOut.toByteArray();
                mainHandler.post(() -> {
                    if (turnSeq.get() == seq && visualState == VisualState.MINI_CHAT_OPEN) {
                        submitPcmToAsrAndChat(pcm);
                    }
                });
            } else {
                mainHandler.post(() -> {
                    if (turnSeq.get() == seq && visualState == VisualState.MINI_CHAT_OPEN) {
                        setVoicePhase(VoiceUiPhase.IDLE, "\u6CA1\u542C\u5230\u58F0\u97F3\uFF0C\u70B9\u51FB\u518D\u8BF4\u4E00\u53E5");
                    }
                });
            }
        }, "voo-mini-vad");
        t.setDaemon(true);
        activeCaptureThread = t;
        t.start();
    }

    private void stopActiveCapture() {
        activeCaptureStop.set(true);
        Thread t = activeCaptureThread;
        activeCaptureThread = null;
        if (t != null && t.isAlive()) {
            t.interrupt();
            try {
                t.join(140L);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
            }
        }
    }

    private AudioRecord createMiniAudioRecordSafely() {
        if (!MossWakeWordEngine.hasRecordAudioPermission(this)) {
            return null;
        }
        try {
            int minBuf = AudioRecord.getMinBufferSize(
                MossWakeWordEngine.SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            );
            int bufSize = Math.max(minBuf * 2, 640 * 2 * 6);
            AudioRecord rec = new AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                MossWakeWordEngine.SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufSize
            );
            if (rec.getState() != AudioRecord.STATE_INITIALIZED) {
                rec.release();
                rec = new AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    MossWakeWordEngine.SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufSize
                );
                if (rec.getState() != AudioRecord.STATE_INITIALIZED) {
                    rec.release();
                    return null;
                }
            }
            return rec;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static void releaseAudioRecordSafely(AudioRecord rec) {
        if (rec == null) {
            return;
        }
        try {
            if (rec.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                rec.stop();
            }
        } catch (Throwable ignored) {
            // Ignore
        }
        try {
            rec.release();
        } catch (Throwable ignored) {
            // Ignore
        }
    }

    // -------------------------------------------------------------------------
    // Full Network Pipeline: /api/asr -> /api/chat/stream (NDJSON) -> MediaPlayer TTS
    // -------------------------------------------------------------------------

    private void submitPcmToAsrAndChat(final byte[] pcmBytes) {
        if (networkExecutor == null || networkExecutor.isShutdown()) {
            return;
        }
        final int seq = turnSeq.incrementAndGet();
        setVoicePhase(VoiceUiPhase.THINKING, "\u6B63\u5728\u8BC6\u522B\u8BED\u97F3\u2026");

        networkExecutor.execute(() -> {
            byte[] wav = MossWakeWordEngine.buildWav16kMono(pcmBytes);
            String wavBase64 = Base64.encodeToString(wav, Base64.NO_WRAP);
            String transcript = MossWakeWordEngine.transcribeWavBase64(
                currentServerUrl,
                currentAccessToken,
                currentDeviceId,
                wavBase64
            );
            if (turnSeq.get() != seq || !running || visualState != VisualState.MINI_CHAT_OPEN) {
                return;
            }
            if (TextUtils.isEmpty(transcript)) {
                mainHandler.post(() -> {
                    if (turnSeq.get() == seq && visualState == VisualState.MINI_CHAT_OPEN) {
                        setVoicePhase(VoiceUiPhase.IDLE, "\u6CA1\u592A\u542C\u6E05\uFF0C\u518D\u8BF4\u4E00\u53E5\u5427");
                    }
                });
                return;
            }
            streamChatTurnOnExecutor(transcript, seq);
        });
    }

    private void submitTranscriptToChat(final String transcript) {
        if (TextUtils.isEmpty(transcript) || networkExecutor == null || networkExecutor.isShutdown()) {
            return;
        }
        final int seq = turnSeq.incrementAndGet();
        setVoicePhase(VoiceUiPhase.THINKING, "\u6B63\u5728\u6574\u7406\u601D\u8DEF\u2026");
        networkExecutor.execute(() -> streamChatTurnOnExecutor(transcript, seq));
    }

    private void streamChatTurnOnExecutor(final String userText, final int seq) {
        mainHandler.post(() -> {
            if (turnSeq.get() == seq && visualState == VisualState.MINI_CHAT_OPEN) {
                updateThinkingProgress("\u6B63\u5728\u6574\u7406\u601D\u8DEF\u2026");
            }
        });

        // Always read latest synced session identity from SharedPreferences so Mini Pet & Main App share one session
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String latestDeviceId = prefs.getString(KEY_DEVICE_ID, currentDeviceId);
        if (!TextUtils.isEmpty(latestDeviceId)) {
            currentDeviceId = latestDeviceId.trim();
        }
        String latestServer = prefs.getString(KEY_SERVER_URL, currentServerUrl);
        if (!TextUtils.isEmpty(latestServer)) {
            currentServerUrl = MossWakeWordEngine.normalizeServerUrl(latestServer);
        }
        if (TextUtils.isEmpty(currentServerUrl)) {
            currentServerUrl = DEFAULT_SERVER_URL;
        }
        String latestToken = prefs.getString(KEY_ACCESS_TOKEN, currentAccessToken);
        if (latestToken != null) {
            currentAccessToken = latestToken.trim();
        }

        String base = MossWakeWordEngine.normalizeServerUrl(currentServerUrl);
        if (TextUtils.isEmpty(base)) {
            base = DEFAULT_SERVER_URL;
        }

        JSONArray historyJson = new JSONArray();
        synchronized (miniHistory) {
            for (JSONObject item : miniHistory) {
                historyJson.put(item);
            }
        }
        JSONObject reqBody = new JSONObject();
        try {
            JSONObject deviceCtx = new JSONObject();
            deviceCtx.put("surface", "android_desktop_mini_pet");
            deviceCtx.put("platform", "android");
            reqBody.put("text", userText);
            reqBody.put("history", historyJson);
            reqBody.put("deviceContext", deviceCtx);
        } catch (Exception ignored) {
            // Safe
        }

        HttpURLConnection conn = null;
        boolean shouldFallbackToSyncChat = false;
        try {
            URL url = new URL(base + "/api/chat/stream");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(CHAT_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(CHAT_READ_TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "application/x-ndjson, application/json");
            if (!TextUtils.isEmpty(currentDeviceId)) {
                conn.setRequestProperty("X-Moss-Device-Id", currentDeviceId);
            }
            if (!TextUtils.isEmpty(currentAccessToken)) {
                conn.setRequestProperty("Authorization", "Bearer " + currentAccessToken);
            }

            byte[] payload = reqBody.toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
                os.flush();
            }

            int code = conn.getResponseCode();
            if (code == 404 || code == 405) {
                shouldFallbackToSyncChat = true;
            } else {
                InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
                if (is == null || code < 200 || code >= 300) {
                    throw new IllegalStateException("HTTP " + code);
                }

                JSONArray fallbackUiCmds = new JSONArray();
                boolean gotFinal = false;

                try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        if (turnSeq.get() != seq || !running || visualState != VisualState.MINI_CHAT_OPEN) {
                            return;
                        }
                        String trimmed = line.trim();
                        if (trimmed.isEmpty()) {
                            continue;
                        }
                        JSONObject ev;
                        try {
                            ev = new JSONObject(trimmed);
                        } catch (Exception ignored) {
                            continue;
                        }

                        String type = ev.optString("type", "");
                        if ("progress".equals(type) || "tool_start".equals(type)) {
                            String progressText = ev.optString("text", "");
                            if (TextUtils.isEmpty(progressText)) {
                                progressText = ev.optString("badge", "\u6B63\u5728\u6574\u7406\u601D\u8DEF\u2026");
                            }
                            final String label = progressText.trim();
                            mainHandler.post(() -> {
                                if (turnSeq.get() == seq && visualState == VisualState.MINI_CHAT_OPEN) {
                                    updateThinkingProgress(label);
                                }
                            });
                        } else if ("ui_command".equals(type)) {
                            JSONObject cmd = ev.optJSONObject("command");
                            if (cmd != null) {
                                fallbackUiCmds.put(cmd);
                            }
                        } else if ("error".equals(type)) {
                            final String errMsg = ev.optString("error", "\u4E91\u7AEF\u5F00\u5C0F\u5DEE\u4E86\uFF0C\u7A0D\u540E\u518D\u8BD5");
                            mainHandler.post(() -> {
                                if (turnSeq.get() == seq && visualState == VisualState.MINI_CHAT_OPEN) {
                                    setVoicePhase(VoiceUiPhase.IDLE, errMsg);
                                }
                            });
                            gotFinal = true;
                            break;
                        } else if ("final".equals(type)
                                || (TextUtils.isEmpty(type) && (ev.has("text") || ev.has("reply")))) {
                            gotFinal = true;
                            JSONObject finalPayload = ev.optJSONObject("payload");
                            if (finalPayload == null) {
                                finalPayload = ev;
                            }
                            deliverChatFinalPayload(userText, finalPayload, fallbackUiCmds, seq);
                            break;
                        }
                    }
                }

                if (!gotFinal) {
                    shouldFallbackToSyncChat = true;
                }
            }
        } catch (Throwable ignored) {
            shouldFallbackToSyncChat = true;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }

        if (shouldFallbackToSyncChat
                && turnSeq.get() == seq && running && visualState == VisualState.MINI_CHAT_OPEN) {
            postSyncChatFallbackOnExecutor(base, userText, reqBody, seq);
        }
    }

    private void postSyncChatFallbackOnExecutor(
        final String base,
        final String userText,
        final JSONObject reqBody,
        final int seq
    ) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(base + "/api/chat");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(CHAT_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(CHAT_READ_TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "application/json");
            if (!TextUtils.isEmpty(currentDeviceId)) {
                conn.setRequestProperty("X-Moss-Device-Id", currentDeviceId);
            }
            if (!TextUtils.isEmpty(currentAccessToken)) {
                conn.setRequestProperty("Authorization", "Bearer " + currentAccessToken);
            }

            byte[] payload = reqBody.toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
                os.flush();
            }

            int code = conn.getResponseCode();
            InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
            if (is == null || code < 200 || code >= 300) {
                throw new IllegalStateException("HTTP " + code);
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }

            if (turnSeq.get() != seq || !running || visualState != VisualState.MINI_CHAT_OPEN) {
                return;
            }

            JSONObject resp = new JSONObject(sb.toString());
            JSONObject payloadObj = resp.optJSONObject("payload");
            if (payloadObj == null) {
                payloadObj = resp;
            }
            deliverChatFinalPayload(userText, payloadObj, new JSONArray(), seq);
        } catch (Throwable ignored) {
            if (turnSeq.get() == seq && running && visualState == VisualState.MINI_CHAT_OPEN) {
                mainHandler.post(() -> {
                    if (turnSeq.get() == seq && visualState == VisualState.MINI_CHAT_OPEN) {
                        setVoicePhase(VoiceUiPhase.IDLE, "\u8FDE\u63A5\u670D\u52A1\u5668\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC");
                    }
                });
            }
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private void deliverChatFinalPayload(
        final String userText,
        final JSONObject finalPayload,
        final JSONArray fallbackUiCmds,
        final int seq
    ) {
        String rawReply = finalPayload.optString("text", "");
        if (TextUtils.isEmpty(rawReply)) {
            rawReply = finalPayload.optString("reply", "");
        }
        if (TextUtils.isEmpty(rawReply)) {
            rawReply = finalPayload.optString("message", "");
        }
        final String replyText = stripMoodPrefix(rawReply);
        final String audioDataUrl = finalPayload.optString("audioDataUrl", "");
        JSONArray rawCmds = finalPayload.optJSONArray("uiCommands");
        if (rawCmds == null || rawCmds.length() == 0) {
            rawCmds = fallbackUiCmds;
        }
        final JSONArray cardCmds = filterDisplayUiCommands(rawCmds);

        appendMiniHistory(userText, replyText);

        mainHandler.post(() -> {
            if (turnSeq.get() != seq || !running || visualState != VisualState.MINI_CHAT_OPEN) {
                return;
            }
            handleFinalTurnResult(replyText, audioDataUrl, cardCmds, seq);
        });
    }

    private void handleFinalTurnResult(
        String replyText,
        String audioDataUrl,
        JSONArray cardUiCommands,
        int seq
    ) {
        String displayReply = !TextUtils.isEmpty(replyText)
            ? replyText
            : "\u597D\u7684\uFF0C\u6211\u5DF2\u7ECF\u5904\u7406\u597D\u5566\u3002";

        boolean hasCards = cardUiCommands != null && cardUiCommands.length() > 0;
        boolean shouldPromptUserForCard = false;

        if (hasCards) {
            if (CARD_MODE_APP.equals(currentCardOpenMode)) {
                playAudioDataUrlIfPresent(audioDataUrl, seq, false);
                closeMiniVoiceWindow(true);
                launchMainApp(cardUiCommands.toString());
                return;
            } else if (CARD_MODE_OVERLAY.equals(currentCardOpenMode)) {
                JSONObject first = cardUiCommands.optJSONObject(0);
                if (first != null) {
                    openFloatingCardOverlay(first, cardUiCommands);
                }
            } else {
                // "ask": show sleek inline choice panel inside the mini window
                shouldPromptUserForCard = true;
                showCardAskPanel(cardUiCommands);
            }
        } else {
            hideCardAskPanel();
        }

        if (!TextUtils.isEmpty(audioDataUrl)) {
            setVoicePhase(VoiceUiPhase.SPEAKING, displayReply);
            playAudioDataUrlIfPresent(audioDataUrl, seq, !shouldPromptUserForCard);
        } else {
            setVoicePhase(VoiceUiPhase.IDLE, displayReply);
            if (!shouldPromptUserForCard && VOICE_MODE_AUTO.equals(currentVoiceInputMode)) {
                mainHandler.postDelayed(() -> {
                    if (turnSeq.get() == seq && running && visualState == VisualState.MINI_CHAT_OPEN
                            && voiceUiPhase == VoiceUiPhase.IDLE) {
                        startAutoVadCapture();
                    }
                }, 900L);
            }
        }
    }

    private void playAudioDataUrlIfPresent(
        final String audioDataUrl,
        final int seq,
        final boolean resumeAutoListenAfter
    ) {
        stopTtsPlayback();
        if (TextUtils.isEmpty(audioDataUrl)) {
            return;
        }
        int commaIdx = audioDataUrl.indexOf(',');
        if (commaIdx <= 0 || commaIdx >= audioDataUrl.length() - 1) {
            return;
        }
        String header = audioDataUrl.substring(0, commaIdx).toLowerCase(Locale.ROOT);
        String b64 = audioDataUrl.substring(commaIdx + 1).trim();
        String ext = header.contains("mpeg") || header.contains("mp3") ? ".mp3" : ".wav";

        if (wakeWordEngine != null) {
            wakeWordEngine.pause();
        }

        try {
            byte[] audioBytes = Base64.decode(b64, Base64.DEFAULT);
            if (audioBytes == null || audioBytes.length < 44) {
                return;
            }
            File temp = new File(getCacheDir(), "voo_mini_tts_" + System.currentTimeMillis() + ext);
            try (FileOutputStream fos = new FileOutputStream(temp)) {
                fos.write(audioBytes);
                fos.flush();
            }
            activeTtsTempFile = temp;

            MediaPlayer mp = new MediaPlayer();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build());
            }
            mp.setDataSource(temp.getAbsolutePath());
            mp.setOnCompletionListener(player -> {
                stopTtsPlayback();
                if (running && visualState == VisualState.MINI_CHAT_OPEN && turnSeq.get() == seq) {
                    if (resumeAutoListenAfter && VOICE_MODE_AUTO.equals(currentVoiceInputMode)
                            && (cardAskContainer == null || cardAskContainer.getVisibility() != View.VISIBLE)) {
                        startAutoVadCapture();
                    } else {
                        setVoicePhase(VoiceUiPhase.IDLE, null);
                    }
                } else {
                    syncWakeWordLifecycle();
                }
            });
            mp.setOnErrorListener((player, what, extra) -> {
                stopTtsPlayback();
                if (running && visualState == VisualState.MINI_CHAT_OPEN && turnSeq.get() == seq) {
                    setVoicePhase(VoiceUiPhase.IDLE, null);
                } else {
                    syncWakeWordLifecycle();
                }
                return true;
            });
            mp.prepare();
            requestTransientAudioFocus();
            activeMediaPlayer = mp;
            mp.start();
        } catch (Throwable ignored) {
            stopTtsPlayback();
            if (running && visualState == VisualState.MINI_CHAT_OPEN && turnSeq.get() == seq) {
                setVoicePhase(VoiceUiPhase.IDLE, null);
            }
        }
    }

    private void stopTtsPlayback() {
        speechGen.incrementAndGet();
        stopTtsPlaybackInternal();
    }

    private void stopTtsPlaybackInternal() {
        pendingAndroidTtsText = null;
        pendingAndroidTtsGen = -1;

        MediaPlayer mp = activeMediaPlayer;
        activeMediaPlayer = null;
        if (mp != null) {
            try {
                if (mp.isPlaying()) {
                    mp.stop();
                }
            } catch (Throwable ignored) {
                // Ignore
            }
            try {
                mp.release();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
        File temp = activeTtsTempFile;
        activeTtsTempFile = null;
        if (temp != null && temp.exists()) {
            try {
                temp.delete();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
        if (nativeAndroidTts != null) {
            try {
                nativeAndroidTts.stop();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
        if (petView != null && voiceUiPhase != VoiceUiPhase.LISTENING) {
            petView.setVoicePulseActive(false);
        }
        abandonTransientAudioFocus();
        releaseAnnounceWakeLock();
    }

    // -------------------------------------------------------------------------
    // V5.0.1 Background Proactive Alarm Announce, Anti-Overlap Speech & Bubble
    // -------------------------------------------------------------------------

    private void handleProactiveAnnounce(Intent intent) {
        String rawTitle = intent != null ? intent.getStringExtra(EXTRA_ANNOUNCE_TITLE) : null;
        String rawText = intent != null ? intent.getStringExtra(EXTRA_ANNOUNCE_TEXT) : null;

        SharedPreferences schedPrefs =
            getSharedPreferences(MossScheduleAlarmReceiver.PREFS_NAME, MODE_PRIVATE);

        String bailianKey;
        if (intent != null && intent.hasExtra(EXTRA_BAILIAN_API_KEY)) {
            String v = intent.getStringExtra(EXTRA_BAILIAN_API_KEY);
            bailianKey = v != null ? v.trim() : "";
        } else {
            bailianKey = schedPrefs.getString(MossScheduleAlarmReceiver.KEY_BAILIAN_KEY, "").trim();
        }

        String ttsVoice;
        if (intent != null && intent.hasExtra(EXTRA_TTS_VOICE)) {
            String v = intent.getStringExtra(EXTRA_TTS_VOICE);
            ttsVoice = !TextUtils.isEmpty(v) ? v.trim() : DEFAULT_TTS_VOICE;
        } else {
            String savedVoice = schedPrefs.getString(MossScheduleAlarmReceiver.KEY_TTS_VOICE, "");
            ttsVoice = !TextUtils.isEmpty(savedVoice) ? savedVoice.trim() : DEFAULT_TTS_VOICE;
        }

        boolean voiceOutput;
        if (intent != null && intent.hasExtra(EXTRA_VOICE_OUTPUT)) {
            voiceOutput = intent.getBooleanExtra(EXTRA_VOICE_OUTPUT, true);
        } else {
            voiceOutput = schedPrefs.getBoolean(MossScheduleAlarmReceiver.KEY_VOICE_OUTPUT, true);
        }

        String title = !TextUtils.isEmpty(rawTitle)
            ? rawTitle.trim()
            : (currentPetName + " \u5B9A\u65F6\u63D0\u9192");
        String cleanedText = cleanSpokenAnnouncementText(rawText);
        if (TextUtils.isEmpty(cleanedText)) {
            cleanedText = cleanSpokenAnnouncementText(title);
        }
        if (TextUtils.isEmpty(cleanedText)) {
            if (!floatingPetEnabled && operatorBannerView == null) {
                stopSelf();
            }
            return;
        }

        // Strict single-channel anti-overlap: kill any active TTS / speech first
        stopTtsPlayback();
        final int myGen = speechGen.incrementAndGet();

        if (wakeWordEngine != null) {
            wakeWordEngine.pause();
        }
        acquireAnnounceWakeLock();
        vibrateShortPulse();

        // Desktop visual pop-out beside pet (even if floating pet wasn't previously enabled)
        boolean showedOverlay = false;
        if (canDrawOverlays(this) && windowManager != null) {
            if (visualState == VisualState.MINI_CHAT_OPEN) {
                removeMiniChatCardOnly();
                removeDismissBackdropOnly();
            }
            if (petView == null) {
                ensurePetOverlayAttached();
            }
            if (petView != null) {
                transitionToPeekingPet(false);
                petView.setVoicePulseActive(voiceOutput);
                showAnnounceBubbleBesidePet(title, cleanedText);
                showedOverlay = true;
            }
        }

        if (!voiceOutput) {
            releaseAnnounceWakeLock();
            if (showedOverlay) {
                scheduleAnnounceAutoCollapse(ANNOUNCE_FALLBACK_COLLAPSE_MS);
            } else if (!floatingPetEnabled && operatorBannerView == null) {
                stopSelf();
            } else {
                syncWakeWordLifecycle();
            }
            return;
        }

        if (showedOverlay) {
            scheduleAnnounceAutoCollapse(ANNOUNCE_FALLBACK_COLLAPSE_MS);
        }

        requestTransientAudioFocus();

        final String spokenText = cleanedText;
        final String apiKey = bailianKey;
        final String voice = ttsVoice;

        if (networkExecutor != null && !networkExecutor.isShutdown()) {
            networkExecutor.execute(() -> {
                if (speechGen.get() != myGen) {
                    return;
                }
                if (!TextUtils.isEmpty(apiKey) && apiKey.startsWith("sk-")) {
                    File audioFile = synthesizeDashScopeQwenTtsToCache(apiKey, spokenText, voice, myGen);
                    if (speechGen.get() != myGen) {
                        deleteFileSafely(audioFile);
                        return;
                    }
                    if (audioFile != null && audioFile.exists() && audioFile.length() > 44L) {
                        mainHandler.post(() -> playProactiveAudioFile(audioFile, spokenText, myGen));
                        return;
                    }
                }
                if (speechGen.get() == myGen) {
                    mainHandler.post(() -> speakWithAndroidTts(spokenText, myGen));
                }
            });
        } else {
            speakWithAndroidTts(spokenText, myGen);
        }
    }

    private File synthesizeDashScopeQwenTtsToCache(
        String apiKey,
        String text,
        String voice,
        int expectedGen
    ) {
        HttpURLConnection conn = null;
        try {
            JSONObject inputObj = new JSONObject();
            inputObj.put("text", text);
            inputObj.put("voice", !TextUtils.isEmpty(voice) ? voice : DEFAULT_TTS_VOICE);
            inputObj.put("language_type", "Chinese");

            JSONObject bodyObj = new JSONObject();
            bodyObj.put("model", "qwen3-tts-flash");
            bodyObj.put("input", inputObj);

            URL url = new URL(DASHSCOPE_TTS_URL);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(DASHSCOPE_TTS_TIMEOUT_MS);
            conn.setReadTimeout(DASHSCOPE_TTS_TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("Authorization", "Bearer " + apiKey);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "application/json");

            byte[] payload = bodyObj.toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
                os.flush();
            }

            if (speechGen.get() != expectedGen) {
                return null;
            }

            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                return null;
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }

            if (speechGen.get() != expectedGen) {
                return null;
            }

            JSONObject resp = new JSONObject(sb.toString());
            JSONObject output = resp.optJSONObject("output");
            JSONObject audio = output != null ? output.optJSONObject("audio") : null;
            if (audio == null) {
                return null;
            }

            String audioUrl = audio.optString("url", "").trim();
            if (audioUrl.startsWith("http://") || audioUrl.startsWith("https://")) {
                return downloadAudioUrlToCache(audioUrl, expectedGen);
            }

            String audioDataB64 = audio.optString("data", "").trim();
            if (!TextUtils.isEmpty(audioDataB64)) {
                byte[] decoded = Base64.decode(audioDataB64, Base64.DEFAULT);
                if (decoded != null && decoded.length > 44) {
                    File out = new File(getCacheDir(), "voo_announce_tts_" + System.currentTimeMillis() + ".wav");
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        fos.write(decoded);
                        fos.flush();
                    }
                    return out;
                }
            }
            return null;
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private File downloadAudioUrlToCache(String audioUrl, int expectedGen) {
        HttpURLConnection dlConn = null;
        File temp = null;
        try {
            URL url = new URL(audioUrl);
            dlConn = (HttpURLConnection) url.openConnection();
            dlConn.setRequestMethod("GET");
            dlConn.setInstanceFollowRedirects(true);
            dlConn.setConnectTimeout(DASHSCOPE_TTS_TIMEOUT_MS);
            dlConn.setReadTimeout(DASHSCOPE_TTS_TIMEOUT_MS);

            int code = dlConn.getResponseCode();
            if (code < 200 || code >= 300 || speechGen.get() != expectedGen) {
                return null;
            }

            String contentType = dlConn.getContentType();
            String lowerUrl = audioUrl.toLowerCase(Locale.ROOT);
            String lowerCt = contentType != null ? contentType.toLowerCase(Locale.ROOT) : "";
            String ext = (lowerUrl.contains(".mp3") || lowerCt.contains("mpeg") || lowerCt.contains("mp3"))
                ? ".mp3"
                : ".wav";

            temp = new File(getCacheDir(), "voo_announce_tts_" + System.currentTimeMillis() + ext);
            try (InputStream is = dlConn.getInputStream();
                 FileOutputStream fos = new FileOutputStream(temp)) {
                byte[] buf = new byte[8192];
                int read;
                while ((read = is.read(buf)) != -1) {
                    if (speechGen.get() != expectedGen) {
                        deleteFileSafely(temp);
                        return null;
                    }
                    fos.write(buf, 0, read);
                }
                fos.flush();
            }

            if (speechGen.get() != expectedGen || temp.length() <= 44L) {
                deleteFileSafely(temp);
                return null;
            }
            return temp;
        } catch (Throwable ignored) {
            deleteFileSafely(temp);
            return null;
        } finally {
            if (dlConn != null) {
                dlConn.disconnect();
            }
        }
    }

    private void playProactiveAudioFile(final File audioFile, final String fallbackText, final int myGen) {
        if (speechGen.get() != myGen) {
            deleteFileSafely(audioFile);
            return;
        }
        // Release any leftover player cleanly without bumping speechGen
        MediaPlayer prev = activeMediaPlayer;
        activeMediaPlayer = null;
        if (prev != null) {
            try {
                if (prev.isPlaying()) {
                    prev.stop();
                }
            } catch (Throwable ignored) {
                // Ignore
            }
            try {
                prev.release();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
        deleteFileSafely(activeTtsTempFile);
        activeTtsTempFile = audioFile;

        try {
            MediaPlayer mp = new MediaPlayer();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build());
            }
            mp.setDataSource(audioFile.getAbsolutePath());
            mp.setOnCompletionListener(player -> onProactiveSpeechFinished(myGen));
            mp.setOnErrorListener((player, what, extra) -> {
                if (speechGen.get() == myGen) {
                    stopMediaPlayerOnly();
                    speakWithAndroidTts(fallbackText, myGen);
                }
                return true;
            });
            mp.prepare();
            if (speechGen.get() != myGen) {
                mp.release();
                deleteFileSafely(audioFile);
                if (activeTtsTempFile == audioFile) {
                    activeTtsTempFile = null;
                }
                return;
            }
            int durationMs = 0;
            try {
                durationMs = mp.getDuration();
            } catch (Throwable ignored) {
                // Ignore
            }
            if (announceBubbleRoot != null && durationMs > 0) {
                scheduleAnnounceAutoCollapse(Math.max(ANNOUNCE_FALLBACK_COLLAPSE_MS, durationMs + 4000L));
            }
            requestTransientAudioFocus();
            activeMediaPlayer = mp;
            if (petView != null) {
                petView.setVoicePulseActive(true);
            }
            mp.start();
        } catch (Throwable ignored) {
            stopMediaPlayerOnly();
            if (speechGen.get() == myGen) {
                speakWithAndroidTts(fallbackText, myGen);
            }
        }
    }

    private void stopMediaPlayerOnly() {
        MediaPlayer mp = activeMediaPlayer;
        activeMediaPlayer = null;
        if (mp != null) {
            try {
                if (mp.isPlaying()) {
                    mp.stop();
                }
            } catch (Throwable ignored) {
                // Ignore
            }
            try {
                mp.release();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
        File temp = activeTtsTempFile;
        activeTtsTempFile = null;
        deleteFileSafely(temp);
    }

    private void speakWithAndroidTts(final String text, final int myGen) {
        if (speechGen.get() != myGen || TextUtils.isEmpty(text)) {
            return;
        }
        requestTransientAudioFocus();

        if (nativeAndroidTts == null) {
            pendingAndroidTtsText = text;
            pendingAndroidTtsGen = myGen;
            try {
                nativeAndroidTts = new TextToSpeech(getApplicationContext(), status -> mainHandler.post(() -> {
                    if (nativeAndroidTts == null) {
                        return;
                    }
                    if (status == TextToSpeech.SUCCESS) {
                        nativeTtsReady = true;
                        configureAndroidTtsEngine(nativeAndroidTts);
                        String queuedText = pendingAndroidTtsText;
                        int queuedGen = pendingAndroidTtsGen;
                        pendingAndroidTtsText = null;
                        pendingAndroidTtsGen = -1;
                        if (!TextUtils.isEmpty(queuedText) && queuedGen == speechGen.get()) {
                            dispatchAndroidTtsSpeak(queuedText, queuedGen);
                        }
                    } else {
                        nativeTtsReady = false;
                        int failedGen = pendingAndroidTtsGen;
                        pendingAndroidTtsText = null;
                        pendingAndroidTtsGen = -1;
                        if (failedGen == speechGen.get()) {
                            onProactiveSpeechFinished(failedGen);
                        }
                    }
                }));
            } catch (Throwable ignored) {
                nativeAndroidTts = null;
                nativeTtsReady = false;
                pendingAndroidTtsText = null;
                pendingAndroidTtsGen = -1;
                onProactiveSpeechFinished(myGen);
            }
            return;
        }

        if (!nativeTtsReady) {
            pendingAndroidTtsText = text;
            pendingAndroidTtsGen = myGen;
            return;
        }

        dispatchAndroidTtsSpeak(text, myGen);
    }

    private void configureAndroidTtsEngine(TextToSpeech tts) {
        try {
            int langRes = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
            if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                langRes = tts.setLanguage(Locale.CHINA);
            }
            if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.getDefault());
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                tts.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build());
            }
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                    // Active speech started
                }

                @Override
                public void onDone(String utteranceId) {
                    int finishedGen = parseUtteranceGen(utteranceId);
                    mainHandler.post(() -> onProactiveSpeechFinished(finishedGen));
                }

                @Override
                @SuppressWarnings("deprecation")
                public void onError(String utteranceId) {
                    int finishedGen = parseUtteranceGen(utteranceId);
                    mainHandler.post(() -> onProactiveSpeechFinished(finishedGen));
                }

                @Override
                public void onError(String utteranceId, int errorCode) {
                    int finishedGen = parseUtteranceGen(utteranceId);
                    mainHandler.post(() -> onProactiveSpeechFinished(finishedGen));
                }
            });
        } catch (Throwable ignored) {
            // Safe fallback
        }
    }

    private void dispatchAndroidTtsSpeak(String text, int myGen) {
        if (nativeAndroidTts == null || !nativeTtsReady || speechGen.get() != myGen) {
            return;
        }
        try {
            if (petView != null) {
                petView.setVoicePulseActive(true);
            }
            String utteranceId = "voo_ann_" + myGen;
            int res = nativeAndroidTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
            if (res != TextToSpeech.SUCCESS) {
                onProactiveSpeechFinished(myGen);
            }
        } catch (Throwable ignored) {
            onProactiveSpeechFinished(myGen);
        }
    }

    private static int parseUtteranceGen(String utteranceId) {
        if (utteranceId == null || !utteranceId.startsWith("voo_ann_")) {
            return -1;
        }
        try {
            return Integer.parseInt(utteranceId.substring("voo_ann_".length()));
        } catch (NumberFormatException ignored) {
            return -1;
        }
    }

    private void onProactiveSpeechFinished(int finishedGen) {
        if (finishedGen >= 0 && speechGen.get() != finishedGen) {
            return;
        }
        stopMediaPlayerOnly();
        abandonTransientAudioFocus();
        releaseAnnounceWakeLock();
        if (petView != null && voiceUiPhase != VoiceUiPhase.LISTENING) {
            petView.setVoicePulseActive(false);
        }
        if (announceBubbleRoot != null) {
            scheduleAnnounceAutoCollapse(ANNOUNCE_POST_SPEECH_COLLAPSE_MS);
        } else if (!floatingPetEnabled && operatorBannerView == null) {
            cleanupAllOverlaysAndMedia();
            stopSelf();
        } else {
            syncWakeWordLifecycle();
        }
    }

    private void showAnnounceBubbleBesidePet(String title, String body) {
        removeAnnounceBubbleOnly();
        if (windowManager == null || petLayoutParams == null) {
            return;
        }

        int primary = getCardPrimaryTextColor();
        int secondary = getCardSecondaryTextColor();
        int accent = getSpeciesAccentColor();

        FrameLayout root = new FrameLayout(this);
        root.setClickable(true);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(getCardBgColor());
        cardBg.setCornerRadius(dpToPx(16f));
        cardBg.setStroke(Math.max(1, dpToPx(1.1f)), getCardBorderColor());
        root.setBackground(cardBg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            root.setElevation(dpToPx(12f));
        }

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dpToPx(12f), dpToPx(10f), dpToPx(12f), dpToPx(10f));
        col.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        // Top Row: accent dot + title + dismiss ✕
        LinearLayout topRow = new LinearLayout(this);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);
        topRow.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        View dot = new View(this);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dpToPx(7f), dpToPx(7f));
        dotLp.setMarginEnd(dpToPx(6f));
        dot.setLayoutParams(dotLp);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(accent);
        dot.setBackground(dotBg);

        TextView tvTitle = new TextView(this);
        tvTitle.setText(title);
        tvTitle.setTextColor(primary);
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tvTitle.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
        tvTitle.setSingleLine(true);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        tvTitle.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView btnClose = new TextView(this);
        btnClose.setText("\u2715");
        btnClose.setContentDescription("\u5173\u95ED\u63D0\u9192");
        btnClose.setTextColor(secondary);
        btnClose.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        btnClose.setTypeface(Typeface.DEFAULT_BOLD);
        btnClose.setGravity(Gravity.CENTER);
        btnClose.setLayoutParams(new LinearLayout.LayoutParams(dpToPx(22f), dpToPx(22f)));
        GradientDrawable closeBg = new GradientDrawable();
        closeBg.setShape(GradientDrawable.OVAL);
        closeBg.setColor(isDarkTheme() ? Color.parseColor("#22FFFFFF") : Color.parseColor("#12000000"));
        btnClose.setBackground(closeBg);
        btnClose.setOnClickListener(v -> {
            stopTtsPlayback();
            collapseAnnounceBubbleAndFinish();
        });

        topRow.addView(dot);
        topRow.addView(tvTitle);
        topRow.addView(btnClose);
        col.addView(topRow);

        // Announcement text
        TextView tvBody = new TextView(this);
        tvBody.setText(body);
        tvBody.setTextColor(primary);
        tvBody.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvBody.setMaxLines(4);
        tvBody.setEllipsize(TextUtils.TruncateAt.END);
        tvBody.setLineSpacing(0f, 1.22f);
        LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        bodyLp.topMargin = dpToPx(6f);
        tvBody.setLayoutParams(bodyLp);
        col.addView(tvBody);

        // Action micro-row
        LinearLayout actionsRow = new LinearLayout(this);
        actionsRow.setOrientation(LinearLayout.HORIZONTAL);
        actionsRow.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams actionsLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        actionsLp.topMargin = dpToPx(8f);
        actionsRow.setLayoutParams(actionsLp);

        TextView btnOpen = new TextView(this);
        btnOpen.setText("\u6253\u5F00\u5C0FV");
        btnOpen.setTextColor(secondary);
        btnOpen.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        btnOpen.setTypeface(Typeface.DEFAULT_BOLD);
        btnOpen.setPadding(dpToPx(9f), dpToPx(4f), dpToPx(9f), dpToPx(4f));
        LinearLayout.LayoutParams openLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        openLp.setMarginEnd(dpToPx(6f));
        btnOpen.setLayoutParams(openLp);
        GradientDrawable openBg = new GradientDrawable();
        openBg.setColor(isDarkTheme() ? Color.parseColor("#1EFFFFFF") : Color.parseColor("#12000000"));
        openBg.setCornerRadius(dpToPx(10f));
        btnOpen.setBackground(openBg);
        btnOpen.setOnClickListener(v -> {
            stopTtsPlayback();
            collapseAnnounceBubbleAndFinish();
            launchMainApp(null);
        });

        TextView btnAck = new TextView(this);
        btnAck.setText("\u77E5\u9053\u4E86");
        btnAck.setTextColor(Color.WHITE);
        btnAck.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        btnAck.setTypeface(Typeface.DEFAULT_BOLD);
        btnAck.setPadding(dpToPx(10f), dpToPx(4f), dpToPx(10f), dpToPx(4f));
        btnAck.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        GradientDrawable ackBg = new GradientDrawable();
        ackBg.setColor(isDarkTheme() ? Color.parseColor("#2563EB") : Color.parseColor("#D97706"));
        ackBg.setCornerRadius(dpToPx(10f));
        btnAck.setBackground(ackBg);
        btnAck.setOnClickListener(v -> {
            stopTtsPlayback();
            collapseAnnounceBubbleAndFinish();
        });

        actionsRow.addView(btnOpen);
        actionsRow.addView(btnAck);
        col.addView(actionsRow);

        root.addView(col);

        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
            miniChatWidthPx,
            WindowManager.LayoutParams.WRAP_CONTENT,
            getOverlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        lp.gravity = Gravity.TOP | Gravity.START;

        announceBubbleRoot = root;
        announceBubbleLayoutParams = lp;
        computeAnnounceBubblePosition(dpToPx(108f));

        root.addOnLayoutChangeListener((v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int measuredH = bottom - top;
            if (measuredH > 0 && announceBubbleRoot != null && announceBubbleLayoutParams != null) {
                int oldY = announceBubbleLayoutParams.y;
                computeAnnounceBubblePosition(measuredH);
                if (announceBubbleLayoutParams.y != oldY) {
                    safeUpdateViewLayout(announceBubbleRoot, announceBubbleLayoutParams);
                }
            }
        });

        try {
            windowManager.addView(root, lp);
            root.setAlpha(0f);
            root.setScaleX(0.92f);
            root.setScaleY(0.92f);
            root.animate()
                .alpha(1f)
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(190L)
                .setInterpolator(new DecelerateInterpolator(1.6f))
                .start();
        } catch (Throwable ignored) {
            announceBubbleRoot = null;
            announceBubbleLayoutParams = null;
        }
    }

    private void computeAnnounceBubblePosition(int cardHeightPx) {
        if (announceBubbleLayoutParams == null || petLayoutParams == null) {
            return;
        }
        int screenW = getScreenWidth();
        int screenH = getScreenHeight();
        int marginX = dpToPx(8f);

        int bubbleX;
        if (dockedRight) {
            bubbleX = petLayoutParams.x - miniChatGapPx - miniChatWidthPx;
            bubbleX = Math.max(marginX, bubbleX);
        } else {
            bubbleX = petLayoutParams.x + petLayoutParams.width + miniChatGapPx;
            bubbleX = Math.min(Math.max(marginX, screenW - miniChatWidthPx - marginX), bubbleX);
        }

        int petCenterY = petLayoutParams.y + (petLayoutParams.height / 2);
        int desiredY = petCenterY - (cardHeightPx / 2);
        int minY = dpToPx(36f);
        int maxY = Math.max(minY, screenH - cardHeightPx - dpToPx(48f));
        int bubbleY = Math.max(minY, Math.min(maxY, desiredY));

        announceBubbleLayoutParams.x = bubbleX;
        announceBubbleLayoutParams.y = bubbleY;
    }

    private void scheduleAnnounceAutoCollapse(long delayMs) {
        if (announceAutoCollapseRunnable != null) {
            mainHandler.removeCallbacks(announceAutoCollapseRunnable);
        }
        announceAutoCollapseRunnable = this::collapseAnnounceBubbleAndFinish;
        mainHandler.postDelayed(announceAutoCollapseRunnable, Math.max(1000L, delayMs));
    }

    private void collapseAnnounceBubbleAndFinish() {
        removeAnnounceBubbleOnly();
        if (floatingPetEnabled) {
            if (running && visualState != VisualState.MINI_CHAT_OPEN) {
                transitionToDockedTab();
            } else {
                syncWakeWordLifecycle();
            }
        } else {
            // Alarm woke service temporarily while floating pet wasn't enabled: clean up & stopSelf
            if (operatorBannerView == null) {
                cleanupAllOverlaysAndMedia();
                stopSelf();
            } else {
                detachPetViewOnly();
            }
        }
    }

    private void removeAnnounceBubbleOnly() {
        if (announceAutoCollapseRunnable != null) {
            mainHandler.removeCallbacks(announceAutoCollapseRunnable);
            announceAutoCollapseRunnable = null;
        }
        if (announceBubbleRoot != null && windowManager != null) {
            try {
                windowManager.removeViewImmediate(announceBubbleRoot);
            } catch (Exception ignored) {
                try {
                    windowManager.removeView(announceBubbleRoot);
                } catch (Exception ignoredAgain) {
                    // Already removed
                }
            }
        }
        announceBubbleRoot = null;
        announceBubbleLayoutParams = null;
    }

    private void detachPetViewOnly() {
        running = false;
        if (petView != null) {
            petView.stopAnimations();
            if (windowManager != null) {
                try {
                    windowManager.removeViewImmediate(petView);
                } catch (Exception ignored) {
                    try {
                        windowManager.removeView(petView);
                    } catch (Exception ignoredAgain) {
                        // Already detached
                    }
                }
            }
            petView = null;
        }
        petLayoutParams = null;
    }

    @SuppressWarnings("deprecation")
    private void requestTransientAudioFocus() {
        if (audioManager == null) {
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (activeAudioFocusRequest == null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
                    activeAudioFocusRequest = new AudioFocusRequest.Builder(
                        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
                    )
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(audioFocusListener)
                        .build();
                }
                audioManager.requestAudioFocus(activeAudioFocusRequest);
            } else {
                audioManager.requestAudioFocus(
                    audioFocusListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
                );
            }
        } catch (Throwable ignored) {
            // Safe fallback
        }
    }

    @SuppressWarnings("deprecation")
    private void abandonTransientAudioFocus() {
        if (audioManager == null) {
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (activeAudioFocusRequest != null) {
                    audioManager.abandonAudioFocusRequest(activeAudioFocusRequest);
                    activeAudioFocusRequest = null;
                }
            } else if (audioFocusListener != null) {
                audioManager.abandonAudioFocus(audioFocusListener);
            }
        } catch (Throwable ignored) {
            // Safe fallback
        }
    }

    private void acquireAnnounceWakeLock() {
        try {
            if (announceWakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    announceWakeLock = pm.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "moss:FloatingPetAnnounceWakeLock"
                    );
                    announceWakeLock.setReferenceCounted(false);
                }
            }
            if (announceWakeLock != null) {
                announceWakeLock.acquire(ANNOUNCE_WAKELOCK_TIMEOUT_MS);
            }
        } catch (Throwable ignored) {
            // Ignore wake lock restrictions
        }
    }

    private void releaseAnnounceWakeLock() {
        if (announceWakeLock != null) {
            try {
                if (announceWakeLock.isHeld()) {
                    announceWakeLock.release();
                }
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    private void shutdownAndroidTtsSafely() {
        pendingAndroidTtsText = null;
        pendingAndroidTtsGen = -1;
        nativeTtsReady = false;
        TextToSpeech tts = nativeAndroidTts;
        nativeAndroidTts = null;
        if (tts != null) {
            try {
                tts.stop();
            } catch (Throwable ignored) {
                // Ignore
            }
            try {
                tts.shutdown();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    private static void deleteFileSafely(File file) {
        if (file != null && file.exists()) {
            try {
                file.delete();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    private static String cleanSpokenAnnouncementText(String raw) {
        if (TextUtils.isEmpty(raw)) {
            return "";
        }
        String s = stripMoodPrefix(raw);
        s = MOOD_TAG_PATTERN.matcher(s).replaceAll(" ");
        s = STAGE_ASTERISK_PATTERN.matcher(s).replaceAll(" ");
        s = STAGE_PAREN_ZH_PATTERN.matcher(s).replaceAll(" ");
        s = STAGE_PAREN_EN_PATTERN.matcher(s).replaceAll(" ");
        s = s.replaceAll("[#*`~]+", "");
        s = s.replaceAll("\\s+", " ").trim();
        return s;
    }

    private void appendMiniHistory(String userText, String assistantText) {
        synchronized (miniHistory) {
            try {
                if (!TextUtils.isEmpty(userText)) {
                    JSONObject u = new JSONObject();
                    u.put("role", "user");
                    u.put("content", userText);
                    miniHistory.add(u);
                }
                if (!TextUtils.isEmpty(assistantText)) {
                    JSONObject a = new JSONObject();
                    a.put("role", "assistant");
                    a.put("content", assistantText);
                    miniHistory.add(a);
                }
                while (miniHistory.size() > MAX_MINI_HISTORY_ITEMS) {
                    miniHistory.remove(0);
                }
            } catch (Exception ignored) {
                // Safe
            }
        }
    }

    // -------------------------------------------------------------------------
    // UI Phase & Thinking Dots Helpers
    // -------------------------------------------------------------------------

    private void setVoicePhase(VoiceUiPhase phase, String subtitleOrThinking) {
        this.voiceUiPhase = phase;
        if (petView != null) {
            petView.setVoicePulseActive(phase == VoiceUiPhase.LISTENING || phase == VoiceUiPhase.SPEAKING);
        }

        if (phase == VoiceUiPhase.THINKING) {
            if (miniThinkingRow != null) {
                miniThinkingRow.setVisibility(View.VISIBLE);
            }
            if (miniSubtitleView != null) {
                miniSubtitleView.setVisibility(View.GONE);
            }
            if (miniThinkingTextView != null && !TextUtils.isEmpty(subtitleOrThinking)) {
                miniThinkingTextView.setText(subtitleOrThinking);
            }
            startThinkingDotsAnimation();
        } else {
            stopThinkingDotsAnimation();
            if (miniThinkingRow != null) {
                miniThinkingRow.setVisibility(View.GONE);
            }
            if (miniSubtitleView != null) {
                miniSubtitleView.setVisibility(View.VISIBLE);
                if (subtitleOrThinking != null) {
                    miniSubtitleView.setText(subtitleOrThinking);
                }
            }
        }

        refreshAutoPillLabel();
    }

    private void updateThinkingProgress(String progressText) {
        if (voiceUiPhase != VoiceUiPhase.THINKING) {
            setVoicePhase(VoiceUiPhase.THINKING, progressText);
        } else if (miniThinkingTextView != null && !TextUtils.isEmpty(progressText)) {
            miniThinkingTextView.setText(progressText);
        }
    }

    private void startThinkingDotsAnimation() {
        if (thinkingDotsAnimator != null && thinkingDotsAnimator.isRunning()) {
            return;
        }
        thinkingDotsAnimator = ValueAnimator.ofFloat(0f, (float) (Math.PI * 2.0));
        thinkingDotsAnimator.setDuration(1050L);
        thinkingDotsAnimator.setRepeatCount(ValueAnimator.INFINITE);
        thinkingDotsAnimator.addUpdateListener(anim -> {
            float phase = (Float) anim.getAnimatedValue();
            for (int i = 0; i < 3; i++) {
                View dot = thinkingDotViews[i];
                if (dot != null) {
                    float wave = (float) (0.5 + 0.5 * Math.sin(phase - i * 0.85));
                    dot.setAlpha(0.32f + 0.68f * wave);
                    float scale = 0.78f + 0.36f * wave;
                    dot.setScaleX(scale);
                    dot.setScaleY(scale);
                }
            }
        });
        thinkingDotsAnimator.start();
    }

    private void stopThinkingDotsAnimation() {
        if (thinkingDotsAnimator != null) {
            thinkingDotsAnimator.cancel();
            thinkingDotsAnimator = null;
        }
    }

    // -------------------------------------------------------------------------
    // Smart Card / Webpage Open Prompt & Floating Desktop WebView Card (86% x 56%)
    // -------------------------------------------------------------------------

    private void showCardAskPanel(JSONArray commands) {
        pendingAskUiCommands = commands;
        if (cardAskContainer != null) {
            if (cardRememberCheckbox != null) {
                cardRememberCheckbox.setChecked(false);
            }
            cardAskContainer.setVisibility(View.VISIBLE);
        }
    }

    private void hideCardAskPanel() {
        pendingAskUiCommands = null;
        if (cardAskContainer != null) {
            cardAskContainer.setVisibility(View.GONE);
        }
    }

    private void handleCardChoice(String chosenMode) {
        JSONArray commands = pendingAskUiCommands;
        boolean remember = cardRememberCheckbox != null && cardRememberCheckbox.isChecked();
        if (remember) {
            currentCardOpenMode = normalizeCardOpenMode(chosenMode);
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putString(KEY_CARD_OPEN_MODE, currentCardOpenMode)
                .apply();
        }
        hideCardAskPanel();

        if (commands == null || commands.length() == 0) {
            return;
        }
        if (CARD_MODE_APP.equals(chosenMode)) {
            closeMiniVoiceWindow(true);
            launchMainApp(commands.toString());
        } else {
            JSONObject first = commands.optJSONObject(0);
            if (first != null) {
                openFloatingCardOverlay(first, commands);
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void openFloatingCardOverlay(JSONObject command, final JSONArray allCommands) {
        closeFloatingCardOverlay();
        if (windowManager == null || command == null) {
            return;
        }

        String type = command.optString("type", "");
        String title = command.optString("title", currentPetName + " \u8BE6\u60C5\u5361\u7247");
        if (TextUtils.isEmpty(title)) {
            title = currentPetName + " \u8BE6\u60C5\u5361\u7247";
        }
        String url = command.optString("url", "").trim();
        String html = command.optString("html", "");

        int screenW = getScreenWidth();
        int screenH = getScreenHeight();
        int cardW = Math.round(screenW * 0.86f);
        int cardH = Math.round(screenH * 0.56f);

        FrameLayout container = new FrameLayout(this);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(getCardBgColor());
        bg.setCornerRadius(dpToPx(18f));
        bg.setStroke(Math.max(1, dpToPx(1f)), getCardBorderColor());
        container.setBackground(bg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            container.setElevation(dpToPx(18f));
            container.setClipToOutline(true);
        }

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // Top Title Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dpToPx(14f), dpToPx(10f), dpToPx(10f), dpToPx(10f));
        topBar.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        TextView tvTitle = new TextView(this);
        tvTitle.setText(title);
        tvTitle.setTextColor(getCardPrimaryTextColor());
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        tvTitle.setTypeface(Typeface.DEFAULT_BOLD);
        tvTitle.setSingleLine(true);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        tvTitle.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView btnToApp = new TextView(this);
        btnToApp.setText("\u2197");
        btnToApp.setTextColor(getCardPrimaryTextColor());
        btnToApp.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        btnToApp.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams toAppLp = new LinearLayout.LayoutParams(dpToPx(30f), dpToPx(30f));
        toAppLp.setMarginEnd(dpToPx(6f));
        btnToApp.setLayoutParams(toAppLp);
        GradientDrawable circleBg = new GradientDrawable();
        circleBg.setShape(GradientDrawable.OVAL);
        circleBg.setColor(isDarkTheme() ? Color.parseColor("#22FFFFFF") : Color.parseColor("#14000000"));
        btnToApp.setBackground(circleBg);
        btnToApp.setOnClickListener(v -> {
            closeFloatingCardOverlay();
            closeMiniVoiceWindow(true);
            launchMainApp(allCommands != null ? allCommands.toString() : null);
        });

        TextView btnClose = new TextView(this);
        btnClose.setText("\u2715");
        btnClose.setTextColor(getCardPrimaryTextColor());
        btnClose.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        btnClose.setGravity(Gravity.CENTER);
        btnClose.setLayoutParams(new LinearLayout.LayoutParams(dpToPx(30f), dpToPx(30f)));
        GradientDrawable closeBg = new GradientDrawable();
        closeBg.setShape(GradientDrawable.OVAL);
        closeBg.setColor(isDarkTheme() ? Color.parseColor("#22FFFFFF") : Color.parseColor("#14000000"));
        btnClose.setBackground(closeBg);
        btnClose.setOnClickListener(v -> closeFloatingCardOverlay());

        topBar.addView(tvTitle);
        topBar.addView(btnToApp);
        topBar.addView(btnClose);
        col.addView(topBar);

        View divider = new View(this);
        divider.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            Math.max(1, dpToPx(1f))
        ));
        divider.setBackgroundColor(getCardBorderColor());
        col.addView(divider);

        WebView webView = new WebView(this);
        webView.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        ));
        webView.setBackgroundColor(isDarkTheme() ? Color.parseColor("#FF0F1422") : Color.WHITE);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            ws.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        }
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                String scheme = uri != null && uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
                return !("http".equals(scheme) || "https".equals(scheme));
            }
        });

        col.addView(webView);
        container.addView(col);

        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
            cardW,
            cardH,
            getOverlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        );
        lp.gravity = Gravity.CENTER;

        try {
            windowManager.addView(container, lp);
            floatingCardRoot = container;
            floatingCardWebView = webView;

            if ("open_browser".equals(type) && (url.startsWith("http://") || url.startsWith("https://"))) {
                webView.loadUrl(url);
            } else if (!TextUtils.isEmpty(html)) {
                webView.loadDataWithBaseURL(currentServerUrl + "/", html, "text/html", "UTF-8", null);
            } else if (url.startsWith("http://") || url.startsWith("https://")) {
                webView.loadUrl(url);
            } else {
                String fallbackHtml = "<html><body style='font-family:sans-serif;padding:18px;'><h3>"
                    + TextUtils.htmlEncode(title) + "</h3></body></html>";
                webView.loadDataWithBaseURL(null, fallbackHtml, "text/html", "UTF-8", null);
            }
        } catch (Throwable ignored) {
            closeFloatingCardOverlay();
        }
    }

    private void closeFloatingCardOverlay() {
        if (floatingCardWebView != null) {
            try {
                floatingCardWebView.stopLoading();
                floatingCardWebView.loadUrl("about:blank");
                floatingCardWebView.removeAllViews();
                floatingCardWebView.destroy();
            } catch (Throwable ignored) {
                // Safe teardown
            }
            floatingCardWebView = null;
        }
        if (floatingCardRoot != null && windowManager != null) {
            try {
                windowManager.removeViewImmediate(floatingCardRoot);
            } catch (Exception ignored) {
                try {
                    windowManager.removeView(floatingCardRoot);
                } catch (Exception ignoredAgain) {
                    // Already removed
                }
            }
            floatingCardRoot = null;
        }
    }

    private void launchMainApp(String pendingUiCommandsJson) {
        try {
            Intent launchIntent = new Intent(this, MainActivity.class);
            launchIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            if (!TextUtils.isEmpty(pendingUiCommandsJson)) {
                launchIntent.putExtra(EXTRA_PENDING_UI_COMMANDS, pendingUiCommandsJson);
            }
            startActivity(launchIntent);
        } catch (Exception ignored) {
            // Avoid crashing if OEM restricts background Activity starts
        }
    }

    // -------------------------------------------------------------------------
    // V4.0 Operator Mode Banner + Red "停" Emergency Stop Pill
    // -------------------------------------------------------------------------

    @SuppressLint("ClickableViewAccessibility")
    private void showOperatorBannerInternal(String statusText) {
        if (windowManager == null || !canDrawOverlays(this)) {
            return;
        }
        String label = !TextUtils.isEmpty(statusText)
            ? statusText.trim()
            : "\u5C0FV \u6B63\u5728\u5E2E\u4E3B\u4EBA\u64CD\u4F5C\u624B\u673A\u2026";

        if (operatorBannerView != null && operatorStatusTextView != null) {
            operatorStatusTextView.setText(label);
            return;
        }

        LinearLayout pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dpToPx(12f), dpToPx(6f), dpToPx(6f), dpToPx(6f));

        GradientDrawable pillBg = new GradientDrawable();
        pillBg.setColor(Color.parseColor("#EC111827"));
        pillBg.setCornerRadius(dpToPx(24f));
        pillBg.setStroke(Math.max(1, dpToPx(1.2f)), Color.parseColor("#9938E8FF"));
        pill.setBackground(pillBg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            pill.setElevation(dpToPx(14f));
        }

        // Pulsing active indicator dot
        View dot = new View(this);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dpToPx(8f), dpToPx(8f));
        dotLp.setMarginEnd(dpToPx(8f));
        dot.setLayoutParams(dotLp);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(Color.parseColor("#38E8FF"));
        dot.setBackground(dotBg);

        // Live step status text
        TextView tvStatus = new TextView(this);
        tvStatus.setText(label);
        tvStatus.setTextColor(Color.parseColor("#F8FAFC"));
        tvStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvStatus.setTypeface(Typeface.DEFAULT_BOLD);
        tvStatus.setSingleLine(true);
        tvStatus.setEllipsize(TextUtils.TruncateAt.END);
        tvStatus.setMaxWidth(dpToPx(205f));
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        statusLp.setMarginEnd(dpToPx(10f));
        tvStatus.setLayoutParams(statusLp);

        // Prominent Red "停" Emergency Stop Pill Button
        TextView btnStop = new TextView(this);
        btnStop.setText("\u25A0 \u505C");
        btnStop.setTextColor(Color.WHITE);
        btnStop.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        btnStop.setTypeface(Typeface.DEFAULT_BOLD);
        btnStop.setGravity(Gravity.CENTER);
        btnStop.setPadding(dpToPx(12f), dpToPx(5f), dpToPx(12f), dpToPx(5f));
        btnStop.setMinWidth(dpToPx(54f));
        GradientDrawable stopBg = new GradientDrawable();
        stopBg.setColor(Color.parseColor("#EF4444"));
        stopBg.setCornerRadius(dpToPx(16f));
        stopBg.setStroke(Math.max(1, dpToPx(1f)), Color.parseColor("#FCA5A5"));
        btnStop.setBackground(stopBg);
        btnStop.setOnClickListener(v -> {
            vibrateShortPulse();
            MossAccessibilityService.triggerEmergencyStop(MossFloatingPetService.this);
            Toast.makeText(
                getApplicationContext(),
                "\u5DF2\u6025\u505C\uFF01\u63A7\u5236\u6743\u5DF2\u4EA4\u8FD8\u4E3B\u4EBA",
                Toast.LENGTH_SHORT
            ).show();
            hideOperatorBannerInternal();
            if (!floatingPetEnabled) {
                stopSelf();
            }
        });

        pill.addView(dot);
        pill.addView(tvStatus);
        pill.addView(btnStop);

        // Allow dragging banner vertically so it never obscures top controls
        tvStatus.setOnTouchListener((v, event) -> {
            if (operatorBannerLayoutParams == null || operatorBannerView == null) {
                return false;
            }
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    operatorDragDownRawY = event.getRawY();
                    operatorDragStartY = operatorBannerLayoutParams.y;
                    return true;
                case MotionEvent.ACTION_MOVE:
                    int dy = Math.round(event.getRawY() - operatorDragDownRawY);
                    int screenH = getScreenHeight();
                    operatorBannerLayoutParams.y = Math.max(
                        dpToPx(24f),
                        Math.min(Math.max(dpToPx(64f), screenH - dpToPx(96f)), operatorDragStartY + dy)
                    );
                    safeUpdateViewLayout(operatorBannerView, operatorBannerLayoutParams);
                    return true;
                default:
                    return false;
            }
        });

        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            getOverlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        lp.y = dpToPx(38f);

        try {
            windowManager.addView(pill, lp);
            operatorBannerView = pill;
            operatorBannerLayoutParams = lp;
            operatorStatusTextView = tvStatus;
            operatorPulseDotView = dot;
            startOperatorPulseAnimation();
        } catch (Throwable ignored) {
            hideOperatorBannerInternal();
        }
    }

    private void startOperatorPulseAnimation() {
        stopOperatorPulseAnimation();
        if (operatorPulseDotView == null) {
            return;
        }
        operatorPulseAnimator = ValueAnimator.ofFloat(0.35f, 1.0f);
        operatorPulseAnimator.setDuration(750L);
        operatorPulseAnimator.setRepeatCount(ValueAnimator.INFINITE);
        operatorPulseAnimator.setRepeatMode(ValueAnimator.REVERSE);
        operatorPulseAnimator.addUpdateListener(anim -> {
            if (operatorPulseDotView != null) {
                float val = (Float) anim.getAnimatedValue();
                operatorPulseDotView.setAlpha(val);
            }
        });
        operatorPulseAnimator.start();
    }

    private void stopOperatorPulseAnimation() {
        if (operatorPulseAnimator != null) {
            operatorPulseAnimator.cancel();
            operatorPulseAnimator = null;
        }
    }

    private void hideOperatorBannerInternal() {
        stopOperatorPulseAnimation();
        if (operatorBannerView != null && windowManager != null) {
            try {
                windowManager.removeViewImmediate(operatorBannerView);
            } catch (Exception ignored) {
                try {
                    windowManager.removeView(operatorBannerView);
                } catch (Exception ignoredAgain) {
                    // Already removed
                }
            }
        }
        operatorBannerView = null;
        operatorBannerLayoutParams = null;
        operatorStatusTextView = null;
        operatorPulseDotView = null;
    }

    // -------------------------------------------------------------------------
    // Cleanup & Utility Helpers
    // -------------------------------------------------------------------------

    private void cleanupAllOverlaysAndMedia() {
        running = false;
        mainHandler.removeCallbacks(longPressRunnable);
        mainHandler.removeCallbacks(autoFoldRunnable);
        cancelSnapAnimator();
        removeAnnounceBubbleOnly();
        stopActiveCapture();
        stopTtsPlayback();
        closeFloatingCardOverlay();
        hideOperatorBannerInternal();
        removeMiniChatCardOnly();
        removeDismissBackdropOnly();

        if (petView != null) {
            petView.stopAnimations();
            if (windowManager != null) {
                try {
                    windowManager.removeViewImmediate(petView);
                } catch (Exception ignored) {
                    try {
                        windowManager.removeView(petView);
                    } catch (Exception ignoredAgain) {
                        // Already detached
                    }
                }
            }
            petView = null;
        }
        petLayoutParams = null;
    }

    private void performPetHaptic() {
        if (petView != null) {
            try {
                petView.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            } catch (Throwable ignored) {
                // Ignore
            }
        }
        vibrateShortPulse();
    }

    @SuppressWarnings("deprecation")
    private void vibrateShortPulse() {
        try {
            Vibrator vibrator = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) {
                    vibrator = vm.getDefaultVibrator();
                }
            } else {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) {
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createOneShot(28L, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                vibrator.vibrate(28L);
            }
        } catch (Exception ignored) {
            // Safe fallback
        }
    }

    private void safeUpdateViewLayout(View view, WindowManager.LayoutParams lp) {
        if (windowManager != null && view != null && lp != null) {
            try {
                windowManager.updateViewLayout(view, lp);
            } catch (Exception ignored) {
                // View may have detached concurrently
            }
        }
    }

    private int clampY(int y, int viewHeightPx, int screenHeight) {
        int minY = dpToPx(32f);
        int maxY = Math.max(minY, screenHeight - viewHeightPx - dpToPx(52f));
        return Math.max(minY, Math.min(maxY, y));
    }

    private int getScreenWidth() {
        DisplayMetrics dm = getResources().getDisplayMetrics();
        return dm != null && dm.widthPixels > 0 ? dm.widthPixels : 1080;
    }

    private int getScreenHeight() {
        DisplayMetrics dm = getResources().getDisplayMetrics();
        return dm != null && dm.heightPixels > 0 ? dm.heightPixels : 2200;
    }

    private int dpToPx(float dp) {
        return Math.round(dp * density);
    }

    private static JSONArray filterDisplayUiCommands(JSONArray raw) {
        JSONArray filtered = new JSONArray();
        if (raw == null) {
            return filtered;
        }
        for (int i = 0; i < raw.length(); i++) {
            JSONObject obj = raw.optJSONObject(i);
            if (obj == null) {
                continue;
            }
            String type = obj.optString("type", "");
            if ("open_browser".equals(type) || "open_card".equals(type) || "show_card".equals(type)) {
                filtered.put(obj);
            }
        }
        return filtered;
    }

    private static String stripMoodPrefix(String raw) {
        if (TextUtils.isEmpty(raw)) {
            return "";
        }
        String s = raw.trim();
        if (s.startsWith("[")) {
            int end = s.indexOf(']');
            if (end > 0 && end < 24) {
                s = s.substring(end + 1).trim();
            }
        }
        return s;
    }

    public static String normalizeSpecies(String raw) {
        if (raw == null) {
            return SPECIES_POOP_COOL;
        }
        String trimmed = raw.trim().toLowerCase(Locale.ROOT);
        if (SPECIES_CYBER_CAT.equals(trimmed) || trimmed.contains("cat")) {
            return SPECIES_CYBER_CAT;
        }
        if (SPECIES_STORM_CLOUD.equals(trimmed) || trimmed.contains("cloud") || trimmed.contains("storm")) {
            return SPECIES_STORM_CLOUD;
        }
        return SPECIES_POOP_COOL;
    }

    public static String normalizeTheme(String raw) {
        if (raw == null) {
            return THEME_CREAM;
        }
        String trimmed = raw.trim().toLowerCase(Locale.ROOT);
        if (THEME_MINT.equals(trimmed)) {
            return THEME_MINT;
        }
        if (THEME_BLUSH.equals(trimmed)) {
            return THEME_BLUSH;
        }
        if (THEME_OBSIDIAN.equals(trimmed) || "dark".equals(trimmed)) {
            return THEME_OBSIDIAN;
        }
        return THEME_CREAM;
    }

    public static String normalizeVoiceMode(String raw) {
        if (raw != null && VOICE_MODE_PTT.equals(raw.trim().toLowerCase(Locale.ROOT))) {
            return VOICE_MODE_PTT;
        }
        return VOICE_MODE_AUTO;
    }

    public static String normalizeCardOpenMode(String raw) {
        if (raw == null) {
            return CARD_MODE_ASK;
        }
        String t = raw.trim().toLowerCase(Locale.ROOT);
        if (CARD_MODE_APP.equals(t)) {
            return CARD_MODE_APP;
        }
        if (CARD_MODE_OVERLAY.equals(t)) {
            return CARD_MODE_OVERLAY;
        }
        return CARD_MODE_ASK;
    }

    private static int parseLevelFromLabel(String label) {
        if (TextUtils.isEmpty(label)) {
            return 0;
        }
        StringBuilder digits = new StringBuilder();
        boolean started = false;
        for (int i = 0; i < label.length(); i++) {
            char c = label.charAt(i);
            if (c >= '0' && c <= '9') {
                digits.append(c);
                started = true;
            } else if (started) {
                break;
            }
        }
        if (digits.length() == 0) {
            return 0;
        }
        try {
            return Math.max(1, Math.min(99, Integer.parseInt(digits.toString())));
        } catch (NumberFormatException ignored) {
            return 0;
        }
    }

    // -------------------------------------------------------------------------
    // Custom Canvas View:
    //   State 1 (DOCKED_TAB): 14dp x 54dp flush matte-silicone capsule + V-horn logo
    //   State 2/3 (PEEKING_PET / MINI_CHAT_OPEN): 60dp x 60dp 100% frameless cute mascot
    //   Zero boxes, zero circle borders, zero Lv.x text!
    // -------------------------------------------------------------------------

    private static final class FloatingPetView extends View {

        private static final long BREATH_FRAME_INTERVAL_MS = 42L;

        private final float dp;

        private final Paint tabFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint tabBevelPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint tabShadowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint vLogoPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint vDotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

        private final Paint mascotShadowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint mascotFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint mascotStrokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint highlightPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint eyePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint catchlightPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint cheekPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint mouthPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint accentPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint voicePulsePaint = new Paint(Paint.ANTI_ALIAS_FLAG);

        private final Path tempPath = new Path();
        private final RectF tempRect = new RectF();

        private String species = SPECIES_POOP_COOL;
        private String uiTheme = THEME_CREAM;
        private boolean dockedRight = true;
        private VisualState state = VisualState.DOCKED_TAB;
        private boolean voicePulseActive = false;

        private float breathPhase = 0f;
        private float popProgress = 1f;
        private float tapProgress = 0f;
        private long lastBreathInvalidateMs = 0L;

        private ValueAnimator breathAnimator;
        private ValueAnimator popAnimator;
        private ValueAnimator tapAnimator;

        private int cachedWidth = -1;
        private int cachedHeight = -1;
        private String cachedSpecies = "";
        private String cachedTheme = "";

        FloatingPetView(Context context) {
            super(context);
            this.dp = context.getResources().getDisplayMetrics().density;
            initPaints();
        }

        private void initPaints() {
            tabFillPaint.setStyle(Paint.Style.FILL);

            tabBevelPaint.setStyle(Paint.Style.STROKE);
            tabBevelPaint.setStrokeWidth(1.0f * dp);

            tabShadowPaint.setStyle(Paint.Style.STROKE);
            tabShadowPaint.setStrokeWidth(1.5f * dp);

            vLogoPaint.setStyle(Paint.Style.STROKE);
            vLogoPaint.setStrokeWidth(1.65f * dp);
            vLogoPaint.setStrokeCap(Paint.Cap.ROUND);
            vLogoPaint.setStrokeJoin(Paint.Join.ROUND);

            vDotPaint.setStyle(Paint.Style.FILL);

            mascotShadowPaint.setStyle(Paint.Style.FILL);
            mascotShadowPaint.setColor(Color.argb(38, 22, 18, 28));

            mascotFillPaint.setStyle(Paint.Style.FILL);

            mascotStrokePaint.setStyle(Paint.Style.STROKE);
            mascotStrokePaint.setStrokeWidth(1.1f * dp);

            highlightPaint.setStyle(Paint.Style.FILL);
            highlightPaint.setColor(Color.argb(170, 255, 255, 255));

            eyePaint.setStyle(Paint.Style.FILL);
            eyePaint.setColor(Color.parseColor("#1D192B"));

            catchlightPaint.setStyle(Paint.Style.FILL);
            catchlightPaint.setColor(Color.WHITE);

            cheekPaint.setStyle(Paint.Style.FILL);
            cheekPaint.setColor(Color.argb(165, 255, 134, 162));

            mouthPaint.setStyle(Paint.Style.STROKE);
            mouthPaint.setColor(Color.parseColor("#35283B"));
            mouthPaint.setStrokeWidth(1.35f * dp);
            mouthPaint.setStrokeCap(Paint.Cap.ROUND);
            mouthPaint.setStrokeJoin(Paint.Join.ROUND);

            accentPaint.setStyle(Paint.Style.FILL);

            voicePulsePaint.setStyle(Paint.Style.STROKE);
            voicePulsePaint.setStrokeWidth(1.8f * dp);
        }

        void configure(
            String petName,
            String species,
            String uiTheme,
            boolean dockedRight,
            VisualState state
        ) {
            this.species = normalizeSpecies(species);
            this.uiTheme = normalizeTheme(uiTheme);
            this.dockedRight = dockedRight;
            this.state = state;
            setContentDescription(!TextUtils.isEmpty(petName) ? petName : DEFAULT_PET_NAME);
            cachedWidth = -1;
            invalidate();
        }

        void setVoicePulseActive(boolean active) {
            this.voicePulseActive = active;
            invalidate();
        }

        void startBreathing() {
            if (breathAnimator != null && breathAnimator.isRunning()) {
                return;
            }
            breathAnimator = ValueAnimator.ofFloat(0f, 1f);
            breathAnimator.setDuration(2200L);
            breathAnimator.setRepeatCount(ValueAnimator.INFINITE);
            breathAnimator.setRepeatMode(ValueAnimator.REVERSE);
            breathAnimator.setInterpolator(new AccelerateDecelerateInterpolator());
            breathAnimator.addUpdateListener(anim -> {
                breathPhase = (Float) anim.getAnimatedValue();
                long now = SystemClock.uptimeMillis();
                if (now - lastBreathInvalidateMs >= BREATH_FRAME_INTERVAL_MS) {
                    lastBreathInvalidateMs = now;
                    invalidate();
                }
            });
            breathAnimator.start();
        }

        void playPeekPopBounce() {
            if (popAnimator != null) {
                popAnimator.cancel();
            }
            popProgress = 0.25f;
            popAnimator = ValueAnimator.ofFloat(0.25f, 1f);
            popAnimator.setDuration(280L);
            popAnimator.setInterpolator(new OvershootInterpolator(1.35f));
            popAnimator.addUpdateListener(anim -> {
                popProgress = (Float) anim.getAnimatedValue();
                invalidate();
            });
            popAnimator.start();
        }

        void playTapSquashBounce() {
            if (tapAnimator != null) {
                tapAnimator.cancel();
            }
            tapAnimator = ValueAnimator.ofFloat(0f, 1f);
            tapAnimator.setDuration(340L);
            tapAnimator.setInterpolator(new DecelerateInterpolator(1.3f));
            tapAnimator.addUpdateListener(anim -> {
                tapProgress = (Float) anim.getAnimatedValue();
                if (tapProgress >= 0.999f) {
                    tapProgress = 0f;
                }
                invalidate();
            });
            tapAnimator.start();
        }

        void stopAnimations() {
            if (breathAnimator != null) {
                breathAnimator.cancel();
                breathAnimator = null;
            }
            if (popAnimator != null) {
                popAnimator.cancel();
                popAnimator = null;
            }
            if (tapAnimator != null) {
                tapAnimator.cancel();
                tapAnimator = null;
            }
        }

        private void ensureShaders(int w, int h) {
            if (w == cachedWidth && h == cachedHeight
                    && species.equals(cachedSpecies) && uiTheme.equals(cachedTheme)) {
                return;
            }
            cachedWidth = w;
            cachedHeight = h;
            cachedSpecies = species;
            cachedTheme = uiTheme;

            // Theme-matched tactile matte-silicone capsule gradient
            int tabTop;
            int tabBottom;
            int bevelColor;
            int shadowColor;
            int logoColor;
            int dotColor;

            if (THEME_MINT.equals(uiTheme)) {
                tabTop = Color.parseColor("#E9FBF3");
                tabBottom = Color.parseColor("#CFEFE1");
                bevelColor = Color.argb(175, 255, 255, 255);
                shadowColor = Color.argb(38, 28, 92, 68);
                logoColor = Color.parseColor("#1D4E3E");
                dotColor = Color.parseColor("#10B981");
            } else if (THEME_BLUSH.equals(uiTheme)) {
                tabTop = Color.parseColor("#FFF0F5");
                tabBottom = Color.parseColor("#F5D6E1");
                bevelColor = Color.argb(175, 255, 255, 255);
                shadowColor = Color.argb(38, 128, 48, 76);
                logoColor = Color.parseColor("#5B2B3C");
                dotColor = Color.parseColor("#F43F5E");
            } else if (THEME_OBSIDIAN.equals(uiTheme)) {
                tabTop = Color.parseColor("#252F47");
                tabBottom = Color.parseColor("#141B2B");
                bevelColor = Color.argb(85, 255, 255, 255);
                shadowColor = Color.argb(95, 0, 0, 0);
                logoColor = Color.parseColor("#F2F7FF");
                dotColor = Color.parseColor("#38E8FF");
            } else {
                // cream (#F7EFE4)
                tabTop = Color.parseColor("#FBF5EC");
                tabBottom = Color.parseColor("#EFE2D2");
                bevelColor = Color.argb(185, 255, 255, 255);
                shadowColor = Color.argb(40, 88, 66, 44);
                logoColor = Color.parseColor("#473930");
                dotColor = Color.parseColor("#F59E0B");
            }

            tabFillPaint.setShader(new LinearGradient(
                0f, 0f, 0f, h,
                tabTop, tabBottom,
                Shader.TileMode.CLAMP
            ));
            tabBevelPaint.setColor(bevelColor);
            tabShadowPaint.setColor(shadowColor);
            vLogoPaint.setColor(logoColor);
            vDotPaint.setColor(dotColor);

            float cx = w * 0.5f;
            float cy = h * 0.5f;
            if (SPECIES_CYBER_CAT.equals(species)) {
                mascotFillPaint.setShader(new LinearGradient(
                    cx - 20f * dp, cy - 22f * dp,
                    cx + 20f * dp, cy + 22f * dp,
                    Color.parseColor("#FBF5FF"),
                    Color.parseColor("#DFC7FF"),
                    Shader.TileMode.CLAMP
                ));
                mascotStrokePaint.setColor(Color.argb(150, 168, 118, 228));
            } else if (SPECIES_STORM_CLOUD.equals(species)) {
                mascotFillPaint.setShader(new LinearGradient(
                    cx - 22f * dp, cy - 20f * dp,
                    cx + 22f * dp, cy + 20f * dp,
                    Color.parseColor("#F9F6FF"),
                    Color.parseColor("#D8CEFA"),
                    Shader.TileMode.CLAMP
                ));
                mascotStrokePaint.setColor(Color.argb(145, 146, 132, 214));
            } else {
                mascotFillPaint.setShader(new LinearGradient(
                    cx - 20f * dp, cy - 22f * dp,
                    cx + 20f * dp, cy + 22f * dp,
                    Color.parseColor("#FFFDF9"),
                    Color.parseColor("#EFE0CE"),
                    Shader.TileMode.CLAMP
                ));
                mascotStrokePaint.setColor(Color.argb(130, 184, 158, 134));
            }
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) {
                return;
            }
            ensureShaders(w, h);

            if (state == VisualState.DOCKED_TAB) {
                drawUltraSlimSiliconeTab(canvas, w, h);
            } else {
                drawFramelessPeekingPet(canvas, w, h);
            }
        }

        /**
         * State 1: Exact 14dp protruding width x 54dp height flush matte-silicone capsule,
         * half-pill rounded on the screen-facing side and flat against the bezel,
         * featuring the centered miniature V logo mark with cheeky upper-right horn flick + glowing dot.
         */
        private void drawUltraSlimSiliconeTab(Canvas canvas, int w, int h) {
            float tabW = TAB_VISIBLE_W_DP * dp;
            float tabH = TAB_VISIBLE_H_DP * dp;
            float top = (h - tabH) * 0.5f;
            float bottom = top + tabH;
            float left = dockedRight ? (w - tabW) : 0f;
            float right = dockedRight ? w : tabW;

            float r = 9.5f * dp;
            float[] radii = dockedRight
                ? new float[]{ r, r, 0f, 0f, 0f, 0f, r, r }
                : new float[]{ 0f, 0f, r, r, r, r, 0f, 0f };

            // Subtle outer edge shadow on screen-facing side
            tempRect.set(
                left + (dockedRight ? -0.6f * dp : 0f),
                top + 0.5f * dp,
                right + (dockedRight ? 0f : 0.6f * dp),
                bottom + 0.8f * dp
            );
            tempPath.reset();
            tempPath.addRoundRect(tempRect, radii, Path.Direction.CW);
            canvas.drawPath(tempPath, tabShadowPaint);

            // Tactile matte-silicone capsule body
            tempRect.set(left, top, right, bottom);
            tempPath.reset();
            tempPath.addRoundRect(tempRect, radii, Path.Direction.CW);
            canvas.drawPath(tempPath, tabFillPaint);

            // Soft inner edge bevel highlight
            tempRect.set(
                left + (dockedRight ? 0.8f * dp : -1.0f * dp),
                top + 0.8f * dp,
                right + (dockedRight ? 1.0f * dp : -0.8f * dp),
                bottom - 0.8f * dp
            );
            tempPath.reset();
            tempPath.addRoundRect(tempRect, radii, Path.Direction.CW);
            canvas.drawPath(tempPath, tabBevelPaint);

            // Centered miniature V logo mark + cheeky upper-right horn flick + tiny glowing dot
            float cx = (left + right) * 0.5f + (dockedRight ? 0.3f * dp : -0.3f * dp);
            float cy = (top + bottom) * 0.5f + 0.8f * dp;

            tempPath.reset();
            tempPath.moveTo(cx - 3.0f * dp, cy - 3.6f * dp);
            tempPath.lineTo(cx - 0.1f * dp, cy + 3.4f * dp);
            tempPath.lineTo(cx + 2.5f * dp, cy - 3.2f * dp);
            // Iconic cheeky upper-right horn flick
            tempPath.quadTo(cx + 3.4f * dp, cy - 5.2f * dp, cx + 4.2f * dp, cy - 4.4f * dp);
            canvas.drawPath(tempPath, vLogoPaint);

            // Tiny breathing glowing dot above the horn flick
            int dotAlpha = Math.round(175 + 80 * breathPhase);
            vDotPaint.setAlpha(dotAlpha);
            canvas.drawCircle(cx + 2.6f * dp, cy - 7.1f * dp, 1.35f * dp, vDotPaint);
        }

        /**
         * State 2 & 3: 60dp x 60dp 100% transparent background frameless cute mascot
         * peeking cleanly out from the screen edge (NO circle frame, NO box, NO Lv.x badge).
         */
        private void drawFramelessPeekingPet(Canvas canvas, int w, int h) {
            float cx = w * 0.5f + (dockedRight ? 2.5f * dp : -2.5f * dp);
            float cy = h * 0.5f + 1.5f * dp;

            float breathScaleY = 0.978f + 0.044f * breathPhase;
            float breathScaleX = 1.015f - 0.028f * breathPhase;
            float breathBobY = (0.5f - breathPhase) * 1.6f * dp;

            float tapScaleX = 1f;
            float tapScaleY = 1f;
            float tapRotateDeg = 0f;
            if (tapProgress > 0f) {
                double env = Math.sin(tapProgress * Math.PI);
                double wave = Math.sin(tapProgress * Math.PI * 2.5);
                tapScaleX = 1f + (float) (0.14 * env * wave);
                tapScaleY = 1f - (float) (0.14 * env * wave);
                tapRotateDeg = (float) (Math.sin(tapProgress * Math.PI * 3.0) * 7.5 * (1.0 - tapProgress));
            }

            // Subtle playful peek tilt from screen edge
            float peekTiltDeg = dockedRight ? -5.5f : 5.5f;

            // Optional soft voice-activity ripple behind mascot (no box/frame)
            if (voicePulseActive) {
                int accent = SPECIES_CYBER_CAT.equals(species)
                    ? Color.parseColor("#C084FC")
                    : (SPECIES_STORM_CLOUD.equals(species)
                        ? Color.parseColor("#FBBF24")
                        : Color.parseColor("#38E8FF"));
                voicePulsePaint.setColor(Color.argb(
                    Math.round(60 + 95 * breathPhase),
                    Color.red(accent), Color.green(accent), Color.blue(accent)
                ));
                canvas.drawCircle(cx, cy + 1f * dp, (22.5f + 3.2f * breathPhase) * dp, voicePulsePaint);
            }

            canvas.save();
            canvas.translate(0f, breathBobY);
            canvas.rotate(peekTiltDeg + tapRotateDeg, cx, cy);
            canvas.scale(popProgress * breathScaleX * tapScaleX, popProgress * breathScaleY * tapScaleY, cx, cy);

            // Soft translucent ground shadow for legibility on light or dark wallpapers
            canvas.drawOval(
                cx - 15.5f * dp, cy + 16.5f * dp,
                cx + 15.5f * dp, cy + 21.8f * dp,
                mascotShadowPaint
            );

            if (SPECIES_CYBER_CAT.equals(species)) {
                drawFramelessCyberCat(canvas, cx, cy);
            } else if (SPECIES_STORM_CLOUD.equals(species)) {
                drawFramelessStormCloud(canvas, cx, cy);
            } else {
                drawFramelessPoopCool(canvas, cx, cy);
            }

            canvas.restore();
        }

        private void drawFramelessPoopCool(Canvas canvas, float cx, float cy) {
            // Bottom creamy-pearl swirl tier
            tempRect.set(cx - 20.5f * dp, cy + 3.5f * dp, cx + 20.5f * dp, cy + 19.5f * dp);
            canvas.drawRoundRect(tempRect, 9.8f * dp, 9.8f * dp, mascotFillPaint);
            canvas.drawRoundRect(tempRect, 9.8f * dp, 9.8f * dp, mascotStrokePaint);

            // Middle plush swirl tier
            tempRect.set(cx - 16.8f * dp, cy - 7.2f * dp, cx + 16.8f * dp, cy + 9.5f * dp);
            canvas.drawRoundRect(tempRect, 9.0f * dp, 9.0f * dp, mascotFillPaint);
            canvas.drawRoundRect(tempRect, 9.0f * dp, 9.0f * dp, mascotStrokePaint);

            // Top swirl apex with adorable curl
            tempPath.reset();
            tempPath.moveTo(cx - 11.2f * dp, cy - 4.8f * dp);
            tempPath.cubicTo(
                cx - 11.6f * dp, cy - 14.5f * dp,
                cx - 2.4f * dp, cy - 16.2f * dp,
                cx + 0.8f * dp, cy - 20.8f * dp
            );
            tempPath.cubicTo(
                cx + 3.8f * dp, cy - 15.4f * dp,
                cx + 12.0f * dp, cy - 13.4f * dp,
                cx + 11.2f * dp, cy - 4.8f * dp
            );
            tempPath.close();
            canvas.drawPath(tempPath, mascotFillPaint);
            canvas.drawPath(tempPath, mascotStrokePaint);

            // Pearl specular shine
            canvas.drawOval(
                cx - 9.4f * dp, cy - 5.2f * dp,
                cx - 5.2f * dp, cy - 2.5f * dp,
                highlightPaint
            );

            drawCuteFace(canvas, cx, cy + 2.6f * dp, false);
        }

        private void drawFramelessCyberCat(Canvas canvas, float cx, float cy) {
            // Left fold-ear
            tempPath.reset();
            tempPath.moveTo(cx - 17.5f * dp, cy - 4.5f * dp);
            tempPath.quadTo(cx - 19.2f * dp, cy - 21.5f * dp, cx - 6.4f * dp, cy - 15.2f * dp);
            tempPath.close();
            canvas.drawPath(tempPath, mascotFillPaint);
            canvas.drawPath(tempPath, mascotStrokePaint);

            // Right fold-ear
            tempPath.reset();
            tempPath.moveTo(cx + 17.5f * dp, cy - 4.5f * dp);
            tempPath.quadTo(cx + 19.2f * dp, cy - 21.5f * dp, cx + 6.4f * dp, cy - 15.2f * dp);
            tempPath.close();
            canvas.drawPath(tempPath, mascotFillPaint);
            canvas.drawPath(tempPath, mascotStrokePaint);

            // Inner pink-lavender ears
            accentPaint.setColor(Color.parseColor("#F5A9D8"));
            tempPath.reset();
            tempPath.moveTo(cx - 14.8f * dp, cy - 7.0f * dp);
            tempPath.quadTo(cx - 15.4f * dp, cy - 16.4f * dp, cx - 8.6f * dp, cy - 12.8f * dp);
            tempPath.close();
            canvas.drawPath(tempPath, accentPaint);

            tempPath.reset();
            tempPath.moveTo(cx + 14.8f * dp, cy - 7.0f * dp);
            tempPath.quadTo(cx + 15.4f * dp, cy - 16.4f * dp, cx + 8.6f * dp, cy - 12.8f * dp);
            tempPath.close();
            canvas.drawPath(tempPath, accentPaint);

            // Plump pearl-violet cat head
            tempRect.set(cx - 19.6f * dp, cy - 15.0f * dp, cx + 19.6f * dp, cy + 17.6f * dp);
            canvas.drawRoundRect(tempRect, 17.5f * dp, 16.5f * dp, mascotFillPaint);
            canvas.drawRoundRect(tempRect, 17.5f * dp, 16.5f * dp, mascotStrokePaint);

            // Forehead starlight gem
            accentPaint.setColor(Color.parseColor("#38E8FF"));
            tempPath.reset();
            tempPath.moveTo(cx, cy - 12.4f * dp);
            tempPath.lineTo(cx + 2.4f * dp, cy - 10.0f * dp);
            tempPath.lineTo(cx, cy - 7.6f * dp);
            tempPath.lineTo(cx - 2.4f * dp, cy - 10.0f * dp);
            tempPath.close();
            canvas.drawPath(tempPath, accentPaint);

            drawCuteFace(canvas, cx, cy + 2.4f * dp, true);
        }

        private void drawFramelessStormCloud(Canvas canvas, float cx, float cy) {
            canvas.drawCircle(cx - 12.0f * dp, cy + 2.0f * dp, 10.8f * dp, mascotFillPaint);
            canvas.drawCircle(cx + 12.0f * dp, cy + 2.0f * dp, 10.8f * dp, mascotFillPaint);
            canvas.drawCircle(cx - 5.4f * dp, cy - 6.4f * dp, 11.6f * dp, mascotFillPaint);
            canvas.drawCircle(cx + 6.2f * dp, cy - 4.8f * dp, 10.2f * dp, mascotFillPaint);

            tempRect.set(cx - 19.0f * dp, cy - 1.8f * dp, cx + 19.0f * dp, cy + 15.0f * dp);
            canvas.drawRoundRect(tempRect, 8.8f * dp, 8.8f * dp, mascotFillPaint);

            // Tiny golden lightning spark floating on top-right
            accentPaint.setColor(Color.parseColor("#FBBF24"));
            tempPath.reset();
            tempPath.moveTo(cx + 13.2f * dp, cy - 20.2f * dp);
            tempPath.lineTo(cx + 7.8f * dp, cy - 12.0f * dp);
            tempPath.lineTo(cx + 11.8f * dp, cy - 12.0f * dp);
            tempPath.lineTo(cx + 9.4f * dp, cy - 5.6f * dp);
            tempPath.lineTo(cx + 17.0f * dp, cy - 13.8f * dp);
            tempPath.lineTo(cx + 12.8f * dp, cy - 13.8f * dp);
            tempPath.close();
            canvas.drawPath(tempPath, accentPaint);

            accentPaint.setColor(Color.parseColor("#FFF4B8"));
            canvas.drawCircle(cx + 12.2f * dp, cy - 13.4f * dp, 1.5f * dp, accentPaint);

            drawCuteFace(canvas, cx, cy + 3.5f * dp, false);
        }

        private void drawCuteFace(Canvas canvas, float cx, float faceY, boolean catMouth) {
            float eyeOffsetX = 6.6f * dp;
            float eyeR = 3.1f * dp;

            canvas.drawCircle(cx - eyeOffsetX, faceY, eyeR, eyePaint);
            canvas.drawCircle(cx + eyeOffsetX, faceY, eyeR, eyePaint);

            canvas.drawCircle(cx - eyeOffsetX - 1.0f * dp, faceY - 1.0f * dp, 1.15f * dp, catchlightPaint);
            canvas.drawCircle(cx - eyeOffsetX + 1.0f * dp, faceY + 0.9f * dp, 0.55f * dp, catchlightPaint);

            canvas.drawCircle(cx + eyeOffsetX - 1.0f * dp, faceY - 1.0f * dp, 1.15f * dp, catchlightPaint);
            canvas.drawCircle(cx + eyeOffsetX + 1.0f * dp, faceY + 0.9f * dp, 0.55f * dp, catchlightPaint);

            float cheekY = faceY + 3.8f * dp;
            canvas.drawOval(
                cx - 12.8f * dp, cheekY - 1.8f * dp,
                cx - 8.2f * dp, cheekY + 1.8f * dp,
                cheekPaint
            );
            canvas.drawOval(
                cx + 8.2f * dp, cheekY - 1.8f * dp,
                cx + 12.8f * dp, cheekY + 1.8f * dp,
                cheekPaint
            );

            tempPath.reset();
            if (catMouth) {
                tempPath.moveTo(cx - 3.4f * dp, faceY + 3.4f * dp);
                tempPath.quadTo(cx - 1.7f * dp, faceY + 5.8f * dp, cx, faceY + 3.8f * dp);
                tempPath.quadTo(cx + 1.7f * dp, faceY + 5.8f * dp, cx + 3.4f * dp, faceY + 3.4f * dp);
            } else {
                tempPath.moveTo(cx - 3.2f * dp, faceY + 3.4f * dp);
                tempPath.quadTo(cx, faceY + 6.4f * dp, cx + 3.2f * dp, faceY + 3.4f * dp);
            }
            canvas.drawPath(tempPath, mouthPaint);
        }
    }
}
