import type { QwenVoiceId } from '../types';

export type SpeciesId =
  | 'poop_cool'
  | 'cyber_cat'
  | 'storm_cloud'
  | 'fruit_berry'
  | 'soot_sprite'
  | 'custom_html';
export type EvolutionStageLevel = 1 | 2 | 3 | 4 | 5;
export type EvolutionStageCode = 'poop_lv1' | 'poop_lv2' | 'poop_lv3' | 'poop_lv4' | 'poop_lv5';

export interface EvolutionStageSpec {
  level: EvolutionStageLevel;
  code: EvolutionStageCode;
  title: string;
  subtitle: string;
  minXp: number;
  fixedVoice: QwenVoiceId;
  fallbackVoice: QwenVoiceId;
  personalityTag: string;
  workPresentationStyle: string;
  accentColor: string;
  heightScale: number;
}

export type CareInteractionType = 'pet' | 'feed' | 'checkin';

export interface EvolutionAchievement {
  id: string;
  title: string;
  desc: string;
  icon: string;
  unlockedAt: number;
}

export interface EvolutionTimelineItem {
  id: string;
  type: 'hatch' | 'evolve' | 'achievement' | 'checkin' | 'milestone';
  title: string;
  detail: string;
  at: number;
}

export interface SpeciesCatalogEntry {
  id: string;
  name: string;
  tagline?: string;
  comingSoon?: boolean;
  accentColor?: string;
  previewStageCount?: number;
}

export interface QuotaSummary {
  date: string;
  chatTurns: number;
  ttsCalls: number;
  asrCalls: number;
  tier: 'free' | 'pro';
  dailyChatLimit: number;
  dailyTtsLimit: number;
}

export interface AppVersionInfo {
  ok?: boolean;
  versionCode: number;
  versionName: string;
  minVersionCode: number;
  releaseDate: string;
  apkUrl: string;
  apkSizeBytes: number;
  changelog: string[];
}

export interface EvolutionState {
  speciesId: SpeciesId;
  stageLevel: EvolutionStageLevel;
  xp: number;
  nextStageXp: number | null;
  totalChats: number;
  totalTasksDone: number;
  daysActive: number;
  lastActiveDate: string;
  previewStageOverride?: EvolutionStageLevel | null;
  previewExpiresAt?: number | null;
  unlockedHistory: Array<{ level: EvolutionStageLevel; unlockedAt: number }>;
  streakDays?: number;
  lastCheckinDate?: string;
  affection?: number;
  satiety?: number;
  petCount?: number;
  feedCount?: number;
  achievements?: EvolutionAchievement[];
  timeline?: EvolutionTimelineItem[];
}

export interface EvolutionEvent {
  evolved: boolean;
  fromLevel: EvolutionStageLevel;
  toLevel: EvolutionStageLevel;
  newTitle: string;
  newVoice: QwenVoiceId;
  celebrationLine: string;
  xpGained: number;
}

export interface MemoryFact {
  id: string;
  category: 'preference' | 'habit' | 'person' | 'goal' | 'location' | 'note';
  content: string;
  weight: number;
  createdAt: number;
  updatedAt: number;
}

export interface PersistedChatTurn {
  role: 'user' | 'assistant';
  content: string;
  mood?: string;
  actionBadge?: string;
  timestamp: number;
}

export interface SearchSummaryCard {
  title: string;
  snippet: string;
  url: string;
  source?: string;
}

export type UiCommand =
  | {
      type: 'open_browser';
      url: string;
      title: string;
      summaryCards?: SearchSummaryCard[];
    }
  | {
      type: 'open_card' | 'show_card';
      title: string;
      html: string;
    }
  | {
      type: 'apply_sandbox';
      mode: 'overlay_html' | 'custom_stage_html';
      htmlCode: string;
      prompt: string;
      repaired?: boolean;
    }
  | {
      type: 'start_focus_timer';
      minutes: number;
      label: string;
    };

export interface ClientToolCall {
  callId: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ClientToolResult {
  callId: string;
  name: string;
  ok: boolean;
  data?: Record<string, unknown>;
  error?: string;
  actionBadge?: string;
}

export interface ActiveBrowserSummary {
  url: string;
  title: string;
  text: string;
}

export interface DeviceContext {
  battery?: number | null;
  charging?: boolean;
  localHour?: number;
  networkType?: string;
  activeBrowserSummary?: ActiveBrowserSummary | null;
}

export interface SandboxSnapshot {
  versionId: string;
  createdAt: number;
  prompt: string;
  mode: 'overlay_html' | 'custom_stage_html';
  htmlCode: string;
  healthy: boolean;
  lastError?: string | null;
}

export const POOP_COOL_STAGES: readonly EvolutionStageSpec[] = [
  {
    level: 1,
    code: 'poop_lv1',
    title: '萌芽小便便',
    subtitle: '刚睁眼看世界的软胶萌团子',
    minXp: 0,
    fixedVoice: 'Bella',
    fallbackVoice: 'Momo',
    personalityTag: '呆萌黏人 · 大脑满血',
    workPresentationStyle: '费劲用小脑袋把卡片顶出来，办完事奶声奶气求表扬',
    accentColor: '#ff8da1',
    heightScale: 0.42,
  },
  {
    level: 2,
    code: 'poop_lv2',
    title: '觉醒大便便',
    subtitle: '长出弹性呆毛与第一颗小虎牙',
    minXp: 300,
    fixedVoice: 'Momo',
    fallbackVoice: 'Bella',
    personalityTag: '古灵精怪 · 调皮爱耍宝',
    workPresentationStyle: '甩着呆毛高速自转干活，做完事得意坏笑求夸',
    accentColor: '#ff5d73',
    heightScale: 0.56,
  },
  {
    level: 3,
    code: 'poop_lv3',
    title: '长手脚便便',
    subtitle: '系上双尾迷你红领巾的热心跑腿仔',
    minXp: 900,
    fixedVoice: 'Mochi',
    fallbackVoice: 'Ethan',
    personalityTag: '热心小大人 · 放着我来',
    workPresentationStyle: '举大号放大镜搜新闻、捧小本本记日历、累得坐地擦汗',
    accentColor: '#ff4757',
    heightScale: 0.68,
  },
  {
    level: 4,
    code: 'poop_lv4',
    title: '潮酷小 Baby',
    subtitle: '两头身黑红机能卫衣傲娇小少年',
    minXp: 3300,
    fixedVoice: 'Ethan',
    fallbackVoice: 'Moon',
    personalityTag: '中二叛逆 · 讲义气易破功',
    workPresentationStyle: '戴大号滑落墨镜装酷操作全息屏，被夸害羞踢小石子',
    accentColor: '#38e8ff',
    heightScale: 0.84,
  },
  {
    level: 5,
    code: 'poop_lv5',
    title: '酷拽完全体',
    subtitle: '酷拽 1 号 · 全能潮玩数字搭档',
    minXp: 17700,
    fixedVoice: 'Moon',
    fallbackVoice: 'Ethan',
    personalityTag: '痞帅毒舌 · 极其护主靠谱',
    workPresentationStyle: '从容挥手召唤悬浮视窗与全息终端，无所不知全能兜底',
    accentColor: '#ff3b5c',
    heightScale: 1.0,
  },
] as const;

export function getStageSpec(level: EvolutionStageLevel): EvolutionStageSpec {
  return POOP_COOL_STAGES.find((s) => s.level === level) ?? POOP_COOL_STAGES[0];
}

export function createInitialEvolutionState(speciesId: SpeciesId = 'poop_cool'): EvolutionState {
  const today = new Date().toISOString().slice(0, 10);
  return {
    speciesId,
    stageLevel: 1,
    xp: 0,
    nextStageXp: 300,
    totalChats: 0,
    totalTasksDone: 0,
    daysActive: 1,
    lastActiveDate: today,
    previewStageOverride: null,
    previewExpiresAt: null,
    unlockedHistory: [{ level: 1, unlockedAt: Date.now() }],
  };
}

export function getEffectiveStageLevel(evo?: EvolutionState | null): EvolutionStageLevel {
  if (!evo) return 1;
  const previewActive =
    evo.previewStageOverride != null &&
    (evo.previewExpiresAt == null || evo.previewExpiresAt > Date.now());
  const candidate = previewActive ? evo.previewStageOverride! : evo.stageLevel;
  if (candidate >= 1 && candidate <= 5) return candidate as EvolutionStageLevel;
  return 1;
}
