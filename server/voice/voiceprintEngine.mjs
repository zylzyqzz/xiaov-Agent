/**
 * Moss Backend Multi-Speaker Voiceprint Verification Engine
 *
 * Zero-external-dependency Node.js ESM speaker verification service compatible with
 * the 24-band log-spaced vocal formant timbre vector (120Hz–3800Hz) produced by
 * `mobile/src/core/voiceprint.ts`, persisted to `server/data/voiceprints.json`.
 *
 * Capabilities:
 * - Multi-speaker management: primary `owner` + unlimited named authorized guests
 *   (e.g. "家人", "朋友"), each individually toggleable via `enabled: true/false`.
 * - Multi-sample enrollment: L2-normalized centroid averaging, outlier frame trimming,
 *   and intra-speaker variance calibration to compute a per-speaker adaptive threshold.
 * - Noise-robust verification: cosine similarity combined with Wiener-entropy
 *   spectral-flatness noise rejection (rejects flat broadband static/hiss even when
 *   non-negative cosine similarity appears moderate).
 * - Local engine probe: detects whether local Python `sherpa_onnx` / `modelscope`
 *   CAM++ is installed, honestly reporting `spectral-centroid-v2` (active zero-setup
 *   engine) vs `cam++-onnx` (drop-in upgrade documented in `docs/VOICEPRINT_UPGRADE.md`).
 *
 * NOTE: Never calls Alibaba DashScope (DashScope is reserved exclusively for Qwen3-TTS).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const BAND_COUNT = 24;
export const DEFAULT_THRESHOLD = 0.84;
export const MIN_ADAPTIVE_THRESHOLD = 0.78;
export const MAX_ADAPTIVE_THRESHOLD = 0.88;
export const MAX_NOISE_SPECTRAL_FLATNESS = 0.85;

const EPSILON = 1e-8;
const STORE_VERSION = 2;
const ACTIVE_VECTOR_ENGINE = 'spectral-centroid-v2';
const UPGRADE_ENGINE = 'cam++-onnx';
const PROBE_CACHE_TTL_MS = 60_000;

const DATA_DIR = path.resolve(import.meta.dirname, '..', 'data');
const MODELS_DIR = path.join(DATA_DIR, 'models');
export const VOICEPRINTS_FILE = path.join(DATA_DIR, 'voiceprints.json');

let cachedEngineInfo = null;
let cachedEngineInfoAt = 0;

function roundNum(value, decimals = 4) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function resolveStorePath() {
  const override = process.env.MOSS_VOICEPRINT_STORE_PATH;
  return override && override.trim() ? path.resolve(override.trim()) : VOICEPRINTS_FILE;
}

function createEmptyStore() {
  return {
    version: STORE_VERSION,
    engine: ACTIVE_VECTOR_ENGINE,
    vectorDim: BAND_COUNT,
    updatedAt: null,
    speakers: [],
  };
}

function readStore() {
  const filePath = resolveStorePath();
  try {
    if (!fs.existsSync(filePath)) return createEmptyStore();
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.speakers)) {
      return createEmptyStore();
    }
    return {
      version: STORE_VERSION,
      engine: parsed.engine || ACTIVE_VECTOR_ENGINE,
      vectorDim: Number.isInteger(parsed.vectorDim) ? parsed.vectorDim : BAND_COUNT,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : null,
      speakers: parsed.speakers.filter(
        (s) => s && typeof s.id === 'string' && Array.isArray(s.centroid) && s.centroid.length === BAND_COUNT
      ),
    };
  } catch {
    return createEmptyStore();
  }
}

function writeStore(store) {
  const filePath = resolveStorePath();
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });

  const payload = JSON.stringify(
    {
      version: STORE_VERSION,
      engine: ACTIVE_VECTOR_ENGINE,
      vectorDim: BAND_COUNT,
      updatedAt: Date.now(),
      speakers: store.speakers,
    },
    null,
    2
  );

  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Fallback direct write on Windows if rename encounters transient file lock
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    fs.writeFileSync(filePath, payload, 'utf8');
  }
}

/**
 * Validate and L2-normalize a 24-band vocal timbre feature vector.
 * Throws a descriptive Error if dimensions, finiteness, or norm are invalid.
 */
export function normalizeVector(vec, expectedDim = BAND_COUNT) {
  if (!Array.isArray(vec) || vec.length !== expectedDim) {
    throw new Error(`Invalid voiceprint vector: expected array of length ${expectedDim}`);
  }
  const clean = new Array(expectedDim);
  let sumSq = 0;
  for (let i = 0; i < expectedDim; i++) {
    const val = Number(vec[i]);
    if (!Number.isFinite(val)) {
      throw new Error(`Invalid voiceprint vector: non-finite value at index ${i}`);
    }
    // Mobile vocal timbre vectors are non-negative magnitude bands; clamp tiny negative drift
    const clamped = val < 0 ? 0 : val;
    clean[i] = clamped;
    sumSq += clamped * clamped;
  }
  const norm = Math.sqrt(sumSq);
  if (norm < EPSILON) {
    throw new Error('Invalid voiceprint vector: zero energy');
  }
  return clean.map((v) => v / norm);
}

/**
 * Cosine similarity between two equal-length vectors (matches mobile/src/core/voiceprint.ts).
 */
export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) {
    return 0;
  }
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const va = Number(a[i]);
    const vb = Number(b[i]);
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return 0;
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Power Spectral Flatness Measure (Wiener Entropy) in [0, 1].
 *   SFM = geomMean(v_i^2) / arithMean(v_i^2)
 * - Values near 1.0 (>= 0.85) indicate flat broadband noise / static / fan hiss.
 * - Peaked vocal formant spectra typically fall in 0.01–0.65.
 */
export function computeSpectralFlatness(vec) {
  if (!Array.isArray(vec) || vec.length === 0) return 1;
  const n = vec.length;
  let sumPower = 0;
  let sumLogPower = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.abs(Number(vec[i]) || 0);
    const power = v * v;
    sumPower += power;
    sumLogPower += Math.log(Math.max(power, EPSILON));
  }
  const arithMean = sumPower / n;
  if (arithMean <= EPSILON) return 1;
  const geomMean = Math.exp(sumLogPower / n);
  return clamp(geomMean / arithMean, 0, 1);
}

/**
 * Compute multi-sample centroid, outlier trimming, intra-speaker variance,
 * and a calibrated per-speaker adaptive verification threshold.
 */
export function computeSpeakerCentroid(rawSamples) {
  if (!Array.isArray(rawSamples) || rawSamples.length === 0) {
    throw new Error('At least one valid 24-band voiceprint sample is required');
  }

  const normalized = rawSamples.map((s) => normalizeVector(s, BAND_COUNT));

  const averageCentroid = (vecs) => {
    const acc = new Array(BAND_COUNT).fill(0);
    for (const v of vecs) {
      for (let i = 0; i < BAND_COUNT; i++) acc[i] += v[i];
    }
    return normalizeVector(acc, BAND_COUNT);
  };

  let inliers = normalized;
  let centroid = averageCentroid(inliers);

  // Trim extreme outlier frames (e.g., transient cough/click) when enough samples exist
  if (normalized.length >= 5) {
    const scored = normalized.map((v) => ({ v, sim: cosineSimilarity(v, centroid) }));
    const sortedSims = scored.map((item) => item.sim).sort((a, b) => a - b);
    const medianSim = sortedSims[Math.floor(sortedSims.length / 2)];
    const cutoff = Math.max(0.65, medianSim - 0.25);
    const kept = scored.filter((item) => item.sim >= cutoff).map((item) => item.v);
    if (kept.length >= Math.ceil(normalized.length * 0.6)) {
      inliers = kept;
      centroid = averageCentroid(inliers);
    }
  }

  const sims = inliers.map((v) => cosineSimilarity(v, centroid));
  const meanIntraSimilarity = sims.reduce((acc, s) => acc + s, 0) / sims.length;
  const intraVariance =
    sims.reduce((acc, s) => {
      const diff = s - meanIntraSimilarity;
      return acc + diff * diff;
    }, 0) / sims.length;
  const intraStd = Math.sqrt(intraVariance);

  // Adaptive per-speaker threshold calibration:
  // - Single sample: default mobile threshold (0.84)
  // - Multi-sample: tighter threshold for consistent voices, slightly more tolerant
  //   for expressive voices with wider intra-speaker spread, clamped to [0.78, 0.88]
  let adaptiveThreshold = DEFAULT_THRESHOLD;
  if (inliers.length >= 2) {
    const margin = Math.max(0.06, 2.2 * intraStd + 0.04);
    adaptiveThreshold = clamp(meanIntraSimilarity - margin, MIN_ADAPTIVE_THRESHOLD, MAX_ADAPTIVE_THRESHOLD);
  }

  const spectralFlatness = computeSpectralFlatness(centroid);

  return {
    centroid: centroid.map((v) => roundNum(v, 6)),
    sampleCount: inliers.length,
    totalSubmittedSamples: normalized.length,
    meanIntraSimilarity: roundNum(meanIntraSimilarity, 4),
    intraStd: roundNum(intraStd, 4),
    intraVariance: roundNum(intraVariance, 6),
    adaptiveThreshold: roundNum(adaptiveThreshold, 4),
    spectralFlatness: roundNum(spectralFlatness, 4),
  };
}

function toSpeakerSummary(speaker, includeVectors = false) {
  const summary = {
    id: speaker.id,
    name: speaker.name,
    role: speaker.role,
    enabled: Boolean(speaker.enabled),
    vectorDim: speaker.vectorDim || BAND_COUNT,
    sampleCount: speaker.sampleCount || 1,
    adaptiveThreshold: roundNum(speaker.adaptiveThreshold ?? DEFAULT_THRESHOLD, 4),
    meanIntraSimilarity: roundNum(speaker.meanIntraSimilarity ?? 1, 4),
    intraStd: roundNum(speaker.intraStd ?? 0, 4),
    intraVariance: roundNum(speaker.intraVariance ?? 0, 6),
    spectralFlatness: roundNum(speaker.spectralFlatness ?? computeSpectralFlatness(speaker.centroid), 4),
    enrolledAt: speaker.enrolledAt || null,
    updatedAt: speaker.updatedAt || null,
  };
  if (includeVectors) {
    summary.centroid = speaker.centroid;
  }
  return summary;
}

function summarizeCounts(speakers) {
  const owner = speakers.find((s) => s.role === 'owner' || s.id === 'owner') || null;
  const guests = speakers.filter((s) => s.role !== 'owner' && s.id !== 'owner');
  const authorizedCount = speakers.filter((s) => Boolean(s.enabled)).length;
  const enabledGuestCount = guests.filter((s) => Boolean(s.enabled)).length;
  return {
    hasOwner: Boolean(owner),
    ownerEnabled: Boolean(owner && owner.enabled),
    authorizedCount,
    guestCount: guests.length,
    enabledGuestCount,
    totalCount: speakers.length,
  };
}

function sortSpeakers(speakers) {
  return [...speakers].sort((a, b) => {
    const aOwner = a.role === 'owner' || a.id === 'owner' ? 0 : 1;
    const bOwner = b.role === 'owner' || b.id === 'owner' ? 0 : 1;
    if (aOwner !== bOwner) return aOwner - bOwner;
    return (a.enrolledAt || 0) - (b.enrolledAt || 0);
  });
}

/**
 * List enrolled speakers with metadata (omits raw 24-band arrays by default).
 */
export function listSpeakers({ includeVectors = false } = {}) {
  const store = readStore();
  const sorted = sortSpeakers(store.speakers);
  const counts = summarizeCounts(sorted);
  const engineInfo = getVoiceprintEngineInfo();

  return {
    speakers: sorted.map((s) => toSpeakerSummary(s, includeVectors)),
    ...counts,
    engine: engineInfo.engine,
    updatedAt: store.updatedAt,
  };
}

/**
 * Retrieve a single speaker by ID.
 */
export function getSpeaker(id, { includeVector = false } = {}) {
  const store = readStore();
  const found = store.speakers.find((s) => s.id === String(id || '').trim());
  return found ? toSpeakerSummary(found, includeVector) : null;
}

/**
 * Enroll or update a speaker (`owner` or named authorized `guest`).
 *
 * Accepts either:
 * - `samples`: array of 24-band vectors (multi-sample centroid + variance calibration), or
 * - `vector`: single 24-band vector (e.g., averaged vector from `enrollOwnerVoiceprint()`).
 */
export function enrollSpeaker({
  id,
  name,
  role,
  vector,
  samples,
  enabled = true,
  threshold,
} = {}) {
  const rawId = typeof id === 'string' ? id.trim() : '';
  const normalizedRole =
    role === 'owner' || rawId === 'owner' ? 'owner' : 'guest';
  const resolvedId =
    normalizedRole === 'owner'
      ? 'owner'
      : rawId || `guest_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const resolvedName =
    typeof name === 'string' && name.trim()
      ? name.trim()
      : normalizedRole === 'owner'
        ? '主人'
        : '授权访客';

  // Prefer multi-sample frames when provided; fall back to single vector
  let inputSamples = [];
  if (Array.isArray(samples) && samples.length > 0) {
    inputSamples = samples;
  } else if (Array.isArray(vector) && vector.length > 0) {
    inputSamples = [vector];
  } else {
    throw new Error('enrollSpeaker requires either `vector` or non-empty `samples`');
  }

  const stats = computeSpeakerCentroid(inputSamples);

  if (stats.spectralFlatness >= MAX_NOISE_SPECTRAL_FLATNESS) {
    throw new Error(
      `Enrollment rejected: audio looks like flat broadband noise (spectralFlatness=${stats.spectralFlatness} >= ${MAX_NOISE_SPECTRAL_FLATNESS})`
    );
  }

  const explicitThreshold =
    typeof threshold === 'number' && Number.isFinite(threshold) && threshold >= 0.5 && threshold <= 0.99
      ? roundNum(threshold, 4)
      : null;

  const store = readStore();
  const now = Date.now();
  const existingIdx = store.speakers.findIndex((s) => s.id === resolvedId);
  const existing = existingIdx >= 0 ? store.speakers[existingIdx] : null;

  const record = {
    id: resolvedId,
    name: resolvedName,
    role: normalizedRole,
    enabled: Boolean(enabled),
    vectorDim: BAND_COUNT,
    centroid: stats.centroid,
    sampleCount: stats.sampleCount,
    meanIntraSimilarity: stats.meanIntraSimilarity,
    intraStd: stats.intraStd,
    intraVariance: stats.intraVariance,
    adaptiveThreshold: explicitThreshold ?? stats.adaptiveThreshold,
    spectralFlatness: stats.spectralFlatness,
    enrolledAt: existing?.enrolledAt || now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    store.speakers[existingIdx] = record;
  } else {
    store.speakers.push(record);
  }

  writeStore(store);

  const counts = summarizeCounts(store.speakers);
  return {
    ok: true,
    speaker: toSpeakerSummary(record, false),
    ...counts,
  };
}

/**
 * Enable or disable an enrolled speaker without deleting their voiceprint.
 */
export function setSpeakerEnabled(id, enabled) {
  const targetId = String(id || '').trim();
  const store = readStore();
  const speaker = store.speakers.find((s) => s.id === targetId);
  if (!speaker) {
    return {
      ok: false,
      error: `Speaker "${targetId}" not found`,
      speaker: null,
      ...summarizeCounts(store.speakers),
    };
  }

  speaker.enabled = Boolean(enabled);
  speaker.updatedAt = Date.now();
  writeStore(store);

  return {
    ok: true,
    speaker: toSpeakerSummary(speaker, false),
    ...summarizeCounts(store.speakers),
  };
}

/**
 * Permanently delete an enrolled speaker voiceprint.
 */
export function deleteSpeaker(id) {
  const targetId = String(id || '').trim();
  const store = readStore();
  const idx = store.speakers.findIndex((s) => s.id === targetId);
  if (idx < 0) {
    return {
      ok: false,
      error: `Speaker "${targetId}" not found`,
      deleted: null,
      ...summarizeCounts(store.speakers),
    };
  }

  const [removed] = store.speakers.splice(idx, 1);
  writeStore(store);

  return {
    ok: true,
    deleted: toSpeakerSummary(removed, false),
    ...summarizeCounts(store.speakers),
  };
}

/**
 * Verify a live vocal timbre vector (or multi-frame samples) against ALL currently
 * enabled enrolled speakers (`owner` + enabled authorized guests).
 *
 * Rejects flat broadband noise/static via spectral flatness even when raw cosine
 * similarity against a speaker centroid happens to be moderate.
 */
export function verifySpeaker({ vector, samples, thresholdOverride } = {}) {
  const hasOverride =
    typeof thresholdOverride === 'number' &&
    Number.isFinite(thresholdOverride) &&
    thresholdOverride > 0 &&
    thresholdOverride <= 1;
  const fallbackThreshold = hasOverride ? roundNum(thresholdOverride, 4) : DEFAULT_THRESHOLD;

  // 1. Validate & normalize input vector (or filter/aggregate multi-frame samples)
  let queryVector = null;
  let spectralFlatness = 1;

  try {
    if (Array.isArray(samples) && samples.length > 0) {
      const normalizedFrames = samples.map((s) => normalizeVector(s, BAND_COUNT));
      const voicedFrames = normalizedFrames.filter(
        (frame) => computeSpectralFlatness(frame) < MAX_NOISE_SPECTRAL_FLATNESS
      );
      if (voicedFrames.length === 0) {
        const avgFlatness =
          normalizedFrames.reduce((acc, f) => acc + computeSpectralFlatness(f), 0) /
          normalizedFrames.length;
        return {
          accepted: false,
          matchedSpeaker: null,
          bestScore: 0,
          threshold: fallbackThreshold,
          reason: 'noise_rejected_flat_spectrum',
          spectralFlatness: roundNum(avgFlatness, 4),
          engine: ACTIVE_VECTOR_ENGINE,
          candidatesEvaluated: 0,
        };
      }
      const centroidInfo = computeSpeakerCentroid(voicedFrames);
      queryVector = centroidInfo.centroid;
      spectralFlatness = centroidInfo.spectralFlatness;
    } else if (Array.isArray(vector) && vector.length > 0) {
      queryVector = normalizeVector(vector, BAND_COUNT);
      spectralFlatness = computeSpectralFlatness(queryVector);
    } else {
      return {
        accepted: false,
        matchedSpeaker: null,
        bestScore: 0,
        threshold: fallbackThreshold,
        reason: 'invalid_vector',
        spectralFlatness: 1,
        engine: ACTIVE_VECTOR_ENGINE,
        candidatesEvaluated: 0,
      };
    }
  } catch (err) {
    return {
      accepted: false,
      matchedSpeaker: null,
      bestScore: 0,
      threshold: fallbackThreshold,
      reason: 'invalid_vector',
      detail: err.message,
      spectralFlatness: 1,
      engine: ACTIVE_VECTOR_ENGINE,
      candidatesEvaluated: 0,
    };
  }

  const store = readStore();
  const enabledSpeakers = sortSpeakers(store.speakers).filter((s) => Boolean(s.enabled));

  // 2. Spectral-flatness broadband noise gate (rejects flat static even if cosine is moderate/high)
  if (spectralFlatness >= MAX_NOISE_SPECTRAL_FLATNESS) {
    let rawBest = 0;
    for (const speaker of enabledSpeakers) {
      const sim = cosineSimilarity(queryVector, speaker.centroid);
      if (sim > rawBest) rawBest = sim;
    }
    return {
      accepted: false,
      matchedSpeaker: null,
      bestScore: roundNum(rawBest, 4),
      threshold: fallbackThreshold,
      reason: 'noise_rejected_flat_spectrum',
      spectralFlatness: roundNum(spectralFlatness, 4),
      engine: ACTIVE_VECTOR_ENGINE,
      candidatesEvaluated: enabledSpeakers.length,
    };
  }

  // 3. Check speaker pool availability
  if (store.speakers.length === 0) {
    return {
      accepted: false,
      matchedSpeaker: null,
      bestScore: 0,
      threshold: fallbackThreshold,
      reason: 'no_enrolled_speakers',
      spectralFlatness: roundNum(spectralFlatness, 4),
      engine: ACTIVE_VECTOR_ENGINE,
      candidatesEvaluated: 0,
    };
  }

  if (enabledSpeakers.length === 0) {
    return {
      accepted: false,
      matchedSpeaker: null,
      bestScore: 0,
      threshold: fallbackThreshold,
      reason: 'no_enabled_speakers',
      spectralFlatness: roundNum(spectralFlatness, 4),
      engine: ACTIVE_VECTOR_ENGINE,
      candidatesEvaluated: 0,
    };
  }

  // 4. Evaluate cosine similarity against every enabled speaker's calibrated threshold
  const evaluations = enabledSpeakers.map((speaker) => {
    const score = cosineSimilarity(queryVector, speaker.centroid);
    const speakerThreshold = hasOverride
      ? thresholdOverride
      : Number.isFinite(speaker.adaptiveThreshold)
        ? speaker.adaptiveThreshold
        : DEFAULT_THRESHOLD;
    const passed = score >= speakerThreshold;
    return {
      speaker,
      score,
      threshold: speakerThreshold,
      margin: score - speakerThreshold,
      passed,
    };
  });

  const passing = evaluations.filter((e) => e.passed);
  if (passing.length > 0) {
    passing.sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
      const aOwner = a.speaker.role === 'owner' ? 0 : 1;
      const bOwner = b.speaker.role === 'owner' ? 0 : 1;
      if (aOwner !== bOwner) return aOwner - bOwner;
      return b.margin - a.margin;
    });
    const winner = passing[0];
    return {
      accepted: true,
      matchedSpeaker: {
        id: winner.speaker.id,
        name: winner.speaker.name,
        role: winner.speaker.role,
      },
      bestScore: roundNum(winner.score, 4),
      threshold: roundNum(winner.threshold, 4),
      reason: winner.speaker.role === 'owner' ? 'matched_owner' : 'matched_authorized_guest',
      spectralFlatness: roundNum(spectralFlatness, 4),
      engine: ACTIVE_VECTOR_ENGINE,
      candidatesEvaluated: enabledSpeakers.length,
    };
  }

  // None passed — report closest candidate for transparent diagnostics
  evaluations.sort((a, b) => b.score - a.score);
  const closest = evaluations[0];
  return {
    accepted: false,
    matchedSpeaker: null,
    bestScore: roundNum(closest.score, 4),
    threshold: roundNum(closest.threshold, 4),
    reason: 'below_threshold',
    spectralFlatness: roundNum(spectralFlatness, 4),
    engine: ACTIVE_VECTOR_ENGINE,
    candidatesEvaluated: enabledSpeakers.length,
  };
}

function findLocalCamppModel() {
  const explicit = process.env.MOSS_CAMPP_MODEL_PATH;
  if (explicit && explicit.trim() && fs.existsSync(explicit.trim())) {
    return path.resolve(explicit.trim());
  }
  try {
    if (!fs.existsSync(MODELS_DIR)) return null;
    const entries = fs.readdirSync(MODELS_DIR);
    const match = entries.find((f) => /campplus.*\.onnx$/i.test(f));
    return match ? path.join(MODELS_DIR, match) : null;
  } catch {
    return null;
  }
}

function probeLocalPythonEngines() {
  const probeScript =
    'import importlib.util, json, sys; print(json.dumps({"python": sys.version.split()[0], "sherpa_onnx": importlib.util.find_spec("sherpa_onnx") is not None, "onnxruntime": importlib.util.find_spec("onnxruntime") is not None, "modelscope": importlib.util.find_spec("modelscope") is not None}))';

  const candidates = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
  for (const bin of candidates) {
    try {
      const args = bin === 'py' ? ['-3', '-c', probeScript] : ['-c', probeScript];
      const out = execFileSync(bin, args, {
        encoding: 'utf8',
        timeout: 1800,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const parsed = JSON.parse(String(out || '').trim());
      if (parsed && typeof parsed === 'object') {
        return {
          pythonAvailable: true,
          pythonCommand: bin,
          pythonVersion: parsed.python || null,
          sherpaOnnxInstalled: Boolean(parsed.sherpa_onnx),
          onnxRuntimeInstalled: Boolean(parsed.onnxruntime),
          modelscopeInstalled: Boolean(parsed.modelscope),
        };
      }
    } catch {
      // Try next Python binary candidate
    }
  }

  return {
    pythonAvailable: false,
    pythonCommand: null,
    pythonVersion: null,
    sherpaOnnxInstalled: false,
    onnxRuntimeInstalled: false,
    modelscopeInstalled: false,
  };
}

/**
 * Probe local machine for optional Sherpa-ONNX / ModelScope CAM++ speaker verification
 * availability (100% local, zero cloud calls). Honestly reports `"spectral-centroid-v2"`
 * when zero-setup mode is active vs `"cam++-onnx"` when local CAM++ runtime & model are ready.
 */
export function getVoiceprintEngineInfo({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedEngineInfo && now - cachedEngineInfoAt < PROBE_CACHE_TTL_MS) {
    return cachedEngineInfo;
  }

  const py = probeLocalPythonEngines();
  const camppModelPath = findLocalCamppModel();
  const camppModelFound = Boolean(camppModelPath);
  const readyForCampp = Boolean(
    (py.sherpaOnnxInstalled && camppModelFound) || py.modelscopeInstalled
  );

  const info = {
    engine: readyForCampp ? UPGRADE_ENGINE : ACTIVE_VECTOR_ENGINE,
    activeVectorEngine: ACTIVE_VECTOR_ENGINE,
    vectorDim: BAND_COUNT,
    defaultThreshold: DEFAULT_THRESHOLD,
    adaptiveThresholdRange: [MIN_ADAPTIVE_THRESHOLD, MAX_ADAPTIVE_THRESHOLD],
    maxNoiseSpectralFlatness: MAX_NOISE_SPECTRAL_FLATNESS,
    upgradeEngine: UPGRADE_ENGINE,
    upgradeDoc: 'docs/VOICEPRINT_UPGRADE.md',
    localProbe: {
      ...py,
      camppModelFound,
      camppModelPath,
      readyForCampp,
    },
    checkedAt: now,
  };

  cachedEngineInfo = info;
  cachedEngineInfoAt = now;
  return info;
}
