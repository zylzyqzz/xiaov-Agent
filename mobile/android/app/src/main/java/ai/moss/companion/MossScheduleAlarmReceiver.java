package ai.moss.companion;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.PowerManager;
import android.text.TextUtils;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native Android exact AlarmManager receiver for Voo · 小V scheduled reminders.
 * Fires right on time even when the main app WebView is suspended or closed:
 * 1. Records fired event into SharedPreferences queue (deduped per minute, capped at 40).
 * 2. Posts a high-priority Android Notification on channel moss_watch_alerts.
 * 3. Emits live Capacitor event if WebView plugin is loaded in memory.
 * 4. Launches MossFloatingPetService with ACTION_PROACTIVE_ANNOUNCE so Voo pops out
 *    on the desktop and speaks aloud immediately.
 */
public class MossScheduleAlarmReceiver extends BroadcastReceiver {

    public static final String ACTION_SCHEDULE_ALARM = "ai.moss.companion.ACTION_NATIVE_SCHEDULE_ALARM";

    public static final String PREFS_NAME = "moss_native_schedule_prefs";
    public static final String KEY_FIRED_QUEUE = "fired_schedule_events_json";
    public static final String KEY_REGISTERED_IDS = "registered_schedule_ids_json";
    public static final String KEY_BAILIAN_KEY = "bailian_api_key";
    public static final String KEY_TTS_VOICE = "tts_voice";
    public static final String KEY_VOICE_OUTPUT = "voice_output_enabled";

    public static final String EXTRA_SCHEDULE_ID = "scheduleId";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_MESSAGE = "message";
    public static final String EXTRA_NEXT_RUN_AT = "nextRunAt";

    private static final String DEFAULT_TITLE = "\u5C0FV \u5B9A\u65F6\u63D0\u9192";
    private static final String WATCH_CHANNEL_ID = "moss_watch_alerts";
    private static final String WATCH_CHANNEL_NAME = "Moss \u6301\u7EED\u76EF\u76D8\u4E0E\u63D0\u9192";
    private static final int MAX_FIRED_QUEUE_ITEMS = 40;
    private static final long WAKE_LOCK_TIMEOUT_MS = 15_000L;

    private static final Object QUEUE_LOCK = new Object();

    public static int computeRequestCode(String scheduleId) {
        String safe = scheduleId != null ? scheduleId : "";
        return 40000 + ((safe.hashCode() & 0x7fffffff) % 10000);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }

        String rawMessage = intent.getStringExtra(EXTRA_MESSAGE);
        String message = rawMessage != null ? rawMessage.trim() : "";
        if (TextUtils.isEmpty(message)) {
            return;
        }

        String rawId = intent.getStringExtra(EXTRA_SCHEDULE_ID);
        String scheduleId = !TextUtils.isEmpty(rawId)
            ? rawId.trim()
            : ("sched_" + System.currentTimeMillis());

        String rawTitle = intent.getStringExtra(EXTRA_TITLE);
        String title = !TextUtils.isEmpty(rawTitle) ? rawTitle.trim() : DEFAULT_TITLE;

        long now = System.currentTimeMillis();
        PowerManager.WakeLock wakeLock = null;

        try {
            try {
                PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "moss:ScheduleAlarmWakeLock"
                    );
                    wakeLock.setReferenceCounted(false);
                    wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
                }
            } catch (Throwable ignored) {
                // OEM or permission restriction on wake lock
            }

            // 1. Persist into fired event queue (deduped by id + minute bucket)
            recordFiredEvent(context, scheduleId, title, message, now);

            // 2. Post high-priority Android Notification
            postAlarmNotification(context, scheduleId, title, message);

            // 3. Notify live Capacitor plugin if WebView is in memory
            MossPhoneBridgePlugin.notifyNativeScheduleFired(scheduleId, title, message, now);

            // 4. Wake floating pet service to pop out and speak aloud immediately
            dispatchProactiveAnnounce(context, scheduleId, title, message);
        } finally {
            if (wakeLock != null) {
                try {
                    if (wakeLock.isHeld()) {
                        wakeLock.release();
                    }
                } catch (Throwable ignored) {
                    // Ignore release failures
                }
            }
        }
    }

    public static void recordFiredEvent(
        Context context,
        String scheduleId,
        String title,
        String message,
        long firedAt
    ) {
        if (context == null || TextUtils.isEmpty(scheduleId)) {
            return;
        }
        long minuteBucket = firedAt / 60_000L;
        synchronized (QUEUE_LOCK) {
            try {
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String raw = prefs.getString(KEY_FIRED_QUEUE, "[]");
                JSONArray queue;
                try {
                    queue = new JSONArray(raw != null ? raw : "[]");
                } catch (Exception ignored) {
                    queue = new JSONArray();
                }

                // Dedup by id + Math.floor(firedAt / 60000)
                for (int i = 0; i < queue.length(); i++) {
                    JSONObject existing = queue.optJSONObject(i);
                    if (existing == null) {
                        continue;
                    }
                    String existingId = existing.optString("id", "");
                    long existingBucket = existing.optLong("firedAt", 0L) / 60_000L;
                    if (scheduleId.equals(existingId) && existingBucket == minuteBucket) {
                        return;
                    }
                }

                JSONObject entry = new JSONObject();
                entry.put("id", scheduleId);
                entry.put("title", !TextUtils.isEmpty(title) ? title : DEFAULT_TITLE);
                entry.put("message", message != null ? message : "");
                entry.put("firedAt", firedAt);
                queue.put(entry);

                // Cap at last 40 items
                JSONArray trimmed;
                if (queue.length() > MAX_FIRED_QUEUE_ITEMS) {
                    trimmed = new JSONArray();
                    int start = queue.length() - MAX_FIRED_QUEUE_ITEMS;
                    for (int i = start; i < queue.length(); i++) {
                        trimmed.put(queue.opt(i));
                    }
                } else {
                    trimmed = queue;
                }

                prefs.edit().putString(KEY_FIRED_QUEUE, trimmed.toString()).commit();
            } catch (Throwable ignored) {
                // Keep receiver resilient
            }
        }
    }

    public static JSONArray consumeFiredEvents(Context context) {
        if (context == null) {
            return new JSONArray();
        }
        synchronized (QUEUE_LOCK) {
            try {
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String raw = prefs.getString(KEY_FIRED_QUEUE, "[]");
                prefs.edit().putString(KEY_FIRED_QUEUE, "[]").apply();
                if (TextUtils.isEmpty(raw)) {
                    return new JSONArray();
                }
                return new JSONArray(raw);
            } catch (Throwable ignored) {
                return new JSONArray();
            }
        }
    }

    private static void postAlarmNotification(
        Context context,
        String scheduleId,
        String title,
        String message
    ) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationManager nm =
                    (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    NotificationChannel channel = new NotificationChannel(
                        WATCH_CHANNEL_ID,
                        WATCH_CHANNEL_NAME,
                        NotificationManager.IMPORTANCE_HIGH
                    );
                    channel.setDescription("Moss \u540E\u53F0\u6301\u7EED\u76EF\u76D8\u4E0E\u4E3B\u52A8\u6C47\u62A5\u63D0\u9192");
                    nm.createNotificationChannel(channel);
                }
            }

            boolean canNotify = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED;
            if (!canNotify) {
                return;
            }

            int notificationId = computeRequestCode(scheduleId);
            Intent launchIntent = new Intent(context, MainActivity.class);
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
                context,
                notificationId,
                launchIntent,
                pendingFlags
            );

            int smallIcon = context.getApplicationInfo().icon != 0
                ? context.getApplicationInfo().icon
                : R.mipmap.ic_launcher;

            NotificationCompat.Builder builder = new NotificationCompat.Builder(
                context,
                WATCH_CHANNEL_ID
            )
                .setSmallIcon(smallIcon)
                .setContentTitle(!TextUtils.isEmpty(title) ? title : DEFAULT_TITLE)
                .setContentText(message)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(message))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(contentIntent);

            NotificationManagerCompat.from(context).notify(notificationId, builder.build());
        } catch (Throwable ignored) {
            // Safe fallback if notification permission revoked
        }
    }

    private static void dispatchProactiveAnnounce(
        Context context,
        String scheduleId,
        String title,
        String message
    ) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String bailianKey = prefs.getString(KEY_BAILIAN_KEY, "");
        String ttsVoice = prefs.getString(KEY_TTS_VOICE, "");
        boolean voiceOutput = prefs.getBoolean(KEY_VOICE_OUTPUT, true);

        Intent svcIntent = new Intent(context, MossFloatingPetService.class);
        svcIntent.setAction(MossFloatingPetService.ACTION_PROACTIVE_ANNOUNCE);
        svcIntent.putExtra(MossFloatingPetService.EXTRA_ANNOUNCE_ID, scheduleId);
        svcIntent.putExtra(MossFloatingPetService.EXTRA_ANNOUNCE_TITLE, title);
        svcIntent.putExtra(MossFloatingPetService.EXTRA_ANNOUNCE_TEXT, message);
        if (!TextUtils.isEmpty(bailianKey)) {
            svcIntent.putExtra(MossFloatingPetService.EXTRA_BAILIAN_API_KEY, bailianKey);
        }
        if (!TextUtils.isEmpty(ttsVoice)) {
            svcIntent.putExtra(MossFloatingPetService.EXTRA_TTS_VOICE, ttsVoice);
        }
        svcIntent.putExtra(MossFloatingPetService.EXTRA_VOICE_OUTPUT, voiceOutput);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(context, svcIntent);
            } else {
                context.startService(svcIntent);
            }
        } catch (Throwable primaryErr) {
            try {
                context.startService(svcIntent);
            } catch (Throwable ignored) {
                // OEM background service launch restriction
            }
        }
    }
}
