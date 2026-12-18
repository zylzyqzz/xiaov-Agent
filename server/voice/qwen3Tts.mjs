import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Alibaba DashScope Qwen3-TTS-Flash adapter (STRICTLY VOICE SYNTHESIS ONLY)
 *
 * 5-Stage Evolution Voice Ladder for Moss V2.0 (`poop_cool`):
 * - Lv.1 Bella  (萌宝): 奶萌软糯幼崽声线 — Lv.1 萌芽小便便
 * - Lv.2 Momo   (茉兔): 古灵精怪调皮活泼 — Lv.2 觉醒大便便
 * - Lv.3 Mochi  (沙小弥): 聪明伶俐热心小大人 — Lv.3 长手脚便便
 * - Lv.4 Ethan  (晨煦): 阳光活力中二潮酷少年 — Lv.4 潮酷小 Baby
 * - Lv.5 Moon   (月白): 率性痞帅全能潮玩少年 — Lv.5 酷拽完全体
 * - Extra Vivian (十三): 拽拽可爱小暴躁傲娇音 — 自定义工坊可选
 */

export const QWEN_VOICES = [
  { id: 'Bella', name: '萌宝 (Bella)', desc: 'Lv.1 萌芽小便便 · 奶萌软糯', stageLevel: 1 },
  { id: 'Momo', name: '茉兔 (Momo)', desc: 'Lv.2 觉醒大便便 · 古灵精怪调皮', stageLevel: 2 },
  { id: 'Mochi', name: '沙小弥 (Mochi)', desc: 'Lv.3 长手脚便便 · 聪明伶俐小大人', stageLevel: 3 },
  { id: 'Ethan', name: '晨煦 (Ethan)', desc: 'Lv.4 潮酷小 Baby · 阳光活力朝气', stageLevel: 4 },
  { id: 'Moon', name: '月白 (Moon)', desc: 'Lv.5 酷拽完全体 · 率性痞帅少年', stageLevel: 5 },
  { id: 'Vivian', name: '十三 (Vivian)', desc: '自定义工坊 · 拽拽可爱傲娇风', stageLevel: null },
];

const DASHSCOPE_TTS_ENDPOINT =
  'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';

// In-memory cache of voices rejected by the current DashScope account/model during process lifetime
const unsupportedVoices = new Set();

// Lightweight LRU cache (128 entries) + persistent disk cache (max 200 wav files for <=90 char utterances)
const TTS_LRU_MAX = 128;
const TTS_DISK_MAX_FILES = 200;
const TTS_DISK_MAX_TEXT_LEN = 90;
const TTS_DISK_CACHE_DIR = path.resolve(import.meta.dirname, '..', 'data', 'tts-cache');
const ttsLruCache = new Map();

function ensureDiskCacheDir() {
  try {
    fs.mkdirSync(TTS_DISK_CACHE_DIR, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

function getDiskCachePath(cacheKey) {
  const hash = crypto.createHash('sha256').update(cacheKey).digest('hex');
  return path.join(TTS_DISK_CACHE_DIR, `${hash}.wav`);
}

function readDiskCachedTts(cacheKey, voice, requestedVoice) {
  try {
    const filePath = getDiskCachePath(cacheKey);
    if (!fs.existsSync(filePath)) return null;
    const buf = fs.readFileSync(filePath);
    if (!buf || buf.length < 44) return null;
    // Touch mtime for LRU eviction accuracy
    const now = new Date();
    try {
      fs.utimesSync(filePath, now, now);
    } catch {
      // ignore touch failures
    }
    return {
      mimeType: 'audio/wav',
      audioDataUrl: `data:audio/wav;base64,${buf.toString('base64')}`,
      voice,
      requestedVoice,
      fellBack: voice !== requestedVoice,
      fromDiskCache: true,
    };
  } catch {
    return null;
  }
}

function pruneDiskCacheIfNeeded() {
  try {
    const entries = fs
      .readdirSync(TTS_DISK_CACHE_DIR)
      .filter((name) => name.endsWith('.wav'))
      .map((name) => {
        const full = path.join(TTS_DISK_CACHE_DIR, name);
        try {
          const st = fs.statSync(full);
          return { full, mtimeMs: st.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    if (entries.length <= TTS_DISK_MAX_FILES) return;
    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const toRemove = entries.slice(0, entries.length - TTS_DISK_MAX_FILES);
    for (const item of toRemove) {
      try {
        fs.unlinkSync(item.full);
      } catch {
        // ignore unlink race
      }
    }
  } catch {
    // ignore cache prune errors
  }
}

function writeDiskCachedTts(cacheKey, wavBuffer) {
  try {
    if (!wavBuffer || wavBuffer.length < 44) return;
    if (!ensureDiskCacheDir()) return;
    const filePath = getDiskCachePath(cacheKey);
    fs.writeFileSync(filePath, wavBuffer);
    pruneDiskCacheIfNeeded();
  } catch {
    // never let disk cache errors break TTS
  }
}

function getCachedTts(key) {
  const hit = ttsLruCache.get(key);
  if (!hit) return null;
  ttsLruCache.delete(key);
  ttsLruCache.set(key, hit);
  return hit;
}

function setCachedTts(key, value) {
  if (ttsLruCache.size >= TTS_LRU_MAX) {
    const oldestKey = ttsLruCache.keys().next().value;
    if (oldestKey !== undefined) ttsLruCache.delete(oldestKey);
  }
  ttsLruCache.set(key, value);
}

export function getUnsupportedVoices() {
  return Array.from(unsupportedVoices);
}

function isVoiceRejectionError(status, errText = '') {
  if (status === 400 || status === 404) {
    return true;
  }
  const lower = String(errText || '').toLowerCase();
  return (
    lower.includes('voice') ||
    lower.includes('invalidparameter') ||
    lower.includes('not support') ||
    lower.includes('unsupported')
  );
}

async function requestDashScopeTts({ apiKey, model, text, voice }) {
  const resp = await fetch(DASHSCOPE_TTS_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      input: {
        text,
        voice,
        language_type: 'Chinese',
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    const err = new Error(`DashScope TTS HTTP ${resp.status}: ${errText.slice(0, 220)}`);
    err.httpStatus = resp.status;
    err.body = errText;
    err.isVoiceRejected = isVoiceRejectionError(resp.status, errText);
    throw err;
  }

  const data = await resp.json();
  const audioUrl = data?.output?.audio?.url;
  if (!audioUrl) {
    const err = new Error(`DashScope TTS missing audio.url: ${JSON.stringify(data).slice(0, 200)}`);
    err.isVoiceRejected = isVoiceRejectionError(200, JSON.stringify(data));
    throw err;
  }

  const audioResp = await fetch(audioUrl, { signal: AbortSignal.timeout(15_000) });
  if (!audioResp.ok) {
    throw new Error(`Failed downloading TTS wav: HTTP ${audioResp.status}`);
  }
  const buf = Buffer.from(await audioResp.arrayBuffer());
  return {
    mimeType: 'audio/wav',
    audioDataUrl: `data:audio/wav;base64,${buf.toString('base64')}`,
    voice,
    wavBuffer: buf,
  };
}

/**
 * Synthesizes speech using Alibaba DashScope `qwen3-tts-flash`.
 * Automatically falls back from `voice` -> `fallbackVoice` -> `'Moon'` (and caches unsupported
 * voices in memory for process lifetime) so Moss NEVER stalls or goes silent.
 */
export async function synthesizeQwen3Tts(text, voice = 'Bella', fallbackVoice = 'Moon') {
  const apiKey = process.env.DASHSCOPE_API_KEY;
  if (!apiKey) {
    throw new Error('DASHSCOPE_API_KEY not configured');
  }

  const cleanText = String(text || '')
    .replace(/\[[^\]]+\]/g, '')
    .replace(/[*_`#]/g, '')
    .trim();

  if (!cleanText) return null;

  const model = process.env.QWEN_TTS_MODEL || 'qwen3-tts-flash';
  const validIds = new Set(QWEN_VOICES.map((v) => v.id));

  const requestedVoice = validIds.has(voice) ? voice : 'Bella';
  const safeFallback = validIds.has(fallbackVoice) ? fallbackVoice : 'Moon';

  // Ordered candidate chain: primary -> fallbackVoice -> 'Moon' -> 'Ethan' -> 'Momo'
  const rawOrder = [requestedVoice, safeFallback, 'Moon', 'Ethan', 'Momo'];
  const candidates = [];
  for (const v of rawOrder) {
    if (!candidates.includes(v) && !unsupportedVoices.has(v)) {
      candidates.push(v);
    }
  }
  if (candidates.length === 0) {
    candidates.push('Moon');
  }

  const cacheKey = `${model}:${requestedVoice}:${cleanText}`;
  const cached = getCachedTts(cacheKey);
  if (cached) {
    return cached;
  }

  // Check persistent disk cache for short/reusable utterances (<= 90 chars)
  if (cleanText.length <= TTS_DISK_MAX_TEXT_LEN) {
    for (const candidate of candidates) {
      const diskKey = `${model}:${candidate}:${cleanText}`;
      const diskHit = readDiskCachedTts(diskKey, candidate, requestedVoice);
      if (diskHit) {
        setCachedTts(cacheKey, diskHit);
        return diskHit;
      }
    }
  }

  let lastErr = null;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    try {
      const result = await requestDashScopeTts({
        apiKey,
        model,
        text: cleanText,
        voice: candidate,
      });
      const { wavBuffer, ...publicResult } = result;
      const payload = {
        ...publicResult,
        requestedVoice,
        fellBack: candidate !== requestedVoice,
      };
      if (cleanText.length <= 160) {
        setCachedTts(cacheKey, payload);
      }
      if (cleanText.length <= TTS_DISK_MAX_TEXT_LEN && wavBuffer) {
        writeDiskCachedTts(`${model}:${candidate}:${cleanText}`, wavBuffer);
      }
      return payload;
    } catch (err) {
      lastErr = err;
      if (err.isVoiceRejected && i < candidates.length - 1) {
        unsupportedVoices.add(candidate);
        console.warn(
          `[Qwen3-TTS fallback] Voice "${candidate}" rejected (${err.httpStatus || 'err'}), retrying with "${candidates[i + 1]}"`
        );
        continue;
      }
      // Network/auth/quota errors or exhausted candidates: propagate cleanly
      if (!err.isVoiceRejected) {
        throw err;
      }
    }
  }

  throw lastErr || new Error('Qwen3-TTS failed for all candidate voices');
}
