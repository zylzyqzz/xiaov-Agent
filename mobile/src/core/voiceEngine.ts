import { isNativeAndroid, nativePhoneBridge } from './nativeBridge';
import { getActiveApiBase, getOrCreateDeviceId, getRemoteConfig } from './apiClient';
import { getStandaloneConfig } from './localBrainStore';
import { stripStageDirections, transcribeBailianAsr } from './dashscopeDirect';
import type { VoiceBargeInMode } from '../types';

/**
 * Real Audio Playback (Alibaba Qwen3-TTS Flash WAV stream) with live Web Audio AnalyserNode
 * so Moss's mouth & neon glow sync to every millisecond of speech!
 * Plus universal continuous hands-free Chinese speech recognition:
 * - On Android Capacitor APK (all Chinese OEM phones, zero Google SpeechRecognizer dependency)
 *   and any browser without Web Speech API:
 *   Universal Real-Mic Adaptive VAD + 16kHz Mono PCM WAV -> Cloud Qwen3-ASR (`POST /api/asr`).
 * - On desktop browsers with Web Speech API: uses Web Speech API with automatic fallback
 *   to Universal VAD + `/api/asr` if browser speech service is unreachable.
 */

let currentAudio: HTMLAudioElement | null = null;
let outAudioCtx: AudioContext | null = null;
let outAnalyser: AnalyserNode | null = null;
let outFreqBins: Uint8Array<ArrayBuffer> | null = null;
let syntheticSpeakLevel = 0;
let isAudioPlaying = false;
let liveMicLevel = 0;
let externalOutLevel = 0;
let externalTtsStartedAt = 0;
let globalAudioGen = 0;
const speechInterruptors = new Set<() => void>();

export function getGlobalAudioGeneration(): number {
  return globalAudioGen;
}

export function registerSpeechInterruptor(fn: () => void): () => void {
  speechInterruptors.add(fn);
  return () => {
    speechInterruptors.delete(fn);
  };
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function setExternalOutputAudioLevel(level: number): void {
  const n = Number(level);
  externalOutLevel = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

export function markExternalTtsStarted(): void {
  externalTtsStartedAt = nowMs();
}

/**
 * Plays a subtle 55ms soft warm sine chime via Web Audio so voice-ready transitions
 * feel crisp like Siri / NOMI. Silently no-ops if audio is blocked or unavailable.
 */
export function playGentleReadyChime(): void {
  try {
    if (typeof window === 'undefined') return;
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!outAudioCtx || outAudioCtx.state === 'closed') {
      outAudioCtx = new AC();
    }
    const ctx = outAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.055);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  } catch {
    // Gracefully muted if blocked
  }
}

export function getLiveMicLevel(): number {
  return liveMicLevel;
}

export interface PlaybackProgress {
  active: boolean;
  currentTime: number;
  duration: number;
  progress: number;
}

export function getPlaybackProgress(): PlaybackProgress {
  if (!isAudioPlaying || !currentAudio || currentAudio.paused || currentAudio.ended) {
    return { active: false, currentTime: 0, duration: 0, progress: 0 };
  }
  const duration = currentAudio.duration;
  if (!Number.isFinite(duration) || duration <= 0) {
    return { active: false, currentTime: 0, duration: 0, progress: 0 };
  }
  const currentTime = Number.isFinite(currentAudio.currentTime)
    ? Math.max(0, currentAudio.currentTime)
    : 0;
  const progress = Math.max(0, Math.min(1, currentTime / duration));
  return { active: true, currentTime, duration, progress };
}

export function getLiveOutputAudioLevel(): number {
  let internalLevel = 0;
  if (isAudioPlaying) {
    if (outAnalyser && outFreqBins) {
      outAnalyser.getByteTimeDomainData(outFreqBins);
      let sumSq = 0;
      for (let i = 0; i < outFreqBins.length; i++) {
        const v = (outFreqBins[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / outFreqBins.length);
      internalLevel = Math.min(1, rms * 4.4);
    } else {
      // Gentle fallback syllable curve only if browser SpeechSynthesis was used
      const t = nowMs() / 1000;
      syntheticSpeakLevel = Math.max(
        0.05,
        Math.min(0.85, Math.abs(Math.sin(t * 11.5) * 0.55 + Math.sin(t * 18.2) * 0.3))
      );
      internalLevel = syntheticSpeakLevel;
    }
  }
  return Math.max(internalLevel, externalOutLevel);
}

export function stopAllVoiceOutput(opts?: { keepStreamingQueue?: boolean }): void {
  globalAudioGen += 1;
  isAudioPlaying = false;
  externalOutLevel = 0;
  if (currentAudio) {
    const audio = currentAudio;
    currentAudio = null;
    try {
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // ignore
    }
  }
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignore
  }
  if (!opts?.keepStreamingQueue) {
    for (const interruptor of Array.from(speechInterruptors)) {
      try {
        interruptor();
      } catch {
        // ignore interruptor error
      }
    }
  }
  try {
    const bridge = nativePhoneBridge as typeof nativePhoneBridge & {
      stopFloatingPetSpeech?: () => Promise<void>;
    };
    void bridge.stopFloatingPetSpeech?.().catch?.(() => {});
  } catch {
    // ignore native bridge error
  }
}

export function stopSpeaking(): void {
  stopAllVoiceOutput();
}

export function playQwen3Audio(
  audioDataUrl: string | null | undefined,
  fallbackText: string,
  opts: { onStart?: () => void; onEnd?: () => void } = {}
): void {
  const safeFallbackText = stripStageDirections(fallbackText);
  stopAllVoiceOutput();
  const myGen = globalAudioGen;

  if (audioDataUrl) {
    const audio = new Audio(audioDataUrl);
    audio.crossOrigin = 'anonymous';
    currentAudio = audio;

    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!outAudioCtx) outAudioCtx = new AC();
      if (outAudioCtx.state === 'suspended') outAudioCtx.resume().catch(() => {});
      const source = outAudioCtx.createMediaElementSource(audio);
      outAnalyser = outAudioCtx.createAnalyser();
      outAnalyser.fftSize = 256;
      outFreqBins = new Uint8Array(outAnalyser.fftSize);
      source.connect(outAnalyser);
      outAnalyser.connect(outAudioCtx.destination);
    } catch {
      outAnalyser = null;
      outFreqBins = null;
    }

    audio.onplay = () => {
      if (myGen !== globalAudioGen) {
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {
          // ignore
        }
        return;
      }
      isAudioPlaying = true;
      markExternalTtsStarted();
      opts.onStart?.();
    };
    audio.onended = () => {
      if (myGen !== globalAudioGen) return;
      isAudioPlaying = false;
      if (currentAudio === audio) currentAudio = null;
      opts.onEnd?.();
    };
    audio.onerror = () => {
      if (myGen !== globalAudioGen) return;
      isAudioPlaying = false;
      if (currentAudio === audio) currentAudio = null;
      opts.onEnd?.();
    };
    audio.play().catch(() => {
      if (myGen !== globalAudioGen) return;
      isAudioPlaying = false;
      if (currentAudio === audio) currentAudio = null;
      opts.onEnd?.();
    });
    return;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window && safeFallbackText) {
    const u = new SpeechSynthesisUtterance(safeFallbackText);
    u.lang = 'zh-CN';
    u.onstart = () => {
      if (myGen !== globalAudioGen) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        return;
      }
      isAudioPlaying = true;
      markExternalTtsStarted();
      opts.onStart?.();
    };
    u.onend = () => {
      if (myGen !== globalAudioGen) return;
      isAudioPlaying = false;
      opts.onEnd?.();
    };
    u.onerror = () => {
      if (myGen !== globalAudioGen) return;
      isAudioPlaying = false;
      opts.onEnd?.();
    };
    window.speechSynthesis.speak(u);
  } else if (myGen === globalAudioGen) {
    opts.onEnd?.();
  }
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onend: (() => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onresult: ((ev: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

function getSpeechCtor(): SpeechCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function hasGetUserMedia(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
  );
}

function formatMicErrorMessage(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return '请在手机系统设置或弹窗中允许 Moss 使用麦克风权限';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return '未检测到可用麦克风设备，请检查手机麦克风';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return '麦克风正被其他应用占用，请稍后重试';
  }
  return err instanceof Error && err.message
    ? `无法启动麦克风：${err.message}`
    : '请在手机系统设置或弹窗中允许 Moss 使用麦克风权限';
}

async function openMicStream(): Promise<MediaStream> {
  const preferred: MediaStreamConstraints = {
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  };

  try {
    return await navigator.mediaDevices.getUserMedia(preferred);
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    }
    if (name === 'NotReadableError' || name === 'AbortError') {
      await new Promise((r) => window.setTimeout(r, 320));
      return await navigator.mediaDevices.getUserMedia(preferred);
    }
    throw err;
  }
}

/**
 * Explicitly triggers and verifies real microphone permission via `getUserMedia`.
 * Releases tracks immediately so continuous listening can attach cleanly afterwards.
 */
export async function requestMicrophonePermission(): Promise<{ granted: boolean; error?: string }> {
  if (!hasGetUserMedia()) {
    return {
      granted: false,
      error: '当前环境不支持麦克风录音，请使用最新版浏览器或 Moss Android App',
    };
  }
  try {
    const stream = await openMicStream();
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore
      }
    });
    return { granted: true };
  } catch (err) {
    return {
      granted: false,
      error: formatMicErrorMessage(err),
    };
  }
}

export function isVoiceRecognitionSupported(): boolean {
  return isNativeAndroid() || hasGetUserMedia() || Boolean(getSpeechCtor());
}

export interface ContinuousVoiceHandle {
  stop: () => void;
  pauseForTts: () => void;
  resumeAfterTts: () => void;
  flushUtterance?: () => void;
  getMicLevel?: () => number;
}

export interface ContinuousVoiceCallbacks {
  onListeningChange: (active: boolean) => void;
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (msg: string) => void;
  onMicLevel?: (level: number) => void;
  /** Fired the instant the user speaks over Moss's voice (hands-free full-duplex barge-in!) */
  onBargeIn?: () => void;
  /** Controls acoustic barge-in sensitivity while TTS is playing (default: 'safe'). */
  bargeInMode?: VoiceBargeInMode;
}

/**
 * Heuristic check for whether a Chinese utterance looks mid-thought (trailing filler, conjunction,
 * or comma) so Moss waits an extra grace beat instead of interrupting the owner mid-sentence.
 */
export function looksIncompleteChineseTurn(rawText: string): boolean {
  const s = String(rawText || '').trim();
  if (!s) return false;
  if (/[。！？?!]$/.test(s)) return false;
  return /(?:嗯+|呃+|啊+|那个|这个|就是|然后|但是|不过|而且|还有|另外|所以|因为|如果|假如|比如|比如说|意思就是|顺便|再帮我|再给我|以及|或者|还是|先帮我|等一下|稍等|[,，、:：…]+)$/.test(
    s
  );
}

/* -------------------------------------------------------------------------- */
/*  Universal Real-Mic Adaptive VAD + 16kHz PCM WAV -> Cloud /api/asr Engine  */
/* -------------------------------------------------------------------------- */

const TARGET_SAMPLE_RATE = 16000;
const CALIBRATION_MS = 450;
const NOISE_FLOOR_MIN = 0.015;
const NOISE_FLOOR_MAX = 0.08;
const PRE_ROLL_MS = 450;
const SPEECH_TRIGGER_MS = 120;
const SILENCE_END_MS = 880;
const LONG_UTTERANCE_SILENCE_END_MS = 1450;
const LONG_UTTERANCE_THRESHOLD_MS = 3200;
const MAX_UTTERANCE_MS = 28_000;
const MAX_PTT_UTTERANCE_MS = 30_000;
const BARGE_IN_HOLD_MS = 420;
const SENSITIVE_BARGE_IN_HOLD_MS = 300;
const SAFE_ONSET_GRACE_MS = 680;
const SENSITIVE_ONSET_GRACE_MS = 320;
const MIN_VOICED_MS = 320;
const MIN_MANUAL_FLUSH_VOICED_MS = 180;
const ANTI_ECHO_GUARD_MS = 380;

function downsampleToInt16(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLength);

  if (ratio > 1) {
    // Box-filter averaging decimation prevents aliasing distortion before 16kHz ASR
    let offsetBuffer = 0;
    for (let i = 0; i < outLength; i++) {
      const nextOffset = Math.min(input.length, Math.round((i + 1) * ratio));
      let accum = 0;
      let count = 0;
      for (let j = offsetBuffer; j < nextOffset; j++) {
        accum += input[j];
        count += 1;
      }
      const avg = count > 0 ? accum / count : 0;
      const s = Math.max(-1, Math.min(1, avg));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
      offsetBuffer = nextOffset;
    }
    return out;
  }

  // Linear interpolation if mic rate < 16kHz
  for (let i = 0; i < outLength; i++) {
    const srcIdx = i * ratio;
    const idx0 = Math.floor(srcIdx);
    const idx1 = Math.min(input.length - 1, idx0 + 1);
    const frac = srcIdx - idx0;
    const interp = input[idx0] * (1 - frac) + input[idx1] * frac;
    const s = Math.max(-1, Math.min(1, interp));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

function concatInt16Chunks(chunks: Int16Array[]): Int16Array {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  const merged = new Int16Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function writeAsciiString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodePcm16ToWav(samples: Int16Array, sampleRate = TARGET_SAMPLE_RATE): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataByteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAsciiString(view, 8, 'WAVE');
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk length
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    view.setInt16(offset, samples[i], true);
  }
  return buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x2000; // 8KB chunks prevent call-stack overflow
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function startUniversalAsrContinuous(callbacks: ContinuousVoiceCallbacks): ContinuousVoiceHandle {
  const bargeInMode: VoiceBargeInMode = callbacks.bargeInMode || 'safe';
  let destroyed = false;
  let pausedForTts = false;
  let pausedForTtsAt = 0;
  let micReady = false;
  let rebuilding = false;
  let lastRebuildAttemptAt = 0;
  let pauseGeneration = 0;
  let resumeGuardTimer: number | null = null;

  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let processorNode: ScriptProcessorNode | null = null;
  let silentGainNode: GainNode | null = null;

  let smoothedLevel = 0;

  // Adaptive ambient noise calibration
  let calibrated = false;
  let calibrationElapsedMs = 0;
  let calibrationRmsSum = 0;
  let calibrationFrames = 0;
  let noiseFloor = 0.022;

  // Pre-roll ring buffer (retains >= 300ms prior to speech trigger so first syllable is never clipped)
  const preRollChunks: Array<{ pcm: Int16Array; ms: number }> = [];
  let preRollTotalMs = 0;
  const maxPreRollBudgetMs = PRE_ROLL_MS + SPEECH_TRIGGER_MS + 80;

  // Active utterance capture state
  let capturing = false;
  let aboveThresholdMs = 0;
  let capturedChunks: Int16Array[] = [];
  let capturedTotalMs = 0;
  let voicedDurationMs = 0;
  let silenceDurationMs = 0;

  const clearPreRoll = () => {
    preRollChunks.length = 0;
    preRollTotalMs = 0;
  };

  const resetCaptureBuffers = () => {
    capturing = false;
    aboveThresholdMs = 0;
    capturedChunks = [];
    capturedTotalMs = 0;
    voicedDurationMs = 0;
    silenceDurationMs = 0;
  };

  const pushPreRoll = (pcm: Int16Array, ms: number) => {
    preRollChunks.push({ pcm, ms });
    preRollTotalMs += ms;
    while (preRollChunks.length > 1 && preRollTotalMs - preRollChunks[0].ms >= maxPreRollBudgetMs) {
      const dropped = preRollChunks.shift();
      if (dropped) preRollTotalMs -= dropped.ms;
    }
  };

  const uploadAndTranscribe = async (samples: Int16Array, gen: number) => {
    if (destroyed || pausedForTts || gen !== pauseGeneration) return;

    callbacks.onInterim('正在识别…');

    try {
      const wavBuffer = encodePcm16ToWav(samples, TARGET_SAMPLE_RATE);
      const audioBase64 = arrayBufferToBase64(wavBuffer);

      let data: { ok?: boolean; text?: string; error?: string } | null = null;
      let httpStatus = 200;

      if (getStandaloneConfig().runMode !== 'server') {
        data = await transcribeBailianAsr(audioBase64, undefined, {
          mimeType: 'audio/wav',
          language: 'zh',
        });
        if (destroyed || pausedForTts || gen !== pauseGeneration) return;
      } else {
        const base = getActiveApiBase();
        const { accessToken } = getRemoteConfig();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Moss-Device-Id': getOrCreateDeviceId(),
        };
        if (accessToken) {
          headers.Authorization = `Bearer ${accessToken}`;
        }

        const resp = await fetch(`${base}/api/asr`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            audioBase64,
            mimeType: 'audio/wav',
            language: 'zh',
          }),
        });

        if (destroyed || pausedForTts || gen !== pauseGeneration) return;

        httpStatus = resp.status;
        data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          text?: string;
          error?: string;
        } | null;

        if (!resp.ok && data) {
          data = { ...data, ok: false };
        }
      }

      if (!data?.ok) {
        callbacks.onInterim('');
        if (httpStatus === 401 || httpStatus === 403) {
          callbacks.onError('远程连接令牌无效，请在设置中检查 Access Token');
        } else if (data?.error) {
          callbacks.onError(`语音识别暂未成功：${data.error}`);
        }
        return;
      }

      const recognized = typeof data.text === 'string' ? data.text.trim() : '';
      if (recognized) {
        callbacks.onFinal(recognized);
      } else {
        callbacks.onInterim('');
      }
    } catch {
      if (destroyed || pausedForTts || gen !== pauseGeneration) return;
      callbacks.onInterim('');
    }
  };

  const finalizeUtterance = (manualFlush = false) => {
    const minVoiced = manualFlush ? MIN_MANUAL_FLUSH_VOICED_MS : MIN_VOICED_MS;
    const hadEnoughVoice = capturing && voicedDurationMs >= minVoiced && capturedChunks.length > 0;
    const chunksToSend = hadEnoughVoice ? capturedChunks : null;

    resetCaptureBuffers();
    clearPreRoll();

    if (!chunksToSend) {
      if (manualFlush) callbacks.onInterim('');
      return;
    }

    const merged = concatInt16Chunks(chunksToSend);
    const currentGen = pauseGeneration;
    void uploadAndTranscribe(merged, currentGen);
  };

  const cleanupAudioGraph = () => {
    micReady = false;
    if (resumeGuardTimer) {
      window.clearTimeout(resumeGuardTimer);
      resumeGuardTimer = null;
    }
    if (processorNode) {
      try {
        processorNode.onaudioprocess = null;
        processorNode.disconnect();
      } catch {
        // ignore
      }
      processorNode = null;
    }
    if (silentGainNode) {
      try {
        silentGainNode.disconnect();
      } catch {
        // ignore
      }
      silentGainNode = null;
    }
    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      sourceNode = null;
    }
    if (audioCtx) {
      try {
        void audioCtx.close();
      } catch {
        // ignore
      }
      audioCtx = null;
    }
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      stream = null;
    }
    smoothedLevel = 0;
    liveMicLevel = 0;
    callbacks.onMicLevel?.(0);
  };

  const setupAudioGraph = async () => {
    if (destroyed || rebuilding) return;
    if (!hasGetUserMedia()) {
      callbacks.onListeningChange(false);
      callbacks.onError('当前环境不支持麦克风录音，请使用左下角键盘打字聊');
      return;
    }

    rebuilding = true;
    try {
      const micStream = await openMicStream();
      if (destroyed) {
        micStream.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = micStream;

      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      audioCtx = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (destroyed) {
        cleanupAudioGraph();
        return;
      }

      const source = ctx.createMediaStreamSource(micStream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      sourceNode = source;
      processorNode = processor;
      silentGainNode = silentGain;

      const inputSampleRate = ctx.sampleRate || 48000;

      processor.onaudioprocess = (ev) => {
        if (destroyed) return;

        const input = ev.inputBuffer.getChannelData(0);
        if (!input || input.length === 0) return;

        const frameMs = (input.length / inputSampleRate) * 1000;
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) {
          const v = input[i];
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / input.length);
        const pcm16 = downsampleToInt16(input, inputSampleRate);

        // Full-Duplex Hands-Free Barge-In Monitor while Moss is speaking!
        // Hardware AEC + onset grace + live speaker level margin prevents speaker self-echo
        // while letting sustained human speech cut in naturally when enabled.
        if (pausedForTts) {
          if (bargeInMode === 'manual') {
            aboveThresholdMs = 0;
            if (preRollChunks.length > 0) clearPreRoll();
            if (smoothedLevel !== 0) {
              smoothedLevel = 0;
              liveMicLevel = 0;
              callbacks.onMicLevel?.(0);
            }
            return;
          }

          const onsetGraceMs =
            bargeInMode === 'sensitive' ? SENSITIVE_ONSET_GRACE_MS : SAFE_ONSET_GRACE_MS;
          const ttsAnchor = Math.max(pausedForTtsAt, externalTtsStartedAt);
          if (nowMs() - ttsAnchor < onsetGraceMs) {
            aboveThresholdMs = 0;
            if (preRollChunks.length > 0) clearPreRoll();
            if (smoothedLevel !== 0) {
              smoothedLevel = 0;
              liveMicLevel = 0;
              callbacks.onMicLevel?.(0);
            }
            return;
          }

          pushPreRoll(pcm16, frameMs);
          const outLvl = getLiveOutputAudioLevel();
          const bargeThreshold =
            bargeInMode === 'sensitive'
              ? Math.max(0.064, noiseFloor * 3.2) + outLvl * 0.14
              : Math.max(0.088, noiseFloor * 3.8) + outLvl * 0.24;
          const bargeHoldMs =
            bargeInMode === 'sensitive' ? SENSITIVE_BARGE_IN_HOLD_MS : BARGE_IN_HOLD_MS;

          if (rms >= bargeThreshold) {
            aboveThresholdMs += frameMs;
            if (aboveThresholdMs >= bargeHoldMs) {
              stopSpeaking();
              pausedForTts = false;
              if (resumeGuardTimer) {
                window.clearTimeout(resumeGuardTimer);
                resumeGuardTimer = null;
              }
              capturing = true;
              capturedChunks = preRollChunks.map((item) => item.pcm);
              capturedTotalMs = preRollTotalMs;
              voicedDurationMs = aboveThresholdMs;
              silenceDurationMs = 0;
              aboveThresholdMs = 0;
              clearPreRoll();
              callbacks.onBargeIn?.();
              callbacks.onListeningChange(true);
              callbacks.onInterim('已打断，继续说…');
            }
          } else {
            aboveThresholdMs = Math.max(0, aboveThresholdMs - frameMs * 0.6);
            if (smoothedLevel !== 0) {
              smoothedLevel = 0;
              liveMicLevel = 0;
              callbacks.onMicLevel?.(0);
            }
          }
          return;
        }

        // Live smoothed RMS level (0..1) for liquid-glass center mic button animation
        const normalized = Math.min(1, rms * 5.2);
        smoothedLevel = smoothedLevel * 0.58 + normalized * 0.42;
        liveMicLevel = smoothedLevel;
        callbacks.onMicLevel?.(smoothedLevel);

        // Phase 1: Ambient noise floor calibration during first 450ms
        if (!calibrated) {
          calibrationRmsSum += rms;
          calibrationFrames += 1;
          calibrationElapsedMs += frameMs;
          pushPreRoll(pcm16, frameMs);

          if (calibrationElapsedMs >= CALIBRATION_MS) {
            const avgNoise = calibrationFrames > 0 ? calibrationRmsSum / calibrationFrames : 0.02;
            noiseFloor = Math.max(NOISE_FLOOR_MIN, Math.min(NOISE_FLOOR_MAX, avgNoise));
            calibrated = true;
          }
          return;
        }

        const speechThreshold = Math.max(0.024, noiseFloor * 2.4);
        const silenceThreshold = Math.max(0.016, speechThreshold * 0.65);

        if (!capturing) {
          pushPreRoll(pcm16, frameMs);

          if (rms >= speechThreshold) {
            aboveThresholdMs += frameMs;
            if (aboveThresholdMs >= SPEECH_TRIGGER_MS) {
              capturing = true;
              capturedChunks = preRollChunks.map((item) => item.pcm);
              capturedTotalMs = preRollTotalMs;
              voicedDurationMs = aboveThresholdMs;
              silenceDurationMs = 0;
              clearPreRoll();
              callbacks.onInterim('正在听你说话…');
            }
          } else {
            aboveThresholdMs = 0;
            // Slow ambient tracking while idle so room noise shifts stay accurate
            noiseFloor = Math.max(
              NOISE_FLOOR_MIN,
              Math.min(NOISE_FLOOR_MAX, noiseFloor * 0.96 + rms * 0.04)
            );
          }
          return;
        }

        // Phase 2: Actively capturing user utterance
        capturedChunks.push(pcm16);
        capturedTotalMs += frameMs;

        if (rms >= silenceThreshold) {
          voicedDurationMs += frameMs;
          silenceDurationMs = 0;
        } else {
          silenceDurationMs += frameMs;
        }

        // Adaptive end-of-turn patience so multi-clause explanations are never cut off mid-thought
        const adaptiveSilenceEndMs =
          voicedDurationMs >= LONG_UTTERANCE_THRESHOLD_MS
            ? LONG_UTTERANCE_SILENCE_END_MS
            : SILENCE_END_MS;

        if (silenceDurationMs >= adaptiveSilenceEndMs || capturedTotalMs >= MAX_UTTERANCE_MS) {
          finalizeUtterance(false);
        }
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      micReady = true;
      if (!pausedForTts && !destroyed) {
        callbacks.onListeningChange(true);
      }
    } catch (err) {
      if (destroyed) return;
      cleanupAudioGraph();
      callbacks.onListeningChange(false);
      callbacks.onError(formatMicErrorMessage(err));
    } finally {
      rebuilding = false;
    }
  };

  const ensureAudioAlive = (allowColdRestart = false) => {
    if (destroyed) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (audioCtx && audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    const tracks = stream ? stream.getAudioTracks() : [];
    const trackEnded =
      Boolean(stream) && (tracks.length === 0 || tracks.some((t) => t.readyState === 'ended'));
    const needsColdRestart = allowColdRestart && !stream && !micReady;

    if ((trackEnded || needsColdRestart) && !rebuilding) {
      const now = nowMs();
      if (now - lastRebuildAttemptAt < 650) return;
      lastRebuildAttemptAt = now;
      cleanupAudioGraph();
      void setupAudioGraph();
    }
  };

  const onVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      // Immediately release the microphone when Voo leaves foreground so keyboard voice input,
      // WeChat voice messages, and phone calls are NEVER blocked!
      resetCaptureBuffers();
      clearPreRoll();
      cleanupAudioGraph();
      callbacks.onListeningChange(false);
      return;
    }
    ensureAudioAlive(true);
  };
  const onWindowFocus = () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    ensureAudioAlive(true);
  };
  const onPointerDown = () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    ensureAudioAlive(false);
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
  }

  void setupAudioGraph();

  return {
    stop: () => {
      destroyed = true;
      pauseGeneration += 1;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onWindowFocus);
        window.removeEventListener('pointerdown', onPointerDown);
      }
      resetCaptureBuffers();
      clearPreRoll();
      cleanupAudioGraph();
      callbacks.onListeningChange(false);
    },
    pauseForTts: () => {
      pausedForTts = true;
      pausedForTtsAt = nowMs();
      pauseGeneration += 1;
      if (resumeGuardTimer) {
        window.clearTimeout(resumeGuardTimer);
        resumeGuardTimer = null;
      }
      resetCaptureBuffers();
      clearPreRoll();
      smoothedLevel = 0;
      liveMicLevel = 0;
      callbacks.onMicLevel?.(0);
      callbacks.onListeningChange(false);
    },
    resumeAfterTts: () => {
      if (destroyed) return;
      if (resumeGuardTimer) {
        window.clearTimeout(resumeGuardTimer);
        resumeGuardTimer = null;
      }
      // 380ms anti-echo guard so trailing room reverb never re-triggers VAD
      pausedForTts = true;
      resumeGuardTimer = window.setTimeout(() => {
        resumeGuardTimer = null;
        if (destroyed) return;
        resetCaptureBuffers();
        clearPreRoll();
        pausedForTts = false;
        ensureAudioAlive(false);
        if (micReady) {
          callbacks.onListeningChange(true);
        }
      }, ANTI_ECHO_GUARD_MS);
    },
    flushUtterance: () => {
      if (destroyed || pausedForTts) return;
      if (capturing) {
        finalizeUtterance(true);
      }
    },
    getMicLevel: () => smoothedLevel,
  };
}

/**
 * Hands-free continuous conversation loop:
 * Automatically listens whenever Moss is idle/ready, pauses cleanly while Moss speaks
 * (avoiding self-echo), and resumes immediately once Moss finishes!
 *
 * - On Android APK: ALWAYS runs Universal Real-Mic VAD + 16kHz WAV -> `/api/asr`
 *   so every Chinese Android phone works 100% reliably with zero Google dependency.
 * - On web browsers: uses Web Speech API when available (with automatic Universal VAD fallback
 *   if browser speech service is unreachable), or Universal VAD directly when Web Speech is absent.
 */
export function startContinuousVoice(
  callbacks: ContinuousVoiceCallbacks
): ContinuousVoiceHandle | null {
  if (isNativeAndroid()) {
    return startUniversalAsrContinuous(callbacks);
  }

  const Ctor = getSpeechCtor();
  if (Ctor) {
    return startWebSpeechContinuous(Ctor, callbacks);
  }

  if (hasGetUserMedia()) {
    return startUniversalAsrContinuous(callbacks);
  }

  callbacks.onError('当前浏览器不支持实时语音识别，请使用 Chrome/Edge 或左下角键盘');
  return null;
}

function startWebSpeechContinuous(
  Ctor: SpeechCtor,
  callbacks: ContinuousVoiceCallbacks
): ContinuousVoiceHandle {
  let destroyed = false;
  let pausedForTts = false;
  let rec: SpeechRecognitionLike | null = null;
  let restartTimer: number | null = null;
  let fallbackHandle: ContinuousVoiceHandle | null = null;

  const switchToUniversalFallback = () => {
    if (destroyed || fallbackHandle || !hasGetUserMedia()) return false;
    if (restartTimer) {
      window.clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (rec) {
      try {
        rec.onend = null;
        rec.onerror = null;
        rec.onresult = null;
        rec.stop();
      } catch {
        // ignore
      }
      rec = null;
    }
    fallbackHandle = startUniversalAsrContinuous(callbacks);
    if (pausedForTts) {
      fallbackHandle.pauseForTts();
    }
    return true;
  };

  const launch = () => {
    if (destroyed || pausedForTts || fallbackHandle) return;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }

    const r = new Ctor();
    rec = r;
    r.lang = 'zh-CN';
    r.continuous = false;
    r.interimResults = true;

    let finalBuf = '';
    let delivered = false;

    r.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal) finalBuf += res[0].transcript;
        else interim += res[0].transcript;
      }
      const combined = (finalBuf + interim).trim();
      if (combined) callbacks.onInterim(combined);
      if (finalBuf.trim() && !delivered) {
        delivered = true;
        callbacks.onFinal(finalBuf.trim());
      }
    };

    r.onerror = (ev) => {
      if (ev.error === 'not-allowed') {
        destroyed = true;
        callbacks.onListeningChange(false);
        callbacks.onError('请在手机系统设置或弹窗中允许 Moss 使用麦克风权限');
        return;
      }
      if (ev.error === 'network' || ev.error === 'service-not-allowed') {
        if (!switchToUniversalFallback()) {
          destroyed = true;
          callbacks.onListeningChange(false);
          callbacks.onError('浏览器语音服务不可用，请检查网络或允许麦克风权限');
        }
      }
    };

    r.onend = () => {
      if (fallbackHandle) return;
      if (!delivered && finalBuf.trim()) {
        delivered = true;
        callbacks.onFinal(finalBuf.trim());
      }
      if (!destroyed && !pausedForTts) {
        restartTimer = window.setTimeout(launch, 360);
      } else {
        callbacks.onListeningChange(false);
      }
    };

    try {
      r.start();
      callbacks.onListeningChange(true);
    } catch {
      if (!destroyed && !pausedForTts) {
        restartTimer = window.setTimeout(launch, 800);
      }
    }
  };

  launch();

  return {
    stop: () => {
      destroyed = true;
      if (restartTimer) window.clearTimeout(restartTimer);
      if (fallbackHandle) {
        fallbackHandle.stop();
        fallbackHandle = null;
        return;
      }
      try {
        rec?.stop();
      } catch {
        // ignore
      }
      callbacks.onListeningChange(false);
    },
    pauseForTts: () => {
      pausedForTts = true;
      if (restartTimer) window.clearTimeout(restartTimer);
      if (fallbackHandle) {
        fallbackHandle.pauseForTts();
        return;
      }
      try {
        rec?.stop();
      } catch {
        // ignore
      }
      callbacks.onListeningChange(false);
    },
    resumeAfterTts: () => {
      if (destroyed) return;
      pausedForTts = false;
      if (fallbackHandle) {
        fallbackHandle.resumeAfterTts();
        return;
      }
      if (restartTimer) window.clearTimeout(restartTimer);
      restartTimer = window.setTimeout(launch, 420);
    },
    flushUtterance: () => {
      if (destroyed || pausedForTts) return;
      if (fallbackHandle) {
        fallbackHandle.flushUtterance?.();
        return;
      }
      try {
        rec?.stop();
      } catch {
        // ignore
      }
    },
    getMicLevel: () => (fallbackHandle ? fallbackHandle.getMicLevel?.() ?? 0 : 0),
  };
}

/* -------------------------------------------------------------------------- */
/*  Push-To-Talk (按住说话) Controller — Zero Ambient Noise Triggers          */
/* -------------------------------------------------------------------------- */

export interface PushToTalkCallbacks {
  onRecordingChange: (recording: boolean) => void;
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (msg: string) => void;
}

export interface PushToTalkController {
  startHold: () => Promise<void>;
  endHold: (cancelled?: boolean) => void;
  dispose: () => void;
}

export function createPushToTalkController(callbacks: PushToTalkCallbacks): PushToTalkController {
  let disposed = false;
  let holding = false;
  let sessionId = 0;

  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let processorNode: ScriptProcessorNode | null = null;
  let silentGainNode: GainNode | null = null;

  let chunks: Int16Array[] = [];
  let totalMs = 0;
  let peakRms = 0;
  let smoothedLevel = 0;

  const teardownGraph = () => {
    if (processorNode) {
      try {
        processorNode.onaudioprocess = null;
        processorNode.disconnect();
      } catch {
        // ignore
      }
      processorNode = null;
    }
    if (silentGainNode) {
      try {
        silentGainNode.disconnect();
      } catch {
        // ignore
      }
      silentGainNode = null;
    }
    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      sourceNode = null;
    }
    if (audioCtx) {
      try {
        void audioCtx.close();
      } catch {
        // ignore
      }
      audioCtx = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      stream = null;
    }
    smoothedLevel = 0;
    liveMicLevel = 0;
  };

  const uploadPttAudio = async (samples: Int16Array, mySession: number) => {
    if (disposed || mySession !== sessionId) return;
    callbacks.onInterim('正在识别…');
    try {
      const wavBuffer = encodePcm16ToWav(samples, TARGET_SAMPLE_RATE);
      const audioBase64 = arrayBufferToBase64(wavBuffer);

      let data: { ok?: boolean; text?: string; error?: string } | null = null;
      let httpStatus = 200;

      if (getStandaloneConfig().runMode !== 'server') {
        data = await transcribeBailianAsr(audioBase64, undefined, {
          mimeType: 'audio/wav',
          language: 'zh',
        });
        if (disposed || mySession !== sessionId) return;
      } else {
        const base = getActiveApiBase();
        const { accessToken } = getRemoteConfig();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Moss-Device-Id': getOrCreateDeviceId(),
        };
        if (accessToken) {
          headers.Authorization = `Bearer ${accessToken}`;
        }
        const resp = await fetch(`${base}/api/asr`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            audioBase64,
            mimeType: 'audio/wav',
            language: 'zh',
          }),
        });
        if (disposed || mySession !== sessionId) return;
        httpStatus = resp.status;
        data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          text?: string;
          error?: string;
        } | null;
        if (!resp.ok && data) {
          data = { ...data, ok: false };
        }
      }

      if (!data?.ok) {
        callbacks.onInterim('');
        if (httpStatus === 401 || httpStatus === 403) {
          callbacks.onError('远程连接令牌无效，请在设置中检查 Access Token');
        } else if (data?.error) {
          callbacks.onError(`语音识别暂未成功：${data.error}`);
        }
        return;
      }
      const text = typeof data.text === 'string' ? data.text.trim() : '';
      if (text) {
        callbacks.onFinal(text);
      } else {
        callbacks.onInterim('');
        callbacks.onError('没听清刚才说什么，按住再说一次试试');
      }
    } catch {
      if (!disposed) callbacks.onInterim('');
    }
  };

  const finishRecording = (cancelled: boolean) => {
    if (!holding) return;
    holding = false;
    const mySession = sessionId;
    const recordedChunks = chunks;
    const recordedMs = totalMs;
    const hadSignal = peakRms >= 0.008;
    chunks = [];
    totalMs = 0;
    peakRms = 0;
    teardownGraph();
    callbacks.onRecordingChange(false);

    if (cancelled || disposed) {
      callbacks.onInterim('');
      return;
    }
    if (recordedMs < 260 || recordedChunks.length === 0) {
      callbacks.onInterim('');
      callbacks.onError('说话时间太短，按住说完再松手哦');
      return;
    }
    if (!hadSignal) {
      callbacks.onInterim('');
      callbacks.onError('未检测到声音，请靠近麦克风重试');
      return;
    }
    try {
      navigator.vibrate?.(8);
    } catch {
      // ignore
    }
    const merged = concatInt16Chunks(recordedChunks);
    void uploadPttAudio(merged, mySession);
  };

  return {
    startHold: async () => {
      if (disposed || holding) return;
      if (!hasGetUserMedia()) {
        callbacks.onError('当前环境不支持麦克风录音，请使用右侧键盘输入');
        return;
      }
      stopSpeaking();
      try {
        navigator.vibrate?.(14);
      } catch {
        // ignore
      }
      holding = true;
      sessionId += 1;
      const mySession = sessionId;
      chunks = [];
      totalMs = 0;
      peakRms = 0;
      callbacks.onRecordingChange(true);
      callbacks.onInterim('正在录音，松开发送（上滑取消）');

      try {
        const micStream = await openMicStream();
        if (disposed || !holding || mySession !== sessionId) {
          micStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // ignore
            }
          });
          return;
        }
        stream = micStream;
        const AC =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AC();
        audioCtx = ctx;
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        const source = ctx.createMediaStreamSource(micStream);
        sourceNode = source;
        const processor = ctx.createScriptProcessor(2048, 1, 1);
        processorNode = processor;
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;
        silentGainNode = silentGain;

        const sampleRate = ctx.sampleRate || 48000;
        processor.onaudioprocess = (ev) => {
          if (disposed || !holding || mySession !== sessionId) return;
          const input = ev.inputBuffer.getChannelData(0);
          let sumSq = 0;
          for (let i = 0; i < input.length; i++) {
            const s = input[i];
            sumSq += s * s;
          }
          const rms = Math.sqrt(sumSq / input.length);
          if (rms > peakRms) peakRms = rms;
          const normalized = Math.min(1, rms * 6.5);
          smoothedLevel = smoothedLevel * 0.65 + normalized * 0.35;
          liveMicLevel = smoothedLevel;

          const pcm16 = downsampleToInt16(input, sampleRate);
          chunks.push(pcm16);
          totalMs += (input.length / sampleRate) * 1000;
          if (totalMs >= MAX_PTT_UTTERANCE_MS) {
            finishRecording(false);
          }
        };

        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);
      } catch (err) {
        if (mySession === sessionId) {
          holding = false;
          teardownGraph();
          callbacks.onRecordingChange(false);
          callbacks.onInterim('');
          callbacks.onError(formatMicErrorMessage(err));
        }
      }
    },
    endHold: (cancelled = false) => {
      finishRecording(cancelled);
    },
    dispose: () => {
      disposed = true;
      holding = false;
      sessionId += 1;
      chunks = [];
      totalMs = 0;
      teardownGraph();
      callbacks.onRecordingChange(false);
    },
  };
}
