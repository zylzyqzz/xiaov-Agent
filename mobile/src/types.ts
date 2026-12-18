import type { VoiceprintProfile } from './core/voiceprint';
import type { EvolutionState, SpeciesId } from './core/evolutionTypes';

export type MossMood =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'tsundere'
  | 'celebrate';

export type PersonaId = 'demon_prince' | 'strict_boss' | 'warm_buddy';

export type QwenVoiceId = 'Bella' | 'Momo' | 'Mochi' | 'Ethan' | 'Moon' | 'Vivian';

export type CyberThemeId = 'obsidian' | 'pearl';
export type UiThemeId = 'cream' | 'mint' | 'blush' | 'obsidian';
export type StageModeId = 'live_1to1' | 'three_3d';
export type VoiceInputMode = 'auto' | 'ptt';
export type VoiceBargeInMode = 'safe' | 'sensitive' | 'manual';
export type CardOpenMode = 'ask' | 'app' | 'overlay';

export interface VoiceOption {
  id: QwenVoiceId;
  name: string;
  desc: string;
  stageLevel?: 1 | 2 | 3 | 4 | 5;
}

export interface MobilePermissionsConfig {
  // 🎙 语音与感官
  micAccess: boolean;           // default true
  // 📱 手机核心能力（V2.0 手机优先）
  calendarAndAlarm: boolean;    // default true (日历读写与闹钟计时)
  webBrowserOverlay: boolean;   // default true (联网搜索与 App 内悬浮视窗)
  appIntents: boolean;          // default true (地图导航/拨号盘/短信草稿唤起)
  proactiveReminders: boolean;  // default true (主动提醒与电量/作息活体感知)
  taskManagement: boolean;      // default true (待办清单与长期记忆)
  webTools: boolean;            // default true (联网查天气/资讯)
  // 🔒 敏感/进阶能力（默认关闭，需主人手动开启）
  phoneControl?: boolean;       // default false (V4.0 Android 无障碍手机控制手脚)
  smsDigestRead: boolean;       // default false (仅读快递/航班/账单摘要，本地硬脱敏拦截验证码)
  htmlSelfEvolution: boolean;   // default false (允许小生命通过 HTML 沙盒自我改造)
  // 🖥 隐藏扩展：家里电脑协同桥（默认折叠关闭）
  pcCompanionBridge: boolean;   // default false
  pcReadScreen: boolean;        // default false (V2.0 降级为电脑扩展子开关)
  computerControl: boolean;     // default false
  fileRead: boolean;            // default false
  fileWrite: boolean;           // default false
  codeExec: boolean;            // default false
  externalMcp: boolean;         // default false
}

/** Backward-compatible alias */
export type PermissionsConfig = MobilePermissionsConfig;

export const RECOMMENDED_DEFAULT_PERMISSIONS: MobilePermissionsConfig = {
  micAccess: true,
  calendarAndAlarm: true,
  webBrowserOverlay: true,
  appIntents: true,
  proactiveReminders: true,
  taskManagement: true,
  webTools: true,
  phoneControl: true,
  smsDigestRead: false,
  htmlSelfEvolution: false,
  pcCompanionBridge: false,
  pcReadScreen: false,
  computerControl: false,
  fileRead: false,
  fileWrite: false,
  codeExec: false,
  externalMcp: false,
};

export function normalizePermissions(
  partial?: Partial<MobilePermissionsConfig> | null
): MobilePermissionsConfig {
  return {
    ...RECOMMENDED_DEFAULT_PERMISSIONS,
    ...(partial || {}),
  };
}

export interface BotTask {
  id: string;
  title: string;
  dueLabel: string;
  progress: number;
  done: boolean;
  createdAt: number;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  mood?: MossMood;
  timestamp: number;
}

export interface MossProfile {
  onboarded: boolean;
  name: string;
  speciesId: SpeciesId;
  persona: PersonaId;
  voice: QwenVoiceId;
  cyberTheme: CyberThemeId;
  uiTheme?: UiThemeId;
  stageMode?: StageModeId;
  alwaysOnVoice: boolean;
  voiceInputMode?: VoiceInputMode;
  bargeInMode?: VoiceBargeInMode;
  wakeWordEnabled?: boolean;
  cardOpenMode?: CardOpenMode;
  authPreset?: 'conservative' | 'smart' | 'autonomous';
  voiceprint: VoiceprintProfile;
  permissions: MobilePermissionsConfig;
  evolution: EvolutionState;
  voiceOutput: boolean;
}
