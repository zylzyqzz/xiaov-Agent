/**
 * Alibaba DashScope Qwen3-ASR-Flash adapter (STRICTLY VOICE RECOGNITION ONLY)
 *
 * Powers universal hands-free voice input across all Chinese Android phones & browsers
 * via POST /api/asr with zero Google SpeechRecognizer dependency.
 */

const DASHSCOPE_ASR_ENDPOINT =
  'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/webm',
  'audio/mp4',
  'audio/m4a',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/aac',
  'audio/flac',
]);

const SHORT_SILENCE_ARTIFACTS = new Set([
  '',
  '。',
  '.',
  '，',
  ',',
  '嗯',
  '嗯。',
  '嗯，',
  '啊',
  '啊。',
  '呃',
  '呃。',
  '哦',
  '哦。',
  '唔',
  '唔。',
  '呵',
  '呵。',
  '哈',
  '哈。',
]);

function sanitizeMimeType(mimeType) {
  const base = String(mimeType || 'audio/wav')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (ALLOWED_AUDIO_MIMES.has(base)) {
    return base === 'audio/x-wav' || base === 'audio/wave' ? 'audio/wav' : base;
  }
  return 'audio/wav';
}

function stripDataUriPrefix(rawInput, fallbackMime) {
  const str = String(rawInput || '').trim();
  const match = str.match(/^data:([^;,]+)(?:;[^,]*)?,(.*)$/is);
  if (match) {
    return {
      mime: sanitizeMimeType(match[1] || fallbackMime),
      base64: match[2].replace(/\s+/g, ''),
    };
  }
  return {
    mime: sanitizeMimeType(fallbackMime),
    base64: str.replace(/\s+/g, ''),
  };
}

function estimateBase64Bytes(base64) {
  if (!base64) return 0;
  let padding = 0;
  if (base64.endsWith('==')) padding = 2;
  else if (base64.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/**
 * Checks whether a 16-bit PCM WAV payload is pure digital silence (or near-zero noise).
 */
function isPureSilentWav(base64, mime) {
  if (mime !== 'audio/wav') return false;
  try {
    const buf = Buffer.from(base64, 'base64');
    if (buf.length < 48) return true;
    // Standard RIFF/WAVE PCM16 header check
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
      return false;
    }
    const bitsPerSample = buf.readUInt16LE(34);
    if (bitsPerSample !== 16) return false;
    let sumSq = 0;
    let peak = 0;
    let count = 0;
    // Sample every 4th sample (2 bytes each -> step 8 bytes) for O(1ms) check
    for (let i = 44; i + 1 < buf.length; i += 8) {
      const sample = buf.readInt16LE(i) / 32768;
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
      sumSq += sample * sample;
      count += 1;
    }
    if (count === 0) return true;
    const rms = Math.sqrt(sumSq / count);
    return peak < 0.006 && rms < 0.002;
  } catch {
    return false;
  }
}

function extractTextFromChoiceContent(content) {
  if (typeof content === 'string') {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && typeof item.text === 'string') {
          return item.text;
        }
        return '';
      })
      .join('')
      .trim();
  }
  return '';
}

function cleanTranscript(rawText, { audioBytes, pureSilence }) {
  const text = String(rawText || '').trim();
  if (!text) return '';

  // Drop pure punctuation / whitespace artifacts regardless of length
  if (/^[\s.,。，、！？?!…·~—\-]+$/.test(text)) {
    return '';
  }

  // Filter tiny meaningless silence hallucination artifacts
  if (audioBytes < 14000 || pureSilence) {
    if (SHORT_SILENCE_ARTIFACTS.has(text)) {
      return '';
    }
    const stripped = text.replace(/[\s.,。，、！？?!…]+$/g, '');
    if (SHORT_SILENCE_ARTIFACTS.has(stripped)) {
      return '';
    }
  }

  return text;
}

/**
 * Transcribes speech audio using Alibaba DashScope `qwen3-asr-flash`.
 *
 * @param {object} params
 * @param {string} params.audioBase64 Base64 audio bytes (with or without data URI prefix)
 * @param {string} [params.mimeType='audio/wav'] Audio MIME type
 * @param {string} [params.language='zh'] ASR language hint
 * @returns {Promise<{ ok: true, text: string, model: string }>}
 */
export async function transcribeQwen3Asr({
  audioBase64,
  mimeType = 'audio/wav',
  language = 'zh',
} = {}) {
  const apiKey = process.env.DASHSCOPE_API_KEY;
  if (!apiKey) {
    throw new Error('DASHSCOPE_API_KEY not configured');
  }

  const model = process.env.QWEN_ASR_MODEL || 'qwen3-asr-flash';
  const { mime: safeMime, base64: rawBase64 } = stripDataUriPrefix(audioBase64, mimeType);
  const audioBytes = estimateBase64Bytes(rawBase64);

  if (!rawBase64 || audioBytes < 44) {
    return { ok: true, text: '', model };
  }

  const pureSilence = isPureSilentWav(rawBase64, safeMime);
  const dataUri = `data:${safeMime};base64,${rawBase64}`;

  const resp = await fetch(DASHSCOPE_ASR_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      input: {
        messages: [
          { role: 'system', content: [{ text: '' }] },
          { role: 'user', content: [{ audio: dataUri }] },
        ],
      },
      parameters: {
        asr_options: {
          language: String(language || 'zh').trim() || 'zh',
          enable_itn: true,
        },
      },
    }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    const err = new Error(`DashScope ASR HTTP ${resp.status}: ${errText.slice(0, 240)}`);
    err.httpStatus = resp.status;
    throw err;
  }

  const data = await resp.json();
  const content = data?.output?.choices?.[0]?.message?.content;
  const rawText = extractTextFromChoiceContent(content);
  const text = cleanTranscript(rawText, { audioBytes, pureSilence });

  return { ok: true, text, model };
}
