import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { ClientToolCall, ClientToolResult, DeviceContext } from './evolutionTypes';
import type { CardOpenMode, MobilePermissionsConfig } from '../types';

/* -------------------------------------------------------------------------- */
/*  Native Capacitor Plugin Type Definitions                                  */
/* -------------------------------------------------------------------------- */

export interface OverlayBrowserOpenOptions {
  url: string;
  title?: string;
  heightRatio?: number;
}

export interface OverlayBrowserOpenResult {
  nativeHandled: boolean;
  opened?: boolean;
  url?: string;
  title?: string;
  expanded?: boolean;
  heightRatio?: number;
  error?: string;
}

export interface OverlayBrowserPagePayload {
  title: string;
  url: string;
  text: string;
}

export interface OverlayBrowserUrlEvent {
  url: string;
  title: string;
}

interface MossOverlayBrowserPlugin {
  open(options: OverlayBrowserOpenOptions): Promise<{
    opened: boolean;
    url: string;
    title: string;
    expanded: boolean;
    heightRatio: number;
  }>;
  setExpanded(options: { expanded: boolean }): Promise<{
    expanded: boolean;
    heightRatio: number;
  }>;
  extractPageText(): Promise<OverlayBrowserPagePayload>;
  close(): Promise<{ closed: boolean }>;
  addListener(
    eventName: 'onClosed',
    listenerFunc: (payload: OverlayBrowserUrlEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'onUrlChanged',
    listenerFunc: (payload: OverlayBrowserUrlEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'onAskMossClicked',
    listenerFunc: (payload: OverlayBrowserPagePayload) => void
  ): Promise<PluginListenerHandle>;
}

export interface CalendarAddOptions {
  title: string;
  startMs: number;
  endMs?: number;
  location?: string;
  notes?: string;
}

export interface CalendarEventItem {
  title: string;
  beginMs: number;
  endMs: number;
  allDay: boolean;
}

export interface CalendarListResult {
  ok: boolean;
  days: number;
  count: number;
  events: CalendarEventItem[];
  webFallback?: boolean;
  error?: string;
}

export interface SetAlarmOptions {
  hour?: number;
  minute?: number;
  label?: string;
  timerSeconds?: number;
}

export interface SmsDigestItem {
  address: string;
  bodySnippet: string;
  dateMs: number;
}

export interface SmsDigestResult {
  ok: boolean;
  hours: number;
  count: number;
  droppedSensitiveCount: number;
  items: SmsDigestItem[];
  webFallback?: boolean;
  error?: string;
}

export interface DeviceStatusResult extends DeviceContext {
  ok: boolean;
  battery: number | null;
  charging: boolean;
  networkType: 'wifi' | 'cellular' | 'none';
  localHour: number;
  source: 'android' | 'web';
}

export interface WidgetStatePayload {
  petName: string;
  stageLevel: number;
  stageLabel: string;
  statusLine: string;
  nextTask?: string;
  streakDays?: number;
  accentColor?: string;
  species?: string;
}

export interface SharedContentPayload {
  text: string;
  subject?: string;
  url?: string;
  receivedAt?: number;
}

export interface ContactItem {
  name: string;
  number: string;
  label?: string;
}

export interface ContactsSearchResult {
  ok: boolean;
  query?: string;
  count: number;
  items: ContactItem[];
  webFallback?: boolean;
  error?: string;
}

export interface CallLogItem {
  name?: string;
  number: string;
  type: string;
  dateMs: number;
  durationSec: number;
}

export interface CallLogReadResult {
  ok: boolean;
  count: number;
  items: CallLogItem[];
  webFallback?: boolean;
  error?: string;
}

export interface LocationResult {
  ok: boolean;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  provider?: string;
  address?: string;
  city?: string;
  timestampMs?: number;
  webFallback?: boolean;
  error?: string;
}

export interface ClipboardReadResult {
  ok: boolean;
  text: string;
  hasText?: boolean;
  redacted?: boolean;
  webFallback?: boolean;
  error?: string;
}

export interface ClipboardWriteResult {
  ok: boolean;
  copied?: boolean;
  length?: number;
  webFallback?: boolean;
  error?: string;
}

export interface SystemControlResult {
  ok: boolean;
  action: string;
  value?: number | boolean | string;
  applied?: boolean;
  message?: string;
  webFallback?: boolean;
  error?: string;
}

export interface SystemPermissionsSnapshot {
  microphone: boolean;
  notifications: boolean;
  overlay: boolean;
  batteryOptimization: boolean;
  accessibility: boolean;
  location: boolean;
  calendar: boolean;
  contacts: boolean;
  callLog: boolean;
  sms: boolean;
  camera: boolean;
  writeSettings: boolean;
  floatingPetRunning: boolean;
}

export type SingleSystemPermission =
  | 'microphone'
  | 'notifications'
  | 'overlay'
  | 'batteryOptimization'
  | 'accessibility'
  | 'location'
  | 'calendar'
  | 'contacts'
  | 'callLog'
  | 'sms'
  | 'camera'
  | 'writeSettings';

export interface FloatingPetStartOptions {
  petName: string;
  species: string;
  stageLevel: number;
  uiTheme?: string;
  voiceInputMode?: string;
  wakeWordEnabled?: boolean;
  cardOpenMode?: CardOpenMode;
  serverUrl?: string;
  accessToken?: string;
  deviceId?: string;
}

export interface FloatingPetConfigSnapshot {
  wakeWordEnabled: boolean;
  cardOpenMode: CardOpenMode;
}

export interface NativeScheduleSyncItem {
  id: string;
  title: string;
  message: string;
  nextRunAt: number | null;
  active: boolean;
}

export interface NativeSchedulesSyncPayload {
  schedules: NativeScheduleSyncItem[];
  bailianApiKey?: string;
  voice?: string;
  voiceOutput?: boolean;
}

export interface NativeScheduleFiredEvent {
  id: string;
  title: string;
  message: string;
  firedAt: number;
}

interface MossPhoneBridgePlugin {
  calendarAdd(options: CalendarAddOptions): Promise<{
    ok: boolean;
    launched: boolean;
    mode: string;
    title: string;
    startMs: number;
    endMs: number;
  }>;
  calendarList(options: { days?: number }): Promise<{
    ok: boolean;
    days: number;
    count: number;
    events: CalendarEventItem[];
  }>;
  setAlarm(options: SetAlarmOptions): Promise<{
    ok: boolean;
    kind: 'alarm' | 'timer';
    hour?: number;
    minute?: number;
    timerSeconds?: number;
    label?: string;
  }>;
  smsReadDigest(options: { hours?: number }): Promise<{
    ok: boolean;
    hours: number;
    count: number;
    droppedSensitiveCount: number;
    items: SmsDigestItem[];
  }>;
  smsDraft(options: { number: string; body?: string }): Promise<{
    ok: boolean;
    launched: boolean;
    mode: string;
    number: string;
  }>;
  dialDraft(options: { number: string }): Promise<{
    ok: boolean;
    launched: boolean;
    mode: string;
    number: string;
  }>;
  navigate(options: { destination: string }): Promise<{
    ok: boolean;
    launched: boolean;
    destination: string;
  }>;
  deviceStatus(): Promise<{
    ok: boolean;
    battery: number;
    charging: boolean;
    networkType: 'wifi' | 'cellular' | 'none';
    localHour: number;
  }>;
  updateWidgetState?(options: WidgetStatePayload): Promise<{
    ok: boolean;
    updated?: boolean;
  }>;
  openDownloadUrl?(options: { url: string }): Promise<{
    ok: boolean;
    launched?: boolean;
    url?: string;
  }>;
  showNotification?(options: { title?: string; body: string; id?: number }): Promise<{
    ok: boolean;
    shown: boolean;
    id?: number;
  }>;
  consumeSharedContent?(): Promise<{
    ok: boolean;
    shared: SharedContentPayload | null;
  }>;
  checkSystemPermissions?(): Promise<Partial<SystemPermissionsSnapshot> & { ok?: boolean }>;
  requestAllCorePermissions?(): Promise<{ ok?: boolean }>;
  requestSinglePermission?(options: { permission: SingleSystemPermission }): Promise<{
    ok?: boolean;
    granted?: boolean;
    openedSettings?: boolean;
  }>;
  openAppSettings?(): Promise<{ ok?: boolean }>;
  startFloatingPet?(options: FloatingPetStartOptions): Promise<{
    ok?: boolean;
    running?: boolean;
    needsOverlayPermission?: boolean;
  }>;
  stopFloatingPet?(): Promise<{
    ok?: boolean;
    running?: boolean;
  }>;
  updateFloatingPetConfig?(options: FloatingPetStartOptions): Promise<{
    ok?: boolean;
    updated?: boolean;
  }>;
  getFloatingPetConfig?(): Promise<{
    ok?: boolean;
    wakeWordEnabled?: boolean;
    cardOpenMode?: string;
  }>;
  consumePendingDesktopUiCommands?(): Promise<{
    ok?: boolean;
    commands?: unknown[] | string | null;
    uiCommands?: unknown[] | null;
    commandsJson?: string | null;
  }>;
  contactsSearch?(options: { query?: string; limit?: number }): Promise<{
    ok?: boolean;
    query?: string;
    count?: number;
    items?: ContactItem[];
    contacts?: ContactItem[];
    error?: string;
  }>;
  callLogRead?(options: { limit?: number }): Promise<{
    ok?: boolean;
    count?: number;
    items?: CallLogItem[];
    calls?: CallLogItem[];
    error?: string;
  }>;
  getLocation?(): Promise<{
    ok?: boolean;
    latitude?: number;
    longitude?: number;
    accuracy?: number;
    provider?: string;
    address?: string;
    city?: string;
    timestampMs?: number;
    error?: string;
  }>;
  clipboardRead?(): Promise<{
    ok?: boolean;
    text?: string;
    hasText?: boolean;
    redacted?: boolean;
    error?: string;
  }>;
  clipboardWrite?(options: { text: string }): Promise<{
    ok?: boolean;
    copied?: boolean;
    length?: number;
    error?: string;
  }>;
  systemControl?(options: {
    action: string;
    value?: number | boolean | string;
  }): Promise<{
    ok?: boolean;
    action?: string;
    value?: number | boolean | string;
    applied?: boolean;
    message?: string;
    error?: string;
  }>;
  syncNativeSchedules?(options: NativeSchedulesSyncPayload): Promise<{
    ok?: boolean;
    scheduledCount?: number;
  }>;
  consumeFiredNativeSchedules?(): Promise<{
    ok?: boolean;
    fired?: Array<{ id: string; title?: string; message?: string; firedAt: number }>;
  }>;
  stopFloatingPetSpeech?(): Promise<{
    ok?: boolean;
  }>;
  addListener?(
    eventName: 'nativeScheduleFired',
    listenerFunc: (ev: NativeScheduleFiredEvent) => void
  ): Promise<PluginListenerHandle>;
}

export type NativeSpeechState = 'listening' | 'idle';

interface MossSpeechPlugin {
  isAvailable(): Promise<{ available: boolean }>;
  startListening(options?: { lang?: string }): Promise<{ started: boolean; lang: string }>;
  stopListening(): Promise<{ stopped: boolean }>;
  addListener(
    eventName: 'onState',
    listenerFunc: (payload: { state: NativeSpeechState }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'onPartialResult',
    listenerFunc: (payload: { text: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'onFinalResult',
    listenerFunc: (payload: { text: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'onError',
    listenerFunc: (payload: { code: number; message: string }) => void
  ): Promise<PluginListenerHandle>;
}

const MossOverlayBrowser = registerPlugin<MossOverlayBrowserPlugin>('MossOverlayBrowser');
const MossPhoneBridge = registerPlugin<MossPhoneBridgePlugin>('MossPhoneBridge');
const MossSpeech = registerPlugin<MossSpeechPlugin>('MossSpeech');

/* -------------------------------------------------------------------------- */
/*  Platform Detection Helpers                                                */
/* -------------------------------------------------------------------------- */

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

const NOOP_LISTENER_HANDLE: PluginListenerHandle = {
  remove: async () => {},
};

/* -------------------------------------------------------------------------- */
/*  1. Native Overlay Browser Wrapper (Graceful No-Op on Web)                 */
/* -------------------------------------------------------------------------- */

export const nativeOverlayBrowser = {
  isAvailable(): boolean {
    return isNativeAndroid();
  },

  async open(options: OverlayBrowserOpenOptions): Promise<OverlayBrowserOpenResult> {
    if (!isNativeAndroid()) {
      return { nativeHandled: false };
    }
    try {
      const res = await MossOverlayBrowser.open(options);
      return {
        nativeHandled: true,
        opened: res.opened,
        url: res.url,
        title: res.title,
        expanded: res.expanded,
        heightRatio: res.heightRatio,
      };
    } catch (err) {
      return {
        nativeHandled: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  async setExpanded(
    expandedOrOpts: boolean | { expanded: boolean }
  ): Promise<{ nativeHandled: boolean; expanded: boolean; heightRatio?: number }> {
    const expanded = typeof expandedOrOpts === 'boolean' ? expandedOrOpts : expandedOrOpts.expanded;
    if (!isNativeAndroid()) {
      return { nativeHandled: false, expanded };
    }
    const res = await MossOverlayBrowser.setExpanded({ expanded });
    return {
      nativeHandled: true,
      expanded: res.expanded,
      heightRatio: res.heightRatio,
    };
  },

  async extractPageText(): Promise<{ nativeHandled: boolean } & OverlayBrowserPagePayload> {
    if (!isNativeAndroid()) {
      return { nativeHandled: false, title: '', url: '', text: '' };
    }
    try {
      const res = await MossOverlayBrowser.extractPageText();
      return {
        nativeHandled: true,
        title: res.title || '',
        url: res.url || '',
        text: res.text || '',
      };
    } catch {
      return { nativeHandled: false, title: '', url: '', text: '' };
    }
  },

  async close(): Promise<{ nativeHandled: boolean; closed: boolean }> {
    if (!isNativeAndroid()) {
      return { nativeHandled: false, closed: true };
    }
    try {
      const res = await MossOverlayBrowser.close();
      return { nativeHandled: true, closed: Boolean(res.closed) };
    } catch {
      return { nativeHandled: false, closed: false };
    }
  },

  async addListener(
    eventName: 'onClosed' | 'onUrlChanged' | 'onAskMossClicked',
    listener: (payload: OverlayBrowserUrlEvent & Partial<OverlayBrowserPagePayload>) => void
  ): Promise<PluginListenerHandle> {
    if (!isNativeAndroid()) {
      return NOOP_LISTENER_HANDLE;
    }
    if (eventName === 'onAskMossClicked') {
      return MossOverlayBrowser.addListener('onAskMossClicked', listener);
    }
    if (eventName === 'onUrlChanged') {
      return MossOverlayBrowser.addListener('onUrlChanged', listener);
    }
    return MossOverlayBrowser.addListener('onClosed', listener);
  },
};

/* -------------------------------------------------------------------------- */
/*  2. Native Phone Bridge Wrapper (with Clean Web Fallback)                  */
/* -------------------------------------------------------------------------- */

interface NavigatorBatteryManager {
  level: number;
  charging: boolean;
}

interface NavigatorWithExtras extends Navigator {
  getBattery?: () => Promise<NavigatorBatteryManager>;
  connection?: {
    type?: string;
    effectiveType?: string;
  };
}

function getWebNetworkType(): 'wifi' | 'cellular' | 'none' {
  if (typeof navigator === 'undefined') return 'none';
  if (navigator.onLine === false) return 'none';
  const conn = (navigator as NavigatorWithExtras).connection;
  const t = (conn?.type || '').toLowerCase();
  if (t === 'cellular') return 'cellular';
  if (t === 'none') return 'none';
  return 'wifi';
}

function normalizeCardOpenMode(raw: unknown): CardOpenMode {
  return raw === 'app' || raw === 'overlay' ? raw : 'ask';
}

function buildFloatingPetPayload(opts: FloatingPetStartOptions): FloatingPetStartOptions {
  return {
    petName: String(opts.petName || '小V').trim() || '小V',
    species: String(opts.species || 'poop_cool').trim() || 'poop_cool',
    stageLevel: Math.max(1, Math.min(5, Math.round(opts.stageLevel || 1))),
    ...(opts.uiTheme !== undefined ? { uiTheme: String(opts.uiTheme).trim() } : {}),
    ...(opts.voiceInputMode !== undefined
      ? { voiceInputMode: String(opts.voiceInputMode).trim() }
      : {}),
    ...(typeof opts.wakeWordEnabled === 'boolean'
      ? { wakeWordEnabled: opts.wakeWordEnabled }
      : {}),
    ...(opts.cardOpenMode !== undefined
      ? { cardOpenMode: normalizeCardOpenMode(opts.cardOpenMode) }
      : {}),
    ...(opts.serverUrl !== undefined ? { serverUrl: String(opts.serverUrl).trim() } : {}),
    ...(opts.accessToken !== undefined ? { accessToken: String(opts.accessToken).trim() } : {}),
    ...(opts.deviceId !== undefined ? { deviceId: String(opts.deviceId).trim() } : {}),
  };
}

export const nativePhoneBridge = {
  async calendarAdd(options: CalendarAddOptions): Promise<{
    ok: boolean;
    launched?: boolean;
    mode?: string;
    title?: string;
    startMs?: number;
    endMs?: number;
    webFallback?: boolean;
    error?: string;
  }> {
    if (!isNativeAndroid()) {
      return {
        ok: false,
        webFallback: true,
        error: '当前处于网页预览模式，无法拉起手机系统日历。请在 Android 手机安装 Moss App 后使用。',
      };
    }
    return MossPhoneBridge.calendarAdd(options);
  },

  async calendarList(options: { days?: number } = {}): Promise<CalendarListResult> {
    const days = Math.max(1, Math.min(30, Math.round(options.days ?? 7)));
    if (!isNativeAndroid()) {
      return {
        ok: true,
        days,
        count: 0,
        events: [],
        webFallback: true,
        error: '当前为网页预览模式，未连接到 Android 系统日历。',
      };
    }
    return MossPhoneBridge.calendarList({ days });
  },

  async setAlarm(options: SetAlarmOptions): Promise<{
    ok: boolean;
    kind?: 'alarm' | 'timer';
    hour?: number;
    minute?: number;
    timerSeconds?: number;
    label?: string;
    webFallback?: boolean;
    error?: string;
  }> {
    if (!isNativeAndroid()) {
      return {
        ok: false,
        webFallback: true,
        error: '当前处于网页预览模式，无法直接设置手机系统闹钟/计时器。请在 Android 手机端使用。',
      };
    }
    return MossPhoneBridge.setAlarm(options);
  },

  async smsReadDigest(options: { hours?: number } = {}): Promise<SmsDigestResult> {
    const hours = Math.max(1, Math.min(168, Math.round(options.hours ?? 24)));
    if (!isNativeAndroid()) {
      return {
        ok: false,
        hours,
        count: 0,
        droppedSensitiveCount: 0,
        items: [],
        webFallback: true,
        error: '网页预览模式不支持读取手机短信，请在 Android 手机端并开启短信摘要权限后使用。',
      };
    }
    return MossPhoneBridge.smsReadDigest({ hours });
  },

  async smsDraft(options: { number: string; body?: string }): Promise<{
    ok: boolean;
    launched?: boolean;
    mode?: string;
    number?: string;
    webFallback?: boolean;
    error?: string;
  }> {
    if (!isNativeAndroid()) {
      return {
        ok: false,
        webFallback: true,
        error: '网页预览模式无法拉起系统短信草稿页，请在 Android 手机端使用。',
      };
    }
    return MossPhoneBridge.smsDraft(options);
  },

  async dialDraft(options: { number: string }): Promise<{
    ok: boolean;
    launched?: boolean;
    mode?: string;
    number?: string;
    webFallback?: boolean;
    error?: string;
  }> {
    if (!isNativeAndroid()) {
      return {
        ok: false,
        webFallback: true,
        error: '网页预览模式无法拉起手机拨号盘，请在 Android 手机端使用。',
      };
    }
    return MossPhoneBridge.dialDraft(options);
  },

  async navigate(options: { destination: string }): Promise<{
    ok: boolean;
    launched?: boolean;
    destination?: string;
    webFallback?: boolean;
    error?: string;
  }> {
    if (!isNativeAndroid()) {
      return {
        ok: false,
        webFallback: true,
        error: `网页预览模式无法直接拉起手机导航 App（目标：${options.destination}），请在 Android 手机端使用。`,
      };
    }
    return MossPhoneBridge.navigate(options);
  },

  async getDeviceStatus(): Promise<DeviceStatusResult> {
    if (isNativeAndroid()) {
      try {
        const res = await MossPhoneBridge.deviceStatus();
        return {
          ok: Boolean(res.ok),
          battery: typeof res.battery === 'number' ? res.battery : null,
          charging: Boolean(res.charging),
          networkType: res.networkType || 'none',
          localHour: typeof res.localHour === 'number' ? res.localHour : new Date().getHours(),
          source: 'android',
        };
      } catch {
        // Fall through to web sensor reading
      }
    }

    let battery: number | null = null;
    let charging = false;
    try {
      const nav = navigator as NavigatorWithExtras;
      if (typeof nav.getBattery === 'function') {
        const bm = await nav.getBattery();
        if (typeof bm.level === 'number' && Number.isFinite(bm.level)) {
          battery = Math.max(0, Math.min(100, Math.round(bm.level * 100)));
        }
        charging = Boolean(bm.charging);
      }
    } catch {
      // Browser does not expose Battery Status API
    }

    return {
      ok: true,
      battery,
      charging,
      networkType: getWebNetworkType(),
      localHour: new Date().getHours(),
      source: 'web',
    };
  },

  async updateWidgetState(
    payload: WidgetStatePayload
  ): Promise<{ ok: boolean; webFallback?: boolean; error?: string }> {
    if (!isNativeAndroid()) {
      return { ok: true, webFallback: true };
    }
    try {
      if (typeof MossPhoneBridge.updateWidgetState === 'function') {
        const res = await MossPhoneBridge.updateWidgetState({
          petName: payload.petName,
          stageLevel: payload.stageLevel,
          stageLabel: payload.stageLabel,
          statusLine: payload.statusLine,
          ...(payload.nextTask ? { nextTask: payload.nextTask } : {}),
        });
        return { ok: Boolean(res?.ok ?? true) };
      }
      return { ok: false, error: 'updateWidgetState plugin method unavailable' };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  async openDownloadUrl(
    url: string
  ): Promise<{ ok: boolean; launched?: boolean; webFallback?: boolean; error?: string }> {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl) {
      return { ok: false, error: '下载地址为空' };
    }

    if (isNativeAndroid()) {
      try {
        if (typeof MossPhoneBridge.openDownloadUrl === 'function') {
          const res = await MossPhoneBridge.openDownloadUrl({ url: cleanUrl });
          if (res?.ok !== false) {
            return { ok: true, launched: Boolean(res?.launched ?? true) };
          }
        }
      } catch {
        // Fall through to browser open fallback if native bridge does not yet expose openDownloadUrl
      }
    }

    if (typeof window !== 'undefined') {
      try {
        window.open(cleanUrl, '_blank', 'noopener,noreferrer');
        return { ok: true, launched: true, webFallback: !isNativeAndroid() };
      } catch (err) {
        return {
          ok: false,
          webFallback: !isNativeAndroid(),
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    return { ok: false, webFallback: true, error: '当前环境不支持打开下载链接' };
  },

  async showNotification(payload: {
    title: string;
    body: string;
    id?: number;
  }): Promise<{ ok: boolean; shown: boolean; webFallback?: boolean; error?: string }> {
    const title = String(payload.title || 'Moss 主动汇报').trim() || 'Moss 主动汇报';
    const body = String(payload.body || '').trim();

    if (isNativeAndroid()) {
      try {
        if (typeof MossPhoneBridge.showNotification === 'function') {
          const res = await MossPhoneBridge.showNotification({
            title,
            body,
            ...(payload.id !== undefined ? { id: payload.id } : {}),
          });
          return {
            ok: Boolean(res?.ok ?? true),
            shown: Boolean(res?.shown),
          };
        }
        return { ok: false, shown: false, error: 'showNotification plugin method unavailable' };
      } catch (err) {
        return {
          ok: false,
          shown: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        if (window.Notification.permission === 'granted') {
          new window.Notification(title, { body });
          return { ok: true, shown: true, webFallback: true };
        }
      } catch (err) {
        return {
          ok: false,
          shown: false,
          webFallback: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    return { ok: true, shown: false, webFallback: true };
  },

  async consumeSharedContent(): Promise<SharedContentPayload | null> {
    if (!isNativeAndroid()) {
      return null;
    }

    const win =
      typeof window !== 'undefined'
        ? (window as unknown as { __MOSS_SHARED_CONTENT__?: SharedContentPayload | null })
        : null;

    try {
      if (typeof MossPhoneBridge.consumeSharedContent === 'function') {
        const res = await MossPhoneBridge.consumeSharedContent();
        const shared = res?.shared;
        if (shared && typeof shared.text === 'string' && shared.text.trim().length > 0) {
          if (win) win.__MOSS_SHARED_CONTENT__ = null;
          return {
            text: shared.text.trim(),
            ...(shared.subject ? { subject: String(shared.subject).trim() } : {}),
            ...(shared.url ? { url: String(shared.url).trim() } : {}),
            ...(typeof shared.receivedAt === 'number' ? { receivedAt: shared.receivedAt } : {}),
          };
        }
      }
    } catch {
      // Fall through to window pending buffer if bridge method is unavailable
    }

    const buffered = win?.__MOSS_SHARED_CONTENT__;
    if (buffered && typeof buffered.text === 'string' && buffered.text.trim().length > 0) {
      if (win) win.__MOSS_SHARED_CONTENT__ = null;
      return {
        text: buffered.text.trim(),
        ...(buffered.subject ? { subject: String(buffered.subject).trim() } : {}),
        ...(buffered.url ? { url: String(buffered.url).trim() } : {}),
        ...(typeof buffered.receivedAt === 'number' ? { receivedAt: buffered.receivedAt } : {}),
      };
    }

    return null;
  },

  async checkSystemPermissions(): Promise<SystemPermissionsSnapshot> {
    if (isNativeAndroid()) {
      try {
        if (typeof MossPhoneBridge.checkSystemPermissions === 'function') {
          const res = (await MossPhoneBridge.checkSystemPermissions()) as Record<string, unknown>;
          const nested =
            res?.permissions && typeof res.permissions === 'object'
              ? (res.permissions as Record<string, unknown>)
              : res;
          const readFlag = (key: string): boolean => Boolean(nested?.[key] ?? res?.[key]);
          return {
            microphone: readFlag('microphone'),
            notifications: readFlag('notifications'),
            overlay: readFlag('overlay'),
            batteryOptimization: readFlag('batteryOptimization'),
            accessibility: readFlag('accessibility'),
            location: readFlag('location'),
            calendar: readFlag('calendar'),
            contacts: readFlag('contacts'),
            callLog: readFlag('callLog'),
            sms: readFlag('sms'),
            camera: readFlag('camera'),
            writeSettings: readFlag('writeSettings'),
            floatingPetRunning: Boolean(res?.floatingPetRunning ?? nested?.floatingPetRunning),
          };
        }
      } catch {
        // Fall through to safe web/default probe
      }
    }

    let microphone = false;
    let location = false;
    let camera = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        const probe = async (name: PermissionName): Promise<boolean> => {
          try {
            const status = await navigator.permissions.query({ name });
            return status.state === 'granted';
          } catch {
            return false;
          }
        };
        [microphone, location, camera] = await Promise.all([
          probe('microphone' as PermissionName),
          probe('geolocation' as PermissionName),
          probe('camera' as PermissionName),
        ]);
      }
    } catch {
      // Browser does not support permissions query
    }

    let notifications = false;
    try {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        notifications = window.Notification.permission === 'granted';
      }
    } catch {
      // Ignore Notification API errors
    }

    return {
      microphone,
      notifications,
      overlay: false,
      batteryOptimization: false,
      accessibility: false,
      location,
      calendar: false,
      contacts: false,
      callLog: false,
      sms: false,
      camera,
      writeSettings: false,
      floatingPetRunning: false,
    };
  },

  async requestAllCorePermissions(): Promise<{ ok: boolean }> {
    if (isNativeAndroid()) {
      try {
        if (typeof MossPhoneBridge.requestAllCorePermissions === 'function') {
          const res = await MossPhoneBridge.requestAllCorePermissions();
          return { ok: Boolean(res?.ok ?? true) };
        }
        return { ok: false };
      } catch {
        return { ok: false };
      }
    }

    let anyGranted = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        anyGranted = true;
      }
    } catch {
      // Ignore user denial on web fallback
    }

    try {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        const res = await window.Notification.requestPermission();
        if (res === 'granted') anyGranted = true;
      }
    } catch {
      // Ignore Notification API errors
    }

    return { ok: anyGranted };
  },

  async requestSinglePermission(
    permission: SingleSystemPermission
  ): Promise<{ ok: boolean; granted?: boolean; openedSettings?: boolean }> {
    if (isNativeAndroid()) {
      try {
        if (typeof MossPhoneBridge.requestSinglePermission === 'function') {
          const res = await MossPhoneBridge.requestSinglePermission({ permission });
          return {
            ok: Boolean(res?.ok ?? true),
            ...(typeof res?.granted === 'boolean' ? { granted: res.granted } : {}),
            ...(typeof res?.openedSettings === 'boolean'
              ? { openedSettings: res.openedSettings }
              : {}),
          };
        }
        return { ok: false, granted: false };
      } catch {
        return { ok: false, granted: false };
      }
    }

    if (permission === 'microphone') {
      try {
        if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
          return { ok: true, granted: true };
        }
      } catch {
        return { ok: false, granted: false };
      }
      return { ok: false, granted: false };
    }

    if (permission === 'notifications') {
      try {
        if (typeof window !== 'undefined' && 'Notification' in window) {
          const res = await window.Notification.requestPermission();
          return { ok: true, granted: res === 'granted' };
        }
      } catch {
        return { ok: false, granted: false };
      }
      return { ok: false, granted: false };
    }

    if (permission === 'camera') {
      try {
        if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true });
          stream.getTracks().forEach((t) => t.stop());
          return { ok: true, granted: true };
        }
      } catch {
        return { ok: false, granted: false };
      }
      return { ok: false, granted: false };
    }

    return { ok: false, granted: false, openedSettings: false };
  },

  async contactsSearch(
    options: { query?: string; limit?: number } = {}
  ): Promise<ContactsSearchResult> {
    const query = typeof options.query === 'string' ? options.query.trim() : '';
    const limit = Math.max(1, Math.min(30, Math.round(options.limit ?? 10)));
    if (!isNativeAndroid()) {
      return {
        ok: false,
        query,
        count: 0,
        items: [],
        webFallback: true,
        error: '网页预览模式无法读取手机通讯录，请在 Android 手机端使用。',
      };
    }
    try {
      if (typeof MossPhoneBridge.contactsSearch !== 'function') {
        return {
          ok: false,
          query,
          count: 0,
          items: [],
          error: '当前客户端版本暂不支持通讯录检索，请更新至最新版 App。',
        };
      }
      const res = await MossPhoneBridge.contactsSearch({
        ...(query ? { query } : {}),
        limit,
      });
      const items = Array.isArray(res?.items)
        ? res.items
        : Array.isArray(res?.contacts)
          ? res.contacts
          : [];
      return {
        ok: Boolean(res?.ok ?? true),
        query: res?.query ?? query,
        count: typeof res?.count === 'number' ? res.count : items.length,
        items,
        ...(res?.error ? { error: res.error } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        query,
        count: 0,
        items: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  async callLogRead(options: { limit?: number } = {}): Promise<CallLogReadResult> {
    const limit = Math.max(1, Math.min(30, Math.round(options.limit ?? 10)));
    if (!isNativeAndroid()) {
      return {
        ok: false,
        count: 0,
        items: [],
        webFallback: true,
        error: '网页预览模式无法读取手机通话记录，请在 Android 手机端使用。',
      };
    }
    try {
      if (typeof MossPhoneBridge.callLogRead !== 'function') {
        return {
          ok: false,
          count: 0,
          items: [],
          error: '当前客户端版本暂不支持通话记录读取，请更新至最新版 App。',
        };
      }
      const res = await MossPhoneBridge.callLogRead({ limit });
      const items = Array.isArray(res?.items)
        ? res.items
        : Array.isArray(res?.calls)
          ? res.calls
          : [];
      return {
        ok: Boolean(res?.ok ?? true),
        count: typeof res?.count === 'number' ? res.count : items.length,
        items,
        ...(res?.error ? { error: res.error } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        count: 0,
        items: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  async getLocation(): Promise<LocationResult> {
    if (!isNativeAndroid()) {
      return {
        ok: false,
        webFallback: true,
        error: '网页预览模式无法获取手机原生精准定位，请在 Android 手机端使用。',
      };
    }
    try {
      if (typeof MossPhoneBridge.getLocation !== 'function') {
        return {
          ok: false,
          error: '当前客户端版本暂不支持定位能力，请更新至最新版 App。',
        };
      }
      const res = await MossPhoneBridge.getLocation();
      return {
        ok: Boolean(res?.ok ?? (typeof res?.latitude === 'number' && typeof res?.longitude === 'number')),
        ...(typeof res?.latitude === 'number' ? { latitude: res.latitude } : {}),
        ...(typeof res?.longitude === 'number' ? { longitude: res.longitude } : {}),
        ...(typeof res?.accuracy === 'number' ? { accuracy: res.accuracy } : {}),
        ...(res?.provider ? { provider: String(res.provider) } : {}),
        ...(res?.address ? { address: String(res.address) } : {}),
        ...(res?.city ? { city: String(res.city) } : {}),
        ...(typeof res?.timestampMs === 'number' ? { timestampMs: res.timestampMs } : {}),
        ...(res?.error ? { error: res.error } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  async clipboardRead(): Promise<ClipboardReadResult> {
    if (isNativeAndroid()) {
      try {
        if (typeof MossPhoneBridge.clipboardRead !== 'function') {
          return {
            ok: false,
            text: '',
            error: '当前客户端版本暂不支持读取剪贴板，请更新至最新版 App。',
          };
        }
        const res = await MossPhoneBridge.clipboardRead();
        const text = typeof res?.text === 'string' ? res.text : '';
        return {
          ok: Boolean(res?.ok ?? true),
          text,
          hasText: typeof res?.hasText === 'boolean' ? res.hasText : text.length > 0,
          ...(typeof res?.redacted === 'boolean' ? { redacted: res.redacted } : {}),
          ...(res?.error ? { error: res.error } : {}),
        };
      } catch (err) {
        return {
          ok: false,
          text: '',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        return {
          ok: true,
          text,
          hasText: text.length > 0,
          webFallback: true,
        };
      }
    } catch {
      // Fall through to clean web fallback
    }
    return {
      ok: false,
      text: '',
      webFallback: true,
      error: '网页预览模式无法读取系统剪贴板，请在 Android 手机端使用。',
    };
  },

  async clipboardWrite(options: { text: string }): Promise<ClipboardWriteResult> {
    const text = String(options.text ?? '');
    if (isNativeAndroid()) {
      try {
        if (typeof MossPhoneBridge.clipboardWrite !== 'function') {
          return {
            ok: false,
            error: '当前客户端版本暂不支持写入剪贴板，请更新至最新版 App。',
          };
        }
        const res = await MossPhoneBridge.clipboardWrite({ text });
        return {
          ok: Boolean(res?.ok ?? true),
          copied: Boolean(res?.copied ?? res?.ok ?? true),
          length: typeof res?.length === 'number' ? res.length : text.length,
          ...(res?.error ? { error: res.error } : {}),
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return {
          ok: true,
          copied: true,
          length: text.length,
          webFallback: true,
        };
      }
    } catch {
      // Fall through to clean web fallback
    }
    return {
      ok: false,
      webFallback: true,
      error: '网页预览模式无法写入系统剪贴板，请在 Android 手机端使用。',
    };
  },

  async systemControl(options: {
    action: string;
    value?: number | boolean | string;
  }): Promise<SystemControlResult> {
    const action = String(options.action || '').trim();
    if (!isNativeAndroid()) {
      return {
        ok: false,
        action,
        webFallback: true,
        error: '网页预览模式无法控制手机亮度/音量/手电筒等系统设置，请在 Android 手机端使用。',
      };
    }
    try {
      if (typeof MossPhoneBridge.systemControl !== 'function') {
        return {
          ok: false,
          action,
          error: '当前客户端版本暂不支持系统快捷控制，请更新至最新版 App。',
        };
      }
      const res = await MossPhoneBridge.systemControl({
        action,
        ...(options.value !== undefined ? { value: options.value } : {}),
      });
      return {
        ok: Boolean(res?.ok ?? true),
        action: res?.action ?? action,
        ...(res?.value !== undefined ? { value: res.value } : {}),
        ...(typeof res?.applied === 'boolean' ? { applied: res.applied } : {}),
        ...(res?.message ? { message: String(res.message) } : {}),
        ...(res?.error ? { error: res.error } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        action,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  async openAppSettings(): Promise<void> {
    if (!isNativeAndroid()) {
      return;
    }
    try {
      if (typeof MossPhoneBridge.openAppSettings === 'function') {
        await MossPhoneBridge.openAppSettings();
      }
    } catch {
      // Ignore native settings launch failures
    }
  },

  async startFloatingPet(
    opts: FloatingPetStartOptions
  ): Promise<{ ok: boolean; running?: boolean; needsOverlayPermission?: boolean }> {
    if (!isNativeAndroid()) {
      return { ok: false, running: false, needsOverlayPermission: false };
    }
    try {
      if (typeof MossPhoneBridge.startFloatingPet === 'function') {
        const res = await MossPhoneBridge.startFloatingPet(buildFloatingPetPayload(opts));
        return {
          ok: Boolean(res?.ok ?? false),
          ...(typeof res?.running === 'boolean' ? { running: res.running } : {}),
          ...(typeof res?.needsOverlayPermission === 'boolean'
            ? { needsOverlayPermission: res.needsOverlayPermission }
            : {}),
        };
      }
      return { ok: false, running: false };
    } catch {
      return { ok: false, running: false };
    }
  },

  async stopFloatingPet(): Promise<{ ok: boolean; running?: boolean }> {
    if (!isNativeAndroid()) {
      return { ok: true, running: false };
    }
    try {
      if (typeof MossPhoneBridge.stopFloatingPet === 'function') {
        const res = await MossPhoneBridge.stopFloatingPet();
        return {
          ok: Boolean(res?.ok ?? true),
          running: Boolean(res?.running ?? false),
        };
      }
      return { ok: false, running: false };
    } catch {
      return { ok: false };
    }
  },

  async updateFloatingPetConfig(
    opts: FloatingPetStartOptions
  ): Promise<{ ok: boolean; updated?: boolean; webFallback?: boolean }> {
    if (!isNativeAndroid()) {
      return { ok: true, updated: false, webFallback: true };
    }
    try {
      if (typeof MossPhoneBridge.updateFloatingPetConfig === 'function') {
        const res = await MossPhoneBridge.updateFloatingPetConfig(buildFloatingPetPayload(opts));
        return {
          ok: Boolean(res?.ok ?? true),
          updated: Boolean(res?.updated ?? true),
        };
      }
      return { ok: false, updated: false };
    } catch {
      return { ok: false, updated: false };
    }
  },

  async getFloatingPetConfig(): Promise<FloatingPetConfigSnapshot> {
    if (!isNativeAndroid()) {
      return { wakeWordEnabled: true, cardOpenMode: 'ask' };
    }
    try {
      if (typeof MossPhoneBridge.getFloatingPetConfig === 'function') {
        const res = await MossPhoneBridge.getFloatingPetConfig();
        return {
          wakeWordEnabled: typeof res?.wakeWordEnabled === 'boolean' ? res.wakeWordEnabled : true,
          cardOpenMode: normalizeCardOpenMode(res?.cardOpenMode),
        };
      }
    } catch {
      // Fall through to safe defaults
    }
    return { wakeWordEnabled: true, cardOpenMode: 'ask' };
  },

  async consumePendingDesktopUiCommands(): Promise<unknown[] | null> {
    if (!isNativeAndroid()) {
      return null;
    }
    try {
      if (typeof MossPhoneBridge.consumePendingDesktopUiCommands === 'function') {
        const res = await MossPhoneBridge.consumePendingDesktopUiCommands();
        if (Array.isArray(res?.commands)) {
          return res.commands.length > 0 ? res.commands : null;
        }
        if (typeof res?.commands === 'string' && res.commands.trim().length > 0) {
          const parsed = JSON.parse(res.commands);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
        if (Array.isArray(res?.uiCommands)) {
          return res.uiCommands.length > 0 ? res.uiCommands : null;
        }
        if (typeof res?.commandsJson === 'string' && res.commandsJson.trim().length > 0) {
          const parsed = JSON.parse(res.commandsJson);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch {
      // Ignore native bridge parse/read errors
    }
    return null;
  },

  async syncNativeSchedules(
    payload: NativeSchedulesSyncPayload
  ): Promise<{ ok: boolean; scheduledCount?: number }> {
    if (!isNativeAndroid()) {
      return { ok: false, scheduledCount: 0 };
    }
    try {
      if (typeof MossPhoneBridge.syncNativeSchedules === 'function') {
        const res = await MossPhoneBridge.syncNativeSchedules({
          schedules: Array.isArray(payload.schedules) ? payload.schedules : [],
          ...(payload.bailianApiKey !== undefined
            ? { bailianApiKey: String(payload.bailianApiKey || '').trim() }
            : {}),
          ...(payload.voice !== undefined ? { voice: String(payload.voice || '').trim() } : {}),
          ...(typeof payload.voiceOutput === 'boolean'
            ? { voiceOutput: payload.voiceOutput }
            : {}),
        });
        return {
          ok: Boolean(res?.ok ?? true),
          ...(typeof res?.scheduledCount === 'number'
            ? { scheduledCount: res.scheduledCount }
            : {}),
        };
      }
      return { ok: false, scheduledCount: 0 };
    } catch {
      return { ok: false, scheduledCount: 0 };
    }
  },

  async consumeFiredNativeSchedules(): Promise<
    Array<{ id: string; title?: string; message?: string; firedAt: number }>
  > {
    if (!isNativeAndroid()) {
      return [];
    }
    try {
      if (typeof MossPhoneBridge.consumeFiredNativeSchedules === 'function') {
        const res = await MossPhoneBridge.consumeFiredNativeSchedules();
        if (Array.isArray(res?.fired)) {
          return res.fired
            .filter(
              (item): item is { id: string; title?: string; message?: string; firedAt: number } =>
                Boolean(item && typeof item.id === 'string' && typeof item.firedAt === 'number')
            )
            .map((item) => ({
              id: item.id,
              ...(typeof item.title === 'string' ? { title: item.title } : {}),
              ...(typeof item.message === 'string' ? { message: item.message } : {}),
              firedAt: item.firedAt,
            }));
        }
      }
    } catch {
      // Ignore native bridge read errors
    }
    return [];
  },

  async stopFloatingPetSpeech(): Promise<void> {
    if (!isNativeAndroid()) {
      return;
    }
    try {
      if (typeof MossPhoneBridge.stopFloatingPetSpeech === 'function') {
        await MossPhoneBridge.stopFloatingPetSpeech();
      }
    } catch {
      // Ignore native bridge stop speech failures
    }
  },

  async onNativeScheduleFired(
    cb: (ev: NativeScheduleFiredEvent) => void
  ): Promise<() => void> {
    if (!isNativeAndroid() || typeof MossPhoneBridge.addListener !== 'function') {
      return () => {};
    }
    try {
      const handle = await MossPhoneBridge.addListener('nativeScheduleFired', (raw) => {
        if (!raw || typeof raw.id !== 'string') {
          return;
        }
        cb({
          id: raw.id,
          title: typeof raw.title === 'string' ? raw.title : '',
          message: typeof raw.message === 'string' ? raw.message : '',
          firedAt: typeof raw.firedAt === 'number' ? raw.firedAt : Date.now(),
        });
      });
      return () => {
        try {
          void handle.remove();
        } catch {
          // Ignore remove failures
        }
      };
    } catch {
      return () => {};
    }
  },
};

export async function checkSystemPermissions(): Promise<SystemPermissionsSnapshot> {
  return nativePhoneBridge.checkSystemPermissions();
}

export async function requestAllCorePermissions(): Promise<{ ok: boolean }> {
  return nativePhoneBridge.requestAllCorePermissions();
}

export async function requestSinglePermission(
  permission: SingleSystemPermission
): Promise<{ ok: boolean; granted?: boolean; openedSettings?: boolean }> {
  return nativePhoneBridge.requestSinglePermission(permission);
}

export async function openAppSettings(): Promise<void> {
  return nativePhoneBridge.openAppSettings();
}

export async function startFloatingPet(
  opts: FloatingPetStartOptions
): Promise<{ ok: boolean; running?: boolean; needsOverlayPermission?: boolean }> {
  return nativePhoneBridge.startFloatingPet(opts);
}

export async function stopFloatingPet(): Promise<{ ok: boolean; running?: boolean }> {
  return nativePhoneBridge.stopFloatingPet();
}

export async function updateFloatingPetConfig(
  opts: FloatingPetStartOptions
): Promise<{ ok: boolean; updated?: boolean; webFallback?: boolean }> {
  return nativePhoneBridge.updateFloatingPetConfig(opts);
}

export async function getFloatingPetConfig(): Promise<FloatingPetConfigSnapshot> {
  return nativePhoneBridge.getFloatingPetConfig();
}

export async function consumePendingDesktopUiCommands(): Promise<unknown[] | null> {
  return nativePhoneBridge.consumePendingDesktopUiCommands();
}

export async function updateWidgetState(
  payload: WidgetStatePayload
): Promise<{ ok: boolean; webFallback?: boolean; error?: string }> {
  return nativePhoneBridge.updateWidgetState(payload);
}

export async function openDownloadUrl(
  url: string
): Promise<{ ok: boolean; launched?: boolean; webFallback?: boolean; error?: string }> {
  return nativePhoneBridge.openDownloadUrl(url);
}

export async function showNotification(payload: {
  title: string;
  body: string;
  id?: number;
}): Promise<{ ok: boolean; shown: boolean; webFallback?: boolean; error?: string }> {
  return nativePhoneBridge.showNotification(payload);
}

export async function consumeSharedContent(): Promise<SharedContentPayload | null> {
  return nativePhoneBridge.consumeSharedContent();
}

export async function syncNativeSchedules(
  payload: NativeSchedulesSyncPayload
): Promise<{ ok: boolean; scheduledCount?: number }> {
  return nativePhoneBridge.syncNativeSchedules(payload);
}

export async function consumeFiredNativeSchedules(): Promise<
  Array<{ id: string; title?: string; message?: string; firedAt: number }>
> {
  return nativePhoneBridge.consumeFiredNativeSchedules();
}

export async function stopFloatingPetSpeech(): Promise<void> {
  return nativePhoneBridge.stopFloatingPetSpeech();
}

export async function onNativeScheduleFired(
  cb: (ev: NativeScheduleFiredEvent) => void
): Promise<() => void> {
  return nativePhoneBridge.onNativeScheduleFired(cb);
}

/* -------------------------------------------------------------------------- */
/*  3. Native Android SpeechRecognizer Wrapper                                */
/* -------------------------------------------------------------------------- */

export const nativeSpeech = {
  async isAvailable(): Promise<{ available: boolean; native: boolean }> {
    if (!isNativeAndroid()) {
      return { available: false, native: false };
    }
    try {
      const res = await MossSpeech.isAvailable();
      return { available: Boolean(res.available), native: true };
    } catch {
      return { available: false, native: true };
    }
  },

  async startListening(
    options: { lang?: string } = {}
  ): Promise<{ started: boolean; lang?: string; error?: string }> {
    if (!isNativeAndroid()) {
      return { started: false, error: 'Native Android speech recognition is only available on Android' };
    }
    try {
      const res = await MossSpeech.startListening({ lang: options.lang || 'zh-CN' });
      return { started: Boolean(res.started), lang: res.lang };
    } catch (err) {
      return { started: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  async stopListening(): Promise<{ stopped: boolean }> {
    if (!isNativeAndroid()) {
      return { stopped: true };
    }
    try {
      const res = await MossSpeech.stopListening();
      return { stopped: Boolean(res.stopped) };
    } catch {
      return { stopped: false };
    }
  },

  async addListener(
    eventName: 'onState' | 'onPartialResult' | 'onFinalResult' | 'onError',
    listener: (payload: { state?: NativeSpeechState; text?: string; code?: number; message?: string }) => void
  ): Promise<PluginListenerHandle> {
    if (!isNativeAndroid()) {
      return NOOP_LISTENER_HANDLE;
    }
    if (eventName === 'onState') {
      return MossSpeech.addListener('onState', listener);
    }
    if (eventName === 'onPartialResult') {
      return MossSpeech.addListener('onPartialResult', listener);
    }
    if (eventName === 'onFinalResult') {
      return MossSpeech.addListener('onFinalResult', listener);
    }
    return MossSpeech.addListener('onError', listener);
  },
};

/* -------------------------------------------------------------------------- */
/*  4. Client-Tool Dispatcher with MobilePermissionsConfig Guardrails         */
/* -------------------------------------------------------------------------- */

function toStringArg(args: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = args[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return '';
}

function toNumberArg(args: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const val = args[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
    if (typeof val === 'string' && val.trim().length > 0) {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return undefined;
}

function toTimestampMs(args: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const val = args[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      // Handle epoch seconds vs epoch milliseconds gracefully
      return val < 1e11 ? Math.round(val * 1000) : Math.round(val);
    }
    if (typeof val === 'string' && val.trim().length > 0) {
      const numeric = Number(val.trim());
      if (Number.isFinite(numeric) && numeric > 0) {
        return numeric < 1e11 ? Math.round(numeric * 1000) : Math.round(numeric);
      }
      const parsedDate = Date.parse(val.trim());
      if (Number.isFinite(parsedDate)) {
        return parsedDate;
      }
    }
  }
  return undefined;
}

function deniedResult(call: ClientToolCall, permissionLabel: string): ClientToolResult {
  return {
    callId: call.callId,
    name: call.name,
    ok: false,
    error: `未获得「${permissionLabel}」授权，请先在设置抽屉中开启对应手机权限开关。`,
  };
}

/**
 * Executes a server-requested Client-Tool call on the mobile device,
 * strictly enforcing MobilePermissionsConfig toggles before touching any native plugin.
 * Returns a clean ClientToolResult ready for POST /api/chat/tool-result.
 */
export async function executeClientToolCall(
  call: ClientToolCall,
  permissions: MobilePermissionsConfig
): Promise<ClientToolResult> {
  const args = call.arguments || {};

  try {
    switch (call.name) {
      case 'phone_calendar_add': {
        if (!permissions.calendarAndAlarm) {
          return deniedResult(call, '日历与闹钟');
        }
        const title = toStringArg(args, 'title', 'summary', 'event');
        if (!title) {
          return { callId: call.callId, name: call.name, ok: false, error: '缺少日程标题 title' };
        }
        const startMs = toTimestampMs(args, 'startMs', 'startTime', 'start') ?? Date.now() + 3600_000;
        const endMs = toTimestampMs(args, 'endMs', 'endTime', 'end') ?? startMs + 3600_000;
        const location = toStringArg(args, 'location');
        const notes = toStringArg(args, 'notes', 'description');

        const res = await nativePhoneBridge.calendarAdd({ title, startMs, endMs, location, notes });
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok ? `已拉起日历 · ${title}` : undefined,
        };
      }

      case 'phone_calendar_list': {
        if (!permissions.calendarAndAlarm) {
          return deniedResult(call, '日历与闹钟');
        }
        const days = Math.max(1, Math.min(30, Math.round(toNumberArg(args, 'days') ?? 7)));
        const res = await nativePhoneBridge.calendarList({ days });
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok ? `已读取未来 ${days} 天 ${res.count} 条日程` : undefined,
        };
      }

      case 'phone_set_alarm': {
        if (!permissions.calendarAndAlarm) {
          return deniedResult(call, '日历与闹钟');
        }
        const timerSeconds = toNumberArg(args, 'timerSeconds', 'seconds');
        const hour = toNumberArg(args, 'hour');
        const minute = toNumberArg(args, 'minute') ?? 0;
        const label = toStringArg(args, 'label', 'message', 'title');

        const res = await nativePhoneBridge.setAlarm({
          hour: hour !== undefined ? Math.round(hour) : undefined,
          minute: Math.round(minute),
          label,
          timerSeconds: timerSeconds !== undefined ? Math.round(timerSeconds) : undefined,
        });

        let badge: string | undefined;
        if (res.ok) {
          if (res.kind === 'timer' && res.timerSeconds) {
            badge = `已设 ${res.timerSeconds} 秒计时器`;
          } else if (typeof res.hour === 'number') {
            const hh = String(res.hour).padStart(2, '0');
            const mm = String(res.minute ?? 0).padStart(2, '0');
            badge = `已设闹钟 ${hh}:${mm}`;
          }
        }

        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: badge,
        };
      }

      case 'phone_sms_read_digest': {
        if (!permissions.smsDigestRead) {
          return deniedResult(call, '短信智能哨兵（脱敏摘要）');
        }
        const hours = Math.max(1, Math.min(168, Math.round(toNumberArg(args, 'hours') ?? 24)));
        const res = await nativePhoneBridge.smsReadDigest({ hours });
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok
            ? `已筛查近 ${hours}h 短信 · ${res.count} 条摘要（拦截 ${res.droppedSensitiveCount} 条敏感码）`
            : undefined,
        };
      }

      case 'phone_sms_draft': {
        if (!permissions.appIntents) {
          return deniedResult(call, '快捷通讯与出行唤起');
        }
        const number = toStringArg(args, 'number', 'phone', 'to');
        const body = toStringArg(args, 'body', 'message', 'text');
        if (!number) {
          return { callId: call.callId, name: call.name, ok: false, error: '缺少收件人号码 number' };
        }
        const res = await nativePhoneBridge.smsDraft({ number, body });
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok ? `已填好短信草稿 · ${res.number}` : undefined,
        };
      }

      case 'phone_dial_draft': {
        if (!permissions.appIntents) {
          return deniedResult(call, '快捷通讯与出行唤起');
        }
        const number = toStringArg(args, 'number', 'phone');
        if (!number) {
          return { callId: call.callId, name: call.name, ok: false, error: '缺少拨号号码 number' };
        }
        const res = await nativePhoneBridge.dialDraft({ number });
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok ? `已打开拨号盘 · ${res.number}` : undefined,
        };
      }

      case 'phone_navigate': {
        if (!permissions.appIntents) {
          return deniedResult(call, '快捷通讯与出行唤起');
        }
        const destination = toStringArg(args, 'destination', 'address', 'query');
        if (!destination) {
          return { callId: call.callId, name: call.name, ok: false, error: '缺少导航目的地 destination' };
        }
        const res = await nativePhoneBridge.navigate({ destination });
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok ? `已拉起导航 · ${destination}` : undefined,
        };
      }

      case 'phone_device_status': {
        if (!permissions.proactiveReminders) {
          return deniedResult(call, '主动提醒与活体状态感知');
        }
        const res = await nativePhoneBridge.getDeviceStatus();
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          actionBadge:
            res.battery !== null
              ? `电量 ${res.battery}%${res.charging ? ' 充电中' : ''} · ${res.networkType}`
              : `网络 ${res.networkType}`,
        };
      }

      case 'phone_contacts_search': {
        const query = toStringArg(args, 'query', 'name', 'keyword', 'q');
        const limit = Math.max(1, Math.min(30, Math.round(toNumberArg(args, 'limit', 'maxResults') ?? 10)));
        const res = await nativePhoneBridge.contactsSearch({ query, limit });
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok
            ? query
              ? `已查通讯录「${query}」· ${res.count} 位联系人`
              : `已读取通讯录 · ${res.count} 位联系人`
            : undefined,
        };
      }

      case 'phone_call_log_read': {
        const limit = Math.max(1, Math.min(30, Math.round(toNumberArg(args, 'limit', 'count') ?? 10)));
        const res = await nativePhoneBridge.callLogRead({ limit });
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok ? `已读取近 ${res.count} 条通话记录` : undefined,
        };
      }

      case 'phone_get_location': {
        const res = await nativePhoneBridge.getLocation();
        let badge: string | undefined;
        if (res.ok) {
          if (res.city || res.address) {
            badge = `已定位 · ${res.city || res.address}`;
          } else if (typeof res.latitude === 'number' && typeof res.longitude === 'number') {
            badge = `已获取定位 (${res.latitude.toFixed(3)}, ${res.longitude.toFixed(3)})`;
          } else {
            badge = '已获取当前位置';
          }
        }
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: badge,
        };
      }

      case 'phone_clipboard_read': {
        const res = await nativePhoneBridge.clipboardRead();
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok
            ? res.text
              ? `已读取剪贴板（${res.text.length} 字）`
              : '剪贴板为空'
            : undefined,
        };
      }

      case 'phone_clipboard_write': {
        const text = toStringArg(args, 'text', 'content', 'value');
        if (!text) {
          return {
            callId: call.callId,
            name: call.name,
            ok: false,
            error: '缺少要写入剪贴板的文本 text',
          };
        }
        const res = await nativePhoneBridge.clipboardWrite({ text });
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok ? `已复制到剪贴板（${text.length} 字）` : undefined,
        };
      }

      case 'phone_system_control': {
        const action = toStringArg(args, 'action', 'type', 'command');
        if (!action) {
          return {
            callId: call.callId,
            name: call.name,
            ok: false,
            error: '缺少系统控制指令 action',
          };
        }
        const rawVal = args.value ?? args.level ?? args.enabled ?? args.state;
        const value =
          typeof rawVal === 'number' || typeof rawVal === 'boolean' || typeof rawVal === 'string'
            ? rawVal
            : undefined;
        const res = await nativePhoneBridge.systemControl({ action, value });
        const actionLabelMap: Record<string, string> = {
          brightness: '屏幕亮度',
          volume: '系统音量',
          media_volume: '媒体音量',
          flashlight: '手电筒',
          torch: '手电筒',
          mute: '静音模式',
          wifi: 'Wi-Fi',
          bluetooth: '蓝牙',
        };
        const niceLabel = actionLabelMap[action.toLowerCase()] || action;
        return {
          callId: call.callId,
          name: call.name,
          ok: Boolean(res.ok),
          data: res as unknown as Record<string, unknown>,
          error: res.error,
          actionBadge: res.ok
            ? res.message || `已执行系统控制 · ${niceLabel}`
            : undefined,
        };
      }

      default:
        return {
          callId: call.callId,
          name: call.name,
          ok: false,
          error: `不支持的手机端工具: ${call.name}`,
        };
    }
  } catch (err) {
    return {
      callId: call.callId,
      name: call.name,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
