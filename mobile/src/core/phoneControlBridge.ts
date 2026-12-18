import { Capacitor, registerPlugin } from '@capacitor/core';

/* -------------------------------------------------------------------------- */
/*  MossPhoneControl Native Capacitor Plugin Types                            */
/* -------------------------------------------------------------------------- */

export interface PhoneControlStatus {
  enabled: boolean;
  serviceConnected: boolean;
  overlayPermission: boolean;
  emergencyStopped: boolean;
  apiLevel?: number;
  supportsScreenshot?: boolean;
  foregroundPackage?: string;
  webFallback?: boolean;
  error?: string;
}

export interface PhoneControlBridgeActionResult {
  ok: boolean;
  webFallback?: boolean;
  error?: string;
}

export interface PhoneControlToolCall {
  callId: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface PhoneControlToolResult {
  callId: string;
  name: string;
  ok: boolean;
  data?: unknown;
  error?: string;
  code?: string;
  actionBadge?: string;
}

interface MossPhoneControlPlugin {
  getStatus(): Promise<{
    ok?: boolean;
    enabled?: boolean;
    accessibilityEnabled?: boolean;
    serviceConnected?: boolean;
    canDrawOverlays?: boolean;
    overlayPermission?: boolean;
    emergencyStopped?: boolean;
    apiLevel?: number;
    supportsScreenshot?: boolean;
    foregroundPackage?: string;
  }>;
  openAccessibilitySettings(): Promise<{ ok?: boolean; opened?: boolean; error?: string }>;
  openAppDetailsSettings(): Promise<{ ok?: boolean; opened?: boolean; error?: string }>;
  syncDeviceId(options: {
    deviceId: string;
    serverUrl?: string;
    accessToken?: string;
  }): Promise<{ ok?: boolean; deviceId?: string }>;
  emergencyStop(): Promise<{ ok?: boolean; emergencyStopped?: boolean }>;
  clearEmergencyStop(): Promise<{ ok?: boolean; emergencyStopped?: boolean }>;
  showOperatorOverlay(options: {
    statusText: string;
  }): Promise<{ ok?: boolean; shown?: boolean; canDrawOverlays?: boolean }>;
  hideOperatorOverlay(): Promise<{ ok?: boolean; hidden?: boolean }>;

  // 7 Phone-Control Client Tools
  openApp(options: Record<string, unknown>): Promise<Record<string, unknown>>;
  uiDump(options?: Record<string, unknown>): Promise<Record<string, unknown>>;
  screenshot(options?: Record<string, unknown>): Promise<Record<string, unknown>>;
  tap(options: Record<string, unknown>): Promise<Record<string, unknown>>;
  swipe(options: Record<string, unknown>): Promise<Record<string, unknown>>;
  inputText(options: Record<string, unknown>): Promise<Record<string, unknown>>;
  pressKey(options: Record<string, unknown>): Promise<Record<string, unknown>>;
}

const MossPhoneControl = registerPlugin<MossPhoneControlPlugin>('MossPhoneControl');

/* -------------------------------------------------------------------------- */
/*  Tool Set & Platform Helpers                                               */
/* -------------------------------------------------------------------------- */

export const PHONE_CONTROL_TOOL_NAMES = new Set<string>([
  'phone_open_app',
  'phone_ui_dump',
  'phone_screenshot',
  'phone_tap',
  'phone_swipe',
  'phone_input',
  'phone_key',
]);

export function isPhoneControlToolName(name: string): boolean {
  return PHONE_CONTROL_TOOL_NAMES.has(name);
}

function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

let overlayAutoHideTimer: ReturnType<typeof setTimeout> | null = null;
const OVERLAY_IDLE_AUTOHIDE_MS = 4200;

function clearOverlayAutoHideTimer(): void {
  if (overlayAutoHideTimer !== null) {
    clearTimeout(overlayAutoHideTimer);
    overlayAutoHideTimer = null;
  }
}

function scheduleOverlayAutoHide(): void {
  clearOverlayAutoHideTimer();
  overlayAutoHideTimer = setTimeout(() => {
    overlayAutoHideTimer = null;
    void hideOperatorOverlay();
  }, OVERLAY_IDLE_AUTOHIDE_MS);
}

/* -------------------------------------------------------------------------- */
/*  Exported Helper Methods                                                   */
/* -------------------------------------------------------------------------- */

export async function getPhoneControlStatus(): Promise<PhoneControlStatus> {
  if (!isNativeAndroid()) {
    return {
      enabled: false,
      serviceConnected: false,
      overlayPermission: false,
      emergencyStopped: false,
      webFallback: true,
    };
  }
  try {
    const res = await MossPhoneControl.getStatus();
    const enabled = Boolean(res?.enabled ?? res?.accessibilityEnabled ?? res?.serviceConnected);
    return {
      enabled,
      serviceConnected: Boolean(res?.serviceConnected ?? enabled),
      overlayPermission: Boolean(res?.canDrawOverlays ?? res?.overlayPermission),
      emergencyStopped: Boolean(res?.emergencyStopped),
      ...(typeof res?.apiLevel === 'number' ? { apiLevel: res.apiLevel } : {}),
      ...(typeof res?.supportsScreenshot === 'boolean'
        ? { supportsScreenshot: res.supportsScreenshot }
        : {}),
      ...(res?.foregroundPackage ? { foregroundPackage: String(res.foregroundPackage) } : {}),
    };
  } catch (err) {
    return {
      enabled: false,
      serviceConnected: false,
      overlayPermission: false,
      emergencyStopped: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function openAccessibilitySettings(): Promise<PhoneControlBridgeActionResult> {
  if (!isNativeAndroid()) {
    return {
      ok: false,
      webFallback: true,
      error: '当前为网页预览模式，请在 Android 手机 App 中开启「小V 手机助手」无障碍服务。',
    };
  }
  try {
    const res = await MossPhoneControl.openAccessibilitySettings();
    return { ok: Boolean(res?.ok ?? res?.opened ?? true) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function openAppDetailsSettings(): Promise<PhoneControlBridgeActionResult> {
  if (!isNativeAndroid()) {
    return {
      ok: false,
      webFallback: true,
      error: '当前为网页预览模式，请在 Android 手机中打开应用详情页。',
    };
  }
  try {
    const res = await MossPhoneControl.openAppDetailsSettings();
    return { ok: Boolean(res?.ok ?? res?.opened ?? true) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function syncFloatingDeviceId(
  deviceId: string,
  extra?: { serverUrl?: string; accessToken?: string }
): Promise<PhoneControlBridgeActionResult> {
  const cleanId = String(deviceId || '').trim();
  if (!cleanId) return { ok: false, error: 'deviceId 为空' };
  if (!isNativeAndroid()) {
    return { ok: true, webFallback: true };
  }
  try {
    const res = await MossPhoneControl.syncDeviceId({
      deviceId: cleanId,
      ...(extra?.serverUrl !== undefined ? { serverUrl: extra.serverUrl } : {}),
      ...(extra?.accessToken !== undefined ? { accessToken: extra.accessToken } : {}),
    });
    return { ok: Boolean(res?.ok ?? true) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function triggerPhoneEmergencyStop(): Promise<PhoneControlBridgeActionResult> {
  clearOverlayAutoHideTimer();
  if (!isNativeAndroid()) {
    return { ok: true, webFallback: true };
  }
  try {
    const res = await MossPhoneControl.emergencyStop();
    void hideOperatorOverlay();
    return { ok: Boolean(res?.ok ?? res?.emergencyStopped ?? true) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function clearPhoneEmergencyStop(): Promise<PhoneControlBridgeActionResult> {
  if (!isNativeAndroid()) {
    return { ok: true, webFallback: true };
  }
  try {
    const res = await MossPhoneControl.clearEmergencyStop();
    return { ok: Boolean(res?.ok ?? true) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function showOperatorOverlay(
  statusText: string
): Promise<PhoneControlBridgeActionResult> {
  clearOverlayAutoHideTimer();
  const cleanText = String(statusText || '小V 正在操作手机…').trim();
  if (!isNativeAndroid()) {
    return { ok: true, webFallback: true };
  }
  try {
    const res = await MossPhoneControl.showOperatorOverlay({ statusText: cleanText });
    return { ok: Boolean(res?.ok ?? true) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function hideOperatorOverlay(): Promise<PhoneControlBridgeActionResult> {
  clearOverlayAutoHideTimer();
  if (!isNativeAndroid()) {
    return { ok: true, webFallback: true };
  }
  try {
    const res = await MossPhoneControl.hideOperatorOverlay();
    return { ok: Boolean(res?.ok ?? true) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/* -------------------------------------------------------------------------- */
/*  Human-Friendly Progress Captions & Tool Execution                         */
/* -------------------------------------------------------------------------- */

function strArg(args: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = args[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function truncateText(text: string, maxLen = 14): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen)}…`;
}

function buildToolProgressCaption(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'phone_open_app': {
      const target = strArg(args, 'appName', 'app', 'name', 'packageName');
      return target ? `正在打开${truncateText(target, 12)}…` : '正在打开目标应用…';
    }
    case 'phone_ui_dump':
      return '正在识别屏幕按钮…';
    case 'phone_screenshot':
      return '正在观察当前屏幕画面…';
    case 'phone_tap': {
      const label = strArg(args, 'text', 'label', 'contentDesc', 'target');
      return label ? `正在点击「${truncateText(label, 12)}」…` : '正在点击屏幕目标…';
    }
    case 'phone_swipe': {
      const dir = strArg(args, 'direction').toLowerCase();
      const dirMap: Record<string, string> = {
        up: '向上滑动',
        down: '向下滑动',
        left: '向左滑动',
        right: '向右滑动',
      };
      return dirMap[dir] ? `正在${dirMap[dir]}屏幕…` : '正在滑动屏幕…';
    }
    case 'phone_input': {
      const text = strArg(args, 'text', 'value');
      return text ? `正在输入「${truncateText(text, 12)}」…` : '正在输入文字…';
    }
    case 'phone_key': {
      const key = strArg(args, 'key', 'action').toLowerCase();
      const keyMap: Record<string, string> = {
        back: '返回键',
        home: '回到桌面',
        recents: '最近任务',
        enter: '确认键',
        notifications: '通知栏',
      };
      return keyMap[key] ? `正在执行${keyMap[key]}…` : '正在执行系统按键…';
    }
    default:
      return '小V 正在操作手机…';
  }
}

function buildActionBadge(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'phone_open_app': {
      const target = strArg(args, 'appName', 'app', 'name', 'packageName');
      return target ? `打开 ${truncateText(target, 10)}` : '打开应用';
    }
    case 'phone_ui_dump':
      return '识别屏幕元素';
    case 'phone_screenshot':
      return '截取当前屏幕';
    case 'phone_tap': {
      const label = strArg(args, 'text', 'label', 'contentDesc');
      return label ? `点击「${truncateText(label, 8)}」` : '点击屏幕';
    }
    case 'phone_swipe':
      return '滑动屏幕';
    case 'phone_input':
      return '输入文字';
    case 'phone_key':
      return '系统按键';
    default:
      return '手机操作';
  }
}

async function invokeNativePhoneTool(
  name: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  switch (name) {
    case 'phone_open_app':
      return MossPhoneControl.openApp(args);
    case 'phone_ui_dump':
      return MossPhoneControl.uiDump(args);
    case 'phone_screenshot':
      return MossPhoneControl.screenshot(args);
    case 'phone_tap':
      return MossPhoneControl.tap(args);
    case 'phone_swipe': {
      const normalizedSwipe: Record<string, unknown> = { ...args };
      if (normalizedSwipe.x1 === undefined && args.startX !== undefined) {
        normalizedSwipe.x1 = args.startX;
      }
      if (normalizedSwipe.y1 === undefined && args.startY !== undefined) {
        normalizedSwipe.y1 = args.startY;
      }
      if (normalizedSwipe.x2 === undefined && args.endX !== undefined) {
        normalizedSwipe.x2 = args.endX;
      }
      if (normalizedSwipe.y2 === undefined && args.endY !== undefined) {
        normalizedSwipe.y2 = args.endY;
      }
      return MossPhoneControl.swipe(normalizedSwipe);
    }
    case 'phone_input':
      return MossPhoneControl.inputText(args);
    case 'phone_key':
      return MossPhoneControl.pressKey(args);
    default:
      throw new Error(`未知手机控制工具: ${name}`);
  }
}

export async function executePhoneControlClientTool(
  call: PhoneControlToolCall,
  opts?: { onStatus?: (text: string) => void }
): Promise<PhoneControlToolResult> {
  const args = call.arguments && typeof call.arguments === 'object' ? call.arguments : {};
  const actionBadge = buildActionBadge(call.name, args);

  if (!PHONE_CONTROL_TOOL_NAMES.has(call.name)) {
    return {
      callId: call.callId,
      name: call.name,
      ok: false,
      code: 'UNKNOWN_PHONE_TOOL',
      error: `不支持的手机控制工具：${call.name}`,
    };
  }

  const status = await getPhoneControlStatus();
  if (!status.enabled) {
    return {
      callId: call.callId,
      name: call.name,
      ok: false,
      code: 'ACCESSIBILITY_NOT_ENABLED',
      error: '尚未开启「小V 手机助手」无障碍服务，请引导主人去设置开启。',
      actionBadge: '需开启无障碍',
    };
  }

  if (status.emergencyStopped) {
    return {
      callId: call.callId,
      name: call.name,
      ok: false,
      code: 'EMERGENCY_STOPPED',
      error: '主人已触发紧急接管停止，小V 已暂停一切手机操控。',
      actionBadge: '已紧急停止',
    };
  }

  const caption = buildToolProgressCaption(call.name, args);
  opts?.onStatus?.(caption);
  await showOperatorOverlay(caption);

  try {
    const raw = await invokeNativePhoneTool(call.name, args);
    const nativeOk = raw?.ok !== false;
    // Wait briefly after launching a 3rd-party app so its UI window renders before the next phone_ui_dump
    if (call.name === 'phone_open_app' && nativeOk) {
      await new Promise((r) => window.setTimeout(r, 750));
    }
    const nativeCode = typeof raw?.code === 'string' && raw.code.trim() ? raw.code.trim() : undefined;
    const nativeError =
      typeof raw?.error === 'string' && raw.error.trim() ? raw.error.trim() : undefined;

    if (!nativeOk) {
      await hideOperatorOverlay();
      return {
        callId: call.callId,
        name: call.name,
        ok: false,
        data: raw,
        code: nativeCode || 'PHONE_TOOL_FAILED',
        error: nativeError || '手机操作未成功，请检查当前屏幕状态。',
        actionBadge,
      };
    }

    // Keep overlay smoothly visible between back-to-back steps, auto-hide once idle
    scheduleOverlayAutoHide();

    return {
      callId: call.callId,
      name: call.name,
      ok: true,
      data: raw,
      actionBadge,
    };
  } catch (err) {
    await hideOperatorOverlay();
    const message = err instanceof Error ? err.message : String(err);
    const upper = message.toUpperCase();
    const code = upper.includes('REDLINE')
      ? 'REDLINE_BLOCKED'
      : upper.includes('EMERGENCY')
        ? 'EMERGENCY_STOPPED'
        : upper.includes('ACCESSIBILITY')
          ? 'ACCESSIBILITY_NOT_ENABLED'
          : 'NATIVE_EXECUTION_ERROR';

    return {
      callId: call.callId,
      name: call.name,
      ok: false,
      code,
      error: message || '执行手机操作时发生异常。',
      actionBadge,
    };
  }
}
