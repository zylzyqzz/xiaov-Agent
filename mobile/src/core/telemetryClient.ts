import { Capacitor } from '@capacitor/core';

/**
 * Voo V5.0 Anonymous Product Telemetry Client
 *
 * PRIVACY & OPEN-SOURCE TRANSPARENCY GUARANTEE:
 * - 100% anonymous and opt-outable at any time.
 * - NEVER collects API keys, chat messages, voice transcripts, contacts, SMS,
 *   locations, IP-linked accounts, or any personal identifiers.
 * - ONLY collects a random local anonymous install ID (`voo_anon_<12 hex>`),
 *   app version, coarse platform (`android` | `web`), event type, active session
 *   duration seconds, feature key, and coarse UI/pet state.
 * - Completely silent and non-blocking: never throws or slows down the app.
 */

export type TelemetryEventType = 'activate' | 'session_ping' | 'feature_use';

export type TelemetryFeatureKey =
  | 'voice_chat'
  | 'text_chat'
  | 'phone_control'
  | 'vision_search'
  | 'schedule'
  | 'care_interact'
  | 'deliverable'
  | 'onboarding_done';

export interface TelemetrySnapshot {
  stageLevel?: number;
  speciesId?: string;
  uiTheme?: string;
  llmModel?: string;
  runMode?: string;
  appVersion?: string;
}

export interface TelemetryEventProps extends TelemetrySnapshot {
  feature?: TelemetryFeatureKey | string;
  durationSec?: number;
}

const DEFAULT_TELEMETRY_ENDPOINT = 'https://v.aimj.xin/api/telemetry';
const ANON_ID_STORAGE_KEY = 'voo_anon_telemetry_id_v1';
const ACTIVATED_FLAG_KEY = 'voo_anon_telemetry_activated_v1';
const TELEMETRY_ENABLED_KEY = 'voo_telemetry_enabled';
const STANDALONE_CONFIG_KEY = 'voo_standalone_v5_config';

const PING_INTERVAL_MS = 60_000;
const MAX_DURATION_SEC_PER_PING = 3600;
const DEFAULT_APP_VERSION = '5.0.1';

let memoryAnonId = '';
let memoryTelemetryEnabled: boolean | null = null;
let memoryActivated = false;

function resolveTelemetryEndpoint(): string {
  try {
    const raw = String(import.meta.env?.VITE_TELEMETRY_URL ?? '').trim();
    if (!raw) return DEFAULT_TELEMETRY_ENDPOINT;
    if (raw === 'off' || raw === 'disabled' || raw === 'none') return '';
    return raw;
  } catch {
    return DEFAULT_TELEMETRY_ENDPOINT;
  }
}

function generateAnonHex(byteCount = 6): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(byteCount);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // Fall back to Math.random below
  }
  let hex = '';
  for (let i = 0; i < byteCount * 2; i += 1) {
    hex += Math.floor(Math.random() * 16).toString(16);
  }
  return hex;
}

function isValidAnonId(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^voo_anon_[0-9a-f]{12}$/i.test(value.trim());
}

export function getAnonTelemetryId(): string {
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(ANON_ID_STORAGE_KEY);
      if (isValidAnonId(stored)) {
        const normalized = stored.trim().toLowerCase();
        memoryAnonId = normalized;
        return normalized;
      }
      const fresh = `voo_anon_${generateAnonHex(6)}`;
      window.localStorage.setItem(ANON_ID_STORAGE_KEY, fresh);
      memoryAnonId = fresh;
      return fresh;
    } catch {
      // Storage unavailable (private mode / restricted WebView)
    }
  }

  if (!isValidAnonId(memoryAnonId)) {
    memoryAnonId = `voo_anon_${generateAnonHex(6)}`;
  }
  return memoryAnonId;
}

export function isTelemetryEnabled(): boolean {
  if (typeof window === 'undefined') {
    return memoryTelemetryEnabled ?? true;
  }

  try {
    const standaloneRaw = window.localStorage.getItem(STANDALONE_CONFIG_KEY);
    if (standaloneRaw) {
      try {
        const parsed = JSON.parse(standaloneRaw) as Record<string, unknown> | null;
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.telemetryEnabled === 'boolean') {
            return parsed.telemetryEnabled;
          }
          if (typeof parsed.anonymousTelemetry === 'boolean') {
            return parsed.anonymousTelemetry;
          }
          if (typeof parsed.enableTelemetry === 'boolean') {
            return parsed.enableTelemetry;
          }
        }
      } catch {
        // Ignore malformed standalone config JSON
      }
    }

    const explicitRaw = window.localStorage.getItem(TELEMETRY_ENABLED_KEY);
    if (explicitRaw !== null) {
      const normalized = explicitRaw.trim().toLowerCase();
      if (normalized === 'false' || normalized === '0' || normalized === 'off' || normalized === 'no') {
        return false;
      }
      if (normalized === 'true' || normalized === '1' || normalized === 'on' || normalized === 'yes') {
        return true;
      }
    }
  } catch {
    return memoryTelemetryEnabled ?? true;
  }

  return memoryTelemetryEnabled ?? true;
}

export function setTelemetryEnabled(enabled: boolean): void {
  const next = Boolean(enabled);
  memoryTelemetryEnabled = next;

  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TELEMETRY_ENABLED_KEY, next ? 'true' : 'false');

    const standaloneRaw = window.localStorage.getItem(STANDALONE_CONFIG_KEY);
    if (standaloneRaw) {
      try {
        const parsed = JSON.parse(standaloneRaw) as Record<string, unknown> | null;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          parsed.telemetryEnabled = next;
          window.localStorage.setItem(STANDALONE_CONFIG_KEY, JSON.stringify(parsed));
        }
      } catch {
        // Do not overwrite corrupted standalone config
      }
    }
  } catch {
    // Ignore storage write failures
  }
}

function detectPlatform(): 'android' | 'web' {
  try {
    const platform = Capacitor.getPlatform();
    if (platform === 'android') return 'android';
  } catch {
    // Ignore Capacitor lookup errors in pure web contexts
  }
  try {
    if (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || '')) {
      // Distinguish native Android WebView vs desktop/mobile browser cleanly
      if (typeof window !== 'undefined' && (window as unknown as { Capacitor?: unknown }).Capacitor) {
        return 'android';
      }
    }
  } catch {
    // Ignore navigator access errors
  }
  return 'web';
}

function sanitizeShortToken(raw: unknown, maxLen = 48): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  // Never transmit anything resembling an API key or bearer secret
  if (/^(sk-|pk-|ak-|bearer\s)/i.test(trimmed) || trimmed.includes(' ') && maxLen <= 48) {
    return undefined;
  }
  return trimmed.slice(0, maxLen);
}

function sanitizeLlmModel(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || /^(sk-|pk-|bearer\s)/i.test(trimmed)) return undefined;
  const cleaned = trimmed.replace(/[^a-zA-Z0-9._:/-]/g, '').slice(0, 64);
  return cleaned || undefined;
}

function buildSanitizedPayload(
  event: TelemetryEventType,
  props?: TelemetryEventProps
): Record<string, string | number> {
  const payload: Record<string, string | number> = {
    anonId: getAnonTelemetryId(),
    event,
    platform: detectPlatform(),
    appVersion: sanitizeShortToken(props?.appVersion, 24) || DEFAULT_APP_VERSION,
  };

  if (props) {
    const feature = sanitizeShortToken(props.feature, 40);
    if (feature) {
      payload.feature = feature.toLowerCase();
    }

    if (typeof props.durationSec === 'number' && Number.isFinite(props.durationSec) && props.durationSec >= 0) {
      payload.durationSec = Math.min(MAX_DURATION_SEC_PER_PING, Math.round(props.durationSec));
    }

    if (typeof props.stageLevel === 'number' && Number.isFinite(props.stageLevel)) {
      const lvl = Math.round(props.stageLevel);
      if (lvl >= 1 && lvl <= 10) {
        payload.stageLevel = lvl;
      }
    }

    const speciesId = sanitizeShortToken(props.speciesId, 32);
    if (speciesId) payload.speciesId = speciesId;

    const uiTheme = sanitizeShortToken(props.uiTheme, 32);
    if (uiTheme) payload.uiTheme = uiTheme;

    const llmModel = sanitizeLlmModel(props.llmModel);
    if (llmModel) payload.llmModel = llmModel;

    const runMode = sanitizeShortToken(props.runMode, 32);
    if (runMode) payload.runMode = runMode;
  }

  return payload;
}

function dispatchPayload(payload: Record<string, string | number>, preferBeacon = false): void {
  const endpoint = resolveTelemetryEndpoint();
  if (!endpoint) return;

  let body: string;
  try {
    body = JSON.stringify(payload);
  } catch {
    return;
  }

  if (preferBeacon) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(endpoint, blob)) {
          return;
        }
      }
    } catch {
      // Fall through to keepalive fetch
    }
  }

  try {
    if (typeof fetch === 'function') {
      fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': preferBeacon ? 'text/plain;charset=UTF-8' : 'application/json',
        },
        body,
        keepalive: true,
        mode: 'cors',
      }).catch(() => {
        // Silent failure when offline or unreachable
      });
    }
  } catch {
    // Completely silent & non-blocking
  }
}

export function trackTelemetryEvent(
  event: TelemetryEventType,
  props?: TelemetryEventProps
): void {
  try {
    if (typeof window === 'undefined') return;
    if (!isTelemetryEnabled()) return;
    if (event !== 'activate' && event !== 'session_ping' && event !== 'feature_use') return;

    const payload = buildSanitizedPayload(event, props);
    dispatchPayload(payload, false);
  } catch {
    // Never throw
  }
}

function hasRecordedActivation(): boolean {
  if (memoryActivated) return true;
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ACTIVATED_FLAG_KEY) === '1';
  } catch {
    return memoryActivated;
  }
}

function markActivationRecorded(): void {
  memoryActivated = true;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVATED_FLAG_KEY, '1');
  } catch {
    // Ignore storage write errors
  }
}

export function startTelemetrySessionTracker(
  getSnapshot: () => TelemetrySnapshot
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const safeSnapshot = (): TelemetrySnapshot => {
    try {
      const snap = getSnapshot();
      return snap && typeof snap === 'object' ? snap : {};
    } catch {
      return {};
    }
  };

  let stopped = false;
  let accumulatedMs = 0;
  let foregroundStartMs: number | null =
    document.visibilityState !== 'hidden' ? Date.now() : null;

  const sendEvent = (
    event: TelemetryEventType,
    extra: TelemetryEventProps,
    preferBeacon: boolean
  ) => {
    try {
      if (!isTelemetryEnabled()) return;
      const payload = buildSanitizedPayload(event, { ...safeSnapshot(), ...extra });
      dispatchPayload(payload, preferBeacon);
    } catch {
      // Never throw
    }
  };

  const flushActiveDuration = (preferBeacon: boolean, pauseAfterFlush: boolean) => {
    const now = Date.now();
    if (foregroundStartMs !== null) {
      const delta = now - foregroundStartMs;
      if (delta > 0) {
        accumulatedMs += delta;
      }
      foregroundStartMs = pauseAfterFlush ? null : now;
    }

    const durationSec = Math.min(
      MAX_DURATION_SEC_PER_PING,
      Math.round(accumulatedMs / 1000)
    );
    accumulatedMs = 0;

    if (durationSec > 0) {
      sendEvent('session_ping', { durationSec }, preferBeacon);
    }
  };

  // Fire 'activate' once on first ever install; on returning launches send an immediate
  // 0-second session_ping so real-time online/DAU reflects the session right away.
  try {
    if (isTelemetryEnabled()) {
      if (!hasRecordedActivation()) {
        markActivationRecorded();
        sendEvent('activate', { durationSec: 0 }, false);
      } else {
        sendEvent('session_ping', { durationSec: 0 }, false);
      }
    }
  } catch {
    // Ignore startup telemetry failures
  }

  const intervalId = window.setInterval(() => {
    if (stopped) return;
    if (document.visibilityState === 'hidden') return;
    flushActiveDuration(false, false);
  }, PING_INTERVAL_MS);

  const onVisibilityChange = () => {
    if (stopped) return;
    if (document.visibilityState === 'hidden') {
      flushActiveDuration(true, true);
    } else if (foregroundStartMs === null) {
      foregroundStartMs = Date.now();
    }
  };

  const onPageHide = () => {
    if (stopped) return;
    flushActiveDuration(true, true);
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);

  return () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(intervalId);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
    flushActiveDuration(true, true);
  };
}
