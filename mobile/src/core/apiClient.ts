import type {
  BotTask,
  ChatTurn,
  MobilePermissionsConfig,
  MossMood,
  MossProfile,
  VoiceOption,
} from '../types';
import type {
  AppVersionInfo,
  CareInteractionType,
  ClientToolCall,
  ClientToolResult,
  DeviceContext,
  EvolutionAchievement,
  EvolutionEvent,
  EvolutionStageLevel,
  EvolutionStageSpec,
  EvolutionState,
  MemoryFact,
  PersistedChatTurn,
  QuotaSummary,
  SpeciesCatalogEntry,
  SpeciesId,
  UiCommand,
} from './evolutionTypes';
import { getEffectiveStageLevel } from './evolutionTypes';
import {
  addLocalMemory,
  awardLocalXp,
  buildLocalScheduleDisplayText,
  clearLocalChatHistory,
  deleteLocalMemory,
  getLocalAppStateSnapshot,
  getLocalChatHistory,
  getLocalEvolution,
  getLocalProfile,
  getLocalStageSpec,
  getStandaloneConfig,
  hasValidBailianKey,
  listLocalMemories,
  markNativeFiredLocalSchedules,
  pollDueLocalSchedules,
  recordLocalCare,
  resetLocalEvolution,
  saveLocalProfile,
  saveStandaloneConfig,
  setLocalPreviewStage,
  syncAllSchedulesToNative,
  toggleLocalTask,
  type RunMode,
  type StandaloneConfig,
} from './localBrainStore';
import { nativePhoneBridge } from './nativeBridge';
import {
  synthesizeBailianTts,
  verifyBailianApiKey,
  type VerifyBailianResult,
} from './dashscopeDirect';
import {
  abortLocalAgentTurn,
  resumeLocalAgentTurnWithClientTools,
  resumeLocalAgentTurnWithInteraction,
  runLocalAgentTurn,
  runLocalVisionSearch,
  steerLocalAgentTurn,
} from './localAgentLoop';

export {
  getStandaloneConfig,
  saveStandaloneConfig,
  hasValidBailianKey,
  verifyBailianApiKey,
  syncAllSchedulesToNative,
  type StandaloneConfig,
  type RunMode,
  type VerifyBailianResult,
};

export function isStandaloneMode(): boolean {
  return getStandaloneConfig().runMode !== 'server';
}

export const CURRENT_APP_VERSION_CODE = 501;
export const CURRENT_APP_VERSION_NAME = '5.0.1';

export const DEFAULT_CLOUD_SERVER_URL = 'https://v.aimj.xin';
export const DEFAULT_LAN_SERVER_URL = 'http://192.168.100.235:3456';

const REMOTE_CONFIG_STORAGE_KEY = 'moss_remote_connection_v1';
const DEVICE_ID_STORAGE_KEY = 'moss_device_archive_id_v1';
const PING_TIMEOUT_MS = 5000;

export function normalizeDeviceId(raw: string | undefined | null): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'default') return 'default';
  if (!/^[a-z0-9][a-z0-9_-]{3,47}$/.test(s)) return '';
  return s;
}

function createRandomDeviceId(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let suffix = '';
  try {
    const arr = new Uint8Array(8);
    crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) {
      suffix += alphabet[arr[i] % alphabet.length];
    }
  } catch {
    for (let i = 0; i < 8; i++) {
      suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  }
  return `moss-${suffix}`;
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    const existing = normalizeDeviceId(window.localStorage.getItem(DEVICE_ID_STORAGE_KEY));
    if (existing) return existing;
    const fresh = createRandomDeviceId();
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return 'default';
  }
}

export function setDeviceId(rawId: string): { ok: boolean; deviceId: string; error?: string } {
  const normalized = normalizeDeviceId(rawId);
  if (!normalized) {
    return {
      ok: false,
      deviceId: getOrCreateDeviceId(),
      error: '档案码需为 4~48 位字母、数字、短横线或下划线（或填 default）',
    };
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, normalized);
    } catch {
      // ignore
    }
  }
  return { ok: true, deviceId: normalized };
}

export function generateFreshDeviceId(): string {
  const fresh = createRandomDeviceId();
  setDeviceId(fresh);
  return fresh;
}

export interface RemoteConnectionConfig {
  serverUrl: string;
  accessToken: string;
}

export interface PendingConfirmation {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  reason: string;
  summary: string;
  createdAt: number;
  status: 'pending' | 'approved' | 'rejected';
}

export interface ToolTraceEntry {
  tool: string;
  args?: Record<string, unknown>;
  result?: {
    ok?: boolean;
    code?: string;
    actionBadge?: string;
    [key: string]: unknown;
  };
}

export interface ChatAudioChunk {
  seq: number;
  text: string;
  audioDataUrl: string;
  voice?: string;
  mood?: MossMood;
}

export interface PendingInteractionPayload {
  turnId: string;
  interactionType: 'question' | 'approval';
  title: string;
  detail?: string;
  options: Array<{
    id: string;
    label: string;
    description?: string;
    variant?: 'primary' | 'danger' | 'secondary';
  }>;
}

export interface AgentTurnResponse {
  status?: 'completed' | 'needs_client_tool' | 'needs_interaction' | 'expired';
  turnId?: string;
  toolCalls?: ClientToolCall[];
  partialUiCommands?: UiCommand[];
  interaction?: PendingInteractionPayload;
  interactionType?: 'question' | 'approval';
  title?: string;
  question?: string;
  detail?: string;
  options?: PendingInteractionPayload['options'];
  text: string;
  mood: MossMood;
  engine?: string;
  actionBadge?: string;
  tasks?: BotTask[];
  pendingConfirmations?: PendingConfirmation[];
  audioDataUrl?: string | null;
  audioChunks?: ChatAudioChunk[];
  voice?: string;
  toolTrace?: ToolTraceEntry[];
  uiCommands?: UiCommand[];
  evolution?: EvolutionState;
  evolutionEvent?: EvolutionEvent | null;
  stageLevel?: EvolutionStageLevel;
}

export type ChatResponse = AgentTurnResponse;

export type WatchJobKind = 'news' | 'weather' | 'webpage' | 'custom';

export interface WatchJob {
  id: string;
  title: string;
  kind: WatchJobKind | string;
  query: string;
  intervalMinutes: number;
  active: boolean;
  lastCheckedAt: number | null;
  nextCheckAt: number | null;
  lastSummary: string;
  hitCount: number;
}

export interface WatchAlert {
  id: string;
  watchId: string;
  title: string;
  summary: string;
  badge: string;
  url?: string;
  createdAt: number;
  read: boolean;
  audioDataUrl?: string | null;
  text?: string;
  mood?: MossMood;
}

export interface ServerStateResponse {
  deviceId?: string;
  profile: MossProfile;
  tasks: BotTask[];
  voices: VoiceOption[];
  evolution?: EvolutionState;
  stages?: EvolutionStageSpec[];
  quota?: QuotaSummary;
  speciesCatalog?: SpeciesCatalogEntry[];
  pendingConfirmations?: PendingConfirmation[];
  watches?: WatchJob[];
  unreadAlerts?: WatchAlert[];
  dsh?: {
    installed?: boolean;
    running?: boolean;
    endpoint?: string;
    mode?: string;
    version?: string | null;
    [key: string]: unknown;
  };
  computerUse?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface CareInteractResponse {
  ok: boolean;
  type: CareInteractionType;
  xpGained: number;
  cooldownActive: boolean;
  message: string;
  newlyUnlockedAchievements?: EvolutionAchievement[];
  state?: EvolutionState;
  evolutionEvent?: EvolutionEvent | null;
}

export interface ServerPingResult {
  ok: boolean;
  latencyMs: number;
  url: string;
  dshRunning?: boolean;
  error?: string;
}

function normalizeServerUrl(raw: string | undefined | null): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(localhost|\d{1,3}(?:\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(trimmed)
      ? `http://${trimmed}`
      : `https://${trimmed}`;
  return withScheme.replace(/\/+$/, '');
}

function getDefaultWebApiBase(): string {
  const envBase = normalizeServerUrl(import.meta.env.VITE_API_BASE as string | undefined);
  if (envBase) return envBase;
  if (typeof window !== 'undefined' && window.location.port === '5173') {
    return 'http://127.0.0.1:3456';
  }
  return '';
}

/**
 * Detects whether the mobile UI is running inside a native Capacitor WebView APK
 * (e.g. `https://localhost` with empty port or `capacitor://` scheme).
 */
export function isNativeAppRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (typeof cap?.isNativePlatform === 'function') {
    try {
      if (cap.isNativePlatform()) return true;
    } catch {
      // Ignore bridge probe error and fall back to location heuristics
    }
  }
  if (window.location.protocol === 'capacitor:') return true;
  if (window.location.hostname === 'localhost' && window.location.port === '') return true;
  return false;
}

function readStoredRemoteConfig(): Partial<RemoteConnectionConfig> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(REMOTE_CONFIG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<RemoteConnectionConfig> | null;
    if (!parsed || typeof parsed !== 'object') return {};
    const normalizedSaved =
      typeof parsed.serverUrl === 'string' ? normalizeServerUrl(parsed.serverUrl) : '';
    const upgradedUrl =
      normalizedSaved === 'http://v.aimj.xin' ? 'https://v.aimj.xin' : normalizedSaved;
    return {
      serverUrl: upgradedUrl,
      accessToken: typeof parsed.accessToken === 'string' ? parsed.accessToken.trim() : '',
    };
  } catch {
    return {};
  }
}

export function getRemoteConfig(): RemoteConnectionConfig {
  const stored = readStoredRemoteConfig();
  const savedUrl = normalizeServerUrl(stored.serverUrl);
  const savedToken = (stored.accessToken ?? '').trim();

  if (savedUrl) {
    return { serverUrl: savedUrl, accessToken: savedToken };
  }

  return {
    serverUrl: isNativeAppRuntime() ? DEFAULT_CLOUD_SERVER_URL : '',
    accessToken: savedToken,
  };
}

export function setRemoteConfig(next: Partial<RemoteConnectionConfig>): RemoteConnectionConfig {
  const current = getRemoteConfig();
  const merged: RemoteConnectionConfig = {
    serverUrl:
      next.serverUrl !== undefined
        ? normalizeServerUrl(next.serverUrl)
        : normalizeServerUrl(current.serverUrl),
    accessToken:
      next.accessToken !== undefined
        ? String(next.accessToken ?? '').trim()
        : current.accessToken.trim(),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(REMOTE_CONFIG_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage quota / private mode failures
    }
  }

  return getRemoteConfig();
}

export function getActiveApiBase(): string {
  const { serverUrl } = getRemoteConfig();
  if (serverUrl) return normalizeServerUrl(serverUrl);
  return getDefaultWebApiBase();
}

export function getApkDownloadUrl(): string {
  const base = isStandaloneMode() ? DEFAULT_CLOUD_SERVER_URL : getActiveApiBase();
  return `${base}/download/Moss.apk`;
}

async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const base = getActiveApiBase();
  const { accessToken } = getRemoteConfig();
  const headers = new Headers(init.headers);
  if (accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  if (!headers.has('X-Moss-Device-Id')) {
    headers.set('X-Moss-Device-Id', getOrCreateDeviceId());
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return fetch(`${base}${normalizedPath}`, {
    ...init,
    headers,
  });
}

export async function pingServerConnection(
  serverUrl?: string,
  accessToken?: string
): Promise<ServerPingResult> {
  const base =
    serverUrl !== undefined
      ? normalizeServerUrl(serverUrl) || getDefaultWebApiBase()
      : getActiveApiBase();
  const token = (
    accessToken !== undefined ? String(accessToken ?? '') : getRemoteConfig().accessToken
  ).trim();

  const displayUrl = base || (typeof window !== 'undefined' ? window.location.origin : '');
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      'X-Moss-Device-Id': getOrCreateDeviceId(),
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const r = await fetch(`${base}/api/health`, {
      method: 'GET',
      headers,
      signal: controller.signal,
      cache: 'no-store',
    });

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    const latencyMs = Math.max(0, Math.round(elapsed));

    if (!r.ok) {
      let detail = `HTTP ${r.status}`;
      try {
        const errJson = (await r.json()) as { error?: string; message?: string };
        if (errJson?.error || errJson?.message) {
          detail = `${detail}: ${errJson.error || errJson.message}`;
        }
      } catch {
        // Ignore non-JSON error body
      }
      return {
        ok: false,
        latencyMs,
        url: displayUrl,
        error: r.status === 401 || r.status === 403 ? `令牌无效或未授权 (${detail})` : detail,
      };
    }

    const data = (await r.json().catch(() => null)) as {
      ok?: boolean;
      dsh?: { running?: boolean };
    } | null;

    const dshRunning = typeof data?.dsh?.running === 'boolean' ? data.dsh.running : undefined;
    return {
      ok: Boolean(data?.ok ?? true),
      latencyMs,
      url: displayUrl,
      ...(dshRunning !== undefined ? { dshRunning } : {}),
    };
  } catch (err) {
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    const latencyMs = Math.max(0, Math.round(elapsed));
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      latencyMs,
      url: displayUrl,
      error: isAbort ? '连接超时 (5s)' : err instanceof Error ? err.message : '网络不可达',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchServerState(): Promise<ServerStateResponse> {
  if (isStandaloneMode()) {
    return {
      deviceId: getOrCreateDeviceId(),
      ...getLocalAppStateSnapshot(),
    };
  }
  const r = await apiFetch('/api/state');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function resolveServerConfirmation(
  id: string,
  approved: boolean
): Promise<{ ok: boolean; pending: PendingConfirmation[]; result?: { actionBadge?: string } }> {
  if (isStandaloneMode()) {
    return { ok: true, pending: [] };
  }
  const r = await apiFetch('/api/confirmations/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, approved }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function triggerEmergencyStop(): Promise<{ ok: boolean; actionBadge?: string }> {
  if (isStandaloneMode()) {
    abortLocalAgentTurn();
    return { ok: true, actionBadge: '已紧急停止当前任务' };
  }
  const r = await apiFetch('/api/pc/emergency-stop', { method: 'POST' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function saveServerProfile(patch: Partial<MossProfile>): Promise<MossProfile> {
  if (isStandaloneMode()) {
    return saveLocalProfile(patch);
  }
  const r = await apiFetch('/api/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  return data.profile;
}

export async function toggleServerTask(id: string): Promise<BotTask[]> {
  if (isStandaloneMode()) {
    return toggleLocalTask(id);
  }
  const r = await apiFetch('/api/tasks/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  return data.tasks;
}

export interface SendAgentMessageOptions {
  clientCapabilities?: {
    platform: 'android' | 'web';
    permissions: MobilePermissionsConfig;
  };
  deviceContext?: DeviceContext & {
    sandboxCrash?: { brokenHtml: string; errorMessage: string; prompt: string } | null;
  };
}

export interface AgentStreamCallbacks {
  onProgress?: (ev: { step?: number; badge?: string; text?: string; tool?: string }) => void;
  onUiCommand?: (cmd: UiCommand, badge?: string) => void;
  onAudioChunk?: (chunk: ChatAudioChunk) => void;
}

export type ChatStreamCallbacks = AgentStreamCallbacks;

/**
 * Streams continuous multi-step bot progress (NDJSON) until final result is delivered,
 * supporting instant AbortSignal cancellation for hands-free voice barge-in!
 */
export async function sendAgentMessageStream(
  text: string,
  history: ChatTurn[],
  options: SendAgentMessageOptions = {},
  callbacks: AgentStreamCallbacks = {},
  signal?: AbortSignal
): Promise<AgentTurnResponse> {
  if (isStandaloneMode()) {
    return runLocalAgentTurn({
      userText: text,
      clientCapabilities: options.clientCapabilities,
      deviceContext: options.deviceContext,
      onProgress: callbacks.onProgress,
      onUiCommand: callbacks.onUiCommand,
      onAudioChunk: callbacks.onAudioChunk,
      abortSignal: signal,
    });
  }
  const r = await apiFetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      text,
      history,
      ...(options.clientCapabilities ? { clientCapabilities: options.clientCapabilities } : {}),
      ...(options.deviceContext ? { deviceContext: options.deviceContext } : {}),
    }),
  });
  if (!r.ok) {
    const e = await r.text();
    throw new Error(e || `HTTP ${r.status}`);
  }
  if (!r.body) {
    return sendAgentMessage(text, history, options);
  }

  const reader = r.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let finalResp: AgentTurnResponse | null = null;
  let streamErr: string | null = null;

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const ev = JSON.parse(trimmed) as {
        type?: string;
        step?: number;
        badge?: string;
        text?: string;
        tool?: string;
        seq?: number;
        audioDataUrl?: string;
        voice?: string;
        mood?: MossMood;
        command?: UiCommand;
        payload?: AgentTurnResponse;
        error?: string;
      };
      if (ev.type === 'progress' || ev.type === 'tool_start') {
        callbacks.onProgress?.({
          step: ev.step,
          badge: ev.badge,
          text: ev.text,
          tool: ev.tool,
        });
      } else if (ev.type === 'audio_chunk' && typeof ev.audioDataUrl === 'string' && ev.audioDataUrl) {
        callbacks.onAudioChunk?.({
          seq: typeof ev.seq === 'number' ? ev.seq : 0,
          text: typeof ev.text === 'string' ? ev.text : '',
          audioDataUrl: ev.audioDataUrl,
          ...(ev.voice ? { voice: ev.voice } : {}),
          ...(ev.mood ? { mood: ev.mood } : {}),
        });
      } else if (ev.type === 'ui_command' && ev.command) {
        callbacks.onUiCommand?.(ev.command, ev.badge);
      } else if (ev.type === 'final' && ev.payload) {
        finalResp = ev.payload;
      } else if (ev.type === 'error' && ev.error) {
        streamErr = ev.error;
      }
    } catch {
      // ignore malformed chunk
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf('\n');
    while (idx >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      processLine(line);
      idx = buffer.indexOf('\n');
    }
  }
  if (buffer.trim()) {
    processLine(buffer);
  }
  if (streamErr) throw new Error(streamErr);
  if (!finalResp) throw new Error('流式响应提前中断');
  return finalResp;
}

export async function sendVisionSearch(
  imageDataUrl: string,
  prompt = ''
): Promise<AgentTurnResponse> {
  if (isStandaloneMode()) {
    return runLocalVisionSearch({ imageDataUrl, prompt });
  }
  const r = await apiFetch('/api/vision/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl,
      prompt: prompt.trim(),
      searchWeb: true,
    }),
  });
  if (!r.ok) {
    const e = await r.text();
    throw new Error(e || `HTTP ${r.status}`);
  }
  return r.json();
}

export async function sendAgentMessage(
  text: string,
  history: ChatTurn[],
  options: SendAgentMessageOptions = {}
): Promise<AgentTurnResponse> {
  if (isStandaloneMode()) {
    return runLocalAgentTurn({
      userText: text,
      clientCapabilities: options.clientCapabilities,
      deviceContext: options.deviceContext,
    });
  }
  const r = await apiFetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      history,
      ...(options.clientCapabilities ? { clientCapabilities: options.clientCapabilities } : {}),
      ...(options.deviceContext ? { deviceContext: options.deviceContext } : {}),
    }),
  });
  if (!r.ok) {
    const e = await r.text();
    throw new Error(e || `HTTP ${r.status}`);
  }
  return r.json();
}

export async function submitClientToolResults(
  turnId: string,
  results: ClientToolResult[]
): Promise<AgentTurnResponse> {
  if (isStandaloneMode()) {
    return resumeLocalAgentTurnWithClientTools({ turnId, results });
  }
  const r = await apiFetch('/api/chat/tool-result', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ turnId, results }),
  });
  if (!r.ok) {
    const e = await r.text();
    throw new Error(e || `HTTP ${r.status}`);
  }
  return r.json();
}

export async function submitInteractionResponse(payload: {
  turnId: string;
  decision?: string;
  approved?: boolean;
  optionId?: string;
  label?: string;
  customText?: string;
}): Promise<ChatResponse> {
  if (isStandaloneMode()) {
    return resumeLocalAgentTurnWithInteraction(payload);
  }
  const r = await apiFetch('/api/chat/interaction', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (r.status === 404) {
    const maybeExpired = (await r.json().catch(() => null)) as ChatResponse | null;
    if (maybeExpired && maybeExpired.status === 'expired') {
      return maybeExpired;
    }
    throw new Error('交互请求已过期 (HTTP 404)');
  }
  if (!r.ok) {
    const e = await r.text();
    throw new Error(e || `HTTP ${r.status}`);
  }
  return r.json();
}

export async function steerActiveChat(
  text: string
): Promise<{ ok: boolean; active?: boolean }> {
  if (isStandaloneMode()) {
    return steerLocalAgentTurn(text);
  }
  const r = await apiFetch('/api/chat/steer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!r.ok) {
    return { ok: false, active: false };
  }
  return r.json();
}

export async function abortActiveChat(): Promise<{ ok: boolean }> {
  if (isStandaloneMode()) {
    return abortLocalAgentTurn();
  }
  const r = await apiFetch('/api/chat/abort', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!r.ok) {
    return { ok: false };
  }
  return r.json();
}

export async function setServerEvolutionPreview(
  level: EvolutionStageLevel | null
): Promise<{ ok: boolean; evolution: EvolutionState }> {
  if (isStandaloneMode()) {
    return { ok: true, evolution: setLocalPreviewStage(level) };
  }
  const r = await apiFetch('/api/evolution/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ level }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function resetServerEvolution(
  speciesId: SpeciesId = 'poop_cool'
): Promise<{ ok: boolean; evolution: EvolutionState }> {
  if (isStandaloneMode()) {
    return { ok: true, evolution: resetLocalEvolution(speciesId) };
  }
  const r = await apiFetch('/api/evolution/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ speciesId }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function addServerEvolutionXp(
  amount: number,
  reason = 'manual_test'
): Promise<{ ok: boolean; evolution: EvolutionState; evolutionEvent?: EvolutionEvent | null }> {
  if (isStandaloneMode()) {
    const mappedReason =
      reason === 'chat' || reason === 'task' || reason === 'checkin' ? reason : 'manual';
    const res = awardLocalXp({
      amount,
      reason: mappedReason,
      petName: getLocalProfile().name,
    });
    return {
      ok: true,
      evolution: res.state,
      evolutionEvent: res.evolutionEvent,
    };
  }
  const r = await apiFetch('/api/evolution/add-xp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount, reason }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function interactServerCare(
  type: CareInteractionType
): Promise<CareInteractResponse> {
  if (isStandaloneMode()) {
    return recordLocalCare(type, getLocalProfile().name);
  }
  const r = await apiFetch('/api/evolution/interact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type }),
  });
  if (!r.ok) {
    const e = await r.text();
    throw new Error(e || `HTTP ${r.status}`);
  }
  return r.json();
}

export async function fetchServerVersion(): Promise<AppVersionInfo> {
  if (isStandaloneMode()) {
    const r = await fetch(`${DEFAULT_CLOUD_SERVER_URL}/api/version`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
  const r = await apiFetch('/api/version', { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export const checkAppVersion = fetchServerVersion;

export async function fetchServerQuota(): Promise<{
  ok: boolean;
  deviceId: string;
  quota: QuotaSummary;
}> {
  if (isStandaloneMode()) {
    const today = new Date().toISOString().slice(0, 10);
    return {
      ok: true,
      deviceId: getOrCreateDeviceId(),
      quota: {
        date: today,
        chatTurns: 0,
        ttsCalls: 0,
        asrCalls: 0,
        tier: 'pro',
        dailyChatLimit: 99999,
        dailyTtsLimit: 99999,
      },
    };
  }
  const r = await apiFetch('/api/quota', { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function requestProactiveCheckIn(): Promise<AgentTurnResponse> {
  if (isStandaloneMode()) {
    return runLocalAgentTurn({
      userText: '请主动用一两句俏皮话跟主人打招呼或提醒休息',
    });
  }
  const r = await apiFetch('/api/proactive', { method: 'POST' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function fetchChatHistory(): Promise<{ ok: boolean; history: PersistedChatTurn[] }> {
  if (isStandaloneMode()) {
    return { ok: true, history: getLocalChatHistory() };
  }
  const r = await apiFetch('/api/history', { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function clearChatHistory(): Promise<{ ok: boolean }> {
  if (isStandaloneMode()) {
    clearLocalChatHistory();
    return { ok: true };
  }
  const r = await apiFetch('/api/history', { method: 'DELETE' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function fetchMemories(): Promise<{ ok: boolean; memories: MemoryFact[] }> {
  if (isStandaloneMode()) {
    return { ok: true, memories: listLocalMemories() };
  }
  const r = await apiFetch('/api/memories', { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function addMemoryFact(
  content: string,
  category?: MemoryFact['category']
): Promise<{ ok: boolean; memory: MemoryFact; memories: MemoryFact[] }> {
  if (isStandaloneMode()) {
    const { memory, memories } = addLocalMemory(content, category);
    return { ok: true, memory, memories };
  }
  const r = await apiFetch('/api/memories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content,
      ...(category ? { category } : {}),
    }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function deleteMemoryFact(
  id: string
): Promise<{ ok: boolean; memories: MemoryFact[] }> {
  if (isStandaloneMode()) {
    return { ok: true, memories: deleteLocalMemory(id) };
  }
  const r = await apiFetch(`/api/memories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function synthesizeVoiceLine(
  text: string,
  voice?: string
): Promise<{ ok: boolean; audioDataUrl: string | null; voice?: string }> {
  if (isStandaloneMode()) {
    const profile = getLocalProfile();
    const res = await synthesizeBailianTts(text, voice || profile.voice || 'Bella');
    return {
      ok: Boolean(res?.audioDataUrl),
      audioDataUrl: res?.audioDataUrl || null,
      voice: res?.voice || voice || profile.voice,
    };
  }
  const r = await apiFetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      ...(voice ? { voice } : {}),
    }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export const synthesizeServerTts = synthesizeVoiceLine;

export async function fetchWatches(): Promise<{
  ok: boolean;
  watches: WatchJob[];
  unreadAlerts?: WatchAlert[];
}> {
  if (isStandaloneMode()) {
    return { ok: true, watches: [], unreadAlerts: [] };
  }
  const r = await apiFetch('/api/watches', { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function createWatch(payload: {
  title: string;
  kind?: WatchJobKind | string;
  query: string;
  intervalMinutes?: number;
}): Promise<{ ok: boolean; watch: WatchJob; watches: WatchJob[] }> {
  if (isStandaloneMode()) {
    const now = Date.now();
    const watch: WatchJob = {
      id: `local_watch_${now.toString(36)}`,
      title: String(payload.title || '本地盯盘').trim() || '本地盯盘',
      kind: payload.kind || 'custom',
      query: String(payload.query || '').trim(),
      intervalMinutes: Number(payload.intervalMinutes) || 60,
      active: false,
      lastCheckedAt: null,
      nextCheckAt: null,
      lastSummary: '单机直连模式暂不支持云端持续盯盘，可改用本地定时计划',
      hitCount: 0,
    };
    return { ok: true, watch, watches: [] };
  }
  const r = await apiFetch('/api/watches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!r.ok) {
    const e = await r.text();
    throw new Error(e || `HTTP ${r.status}`);
  }
  return r.json();
}

export async function deleteWatch(id: string): Promise<{ ok: boolean; watches: WatchJob[] }> {
  if (isStandaloneMode()) {
    return { ok: true, watches: [] };
  }
  const r = await apiFetch(`/api/watches/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function runWatchNow(id: string): Promise<{
  ok: boolean;
  alert: WatchAlert | null;
  watch: WatchJob;
  audioDataUrl?: string | null;
  watches: WatchJob[];
}> {
  if (isStandaloneMode()) {
    const watch: WatchJob = {
      id,
      title: '本地盯盘',
      kind: 'custom',
      query: '',
      intervalMinutes: 60,
      active: false,
      lastCheckedAt: Date.now(),
      nextCheckAt: null,
      lastSummary: '单机直连模式下请直接对话检索或使用本地定时计划',
      hitCount: 0,
    };
    return { ok: true, alert: null, watch, audioDataUrl: null, watches: [] };
  }
  const r = await apiFetch(`/api/watches/${encodeURIComponent(id)}/run`, {
    method: 'POST',
  });
  if (!r.ok) {
    const e = await r.text();
    throw new Error(e || `HTTP ${r.status}`);
  }
  return r.json();
}

export async function fetchPendingAlerts(): Promise<{ ok: boolean; alerts: WatchAlert[] }> {
  if (isStandaloneMode()) {
    return { ok: true, alerts: [] };
  }
  const r = await apiFetch('/api/alerts/pending', { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export const fetchUnreadAlerts = fetchPendingAlerts;

export async function ackAlerts(ids?: string[]): Promise<{ ok: boolean }> {
  if (isStandaloneMode()) {
    return { ok: true };
  }
  const r = await apiFetch('/api/alerts/ack', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ids ? { ids } : {}),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export function subscribeProactiveEvents(
  onEvent: (payload: AgentTurnResponse) => void,
  onWatchAlert?: (alert: WatchAlert) => void
): () => void {
  if (isStandaloneMode()) {
    let disposed = false;
    let polling = false;

    const nativeScheduleBridge = nativePhoneBridge as typeof nativePhoneBridge & {
      consumeFiredNativeSchedules?: () => Promise<Array<{ id: string; firedAt: number }>>;
    };

    // Ensure Android AlarmManager is synced with latest schedules & voice config
    void syncAllSchedulesToNative().catch(() => {});

    const tick = async () => {
      if (disposed || polling) return;
      polling = true;
      try {
        // First consume any schedules Android AlarmManager already fired & spoke natively
        try {
          const fired = await nativeScheduleBridge.consumeFiredNativeSchedules?.();
          if (Array.isArray(fired) && fired.length > 0) {
            markNativeFiredLocalSchedules(fired);
          }
        } catch {
          // ignore native bridge read errors
        }
        if (disposed) return;

        // Poll fresh due schedules (stale >10m items are silently advanced without ambush speech)
        const due = pollDueLocalSchedules();
        if (due.length === 0) return;

        // Fire only the freshest due item per tick to guarantee zero overlapping alerts
        const item = due[0];
        const profile = getLocalProfile();
        const evolution = getLocalEvolution();
        const stageSpec = getLocalStageSpec(
          evolution.speciesId,
          getEffectiveStageLevel(evolution)
        );
        const preferredVoice = stageSpec.fixedVoice || profile.voice || 'Bella';
        const canSpeak = profile.voiceOutput !== false && hasValidBailianKey();

        const text = buildLocalScheduleDisplayText(item);
        const ttsRes = canSpeak
          ? await synthesizeBailianTts(text, preferredVoice, stageSpec.fallbackVoice).catch(
              () => null
            )
          : null;
        if (disposed) return;
        const now = Date.now();
        onWatchAlert?.({
          id: `sched_${item.id}_${now}`,
          watchId: item.id,
          title: item.title || '定时任务',
          summary: text,
          text,
          mood: 'celebrate',
          badge: '定时任务',
          createdAt: now,
          read: false,
          audioDataUrl: ttsRes?.audioDataUrl || null,
        });
      } finally {
        polling = false;
      }
    };

    const initialTimer = setTimeout(() => {
      void tick();
    }, 600);
    const timer = setInterval(() => {
      void tick();
    }, 5_000);

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void tick();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      disposed = true;
      clearTimeout(initialTimer);
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }

  const base = getActiveApiBase();
  const token = getRemoteConfig().accessToken.trim();
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  params.set('deviceId', getOrCreateDeviceId());
  const query = `?${params.toString()}`;
  const es = new EventSource(`${base}/api/events${query}`);
  es.addEventListener('proactive', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as AgentTurnResponse;
      onEvent(parsed);
    } catch {
      // ignore malformed event
    }
  });
  es.addEventListener('watch_alert', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as WatchAlert;
      onWatchAlert?.(parsed);
    } catch {
      // ignore malformed event
    }
  });
  return () => es.close();
}

export const connectProactiveEvents = subscribeProactiveEvents;
