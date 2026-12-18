package ai.moss.companion;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioRecordingConfiguration;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

/**
 * Voo · 小V V3.3.0 Lightweight Background Name-Wake Engine.
 *
 * Uses a low-power 16kHz MONO PCM_16BIT AudioRecord loop with adaptive ambient RMS noise floor
 * VAD to capture short speech bursts (320ms..3200ms), sends them to POST <serverUrl>/api/asr,
 * and triggers WakeListener when the pet's wake name is heard.
 *
 * Automatically releases AudioRecord while paused (e.g. when Mini Voice Window is recording or
 * playing TTS) so microphone access never collides across Android ROMs.
 */
public final class MossWakeWordEngine {

    public interface WakeListener {
        void onWakeMatched(String fullTranscript, String trailingCommand);
    }

    public static final int SAMPLE_RATE = 16000;
    public static final int CHANNEL_CONFIG = AudioFormat.CHANNEL_IN_MONO;
    public static final int AUDIO_FORMAT = AudioFormat.ENCODING_PCM_16BIT;
    public static final int BYTES_PER_SAMPLE = 2;

    private static final int FRAME_SAMPLES = 640; // 40ms @ 16kHz
    private static final int FRAME_BYTES = FRAME_SAMPLES * BYTES_PER_SAMPLE;
    private static final int PRE_ROLL_FRAMES = 6; // 240ms pre-roll before VAD trigger

    private static final long MIN_SPEECH_MS = 320L;
    private static final long MAX_SPEECH_MS = 3200L;
    private static final long END_SILENCE_MS = 480L;
    private static final long POST_WAKE_COOLDOWN_MS = 4000L;

    private static final float MIN_NOISE_FLOOR_RMS = 90f;
    private static final float MAX_NOISE_FLOOR_RMS = 1800f;
    private static final float START_MIN_RMS = 420f;
    private static final float CONTINUE_MIN_RMS = 280f;

    private static final int ASR_CONNECT_TIMEOUT_MS = 6000;
    private static final int ASR_READ_TIMEOUT_MS = 12000;

    private final Context appContext;
    private final WakeListener listener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object stateLock = new Object();
    private final AtomicBoolean asrInFlight = new AtomicBoolean(false);

    private ExecutorService asrExecutor;
    private Thread captureThread;

    private volatile boolean running = false;
    private volatile boolean paused = false;
    private volatile boolean micActive = false;
    private volatile boolean externalMicBusy = false;
    private volatile int ownAudioSessionId = -1;
    private volatile long externalMicResumeAfterMs = 0L;
    private Object recordingCallbackObj = null;

    private volatile String petName = "\u5C0FV";
    private volatile String serverUrl = "https://v.aimj.xin";
    private volatile String accessToken = "";
    private volatile String deviceId = "";
    private volatile long cooldownUntilMs = 0L;

    public MossWakeWordEngine(Context context, WakeListener listener) {
        this.appContext = context.getApplicationContext() != null ? context.getApplicationContext() : context;
        this.listener = listener;
    }

    public void updateConfig(String petName, String serverUrl, String accessToken, String deviceId) {
        if (!TextUtils.isEmpty(petName)) {
            this.petName = petName.trim();
        }
        if (!TextUtils.isEmpty(serverUrl)) {
            this.serverUrl = normalizeServerUrl(serverUrl);
        }
        this.accessToken = accessToken != null ? accessToken.trim() : "";
        this.deviceId = deviceId != null ? deviceId.trim() : "";
    }

    public boolean isRunning() {
        return running;
    }

    public boolean isPaused() {
        return paused;
    }

    public boolean hasRecordAudioPermission() {
        return hasRecordAudioPermission(appContext);
    }

    public static boolean hasRecordAudioPermission(Context context) {
        if (context == null) {
            return false;
        }
        try {
            return ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public void start() {
        synchronized (stateLock) {
            if (!hasRecordAudioPermission()) {
                return;
            }
            if (running) {
                paused = false;
                stateLock.notifyAll();
                return;
            }
            running = true;
            paused = false;
            registerExternalMicWatcher();
            if (asrExecutor == null || asrExecutor.isShutdown()) {
                asrExecutor = Executors.newSingleThreadExecutor(r -> {
                    Thread t = new Thread(r, "moss-wake-asr");
                    t.setDaemon(true);
                    return t;
                });
            }
            captureThread = new Thread(this::runCaptureLoop, "moss-wake-vad");
            captureThread.setDaemon(true);
            captureThread.start();
        }
    }

    /**
     * Pauses background wake listening and releases AudioRecord promptly so the
     * Mini Voice Window can capture speech or play TTS without microphone contention.
     */
    public void pause() {
        synchronized (stateLock) {
            paused = true;
            stateLock.notifyAll();
        }
        // Wait briefly for capture loop to release AudioRecord if it is currently active
        long deadline = SystemClock.uptimeMillis() + 180L;
        while (micActive && SystemClock.uptimeMillis() < deadline) {
            try {
                Thread.sleep(15L);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                break;
            }
        }
    }

    public void resume() {
        synchronized (stateLock) {
            if (!running) {
                if (hasRecordAudioPermission()) {
                    start();
                }
                return;
            }
            paused = false;
            stateLock.notifyAll();
        }
    }

    public void stop() {
        Thread threadToJoin;
        ExecutorService execToShutdown;
        synchronized (stateLock) {
            running = false;
            paused = true;
            stateLock.notifyAll();
            threadToJoin = captureThread;
            captureThread = null;
            execToShutdown = asrExecutor;
            asrExecutor = null;
        }
        unregisterExternalMicWatcher();
        if (threadToJoin != null) {
            threadToJoin.interrupt();
            try {
                threadToJoin.join(250L);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
            }
        }
        if (execToShutdown != null) {
            try {
                execToShutdown.shutdownNow();
            } catch (Exception ignored) {
                // Safe shutdown
            }
        }
        asrInFlight.set(false);
    }

    private void registerExternalMicWatcher() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N || recordingCallbackObj != null) {
            return;
        }
        try {
            AudioManager am = (AudioManager) appContext.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            AudioManager.AudioRecordingCallback cb = new AudioManager.AudioRecordingCallback() {
                @Override
                public void onRecordingConfigChanged(List<AudioRecordingConfiguration> configs) {
                    boolean otherRecording = false;
                    int mySession = ownAudioSessionId;
                    if (configs != null) {
                        for (AudioRecordingConfiguration cfg : configs) {
                            if (cfg == null) continue;
                            if (mySession <= 0 || cfg.getClientAudioSessionId() != mySession) {
                                otherRecording = true;
                                break;
                            }
                        }
                    }
                    if (otherRecording) {
                        externalMicBusy = true;
                        externalMicResumeAfterMs = SystemClock.uptimeMillis() + 2200L;
                    } else if (externalMicBusy) {
                        externalMicResumeAfterMs = SystemClock.uptimeMillis() + 1400L;
                        externalMicBusy = false;
                        synchronized (stateLock) {
                            stateLock.notifyAll();
                        }
                    }
                }
            };
            am.registerAudioRecordingCallback(cb, mainHandler);
            recordingCallbackObj = cb;
        } catch (Throwable ignored) {
            // Best-effort polite mic yielding
        }
    }

    private void unregisterExternalMicWatcher() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N || recordingCallbackObj == null) {
            return;
        }
        try {
            AudioManager am = (AudioManager) appContext.getSystemService(Context.AUDIO_SERVICE);
            if (am != null && recordingCallbackObj instanceof AudioManager.AudioRecordingCallback) {
                am.unregisterAudioRecordingCallback((AudioManager.AudioRecordingCallback) recordingCallbackObj);
            }
        } catch (Throwable ignored) {
            // Safe cleanup
        }
        recordingCallbackObj = null;
        externalMicBusy = false;
    }

    private boolean isYieldingToOtherApp() {
        if (externalMicBusy) return true;
        return externalMicResumeAfterMs > 0L && SystemClock.uptimeMillis() < externalMicResumeAfterMs;
    }

    private void runCaptureLoop() {
        while (running) {
            // Wait while paused, yielding to IME/WeChat/other app mic, or missing mic permission
            synchronized (stateLock) {
                while (running && (paused || isYieldingToOtherApp() || !hasRecordAudioPermission())) {
                    try {
                        stateLock.wait(350L);
                    } catch (InterruptedException ie) {
                        if (!running) {
                            return;
                        }
                    }
                }
            }
            if (!running) {
                return;
            }

            AudioRecord recorder = createAudioRecordSafely();
            if (recorder == null) {
                sleepQuietly(1200L);
                continue;
            }

            try {
                ownAudioSessionId = recorder.getAudioSessionId();
                recorder.startRecording();
                micActive = true;
                captureSpeechBursts(recorder);
            } catch (SecurityException se) {
                // Permission revoked mid-run; park cleanly until resumed
                sleepQuietly(1500L);
            } catch (Throwable ignored) {
                sleepQuietly(800L);
            } finally {
                micActive = false;
                ownAudioSessionId = -1;
                releaseAudioRecordSafely(recorder);
            }
        }
    }

    private void captureSpeechBursts(AudioRecord recorder) {
        short[] frameShorts = new short[FRAME_SAMPLES];
        ArrayDeque<byte[]> preRoll = new ArrayDeque<>(PRE_ROLL_FRAMES + 1);
        ByteArrayOutputStream speechBuf = new ByteArrayOutputStream(SAMPLE_RATE * BYTES_PER_SAMPLE * 2);

        float noiseFloorRms = 220f;
        boolean inSpeech = false;
        long speechStartMs = 0L;
        long lastVoiceMs = 0L;

        while (running && !paused && !isYieldingToOtherApp()) {
            int read = recorder.read(frameShorts, 0, FRAME_SAMPLES);
            if (read <= 0) {
                if (read == AudioRecord.ERROR_INVALID_OPERATION || read == AudioRecord.ERROR_BAD_VALUE) {
                    break;
                }
                sleepQuietly(20L);
                continue;
            }

            long now = SystemClock.uptimeMillis();
            float rms = computeRms(frameShorts, read);
            byte[] frameBytes = shortsToLittleEndianBytes(frameShorts, read);

            // During cooldown, keep updating ambient noise floor but do not capture bursts
            if (now < cooldownUntilMs) {
                if (!inSpeech) {
                    noiseFloorRms = updateNoiseFloor(noiseFloorRms, rms);
                } else {
                    inSpeech = false;
                    speechBuf.reset();
                }
                pushPreRoll(preRoll, frameBytes);
                continue;
            }

            float startThreshold = Math.max(START_MIN_RMS, noiseFloorRms * 2.65f);
            float continueThreshold = Math.max(CONTINUE_MIN_RMS, noiseFloorRms * 1.85f);

            if (!inSpeech) {
                if (rms >= startThreshold) {
                    inSpeech = true;
                    speechStartMs = now;
                    lastVoiceMs = now;
                    speechBuf.reset();
                    for (byte[] prior : preRoll) {
                        speechBuf.write(prior, 0, prior.length);
                    }
                    preRoll.clear();
                    speechBuf.write(frameBytes, 0, frameBytes.length);
                } else {
                    noiseFloorRms = updateNoiseFloor(noiseFloorRms, rms);
                    pushPreRoll(preRoll, frameBytes);
                }
            } else {
                speechBuf.write(frameBytes, 0, frameBytes.length);
                if (rms >= continueThreshold) {
                    lastVoiceMs = now;
                }
                long elapsedSpeechMs = now - speechStartMs;
                long silenceMs = now - lastVoiceMs;
                if (silenceMs >= END_SILENCE_MS || elapsedSpeechMs >= MAX_SPEECH_MS) {
                    byte[] capturedPcm = speechBuf.toByteArray();
                    speechBuf.reset();
                    inSpeech = false;

                    long capturedMs = (capturedPcm.length * 1000L) / (SAMPLE_RATE * BYTES_PER_SAMPLE);
                    if (capturedMs >= MIN_SPEECH_MS && capturedMs <= MAX_SPEECH_MS + 360L) {
                        submitBurstForWakeCheck(capturedPcm);
                    }
                }
            }
        }
    }

    private void submitBurstForWakeCheck(final byte[] pcmBytes) {
        if (!running || paused || pcmBytes == null || pcmBytes.length == 0) {
            return;
        }
        if (SystemClock.uptimeMillis() < cooldownUntilMs) {
            return;
        }
        if (!asrInFlight.compareAndSet(false, true)) {
            return;
        }

        final ExecutorService exec;
        synchronized (stateLock) {
            exec = asrExecutor;
        }
        if (exec == null || exec.isShutdown()) {
            asrInFlight.set(false);
            return;
        }

        exec.execute(() -> {
            try {
                if (!running || paused || SystemClock.uptimeMillis() < cooldownUntilMs) {
                    return;
                }
                byte[] wavBytes = buildWav16kMono(pcmBytes);
                String audioBase64 = Base64.encodeToString(wavBytes, Base64.NO_WRAP);
                String transcript = transcribeWavBase64(serverUrl, accessToken, deviceId, audioBase64);
                if (!running || paused || TextUtils.isEmpty(transcript)) {
                    return;
                }

                WakeMatch match = matchWakeWord(transcript, petName);
                if (match != null) {
                    cooldownUntilMs = SystemClock.uptimeMillis() + POST_WAKE_COOLDOWN_MS;
                    if (listener != null) {
                        final String full = match.fullTranscript;
                        final String trailing = match.trailingCommand;
                        mainHandler.post(() -> listener.onWakeMatched(full, trailing));
                    }
                }
            } catch (Throwable ignored) {
                // Network hiccups should never crash background wake loop
            } finally {
                asrInFlight.set(false);
            }
        });
    }

    public static final class WakeMatch {
        public final String fullTranscript;
        public final String trailingCommand;

        public WakeMatch(String fullTranscript, String trailingCommand) {
            this.fullTranscript = fullTranscript;
            this.trailingCommand = trailingCommand;
        }
    }

    /**
     * Checks whether a Chinese/English transcript contains Voo/小V/Moss or the user's custom petName,
     * and strips the leading wake greeting to extract any trailing command.
     */
    public static WakeMatch matchWakeWord(String rawTranscript, String customPetName) {
        if (TextUtils.isEmpty(rawTranscript)) {
            return null;
        }
        String trimmed = rawTranscript.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        String normalizedLower = trimmed.toLowerCase(Locale.ROOT);

        List<String> candidates = new ArrayList<>();
        if (!TextUtils.isEmpty(customPetName)) {
            String custom = customPetName.trim().toLowerCase(Locale.ROOT);
            if (!custom.isEmpty()) {
                candidates.add(custom);
            }
        }
        String[] builtins = new String[]{
            "\u5C0Fv",       // 小v
            "\u5C0F v",      // 小 v
            "voo",
            "\u5C0F\u5FAE",  // 小微
            "\u5C0F\u7EF4",  // 小维
            "moss"
        };
        for (String token : builtins) {
            if (!candidates.contains(token)) {
                candidates.add(token);
            }
        }

        // Prefer longer tokens first when matching at the same position (e.g. custom name before short prefix)
        Collections.sort(candidates, new Comparator<String>() {
            @Override
            public int compare(String a, String b) {
                return Integer.compare(b.length(), a.length());
            }
        });

        int bestIdx = -1;
        int bestLen = 0;
        for (String token : candidates) {
            int idx = normalizedLower.indexOf(token);
            if (idx >= 0) {
                // Ensure English tokens don't accidentally match inside unrelated English words
                if (isAsciiWord(token) && !hasWordBoundary(normalizedLower, idx, token.length())) {
                    continue;
                }
                if (bestIdx < 0 || idx < bestIdx || (idx == bestIdx && token.length() > bestLen)) {
                    bestIdx = idx;
                    bestLen = token.length();
                }
            }
        }

        if (bestIdx < 0) {
            return null;
        }

        int afterIdx = Math.min(trimmed.length(), bestIdx + bestLen);
        String trailing = trimmed.substring(afterIdx);
        trailing = stripLeadingWakePunctuation(trailing);
        return new WakeMatch(trimmed, trailing);
    }

    private static boolean isAsciiWord(String token) {
        for (int i = 0; i < token.length(); i++) {
            char c = token.charAt(i);
            if (c > 127 || (!Character.isLetterOrDigit(c))) {
                return false;
            }
        }
        return !token.isEmpty();
    }

    private static boolean hasWordBoundary(String text, int start, int len) {
        if (start > 0) {
            char prev = text.charAt(start - 1);
            if (prev <= 127 && Character.isLetterOrDigit(prev)) {
                return false;
            }
        }
        int end = start + len;
        if (end < text.length()) {
            char next = text.charAt(end);
            if (next <= 127 && Character.isLetterOrDigit(next)) {
                return false;
            }
        }
        return true;
    }

    private static String stripLeadingWakePunctuation(String raw) {
        if (TextUtils.isEmpty(raw)) {
            return "";
        }
        int i = 0;
        int n = raw.length();
        while (i < n) {
            char c = raw.charAt(i);
            if (Character.isWhitespace(c)
                    || c == ',' || c == '\uFF0C'
                    || c == '.' || c == '\u3002'
                    || c == '!' || c == '\uFF01'
                    || c == '?' || c == '\uFF1F'
                    || c == ':' || c == '\uFF1A'
                    || c == ';' || c == '\uFF1B'
                    || c == '\u3001' || c == '~' || c == '\uFF5E'
                    || c == '\u554A' || c == '\u5440' || c == '\u54E6') {
                i++;
            } else {
                break;
            }
        }
        return raw.substring(i).trim();
    }

    /**
     * Calls POST <serverUrl>/api/asr with 16kHz WAV base64 and returns the recognized transcript.
     * Shared by both background wake-word detection and the Mini Floating Voice Window.
     */
    public static String transcribeWavBase64(
        String serverUrl,
        String accessToken,
        String deviceId,
        String wavBase64
    ) {
        if (TextUtils.isEmpty(wavBase64)) {
            return "";
        }
        String base = normalizeServerUrl(serverUrl);
        HttpURLConnection conn = null;
        try {
            URL url = new URL(base + "/api/asr");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(ASR_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(ASR_READ_TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            if (!TextUtils.isEmpty(deviceId)) {
                conn.setRequestProperty("X-Moss-Device-Id", deviceId);
            }
            if (!TextUtils.isEmpty(accessToken)) {
                conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            }

            JSONObject body = new JSONObject();
            body.put("audioBase64", wavBase64);
            body.put("mimeType", "audio/wav");
            body.put("language", "zh");

            byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
                os.flush();
            }

            int code = conn.getResponseCode();
            InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
            if (is == null) {
                return "";
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }
            if (code < 200 || code >= 300) {
                return "";
            }
            JSONObject resp = new JSONObject(sb.toString());
            if (!resp.optBoolean("ok", false)) {
                return "";
            }
            return resp.optString("text", "").trim();
        } catch (Throwable ignored) {
            return "";
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    /**
     * Wraps raw 16kHz 16-bit mono little-endian PCM bytes into a standard 44-byte RIFF/WAVE payload.
     */
    public static byte[] buildWav16kMono(byte[] pcmBytes) {
        int dataLen = pcmBytes != null ? pcmBytes.length : 0;
        int totalLen = 44 + dataLen;
        byte[] wav = new byte[totalLen];

        int channels = 1;
        int bitsPerSample = 16;
        int byteRate = SAMPLE_RATE * channels * bitsPerSample / 8;
        int blockAlign = channels * bitsPerSample / 8;
        int chunkSize = 36 + dataLen;

        // RIFF header
        wav[0] = 'R';
        wav[1] = 'I';
        wav[2] = 'F';
        wav[3] = 'F';
        writeIntLE(wav, 4, chunkSize);
        wav[8] = 'W';
        wav[9] = 'A';
        wav[10] = 'V';
        wav[11] = 'E';

        // fmt sub-chunk
        wav[12] = 'f';
        wav[13] = 'm';
        wav[14] = 't';
        wav[15] = ' ';
        writeIntLE(wav, 16, 16);
        writeShortLE(wav, 20, (short) 1); // PCM
        writeShortLE(wav, 22, (short) channels);
        writeIntLE(wav, 24, SAMPLE_RATE);
        writeIntLE(wav, 28, byteRate);
        writeShortLE(wav, 32, (short) blockAlign);
        writeShortLE(wav, 34, (short) bitsPerSample);

        // data sub-chunk
        wav[36] = 'd';
        wav[37] = 'a';
        wav[38] = 't';
        wav[39] = 'a';
        writeIntLE(wav, 40, dataLen);

        if (dataLen > 0) {
            System.arraycopy(pcmBytes, 0, wav, 44, dataLen);
        }
        return wav;
    }

    public static float computeRms(short[] samples, int count) {
        if (samples == null || count <= 0) {
            return 0f;
        }
        double sum = 0d;
        for (int i = 0; i < count; i++) {
            double s = samples[i];
            sum += s * s;
        }
        return (float) Math.sqrt(sum / count);
    }

    public static byte[] shortsToLittleEndianBytes(short[] samples, int count) {
        byte[] out = new byte[count * 2];
        for (int i = 0; i < count; i++) {
            short s = samples[i];
            out[i * 2] = (byte) (s & 0xff);
            out[i * 2 + 1] = (byte) ((s >> 8) & 0xff);
        }
        return out;
    }

    public static String normalizeServerUrl(String raw) {
        if (TextUtils.isEmpty(raw)) {
            return "https://v.aimj.xin";
        }
        String trimmed = raw.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        if (!(trimmed.startsWith("http://") || trimmed.startsWith("https://"))) {
            return "https://v.aimj.xin";
        }
        return trimmed;
    }

    private AudioRecord createAudioRecordSafely() {
        if (!hasRecordAudioPermission()) {
            return null;
        }
        try {
            int minBuf = AudioRecord.getMinBufferSize(SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT);
            if (minBuf <= 0) {
                minBuf = FRAME_BYTES * 4;
            }
            int bufferSize = Math.max(minBuf * 2, FRAME_BYTES * 6);
            AudioRecord recorder = new AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                SAMPLE_RATE,
                CHANNEL_CONFIG,
                AUDIO_FORMAT,
                bufferSize
            );
            if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                recorder.release();
                // Fallback to MIC audio source if VOICE_RECOGNITION unavailable
                recorder = new AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    SAMPLE_RATE,
                    CHANNEL_CONFIG,
                    AUDIO_FORMAT,
                    bufferSize
                );
                if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                    recorder.release();
                    return null;
                }
            }
            return recorder;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static void releaseAudioRecordSafely(AudioRecord recorder) {
        if (recorder == null) {
            return;
        }
        try {
            if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                recorder.stop();
            }
        } catch (Throwable ignored) {
            // Ignore stop edge cases
        }
        try {
            recorder.release();
        } catch (Throwable ignored) {
            // Ignore release edge cases
        }
    }

    private static float updateNoiseFloor(float current, float rms) {
        float next = current * 0.96f + rms * 0.04f;
        return Math.max(MIN_NOISE_FLOOR_RMS, Math.min(MAX_NOISE_FLOOR_RMS, next));
    }

    private static void pushPreRoll(ArrayDeque<byte[]> queue, byte[] frame) {
        if (queue.size() >= PRE_ROLL_FRAMES) {
            queue.pollFirst();
        }
        queue.offerLast(frame);
    }

    private static void writeIntLE(byte[] buf, int offset, int value) {
        buf[offset] = (byte) (value & 0xff);
        buf[offset + 1] = (byte) ((value >> 8) & 0xff);
        buf[offset + 2] = (byte) ((value >> 16) & 0xff);
        buf[offset + 3] = (byte) ((value >> 24) & 0xff);
    }

    private static void writeShortLE(byte[] buf, int offset, short value) {
        buf[offset] = (byte) (value & 0xff);
        buf[offset + 1] = (byte) ((value >> 8) & 0xff);
    }

    private static void sleepQuietly(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
    }
}
