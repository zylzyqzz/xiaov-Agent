package ai.moss.companion;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.location.Address;
import android.location.Geocoder;
import android.location.Location;
import android.location.LocationManager;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;
import android.provider.AlarmClock;
import android.provider.CalendarContract;
import android.provider.CallLog;
import android.provider.ContactsContract;
import android.provider.Settings;
import android.provider.Telephony;
import android.text.TextUtils;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Android Native Phone Bridge for Moss V2.0 with DSH Go-grade hard security guardrails:
 * - Calendar insert via system confirmation Intent (never silent delete)
 * - Calendar read (title + timestamps only, max 25 events, no attendee emails)
 * - Alarm & timer via AlarmClock system Intent (EXTRA_SKIP_UI = false)
 * - SMS digest read with HARDCODED JAVA-LAYER OTP/VERIFICATION CODE REDACTION
 * - SMS draft & phone dial draft only (never silent send / auto call)
 * - Geo navigation Intent & battery/network/hour device status
 */
@CapacitorPlugin(
    name = "MossPhoneBridge",
    permissions = {
        @Permission(
            alias = "read_calendar",
            strings = { Manifest.permission.READ_CALENDAR }
        ),
        @Permission(
            alias = "sms",
            strings = { Manifest.permission.READ_SMS }
        )
    }
)
public class MossPhoneBridgePlugin extends Plugin {

    private static final int MAX_CALENDAR_EVENTS = 25;
    private static final int MAX_SMS_SCAN = 60;
    private static final int MAX_SMS_SNIPPET_LEN = 180;
    private static final int MAX_CLIPBOARD_READ_LEN = 3000;
    private static final String WATCH_NOTIFICATION_CHANNEL_ID = "moss_watch_alerts";
    private static final String WATCH_NOTIFICATION_CHANNEL_NAME = "Moss \u6301\u7EED\u76EF\u76D8\u4E0E\u63D0\u9192";

    private static final ExecutorService BRIDGE_IO_EXECUTOR = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "moss-bridge-io");
        t.setDaemon(true);
        return t;
    });

    public static final int REQ_ALL_CORE_PERMISSIONS = 1002;
    public static final int REQ_SINGLE_PERMISSION = 1003;

    private static final String PERMISSION_PREFS_NAME = "moss_permission_sequencer_prefs";
    private static final String KEY_ASKED_PREFIX = "asked_";

    private static final Object PENDING_PERM_LOCK = new Object();
    private static volatile MossPhoneBridgePlugin activeInstance = null;
    private static PluginCall pendingAllPermissionsCall = null;
    private static PluginCall pendingSinglePermissionCall = null;
    private static String pendingSinglePermissionKey = null;
    private static boolean pendingSingleOpenSettingsIfDenied = false;
    private static String[] pendingSinglePermissionStrings = null;

    /**
     * CRITICAL SECURITY REDLINE:
     * Any SMS matching OTP/verification/security/password keywords is 100% DROPPED in Java
     * and NEVER returned to JS or sent to the cloud.
     */
    private static final Pattern SENSITIVE_OTP_PATTERN = Pattern.compile(
        "(?i)(验证码|校验码|动态码|动态密码|登录码|安全码|短信码|确认码|支付密码|银行密码|otp|verification\\s*code|security\\s*code|passcode|pin\\s*code)"
    );

    /**
     * Strict allowlist for logistics/delivery/travel/bill digest items only.
     */
    private static final Pattern DIGEST_ALLOW_PATTERN = Pattern.compile(
        "(?i)(快递|取件码|驿站|菜鸟|丰巢|顺丰|京东|中通|圆通|韵达|申通|极兔|航班|高铁|车次|检票|登机|火车|账单|还款|外卖|电影票|提醒|flight|train|package|delivery)"
    );

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    public static void notifyNativeScheduleFired(
        String id,
        String title,
        String message,
        long firedAt
    ) {
        MossPhoneBridgePlugin inst = activeInstance;
        if (inst == null) {
            return;
        }
        try {
            JSObject data = new JSObject();
            data.put("id", id != null ? id : "");
            data.put("title", title != null ? title : "");
            data.put("message", message != null ? message : "");
            data.put("firedAt", firedAt);
            inst.notifyListeners("nativeScheduleFired", data);
        } catch (Throwable ignored) {
            // WebView may be suspended or destroyed
        }
    }

    @PluginMethod
    public void calendarAdd(PluginCall call) {
        final String title = call.getString("title", "").trim();
        if (TextUtils.isEmpty(title)) {
            call.reject("Calendar event title is required");
            return;
        }

        long defaultStart = System.currentTimeMillis() + 3600_000L;
        final long startMs = getLongArg(call, "startMs", defaultStart);
        final long endMs = Math.max(startMs + 15 * 60_000L, getLongArg(call, "endMs", startMs + 3600_000L));
        final String location = call.getString("location", "").trim();
        final String notes = call.getString("notes", "").trim();

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_INSERT)
                    .setData(CalendarContract.Events.CONTENT_URI)
                    .putExtra(CalendarContract.Events.TITLE, title)
                    .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, startMs)
                    .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, endMs);

                if (!location.isEmpty()) {
                    intent.putExtra(CalendarContract.Events.EVENT_LOCATION, location);
                }
                if (!notes.isEmpty()) {
                    intent.putExtra(CalendarContract.Events.DESCRIPTION, notes);
                }

                activity.startActivity(intent);

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("launched", true);
                res.put("mode", "system_intent");
                res.put("title", title);
                res.put("startMs", startMs);
                res.put("endMs", endMs);
                call.resolve(res);
            } catch (ActivityNotFoundException e) {
                call.reject("No calendar app found on this device");
            } catch (Exception e) {
                call.reject("Failed to open calendar: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void calendarList(PluginCall call) {
        if (getPermissionState("read_calendar") != PermissionState.GRANTED) {
            requestPermissionForAlias("read_calendar", call, "calendarListPermissionCallback");
            return;
        }
        performCalendarList(call);
    }

    @PermissionCallback
    private void calendarListPermissionCallback(PluginCall call) {
        if (getPermissionState("read_calendar") == PermissionState.GRANTED) {
            performCalendarList(call);
        } else {
            call.reject("READ_CALENDAR permission denied");
        }
    }

    private void performCalendarList(PluginCall call) {
        Integer daysObj = call.getInt("days", 7);
        int days = Math.max(1, Math.min(30, daysObj != null ? daysObj : 7));

        long nowMs = System.currentTimeMillis();
        long endMs = nowMs + days * 24L * 60L * 60L * 1000L;

        Uri.Builder uriBuilder = CalendarContract.Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(uriBuilder, nowMs);
        ContentUris.appendId(uriBuilder, endMs);

        // Privacy guardrail: strictly query title + timestamps + allDay only (no attendee emails)
        String[] projection = new String[]{
            CalendarContract.Instances.TITLE,
            CalendarContract.Instances.BEGIN,
            CalendarContract.Instances.END,
            CalendarContract.Instances.ALL_DAY
        };

        JSArray events = new JSArray();
        Cursor cursor = null;
        try {
            cursor = getContext().getContentResolver().query(
                uriBuilder.build(),
                projection,
                null,
                null,
                CalendarContract.Instances.BEGIN + " ASC"
            );

            if (cursor != null) {
                int idxTitle = cursor.getColumnIndex(CalendarContract.Instances.TITLE);
                int idxBegin = cursor.getColumnIndex(CalendarContract.Instances.BEGIN);
                int idxEnd = cursor.getColumnIndex(CalendarContract.Instances.END);
                int idxAllDay = cursor.getColumnIndex(CalendarContract.Instances.ALL_DAY);

                int count = 0;
                while (cursor.moveToNext() && count < MAX_CALENDAR_EVENTS) {
                    String title = idxTitle >= 0 ? cursor.getString(idxTitle) : "";
                    long beginVal = idxBegin >= 0 ? cursor.getLong(idxBegin) : 0L;
                    long endVal = idxEnd >= 0 ? cursor.getLong(idxEnd) : 0L;
                    boolean allDay = idxAllDay >= 0 && cursor.getInt(idxAllDay) != 0;

                    JSObject item = new JSObject();
                    item.put("title", title != null ? title.trim() : "(未命名日程)");
                    item.put("beginMs", beginVal);
                    item.put("endMs", endVal);
                    item.put("allDay", allDay);
                    events.put(item);
                    count++;
                }
            }

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("days", days);
            res.put("count", events.length());
            res.put("events", events);
            call.resolve(res);
        } catch (SecurityException se) {
            call.reject("READ_CALENDAR permission denied");
        } catch (Exception e) {
            call.reject("Failed to query calendar events: " + e.getMessage(), e);
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
    }

    @PluginMethod
    public void setAlarm(PluginCall call) {
        Integer timerSecObj = call.getInt("timerSeconds", 0);
        final int timerSeconds = timerSecObj != null ? timerSecObj : 0;
        final String label = call.getString("label", "").trim();

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        if (timerSeconds > 0) {
            final int clampedSeconds = Math.min(86400, timerSeconds);
            activity.runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(AlarmClock.ACTION_SET_TIMER)
                        .putExtra(AlarmClock.EXTRA_LENGTH, clampedSeconds)
                        .putExtra(AlarmClock.EXTRA_SKIP_UI, false);
                    if (!label.isEmpty()) {
                        intent.putExtra(AlarmClock.EXTRA_MESSAGE, label);
                    }
                    activity.startActivity(intent);

                    JSObject res = new JSObject();
                    res.put("ok", true);
                    res.put("kind", "timer");
                    res.put("timerSeconds", clampedSeconds);
                    res.put("label", label);
                    call.resolve(res);
                } catch (ActivityNotFoundException e) {
                    call.reject("No system timer/clock app available");
                } catch (Exception e) {
                    call.reject("Failed to set timer: " + e.getMessage(), e);
                }
            });
            return;
        }

        Integer hourObj = call.getInt("hour");
        Integer minuteObj = call.getInt("minute", 0);
        if (hourObj == null || hourObj < 0 || hourObj > 23) {
            call.reject("Valid hour (0-23) or positive timerSeconds is required");
            return;
        }
        final int hour = hourObj;
        final int minute = Math.max(0, Math.min(59, minuteObj != null ? minuteObj : 0));

        activity.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(AlarmClock.ACTION_SET_ALARM)
                    .putExtra(AlarmClock.EXTRA_HOUR, hour)
                    .putExtra(AlarmClock.EXTRA_MINUTES, minute)
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, false);
                if (!label.isEmpty()) {
                    intent.putExtra(AlarmClock.EXTRA_MESSAGE, label);
                }
                activity.startActivity(intent);

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("kind", "alarm");
                res.put("hour", hour);
                res.put("minute", minute);
                res.put("label", label);
                call.resolve(res);
            } catch (ActivityNotFoundException e) {
                call.reject("No system alarm clock app available");
            } catch (Exception e) {
                call.reject("Failed to set alarm: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void smsReadDigest(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sms", call, "smsPermissionCallback");
            return;
        }
        performSmsReadDigest(call);
    }

    @PermissionCallback
    private void smsPermissionCallback(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            performSmsReadDigest(call);
        } else {
            call.reject("READ_SMS permission denied");
        }
    }

    private void performSmsReadDigest(PluginCall call) {
        Integer hoursObj = call.getInt("hours", 24);
        int hours = Math.max(1, Math.min(168, hoursObj != null ? hoursObj : 24));
        long cutoffMs = System.currentTimeMillis() - hours * 3600_000L;

        String[] projection = new String[]{
            Telephony.Sms.ADDRESS,
            Telephony.Sms.BODY,
            Telephony.Sms.DATE
        };

        JSArray items = new JSArray();
        int droppedSensitiveCount = 0;
        Cursor cursor = null;

        try {
            cursor = getContext().getContentResolver().query(
                Telephony.Sms.Inbox.CONTENT_URI,
                projection,
                Telephony.Sms.DATE + " >= ?",
                new String[]{ String.valueOf(cutoffMs) },
                Telephony.Sms.DATE + " DESC"
            );

            if (cursor != null) {
                int idxAddress = cursor.getColumnIndex(Telephony.Sms.ADDRESS);
                int idxBody = cursor.getColumnIndex(Telephony.Sms.BODY);
                int idxDate = cursor.getColumnIndex(Telephony.Sms.DATE);

                int scanned = 0;
                while (cursor.moveToNext() && scanned < MAX_SMS_SCAN) {
                    scanned++;
                    String body = idxBody >= 0 ? cursor.getString(idxBody) : "";
                    if (TextUtils.isEmpty(body)) {
                        continue;
                    }

                    // HARDCODED SECURITY REDLINE: 100% drop any OTP / verification / security code SMS
                    if (SENSITIVE_OTP_PATTERN.matcher(body).find()) {
                        droppedSensitiveCount++;
                        continue;
                    }

                    // STRICT ALLOWLIST: only allow logistics / travel / bill / delivery reminders
                    if (!DIGEST_ALLOW_PATTERN.matcher(body).find()) {
                        continue;
                    }

                    String address = idxAddress >= 0 ? cursor.getString(idxAddress) : "";
                    long dateMs = idxDate >= 0 ? cursor.getLong(idxDate) : 0L;

                    String compact = body.replaceAll("\\s+", " ").trim();
                    if (compact.length() > MAX_SMS_SNIPPET_LEN) {
                        compact = compact.substring(0, MAX_SMS_SNIPPET_LEN) + "...";
                    }

                    JSObject item = new JSObject();
                    item.put("address", address != null ? address.trim() : "");
                    item.put("bodySnippet", compact);
                    item.put("dateMs", dateMs);
                    items.put(item);
                }
            }

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("hours", hours);
            res.put("count", items.length());
            res.put("droppedSensitiveCount", droppedSensitiveCount);
            res.put("items", items);
            call.resolve(res);
        } catch (SecurityException se) {
            call.reject("READ_SMS permission denied");
        } catch (Exception e) {
            call.reject("Failed to read SMS digest: " + e.getMessage(), e);
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
    }

    @PluginMethod
    public void smsDraft(PluginCall call) {
        final String sanitizedNumber = sanitizePhoneNumber(call.getString("number", ""));
        final String body = call.getString("body", "");
        if (sanitizedNumber.isEmpty()) {
            call.reject("Valid phone number is required");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        // Guardrail: ACTION_SENDTO opens draft only — NEVER silent send
        activity.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + sanitizedNumber));
                intent.putExtra("sms_body", body != null ? body : "");
                activity.startActivity(intent);

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("launched", true);
                res.put("mode", "draft_only");
                res.put("number", sanitizedNumber);
                call.resolve(res);
            } catch (ActivityNotFoundException e) {
                call.reject("No SMS app available on this device");
            } catch (Exception e) {
                call.reject("Failed to open SMS draft: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void dialDraft(PluginCall call) {
        final String sanitizedNumber = sanitizePhoneNumber(call.getString("number", ""));
        if (sanitizedNumber.isEmpty()) {
            call.reject("Valid phone number is required");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        // Guardrail: ACTION_DIAL opens dialer only — NEVER auto-call
        activity.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + sanitizedNumber));
                activity.startActivity(intent);

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("launched", true);
                res.put("mode", "dialer_only");
                res.put("number", sanitizedNumber);
                call.resolve(res);
            } catch (ActivityNotFoundException e) {
                call.reject("No dialer app available on this device");
            } catch (Exception e) {
                call.reject("Failed to open dialer: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void navigate(PluginCall call) {
        final String destination = call.getString("destination", "").trim();
        if (destination.isEmpty()) {
            call.reject("Navigation destination is required");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                Uri geoUri = Uri.parse("geo:0,0?q=" + Uri.encode(destination));
                Intent intent = new Intent(Intent.ACTION_VIEW, geoUri);
                activity.startActivity(intent);

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("launched", true);
                res.put("destination", destination);
                call.resolve(res);
            } catch (ActivityNotFoundException e) {
                call.reject("No maps or navigation app found on this device");
            } catch (Exception e) {
                call.reject("Failed to launch navigation: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void deviceStatus(PluginCall call) {
        Context context = getContext();
        int batteryPct = -1;
        boolean charging = false;

        try {
            IntentFilter filter = new IntentFilter(Intent.ACTION_BATTERY_CHANGED);
            Intent batteryIntent = context.registerReceiver(null, filter);
            if (batteryIntent != null) {
                int level = batteryIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                int scale = batteryIntent.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
                if (level >= 0 && scale > 0) {
                    batteryPct = Math.max(0, Math.min(100, Math.round((level * 100f) / scale)));
                }
                int status = batteryIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                int plugged = batteryIntent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
                charging = status == BatteryManager.BATTERY_STATUS_CHARGING
                    || status == BatteryManager.BATTERY_STATUS_FULL
                    || plugged != 0;
            }
            if (batteryPct < 0) {
                BatteryManager bm = (BatteryManager) context.getSystemService(Context.BATTERY_SERVICE);
                if (bm != null) {
                    int cap = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
                    if (cap >= 0 && cap <= 100) {
                        batteryPct = cap;
                    }
                }
            }
        } catch (Exception ignored) {
            // Keep safe defaults
        }

        String networkType = resolveNetworkType(context);
        int localHour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);

        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("battery", batteryPct >= 0 ? batteryPct : 100);
        res.put("charging", charging);
        res.put("networkType", networkType);
        res.put("localHour", localHour);
        call.resolve(res);
    }

    @PluginMethod
    public void updateWidgetState(PluginCall call) {
        final String petName = call.getString("petName");
        final String stageLabel = call.getString("stageLabel");
        final String statusLine = call.getString("statusLine");
        final String nextTask = call.getString("nextTask");

        Integer streakDays = call.getInt("streakDays");
        if (streakDays == null) {
            Double streakDouble = call.getDouble("streakDays");
            if (streakDouble != null && !streakDouble.isNaN() && !streakDouble.isInfinite()) {
                streakDays = (int) Math.round(streakDouble);
            }
        }
        String accentColor = call.getString("accentColor");
        if (TextUtils.isEmpty(accentColor)) {
            accentColor = call.getString("species");
        }

        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        try {
            MossWidgetProvider.pushUpdate(
                context,
                petName,
                stageLabel,
                statusLine,
                nextTask,
                streakDays,
                accentColor
            );
            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to update widget state: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void openDownloadUrl(PluginCall call) {
        final String rawUrl = call.getString("url", "").trim();
        if (TextUtils.isEmpty(rawUrl)
                || !(rawUrl.startsWith("https://") || rawUrl.startsWith("http://"))) {
            call.reject("Valid http:// or https:// download URL is required");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                Uri uri = Uri.parse(rawUrl);
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(intent);

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("launched", true);
                res.put("url", rawUrl);
                call.resolve(res);
            } catch (ActivityNotFoundException e) {
                call.reject("No browser app found to open download URL");
            } catch (Exception e) {
                call.reject("Failed to open download URL: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void consumeLaunchMode(PluginCall call) {
        String mode = null;
        Activity activity = getActivity();
        if (activity instanceof MainActivity) {
            mode = ((MainActivity) activity).consumePendingLaunchMode();
        }
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("launchMode", mode != null ? mode : "");
        call.resolve(res);
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        String rawTitle = call.getString("title", "Moss \u4E3B\u52A8\u6C47\u62A5");
        String title = rawTitle != null && !rawTitle.trim().isEmpty()
            ? rawTitle.trim()
            : "Moss \u4E3B\u52A8\u6C47\u62A5";
        String rawBody = call.getString("body", "");
        String body = rawBody != null ? rawBody.trim() : "";

        Integer idObj = call.getInt("id");
        int notificationId = idObj != null
            ? idObj
            : (int) (System.currentTimeMillis() & 0x7fffffff);

        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                NotificationChannel channel = new NotificationChannel(
                    WATCH_NOTIFICATION_CHANNEL_ID,
                    WATCH_NOTIFICATION_CHANNEL_NAME,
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
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("shown", false);
            res.put("id", notificationId);
            call.resolve(res);
            return;
        }

        try {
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
                WATCH_NOTIFICATION_CHANNEL_ID
            )
                .setSmallIcon(smallIcon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(contentIntent);

            NotificationManagerCompat.from(context).notify(notificationId, builder.build());

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("shown", true);
            res.put("id", notificationId);
            call.resolve(res);
        } catch (SecurityException se) {
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("shown", false);
            res.put("id", notificationId);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to show notification: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void consumeSharedContent(PluginCall call) {
        JSObject res = new JSObject();
        res.put("ok", true);
        Activity activity = getActivity();
        if (activity instanceof MainActivity) {
            JSONObject pending = ((MainActivity) activity).consumePendingSharedContent();
            if (pending != null) {
                JSObject shared = new JSObject();
                shared.put("text", pending.optString("text", ""));
                String subject = pending.optString("subject", "");
                if (!TextUtils.isEmpty(subject)) {
                    shared.put("subject", subject);
                }
                String url = pending.optString("url", "");
                if (!TextUtils.isEmpty(url)) {
                    shared.put("url", url);
                }
                long receivedAt = pending.optLong("receivedAt", 0L);
                if (receivedAt > 0L) {
                    shared.put("receivedAt", receivedAt);
                }
                res.put("shared", shared);
            } else {
                res.put("shared", JSONObject.NULL);
            }
        } else {
            res.put("shared", JSONObject.NULL);
        }
        call.resolve(res);
    }

    @PluginMethod
    public void checkSystemPermissions(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        JSObject snap = buildPermissionsSnapshot(context);
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("permissions", snap);
        res.put("microphone", snap.optBoolean("microphone", false));
        res.put("notifications", snap.optBoolean("notifications", false));
        res.put("overlay", snap.optBoolean("overlay", false));
        res.put("batteryOptimization", snap.optBoolean("batteryOptimization", false));
        res.put("accessibility", snap.optBoolean("accessibility", false));
        res.put("location", snap.optBoolean("location", false));
        res.put("calendar", snap.optBoolean("calendar", false));
        res.put("contacts", snap.optBoolean("contacts", false));
        res.put("callLog", snap.optBoolean("callLog", false));
        res.put("sms", snap.optBoolean("sms", false));
        res.put("camera", snap.optBoolean("camera", false));
        res.put("writeSettings", snap.optBoolean("writeSettings", false));
        res.put("floatingPetRunning", MossFloatingPetService.isRunning());
        call.resolve(res);
    }

    @PluginMethod
    public void requestAllCorePermissions(PluginCall call) {
        Context context = getContext();
        Activity activity = getActivity();
        if (context == null || activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        List<String> missing = collectMissingCorePermissions(context, true);
        if (missing.isEmpty()) {
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("requested", false);
            res.put("permissions", buildPermissionsSnapshot(context));
            res.put("floatingPetRunning", MossFloatingPetService.isRunning());
            call.resolve(res);
            return;
        }

        markPermissionsRequested(context, missing);

        PluginCall superseded = null;
        synchronized (PENDING_PERM_LOCK) {
            superseded = pendingAllPermissionsCall;
            pendingAllPermissionsCall = call;
        }
        if (superseded != null) {
            JSObject prev = new JSObject();
            prev.put("ok", true);
            prev.put("requested", true);
            prev.put("permissions", buildPermissionsSnapshot(context));
            prev.put("floatingPetRunning", MossFloatingPetService.isRunning());
            superseded.resolve(prev);
        }

        final String[] permArray = missing.toArray(new String[0]);
        activity.runOnUiThread(() -> {
            try {
                ActivityCompat.requestPermissions(activity, permArray, REQ_ALL_CORE_PERMISSIONS);
            } catch (Exception e) {
                synchronized (PENDING_PERM_LOCK) {
                    if (pendingAllPermissionsCall == call) {
                        pendingAllPermissionsCall = null;
                    }
                }
                call.reject("Failed to request permissions: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void requestSinglePermission(PluginCall call) {
        Context context = getContext();
        Activity activity = getActivity();
        if (context == null || activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        String rawPerm = call.getString("permission", "");
        final String permissionKey = normalizePermissionKey(rawPerm);
        final boolean openSettingsIfDenied = Boolean.TRUE.equals(call.getBoolean("openSettingsIfDenied", false));

        if (TextUtils.isEmpty(permissionKey)) {
            call.reject("Unsupported permission key: " + rawPerm);
            return;
        }

        if ("overlay".equals(permissionKey)) {
            boolean alreadyGranted = MossFloatingPetService.canDrawOverlays(context);
            if (alreadyGranted) {
                resolveSinglePermissionResult(call, context, "overlay", true, false);
                return;
            }
            activity.runOnUiThread(() -> {
                boolean opened = launchOverlayPermissionSettings(activity);
                resolveSinglePermissionResult(call, context, "overlay", false, opened);
            });
            return;
        }

        if ("batteryOptimization".equals(permissionKey)) {
            boolean alreadyGranted = isIgnoringBatteryOptimizations(context);
            if (alreadyGranted) {
                resolveSinglePermissionResult(call, context, "batteryOptimization", true, false);
                return;
            }
            activity.runOnUiThread(() -> {
                boolean opened = launchBatteryOptimizationSettings(activity);
                resolveSinglePermissionResult(call, context, "batteryOptimization", false, opened);
            });
            return;
        }

        if ("accessibility".equals(permissionKey)) {
            boolean alreadyGranted = MossAccessibilityService.isServiceConnected();
            if (alreadyGranted) {
                resolveSinglePermissionResult(call, context, "accessibility", true, false);
                return;
            }
            activity.runOnUiThread(() -> {
                boolean opened = launchAccessibilitySettings(activity);
                resolveSinglePermissionResult(call, context, "accessibility", false, opened);
            });
            return;
        }

        if ("writeSettings".equals(permissionKey)) {
            boolean alreadyGranted = canWriteSystemSettings(context);
            if (alreadyGranted) {
                resolveSinglePermissionResult(call, context, "writeSettings", true, false);
                return;
            }
            activity.runOnUiThread(() -> {
                boolean opened = launchWriteSettingsPermission(activity);
                resolveSinglePermissionResult(call, context, "writeSettings", false, opened);
            });
            return;
        }

        String[] requiredPerms = resolveRuntimePermissionsForKey(permissionKey);
        if (requiredPerms == null) {
            call.reject("Unsupported permission key: " + rawPerm);
            return;
        }

        // e.g. notifications on Android < 13 requires no runtime permission dialog
        if (requiredPerms.length == 0) {
            boolean enabled = isPermissionKeyGranted(context, permissionKey);
            if (enabled) {
                resolveSinglePermissionResult(call, context, permissionKey, true, false);
                return;
            }
            activity.runOnUiThread(() -> {
                boolean opened = launchNotificationSettings(activity);
                resolveSinglePermissionResult(call, context, permissionKey, false, opened);
            });
            return;
        }

        List<String> missing = new ArrayList<>();
        for (String p : requiredPerms) {
            if (ContextCompat.checkSelfPermission(context, p) != PackageManager.PERMISSION_GRANTED) {
                missing.add(p);
            }
        }

        if (missing.isEmpty()) {
            resolveSinglePermissionResult(call, context, permissionKey, true, false);
            return;
        }

        boolean askedBefore = wasPermissionKeyAsked(context, permissionKey);
        boolean canShowRationale = shouldShowAnyRationale(activity, missing);
        if (askedBefore && !canShowRationale) {
            // Permanently denied ("Don't ask again"): jump directly to App Details Settings so user is never stuck
            activity.runOnUiThread(() -> {
                boolean opened = launchAppDetailsSettings(activity);
                resolveSinglePermissionResult(call, context, permissionKey, false, opened);
            });
            return;
        }

        markPermissionKeyAsked(context, permissionKey);

        final String[] missingArr = missing.toArray(new String[0]);
        PluginCall superseded = null;
        String supersededKey = null;
        synchronized (PENDING_PERM_LOCK) {
            superseded = pendingSinglePermissionCall;
            supersededKey = pendingSinglePermissionKey;
            pendingSinglePermissionCall = call;
            pendingSinglePermissionKey = permissionKey;
            pendingSingleOpenSettingsIfDenied = openSettingsIfDenied;
            pendingSinglePermissionStrings = missingArr;
        }
        if (superseded != null) {
            resolveSinglePermissionResult(
                superseded,
                context,
                supersededKey != null ? supersededKey : "",
                isPermissionKeyGranted(context, supersededKey),
                false
            );
        }

        activity.runOnUiThread(() -> {
            try {
                ActivityCompat.requestPermissions(activity, missingArr, REQ_SINGLE_PERMISSION);
            } catch (Exception e) {
                synchronized (PENDING_PERM_LOCK) {
                    if (pendingSinglePermissionCall == call) {
                        pendingSinglePermissionCall = null;
                        pendingSinglePermissionKey = null;
                        pendingSingleOpenSettingsIfDenied = false;
                        pendingSinglePermissionStrings = null;
                    }
                }
                call.reject("Failed to request permission: " + e.getMessage(), e);
            }
        });
    }

    private static void resolveSinglePermissionResult(
        PluginCall call,
        Context context,
        String permissionKey,
        boolean granted,
        boolean openedSettings
    ) {
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("permission", permissionKey != null ? permissionKey : "");
        res.put("granted", granted);
        res.put("openedSettings", openedSettings);
        res.put("permissions", buildPermissionsSnapshot(context));
        res.put("floatingPetRunning", MossFloatingPetService.isRunning());
        call.resolve(res);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            boolean opened = launchAppDetailsSettings(activity);
            JSObject res = new JSObject();
            res.put("ok", opened);
            res.put("opened", opened);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void startFloatingPet(PluginCall call) {
        Context context = getContext();
        Activity activity = getActivity();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        if (!MossFloatingPetService.canDrawOverlays(context)) {
            if (activity != null) {
                activity.runOnUiThread(() -> launchOverlayPermissionSettings(activity));
            }
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("running", false);
            res.put("needsOverlayPermission", true);
            call.resolve(res);
            return;
        }

        try {
            Intent serviceIntent = buildFloatingPetConfigIntent(
                context,
                MossFloatingPetService.ACTION_START_OR_UPDATE,
                call,
                true
            );
            context.startService(serviceIntent);

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("running", true);
            res.put("needsOverlayPermission", false);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to start floating pet: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void updateFloatingPetConfig(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        try {
            persistFloatingPetConfigFromCall(context, call);

            boolean isRunning = MossFloatingPetService.isRunning();
            if (isRunning && MossFloatingPetService.canDrawOverlays(context)) {
                Intent updateIntent = buildFloatingPetConfigIntent(
                    context,
                    MossFloatingPetService.ACTION_UPDATE_CONFIG,
                    call,
                    false
                );
                context.startService(updateIntent);
            }

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("running", isRunning);
            putConfigFields(res, MossFloatingPetService.readConfigSnapshot(context));
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to update floating pet config: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void getFloatingPetConfig(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        JSONObject snapshot = MossFloatingPetService.readConfigSnapshot(context);
        JSObject res = new JSObject();
        res.put("ok", true);
        putConfigFields(res, snapshot);
        call.resolve(res);
    }

    @PluginMethod
    public void syncDeviceId(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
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

    @PluginMethod
    public void consumePendingDesktopUiCommands(PluginCall call) {
        JSObject res = new JSObject();
        res.put("ok", true);

        String rawJson = null;
        Activity activity = getActivity();
        if (activity instanceof MainActivity) {
            rawJson = ((MainActivity) activity).consumePendingDesktopUiCommands();
        }

        JSArray commands = new JSArray();
        if (!TextUtils.isEmpty(rawJson)) {
            try {
                JSONArray parsed = new JSONArray(rawJson);
                for (int i = 0; i < parsed.length(); i++) {
                    Object item = parsed.opt(i);
                    if (item != null) {
                        commands.put(item);
                    }
                }
            } catch (Exception ignored) {
                // Keep empty array if malformed
            }
        }

        res.put("hasCommands", commands.length() > 0);
        res.put("commands", commands);
        res.put("rawJson", !TextUtils.isEmpty(rawJson) ? rawJson : "");
        call.resolve(res);
    }

    @PluginMethod
    public void syncNativeSchedules(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        try {
            SharedPreferences prefs = context.getSharedPreferences(
                MossScheduleAlarmReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            SharedPreferences.Editor editor = prefs.edit();

            JSObject rawData = call.getData();
            if (rawData != null && rawData.has("bailianApiKey")) {
                String apiKey = call.getString("bailianApiKey", "");
                editor.putString(
                    MossScheduleAlarmReceiver.KEY_BAILIAN_KEY,
                    apiKey != null ? apiKey.trim() : ""
                );
            }
            if (rawData != null && rawData.has("voice")) {
                String voice = call.getString("voice", "");
                if (!TextUtils.isEmpty(voice)) {
                    editor.putString(MossScheduleAlarmReceiver.KEY_TTS_VOICE, voice.trim());
                }
            }
            if (rawData != null && rawData.has("voiceOutput")) {
                Boolean voiceOutput = call.getBoolean("voiceOutput");
                if (voiceOutput != null) {
                    editor.putBoolean(MossScheduleAlarmReceiver.KEY_VOICE_OUTPUT, voiceOutput);
                }
            }

            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);

            int pendingCancelFlags = PendingIntent.FLAG_NO_CREATE;
            int pendingCreateFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                pendingCancelFlags |= PendingIntent.FLAG_IMMUTABLE;
                pendingCreateFlags |= PendingIntent.FLAG_IMMUTABLE;
            }

            // 1. Cancel all previously registered native schedule PendingIntents
            if (am != null) {
                String prevIdsRaw = prefs.getString(MossScheduleAlarmReceiver.KEY_REGISTERED_IDS, "[]");
                try {
                    JSONArray prevIds = new JSONArray(prevIdsRaw != null ? prevIdsRaw : "[]");
                    for (int i = 0; i < prevIds.length(); i++) {
                        String prevId = prevIds.optString(i, "").trim();
                        if (TextUtils.isEmpty(prevId)) {
                            continue;
                        }
                        int reqCode = MossScheduleAlarmReceiver.computeRequestCode(prevId);
                        Intent cancelIntent = new Intent(context, MossScheduleAlarmReceiver.class);
                        cancelIntent.setAction(MossScheduleAlarmReceiver.ACTION_SCHEDULE_ALARM);
                        PendingIntent existingPi = PendingIntent.getBroadcast(
                            context,
                            reqCode,
                            cancelIntent,
                            pendingCancelFlags
                        );
                        if (existingPi != null) {
                            am.cancel(existingPi);
                            existingPi.cancel();
                        }
                    }
                } catch (Throwable ignored) {
                    // Continue scheduling new alarms cleanly
                }
            }

            // 2. Register active upcoming schedules via AlarmManager
            JSArray schedules = call.getArray("schedules");
            JSONArray registeredIds = new JSONArray();
            int scheduledCount = 0;
            long now = System.currentTimeMillis();

            if (am != null && schedules != null) {
                for (int i = 0; i < schedules.length(); i++) {
                    JSONObject item = schedules.optJSONObject(i);
                    if (item == null) {
                        continue;
                    }
                    String id = item.optString("id", "").trim();
                    boolean active = item.optBoolean("active", false);
                    if (TextUtils.isEmpty(id) || !active || item.isNull("nextRunAt")) {
                        continue;
                    }
                    long nextRunAt = item.optLong("nextRunAt", 0L);
                    if (nextRunAt <= now - 5000L) {
                        continue;
                    }

                    String title = item.optString("title", "").trim();
                    String message = item.optString("message", "").trim();
                    if (TextUtils.isEmpty(message)) {
                        message = title;
                    }
                    if (TextUtils.isEmpty(message)) {
                        continue;
                    }

                    long triggerAt = Math.max(now + 1000L, nextRunAt);
                    int reqCode = MossScheduleAlarmReceiver.computeRequestCode(id);

                    Intent alarmIntent = new Intent(context, MossScheduleAlarmReceiver.class);
                    alarmIntent.setAction(MossScheduleAlarmReceiver.ACTION_SCHEDULE_ALARM);
                    alarmIntent.putExtra(MossScheduleAlarmReceiver.EXTRA_SCHEDULE_ID, id);
                    alarmIntent.putExtra(MossScheduleAlarmReceiver.EXTRA_TITLE, title);
                    alarmIntent.putExtra(MossScheduleAlarmReceiver.EXTRA_MESSAGE, message);
                    alarmIntent.putExtra(MossScheduleAlarmReceiver.EXTRA_NEXT_RUN_AT, nextRunAt);

                    PendingIntent pi = PendingIntent.getBroadcast(
                        context,
                        reqCode,
                        alarmIntent,
                        pendingCreateFlags
                    );

                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                            if (am.canScheduleExactAlarms()) {
                                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                            } else {
                                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                            }
                        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                        } else {
                            am.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                        }
                        registeredIds.put(id);
                        scheduledCount++;
                    } catch (SecurityException se) {
                        // Fallback to inexact idle-allowed alarm if exact alarm permission is revoked
                        try {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                            } else {
                                am.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                            }
                            registeredIds.put(id);
                            scheduledCount++;
                        } catch (Throwable ignoredFallback) {
                            // Skip un-schedulable entry safely
                        }
                    }
                }
            }

            editor.putString(MossScheduleAlarmReceiver.KEY_REGISTERED_IDS, registeredIds.toString());
            editor.apply();

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("scheduledCount", scheduledCount);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to sync native schedules: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void consumeFiredNativeSchedules(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        try {
            JSONArray rawFired = MossScheduleAlarmReceiver.consumeFiredEvents(context);
            JSArray firedArr = new JSArray();
            for (int i = 0; i < rawFired.length(); i++) {
                JSONObject item = rawFired.optJSONObject(i);
                if (item == null) {
                    continue;
                }
                JSObject jsItem = new JSObject();
                jsItem.put("id", item.optString("id", ""));
                jsItem.put("title", item.optString("title", ""));
                jsItem.put("message", item.optString("message", ""));
                jsItem.put("firedAt", item.optLong("firedAt", 0L));
                firedArr.put(jsItem);
            }
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("fired", firedArr);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to consume fired native schedules: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void stopFloatingPetSpeech(PluginCall call) {
        try {
            MossFloatingPetService.stopActiveSpeech();
            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to stop floating pet speech: " + e.getMessage(), e);
        }
    }

    private Intent buildFloatingPetConfigIntent(
        Context context,
        String action,
        PluginCall call,
        boolean applyDefaults
    ) {
        Intent serviceIntent = new Intent(context, MossFloatingPetService.class);
        serviceIntent.setAction(action);

        String petName = call.getString("petName");
        if (!TextUtils.isEmpty(petName)) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_PET_NAME, petName.trim());
        } else if (applyDefaults) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_PET_NAME, MossFloatingPetService.DEFAULT_PET_NAME);
        }

        String species = call.getString("species");
        if (!TextUtils.isEmpty(species)) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_SPECIES, species.trim());
        } else if (applyDefaults) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_SPECIES, MossFloatingPetService.SPECIES_POOP_COOL);
        }

        Integer stageLevelObj = call.getInt("stageLevel");
        if (stageLevelObj == null) {
            Double d = call.getDouble("stageLevel");
            if (d != null && !d.isNaN() && !d.isInfinite()) {
                stageLevelObj = (int) Math.round(d);
            }
        }
        if (stageLevelObj != null) {
            serviceIntent.putExtra(
                MossFloatingPetService.EXTRA_STAGE_LEVEL,
                Math.max(1, Math.min(99, stageLevelObj))
            );
        } else if (applyDefaults) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_STAGE_LEVEL, 1);
        }

        String stageLabel = call.getString("stageLabel");
        if (!TextUtils.isEmpty(stageLabel)) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_STAGE_LABEL, stageLabel.trim());
        }

        String uiTheme = call.getString("uiTheme");
        if (!TextUtils.isEmpty(uiTheme)) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_UI_THEME, uiTheme.trim());
        }

        String voiceInputMode = call.getString("voiceInputMode");
        if (!TextUtils.isEmpty(voiceInputMode)) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_VOICE_INPUT_MODE, voiceInputMode.trim());
        }

        if (call.getData() != null && call.getData().has("wakeWordEnabled")) {
            Boolean wakeEnabled = call.getBoolean("wakeWordEnabled");
            if (wakeEnabled != null) {
                serviceIntent.putExtra(MossFloatingPetService.EXTRA_WAKE_WORD_ENABLED, wakeEnabled);
            }
        }

        String cardOpenMode = call.getString("cardOpenMode");
        if (!TextUtils.isEmpty(cardOpenMode)) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_CARD_OPEN_MODE, cardOpenMode.trim());
        }

        String serverUrl = call.getString("serverUrl");
        if (!TextUtils.isEmpty(serverUrl)) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_SERVER_URL, serverUrl.trim());
        }

        if (call.getData() != null && call.getData().has("accessToken")) {
            String accessToken = call.getString("accessToken", "");
            serviceIntent.putExtra(
                MossFloatingPetService.EXTRA_ACCESS_TOKEN,
                accessToken != null ? accessToken.trim() : ""
            );
        }

        String deviceId = call.getString("deviceId");
        if (!TextUtils.isEmpty(deviceId)) {
            serviceIntent.putExtra(MossFloatingPetService.EXTRA_DEVICE_ID, deviceId.trim());
        }

        return serviceIntent;
    }

    private void persistFloatingPetConfigFromCall(Context context, PluginCall call) {
        Integer stageLevelObj = call.getInt("stageLevel");
        if (stageLevelObj == null) {
            Double d = call.getDouble("stageLevel");
            if (d != null && !d.isNaN() && !d.isInfinite()) {
                stageLevelObj = (int) Math.round(d);
            }
        }
        Boolean wakeWordEnabled = (call.getData() != null && call.getData().has("wakeWordEnabled"))
            ? call.getBoolean("wakeWordEnabled")
            : null;
        String accessToken = (call.getData() != null && call.getData().has("accessToken"))
            ? call.getString("accessToken", "")
            : null;

        MossFloatingPetService.saveConfigPartial(
            context,
            call.getString("petName"),
            call.getString("species"),
            stageLevelObj,
            call.getString("uiTheme"),
            call.getString("voiceInputMode"),
            wakeWordEnabled,
            call.getString("cardOpenMode"),
            call.getString("serverUrl"),
            accessToken,
            call.getString("deviceId")
        );
    }

    private static void putConfigFields(JSObject target, JSONObject snapshot) {
        if (target == null || snapshot == null) {
            return;
        }
        target.put("petName", snapshot.optString("petName", MossFloatingPetService.DEFAULT_PET_NAME));
        target.put("species", snapshot.optString("species", MossFloatingPetService.SPECIES_POOP_COOL));
        target.put("stageLevel", snapshot.optInt("stageLevel", 1));
        target.put("uiTheme", snapshot.optString("uiTheme", MossFloatingPetService.THEME_CREAM));
        target.put("voiceInputMode", snapshot.optString("voiceInputMode", MossFloatingPetService.VOICE_MODE_AUTO));
        target.put("wakeWordEnabled", snapshot.optBoolean("wakeWordEnabled", true));
        target.put("cardOpenMode", snapshot.optString("cardOpenMode", MossFloatingPetService.CARD_MODE_ASK));
        target.put("serverUrl", snapshot.optString("serverUrl", MossFloatingPetService.DEFAULT_SERVER_URL));
        target.put("deviceId", snapshot.optString("deviceId", ""));
        target.put("hasAccessToken", snapshot.optBoolean("hasAccessToken", false));
        target.put("running", snapshot.optBoolean("running", MossFloatingPetService.isRunning()));
    }

    @PluginMethod
    public void stopFloatingPet(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        try {
            Intent stopIntent = new Intent(context, MossFloatingPetService.class);
            context.stopService(stopIntent);
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("running", false);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to stop floating pet: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void contactsSearch(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
                != PackageManager.PERMISSION_GRANTED) {
            JSObject denied = new JSObject();
            denied.put("ok", false);
            denied.put("code", "PERMISSION_DENIED");
            denied.put("error", "尚未授予通讯录读取权限，请在设置→手机权限中开启");
            call.resolve(denied);
            return;
        }

        String rawQuery = call.getString("query", "");
        String query = rawQuery != null ? rawQuery.trim() : "";
        Integer limitArg = call.getInt("limit");
        int defaultLimit = query.isEmpty() ? 12 : 10;
        int limit = Math.max(1, Math.min(20, limitArg != null ? limitArg : defaultLimit));

        String[] projection = new String[]{
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
            ContactsContract.CommonDataKinds.Phone.NORMALIZED_NUMBER
        };

        String selection = null;
        String[] selectionArgs = null;
        if (!query.isEmpty()) {
            selection = ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ? OR "
                + ContactsContract.CommonDataKinds.Phone.NUMBER + " LIKE ?";
            String like = "%" + query + "%";
            selectionArgs = new String[]{ like, like };
        }

        JSArray items = new JSArray();
        Set<String> seenNormalized = new HashSet<>();
        Cursor cursor = null;
        try {
            cursor = context.getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                projection,
                selection,
                selectionArgs,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
            );

            if (cursor != null) {
                int idxName = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int idxNumber = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                int idxNorm = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NORMALIZED_NUMBER);

                while (cursor.moveToNext() && items.length() < limit) {
                    String name = idxName >= 0 ? cursor.getString(idxName) : "";
                    String phone = idxNumber >= 0 ? cursor.getString(idxNumber) : "";
                    String normalized = idxNorm >= 0 ? cursor.getString(idxNorm) : "";

                    String cleanPhone = phone != null ? phone.trim() : "";
                    if (cleanPhone.isEmpty()) {
                        continue;
                    }

                    String dedupKey = !TextUtils.isEmpty(normalized)
                        ? normalized.trim()
                        : cleanPhone.replaceAll("[\\s\\-()]", "");
                    if (dedupKey.isEmpty() || !seenNormalized.add(dedupKey)) {
                        continue;
                    }

                    JSObject item = new JSObject();
                    item.put("name", name != null ? name.trim() : "");
                    item.put("phone", cleanPhone);
                    items.put(item);
                }
            }

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("count", items.length());
            res.put("items", items);
            call.resolve(res);
        } catch (SecurityException se) {
            JSObject denied = new JSObject();
            denied.put("ok", false);
            denied.put("code", "PERMISSION_DENIED");
            denied.put("error", "尚未授予通讯录读取权限，请在设置→手机权限中开启");
            call.resolve(denied);
        } catch (Exception e) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("code", "CONTACTS_ERROR");
            err.put("error", "读取通讯录失败：" + e.getMessage());
            call.resolve(err);
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
    }

    @PluginMethod
    public void callLogRead(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG)
                != PackageManager.PERMISSION_GRANTED) {
            JSObject denied = new JSObject();
            denied.put("ok", false);
            denied.put("code", "PERMISSION_DENIED");
            denied.put("error", "尚未授予通话记录读取权限，请在设置→手机权限中开启");
            call.resolve(denied);
            return;
        }

        Integer limitObj = call.getInt("limit", 10);
        int limit = Math.max(1, Math.min(25, limitObj != null ? limitObj : 10));

        String[] projection = new String[]{
            CallLog.Calls.CACHED_NAME,
            CallLog.Calls.NUMBER,
            CallLog.Calls.TYPE,
            CallLog.Calls.DURATION,
            CallLog.Calls.DATE
        };

        JSArray items = new JSArray();
        Cursor cursor = null;
        try {
            cursor = context.getContentResolver().query(
                CallLog.Calls.CONTENT_URI,
                projection,
                null,
                null,
                CallLog.Calls.DATE + " DESC"
            );

            if (cursor != null) {
                int idxName = cursor.getColumnIndex(CallLog.Calls.CACHED_NAME);
                int idxNumber = cursor.getColumnIndex(CallLog.Calls.NUMBER);
                int idxType = cursor.getColumnIndex(CallLog.Calls.TYPE);
                int idxDuration = cursor.getColumnIndex(CallLog.Calls.DURATION);
                int idxDate = cursor.getColumnIndex(CallLog.Calls.DATE);

                while (cursor.moveToNext() && items.length() < limit) {
                    String name = idxName >= 0 ? cursor.getString(idxName) : "";
                    String number = idxNumber >= 0 ? cursor.getString(idxNumber) : "";
                    int callType = idxType >= 0 ? cursor.getInt(idxType) : 0;
                    long durationSec = idxDuration >= 0 ? cursor.getLong(idxDuration) : 0L;
                    long dateMs = idxDate >= 0 ? cursor.getLong(idxDate) : 0L;

                    JSObject item = new JSObject();
                    item.put("name", name != null ? name.trim() : "");
                    item.put("number", number != null ? number.trim() : "");
                    item.put("type", mapCallLogTypeLabel(callType));
                    item.put("durationSec", durationSec);
                    item.put("dateMs", dateMs);
                    items.put(item);
                }
            }

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("count", items.length());
            res.put("items", items);
            call.resolve(res);
        } catch (SecurityException se) {
            JSObject denied = new JSObject();
            denied.put("ok", false);
            denied.put("code", "PERMISSION_DENIED");
            denied.put("error", "尚未授予通话记录读取权限，请在设置→手机权限中开启");
            call.resolve(denied);
        } catch (Exception e) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("code", "CALL_LOG_ERROR");
            err.put("error", "读取通话记录失败：" + e.getMessage());
            call.resolve(err);
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
    }

    private static String mapCallLogTypeLabel(int callType) {
        if (callType == CallLog.Calls.INCOMING_TYPE) {
            return "来电";
        }
        if (callType == CallLog.Calls.OUTGOING_TYPE) {
            return "去电";
        }
        if (callType == CallLog.Calls.MISSED_TYPE) {
            return "未接";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                && callType == CallLog.Calls.REJECTED_TYPE) {
            return "已拒接";
        }
        return "通话";
    }

    @PluginMethod
    public void getLocation(PluginCall call) {
        final Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        boolean hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) {
            JSObject denied = new JSObject();
            denied.put("ok", false);
            denied.put("code", "PERMISSION_DENIED");
            denied.put("error", "尚未授予位置权限，请在设置→手机权限中开启");
            call.resolve(denied);
            return;
        }

        final Context appCtx = context.getApplicationContext() != null ? context.getApplicationContext() : context;
        BRIDGE_IO_EXECUTOR.execute(() -> {
            try {
                LocationManager lm = (LocationManager) appCtx.getSystemService(Context.LOCATION_SERVICE);
                if (lm == null) {
                    JSObject err = new JSObject();
                    err.put("ok", false);
                    err.put("code", "LOCATION_UNAVAILABLE");
                    err.put("error", "系统定位服务不可用");
                    call.resolve(err);
                    return;
                }

                String[] providers = new String[]{
                    LocationManager.GPS_PROVIDER,
                    LocationManager.NETWORK_PROVIDER,
                    LocationManager.PASSIVE_PROVIDER
                };

                Location best = null;
                for (String provider : providers) {
                    try {
                        Location candidate = lm.getLastKnownLocation(provider);
                        if (candidate == null) {
                            continue;
                        }
                        if (best == null || candidate.getTime() > best.getTime()) {
                            best = candidate;
                        } else if (candidate.getTime() == best.getTime()
                                && candidate.hasAccuracy()
                                && (!best.hasAccuracy() || candidate.getAccuracy() < best.getAccuracy())) {
                            best = candidate;
                        }
                    } catch (SecurityException | IllegalArgumentException ignored) {
                        // Provider unavailable or requires fine permission
                    }
                }

                if (best == null) {
                    JSObject err = new JSObject();
                    err.put("ok", false);
                    err.put("code", "LOCATION_UNAVAILABLE");
                    err.put("error", "暂时无法获取手机定位，请确认系统定位开关已开启");
                    call.resolve(err);
                    return;
                }

                double lat = best.getLatitude();
                double lng = best.getLongitude();
                int accuracyMeters = best.hasAccuracy() ? Math.round(best.getAccuracy()) : -1;

                String[] geo = reverseGeocodeSafe(appCtx, lat, lng);
                String province = geo[0];
                String city = geo[1];
                String district = geo[2];
                String address = geo[3];

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("lat", lat);
                res.put("lng", lng);
                res.put("city", city);
                res.put("district", district);
                res.put("province", province);
                res.put("address", address);
                res.put("accuracyMeters", accuracyMeters);
                call.resolve(res);
            } catch (SecurityException se) {
                JSObject denied = new JSObject();
                denied.put("ok", false);
                denied.put("code", "PERMISSION_DENIED");
                denied.put("error", "尚未授予位置权限，请在设置→手机权限中开启");
                call.resolve(denied);
            } catch (Exception e) {
                JSObject err = new JSObject();
                err.put("ok", false);
                err.put("code", "LOCATION_ERROR");
                err.put("error", "获取定位失败：" + e.getMessage());
                call.resolve(err);
            }
        });
    }

    @SuppressWarnings("deprecation")
    private static String[] reverseGeocodeSafe(Context context, double lat, double lng) {
        String province = "";
        String city = "";
        String district = "";
        String address = "";
        try {
            if (Geocoder.isPresent()) {
                Geocoder geocoder = new Geocoder(context, Locale.CHINA);
                List<Address> addresses = geocoder.getFromLocation(lat, lng, 1);
                if (addresses != null && !addresses.isEmpty()) {
                    Address first = addresses.get(0);
                    if (first != null) {
                        province = first.getAdminArea() != null ? first.getAdminArea().trim() : "";
                        city = first.getLocality() != null ? first.getLocality().trim() : "";
                        if (city.isEmpty() && !province.isEmpty()) {
                            city = province;
                        }
                        district = first.getSubLocality() != null ? first.getSubLocality().trim() : "";
                        String line = first.getMaxAddressLineIndex() >= 0 ? first.getAddressLine(0) : null;
                        if (!TextUtils.isEmpty(line)) {
                            address = line.trim();
                        } else {
                            StringBuilder sb = new StringBuilder();
                            if (!province.isEmpty()) sb.append(province);
                            if (!city.isEmpty() && !city.equals(province)) sb.append(city);
                            if (!district.isEmpty()) sb.append(district);
                            if (first.getThoroughfare() != null) sb.append(first.getThoroughfare().trim());
                            if (first.getFeatureName() != null) sb.append(first.getFeatureName().trim());
                            address = sb.toString().trim();
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            // Geocoder can fail offline or on devices without Play/network geocoder backend
        }
        return new String[]{ province, city, district, address };
    }

    @PluginMethod
    public void clipboardRead(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null) {
                    JSObject err = new JSObject();
                    err.put("ok", false);
                    err.put("code", "CLIPBOARD_UNAVAILABLE");
                    err.put("error", "系统剪贴板服务不可用");
                    call.resolve(err);
                    return;
                }

                String text = "";
                if (cm.hasPrimaryClip()) {
                    ClipData clip = cm.getPrimaryClip();
                    if (clip != null && clip.getItemCount() > 0) {
                        CharSequence cs = clip.getItemAt(0).coerceToText(activity);
                        if (cs != null) {
                            text = cs.toString();
                        }
                    }
                }

                if (text.length() > MAX_CLIPBOARD_READ_LEN) {
                    text = text.substring(0, MAX_CLIPBOARD_READ_LEN);
                }

                // SECURITY REDLINE: block short OTP / sensitive password snippets in clipboard
                if (text.length() < 120 && SENSITIVE_OTP_PATTERN.matcher(text).find()) {
                    JSObject blocked = new JSObject();
                    blocked.put("ok", false);
                    blocked.put("code", "SAFETY_REDLINE_BLOCKED");
                    blocked.put("error", "剪贴板疑似包含验证码/敏感密码，已自动隐私拦截");
                    call.resolve(blocked);
                    return;
                }

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("text", text);
                call.resolve(res);
            } catch (Exception e) {
                JSObject err = new JSObject();
                err.put("ok", false);
                err.put("code", "CLIPBOARD_ERROR");
                err.put("error", "读取剪贴板失败：" + e.getMessage());
                call.resolve(err);
            }
        });
    }

    @PluginMethod
    public void clipboardWrite(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        final String rawText = call.getString("text", "");
        final String text = rawText != null ? rawText : "";

        activity.runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null) {
                    JSObject err = new JSObject();
                    err.put("ok", false);
                    err.put("code", "CLIPBOARD_UNAVAILABLE");
                    err.put("error", "系统剪贴板服务不可用");
                    call.resolve(err);
                    return;
                }

                ClipData clip = ClipData.newPlainText("Voo", text);
                cm.setPrimaryClip(clip);

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("copiedLength", text.length());
                call.resolve(res);
            } catch (Exception e) {
                JSObject err = new JSObject();
                err.put("ok", false);
                err.put("code", "CLIPBOARD_ERROR");
                err.put("error", "写入剪贴板失败：" + e.getMessage());
                call.resolve(err);
            }
        });
    }

    @PluginMethod
    public void systemControl(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        String rawAction = call.getString("action", "");
        String action = rawAction != null ? rawAction.trim().toLowerCase(Locale.US) : "";
        Integer value = call.getInt("value");
        if (value == null) {
            Double valDouble = call.getDouble("value");
            if (valDouble != null && !valDouble.isNaN() && !valDouble.isInfinite()) {
                value = (int) Math.round(valDouble);
            }
        }

        if ("flashlight_on".equals(action) || "flashlight_off".equals(action)) {
            boolean turnOn = "flashlight_on".equals(action);
            handleFlashlightControl(call, context, action, turnOn);
            return;
        }

        if ("volume_up".equals(action)
                || "volume_down".equals(action)
                || "volume_set".equals(action)
                || "mute".equals(action)
                || "unmute".equals(action)) {
            handleAudioControl(call, context, action, value);
            return;
        }

        if ("brightness_set".equals(action)) {
            handleBrightnessControl(call, context, action, value);
            return;
        }

        JSObject err = new JSObject();
        err.put("ok", false);
        err.put("code", "UNSUPPORTED_ACTION");
        err.put("error", "不支持的系统控制操作：" + action);
        call.resolve(err);
    }

    private static void handleFlashlightControl(
        PluginCall call,
        Context context,
        String action,
        boolean turnOn
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("code", "UNSUPPORTED_API");
            err.put("error", "当前系统版本不支持原生手电筒控制");
            call.resolve(err);
            return;
        }
        try {
            CameraManager cm = (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
            if (cm == null) {
                JSObject err = new JSObject();
                err.put("ok", false);
                err.put("code", "CAMERA_UNAVAILABLE");
                err.put("error", "系统相机/闪光灯服务不可用");
                call.resolve(err);
                return;
            }
            String targetCameraId = null;
            String fallbackCameraId = null;
            for (String cameraId : cm.getCameraIdList()) {
                CameraCharacteristics chars = cm.getCameraCharacteristics(cameraId);
                Boolean hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                if (!Boolean.TRUE.equals(hasFlash)) {
                    continue;
                }
                if (fallbackCameraId == null) {
                    fallbackCameraId = cameraId;
                }
                Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                    targetCameraId = cameraId;
                    break;
                }
            }
            if (targetCameraId == null) {
                targetCameraId = fallbackCameraId;
            }
            if (targetCameraId == null) {
                JSObject err = new JSObject();
                err.put("ok", false);
                err.put("code", "NO_FLASHLIGHT");
                err.put("error", "未检测到可用的设备闪光灯");
                call.resolve(err);
                return;
            }

            cm.setTorchMode(targetCameraId, turnOn);
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("action", action);
            res.put("enabled", turnOn);
            call.resolve(res);
        } catch (Exception e) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("code", "FLASHLIGHT_ERROR");
            err.put("error", "手电筒控制失败：" + e.getMessage());
            call.resolve(err);
        }
    }

    @SuppressWarnings("deprecation")
    private static void handleAudioControl(
        PluginCall call,
        Context context,
        String action,
        Integer value
    ) {
        try {
            AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) {
                JSObject err = new JSObject();
                err.put("ok", false);
                err.put("code", "AUDIO_UNAVAILABLE");
                err.put("error", "系统音频服务不可用");
                call.resolve(err);
                return;
            }

            int maxVol = Math.max(1, am.getStreamMaxVolume(AudioManager.STREAM_MUSIC));

            if ("volume_up".equals(action)) {
                am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
                int cur = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("action", action);
                res.put("streamVolume", cur);
                res.put("maxVolume", maxVol);
                res.put("volumePercent", Math.round((cur * 100f) / maxVol));
                call.resolve(res);
                return;
            }

            if ("volume_down".equals(action)) {
                am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
                int cur = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("action", action);
                res.put("streamVolume", cur);
                res.put("maxVolume", maxVol);
                res.put("volumePercent", Math.round((cur * 100f) / maxVol));
                call.resolve(res);
                return;
            }

            if ("volume_set".equals(action)) {
                if (value == null) {
                    JSObject err = new JSObject();
                    err.put("ok", false);
                    err.put("code", "INVALID_ARG");
                    err.put("error", "请提供 0-100 的音量数值");
                    call.resolve(err);
                    return;
                }
                int clamped = Math.max(0, Math.min(100, value));
                int target = Math.max(0, Math.min(maxVol, Math.round((clamped / 100f) * maxVol)));
                am.setStreamVolume(AudioManager.STREAM_MUSIC, target, AudioManager.FLAG_SHOW_UI);
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("action", action);
                res.put("streamVolume", target);
                res.put("maxVolume", maxVol);
                res.put("volumePercent", clamped);
                call.resolve(res);
                return;
            }

            boolean doMute = "mute".equals(action);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                int dir = doMute ? AudioManager.ADJUST_MUTE : AudioManager.ADJUST_UNMUTE;
                am.adjustStreamVolume(AudioManager.STREAM_MUSIC, dir, AudioManager.FLAG_SHOW_UI);
                try {
                    am.adjustStreamVolume(AudioManager.STREAM_RING, dir, 0);
                } catch (SecurityException ignored) {
                    // Do Not Disturb policy on Android 7+ may restrict STREAM_RING mute without DND policy access
                }
            } else {
                am.setStreamMute(AudioManager.STREAM_MUSIC, doMute);
                try {
                    am.setStreamMute(AudioManager.STREAM_RING, doMute);
                } catch (SecurityException ignored) {
                    // Keep safe if ring stream mute is restricted
                }
            }

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("action", action);
            res.put("muted", doMute);
            call.resolve(res);
        } catch (Exception e) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("code", "AUDIO_ERROR");
            err.put("error", "音量控制失败：" + e.getMessage());
            call.resolve(err);
        }
    }

    private static void handleBrightnessControl(
        PluginCall call,
        Context context,
        String action,
        Integer value
    ) {
        if (!canWriteSystemSettings(context)) {
            JSObject denied = new JSObject();
            denied.put("ok", false);
            denied.put("code", "PERMISSION_DENIED");
            denied.put("error", "需要授予「修改系统设置」权限才能调节屏幕亮度");
            call.resolve(denied);
            return;
        }
        if (value == null) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("code", "INVALID_ARG");
            err.put("error", "请提供 0-100 的亮度数值");
            call.resolve(err);
            return;
        }
        try {
            int clamped = Math.max(0, Math.min(100, value));
            int brightnessVal = Math.max(0, Math.min(255, Math.round((clamped / 100f) * 255f)));
            Settings.System.putInt(
                context.getContentResolver(),
                Settings.System.SCREEN_BRIGHTNESS_MODE,
                Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
            );
            Settings.System.putInt(
                context.getContentResolver(),
                Settings.System.SCREEN_BRIGHTNESS,
                brightnessVal
            );

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("action", action);
            res.put("brightnessPercent", clamped);
            res.put("brightnessValue", brightnessVal);
            call.resolve(res);
        } catch (SecurityException se) {
            JSObject denied = new JSObject();
            denied.put("ok", false);
            denied.put("code", "PERMISSION_DENIED");
            denied.put("error", "需要授予「修改系统设置」权限才能调节屏幕亮度");
            call.resolve(denied);
        } catch (Exception e) {
            JSObject err = new JSObject();
            err.put("ok", false);
            err.put("code", "BRIGHTNESS_ERROR");
            err.put("error", "屏幕亮度调节失败：" + e.getMessage());
            call.resolve(err);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        synchronized (PENDING_PERM_LOCK) {
            pendingAllPermissionsCall = null;
            pendingSinglePermissionCall = null;
            pendingSinglePermissionKey = null;
            pendingSingleOpenSettingsIfDenied = false;
            pendingSinglePermissionStrings = null;
        }
        super.handleOnDestroy();
    }

    /**
     * Called by MainActivity.onRequestPermissionsResult so JS callers receive live
     * post-dialog permission status and auto-fallback to App Settings if permanently denied.
     */
    public static void handleActivityPermissionResult(Activity activity, int requestCode) {
        if (activity == null) {
            return;
        }
        Context appCtx = activity.getApplicationContext() != null ? activity.getApplicationContext() : activity;

        if (requestCode == REQ_ALL_CORE_PERMISSIONS) {
            PluginCall call;
            synchronized (PENDING_PERM_LOCK) {
                call = pendingAllPermissionsCall;
                pendingAllPermissionsCall = null;
            }
            if (call != null) {
                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("requested", true);
                res.put("permissions", buildPermissionsSnapshot(appCtx));
                res.put("floatingPetRunning", MossFloatingPetService.isRunning());
                call.resolve(res);
            }
            return;
        }

        if (requestCode == REQ_SINGLE_PERMISSION) {
            PluginCall call;
            String permKey;
            boolean openSettingsIfDenied;
            String[] requestedStrings;
            synchronized (PENDING_PERM_LOCK) {
                call = pendingSinglePermissionCall;
                permKey = pendingSinglePermissionKey;
                openSettingsIfDenied = pendingSingleOpenSettingsIfDenied;
                requestedStrings = pendingSinglePermissionStrings;
                pendingSinglePermissionCall = null;
                pendingSinglePermissionKey = null;
                pendingSingleOpenSettingsIfDenied = false;
                pendingSinglePermissionStrings = null;
            }
            if (call == null) {
                return;
            }

            boolean granted = isPermissionKeyGranted(appCtx, permKey);
            boolean openedSettings = false;
            if (!granted) {
                boolean canShowRationale = false;
                if (requestedStrings != null) {
                    for (String p : requestedStrings) {
                        if (ContextCompat.checkSelfPermission(appCtx, p) != PackageManager.PERMISSION_GRANTED
                                && ActivityCompat.shouldShowRequestPermissionRationale(activity, p)) {
                            canShowRationale = true;
                            break;
                        }
                    }
                }
                if (openSettingsIfDenied || !canShowRationale) {
                    openedSettings = launchAppDetailsSettings(activity);
                }
            }

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("permission", permKey != null ? permKey : "");
            res.put("granted", granted);
            res.put("openedSettings", openedSettings);
            res.put("permissions", buildPermissionsSnapshot(appCtx));
            res.put("floatingPetRunning", MossFloatingPetService.isRunning());
            call.resolve(res);
        }
    }

    public static List<String> collectMissingCorePermissions(Context context) {
        return collectMissingCorePermissions(context, false);
    }

    public static List<String> collectMissingCorePermissions(Context context, boolean includeSms) {
        List<String> missing = new ArrayList<>();
        if (context == null) {
            return missing;
        }
        addIfMissing(context, missing, Manifest.permission.RECORD_AUDIO);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            addIfMissing(context, missing, Manifest.permission.POST_NOTIFICATIONS);
        }
        addIfMissing(context, missing, Manifest.permission.READ_CALENDAR);
        addIfMissing(context, missing, Manifest.permission.WRITE_CALENDAR);
        addIfMissing(context, missing, Manifest.permission.ACCESS_FINE_LOCATION);
        addIfMissing(context, missing, Manifest.permission.ACCESS_COARSE_LOCATION);
        addIfMissing(context, missing, Manifest.permission.READ_CONTACTS);
        addIfMissing(context, missing, Manifest.permission.READ_CALL_LOG);
        addIfMissing(context, missing, Manifest.permission.CAMERA);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            addIfMissing(context, missing, Manifest.permission.READ_MEDIA_IMAGES);
        } else {
            addIfMissing(context, missing, Manifest.permission.READ_EXTERNAL_STORAGE);
        }
        if (includeSms) {
            addIfMissing(context, missing, Manifest.permission.READ_SMS);
        }
        return missing;
    }

    private static void addIfMissing(Context context, List<String> missing, String permission) {
        if (ContextCompat.checkSelfPermission(context, permission) != PackageManager.PERMISSION_GRANTED) {
            missing.add(permission);
        }
    }

    public static void markPermissionsRequested(Context context, List<String> perms) {
        if (context == null || perms == null || perms.isEmpty()) {
            return;
        }
        SharedPreferences.Editor editor = context
            .getSharedPreferences(PERMISSION_PREFS_NAME, Context.MODE_PRIVATE)
            .edit();
        for (String perm : perms) {
            if (Manifest.permission.RECORD_AUDIO.equals(perm)) {
                editor.putBoolean(KEY_ASKED_PREFIX + "microphone", true);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    && Manifest.permission.POST_NOTIFICATIONS.equals(perm)) {
                editor.putBoolean(KEY_ASKED_PREFIX + "notifications", true);
            } else if (Manifest.permission.READ_CALENDAR.equals(perm)
                    || Manifest.permission.WRITE_CALENDAR.equals(perm)) {
                editor.putBoolean(KEY_ASKED_PREFIX + "calendar", true);
            } else if (Manifest.permission.ACCESS_FINE_LOCATION.equals(perm)
                    || Manifest.permission.ACCESS_COARSE_LOCATION.equals(perm)) {
                editor.putBoolean(KEY_ASKED_PREFIX + "location", true);
            } else if (Manifest.permission.READ_CONTACTS.equals(perm)) {
                editor.putBoolean(KEY_ASKED_PREFIX + "contacts", true);
            } else if (Manifest.permission.READ_CALL_LOG.equals(perm)) {
                editor.putBoolean(KEY_ASKED_PREFIX + "callLog", true);
            } else if (Manifest.permission.READ_SMS.equals(perm)) {
                editor.putBoolean(KEY_ASKED_PREFIX + "sms", true);
            } else if (Manifest.permission.CAMERA.equals(perm)
                    || Manifest.permission.READ_EXTERNAL_STORAGE.equals(perm)
                    || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        && Manifest.permission.READ_MEDIA_IMAGES.equals(perm))) {
                editor.putBoolean(KEY_ASKED_PREFIX + "camera", true);
            }
        }
        editor.apply();
    }

    private static void markPermissionKeyAsked(Context context, String key) {
        String canonical = normalizePermissionKey(key);
        if (context == null || TextUtils.isEmpty(canonical)) {
            return;
        }
        context.getSharedPreferences(PERMISSION_PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_ASKED_PREFIX + canonical, true)
            .apply();
    }

    private static boolean wasPermissionKeyAsked(Context context, String key) {
        String canonical = normalizePermissionKey(key);
        if (context == null || TextUtils.isEmpty(canonical)) {
            return false;
        }
        return context.getSharedPreferences(PERMISSION_PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_ASKED_PREFIX + canonical, false);
    }

    private static String normalizePermissionKey(String rawKey) {
        if (rawKey == null) {
            return "";
        }
        String lower = rawKey.trim().toLowerCase(Locale.US);
        switch (lower) {
            case "microphone":
            case "mic":
            case "record_audio":
                return "microphone";
            case "notifications":
            case "notification":
            case "post_notifications":
                return "notifications";
            case "overlay":
            case "floating":
            case "system_alert_window":
                return "overlay";
            case "batteryoptimization":
            case "battery_optimization":
            case "battery":
            case "ignore_battery_optimizations":
                return "batteryOptimization";
            case "accessibility":
            case "a11y":
                return "accessibility";
            case "location":
            case "gps":
                return "location";
            case "calendar":
                return "calendar";
            case "contacts":
            case "contact":
                return "contacts";
            case "calllog":
            case "call_log":
            case "calls":
                return "callLog";
            case "sms":
                return "sms";
            case "camera":
            case "photos":
            case "media":
                return "camera";
            case "writesettings":
            case "write_settings":
                return "writeSettings";
            default:
                return "";
        }
    }

    private static boolean isIgnoringBatteryOptimizations(Context context) {
        if (context == null) {
            return false;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        try {
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean canWriteSystemSettings(Context context) {
        if (context == null) {
            return false;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        try {
            return Settings.System.canWrite(context);
        } catch (Exception ignored) {
            return false;
        }
    }

    private static JSObject buildPermissionsSnapshot(Context context) {
        boolean microphone = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;
        boolean notifications;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notifications = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        } else {
            notifications = NotificationManagerCompat.from(context).areNotificationsEnabled();
        }
        boolean overlay = MossFloatingPetService.canDrawOverlays(context);
        boolean batteryOptimization = isIgnoringBatteryOptimizations(context);
        boolean accessibility = MossAccessibilityService.isServiceConnected();
        boolean location = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean calendar = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALENDAR)
                == PackageManager.PERMISSION_GRANTED
            && ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_CALENDAR)
                == PackageManager.PERMISSION_GRANTED;
        boolean contacts = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
            == PackageManager.PERMISSION_GRANTED;
        boolean callLog = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG)
            == PackageManager.PERMISSION_GRANTED;
        boolean sms = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS)
            == PackageManager.PERMISSION_GRANTED;
        boolean camera = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA)
            == PackageManager.PERMISSION_GRANTED;
        boolean writeSettings = canWriteSystemSettings(context);

        JSObject perms = new JSObject();
        perms.put("microphone", microphone);
        perms.put("notifications", notifications);
        perms.put("overlay", overlay);
        perms.put("batteryOptimization", batteryOptimization);
        perms.put("accessibility", accessibility);
        perms.put("location", location);
        perms.put("calendar", calendar);
        perms.put("contacts", contacts);
        perms.put("callLog", callLog);
        perms.put("sms", sms);
        perms.put("camera", camera);
        perms.put("writeSettings", writeSettings);
        return perms;
    }

    private static boolean isPermissionKeyGranted(Context context, String key) {
        String canonical = normalizePermissionKey(key);
        if (context == null || TextUtils.isEmpty(canonical)) {
            return false;
        }
        switch (canonical) {
            case "microphone":
                return ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED;
            case "notifications":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                        == PackageManager.PERMISSION_GRANTED;
                }
                return NotificationManagerCompat.from(context).areNotificationsEnabled();
            case "overlay":
                return MossFloatingPetService.canDrawOverlays(context);
            case "batteryOptimization":
                return isIgnoringBatteryOptimizations(context);
            case "accessibility":
                return MossAccessibilityService.isServiceConnected();
            case "location":
                return ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED
                    || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
            case "calendar":
                return ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALENDAR)
                        == PackageManager.PERMISSION_GRANTED
                    && ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_CALENDAR)
                        == PackageManager.PERMISSION_GRANTED;
            case "contacts":
                return ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS)
                    == PackageManager.PERMISSION_GRANTED;
            case "callLog":
                return ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG)
                    == PackageManager.PERMISSION_GRANTED;
            case "sms":
                return ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS)
                    == PackageManager.PERMISSION_GRANTED;
            case "camera":
                return ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA)
                    == PackageManager.PERMISSION_GRANTED;
            case "writeSettings":
                return canWriteSystemSettings(context);
            default:
                return false;
        }
    }

    private static String[] resolveRuntimePermissionsForKey(String key) {
        String canonical = normalizePermissionKey(key);
        switch (canonical) {
            case "microphone":
                return new String[]{ Manifest.permission.RECORD_AUDIO };
            case "notifications":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    return new String[]{ Manifest.permission.POST_NOTIFICATIONS };
                }
                return new String[0];
            case "calendar":
                return new String[]{
                    Manifest.permission.READ_CALENDAR,
                    Manifest.permission.WRITE_CALENDAR
                };
            case "location":
                return new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                };
            case "contacts":
                return new String[]{ Manifest.permission.READ_CONTACTS };
            case "callLog":
                return new String[]{ Manifest.permission.READ_CALL_LOG };
            case "sms":
                return new String[]{ Manifest.permission.READ_SMS };
            case "camera":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    return new String[]{
                        Manifest.permission.CAMERA,
                        Manifest.permission.READ_MEDIA_IMAGES
                    };
                }
                return new String[]{
                    Manifest.permission.CAMERA,
                    Manifest.permission.READ_EXTERNAL_STORAGE
                };
            default:
                return null;
        }
    }

    private static boolean shouldShowAnyRationale(Activity activity, List<String> perms) {
        if (activity == null || perms == null) {
            return false;
        }
        for (String p : perms) {
            if (ActivityCompat.shouldShowRequestPermissionRationale(activity, p)) {
                return true;
            }
        }
        return false;
    }

    private static boolean launchOverlayPermissionSettings(Activity activity) {
        if (activity == null) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + activity.getPackageName())
                );
                activity.startActivity(intent);
                return true;
            } catch (ActivityNotFoundException ignored) {
                // Fallback to app details settings on ROMs without dedicated overlay activity
            } catch (Exception ignored) {
                // Fallback below
            }
        }
        return launchAppDetailsSettings(activity);
    }

    private static boolean launchBatteryOptimizationSettings(Activity activity) {
        if (activity == null) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + activity.getPackageName())
                );
                activity.startActivity(intent);
                return true;
            } catch (Exception ignored) {
                // Fallback to general battery optimization list
            }
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                activity.startActivity(fallback);
                return true;
            } catch (Exception ignored) {
                // Fallback to app details settings below
            }
        }
        return launchAppDetailsSettings(activity);
    }

    private static boolean launchAccessibilitySettings(Activity activity) {
        if (activity == null) {
            return false;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            activity.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            // Fallback to general settings / app details
        }
        return launchAppDetailsSettings(activity);
    }

    private static boolean launchWriteSettingsPermission(Activity activity) {
        if (activity == null) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_WRITE_SETTINGS,
                    Uri.parse("package:" + activity.getPackageName())
                );
                activity.startActivity(intent);
                return true;
            } catch (Exception ignored) {
                // Fallback below
            }
        }
        return launchAppDetailsSettings(activity);
    }

    private static boolean launchNotificationSettings(Activity activity) {
        if (activity == null) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName());
                activity.startActivity(intent);
                return true;
            } catch (Exception ignored) {
                // Fallback below
            }
        }
        return launchAppDetailsSettings(activity);
    }

    private static boolean launchAppDetailsSettings(Activity activity) {
        if (activity == null) {
            return false;
        }
        try {
            Intent intent = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", activity.getPackageName(), null)
            );
            activity.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private String resolveNetworkType(Context context) {
        try {
            ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) {
                return "none";
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network active = cm.getActiveNetwork();
                if (active == null) {
                    return "none";
                }
                NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                if (caps == null) {
                    return "none";
                }
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                        || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
                    return "wifi";
                }
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
                    return "cellular";
                }
                return "none";
            } else {
                NetworkInfo info = cm.getActiveNetworkInfo();
                if (info == null || !info.isConnected()) {
                    return "none";
                }
                int type = info.getType();
                if (type == ConnectivityManager.TYPE_WIFI || type == ConnectivityManager.TYPE_ETHERNET) {
                    return "wifi";
                }
                if (type == ConnectivityManager.TYPE_MOBILE) {
                    return "cellular";
                }
                return "none";
            }
        } catch (Exception e) {
            return "none";
        }
    }

    private static String sanitizePhoneNumber(String raw) {
        if (raw == null) {
            return "";
        }
        return raw.replaceAll("[^0-9+*#-]", "").trim();
    }

    private static long getLongArg(PluginCall call, String key, long fallback) {
        Long val = call.getLong(key);
        if (val != null) {
            return val;
        }
        Double d = call.getDouble(key);
        if (d != null && !d.isNaN() && !d.isInfinite()) {
            return d.longValue();
        }
        return fallback;
    }
}
