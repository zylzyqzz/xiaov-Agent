/**
 * Owner Voiceprint Enrollment & Speaker Gate (Web Audio Spectral Timbre + Formant Envelope)
 * - Captures a normalized 24-band vocal formant feature vector (120Hz–3800Hz) from the owner's voice
 * - Filters out background room noise and non-owner voices when `ownerOnlyMode` is enabled
 * - Designed to cleanly upgrade to backend CAM++ / 3D-Speaker embedding verification in V2
 */

export interface VoiceprintProfile {
  enabled: boolean;
  guestAllowed: boolean;
  threshold: number; // cosine similarity threshold (default 0.84)
  ownerVector: number[] | null;
  enrolledAt: number | null;
}

const BAND_COUNT = 24;
const MIN_VOCAL_RMS = 0.022;

function extractVocalVector(freqBins: Uint8Array, sampleRate: number, fftSize: number): {
  vector: number[];
  rms: number;
} {
  const hzPerBin = sampleRate / fftSize;
  const minHz = 120;
  const maxHz = 3800;
  const logMin = Math.log(minHz);
  const logMax = Math.log(maxHz);

  const bands = new Array<number>(BAND_COUNT).fill(0);
  let energySq = 0;
  let totalBins = 0;

  for (let b = 0; b < BAND_COUNT; b++) {
    const f0 = Math.exp(logMin + ((logMax - logMin) * b) / BAND_COUNT);
    const f1 = Math.exp(logMin + ((logMax - logMin) * (b + 1)) / BAND_COUNT);
    const i0 = Math.max(1, Math.floor(f0 / hzPerBin));
    const i1 = Math.min(freqBins.length - 1, Math.max(i0, Math.ceil(f1 / hzPerBin)));
    let sum = 0;
    let count = 0;
    for (let i = i0; i <= i1; i++) {
      const v = freqBins[i] / 255;
      sum += v;
      energySq += v * v;
      count++;
      totalBins++;
    }
    bands[b] = count > 0 ? sum / count : 0;
  }

  const rms = totalBins > 0 ? Math.sqrt(energySq / totalBins) : 0;

  // Mean-center and L2-normalize to isolate vocal timbre shape (volume-invariant)
  const mean = bands.reduce((a, v) => a + v, 0) / BAND_COUNT;
  const centered = bands.map((v) => Math.max(0, v - mean * 0.45));
  const norm = Math.hypot(...centered) || 1;
  return {
    vector: centered.map((v) => v / norm),
    rms,
  };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Guided 3-second owner voiceprint enrollment
 */
export async function enrollOwnerVoiceprint(
  onProgress?: (pct: number, level: number) => void
): Promise<number[]> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.5;
  src.connect(analyser);

  const bins = new Uint8Array(analyser.frequencyBinCount);
  const samples: number[][] = [];
  const durationMs = 3200;
  const start = performance.now();

  return new Promise<number[]>((resolve, reject) => {
    const step = () => {
      const elapsed = performance.now() - start;
      const pct = Math.min(1, elapsed / durationMs);
      analyser.getByteFrequencyData(bins);
      const { vector, rms } = extractVocalVector(bins, ctx.sampleRate, analyser.fftSize);
      if (rms > MIN_VOCAL_RMS) {
        samples.push(vector);
      }
      onProgress?.(pct, Math.min(1, rms * 5.5));

      if (elapsed < durationMs) {
        requestAnimationFrame(step);
      } else {
        stream.getTracks().forEach((t) => t.stop());
        ctx.close().catch(() => {});
        if (samples.length < 8) {
          reject(new Error('录到的有效人声太短啦，请靠近麦克风正常说一句话（3秒左右）再试一次'));
          return;
        }
        const avg = new Array<number>(BAND_COUNT).fill(0);
        for (const s of samples) {
          for (let i = 0; i < BAND_COUNT; i++) avg[i] += s[i];
        }
        const norm = Math.hypot(...avg) || 1;
        resolve(avg.map((v) => Number((v / norm).toFixed(5))));
      }
    };
    requestAnimationFrame(step);
  });
}

/**
 * Continuous live mic monitor that tracks:
 * 1) Live microphone volume level (for subtle visual feedback)
 * 2) Rolling peak similarity against the enrolled owner voiceprint
 */
export class LiveVoiceprintGate {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private bins: Uint8Array<ArrayBuffer> | null = null;
  private rafId = 0;
  private running = false;

  private ownerVector: number[] | null = null;
  private recentMatches: Array<{ ts: number; sim: number; rms: number }> = [];
  public currentLevel = 0;
  public lastSimilarity = 1;

  setOwnerVector(vec: number[] | null) {
    this.ownerVector = vec;
  }

  async start(): Promise<boolean> {
    if (this.running) return true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.45;
      src.connect(this.analyser);
      this.bins = new Uint8Array(this.analyser.frequencyBinCount);
      this.running = true;

      const tick = () => {
        if (!this.running || !this.analyser || !this.bins || !this.ctx) return;
        this.analyser.getByteFrequencyData(this.bins);
        const { vector, rms } = extractVocalVector(this.bins, this.ctx.sampleRate, this.analyser.fftSize);
        this.currentLevel = Math.min(1, rms * 5.2);

        const now = performance.now();
        if (rms > MIN_VOCAL_RMS && this.ownerVector) {
          const sim = cosineSimilarity(vector, this.ownerVector);
          this.lastSimilarity = sim;
          this.recentMatches.push({ ts: now, sim, rms });
        }
        // Keep last 5 seconds of voiced frames
        const cutoff = now - 5000;
        while (this.recentMatches.length > 0 && this.recentMatches[0].ts < cutoff) {
          this.recentMatches.shift();
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
      return true;
    } catch {
      return false;
    }
  }

  stop() {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.analyser = null;
    this.bins = null;
    this.currentLevel = 0;
  }

  /**
   * Evaluates whether the utterance that just finished matches the owner's voiceprint.
   */
  verifyRecentSpeaker(threshold = 0.84): { accepted: boolean; score: number } {
    if (!this.ownerVector || !this.running) {
      return { accepted: true, score: 1 };
    }
    const now = performance.now();
    const recent = this.recentMatches.filter((m) => now - m.ts < 4200);
    if (recent.length === 0) {
      return { accepted: false, score: 0 };
    }
    // Use top-35% voiced frames to be resilient to brief pauses/consonants
    const sorted = [...recent].sort((a, b) => b.sim - a.sim);
    const take = Math.max(1, Math.ceil(sorted.length * 0.35));
    const avgTop = sorted.slice(0, take).reduce((s, r) => s + r.sim, 0) / take;
    return {
      accepted: avgTop >= threshold,
      score: Number(avgTop.toFixed(3)),
    };
  }
}
