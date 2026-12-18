/**
 * Moss / Voo V5.0 Direct Aliyun Bailian (DashScope) Browser/Android Client
 *
 * 1 Single Aliyun Bailian API Key powers ALL 5 capabilities zero-server:
 * 1. Chat / Reasoning / Tool Calling (`qwen-flash` default, optional `qwen-plus`)
 * 2. Native Zero-Ad Web Search (`enable_search: true`)
 * 3. Vision Photo Search & Screenshot Coordinate Reading (`qwen3-vl-plus`)
 * 4. Voice Synthesis / TTS (`qwen3-tts-flash`)
 * 5. Speech Recognition / ASR (`qwen3-asr-flash`)
 */

import {
  DEFAULT_DASHSCOPE_BASE_URL,
  DEFAULT_LLM_MODEL,
  DEFAULT_VISION_MODEL,
  getStandaloneConfig,
} from './localBrainStore';

/* -------------------------------------------------------------------------- */
/*  Endpoints & Constants                                                     */
/* -------------------------------------------------------------------------- */

export const DASHSCOPE_COMPAT_BASE = DEFAULT_DASHSCOPE_BASE_URL;
export const DASHSCOPE_MULTIMODAL_ENDPOINT =
  'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';
export const DEFAULT_TTS_MODEL = 'qwen3-tts-flash';
export const DEFAULT_ASR_MODEL = 'qwen3-asr-flash';

const STREAM_TIMEOUT_MS = 55_000;
const VERIFY_TIMEOUT_MS = 12_000;
const TTS_TIMEOUT_MS = 15_000;
const ASR_TIMEOUT_MS = 20_000;
const VISION_TIMEOUT_MS = 35_000;

const MAX_RETRIES = 2;
const RETRY_BACKOFF_MS = [550, 1400];
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

const VALID_TTS_VOICES = new Set(['Bella', 'Momo', 'Mochi', 'Ethan', 'Moon', 'Vivian']);
const TTS_CACHE_MAX = 64;
const ttsMemoryCache = new Map<string, { audioDataUrl: string; voice: string }>();
const unsupportedTtsVoices = new Set<string>();

/* -------------------------------------------------------------------------- */
/*  Shared Types                                                              */
/* -------------------------------------------------------------------------- */

export interface BailianToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface BailianToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export type BailianMessageContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface BailianChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | BailianMessageContentPart[] | null;
  tool_calls?: BailianToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface StreamBailianChatParams {
  apiKey?: string;
  model?: string;
  customBaseUrl?: string;
  messages: BailianChatMessage[];
  tools?: BailianToolDefinition[] | null;
  enableSearch?: boolean;
  temperature?: number;
  maxTokens?: number;
  abortSignal?: AbortSignal;
  onTextDelta?: (delta: string, accumulatedCleanText: string) => void;
  onToolCallsDetected?: (toolCalls: BailianToolCall[]) => void;
}

export interface StreamBailianChatResult {
  content: string;
  rawContent: string;
  toolCalls: BailianToolCall[];
  finishReason: string | null;
  model: string;
}

export interface VerifyBailianResult {
  ok: boolean;
  latencyMs?: number;
  error?: string;
  model?: string;
}

export interface VisionAnalysisParams {
  imageDataUrl: string;
  prompt?: string;
  apiKey?: string;
  searchWeb?: boolean;
  model?: string;
  customBaseUrl?: string;
  abortSignal?: AbortSignal;
}

export interface VisionAnalysisResult {
  ok: boolean;
  text: string;
  model: string;
  error?: string;
}

/* -------------------------------------------------------------------------- */
/*  URL, Auth & Friendly Chinese Error Helpers                                */
/* -------------------------------------------------------------------------- */

function resolveChatCompletionsEndpoint(customBaseUrl?: string): {
  endpoint: string;
  isOfficialDashScope: boolean;
} {
  const raw = String(customBaseUrl ?? '').trim().replace(/\/+$/, '');
  if (!raw) {
    return {
      endpoint: `${DASHSCOPE_COMPAT_BASE}/chat/completions`,
      isOfficialDashScope: true,
    };
  }
  const endpoint = /\/chat\/completions$/i.test(raw) ? raw : `${raw}/chat/completions`;
  const isOfficialDashScope = /dashscope\.aliyuncs\.com/i.test(endpoint);
  return { endpoint, isOfficialDashScope };
}

function resolveApiKey(explicitKey?: string): string {
  const k = String(explicitKey ?? '').trim();
  if (k) return k;
  return getStandaloneConfig().bailianApiKey.trim();
}

export function formatBailianHttpError(status: number, rawBody = ''): string {
  const lower = String(rawBody || '').toLowerCase();
  if (status === 401 || lower.includes('invalid_api_key') || lower.includes('invalidapikey')) {
    return 'API Key 无效或未开通百炼';
  }
  if (
    status === 402 ||
    status === 429 ||
    lower.includes('arrearage') ||
    lower.includes('insufficient') ||
    lower.includes('quota') ||
    lower.includes('balance')
  ) {
    return '余额不足或额度已用完，请去百炼控制台充值几元';
  }
  if (status === 403) {
    return 'API Key 权限不足或尚未开通该模型服务';
  }
  if (status === 404) {
    return '模型名称或接口地址不存在，请检查配置';
  }
  if (status >= 500) {
    return `阿里云百炼服务暂时繁忙 (HTTP ${status})，请稍后重试`;
  }
  const snippet = String(rawBody || '').trim().slice(0, 120);
  return snippet ? `请求失败 (HTTP ${status}): ${snippet}` : `请求失败 (HTTP ${status})`;
}

function combineAbortSignals(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void; isTimedOut: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('REQUEST_TIMEOUT'));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason ?? new Error('ABORTED'));
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort(externalSignal.reason ?? new Error('ABORTED'));
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
    isTimedOut: () => timedOut,
  };
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/* -------------------------------------------------------------------------- */
/*  Scratchpad, Stage-Direction & Code-Leak Sanitization                      */
/* -------------------------------------------------------------------------- */

const STAGE_DIRECTION_KEYWORD_RE =
  /(?:笑|眨|跳|蹦|歪头|点头|摇头|挥手|搓手|插兜|响指|甩|呆毛|尾巴|鼓肚子|擦汗|害羞|脸红|撇嘴|瞪|眯|凑近|哼|嘿|嘻|噗|咳|叹气|眨巴|拍胸|大拇指|比心|耸肩|托腮|叉腰|哈欠|懒腰|小声|嘀咕|得意|骄傲|开心|兴奋|委屈|认真|偷笑|坏笑|挑眉|墨镜|抱臂|扭|晃|转圈|鞠躬|敬礼|捂嘴|捂脸|摸头|蹭|扑|翻白眼|喘气|流汗|冒烟|星星眼|吐舌|眨眼|跺脚|招手|伸手|拍手|鼓掌|嘟嘴|鼓腮|仰头|低头|摆手|举手|比划|竖耳|摇尾|打滚|蹦跶|跳脚|眨了眨|看了看|顿了顿|轻声|嘀咕着|笑着|说着|想着|看着|盯着|眯眼|抿嘴|撇了撇|哼了一声|清了清嗓子|深吸|摊手|挠头|鼓气|炸毛|呼噜|摇晃|转身|起身|弯腰|拍拍|揉眼|摸摸|戳|呲牙|虎牙|推眼镜|推墨镜|拉围巾|小跑|冲刺|坐下|蹲下|漂浮|飘起|放光|闪烁|放电|噼啪|咔嚓|啪叽)/;

const STAGE_DIRECTION_SUFFIX_RE = /(?:着|了一下|了一声|的样子|脸|状)$/;

const FACTUAL_PAREN_RE =
  /^(?:v?\d+(?:\.\d+)*|\d+\s*(?:°C|℃|℉|%|km\/h|km|m|cm|mm|kg|g|元|块|点|分|秒|小时|天|月|日|年|px|MB|GB|KB|ms|s|min|h)|(?:今天|明天|后天|昨天|上午|下午|晚上|凌晨|周一|周二|周三|周四|周五|周六|周日|星期[一二三四五六日天]|UTC[+-]\d+)[^（）()]*)$/i;

function isStageDirectionText(inner: string): boolean {
  const trimmed = inner.trim();
  if (!trimmed) return true;
  if (FACTUAL_PAREN_RE.test(trimmed)) return false;
  return STAGE_DIRECTION_KEYWORD_RE.test(trimmed) || STAGE_DIRECTION_SUFFIX_RE.test(trimmed);
}

/**
 * Removes roleplay physical-action narration such as `*搓手*`, `（蹦跳）`, `(歪头)`
 * while preserving factual parentheses like `(25°C)`, `(明天9点)`, `(v5.0)`.
 */
export function stripStageDirections(text: string): string {
  let s = String(text || '');
  if (!s) return '';

  // Handle **bold** first so double asterisks never leave stray `*` behind
  s = s.replace(/\*\*([^*\n]{1,80})\*\*/g, (_m, inner: string) =>
    inner.length <= 40 && isStageDirectionText(inner) ? '' : inner
  );

  // Strip markdown/roleplay single-asterisk actions like *挥手*, *挠头笑*, *打响指*
  s = s.replace(/\*[^*\n]{1,40}\*/g, '');

  // Strip Chinese parenthetical stage/expression/action narration
  s = s.replace(/（([^（）\n]{1,36})）/g, (full, inner: string) =>
    isStageDirectionText(inner) ? '' : full
  );

  // Strip ASCII parenthetical stage/expression/action narration
  s = s.replace(/\(([^()\n]{1,36})\)/g, (full, inner: string) =>
    isStageDirectionText(inner) ? '' : full
  );

  // Clean stray spaces & orphan leading punctuation left behind after stripping
  s = s.replace(/[ \t]{2,}/g, ' ');
  s = s.replace(/[ \t]+([，。！？；：、,.!?;:])/g, '$1');
  s = s.replace(/([，。！？；：、])[ \t]+/g, '$1');
  s = s.replace(/^(\s*\[[a-z_]+\])[，,、；;：:\s]+/i, '$1 ');
  s = s.replace(/^[，,、；;：:\s]+/, '');
  s = s.replace(/(\n)[，,、；;：:\s]+/g, '$1');
  return s.trim();
}

function hasUnclosedTrailingStageMarker(raw: string): boolean {
  const tail = raw.slice(-40);
  if (!tail) return false;
  if (tail.lastIndexOf('（') > tail.lastIndexOf('）')) return true;
  if (tail.lastIndexOf('(') > tail.lastIndexOf(')')) return true;
  const lastLine = tail.slice(tail.lastIndexOf('\n') + 1);
  const withoutPairedStars = lastLine
    .replace(/\*\*[^*\n]+\*\*/g, '')
    .replace(/\*[^*\n]+\*/g, '');
  if (withoutPairedStars.includes('*')) return true;
  return false;
}

/**
 * Strips `<think>...</think>`, `[thinking]...[/thinking]`, fenced code blocks,
 * raw HTML blocks, leaked synthetic tool logs, and roleplay stage directions from LLM replies.
 */
export function stripBailianScratchpad(raw: string): string {
  let s = String(raw || '');

  // 1. Strip any leaked synthetic tool-summary blocks if ever produced
  if (s.includes('[本轮已调用工具摘要]') && s.includes('[回复]')) {
    s = s.slice(s.lastIndexOf('[回复]') + 4);
  }
  s = s.replace(/\[本轮已调用工具摘要\][\s\S]*?(?=\[(?:speaking|curious|tsundere|celebrate)\]|$)/gi, '');

  // 2. Remove paired reasoning / thinking blocks
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, '');
  s = s.replace(/<thinking>[\s\S]*?<\/thinking>/gi, '');
  s = s.replace(/\[thinking\][\s\S]*?\[\/thinking\]/gi, '');

  // If a closing think tag remains after unclosed prefix, keep only text after it
  const lower = s.toLowerCase();
  const lastClose = Math.max(
    lower.lastIndexOf('[/thinking]'),
    lower.lastIndexOf('</thinking>'),
    lower.lastIndexOf('</think>')
  );
  if (lastClose >= 0) {
    const closeMatch = s.slice(lastClose).match(/^(?:\[\/thinking\]|<\/thinking>|<\/think>)/i);
    if (closeMatch) {
      s = s.slice(lastClose + closeMatch[0].length);
    }
  }
  // Strip any unclosed trailing <think> / [thinking]
  s = s.replace(/(?:<think>|<thinking>|\[thinking\])[\s\S]*$/gi, '');

  // 3. Strip fenced code blocks, raw HTML documents, inline JSON tool payloads
  s = s.replace(/```[\s\S]*?```/g, '');
  s = s.replace(/<!DOCTYPE\s+html[\s\S]*?(?:<\/html>|$)/gi, '');
  s = s.replace(
    /<(?:html|head|body|style|script|div|svg)\b[\s\S]*?<\/(?:html|head|body|style|script|div|svg)>/gi,
    ''
  );
  s = s.replace(/^\s*\{[\s\S]*"(?:tool|tool_calls|function|arguments)"[\s\S]*\}\s*$/gm, '');

  // 4. Strip physical/expression stage-direction narration
  s = stripStageDirections(s);

  return s.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Stateful incremental cleaner for streaming text deltas so `<think>...</think>`,
 * fenced code blocks, and partial stage directions never leak into `onTextDelta`.
 */
class StreamingCleanAccumulator {
  private raw = '';
  private emittedLen = 0;

  push(chunk: string): { delta: string; clean: string } {
    this.raw += chunk;

    // Hold back emission while inside an unclosed think block or fenced code block
    const lower = this.raw.toLowerCase();
    const openThinkIdx = Math.max(
      lower.lastIndexOf('<think>'),
      lower.lastIndexOf('<thinking>'),
      lower.lastIndexOf('[thinking]')
    );
    const closeThinkIdx = Math.max(
      lower.lastIndexOf('</think>'),
      lower.lastIndexOf('</thinking>'),
      lower.lastIndexOf('[/thinking]')
    );
    if (openThinkIdx > closeThinkIdx) {
      return { delta: '', clean: this.getClean().slice(0, this.emittedLen) };
    }

    const fenceCount = (this.raw.match(/```/g) || []).length;
    if (fenceCount % 2 === 1) {
      return { delta: '', clean: this.getClean().slice(0, this.emittedLen) };
    }

    // Hold back if trailing chars look like start of `<think` or `[think` or ```` ``` ````
    if (/(?:<t(?:h(?:i(?:n(?:k(?:i(?:n(?:g)?)?)?)?)?)?)?|\[t(?:h(?:i(?:n(?:k(?:i(?:n(?:g)?)?)?)?)?)?)?|`{1,2})$/i.test(this.raw)) {
      return { delta: '', clean: this.getClean().slice(0, this.emittedLen) };
    }

    // Hold back if trailing 40 chars contain an unclosed `（`, `(`, or `*` stage-direction marker
    if (hasUnclosedTrailingStageMarker(this.raw)) {
      return { delta: '', clean: this.getClean().slice(0, this.emittedLen) };
    }

    const clean = stripBailianScratchpad(this.raw);
    if (clean.length <= this.emittedLen) {
      return { delta: '', clean };
    }
    const delta = clean.slice(this.emittedLen);
    this.emittedLen = clean.length;
    return { delta, clean };
  }

  flush(): { delta: string; clean: string } {
    const clean = stripBailianScratchpad(this.raw);
    if (clean.length <= this.emittedLen) {
      return { delta: '', clean };
    }
    const delta = clean.slice(this.emittedLen);
    this.emittedLen = clean.length;
    return { delta, clean };
  }

  getRaw(): string {
    return this.raw;
  }

  getClean(): string {
    return stripBailianScratchpad(this.raw);
  }
}

/* -------------------------------------------------------------------------- */
/*  1. Verify Bailian API Key                                                 */
/* -------------------------------------------------------------------------- */

export async function verifyBailianApiKey(
  apiKey: string,
  model = DEFAULT_LLM_MODEL,
  customBaseUrl = ''
): Promise<VerifyBailianResult> {
  const cleanKey = String(apiKey || '').trim();
  const cleanModel = String(model || DEFAULT_LLM_MODEL).trim() || DEFAULT_LLM_MODEL;
  const { endpoint, isOfficialDashScope } = resolveChatCompletionsEndpoint(customBaseUrl);

  if (!cleanKey && isOfficialDashScope) {
    return { ok: false, error: '请先填入阿里云百炼 API Key', model: cleanModel };
  }

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { signal, cleanup, isTimedOut } = combineAbortSignals(undefined, VERIFY_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (cleanKey) {
      headers.Authorization = `Bearer ${cleanKey}`;
    }

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cleanModel,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 10,
        temperature: 0,
      }),
      signal,
    });

    const latencyMs = Math.max(
      0,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt)
    );

    if (!resp.ok) {
      const bodyText = await resp.text().catch(() => '');
      return {
        ok: false,
        latencyMs,
        model: cleanModel,
        error: formatBailianHttpError(resp.status, bodyText),
      };
    }

    const data = (await resp.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string } }>;
      model?: string;
    } | null;

    if (!data || !Array.isArray(data.choices) || data.choices.length === 0) {
      return {
        ok: false,
        latencyMs,
        model: cleanModel,
        error: '接口返回异常，未检测到模型输出',
      };
    }

    return {
      ok: true,
      latencyMs,
      model: data.model || cleanModel,
    };
  } catch (err) {
    const latencyMs = Math.max(
      0,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt)
    );
    return {
      ok: false,
      latencyMs,
      model: cleanModel,
      error: isTimedOut()
        ? '连接百炼超时（12秒），请检查手机网络'
        : `网络连接失败：${err instanceof Error ? err.message : '请检查网络状态'}`,
    };
  } finally {
    cleanup();
  }
}

/* -------------------------------------------------------------------------- */
/*  2. True SSE Streaming Chat / Tool Calling / Native Web Search             */
/* -------------------------------------------------------------------------- */

interface MutableToolCallSlot {
  id: string;
  name: string;
  arguments: string;
}

export async function streamBailianChat(
  params: StreamBailianChatParams
): Promise<StreamBailianChatResult> {
  const cfg = getStandaloneConfig();
  const apiKey = resolveApiKey(params.apiKey);
  const model = String(params.model || cfg.llmModel || DEFAULT_LLM_MODEL).trim() || DEFAULT_LLM_MODEL;
  const customBaseUrl = params.customBaseUrl !== undefined ? params.customBaseUrl : cfg.customBaseUrl;
  const { endpoint, isOfficialDashScope } = resolveChatCompletionsEndpoint(customBaseUrl);

  if (!apiKey && isOfficialDashScope) {
    throw new Error('请先在设置中配置阿里云百炼 API Key');
  }

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (params.abortSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const { signal, cleanup, isTimedOut } = combineAbortSignals(params.abortSignal, STREAM_TIMEOUT_MS);

    try {
      const requestBody: Record<string, unknown> = {
        model,
        messages: params.messages,
        stream: true,
        temperature: params.temperature ?? 0.65,
      };

      if (typeof params.maxTokens === 'number' && params.maxTokens > 0) {
        requestBody.max_tokens = params.maxTokens;
      }

      if (Array.isArray(params.tools) && params.tools.length > 0) {
        requestBody.tools = params.tools;
        requestBody.tool_choice = 'auto';
      }

      if (params.enableSearch && isOfficialDashScope) {
        requestBody.enable_search = true;
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      };
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody),
        signal,
      });

      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        const friendly = formatBailianHttpError(resp.status, errText);
        const httpErr = new Error(friendly) as Error & { status?: number; retryable?: boolean };
        httpErr.status = resp.status;
        httpErr.retryable = RETRYABLE_STATUS.has(resp.status);
        throw httpErr;
      }

      // Non-streaming JSON fallback if a custom proxy ignored `stream: true`
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (!resp.body || contentType.includes('application/json')) {
        const json = (await resp.json()) as {
          choices?: Array<{
            finish_reason?: string | null;
            message?: {
              content?: string | null;
              tool_calls?: BailianToolCall[];
            };
          }>;
        };
        const choice = json?.choices?.[0];
        const rawContent = String(choice?.message?.content ?? '');
        const cleanContent = stripBailianScratchpad(rawContent);
        const toolCalls = Array.isArray(choice?.message?.tool_calls)
          ? choice.message.tool_calls.filter((tc) => tc?.function?.name)
          : [];
        if (cleanContent) {
          params.onTextDelta?.(cleanContent, cleanContent);
        }
        if (toolCalls.length > 0) {
          params.onToolCallsDetected?.(toolCalls);
        }
        if (!cleanContent && toolCalls.length === 0 && attempt < MAX_RETRIES) {
          throw Object.assign(new Error('模型返回空内容'), { retryable: true });
        }
        return {
          content: cleanContent,
          rawContent,
          toolCalls,
          finishReason: choice?.finish_reason ?? null,
          model,
        };
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      const accumulator = new StreamingCleanAccumulator();
      const toolSlots = new Map<number, MutableToolCallSlot>();
      let sseBuffer = '';
      let finishReason: string | null = null;
      let toolNoticeSent = false;

      const processSseLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) return;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') return;

        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{
              finish_reason?: string | null;
              delta?: {
                content?: string | null;
                tool_calls?: Array<{
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }>;
              };
            }>;
          };
          const choice = parsed?.choices?.[0];
          if (!choice) return;
          if (choice.finish_reason) {
            finishReason = choice.finish_reason;
          }
          const delta = choice.delta;
          if (!delta) return;

          if (typeof delta.content === 'string' && delta.content.length > 0) {
            const { delta: cleanDelta, clean } = accumulator.push(delta.content);
            if (cleanDelta && toolSlots.size === 0) {
              params.onTextDelta?.(cleanDelta, clean);
            }
          }

          if (Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0) {
            for (const tc of delta.tool_calls) {
              const idx = typeof tc.index === 'number' ? tc.index : toolSlots.size;
              let slot = toolSlots.get(idx);
              if (!slot) {
                slot = {
                  id: tc.id || `call_${Date.now().toString(36)}_${idx}`,
                  name: '',
                  arguments: '',
                };
                toolSlots.set(idx, slot);
              }
              if (tc.id) slot.id = tc.id;
              if (tc.function?.name) slot.name += tc.function.name;
              if (tc.function?.arguments) slot.arguments += tc.function.arguments;
            }
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        let nlIdx = sseBuffer.indexOf('\n');
        while (nlIdx >= 0) {
          const line = sseBuffer.slice(0, nlIdx);
          sseBuffer = sseBuffer.slice(nlIdx + 1);
          processSseLine(line);
          nlIdx = sseBuffer.indexOf('\n');
        }
      }
      if (sseBuffer.trim()) {
        processSseLine(sseBuffer);
      }

      const finalToolCalls: BailianToolCall[] = Array.from(toolSlots.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, slot]) => ({
          id: slot.id,
          type: 'function' as const,
          function: {
            name: slot.name.trim(),
            arguments: slot.arguments.trim() || '{}',
          },
        }))
        .filter((tc) => tc.function.name.length > 0);

      if (finalToolCalls.length > 0 && !toolNoticeSent) {
        toolNoticeSent = true;
        params.onToolCallsDetected?.(finalToolCalls);
      }

      if (finalToolCalls.length === 0) {
        const flushed = accumulator.flush();
        if (flushed.delta) {
          params.onTextDelta?.(flushed.delta, flushed.clean);
        }
      }

      const cleanContent = accumulator.getClean();
      const rawContent = accumulator.getRaw();

      if (!cleanContent && finalToolCalls.length === 0) {
        const emptyErr = new Error('模型本次返回空响应') as Error & { retryable?: boolean };
        emptyErr.retryable = true;
        throw emptyErr;
      }

      return {
        content: cleanContent,
        rawContent,
        toolCalls: finalToolCalls,
        finishReason,
        model,
      };
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      lastError = error;

      // Never retry on explicit user abort
      if (params.abortSignal?.aborted || error.name === 'AbortError') {
        if (isTimedOut() && attempt < MAX_RETRIES && !params.abortSignal?.aborted) {
          // Timeout can be retried once
        } else {
          throw error;
        }
      }

      const isRetryable =
        Boolean((error as { retryable?: boolean }).retryable) ||
        isTimedOut() ||
        /network|failed to fetch|load failed|timeout/i.test(error.message);

      if (!isRetryable || attempt >= MAX_RETRIES) {
        throw error;
      }

      await sleep(RETRY_BACKOFF_MS[attempt] ?? 1200, params.abortSignal);
    } finally {
      cleanup();
    }
  }

  throw lastError ?? new Error('百炼对话请求失败');
}

/* -------------------------------------------------------------------------- */
/*  3. Voice Synthesis — Qwen3-TTS-Flash (LRU 64 Cache)                       */
/* -------------------------------------------------------------------------- */

function getCachedTtsClip(key: string): { audioDataUrl: string; voice: string } | null {
  const hit = ttsMemoryCache.get(key);
  if (!hit) return null;
  ttsMemoryCache.delete(key);
  ttsMemoryCache.set(key, hit);
  return hit;
}

function putCachedTtsClip(key: string, val: { audioDataUrl: string; voice: string }): void {
  if (ttsMemoryCache.size >= TTS_CACHE_MAX) {
    const oldest = ttsMemoryCache.keys().next().value;
    if (oldest !== undefined) ttsMemoryCache.delete(oldest);
  }
  ttsMemoryCache.set(key, val);
}

function cleanTextForTts(text: string): string {
  return stripStageDirections(String(text || ''))
    .replace(/\[[^\]]+\]/g, '')
    .replace(/[*_`#>~]/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTtsVoiceRejected(status: number, bodyText: string): boolean {
  if (status === 400 || status === 404) return true;
  const lower = bodyText.toLowerCase();
  return (
    lower.includes('voice') ||
    lower.includes('invalidparameter') ||
    lower.includes('unsupported') ||
    lower.includes('not support')
  );
}

/**
 * Synthesizes spoken audio directly via Aliyun Bailian `qwen3-tts-flash`.
 * Returns the directly playable OSS audio URL (`output.audio.url`) and caches up to 64 clips.
 */
export async function synthesizeBailianTts(
  text: string,
  voice = 'Bella',
  fallbackVoice = 'Moon',
  apiKey?: string
): Promise<{ audioDataUrl: string; voice: string } | null> {
  const key = resolveApiKey(apiKey);
  if (!key) return null;

  const cleanText = cleanTextForTts(text);
  if (!cleanText) return null;

  const requestedVoice = VALID_TTS_VOICES.has(voice) ? voice : 'Bella';
  const safeFallback = VALID_TTS_VOICES.has(fallbackVoice) ? fallbackVoice : 'Moon';

  const cacheKey = `${DEFAULT_TTS_MODEL}:${requestedVoice}:${cleanText}`;
  const cached = getCachedTtsClip(cacheKey);
  if (cached) return cached;

  const candidateOrder: string[] = [];
  for (const v of [requestedVoice, safeFallback, 'Moon', 'Ethan', 'Momo']) {
    if (!candidateOrder.includes(v) && !unsupportedTtsVoices.has(v)) {
      candidateOrder.push(v);
    }
  }
  if (candidateOrder.length === 0) candidateOrder.push('Moon');

  for (let i = 0; i < candidateOrder.length; i++) {
    const candidate = candidateOrder[i];
    const { signal, cleanup } = combineAbortSignals(undefined, TTS_TIMEOUT_MS);
    try {
      const resp = await fetch(DASHSCOPE_MULTIMODAL_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: DEFAULT_TTS_MODEL,
          input: {
            text: cleanText,
            voice: candidate,
            language_type: 'Chinese',
          },
        }),
        signal,
      });

      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        if (isTtsVoiceRejected(resp.status, errBody) && i < candidateOrder.length - 1) {
          unsupportedTtsVoices.add(candidate);
          continue;
        }
        return null;
      }

      const data = (await resp.json().catch(() => null)) as {
        output?: { audio?: { url?: string } };
      } | null;
      const audioUrl = String(data?.output?.audio?.url || '').trim();
      if (!audioUrl) {
        if (i < candidateOrder.length - 1) continue;
        return null;
      }

      const result = { audioDataUrl: audioUrl, voice: candidate };
      if (cleanText.length <= 160) {
        putCachedTtsClip(cacheKey, result);
      }
      return result;
    } catch {
      return null;
    } finally {
      cleanup();
    }
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/*  4. Speech Recognition — Qwen3-ASR-Flash (Exact server/voice/qwen3Asr)     */
/* -------------------------------------------------------------------------- */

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

function sanitizeAudioMime(mimeType?: string): string {
  const base = String(mimeType || 'audio/wav')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (ALLOWED_AUDIO_MIMES.has(base)) {
    return base === 'audio/x-wav' || base === 'audio/wave' ? 'audio/wav' : base;
  }
  return 'audio/wav';
}

function stripAudioDataUri(rawInput: string, fallbackMime = 'audio/wav'): {
  mime: string;
  base64: string;
} {
  const str = String(rawInput || '').trim();
  const match = str.match(/^data:([^;,]+)(?:;[^,]*)?,(.*)$/is);
  if (match) {
    return {
      mime: sanitizeAudioMime(match[1] || fallbackMime),
      base64: match[2].replace(/\s+/g, ''),
    };
  }
  return {
    mime: sanitizeAudioMime(fallbackMime),
    base64: str.replace(/\s+/g, ''),
  };
}

function estimateBase64ByteLength(base64: string): number {
  if (!base64) return 0;
  let pad = 0;
  if (base64.endsWith('==')) pad = 2;
  else if (base64.endsWith('=')) pad = 1;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - pad);
}

function isPureSilentWavBrowser(base64: string, mime: string): boolean {
  if (mime !== 'audio/wav' || typeof atob !== 'function') return false;
  try {
    const bin = atob(base64);
    const len = bin.length;
    if (len < 48) return true;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);

    // Verify RIFF/WAVE header
    if (
      bytes[0] !== 0x52 ||
      bytes[1] !== 0x49 ||
      bytes[2] !== 0x46 ||
      bytes[3] !== 0x46 ||
      bytes[8] !== 0x57 ||
      bytes[9] !== 0x41 ||
      bytes[10] !== 0x56 ||
      bytes[11] !== 0x45
    ) {
      return false;
    }

    const view = new DataView(bytes.buffer);
    const bitsPerSample = view.getUint16(34, true);
    if (bitsPerSample !== 16) return false;

    let sumSq = 0;
    let peak = 0;
    let count = 0;
    for (let i = 44; i + 1 < len; i += 8) {
      const sample = view.getInt16(i, true) / 32768;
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

function extractAsrText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string') {
          return (item as { text: string }).text;
        }
        return '';
      })
      .join('')
      .trim();
  }
  return '';
}

function cleanAsrTranscript(rawText: string, audioBytes: number, pureSilence: boolean): string {
  const text = String(rawText || '').trim();
  if (!text) return '';
  if (/^[\s.,。，、！？?!…·~—\-]+$/.test(text)) return '';
  if (audioBytes < 14000 || pureSilence) {
    if (SHORT_SILENCE_ARTIFACTS.has(text)) return '';
    const stripped = text.replace(/[\s.,。，、！？?!…]+$/g, '');
    if (SHORT_SILENCE_ARTIFACTS.has(stripped)) return '';
  }
  return text;
}

export async function transcribeBailianAsr(
  audioBase64: string,
  apiKey?: string,
  options: { mimeType?: string; language?: string } = {}
): Promise<{ ok: boolean; text: string; error?: string }> {
  const key = resolveApiKey(apiKey);
  if (!key) {
    return { ok: false, text: '', error: '请先在设置中配置阿里云百炼 API Key' };
  }

  const { mime: safeMime, base64: rawBase64 } = stripAudioDataUri(
    audioBase64,
    options.mimeType || 'audio/wav'
  );
  const audioBytes = estimateBase64ByteLength(rawBase64);
  if (!rawBase64 || audioBytes < 44) {
    return { ok: true, text: '' };
  }

  const pureSilence = isPureSilentWavBrowser(rawBase64, safeMime);
  const dataUri = `data:${safeMime};base64,${rawBase64}`;
  const language = String(options.language || 'zh').trim() || 'zh';

  const { signal, cleanup, isTimedOut } = combineAbortSignals(undefined, ASR_TIMEOUT_MS);
  try {
    const resp = await fetch(DASHSCOPE_MULTIMODAL_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: DEFAULT_ASR_MODEL,
        input: {
          messages: [
            { role: 'system', content: [{ text: '' }] },
            { role: 'user', content: [{ audio: dataUri }] },
          ],
        },
        parameters: {
          asr_options: {
            language,
            enable_itn: true,
          },
        },
      }),
      signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        text: '',
        error: formatBailianHttpError(resp.status, errText),
      };
    }

    const data = (await resp.json().catch(() => null)) as {
      output?: {
        choices?: Array<{
          message?: { content?: unknown };
        }>;
      };
    } | null;

    const rawText = extractAsrText(data?.output?.choices?.[0]?.message?.content);
    const cleanText = cleanAsrTranscript(rawText, audioBytes, pureSilence);
    return { ok: true, text: cleanText };
  } catch (err) {
    return {
      ok: false,
      text: '',
      error: isTimedOut()
        ? '语音识别超时，请重试'
        : `语音识别失败：${err instanceof Error ? err.message : '网络异常'}`,
    };
  } finally {
    cleanup();
  }
}

/* -------------------------------------------------------------------------- */
/*  5. Vision Analysis — Qwen3-VL-Plus (Photo Search & Screenshot Reading)    */
/* -------------------------------------------------------------------------- */

function normalizeImageDataUrl(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(?:data:image\/|https?:\/\/)/i.test(s)) return s;
  return `data:image/jpeg;base64,${s.replace(/\s+/g, '')}`;
}

export async function analyzeImageWithBailianVision(
  params: VisionAnalysisParams
): Promise<VisionAnalysisResult> {
  const cfg = getStandaloneConfig();
  const apiKey = resolveApiKey(params.apiKey);
  const model =
    String(params.model || cfg.visionModel || DEFAULT_VISION_MODEL).trim() || DEFAULT_VISION_MODEL;
  const customBaseUrl =
    params.customBaseUrl !== undefined ? params.customBaseUrl : cfg.customBaseUrl;
  const { endpoint, isOfficialDashScope } = resolveChatCompletionsEndpoint(customBaseUrl);

  if (!apiKey && isOfficialDashScope) {
    return { ok: false, text: '', model, error: '请先在设置中配置阿里云百炼 API Key' };
  }

  const imageUrl = normalizeImageDataUrl(params.imageDataUrl);
  if (!imageUrl) {
    return { ok: false, text: '', model, error: '图片数据为空，无法识图' };
  }

  const promptText =
    String(params.prompt || '').trim() ||
    '请仔细识别这张图片中的核心主体、文字、商品或场景信息，并用自然简洁的中文给出清晰解答。';

  const { signal, cleanup, isTimedOut } = combineAbortSignals(params.abortSignal, VISION_TIMEOUT_MS);
  try {
    const body: Record<string, unknown> = {
      model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: imageUrl } },
            { type: 'text', text: promptText },
          ],
        },
      ],
      temperature: 0.35,
    };

    if (params.searchWeb && isOfficialDashScope) {
      body.enable_search = true;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      return {
        ok: false,
        text: '',
        model,
        error: formatBailianHttpError(resp.status, errBody),
      };
    }

    const data = (await resp.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    } | null;

    const rawContent = data?.choices?.[0]?.message?.content;
    const text =
      typeof rawContent === 'string'
        ? stripBailianScratchpad(rawContent)
        : Array.isArray(rawContent)
          ? stripBailianScratchpad(rawContent.map((p) => p?.text || '').join(''))
          : '';

    if (!text) {
      return { ok: false, text: '', model, error: '识图模型未返回有效结果' };
    }

    return { ok: true, text, model };
  } catch (err) {
    return {
      ok: false,
      text: '',
      model,
      error: isTimedOut()
        ? '识图请求超时，请重试'
        : `识图失败：${err instanceof Error ? err.message : '网络异常'}`,
    };
  } finally {
    cleanup();
  }
}
