# Moss Voiceprint Backend Engine & Local CAM++ Upgrade Guide

## 1. Active Zero-Setup Engine: `spectral-centroid-v2`

Implemented in [`server/voice/voiceprintEngine.mjs`](../server/voice/voiceprintEngine.mjs) with **zero external npm dependencies** and **zero cloud calls** (Alibaba DashScope is strictly reserved for Qwen3-TTS voice synthesis and is never called by the voiceprint subsystem).

### Mobile Vector Compatibility (`mobile/src/core/voiceprint.ts`)

The mobile Web Audio pipeline extracts a **24-band log-spaced vocal formant vector (120Hz–3800Hz)**:
1. 2048-point FFT magnitude bins grouped into 24 logarithmically spaced bands from `120 Hz` to `3800 Hz`.
2. Soft mean-centering: `centered[b] = max(0, bands[b] - 0.45 * mean)`.
3. L2 normalization (`||v||_2 = 1`, non-negative timbre envelope, volume-invariant).

### Backend Upgrades Over Single-Vector Client Matching

| Capability | Details |
|---|---|
| **Multi-Speaker Store** | Persisted atomically to `server/data/voiceprints.json`. Supports one primary `owner` (`id: "owner"`, `role: "owner"`) plus unlimited named authorized guests (`role: "guest"`, e.g. `"家人"`, `"朋友"`), each independently toggleable via `enabled: true \| false` without re-enrollment. |
| **Multi-Sample Centroid & Outlier Trimming** | `enrollSpeaker({ samples })` normalizes every frame, trims extreme transient outlier frames when `>= 5` samples are submitted, and averages the L2-normalized centroid. |
| **Intra-Speaker Variance Calibration** | Measures mean intra-speaker cosine similarity ($\mu$) and standard deviation ($\sigma$) across enrollment frames, automatically calibrating each speaker's `adaptiveThreshold` in `[0.78, 0.88]` (default `0.84` for single-vector enrollment). Tight voices receive a stricter threshold; expressive voices receive a slightly more tolerant threshold. |
| **Spectral-Flatness Noise Gate** | Computes Power Spectral Flatness (Wiener Entropy) $\text{SFM} = \text{GM}(v_i^2) / \text{AM}(v_i^2) \in [0, 1]$. Rejects flat broadband static, fan hiss, and white noise (`SFM >= 0.85`) both at enrollment and at verification—even when non-negative cosine similarity against a speaker centroid happens to be moderate (`0.70–0.85`). |

---

## 2. Backend Module API & Persistence Schema

### Persisted File: `server/data/voiceprints.json`

```json
{
  "version": 2,
  "engine": "spectral-centroid-v2",
  "vectorDim": 24,
  "updatedAt": 1734365000000,
  "speakers": [
    {
      "id": "owner",
      "name": "主人",
      "role": "owner",
      "enabled": true,
      "vectorDim": 24,
      "centroid": [0.0, 0.1421, "...24 floats..."],
      "sampleCount": 6,
      "meanIntraSimilarity": 0.9986,
      "intraStd": 0.0004,
      "intraVariance": 0,
      "adaptiveThreshold": 0.88,
      "spectralFlatness": 0.0098,
      "enrolledAt": 1734365000000,
      "updatedAt": 1734365000000
    }
  ]
}
```

### Exported Functions (`server/voice/voiceprintEngine.mjs`)

- **`listSpeakers({ includeVectors = false } = {})`**
  Returns `{ speakers, hasOwner, ownerEnabled, authorizedCount, guestCount, enabledGuestCount, totalCount, engine, updatedAt }`. Raw 24-band `centroid` arrays are omitted by default so API responses stay lightweight.
- **`enrollSpeaker({ id, name, role, vector, samples, enabled = true, threshold })`**
  Enrolls or updates `owner` or a named `guest`. Accepts either a single 24-band `vector` or an array of 24-band `samples`. Rejects invalid dimensions, zero-energy vectors, and flat broadband noise.
- **`setSpeakerEnabled(id, enabled)`**
  Toggles `enabled` for any speaker and persists immediately.
- **`deleteSpeaker(id)`**
  Permanently deletes an enrolled speaker by ID.
- **`verifySpeaker({ vector, samples, thresholdOverride })`**
  Evaluates a live 24-band `vector` (or multi-frame `samples`, automatically filtering out flat-noise frames) against all enabled speakers (`owner` + enabled guests). Returns:
  ```js
  {
    accepted: boolean,
    matchedSpeaker: { id: string, name: string, role: 'owner' | 'guest' } | null,
    bestScore: number,
    threshold: number,
    reason: 'matched_owner' | 'matched_authorized_guest' | 'below_threshold' | 'noise_rejected_flat_spectrum' | 'no_enrolled_speakers' | 'no_enabled_speakers' | 'invalid_vector',
    spectralFlatness: number,
    engine: 'spectral-centroid-v2',
    candidatesEvaluated: number,
  }
  ```
- **`getVoiceprintEngineInfo({ forceRefresh = false } = {})`**
  Runs a fast (~30ms, cached for 60s) local-only probe checking Python, `sherpa_onnx`, `onnxruntime`, `modelscope`, and local CAM++ `.onnx` files. Honestly reports `engine: "spectral-centroid-v2"` when zero-setup mode is active vs `"cam++-onnx"` when local CAM++ dependencies and model weights are present.

### Suggested HTTP Wiring (for `server/index.mjs`)

| Route | Method | Handler |
|---|---|---|
| `/api/voiceprint/speakers` | `GET` | `listSpeakers()` + `getVoiceprintEngineInfo()` |
| `/api/voiceprint/enroll` | `POST` | `enrollSpeaker(body)` |
| `/api/voiceprint/speaker/toggle` | `POST` | `setSpeakerEnabled(body.id, body.enabled)` |
| `/api/voiceprint/speaker/delete` | `POST` | `deleteSpeaker(body.id)` |
| `/api/voiceprint/verify` | `POST` | `verifySpeaker(body)` |

---

## 3. Drop-In Local Upgrade Path: `cam++-onnx` (3D-Speaker CAM++)

`spectral-centroid-v2` runs instantaneously in any browser + Node.js setup with zero native installs, making it ideal for V1. When you want **far-field, multi-person, studio-grade Mandarin/English speaker verification** (resistant to whispering, emotional tone shifts, and overlapping room chatter), upgrade locally to **3D-Speaker CAM++** via `sherpa-onnx` (still 100% local CPU, zero cloud APIs).

### Why CAM++ via Sherpa-ONNX?

- Trained specifically on large-scale Mandarin + multilingual speech (`3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx`, ~28 MB).
- Extracts 512-dimensional speaker embeddings on CPU in ~20–40 ms per utterance.
- Runs offline via ONNX Runtime without PyTorch or GPU requirements.

### Step 1: Install Local Runtime

```powershell
# Recommended lightweight path (no PyTorch needed):
pip install sherpa-onnx soundfile numpy

# Optional alternative (full Alibaba 3D-Speaker ModelScope pipeline):
# pip install modelscope torchaudio
```

### Step 2: Download CAM++ ONNX Weights Locally

Place the pretrained 3D-Speaker CAM++ ONNX model in `server/data/models/` (or set `MOSS_CAMPP_MODEL_PATH` in `server/.env`):

```powershell
New-Item -ItemType Directory -Force server\data\models | Out-Null
# Download 3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx from k2-fsa/sherpa-onnx releases:
curl.exe -L -o server\data\models\3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx `
  https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx
```

Once both `sherpa_onnx` and the `.onnx` model file are present, `getVoiceprintEngineInfo({ forceRefresh: true })` automatically flips:
- `localProbe.sherpaOnnxInstalled: true`
- `localProbe.camppModelFound: true`
- `localProbe.readyForCampp: true`
- `engine: "cam++-onnx"`

### Step 3: Drop-In Audio Embedding Bridge (V2 Architecture)

1. **Mobile Client**: Alongside the live 24-band Web Audio monitor (which remains useful for ultra-low-latency VAD & RMS metering), record a 1.5–3s 16kHz mono PCM/WAV snippet during enrollment and wake utterances and POST it to the backend.
2. **Backend Worker**: Spawn a persistent local Python `sherpa_onnx.SpeakerEmbeddingExtractor` worker (communicating over newline-delimited JSON on stdin/stdout, never invoking DashScope):
   ```python
   import sherpa_onnx
   config = sherpa_onnx.SpeakerEmbeddingExtractorConfig(
       model="server/data/models/3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx",
       num_threads=2,
       provider="cpu",
   )
   extractor = sherpa_onnx.SpeakerEmbeddingExtractor(config)
   stream = extractor.create_stream()
   stream.accept_waveform(sample_rate=16000, waveform=samples_float32)
   stream.input_finished()
   embedding = extractor.compute(stream)  # 512-D L2-normalizable vector
   ```
3. **Dual-Field Storage**: Store `camppEmbedding` (512-D) next to `centroid` (24-D) on each speaker record in `server/data/voiceprints.json`. When an utterance arrives with raw audio and `readyForCampp === true`, score against `camppEmbedding` (typical threshold `0.62–0.70`); otherwise fall back transparently to `spectral-centroid-v2`.

---

## 4. Automated Verification Results

Verified on Windows host (`Node.js v26.13.1`, Python `3.12.10` with `onnxruntime` installed, `sherpa_onnx` / `modelscope` not installed):

- `node --check server/voice/voiceprintEngine.mjs` → **Exit 0 (PASS)**
- **Engine Probe (`getVoiceprintEngineInfo`)**: Honestly reported `engine: "spectral-centroid-v2"`, `localProbe.pythonVersion: "3.12.10"`, `sherpaOnnxInstalled: false`, `onnxRuntimeInstalled: true`, `modelscopeInstalled: false`, `camppModelFound: false`, `readyForCampp: false`.
- **Owner Multi-Sample Enrollment & Persistence**: Enrolled 6 owner formant samples + 1 transient outlier frame → outlier trimmed (`sampleCount: 6`), calibrated `adaptiveThreshold: 0.88`, persisted to `server/data/voiceprints.json`, and `listSpeakers()` omitted raw `centroid` arrays by default (`hasOwner: true`, `authorizedCount: 1`).
- **Same-Speaker Verification**: Live jittered owner vector accepted (`accepted: true`, `bestScore: 0.9966 >= 0.88`, `matchedSpeaker: { id: "owner", name: "主人", role: "owner" }`, `reason: "matched_owner"`).
- **Stranger Rejection**: Shifted formant stranger vector rejected (`accepted: false`, `bestScore: 0.5639 < 0.88`, `reason: "below_threshold"`).
- **Broadband Flat Noise Rejection**: Both pure flat static (`SFM = 1.0`, raw cosine `0.7488`) and jittered broadband static (`SFM = 0.9853`, raw cosine `0.7471`) were rejected even with `thresholdOverride: 0.4` (`reason: "noise_rejected_flat_spectrum"`), and enrolling flat static threw an error.
- **Multi-Speaker Guest Lifecycle**: Enrolled `"家人"` (`role: "guest"`) → accepted when enabled (`authorizedCount: 2`, `bestScore: 0.9962`, `reason: "matched_authorized_guest"`) → rejected when disabled via `setSpeakerEnabled(id, false)` (`authorizedCount: 1`, `bestScore: 0.6222`, `reason: "below_threshold"`) → re-enabled & accepted → cleanly deleted via `deleteSpeaker(id)`.
- **Adaptive Variance Calibration**: High-variance expressive speaker `"朋友"` (`intraStd: 0.0379`) automatically received a more forgiving calibrated threshold (`0.8241`) than the low-variance owner (`0.88`).
- **Cleanup**: Test fixture data removed from `server/data/voiceprints.json` (`Test-Path` confirmed `False`).
