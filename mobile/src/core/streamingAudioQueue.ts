/**
 * StreamingAudioQueue — Gapless first-sentence streaming TTS playback engine.
 *
 * Plays incoming TTS audio chunks strictly ordered by `seq`, preloads the next
 * chunk for near-zero inter-sentence gaps, drives ~30fps RMS mouth lip-sync via
 * Web Audio AnalyserNode (with a smooth synthetic fallback if AudioContext is
 * suspended or CORS-restricted), and supports instant voice barge-in interruption.
 */

import {
  markExternalTtsStarted,
  registerSpeechInterruptor,
  setExternalOutputAudioLevel,
  stopAllVoiceOutput,
} from './voiceEngine';

export interface StreamingAudioChunk {
  seq: number;
  text: string;
  audioDataUrl: string;
}

export interface StreamingAudioQueueCallbacks {
  onChunkStart?: (item: StreamingAudioChunk) => void;
  onChunkEnd?: (item: StreamingAudioChunk) => void;
  onVolume?: (rms: number) => void;
  onQueueDrained?: () => void;
}

const VOLUME_FRAME_INTERVAL_MS = 33; // ~30fps for 3D mouth lip-sync
const SILENCE_FALLBACK_FRAMES = 8;

type AudioContextCtor = typeof AudioContext;

function getAudioContextConstructor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export class StreamingAudioQueue {
  private callbacks: StreamingAudioQueueCallbacks;
  private queue: StreamingAudioChunk[] = [];
  private playing = false;
  private streamDone = false;
  private drainedFired = false;
  private generation = 0;

  private currentItem: StreamingAudioChunk | null = null;
  private currentAudio: HTMLAudioElement | null = null;
  private currentCleanup: (() => void) | null = null;

  private preloadedSeq: number | null = null;
  private preloadedAudio: HTMLAudioElement | null = null;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private timeDomainBuf: Uint8Array<ArrayBuffer> | null = null;

  private rafId: number | null = null;
  private fallbackTimerId: ReturnType<typeof setInterval> | null = null;
  private lastVolumeEmitMs = 0;
  private silentFrameCount = 0;
  private syntheticPhase = 0;
  private smoothedRms = 0;
  private unregisterInterruptor: (() => void) | null = null;

  constructor(callbacks: StreamingAudioQueueCallbacks = {}) {
    this.callbacks = { ...callbacks };
    this.unregisterInterruptor = registerSpeechInterruptor(() => {
      this.interruptInternal();
    });
  }

  public setCallbacks(callbacks: StreamingAudioQueueCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  public enqueue(item: StreamingAudioChunk): void {
    if (!item || typeof item.audioDataUrl !== 'string' || !item.audioDataUrl.trim()) {
      return;
    }

    // Starting a fresh turn after a previous stream drained
    if (this.drainedFired && !this.playing) {
      this.streamDone = false;
      this.drainedFired = false;
    }

    // Avoid duplicate sequence insertion
    if (
      this.currentItem?.seq === item.seq ||
      this.queue.some((queued) => queued.seq === item.seq)
    ) {
      return;
    }

    // Maintain ascending order by `seq`
    let insertIdx = this.queue.length;
    for (let i = 0; i < this.queue.length; i += 1) {
      if (item.seq < this.queue[i].seq) {
        insertIdx = i;
        break;
      }
    }
    this.queue.splice(insertIdx, 0, {
      seq: item.seq,
      text: item.text ?? '',
      audioDataUrl: item.audioDataUrl.trim(),
    });

    if (!this.playing) {
      void this.playNext(this.generation);
    } else {
      this.preloadHeadChunk();
    }
  }

  public markStreamDone(): void {
    this.streamDone = true;
    if (!this.playing && this.queue.length === 0) {
      this.emitDrainedOnce();
    }
  }

  public interrupt(): void {
    this.interruptInternal();
  }

  private interruptInternal(): void {
    this.generation += 1;
    this.stopVolumeLoop();
    this.teardownCurrentAudio();
    this.clearPreloadedAudio();

    this.queue = [];
    this.currentItem = null;
    this.playing = false;
    this.streamDone = false;
    this.drainedFired = false;
    this.smoothedRms = 0;
    this.silentFrameCount = 0;

    setExternalOutputAudioLevel(0);
    this.emitVolume(0);
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getQueueLength(): number {
    return this.queue.length;
  }

  public getCurrentItem(): StreamingAudioChunk | null {
    return this.currentItem;
  }

  public dispose(): void {
    if (this.unregisterInterruptor) {
      this.unregisterInterruptor();
      this.unregisterInterruptor = null;
    }
    this.interruptInternal();
    setExternalOutputAudioLevel(0);
    if (this.audioCtx) {
      try {
        void this.audioCtx.close();
      } catch {
        // Ignore close errors
      }
      this.audioCtx = null;
      this.analyser = null;
      this.sourceNode = null;
    }
  }

  private preloadHeadChunk(): void {
    const next = this.queue[0];
    if (!next) {
      this.clearPreloadedAudio();
      return;
    }
    if (this.preloadedSeq === next.seq && this.preloadedAudio) {
      return;
    }
    this.clearPreloadedAudio();
    if (typeof Audio === 'undefined') return;

    try {
      const audio = new Audio();
      audio.preload = 'auto';
      if (!next.audioDataUrl.startsWith('data:')) {
        audio.crossOrigin = 'anonymous';
      }
      audio.src = next.audioDataUrl;
      audio.load();
      this.preloadedSeq = next.seq;
      this.preloadedAudio = audio;
    } catch {
      this.clearPreloadedAudio();
    }
  }

  private clearPreloadedAudio(): void {
    if (this.preloadedAudio) {
      try {
        this.preloadedAudio.pause();
        this.preloadedAudio.removeAttribute('src');
        this.preloadedAudio.load();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.preloadedAudio = null;
    this.preloadedSeq = null;
  }

  private takeAudioElementFor(item: StreamingAudioChunk): HTMLAudioElement {
    if (this.preloadedAudio && this.preloadedSeq === item.seq) {
      const audio = this.preloadedAudio;
      this.preloadedAudio = null;
      this.preloadedSeq = null;
      return audio;
    }
    const audio = new Audio();
    audio.preload = 'auto';
    if (!item.audioDataUrl.startsWith('data:')) {
      audio.crossOrigin = 'anonymous';
    }
    audio.src = item.audioDataUrl;
    return audio;
  }

  private async playNext(gen: number): Promise<void> {
    if (gen !== this.generation) return;

    const next = this.queue.shift();
    if (!next) {
      this.playing = false;
      this.currentItem = null;
      this.stopVolumeLoop();
      this.emitVolume(0);
      if (this.streamDone) {
        this.emitDrainedOnce();
      }
      return;
    }

    if (typeof Audio === 'undefined') {
      // Non-browser environment fallback
      this.playing = true;
      this.currentItem = next;
      this.callbacks.onChunkStart?.(next);
      this.callbacks.onChunkEnd?.(next);
      this.currentItem = null;
      void this.playNext(gen);
      return;
    }

    // Kill any legacy playQwen3Audio, speechSynthesis, or native floating-pet speech before playing
    stopAllVoiceOutput({ keepStreamingQueue: true });
    if (gen !== this.generation) return;

    this.playing = true;
    this.currentItem = next;
    this.silentFrameCount = 0;
    this.smoothedRms = 0;

    // Immediately start preloading the following chunk for gapless handoff
    this.preloadHeadChunk();

    const audio = this.takeAudioElementFor(next);
    this.currentAudio = audio;

    // Attach Web Audio analyser if possible (best-effort; synthetic fallback handles failures)
    this.attachAnalyser(audio);

    await new Promise<void>((resolve) => {
      let settled = false;

      const finish = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      const onPlay = () => {
        markExternalTtsStarted();
      };
      const onEnded = () => finish();
      const onError = () => finish();

      const cleanup = () => {
        audio.removeEventListener('play', onPlay);
        audio.removeEventListener('ended', onEnded);
        audio.removeEventListener('error', onError);
        if (this.currentCleanup === cleanup) {
          this.currentCleanup = null;
        }
      };

      this.currentCleanup = cleanup;
      audio.addEventListener('play', onPlay);
      audio.addEventListener('ended', onEnded);
      audio.addEventListener('error', onError);

      this.callbacks.onChunkStart?.(next);
      this.startVolumeLoop(gen, audio);

      try {
        markExternalTtsStarted();
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            finish();
          });
        }
      } catch {
        finish();
      }
    });

    if (gen !== this.generation) {
      return;
    }

    this.stopVolumeLoop();
    this.teardownCurrentAudio();
    setExternalOutputAudioLevel(0);
    this.emitVolume(0);

    const finishedItem = next;
    this.currentItem = null;
    this.callbacks.onChunkEnd?.(finishedItem);

    // Continue immediately to the next chunk or drain
    if (this.queue.length > 0) {
      void this.playNext(gen);
    } else {
      this.playing = false;
      if (this.streamDone) {
        this.emitDrainedOnce();
      }
    }
  }

  private teardownCurrentAudio(): void {
    if (this.currentCleanup) {
      try {
        this.currentCleanup();
      } catch {
        // ignore
      }
      this.currentCleanup = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }

    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
        this.currentAudio.removeAttribute('src');
        this.currentAudio.load();
      } catch {
        // ignore
      }
      this.currentAudio = null;
    }
  }

  private attachAnalyser(audio: HTMLAudioElement): void {
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) return;

    try {
      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }

      if (!this.analyser) {
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.smoothingTimeConstant = 0.45;
        this.timeDomainBuf = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
      }

      if (this.sourceNode) {
        try {
          this.sourceNode.disconnect();
        } catch {
          // ignore
        }
        this.sourceNode = null;
      }

      const source = this.audioCtx.createMediaElementSource(audio);
      source.connect(this.analyser);
      this.analyser.connect(this.audioCtx.destination);
      this.sourceNode = source;
    } catch {
      // Fallback envelope will drive lip-sync cleanly
      this.sourceNode = null;
    }
  }

  private startVolumeLoop(gen: number, audio: HTMLAudioElement): void {
    this.stopVolumeLoop();
    this.lastVolumeEmitMs = 0;

    const sampleStep = () => {
      if (gen !== this.generation || !this.playing) {
        this.stopVolumeLoop();
        return;
      }

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - this.lastVolumeEmitMs >= VOLUME_FRAME_INTERVAL_MS) {
        this.lastVolumeEmitMs = now;
        const rms = this.measureVolume(audio, now);
        this.emitVolume(rms);
      }

      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        this.rafId = window.requestAnimationFrame(sampleStep);
      }
    };

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      this.rafId = window.requestAnimationFrame(sampleStep);
    } else {
      this.fallbackTimerId = setInterval(sampleStep, VOLUME_FRAME_INTERVAL_MS);
    }
  }

  private stopVolumeLoop(): void {
    if (this.rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.fallbackTimerId !== null) {
      clearInterval(this.fallbackTimerId);
      this.fallbackTimerId = null;
    }
  }

  private measureVolume(audio: HTMLAudioElement, nowMs: number): number {
    if (audio.paused || audio.ended) {
      this.smoothedRms *= 0.6;
      return this.smoothedRms < 0.01 ? 0 : this.smoothedRms;
    }

    let measured: number | null = null;

    if (
      this.analyser &&
      this.timeDomainBuf &&
      this.sourceNode &&
      this.audioCtx &&
      this.audioCtx.state === 'running'
    ) {
      try {
        this.analyser.getByteTimeDomainData(this.timeDomainBuf);
        let sumSquares = 0;
        const len = this.timeDomainBuf.length;
        for (let i = 0; i < len; i += 1) {
          const normalized = (this.timeDomainBuf[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rawRms = Math.sqrt(sumSquares / len);
        // Amplify conversational speech RMS into a responsive [0, 1] mouth range
        const boosted = Math.min(1, rawRms * 3.4);
        if (boosted > 0.004) {
          this.silentFrameCount = 0;
          measured = boosted;
        } else {
          this.silentFrameCount += 1;
          if (this.silentFrameCount < SILENCE_FALLBACK_FRAMES) {
            measured = boosted;
          }
        }
      } catch {
        measured = null;
      }
    }

    // Graceful synthetic speech envelope if AudioContext is suspended/CORS-limited
    if (measured === null) {
      this.syntheticPhase += 0.34;
      const t = nowMs * 0.001;
      const syllableWave =
        0.52 +
        0.28 * Math.sin(this.syntheticPhase * 1.45) +
        0.18 * Math.sin(t * 11.2 + 0.7) +
        0.12 * Math.cos(t * 6.3);
      const pauseGate = Math.sin(t * 2.1) > -0.68 ? 1 : 0.22;
      measured = Math.max(0.06, Math.min(0.84, syllableWave * pauseGate));
    }

    // Smooth transition to avoid jittery mouth movement
    this.smoothedRms = this.smoothedRms * 0.35 + measured * 0.65;
    return Math.max(0, Math.min(1, Number(this.smoothedRms.toFixed(4))));
  }

  private emitVolume(rms: number): void {
    setExternalOutputAudioLevel(rms);
    try {
      this.callbacks.onVolume?.(rms);
    } catch {
      // Never break playback on listener error
    }
  }

  private emitDrainedOnce(): void {
    if (this.drainedFired) return;
    this.drainedFired = true;
    setExternalOutputAudioLevel(0);
    try {
      this.callbacks.onQueueDrained?.();
    } catch {
      // Ignore callback errors
    }
  }
}
