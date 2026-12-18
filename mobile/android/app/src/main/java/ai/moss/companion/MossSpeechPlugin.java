package ai.moss.companion;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.text.TextUtils;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

/**
 * Android Native SpeechRecognizer Plugin for Moss V2.0.
 * Provides reliable system speech recognition on domestic Android phones
 * where WebView's webkitSpeechRecognition is missing or non-functional.
 */
@CapacitorPlugin(
    name = "MossSpeech",
    permissions = {
        @Permission(
            alias = "microphone",
            strings = { Manifest.permission.RECORD_AUDIO }
        )
    }
)
public class MossSpeechPlugin extends Plugin {

    private SpeechRecognizer speechRecognizer;
    private boolean isListening = false;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        boolean available = false;
        try {
            available = SpeechRecognizer.isRecognitionAvailable(getContext());
        } catch (Exception ignored) {
            available = false;
        }
        JSObject res = new JSObject();
        res.put("available", available);
        call.resolve(res);
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
            return;
        }
        beginNativeListening(call);
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            beginNativeListening(call);
        } else {
            emitError(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS, "Microphone permission denied");
            call.reject("RECORD_AUDIO permission denied");
        }
    }

    private void beginNativeListening(PluginCall call) {
        final String lang = call.getString("lang", "zh-CN").trim();
        final String effectiveLang = lang.isEmpty() ? "zh-CN" : lang;

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            Context context = getContext();
            if (!SpeechRecognizer.isRecognitionAvailable(context)) {
                emitError(-1, "Android SpeechRecognizer service is not available on this device");
                call.reject("Android SpeechRecognizer service unavailable");
                return;
            }

            try {
                destroyRecognizerLocked();

                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(context);
                speechRecognizer.setRecognitionListener(new RecognitionListener() {
                    @Override
                    public void onReadyForSpeech(Bundle params) {
                        isListening = true;
                        emitState("listening");
                    }

                    @Override
                    public void onBeginningOfSpeech() {
                        // Speech started
                    }

                    @Override
                    public void onRmsChanged(float rmsdB) {
                        // Optional RMS level
                    }

                    @Override
                    public void onBufferReceived(byte[] buffer) {
                        // Not needed
                    }

                    @Override
                    public void onEndOfSpeech() {
                        // Wait for final results or error callback
                    }

                    @Override
                    public void onError(int error) {
                        isListening = false;
                        emitError(error, describeSpeechError(error));
                        emitState("idle");
                    }

                    @Override
                    public void onResults(Bundle results) {
                        isListening = false;
                        String text = extractBestText(results);
                        if (!text.isEmpty()) {
                            JSObject payload = new JSObject();
                            payload.put("text", text);
                            notifyListeners("onFinalResult", payload);
                        }
                        emitState("idle");
                    }

                    @Override
                    public void onPartialResults(Bundle partialResults) {
                        String text = extractBestText(partialResults);
                        if (!text.isEmpty()) {
                            JSObject payload = new JSObject();
                            payload.put("text", text);
                            notifyListeners("onPartialResult", payload);
                        }
                    }

                    @Override
                    public void onEvent(int eventType, Bundle params) {
                        // Reserved
                    }
                });

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, effectiveLang);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, effectiveLang);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
                intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.getPackageName());

                speechRecognizer.startListening(intent);
                isListening = true;
                emitState("listening");

                JSObject res = new JSObject();
                res.put("started", true);
                res.put("lang", effectiveLang);
                call.resolve(res);
            } catch (Exception e) {
                isListening = false;
                destroyRecognizerLocked();
                emitError(-2, "Failed to start native speech recognizer: " + e.getMessage());
                emitState("idle");
                call.reject("Failed to start speech recognition: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        activity.runOnUiThread(() -> {
            destroyRecognizerLocked();
            isListening = false;
            emitState("idle");

            JSObject res = new JSObject();
            res.put("stopped", true);
            call.resolve(res);
        });
    }

    @Override
    protected void handleOnDestroy() {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(this::destroyRecognizerLocked);
        } else {
            destroyRecognizerLocked();
        }
        super.handleOnDestroy();
    }

    private void destroyRecognizerLocked() {
        if (speechRecognizer != null) {
            try {
                if (isListening) {
                    speechRecognizer.stopListening();
                }
                speechRecognizer.cancel();
                speechRecognizer.destroy();
            } catch (Exception ignored) {
                // Ignore teardown exceptions
            }
            speechRecognizer = null;
        }
    }

    private void emitState(String state) {
        JSObject payload = new JSObject();
        payload.put("state", state);
        notifyListeners("onState", payload);
    }

    private void emitError(int code, String message) {
        JSObject payload = new JSObject();
        payload.put("code", code);
        payload.put("message", message);
        notifyListeners("onError", payload);
    }

    private static String extractBestText(Bundle bundle) {
        if (bundle == null) {
            return "";
        }
        ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty()) {
            return "";
        }
        for (String item : matches) {
            if (!TextUtils.isEmpty(item) && !item.trim().isEmpty()) {
                return item.trim();
            }
        }
        return "";
    }

    private static String describeSpeechError(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_AUDIO:
                return "Audio recording error";
            case SpeechRecognizer.ERROR_CLIENT:
                return "Client side error";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Insufficient microphone permissions";
            case SpeechRecognizer.ERROR_NETWORK:
                return "Network error during speech recognition";
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "Speech recognition network timeout";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "No speech match detected";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "Speech recognizer service is busy";
            case SpeechRecognizer.ERROR_SERVER:
                return "Speech recognition server error";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "No speech input detected";
            default:
                return "Speech recognition error (" + code + ")";
        }
    }
}
