package ai.moss.companion;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.Build;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import java.io.ByteArrayInputStream;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * Native Android Overlay WebView Browser 2.0 for Moss V3.0.
 * Renders a dark liquid-glass bottom sheet directly over the Capacitor activity content view
 * so external sites (ignoring X-Frame-Options / CSP frame-ancestors) open in-app
 * without leaving Moss or restarting the main WebView.
 */
@CapacitorPlugin(name = "MossOverlayBrowser")
public class MossOverlayBrowserPlugin extends Plugin {

    private static final float RATIO_COLLAPSED = 0.68f;
    private static final float RATIO_EXPANDED = 0.94f;
    private static final int MAX_EXTRACTED_CHARS = 3500;
    private static final int PROGRESS_MAX = 1000;

    private FrameLayout rootBackdrop;
    private FrameLayout sheetContainer;
    private WebView overlayWebView;
    private TextView titleView;
    private TextView hostView;
    private TextView backBtn;
    private TextView expandBtn;
    private ProgressBar progressBar;
    private ValueAnimator progressAnimator;

    private boolean isExpanded = false;
    private boolean isClosing = false;
    private float currentHeightRatio = RATIO_COLLAPSED;
    private String currentUrl = "";
    private String currentTitle = "";

    @PluginMethod
    public void open(PluginCall call) {
        final String rawUrl = call.getString("url", "").trim();
        if (!isValidHttpUrl(rawUrl)) {
            call.reject("Invalid URL: only http:// and https:// URLs are allowed");
            return;
        }

        final String initialTitle = call.getString("title", "");
        Float requestedRatio = call.getFloat("heightRatio", RATIO_COLLAPSED);
        final float ratio = clampRatio(requestedRatio != null ? requestedRatio : RATIO_COLLAPSED);

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                isClosing = false;
                currentUrl = rawUrl;
                currentTitle = !TextUtils.isEmpty(initialTitle) ? initialTitle : extractHostFallback(rawUrl);
                currentHeightRatio = ratio;
                isExpanded = ratio >= 0.85f;

                if (rootBackdrop != null && overlayWebView != null && sheetContainer != null) {
                    if (titleView != null) {
                        titleView.setText(currentTitle);
                    }
                    if (hostView != null) {
                        hostView.setText(extractHostFallback(rawUrl));
                    }
                    updateExpandButtonGlyph();
                    updateProgressSmoothly(12);
                    animateSheetHeight(getScreenHeight(activity), currentHeightRatio);
                    overlayWebView.loadUrl(rawUrl);
                    updateBackButtonState();
                } else {
                    buildAndAttachOverlay(activity, rawUrl, currentTitle, currentHeightRatio);
                }

                JSObject res = new JSObject();
                res.put("opened", true);
                res.put("url", currentUrl);
                res.put("title", currentTitle);
                res.put("expanded", isExpanded);
                res.put("heightRatio", currentHeightRatio);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Failed to open overlay browser: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void setExpanded(PluginCall call) {
        final boolean targetExpanded = Boolean.TRUE.equals(call.getBoolean("expanded", true));
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            if (sheetContainer == null || rootBackdrop == null) {
                call.reject("Overlay browser is not open");
                return;
            }
            isExpanded = targetExpanded;
            currentHeightRatio = targetExpanded ? RATIO_EXPANDED : RATIO_COLLAPSED;
            updateExpandButtonGlyph();
            animateSheetHeight(getScreenHeight(activity), currentHeightRatio);

            JSObject res = new JSObject();
            res.put("expanded", isExpanded);
            res.put("heightRatio", currentHeightRatio);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void extractPageText(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            if (overlayWebView == null) {
                call.reject("Overlay browser is not open");
                return;
            }
            extractPageTextInternal(payload -> call.resolve(payload));
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            dismissOverlay(true);
            JSObject res = new JSObject();
            res.put("closed", true);
            call.resolve(res);
        });
    }

    @Override
    protected void handleOnDestroy() {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> destroyOverlayImmediately(false));
        } else {
            destroyOverlayImmediately(false);
        }
        super.handleOnDestroy();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void buildAndAttachOverlay(Activity activity, String url, String title, float heightRatio) {
        destroyOverlayImmediately(false);

        ViewGroup contentRoot = activity.findViewById(android.R.id.content);
        if (contentRoot == null) {
            throw new IllegalStateException("Root content container not found");
        }

        int screenHeight = getScreenHeight(activity);
        int initialHeight = Math.max(dp(activity, 260), Math.round(screenHeight * heightRatio));

        // Translucent dark scrim backdrop
        FrameLayout backdrop = new FrameLayout(activity);
        backdrop.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        backdrop.setBackgroundColor(Color.parseColor("#9004060D"));
        backdrop.setAlpha(0f);
        backdrop.setClickable(true);
        backdrop.setOnClickListener(v -> dismissOverlay(true));

        // Bottom rounded obsidian liquid-glass sheet container (24dp top corners)
        FrameLayout sheet = new FrameLayout(activity);
        FrameLayout.LayoutParams sheetLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            initialHeight,
            Gravity.BOTTOM
        );
        sheet.setLayoutParams(sheetLp);
        sheet.setClickable(true); // prevent clicks inside sheet from hitting backdrop

        float topRadius = dp(activity, 24);
        GradientDrawable sheetRimLayer = new GradientDrawable();
        sheetRimLayer.setColor(Color.parseColor("#66FFFFFF"));
        sheetRimLayer.setCornerRadii(new float[]{topRadius, topRadius, topRadius, topRadius, 0f, 0f, 0f, 0f});

        GradientDrawable sheetBodyLayer = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{Color.parseColor("#F0181F30"), Color.parseColor("#FA0B0E17")}
        );
        sheetBodyLayer.setCornerRadii(new float[]{topRadius, topRadius, topRadius, topRadius, 0f, 0f, 0f, 0f});

        LayerDrawable sheetBg = new LayerDrawable(new Drawable[]{sheetRimLayer, sheetBodyLayer});
        sheetBg.setLayerInset(1, 0, dp(activity, 1), 0, 0);
        sheet.setBackground(sheetBg);
        sheet.setClipToOutline(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            sheet.setElevation(dp(activity, 20));
        }

        // Main vertical layout inside sheet
        LinearLayout contentCol = new LinearLayout(activity);
        contentCol.setOrientation(LinearLayout.VERTICAL);
        contentCol.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // Liquid-glass top bar container (drag handle + controls + hairline + progress bar)
        LinearLayout topBarWrapper = new LinearLayout(activity);
        topBarWrapper.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable topBarBg = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{Color.parseColor("#EB171D2E"), Color.parseColor("#EB10141F")}
        );
        topBarBg.setCornerRadii(new float[]{topRadius, topRadius, topRadius, topRadius, 0f, 0f, 0f, 0f});
        topBarWrapper.setBackground(topBarBg);
        topBarWrapper.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        // Crisp 1dp top specular glass rim highlight
        View specularRim = new View(activity);
        specularRim.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(activity, 1)
        ));
        GradientDrawable rimGradient = new GradientDrawable(
            GradientDrawable.Orientation.LEFT_RIGHT,
            new int[]{Color.parseColor("#22FFFFFF"), Color.parseColor("#66FFFFFF"), Color.parseColor("#22FFFFFF")}
        );
        specularRim.setBackground(rimGradient);
        topBarWrapper.addView(specularRim);

        // Drag handle pill (38dp x 4dp, tap to toggle expand, drag vertically to expand/dismiss)
        LinearLayout handleArea = new LinearLayout(activity);
        handleArea.setGravity(Gravity.CENTER);
        handleArea.setPadding(0, dp(activity, 9), 0, dp(activity, 5));
        handleArea.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        View handlePill = new View(activity);
        LinearLayout.LayoutParams pillLp = new LinearLayout.LayoutParams(dp(activity, 38), dp(activity, 4));
        handlePill.setLayoutParams(pillLp);
        GradientDrawable pillBg = new GradientDrawable();
        pillBg.setColor(Color.parseColor("#55FFFFFF"));
        pillBg.setCornerRadius(dp(activity, 2));
        handlePill.setBackground(pillBg);
        handleArea.addView(handlePill);
        attachDragGesture(handleArea, activity);
        topBarWrapper.addView(handleArea);

        // Control row: Back, Reload, Copy Link, Centered Title + Domain Stack, Expand/Collapse, Close
        LinearLayout controlRow = new LinearLayout(activity);
        controlRow.setOrientation(LinearLayout.HORIZONTAL);
        controlRow.setGravity(Gravity.CENTER_VERTICAL);
        controlRow.setPadding(dp(activity, 10), dp(activity, 2), dp(activity, 10), dp(activity, 10));
        controlRow.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        TextView btnBack = createIconButton(activity, "\u2190");
        btnBack.setContentDescription("Back");
        btnBack.setAlpha(0.4f);
        btnBack.setOnClickListener(v -> {
            if (overlayWebView != null && overlayWebView.canGoBack()) {
                overlayWebView.goBack();
                updateBackButtonState();
            }
        });

        TextView reloadBtn = createIconButton(activity, "\u21BB");
        reloadBtn.setContentDescription("Reload");
        reloadBtn.setOnClickListener(v -> {
            if (overlayWebView != null) {
                updateProgressSmoothly(15);
                overlayWebView.reload();
            }
        });

        LinearLayout titleStack = new LinearLayout(activity);
        titleStack.setOrientation(LinearLayout.VERTICAL);
        titleStack.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams stackLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        stackLp.setMargins(dp(activity, 8), 0, dp(activity, 8), 0);
        titleStack.setLayoutParams(stackLp);

        TextView tvTitle = new TextView(activity);
        tvTitle.setText(title);
        tvTitle.setTextColor(Color.parseColor("#FFF5F8FF"));
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        tvTitle.setTypeface(Typeface.DEFAULT_BOLD);
        tvTitle.setSingleLine(true);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        tvTitle.setGravity(Gravity.CENTER);
        tvTitle.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        TextView tvHost = new TextView(activity);
        tvHost.setText(extractHostFallback(url));
        tvHost.setTextColor(Color.parseColor("#99D4E2F8"));
        tvHost.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        tvHost.setSingleLine(true);
        tvHost.setEllipsize(TextUtils.TruncateAt.END);
        tvHost.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hostLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        hostLp.topMargin = dp(activity, 1);
        tvHost.setLayoutParams(hostLp);

        titleStack.addView(tvTitle);
        titleStack.addView(tvHost);
        titleStack.setOnClickListener(v -> copyCurrentLink(activity));

        TextView btnExpand = createIconButton(activity, isExpanded ? "\u2921" : "\u2922");
        btnExpand.setContentDescription("Expand or Collapse");
        btnExpand.setOnClickListener(v -> {
            isExpanded = !isExpanded;
            currentHeightRatio = isExpanded ? RATIO_EXPANDED : RATIO_COLLAPSED;
            updateExpandButtonGlyph();
            animateSheetHeight(getScreenHeight(activity), currentHeightRatio);
        });

        TextView closeBtn = createIconButton(activity, "\u2715");
        closeBtn.setContentDescription("Close");
        closeBtn.setOnClickListener(v -> dismissOverlay(true));

        controlRow.addView(btnBack);
        controlRow.addView(reloadBtn);
        controlRow.addView(titleStack);
        controlRow.addView(btnExpand);
        controlRow.addView(closeBtn);
        topBarWrapper.addView(controlRow);

        // Crisp hairline divider beneath header
        View headerDivider = new View(activity);
        headerDivider.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            Math.max(1, dp(activity, 1))
        ));
        headerDivider.setBackgroundColor(Color.parseColor("#22FFFFFF"));
        topBarWrapper.addView(headerDivider);

        // Glowing 2dp cyan liquid loading progress bar right under glass top bar
        ProgressBar bar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(PROGRESS_MAX);
        bar.setProgress(120);
        bar.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(activity, 2)
        ));
        GradientDrawable trackDrawable = new GradientDrawable();
        trackDrawable.setColor(Color.parseColor("#2238E8FF"));
        GradientDrawable fillDrawable = new GradientDrawable(
            GradientDrawable.Orientation.LEFT_RIGHT,
            new int[]{
                Color.parseColor("#FF00B8FF"),
                Color.parseColor("#FF38E8FF"),
                Color.parseColor("#FFE8FCFF")
            }
        );
        fillDrawable.setCornerRadius(dp(activity, 1));
        ClipDrawable progressClip = new ClipDrawable(fillDrawable, Gravity.START, ClipDrawable.HORIZONTAL);
        LayerDrawable progressLayers = new LayerDrawable(new Drawable[]{trackDrawable, progressClip});
        progressLayers.setId(0, android.R.id.background);
        progressLayers.setId(1, android.R.id.progress);
        bar.setProgressDrawable(progressLayers);
        topBarWrapper.addView(bar);

        contentCol.addView(topBarWrapper);

        // Native WebView (bypasses X-Frame-Options & CSP frame-ancestors completely)
        WebView webView = new WebView(activity);
        webView.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        ));
        webView.setBackgroundColor(Color.parseColor("#FF0D111A"));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportMultipleWindows(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        }

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                return handleOverrideUri(uri);
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String targetUrl) {
                return handleOverrideUri(targetUrl != null ? Uri.parse(targetUrl) : null);
            }

            private boolean handleOverrideUri(Uri uri) {
                if (uri == null || uri.getScheme() == null) {
                    return true;
                }
                String scheme = uri.getScheme().toLowerCase();
                // Keep http/https strictly inside the overlay WebView; block javascript:/file:/custom schemes
                return !("http".equals(scheme) || "https".equals(scheme));
            }

            @Override
            public void onPageStarted(WebView view, String startedUrl, Bitmap favicon) {
                super.onPageStarted(view, startedUrl, favicon);
                if (!TextUtils.isEmpty(startedUrl)) {
                    currentUrl = startedUrl;
                    if (hostView != null) {
                        hostView.setText(extractHostFallback(startedUrl));
                    }
                }
                updateProgressSmoothly(12);
                updateBackButtonState();
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String visitedUrl, boolean isReload) {
                super.doUpdateVisitedHistory(view, visitedUrl, isReload);
                updateBackButtonState();
            }

            private boolean isAdHost(String host) {
                if (TextUtils.isEmpty(host)) return false;
                String h = host.toLowerCase();
                return h.contains("pos.baidu.com")
                    || h.contains("cpro.baidu.com")
                    || h.contains("eclick.baidu.com")
                    || h.contains("hm.baidu.com")
                    || h.contains("dup.baidustatic.com")
                    || h.contains("doubleclick.net")
                    || h.contains("googlesyndication.com")
                    || h.contains("googleadservices.com")
                    || h.contains("tanx.com")
                    || h.contains("mmstat.com")
                    || h.contains("gdt.qq.com")
                    || h.contains("ad.qq.com")
                    || h.contains("pangolin-sdk")
                    || h.contains("pglstatp")
                    || h.contains("umeng.com")
                    || h.contains("cnzz.com")
                    || h.contains("51.la")
                    || h.contains("mediav.com")
                    || h.contains("admaster.com")
                    || h.contains("miaozhen.com");
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request != null && request.getUrl() != null && isAdHost(request.getUrl().getHost())) {
                    return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onPageFinished(WebView view, String loadedUrl) {
                super.onPageFinished(view, loadedUrl);
                updateProgressSmoothly(100);
                // Strip noisy floating mobile ad/app-download banners cleanly
                view.evaluateJavascript(
                    "(function(){try{var s=document.createElement('style');s.textContent='[class*=\"ad-\"],[id*=\"ad-\"],[class*=\"advert\"],[class*=\"open-app\"],[class*=\"download-bar\"],[class*=\"bottom-banner\"],iframe[src*=\"ad\"],iframe[src*=\"pos.baidu\"]{display:none!important;visibility:hidden!important;}';document.head&&document.head.appendChild(s);}catch(e){}})();",
                    null
                );
                if (!TextUtils.isEmpty(loadedUrl)) {
                    currentUrl = loadedUrl;
                    if (hostView != null) {
                        hostView.setText(extractHostFallback(loadedUrl));
                    }
                }
                String pageTitle = view.getTitle();
                if (!TextUtils.isEmpty(pageTitle)) {
                    currentTitle = pageTitle;
                    if (titleView != null) {
                        titleView.setText(pageTitle);
                    }
                }
                updateBackButtonState();
                JSObject payload = new JSObject();
                payload.put("url", currentUrl);
                payload.put("title", currentTitle);
                notifyListeners("onUrlChanged", payload);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onReceivedTitle(WebView view, String pageTitle) {
                super.onReceivedTitle(view, pageTitle);
                if (!TextUtils.isEmpty(pageTitle)) {
                    currentTitle = pageTitle;
                    if (titleView != null) {
                        titleView.setText(pageTitle);
                    }
                }
            }

            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                super.onProgressChanged(view, newProgress);
                updateProgressSmoothly(newProgress);
            }
        });

        contentCol.addView(webView);
        sheet.addView(contentCol);

        // Bottom-left floating frosted liquid-glass "复制链接" pill (pairs with "问问 Moss")
        TextView copyLinkPill = new TextView(activity);
        copyLinkPill.setText("\u590D\u5236\u94FE\u63A5");
        copyLinkPill.setContentDescription("Copy Link");
        copyLinkPill.setTextColor(Color.parseColor("#E6E6F2FF"));
        copyLinkPill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        copyLinkPill.setTypeface(Typeface.DEFAULT_BOLD);
        copyLinkPill.setGravity(Gravity.CENTER);
        copyLinkPill.setPadding(dp(activity, 14), dp(activity, 10), dp(activity, 14), dp(activity, 10));

        float copyPillRadius = dp(activity, 22);
        GradientDrawable copyTopSpec = new GradientDrawable();
        copyTopSpec.setColor(Color.parseColor("#52FFFFFF"));
        copyTopSpec.setCornerRadius(copyPillRadius);

        GradientDrawable copySurface = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{Color.parseColor("#E0192234"), Color.parseColor("#E0111726")}
        );
        copySurface.setCornerRadius(copyPillRadius);
        copySurface.setStroke(dp(activity, 1), Color.parseColor("#44FFFFFF"));

        LayerDrawable copyNormalBg = new LayerDrawable(new Drawable[]{copyTopSpec, copySurface});
        copyNormalBg.setLayerInset(1, 0, dp(activity, 1), 0, 0);

        GradientDrawable copyPressedBg = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{Color.parseColor("#F024334F"), Color.parseColor("#F0162135")}
        );
        copyPressedBg.setCornerRadius(copyPillRadius);
        copyPressedBg.setStroke(dp(activity, 1), Color.parseColor("#8838E8FF"));

        StateListDrawable copyStates = new StateListDrawable();
        copyStates.addState(new int[]{android.R.attr.state_pressed}, copyPressedBg);
        copyStates.addState(new int[]{}, copyNormalBg);
        copyLinkPill.setBackground(copyStates);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            copyLinkPill.setElevation(dp(activity, 10));
        }

        FrameLayout.LayoutParams copyLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM | Gravity.START
        );
        copyLp.setMargins(dp(activity, 16), 0, 0, dp(activity, 22));
        copyLinkPill.setLayoutParams(copyLp);
        copyLinkPill.setOnClickListener(v -> copyCurrentLink(activity));
        sheet.addView(copyLinkPill);

        // Bottom-right floating frosted liquid-glass "问问 小V" pill
        TextView askMossBubble = new TextView(activity);
        askMossBubble.setText("\u2726 \u95EE\u95EE \u5C0FV");
        askMossBubble.setTextColor(Color.parseColor("#FFF8FBFF"));
        askMossBubble.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        askMossBubble.setTypeface(Typeface.DEFAULT_BOLD);
        askMossBubble.setGravity(Gravity.CENTER);
        askMossBubble.setPadding(dp(activity, 16), dp(activity, 10), dp(activity, 16), dp(activity, 10));

        float pillRadius = dp(activity, 22);
        GradientDrawable pillTopSpec = new GradientDrawable();
        pillTopSpec.setColor(Color.parseColor("#66FFFFFF"));
        pillTopSpec.setCornerRadius(pillRadius);

        GradientDrawable pillSurface = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{Color.parseColor("#E6222D45"), Color.parseColor("#E6161E2E")}
        );
        pillSurface.setCornerRadius(pillRadius);
        pillSurface.setStroke(dp(activity, 1), Color.parseColor("#6638E8FF"));

        LayerDrawable pillNormalBg = new LayerDrawable(new Drawable[]{pillTopSpec, pillSurface});
        pillNormalBg.setLayerInset(1, 0, dp(activity, 1), 0, 0);

        GradientDrawable pillPressedBg = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{Color.parseColor("#F22B3C5E"), Color.parseColor("#F21A263D")}
        );
        pillPressedBg.setCornerRadius(pillRadius);
        pillPressedBg.setStroke(dp(activity, 1), Color.parseColor("#AA86D4FF"));

        StateListDrawable pillStates = new StateListDrawable();
        pillStates.addState(new int[]{android.R.attr.state_pressed}, pillPressedBg);
        pillStates.addState(new int[]{}, pillNormalBg);
        askMossBubble.setBackground(pillStates);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            askMossBubble.setElevation(dp(activity, 12));
        }

        FrameLayout.LayoutParams bubbleLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM | Gravity.END
        );
        bubbleLp.setMargins(0, 0, dp(activity, 16), dp(activity, 22));
        askMossBubble.setLayoutParams(bubbleLp);
        askMossBubble.setOnClickListener(v -> {
            askMossBubble.setEnabled(false);
            askMossBubble.setAlpha(0.75f);
            extractPageTextInternal(payload -> {
                askMossBubble.setEnabled(true);
                askMossBubble.setAlpha(1f);
                notifyListeners("onAskMossClicked", payload);
            });
        });

        sheet.addView(askMossBubble);
        backdrop.addView(sheet);

        this.rootBackdrop = backdrop;
        this.sheetContainer = sheet;
        this.overlayWebView = webView;
        this.titleView = tvTitle;
        this.hostView = tvHost;
        this.backBtn = btnBack;
        this.expandBtn = btnExpand;
        this.progressBar = bar;

        contentRoot.addView(backdrop);

        // Animate entrance smoothly from bottom
        sheet.setTranslationY(initialHeight);
        backdrop.animate().alpha(1f).setDuration(220).start();
        sheet.animate()
            .translationY(0f)
            .setDuration(250)
            .setInterpolator(new DecelerateInterpolator())
            .start();

        webView.loadUrl(url);
    }

    private void attachDragGesture(View handleArea, Activity activity) {
        final float[] startY = new float[1];
        handleArea.setOnTouchListener((v, event) -> {
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    startY[0] = event.getRawY();
                    return true;
                case MotionEvent.ACTION_UP:
                    float deltaY = event.getRawY() - startY[0];
                    int threshold = dp(activity, 42);
                    if (deltaY < -threshold) {
                        isExpanded = true;
                        currentHeightRatio = RATIO_EXPANDED;
                        updateExpandButtonGlyph();
                        animateSheetHeight(getScreenHeight(activity), currentHeightRatio);
                    } else if (deltaY > threshold * 2) {
                        dismissOverlay(true);
                    } else if (deltaY > threshold && isExpanded) {
                        isExpanded = false;
                        currentHeightRatio = RATIO_COLLAPSED;
                        updateExpandButtonGlyph();
                        animateSheetHeight(getScreenHeight(activity), currentHeightRatio);
                    } else if (Math.abs(deltaY) < dp(activity, 10)) {
                        // Simple tap toggles expand/collapse
                        isExpanded = !isExpanded;
                        currentHeightRatio = isExpanded ? RATIO_EXPANDED : RATIO_COLLAPSED;
                        updateExpandButtonGlyph();
                        animateSheetHeight(getScreenHeight(activity), currentHeightRatio);
                    }
                    return true;
                default:
                    return false;
            }
        });
    }

    private TextView createIconButton(Activity activity, String glyph) {
        TextView btn = new TextView(activity);
        btn.setText(glyph);
        btn.setTextColor(Color.parseColor("#F0EEF4FF"));
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        btn.setGravity(Gravity.CENTER);
        int size = dp(activity, 34);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(size, size);
        lp.setMargins(dp(activity, 3), 0, dp(activity, 3), 0);
        btn.setLayoutParams(lp);

        GradientDrawable normalBg = new GradientDrawable();
        normalBg.setShape(GradientDrawable.OVAL);
        normalBg.setColor(Color.parseColor("#1AFFFFFF"));
        normalBg.setStroke(dp(activity, 1), Color.parseColor("#38FFFFFF"));

        GradientDrawable pressedBg = new GradientDrawable();
        pressedBg.setShape(GradientDrawable.OVAL);
        pressedBg.setColor(Color.parseColor("#3886C6FF"));
        pressedBg.setStroke(dp(activity, 1), Color.parseColor("#70FFFFFF"));

        StateListDrawable states = new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_pressed}, pressedBg);
        states.addState(new int[]{}, normalBg);
        btn.setBackground(states);
        return btn;
    }

    private void updateExpandButtonGlyph() {
        if (expandBtn != null) {
            expandBtn.setText(isExpanded ? "\u2921" : "\u2922");
        }
    }

    private void updateBackButtonState() {
        if (backBtn != null) {
            boolean canBack = overlayWebView != null && overlayWebView.canGoBack();
            backBtn.setAlpha(canBack ? 1.0f : 0.4f);
        }
    }

    private void copyCurrentLink(Activity activity) {
        if (activity == null) {
            return;
        }
        String urlToCopy = "";
        if (overlayWebView != null && !TextUtils.isEmpty(overlayWebView.getUrl())) {
            urlToCopy = overlayWebView.getUrl();
        } else if (!TextUtils.isEmpty(currentUrl)) {
            urlToCopy = currentUrl;
        }
        if (TextUtils.isEmpty(urlToCopy)) {
            return;
        }
        try {
            ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                ClipData clip = ClipData.newPlainText("Moss Link", urlToCopy);
                cm.setPrimaryClip(clip);
                Toast.makeText(activity, "\u5DF2\u590D\u5236\u94FE\u63A5", Toast.LENGTH_SHORT).show();
            }
        } catch (Exception ignored) {
            // Ignore clipboard access edge cases
        }
    }

    private void updateProgressSmoothly(int rawProgress) {
        if (progressBar == null) {
            return;
        }
        final int clampedPct = Math.max(0, Math.min(100, rawProgress));
        final int target = clampedPct >= 100 ? PROGRESS_MAX : Math.max(100, clampedPct * 10);

        if (progressAnimator != null) {
            progressAnimator.cancel();
            progressAnimator = null;
        }
        progressBar.animate().setListener(null).cancel();

        if (clampedPct < 100) {
            progressBar.setAlpha(1f);
            progressBar.setVisibility(View.VISIBLE);
        }

        int current = progressBar.getProgress();
        if (clampedPct <= 15 && current > target) {
            current = 0;
            progressBar.setProgress(0);
        }

        ValueAnimator anim = ValueAnimator.ofInt(current, target);
        anim.setDuration(clampedPct >= 100 ? 180 : 140);
        anim.setInterpolator(new DecelerateInterpolator());
        anim.addUpdateListener(a -> {
            if (progressBar != null) {
                progressBar.setProgress((int) a.getAnimatedValue());
            }
        });
        if (clampedPct >= 100) {
            anim.addListener(new AnimatorListenerAdapter() {
                @Override
                public void onAnimationEnd(Animator animation) {
                    if (progressBar != null && progressBar.getProgress() >= PROGRESS_MAX) {
                        progressBar.animate()
                            .alpha(0f)
                            .setDuration(220)
                            .setListener(new AnimatorListenerAdapter() {
                                @Override
                                public void onAnimationEnd(Animator fadeAnim) {
                                    if (progressBar != null && progressBar.getAlpha() <= 0.05f) {
                                        progressBar.animate().setListener(null);
                                        progressBar.setVisibility(View.GONE);
                                        progressBar.setProgress(0);
                                        progressBar.setAlpha(1f);
                                    }
                                }
                            })
                            .start();
                    }
                }
            });
        }
        progressAnimator = anim;
        anim.start();
    }

    private void animateSheetHeight(int screenHeight, float targetRatio) {
        if (sheetContainer == null) return;
        int currentH = sheetContainer.getLayoutParams().height;
        int targetH = Math.max(240, Math.round(screenHeight * clampRatio(targetRatio)));
        if (currentH <= 0) {
            currentH = targetH;
        }
        ValueAnimator animator = ValueAnimator.ofInt(currentH, targetH);
        animator.setDuration(220);
        animator.setInterpolator(new DecelerateInterpolator());
        animator.addUpdateListener(anim -> {
            if (sheetContainer == null) return;
            ViewGroup.LayoutParams lp = sheetContainer.getLayoutParams();
            lp.height = (int) anim.getAnimatedValue();
            sheetContainer.setLayoutParams(lp);
        });
        animator.start();
    }

    private interface TextExtractCallback {
        void onExtracted(JSObject payload);
    }

    private void extractPageTextInternal(TextExtractCallback callback) {
        if (overlayWebView == null) {
            JSObject fallback = new JSObject();
            fallback.put("title", currentTitle);
            fallback.put("url", currentUrl);
            fallback.put("text", "");
            callback.onExtracted(fallback);
            return;
        }

        final String js = "(function(){"
            + "var t = (document.title || '').trim();"
            + "var u = (location.href || '').trim();"
            + "var maxLen = " + MAX_EXTRACTED_CHARS + ";"
            + "function cleanClone(node){"
            + "  if(!node) return '';"
            + "  try{"
            + "    var c = node.cloneNode(true);"
            + "    var rm = c.querySelectorAll('script,style,nav,footer,aside,noscript,svg,iframe');"
            + "    for(var i=0;i<rm.length;i++){if(rm[i]&&rm[i].parentNode)rm[i].parentNode.removeChild(rm[i]);}"
            + "    var blk = c.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,section,tr,blockquote');"
            + "    for(var b=0;b<blk.length;b++){blk[b].appendChild(document.createTextNode(' '));}"
            + "    var txt = (c.textContent || c.innerText || '');"
            + "    return txt.replace(/\\s+/g,' ').trim();"
            + "  }catch(e){return '';}"
            + "}"
            + "var selectors = ['#js_content','.rich_media_content','.article-content','article','main'];"
            + "var best = '';"
            + "for(var s=0;s<selectors.length;s++){"
            + "  var el = document.querySelector(selectors[s]);"
            + "  if(el){"
            + "    var extracted = cleanClone(el);"
            + "    if(extracted.length >= 80){ best = extracted; break; }"
            + "    if(extracted.length > best.length){ best = extracted; }"
            + "  }"
            + "}"
            + "if(best.length < 80){"
            + "  var bodyClean = cleanClone(document.body);"
            + "  if(bodyClean.length > best.length){ best = bodyClean; }"
            + "  if(!best && document.body && document.body.innerText){"
            + "    best = document.body.innerText.replace(/\\s+/g,' ').trim();"
            + "  }"
            + "}"
            + "best = best.slice(0, maxLen);"
            + "return JSON.stringify({title: t, url: u, text: best});"
            + "})();";

        overlayWebView.evaluateJavascript(js, rawValue -> {
            JSObject result = new JSObject();
            String title = currentTitle;
            String url = currentUrl;
            String text = "";

            if (rawValue != null && !"null".equals(rawValue)) {
                try {
                    Object parsed = new JSONTokener(rawValue).nextValue();
                    JSONObject obj = null;
                    if (parsed instanceof String) {
                        obj = new JSONObject((String) parsed);
                    } else if (parsed instanceof JSONObject) {
                        obj = (JSONObject) parsed;
                    }
                    if (obj != null) {
                        String extractedTitle = obj.optString("title", "").trim();
                        String extractedUrl = obj.optString("url", "").trim();
                        String extractedText = obj.optString("text", "").trim();
                        if (!extractedTitle.isEmpty()) title = extractedTitle;
                        if (!extractedUrl.isEmpty()) url = extractedUrl;
                        if (extractedText.length() > MAX_EXTRACTED_CHARS) {
                            extractedText = extractedText.substring(0, MAX_EXTRACTED_CHARS);
                        }
                        text = extractedText;
                    }
                } catch (Exception ignored) {
                    // Fallback to metadata if page script returned unexpected output
                }
            }

            result.put("title", title);
            result.put("url", url);
            result.put("text", text);
            callback.onExtracted(result);
        });
    }

    private void dismissOverlay(boolean emitClosedEvent) {
        if (rootBackdrop == null || sheetContainer == null) {
            destroyOverlayImmediately(emitClosedEvent);
            return;
        }
        if (isClosing) {
            return;
        }
        isClosing = true;

        final float slideDistance = sheetContainer.getHeight() > 0 ? sheetContainer.getHeight() : 800f;
        rootBackdrop.animate().alpha(0f).setDuration(180).start();
        sheetContainer.animate()
            .translationY(slideDistance)
            .setDuration(200)
            .setInterpolator(new DecelerateInterpolator())
            .setListener(new AnimatorListenerAdapter() {
                @Override
                public void onAnimationEnd(Animator animation) {
                    destroyOverlayImmediately(emitClosedEvent);
                }
            })
            .start();
    }

    private void destroyOverlayImmediately(boolean emitClosedEvent) {
        String closedUrl = currentUrl;
        String closedTitle = currentTitle;

        if (overlayWebView != null) {
            try {
                overlayWebView.stopLoading();
                overlayWebView.loadUrl("about:blank");
                overlayWebView.clearHistory();
                overlayWebView.removeAllViews();
                overlayWebView.destroy();
            } catch (Exception ignored) {
                // ignore WebView teardown errors
            }
            overlayWebView = null;
        }

        if (rootBackdrop != null) {
            try {
                ViewGroup parent = (ViewGroup) rootBackdrop.getParent();
                if (parent != null) {
                    parent.removeView(rootBackdrop);
                }
            } catch (Exception ignored) {
                // ignore
            }
            rootBackdrop = null;
        }

        if (progressAnimator != null) {
            try {
                progressAnimator.cancel();
            } catch (Exception ignored) {
                // ignore
            }
            progressAnimator = null;
        }

        if (progressBar != null) {
            try {
                progressBar.animate().setListener(null).cancel();
            } catch (Exception ignored) {
                // ignore
            }
        }

        sheetContainer = null;
        titleView = null;
        hostView = null;
        backBtn = null;
        expandBtn = null;
        progressBar = null;
        isClosing = false;
        isExpanded = false;

        if (emitClosedEvent) {
            JSObject payload = new JSObject();
            payload.put("url", closedUrl);
            payload.put("title", closedTitle);
            notifyListeners("onClosed", payload);
        }
    }

    private static boolean isValidHttpUrl(String url) {
        if (TextUtils.isEmpty(url)) {
            return false;
        }
        try {
            Uri uri = Uri.parse(url);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null || host.trim().isEmpty()) {
                return false;
            }
            String lower = scheme.toLowerCase();
            return "http".equals(lower) || "https".equals(lower);
        } catch (Exception e) {
            return false;
        }
    }

    private static String extractHostFallback(String url) {
        try {
            Uri uri = Uri.parse(url);
            String host = uri.getHost();
            if (TextUtils.isEmpty(host)) {
                return url;
            }
            return host.startsWith("www.") ? host.substring(4) : host;
        } catch (Exception e) {
            return url;
        }
    }

    private static float clampRatio(float ratio) {
        if (Float.isNaN(ratio) || Float.isInfinite(ratio)) {
            return RATIO_COLLAPSED;
        }
        return Math.max(0.40f, Math.min(0.96f, ratio));
    }

    private static int getScreenHeight(Activity activity) {
        DisplayMetrics dm = activity.getResources().getDisplayMetrics();
        return Math.max(600, dm.heightPixels);
    }

    private static int dp(Activity activity, int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            activity.getResources().getDisplayMetrics()
        ));
    }
}
