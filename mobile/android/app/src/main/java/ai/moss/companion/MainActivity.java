package ai.moss.companion;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.text.TextUtils;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_CORE_STARTUP_PERMISSIONS = 1001;
    private static final int MAX_LAUNCH_DISPATCH_ATTEMPTS = 14;
    private static final long LAUNCH_DISPATCH_RETRY_MS = 350L;
    private static final Pattern FIRST_URL_PATTERN = Pattern.compile("https?://\\S+");
    private static final Pattern TRAILING_URL_PUNCT = Pattern.compile("[,.;:!?\\)\\]\\}>\"'\u201D\u2019\u300D\u300B\u3011]+$");

    private final Object sharedLock = new Object();
    private final Object desktopUiCommandsLock = new Object();
    private volatile String pendingLaunchMode = null;
    private volatile String pendingSharedText = null;
    private volatile String pendingSharedSubject = null;
    private volatile String pendingSharedUrl = null;
    private volatile long pendingSharedReceivedAt = 0L;
    private volatile String pendingDesktopUiCommandsJson = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Capacitor 6 requirement: register custom native plugins BEFORE super.onCreate
        registerPlugin(MossOverlayBrowserPlugin.class);
        registerPlugin(MossPhoneBridgePlugin.class);
        registerPlugin(MossSpeechPlugin.class);
        registerPlugin(MossPhoneControlPlugin.class);

        super.onCreate(savedInstanceState);

        // Dark obsidian system bars matching Moss's stage
        getWindow().setStatusBarColor(Color.parseColor("#090b10"));
        getWindow().setNavigationBarColor(Color.parseColor("#090b10"));

        // Request core missing runtime permissions upfront in one clean non-blocking prompt sequence
        // (RECORD_AUDIO, Android 13+ POST_NOTIFICATIONS, READ_CALENDAR, WRITE_CALENDAR)
        List<String> missingPermissions = MossPhoneBridgePlugin.collectMissingCorePermissions(this);
        if (!missingPermissions.isEmpty()) {
            MossPhoneBridgePlugin.markPermissionsRequested(this, missingPermissions);
            ActivityCompat.requestPermissions(
                this,
                missingPermissions.toArray(new String[0]),
                REQ_CORE_STARTUP_PERMISSIONS
            );
        }

        // Allow autoplay & WebView getUserMedia microphone capture seamlessly
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

            webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> request.grant(request.getResources()));
                }
            });
        }

        handleLaunchIntent(getIntent(), false);
        handleShareIntent(getIntent(), false);
        handleDesktopUiCommandsIntent(getIntent(), false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleLaunchIntent(intent, true);
        handleShareIntent(intent, true);
        handleDesktopUiCommandsIntent(intent, true);
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        MossPhoneBridgePlugin.handleActivityPermissionResult(this, requestCode);
    }

    public String consumePendingLaunchMode() {
        String mode = this.pendingLaunchMode;
        this.pendingLaunchMode = null;
        return mode;
    }

    public JSONObject consumePendingSharedContent() {
        synchronized (sharedLock) {
            if (TextUtils.isEmpty(this.pendingSharedText)) {
                return null;
            }
            JSONObject payload = buildSharedPayload(
                this.pendingSharedText,
                this.pendingSharedSubject,
                this.pendingSharedUrl,
                this.pendingSharedReceivedAt
            );
            this.pendingSharedText = null;
            this.pendingSharedSubject = null;
            this.pendingSharedUrl = null;
            this.pendingSharedReceivedAt = 0L;
            return payload;
        }
    }

    public String consumePendingDesktopUiCommands() {
        synchronized (desktopUiCommandsLock) {
            String raw = this.pendingDesktopUiCommandsJson;
            this.pendingDesktopUiCommandsJson = null;
            return raw;
        }
    }

    private void handleDesktopUiCommandsIntent(Intent intent, boolean warmStart) {
        if (intent == null) {
            return;
        }
        String raw = intent.getStringExtra(MossFloatingPetService.EXTRA_PENDING_UI_COMMANDS);
        if (TextUtils.isEmpty(raw)) {
            return;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return;
        }

        // Consume extra so configuration changes do not replay desktop commands
        intent.removeExtra(MossFloatingPetService.EXTRA_PENDING_UI_COMMANDS);

        JSONArray parsedArray;
        try {
            parsedArray = new JSONArray(trimmed);
            if (parsedArray.length() == 0) {
                return;
            }
        } catch (JSONException ignored) {
            return;
        }

        String normalizedJson = parsedArray.toString();
        synchronized (desktopUiCommandsLock) {
            this.pendingDesktopUiCommandsJson = normalizedJson;
        }

        dispatchDesktopUiCommandsWhenReady(
            normalizedJson,
            warmStart ? MAX_LAUNCH_DISPATCH_ATTEMPTS - 1 : 0
        );
    }

    private void handleLaunchIntent(Intent intent, boolean warmStart) {
        if (intent == null) {
            return;
        }
        String mode = intent.getStringExtra(MossWidgetProvider.EXTRA_LAUNCH_MODE);
        if (TextUtils.isEmpty(mode)) {
            return;
        }
        String trimmedMode = mode.trim();
        if (trimmedMode.isEmpty()) {
            return;
        }

        // Consume extra so configuration changes do not replay the launch action
        intent.removeExtra(MossWidgetProvider.EXTRA_LAUNCH_MODE);
        this.pendingLaunchMode = trimmedMode;

        dispatchLaunchModeWhenReady(trimmedMode, warmStart ? MAX_LAUNCH_DISPATCH_ATTEMPTS - 1 : 0);
    }

    private void handleShareIntent(Intent intent, boolean warmStart) {
        if (intent == null) {
            return;
        }
        String action = intent.getAction();
        String mimeType = intent.getType();
        if (!Intent.ACTION_SEND.equals(action)
                || mimeType == null
                || !("text/plain".equals(mimeType) || mimeType.startsWith("text/plain;"))) {
            return;
        }

        String rawText = intent.getStringExtra(Intent.EXTRA_TEXT);
        String rawSubject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        String text = rawText != null ? rawText.trim() : "";
        String subject = rawSubject != null ? rawSubject.trim() : "";
        if (text.isEmpty() && subject.isEmpty()) {
            return;
        }
        if (text.isEmpty()) {
            text = subject;
        }

        String url = extractFirstUrl(text);
        if (TextUtils.isEmpty(url) && !subject.isEmpty()) {
            url = extractFirstUrl(subject);
        }

        // Consume share extras so configuration changes do not replay the share action
        intent.removeExtra(Intent.EXTRA_TEXT);
        intent.removeExtra(Intent.EXTRA_SUBJECT);

        long receivedAt = System.currentTimeMillis();
        JSONObject payload;
        synchronized (sharedLock) {
            this.pendingSharedText = text;
            this.pendingSharedSubject = subject;
            this.pendingSharedUrl = url;
            this.pendingSharedReceivedAt = receivedAt;
            payload = buildSharedPayload(text, subject, url, receivedAt);
        }

        dispatchSharedContentWhenReady(payload, warmStart ? MAX_LAUNCH_DISPATCH_ATTEMPTS - 1 : 0);
    }

    private static String extractFirstUrl(String source) {
        if (TextUtils.isEmpty(source)) {
            return "";
        }
        Matcher matcher = FIRST_URL_PATTERN.matcher(source);
        if (!matcher.find()) {
            return "";
        }
        String candidate = matcher.group();
        if (candidate == null) {
            return "";
        }
        return TRAILING_URL_PUNCT.matcher(candidate).replaceAll("");
    }

    private static JSONObject buildSharedPayload(String text, String subject, String url, long receivedAt) {
        JSONObject payload = new JSONObject();
        try {
            payload.put("text", text != null ? text : "");
            if (!TextUtils.isEmpty(subject)) {
                payload.put("subject", subject);
            }
            if (!TextUtils.isEmpty(url)) {
                payload.put("url", url);
            }
            payload.put("receivedAt", receivedAt > 0L ? receivedAt : System.currentTimeMillis());
        } catch (JSONException ignored) {
            // Safe fallback
        }
        return payload;
    }

    private void dispatchLaunchModeWhenReady(final String mode, final int attempt) {
        if (this.bridge == null || this.bridge.getWebView() == null) {
            return;
        }
        final WebView webView = this.bridge.getWebView();
        webView.post(() -> {
            if (isFinishing() || isDestroyed()) {
                return;
            }
            String currentUrl = webView.getUrl();
            boolean pageLoaded = !TextUtils.isEmpty(currentUrl)
                && !"about:blank".equalsIgnoreCase(currentUrl)
                && webView.getProgress() >= 100;

            if (!pageLoaded && attempt < MAX_LAUNCH_DISPATCH_ATTEMPTS) {
                webView.postDelayed(
                    () -> dispatchLaunchModeWhenReady(mode, attempt + 1),
                    LAUNCH_DISPATCH_RETRY_MS
                );
                return;
            }

            String quotedMode = JSONObject.quote(mode);
            String js = "(function(){"
                + "var m=" + quotedMode + ";"
                + "window.__MOSS_LAUNCH_MODE__=m;"
                + "window.dispatchEvent(new CustomEvent('moss:launch-mode',{detail:{mode:m}}));"
                + "window.dispatchEvent(new CustomEvent('mossLaunchMode',{detail:{mode:m}}));"
                + "})();";
            webView.evaluateJavascript(js, null);
        });
    }

    private void dispatchSharedContentWhenReady(final JSONObject payload, final int attempt) {
        if (payload == null || this.bridge == null || this.bridge.getWebView() == null) {
            return;
        }
        final WebView webView = this.bridge.getWebView();
        webView.post(() -> {
            if (isFinishing() || isDestroyed()) {
                return;
            }
            String currentUrl = webView.getUrl();
            boolean pageLoaded = !TextUtils.isEmpty(currentUrl)
                && !"about:blank".equalsIgnoreCase(currentUrl)
                && webView.getProgress() >= 100;

            if (!pageLoaded && attempt < MAX_LAUNCH_DISPATCH_ATTEMPTS) {
                webView.postDelayed(
                    () -> dispatchSharedContentWhenReady(payload, attempt + 1),
                    LAUNCH_DISPATCH_RETRY_MS
                );
                return;
            }

            String safeJson = payload.toString()
                .replace("\u2028", "\\u2028")
                .replace("\u2029", "\\u2029");
            String js = "(function(){"
                + "var p=" + safeJson + ";"
                + "window.__MOSS_SHARED_CONTENT__=p;"
                + "window.dispatchEvent(new CustomEvent('moss:shared-content',{detail:p}));"
                + "})();";
            webView.evaluateJavascript(js, null);
        });
    }

    private void dispatchDesktopUiCommandsWhenReady(final String commandsJson, final int attempt) {
        if (TextUtils.isEmpty(commandsJson) || this.bridge == null || this.bridge.getWebView() == null) {
            return;
        }
        final WebView webView = this.bridge.getWebView();
        webView.post(() -> {
            if (isFinishing() || isDestroyed()) {
                return;
            }
            String currentUrl = webView.getUrl();
            boolean pageLoaded = !TextUtils.isEmpty(currentUrl)
                && !"about:blank".equalsIgnoreCase(currentUrl)
                && webView.getProgress() >= 100;

            if (!pageLoaded && attempt < MAX_LAUNCH_DISPATCH_ATTEMPTS) {
                webView.postDelayed(
                    () -> dispatchDesktopUiCommandsWhenReady(commandsJson, attempt + 1),
                    LAUNCH_DISPATCH_RETRY_MS
                );
                return;
            }

            String safeJson = commandsJson
                .replace("\u2028", "\\u2028")
                .replace("\u2029", "\\u2029");
            String js = "(function(){"
                + "var cmds=" + safeJson + ";"
                + "window.__MOSS_DESKTOP_UI_COMMANDS__=cmds;"
                + "window.dispatchEvent(new CustomEvent('moss:desktop-ui-commands',{detail:{commands:cmds}}));"
                + "})();";
            webView.evaluateJavascript(js, null);
        });
    }
}
