package ai.moss.companion;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.text.TextUtils;
import android.view.View;
import android.widget.RemoteViews;

/**
 * Moss V3.0 Android Home Screen Liquid-Glass Widget 2.0.
 * Displays live Moss companion name, growth stage badge, optional streak pill,
 * species-matched accent color, live status / next task,
 * and launches MainActivity directly into hands-free voice chat mode on tap.
 */
public class MossWidgetProvider extends AppWidgetProvider {

    public static final String PREFS_NAME = "moss_widget_prefs";
    public static final String KEY_PET_NAME = "pet_name";
    public static final String KEY_STAGE_LABEL = "stage_label";
    public static final String KEY_STATUS_LINE = "status_line";
    public static final String KEY_NEXT_TASK = "next_task";
    public static final String KEY_STREAK_DAYS = "streak_days";
    public static final String KEY_ACCENT_COLOR = "accent_color";

    public static final String EXTRA_LAUNCH_MODE = "moss_launch_mode";
    public static final String LAUNCH_MODE_VOICE = "voice";
    private static final String ACTION_WIDGET_VOICE = "ai.moss.companion.ACTION_WIDGET_VOICE";

    private static final String DEFAULT_PET_NAME = "Moss";
    private static final String DEFAULT_STAGE_LABEL = "Lv.1 \u840C\u82BD\u5C0F\u4FBF\u4FBF";
    private static final String DEFAULT_STATUS_LINE = "\u70B9\u6211\u76F4\u63A5\u5F00\u53E3\u804A\u5929";
    private static final String DEFAULT_ACCENT_COLOR = "#38E8FF";
    private static final String ACCENT_POOP_COOL = "#38E8FF";
    private static final String ACCENT_CYBER_CAT = "#C084FC";
    private static final String ACCENT_STORM_CLOUD = "#FBBF24";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (context == null || appWidgetManager == null || appWidgetIds == null) {
            return;
        }
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
    }

    /**
     * Persists live widget state into SharedPreferences and immediately broadcasts
     * ACTION_APPWIDGET_UPDATE to refresh all active Moss home screen widgets.
     */
    public static void pushUpdate(
        Context ctx,
        String petName,
        String stageLabel,
        String statusLine,
        String nextTask
    ) {
        pushUpdate(ctx, petName, stageLabel, statusLine, nextTask, null, null);
    }

    /**
     * Persists live widget state (including optional streakDays and species accentColor)
     * into SharedPreferences and immediately broadcasts ACTION_APPWIDGET_UPDATE.
     */
    public static void pushUpdate(
        Context ctx,
        String petName,
        String stageLabel,
        String statusLine,
        String nextTask,
        Integer streakDays,
        String accentColor
    ) {
        if (ctx == null) {
            return;
        }
        Context appCtx = ctx.getApplicationContext() != null ? ctx.getApplicationContext() : ctx;
        SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();

        if (petName != null && !petName.trim().isEmpty()) {
            editor.putString(KEY_PET_NAME, petName.trim());
        }
        if (stageLabel != null && !stageLabel.trim().isEmpty()) {
            editor.putString(KEY_STAGE_LABEL, stageLabel.trim());
        }
        if (statusLine != null && !statusLine.trim().isEmpty()) {
            editor.putString(KEY_STATUS_LINE, statusLine.trim());
        }
        if (nextTask != null) {
            editor.putString(KEY_NEXT_TASK, nextTask.trim());
        }
        if (streakDays != null) {
            editor.putInt(KEY_STREAK_DAYS, Math.max(0, streakDays));
        }
        String normalizedAccent = normalizeAccentColor(accentColor);
        if (normalizedAccent != null) {
            editor.putString(KEY_ACCENT_COLOR, normalizedAccent);
        }
        editor.apply();

        AppWidgetManager manager = AppWidgetManager.getInstance(appCtx);
        if (manager == null) {
            return;
        }
        ComponentName provider = new ComponentName(appCtx, MossWidgetProvider.class);
        int[] appWidgetIds = manager.getAppWidgetIds(provider);
        if (appWidgetIds != null && appWidgetIds.length > 0) {
            Intent updateIntent = new Intent(appCtx, MossWidgetProvider.class);
            updateIntent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            updateIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, appWidgetIds);
            appCtx.sendBroadcast(updateIntent);
        }
    }

    private static void updateAppWidget(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId
    ) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        String petName = nonEmptyOrDefault(prefs.getString(KEY_PET_NAME, null), DEFAULT_PET_NAME);
        String stageLabel = nonEmptyOrDefault(prefs.getString(KEY_STAGE_LABEL, null), DEFAULT_STAGE_LABEL);
        String statusLine = nonEmptyOrDefault(prefs.getString(KEY_STATUS_LINE, null), DEFAULT_STATUS_LINE);
        String nextTask = prefs.getString(KEY_NEXT_TASK, "");
        nextTask = nextTask != null ? nextTask.trim() : "";
        int streakDays = Math.max(0, prefs.getInt(KEY_STREAK_DAYS, 0));
        String accentHex = nonEmptyOrDefault(prefs.getString(KEY_ACCENT_COLOR, null), DEFAULT_ACCENT_COLOR);
        int accentInt = parseColorSafe(accentHex, Color.parseColor(DEFAULT_ACCENT_COLOR));
        int stageAccentInt = (0xD8 << 24) | (accentInt & 0x00FFFFFF);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.moss_widget);
        views.setTextViewText(R.id.moss_widget_name, petName);
        views.setTextViewText(R.id.moss_widget_stage, stageLabel);
        views.setTextViewText(R.id.moss_widget_status, statusLine);
        views.setTextColor(R.id.moss_widget_dot, accentInt);
        views.setTextColor(R.id.moss_widget_stage, stageAccentInt);

        if (streakDays > 0) {
            views.setTextViewText(R.id.moss_widget_streak, "\u8FDE\u7B7E " + streakDays + " \u5929");
            views.setTextColor(R.id.moss_widget_streak, accentInt);
            views.setViewVisibility(R.id.moss_widget_streak, View.VISIBLE);
        } else {
            views.setViewVisibility(R.id.moss_widget_streak, View.GONE);
        }

        if (!TextUtils.isEmpty(nextTask) && !statusLine.contains(nextTask)) {
            views.setTextViewText(R.id.moss_widget_task, nextTask);
            views.setViewVisibility(R.id.moss_widget_task, View.VISIBLE);
        } else {
            views.setViewVisibility(R.id.moss_widget_task, View.GONE);
        }

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setAction(ACTION_WIDGET_VOICE);
        launchIntent.putExtra(EXTRA_LAUNCH_MODE, LAUNCH_MODE_VOICE);
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent pendingIntent = PendingIntent.getActivity(
            context,
            appWidgetId,
            launchIntent,
            pendingFlags
        );

        views.setOnClickPendingIntent(R.id.moss_widget_root, pendingIntent);
        views.setOnClickPendingIntent(R.id.moss_widget_cta, pendingIntent);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    private static String nonEmptyOrDefault(String value, String fallback) {
        if (value == null) {
            return fallback;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? fallback : trimmed;
    }

    private static String normalizeAccentColor(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        if ("poop_cool".equalsIgnoreCase(trimmed)) {
            return ACCENT_POOP_COOL;
        }
        if ("cyber_cat".equalsIgnoreCase(trimmed)) {
            return ACCENT_CYBER_CAT;
        }
        if ("storm_cloud".equalsIgnoreCase(trimmed)) {
            return ACCENT_STORM_CLOUD;
        }
        String candidate = trimmed.startsWith("#") ? trimmed : ("#" + trimmed);
        try {
            Color.parseColor(candidate);
            return candidate;
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    private static int parseColorSafe(String hex, int fallback) {
        String normalized = normalizeAccentColor(hex);
        if (normalized == null) {
            return fallback;
        }
        try {
            return Color.parseColor(normalized);
        } catch (IllegalArgumentException ignored) {
            return fallback;
        }
    }
}
