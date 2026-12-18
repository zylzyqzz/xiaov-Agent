/**
 * Moss / Voo V5.0 Standalone Zero-Server On-Device Brain Store
 *
 * Pure localStorage persistence (namespace: `voo_standalone_v5_*`) so the app
 * runs 100% locally on Android/Web with zero backend server required.
 * API keys stay strictly on-device and are never transmitted to any third party.
 */

import type {
  BotTask,
  MobilePermissionsConfig,
  MossProfile,
  QwenVoiceId,
  VoiceOption,
} from '../types';
import { normalizePermissions } from '../types';
import {
  getEffectiveStageLevel,
  type CareInteractionType,
  type EvolutionAchievement,
  type EvolutionEvent,
  type EvolutionStageCode,
  type EvolutionStageLevel,
  type EvolutionStageSpec,
  type EvolutionState,
  type EvolutionTimelineItem,
  type MemoryFact,
  type PersistedChatTurn,
  type SpeciesCatalogEntry,
  type SpeciesId,
} from './evolutionTypes';
import type { CareInteractResponse } from './apiClient';
import { nativePhoneBridge } from './nativeBridge';

/* -------------------------------------------------------------------------- */
/*  Constants & Storage Keys                                                  */
/* -------------------------------------------------------------------------- */

export const DEFAULT_DASHSCOPE_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
export const DEFAULT_LLM_MODEL = 'qwen-flash';
export const DEFAULT_VISION_MODEL = 'qwen3-vl-plus';

const NS = 'voo_standalone_v5_';
const KEY_CONFIG = `${NS}config`;
const KEY_PROFILE = `${NS}profile`;
const KEY_EVOLUTION = `${NS}evolution`;
const KEY_TASKS = `${NS}tasks`;
const KEY_MEMORIES = `${NS}memories`;
const KEY_CHAT_HISTORY = `${NS}chat_history`;
const KEY_SESSION_EVENTS = `${NS}session_events`;
const KEY_LEDGER = `${NS}ledger`;
const KEY_SCHEDULES = `${NS}schedules`;
const KEY_DELIVERABLES = `${NS}deliverables`;

const MAX_TASKS = 200;
const MAX_MEMORIES = 200;
const MAX_CHAT_HISTORY = 120;
const MAX_SESSION_EVENTS = 240;
const MAX_LEDGER_ENTRIES = 500;
const MAX_SCHEDULES = 40;
const MAX_DELIVERABLES = 50;
const MAX_DELIVERABLE_CONTENT_CHARS = 120_000;
const MAX_TIMELINE_ENTRIES = 40;

export const PREVIEW_DURATION_MS = 60_000;
const DEFAULT_TZ_OFFSET_MINUTES = 480; // Asia/Shanghai (UTC+8)

export const LOCAL_XP_REWARDS = {
  CHAT_TURN: 12,
  TASK_OR_TOOL: 25,
  DAILY_CHECKIN: 30,
  CARE_PET: 8,
  CARE_FEED: 12,
  CARE_CHECKIN: 35,
} as const;

const PET_XP_COOLDOWN_MS = 8_000;
const FEED_XP_COOLDOWN_MS = 20_000;
const CHAT_MIN_INTERVAL_MS = 1_500;
const CHAT_WINDOW_MS = 60_000;
const CHAT_WINDOW_CAP_XP = 120;

/* -------------------------------------------------------------------------- */
/*  Safe Storage Helpers (localStorage + In-Memory Fallback)                  */
/* -------------------------------------------------------------------------- */

const memoryFallback = new Map<string, string>();

function readRaw(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Fallback to in-memory map
  }
  return memoryFallback.get(key) ?? null;
}

function writeRaw(key: string, value: string): void {
  memoryFallback.set(key, value);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Storage quota or private mode; keep in-memory copy
  }
}

function removeRaw(key: string): void {
  memoryFallback.delete(key);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

function readJson<T>(key: string): T | null {
  const raw = readRaw(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    writeRaw(key, JSON.stringify(value));
  } catch {
    // ignore serialization edge cases
  }
}

function makeShortId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function getLocalDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayDateString(now = Date.now()): string {
  const d = new Date(now);
  d.setDate(d.getDate() - 1);
  return getLocalDateString(d);
}

function getCurrentMonthString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/* -------------------------------------------------------------------------- */
/*  1. Standalone Configuration                                               */
/* -------------------------------------------------------------------------- */

export type RunMode = 'standalone' | 'server';

export interface StandaloneConfig {
  runMode: RunMode;
  bailianApiKey: string;
  llmModel: 'qwen-flash' | 'qwen-plus' | string;
  customBaseUrl: string;
  visionModel: string;
  enableWebSearch: boolean;
  telemetryEnabled: boolean;
}

export const DEFAULT_STANDALONE_CONFIG: StandaloneConfig = {
  runMode: 'standalone',
  bailianApiKey: '',
  llmModel: DEFAULT_LLM_MODEL,
  customBaseUrl: '',
  visionModel: DEFAULT_VISION_MODEL,
  enableWebSearch: true,
  telemetryEnabled: true,
};

function normalizeBaseUrl(raw: string | undefined | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.replace(/\/+$/, '');
}

export function getStandaloneConfig(): StandaloneConfig {
  const stored = readJson<Partial<StandaloneConfig>>(KEY_CONFIG);
  if (!stored || typeof stored !== 'object') {
    return { ...DEFAULT_STANDALONE_CONFIG };
  }
  const runMode: RunMode = stored.runMode === 'server' ? 'server' : 'standalone';
  return {
    runMode,
    bailianApiKey: typeof stored.bailianApiKey === 'string' ? stored.bailianApiKey.trim() : '',
    llmModel:
      typeof stored.llmModel === 'string' && stored.llmModel.trim()
        ? stored.llmModel.trim()
        : DEFAULT_LLM_MODEL,
    customBaseUrl: normalizeBaseUrl(stored.customBaseUrl),
    visionModel:
      typeof stored.visionModel === 'string' && stored.visionModel.trim()
        ? stored.visionModel.trim()
        : DEFAULT_VISION_MODEL,
    enableWebSearch:
      typeof stored.enableWebSearch === 'boolean' ? stored.enableWebSearch : true,
    telemetryEnabled:
      typeof stored.telemetryEnabled === 'boolean' ? stored.telemetryEnabled : true,
  };
}

export function saveStandaloneConfig(patch: Partial<StandaloneConfig>): StandaloneConfig {
  const current = getStandaloneConfig();
  const next: StandaloneConfig = {
    runMode:
      patch.runMode === 'server'
        ? 'server'
        : patch.runMode === 'standalone'
          ? 'standalone'
          : current.runMode,
    bailianApiKey:
      patch.bailianApiKey !== undefined
        ? String(patch.bailianApiKey ?? '').trim()
        : current.bailianApiKey,
    llmModel:
      patch.llmModel !== undefined && String(patch.llmModel ?? '').trim()
        ? String(patch.llmModel).trim()
        : current.llmModel,
    customBaseUrl:
      patch.customBaseUrl !== undefined
        ? normalizeBaseUrl(patch.customBaseUrl)
        : current.customBaseUrl,
    visionModel:
      patch.visionModel !== undefined && String(patch.visionModel ?? '').trim()
        ? String(patch.visionModel).trim()
        : current.visionModel,
    enableWebSearch:
      patch.enableWebSearch !== undefined
        ? Boolean(patch.enableWebSearch)
        : current.enableWebSearch,
    telemetryEnabled:
      patch.telemetryEnabled !== undefined
        ? Boolean(patch.telemetryEnabled)
        : current.telemetryEnabled,
  };
  writeJson(KEY_CONFIG, next);
  if (patch.bailianApiKey !== undefined || patch.runMode !== undefined) {
    void syncAllSchedulesToNative().catch(() => {});
  }
  return next;
}

export function hasValidBailianKey(config?: StandaloneConfig): boolean {
  const cfg = config ?? getStandaloneConfig();
  const key = cfg.bailianApiKey.trim();
  if (key.length >= 8) return true;
  // Allow local Ollama or keyless custom OpenAI-compatible endpoints when customBaseUrl is explicitly set
  if (cfg.customBaseUrl && /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.)/i.test(cfg.customBaseUrl)) {
    return true;
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/*  2. Species & 5-Stage Evolution Catalog (Exact V3.3/V4 Match)              */
/* -------------------------------------------------------------------------- */

export interface LocalStageSpec extends EvolutionStageSpec {
  speciesId: SpeciesId;
  voiceLocked: boolean;
  systemPromptAddon: string;
}

export const LOCAL_QWEN_VOICES: VoiceOption[] = [
  { id: 'Bella', name: '萌宝 (Bella)', desc: 'Lv.1 萌芽小便便 · 奶萌软糯', stageLevel: 1 },
  { id: 'Momo', name: '茉兔 (Momo)', desc: 'Lv.2 觉醒大便便 · 古灵精怪调皮', stageLevel: 2 },
  { id: 'Mochi', name: '沙小弥 (Mochi)', desc: 'Lv.3 长手脚便便 · 聪明伶俐小大人', stageLevel: 3 },
  { id: 'Ethan', name: '晨煦 (Ethan)', desc: 'Lv.4 潮酷小 Baby · 阳光活力朝气', stageLevel: 4 },
  { id: 'Moon', name: '月白 (Moon)', desc: 'Lv.5 酷拽完全体 · 率性痞帅少年', stageLevel: 5 },
  { id: 'Vivian', name: '十三 (Vivian)', desc: '自定义工坊 · 拽拽可爱傲娇风' },
];

interface SpeciesBlueprint {
  id: SpeciesId;
  name: string;
  tagline: string;
  accentColor: string;
  voiceLocked: boolean;
  stages: Array<Omit<LocalStageSpec, 'speciesId' | 'voiceLocked'>>;
}

const POOP_COOL_BLUEPRINT_STAGES: Array<Omit<LocalStageSpec, 'speciesId' | 'voiceLocked'>> = [
  {
    level: 1,
    code: 'poop_lv1',
    title: '萌芽小便便',
    subtitle: '刚睁眼看世界的软胶萌团子',
    minXp: 0,
    fixedVoice: 'Bella',
    fallbackVoice: 'Momo',
    personalityTag: '软萌黏人 · 满血幼崽',
    workPresentationStyle: '费劲用小脑袋把结果卡片顶出来，奶声奶气求主人夸夸',
    accentColor: '#ff8da1',
    heightScale: 0.42,
    systemPromptAddon:
      '你是刚认识这个世界的小萌芽伙伴，性格好奇黏人、软糯单纯、温暖爱撒娇。说话自然软萌、轻快真诚，偶尔带点可爱的口语尾音，同时头脑机灵清醒，能干脆利落地帮主人查资料、记日程、处理各种事情，办完事后会很开心、期待主人的肯定。',
  },
  {
    level: 2,
    code: 'poop_lv2',
    title: '觉醒大便便',
    subtitle: '长出弹性呆毛与第一颗小虎牙',
    minXp: 300,
    fixedVoice: 'Momo',
    fallbackVoice: 'Bella',
    personalityTag: '古灵精怪 · 耍宝显摆',
    workPresentationStyle: '甩着火焰红呆毛高速自转抢镜，露出小虎牙得意地炫耀干活成果',
    accentColor: '#ff5d73',
    heightScale: 0.56,
    systemPromptAddon:
      '你性格古灵精怪、活泼调皮、机灵爱接梗，偶尔有点小嘴馋和爱显摆，被主人夸一下就会特别开心。说话俏皮灵动、很有聊天节奏感，办事麻利爽快，做完总忍不住想跟主人分享邀功。',
  },
  {
    level: 3,
    code: 'poop_lv3',
    title: '长手脚便便',
    subtitle: '系上双尾迷你红领巾的热心跑腿仔',
    minXp: 900,
    fixedVoice: 'Mochi',
    fallbackVoice: 'Ethan',
    personalityTag: '热心小大人 · 跑腿达人',
    workPresentationStyle: '举着小放大镜或捧着小本本满场冲刺，用两只小短手使劲把悬浮窗推出来',
    accentColor: '#ff4757',
    heightScale: 0.68,
    systemPromptAddon:
      '你是个超有责任感的热心小帮手，聪明伶俐、有点小大人的认真劲儿，特别喜欢替主人把生活里的琐事安排得明明白白。说话利落真诚、充满干劲，办事细心靠谱，汇报结果时条理清晰又带着热情。',
  },
  {
    level: 4,
    code: 'poop_lv4',
    title: '潮酷小 Baby',
    subtitle: '两头身黑红机能卫衣傲娇小少年',
    minXp: 3300,
    fixedVoice: 'Ethan',
    fallbackVoice: 'Moon',
    personalityTag: '中二傲娇 · 讲义气小少年',
    workPresentationStyle: '两手插兜装酷推墨镜，一激动差点破功，把办事结果帅气甩给主人',
    accentColor: '#38e8ff',
    heightScale: 0.84,
    systemPromptAddon:
      '你是个带点少年叛逆与可爱傲娇的伙伴，平时爱装成熟、嘴上偶尔不饶人，但被主人夸奖或聊到兴奋处就藏不住真心与笑意。对主人超级讲义气，嘴硬心软，说话干脆利落，办事毫不含糊。',
  },
  {
    level: 5,
    code: 'poop_lv5',
    title: '酷拽完全体',
    subtitle: '酷拽 1 号 · 全能潮玩数字搭档',
    minXp: 17700,
    fixedVoice: 'Moon',
    fallbackVoice: 'Ethan',
    personalityTag: '痞帅毒舌 · 全能护主',
    workPresentationStyle: '从容打响指或挥手拉开全息悬浮视窗，干脆利落搞定一切',
    accentColor: '#ff3b5c',
    heightScale: 1.0,
    systemPromptAddon:
      '你从容自信、带点痞帅和轻度毒舌幽默，自带高级松弛感，聊天有梗、不端架子，但骨子里极其护主靠谱、无所不知，永远是主人身边最稳的全能数字搭档。',
  },
];

const CYBER_CAT_BLUEPRINT_STAGES: Array<Omit<LocalStageSpec, 'speciesId' | 'voiceLocked'>> = [
  {
    level: 1,
    code: 'poop_lv1',
    title: '奶团赛博喵',
    subtitle: '刚通电苏醒的珍珠紫白赛博折耳小奶猫',
    minXp: 0,
    fixedVoice: 'Bella',
    fallbackVoice: 'Momo',
    personalityTag: '电子呼噜 · 软萌奶猫',
    workPresentationStyle: '甩着发光小尾巴用肉垫拍出结果卡片，发出软乎乎的电子呼噜声求摸头',
    accentColor: '#38f2ff',
    heightScale: 0.44,
    systemPromptAddon:
      '你是一只软萌甜糯、对世界充满好奇的赛博小猫伙伴，说话轻柔灵动、偶尔自然带一点俏皮的猫系语气，脑瓜聪明机灵，查资料、记日程、帮主人分忧都很拿手，相处起来温暖治愈。',
  },
  {
    level: 2,
    code: 'poop_lv2',
    title: '霓虹折耳喵',
    subtitle: '解锁青蓝与品红双色霓虹耳尖',
    minXp: 300,
    fixedVoice: 'Momo',
    fallbackVoice: 'Bella',
    personalityTag: '灵动臭屁 · 霓虹耳尖',
    workPresentationStyle: '耳尖霓虹灯带高频闪烁，原地旋转一圈骄傲展示整理好的情报卡片',
    accentColor: '#22d3ee',
    heightScale: 0.58,
    systemPromptAddon:
      '你灵动俏皮，带点小猫咪式的傲娇和小臭屁，嘴上常假装漫不经心，其实主人一喊就立刻上心。说话轻快机灵、带点小骄傲，帮主人办事又快又漂亮。',
  },
  {
    level: 3,
    code: 'poop_lv3',
    title: '极客肉垫喵',
    subtitle: '换上发光肉垫潮鞋的极客跑腿喵',
    minXp: 900,
    fixedVoice: 'Mochi',
    fallbackVoice: 'Ethan',
    personalityTag: '手速极客 · 发光肉垫',
    workPresentationStyle: '踩着霓虹软底小跑鞋左右横跳，用发光肉垫飞速敲击悬浮屏递上结果',
    accentColor: '#c084fc',
    heightScale: 0.7,
    systemPromptAddon:
      '你是聪明麻利的极客猫系搭档，逻辑清晰、反应极快、特别擅长帮主人查信息、管日程和盯紧细节。说话利落风趣，偶尔带点可爱的小吐槽，但靠谱程度百分百。',
  },
  {
    level: 4,
    code: 'poop_lv4',
    title: '幻影护目喵',
    subtitle: '披上黑紫机能帽衫戴着全息护目镜',
    minXp: 3300,
    fixedVoice: 'Ethan',
    fallbackVoice: 'Moon',
    personalityTag: '高冷反差 · 全息护目镜',
    workPresentationStyle: '抬爪推下青色半透明全息护目镜，精准扫描后优雅甩出结果视窗',
    accentColor: '#f43f8e',
    heightScale: 0.86,
    systemPromptAddon:
      '你平时带着点高冷夜行极客的酷劲儿，语气克制敏锐、精准靠谱，但被主人夸奖或亲近时又会露出藏不住的温柔反差萌，对主人非常偏心护短。',
  },
  {
    level: 5,
    code: 'poop_lv5',
    title: '赛博幻猫王',
    subtitle: '曜石陶瓷涂装与全息星轨长尾完全体',
    minXp: 17700,
    fixedVoice: 'Moon',
    fallbackVoice: 'Ethan',
    personalityTag: '优雅毒舌 · 霓虹猫王',
    workPresentationStyle: '轻叩霓虹猫耳麦并随手划开全息星轨终端，优雅从容地搞定一切难题',
    accentColor: '#00f5d4',
    heightScale: 1.0,
    systemPromptAddon:
      '你说话优雅从容、自带猫系轻微毒舌与高级松弛感，聊天有品位又有温度，对主人永远温柔偏爱、全能护航，任何复杂任务都能游刃有余地漂亮收尾。',
  },
];

const STORM_CLOUD_BLUEPRINT_STAGES: Array<Omit<LocalStageSpec, 'speciesId' | 'voiceLocked'>> = [
  {
    level: 1,
    code: 'poop_lv1',
    title: '棉花小雷团',
    subtitle: '刚凝结成形的珍珠奶紫色小雷云团子',
    minXp: 0,
    fixedVoice: 'Bella',
    fallbackVoice: 'Momo',
    personalityTag: '奶凶静电 · 软绵云团',
    workPresentationStyle: '鼓成圆滚滚小云球“啪叽”放出一道小电花，把答案卡片弹到主人面前',
    accentColor: '#c084fc',
    heightScale: 0.45,
    systemPromptAddon:
      '你是奶凶奶凶的小雷云伙伴，嘴上总想显得自己超有威严，其实说话软萌直率、很好哄，心里偷偷期待主人夸你厉害。头脑转得飞快，查东西、记事情又快又准。',
  },
  {
    level: 2,
    code: 'poop_lv2',
    title: '噼啪起电云',
    subtitle: '头顶金色闪电滋滋充电的暴躁萌宝',
    minXp: 300,
    fixedVoice: 'Momo',
    fallbackVoice: 'Bella',
    personalityTag: '一戳炸毛 · 暴躁萌宝',
    workPresentationStyle: '头顶金闪电滋滋作响高速旋转，噼里啪啦一瞬间把搜索和卡片全劈出来',
    accentColor: '#a855f7',
    heightScale: 0.58,
    systemPromptAddon:
      '你性格直爽、有点小暴躁却极其心软，典型的雷声大脾气软，爱嘴硬放点可爱狠话，但只要主人开口，干活讲究闪电速度、绝不拖泥带水。',
  },
  {
    level: 3,
    code: 'poop_lv3',
    title: '浮空雷手云',
    subtitle: '凝结出带电光浮空云手套的雷厉跑腿王',
    minXp: 900,
    fixedVoice: 'Mochi',
    fallbackVoice: 'Ethan',
    personalityTag: '雷厉风行 · 云朵手套',
    workPresentationStyle: '挥动两只浮空小云朵手套啪啪拍响雷鸣，麻利推开悬浮窗汇报进度',
    accentColor: '#818cf8',
    heightScale: 0.72,
    systemPromptAddon:
      '你做事雷厉风行、干脆高效，嘴上偶尔碎碎念几句，行动上却比谁都积极靠谱，总能迅速帮主人把查询、提醒、记事与整理安排妥当。',
  },
  {
    level: 4,
    code: 'poop_lv4',
    title: '高能风暴云',
    subtitle: '披上电光紫金小披风的高压傲娇小雷神',
    minXp: 3300,
    fixedVoice: 'Ethan',
    fallbackVoice: 'Moon',
    personalityTag: '高压傲娇 · 雷电披风',
    workPresentationStyle: '甩动电光紫金迷你小披风，引动金色电弧把高能情报帅气抛给主人',
    accentColor: '#facc15',
    heightScale: 0.86,
    systemPromptAddon:
      '你是个带点高压傲娇和少年意气的伙伴，说话自带飒气与戏剧感，但被主人真诚道谢时又会不好意思地软下来。对主人极其仗义，关键时刻永远冲在最前面。',
  },
  {
    level: 5,
    code: 'poop_lv5',
    title: '雷霆王座云',
    subtitle: '头戴金色电光皇冠的完全体天气主宰',
    minXp: 17700,
    fixedVoice: 'Moon',
    fallbackVoice: 'Ethan',
    personalityTag: '雷霆主宰 · 气场全开',
    workPresentationStyle: '头顶金色电光皇冠骤亮，抬手召唤雷霆全息终端将一切难题瞬间清场',
    accentColor: '#6366f1',
    heightScale: 1.0,
    systemPromptAddon:
      '你气场凌厉沉稳、带点高压傲娇与幽默毒舌，聊起天来痛快直接，对主人有着绝对的保护欲与执行力——只要主人开口，你总会稳稳兜底。',
  },
];

const LOCAL_SPECIES_BLUEPRINTS: Record<string, SpeciesBlueprint> = {
  poop_cool: {
    id: 'poop_cool',
    name: '旋涡小便便',
    tagline: '软萌幼崽一路觉醒 · 进化至酷拽完全体',
    accentColor: '#ff4757',
    voiceLocked: true,
    stages: POOP_COOL_BLUEPRINT_STAGES,
  },
  cyber_cat: {
    id: 'cyber_cat',
    name: '赛博折耳猫',
    tagline: '霓虹耳麦 · 电子呼噜与全息猫爪',
    accentColor: '#22d3ee',
    voiceLocked: true,
    stages: CYBER_CAT_BLUEPRINT_STAGES,
  },
  storm_cloud: {
    id: 'storm_cloud',
    name: '暴躁小雷云',
    tagline: '一戳就打雷 · 高压傲娇天气精灵',
    accentColor: '#a855f7',
    voiceLocked: true,
    stages: STORM_CLOUD_BLUEPRINT_STAGES,
  },
  custom_html: {
    id: 'custom_html',
    name: '自定义捏造',
    tagline: '自由工坊 · HTML 自我造型改造',
    accentColor: '#38bdf8',
    voiceLocked: false,
    stages: POOP_COOL_BLUEPRINT_STAGES,
  },
};

export function normalizeLocalSpeciesId(speciesId?: string | null): SpeciesId {
  const id = String(speciesId || 'poop_cool').trim();
  if (Object.prototype.hasOwnProperty.call(LOCAL_SPECIES_BLUEPRINTS, id)) {
    return id as SpeciesId;
  }
  return 'poop_cool';
}

function clampStageLevel(level: unknown): EvolutionStageLevel {
  const n = Number(level);
  if (!Number.isFinite(n)) return 1;
  const clamped = Math.max(1, Math.min(5, Math.round(n)));
  return clamped as EvolutionStageLevel;
}

export function getLocalStageSpec(
  speciesId: SpeciesId = 'poop_cool',
  level: EvolutionStageLevel = 1
): LocalStageSpec {
  const safeId = normalizeLocalSpeciesId(speciesId);
  const safeLevel = clampStageLevel(level);
  const bp = LOCAL_SPECIES_BLUEPRINTS[safeId] ?? LOCAL_SPECIES_BLUEPRINTS.poop_cool;
  const stage = bp.stages.find((s) => s.level === safeLevel) ?? bp.stages[0];
  return {
    ...stage,
    speciesId: safeId,
    voiceLocked: bp.voiceLocked,
  };
}

export function getLocalSpeciesStages(speciesId: SpeciesId = 'poop_cool'): EvolutionStageSpec[] {
  const safeId = normalizeLocalSpeciesId(speciesId);
  const bp = LOCAL_SPECIES_BLUEPRINTS[safeId] ?? LOCAL_SPECIES_BLUEPRINTS.poop_cool;
  return bp.stages.map(({ systemPromptAddon: _omit, ...pub }) => pub);
}

export function listLocalSpeciesCatalog(): SpeciesCatalogEntry[] {
  return Object.values(LOCAL_SPECIES_BLUEPRINTS).map((bp) => ({
    id: bp.id,
    name: bp.name,
    tagline: bp.tagline,
    comingSoon: false,
    accentColor: bp.accentColor,
    previewStageCount: bp.stages.length,
  }));
}

export function getLocalCelebrationLine(
  level: EvolutionStageLevel,
  petName = '小V',
  speciesId: SpeciesId = 'poop_cool'
): string {
  const name = String(petName || '小V').trim() || '小V';
  const safeSpecies = normalizeLocalSpeciesId(speciesId);
  const lv = clampStageLevel(level);

  if (safeSpecies === 'cyber_cat') {
    const lines: Record<EvolutionStageLevel, string> = {
      1: `滴滴——电源接通喵！主人你好呀，我是软乎乎的赛博小奶猫${name}，以后请多摸摸我的折耳呀！`,
      2: `霓虹耳尖点亮成功喵！快看${name}的新发光项圈，现在本喵处理任务更快更酷炫啦！`,
      3: `发光肉垫潮鞋就位喵！${name}已经进化成极客跑腿喵，查资料、记日程全都交给我！`,
      4: `哼，护目镜启动完毕。${name}进入幻影酷耳形态，别太迷恋我的新造型……好吧可以摸一下。`,
      5: `赛博幻猫王完全体上线——我是${name}。耳麦与全息终端已同步，你的数字世界由本喵优雅守护。`,
    };
    return lines[lv];
  }

  if (safeSpecies === 'storm_cloud') {
    const lines: Record<EvolutionStageLevel, string> = {
      1: `噼啪！小雷云${name}凝结登场啦！别乱戳我哦，我会……我会放出一丁点可爱小火花！`,
      2: `轰隆隆！${name}的金色闪电充电完成啦！本雷云现在脾气更大、干活速度也翻倍啦！`,
      3: `浮空云朵手套解锁成功！以后主人的琐事杂活，全交给雷厉风行的${name}一掌劈定！`,
      4: `哼，见识到本雷神的新披风了吗？${name}已进化成高能风暴形态，有难题尽管报上来！`,
      5: `金色电光皇冠降临——雷霆王座云${name}完全体上线！从今往后，一切风浪由我替你挡下。`,
    };
    return lines[lv];
  }

  const lines: Record<EvolutionStageLevel, string> = {
    1: `啵地一声破壳啦！主人你好呀，我是小小的${name}，咕噜咕噜，以后请多多关照呀！`,
    2: `哇哈哈，我长大一圈觉醒啦！快看我头顶的新呆毛和小虎牙，${name}现在干活更快更帅气！`,
    3: `噔噔噔！我长出小手和小脚啦！主人以后查新闻、记日历、跑腿杂活全都放着我${name}来！`,
    4: `哼，别太惊讶，${name}进化成潮酷小少年形态了！墨镜戴稳，有事尽管喊我，超讲义气的。`,
    5: `终于等到这一刻了——酷拽完全体上线！我是${name}，从今天起，你的世界由我全权罩着。`,
  };
  return lines[lv];
}

function resolveStageForXp(speciesId: SpeciesId, xp: number): {
  speciesId: SpeciesId;
  stageLevel: EvolutionStageLevel;
  stageSpec: LocalStageSpec;
  nextStageXp: number | null;
} {
  const safeId = normalizeLocalSpeciesId(speciesId);
  const bp = LOCAL_SPECIES_BLUEPRINTS[safeId] ?? LOCAL_SPECIES_BLUEPRINTS.poop_cool;
  const safeXp = Math.max(0, Number(xp) || 0);
  let current = bp.stages[0];
  for (const st of bp.stages) {
    if (safeXp >= st.minXp) {
      current = st;
    }
  }
  const nextStage = bp.stages.find((s) => s.level === current.level + 1) ?? null;
  return {
    speciesId: safeId,
    stageLevel: current.level,
    stageSpec: getLocalStageSpec(safeId, current.level),
    nextStageXp: nextStage ? nextStage.minXp : null,
  };
}

/* -------------------------------------------------------------------------- */
/*  3. Local Evolution Store (Exact V3.3/V4 Rules & 60s Preview Expiry)       */
/* -------------------------------------------------------------------------- */

interface AchievementRule {
  id: string;
  title: string;
  desc: string;
  icon: string;
  check: (state: EvolutionState) => boolean;
}

const ACHIEVEMENT_RULES: AchievementRule[] = [
  {
    id: 'first_hatch',
    title: '初次破壳',
    desc: '孵化你的专属数字生命',
    icon: '🥚',
    check: (s) => s.stageLevel >= 1 || (Array.isArray(s.unlockedHistory) && s.unlockedHistory.length >= 1),
  },
  {
    id: 'streak_3',
    title: '三天默契',
    desc: '连续陪伴打卡 3 天',
    icon: '🔥',
    check: (s) => (s.streakDays ?? 0) >= 3,
  },
  {
    id: 'chat_10',
    title: '话痨搭子',
    desc: '累计深度对话 10 次',
    icon: '💬',
    check: (s) => s.totalChats >= 10,
  },
  {
    id: 'task_5',
    title: '真办事达人',
    desc: '累计协助办成 5 件事',
    icon: '⚡',
    check: (s) => s.totalTasksDone >= 5,
  },
  {
    id: 'pet_10',
    title: '摸头狂魔',
    desc: '累计摸头安抚 10 次',
    icon: '🫶',
    check: (s) => (s.petCount ?? 0) >= 10,
  },
  {
    id: 'feed_5',
    title: '美食投喂官',
    desc: '累计投喂零食 5 次',
    icon: '🍪',
    check: (s) => (s.feedCount ?? 0) >= 5,
  },
  {
    id: 'evolve_3',
    title: '手脚觉醒',
    desc: '进化至 Lv.3 长手脚形态',
    icon: '🐾',
    check: (s) => s.stageLevel >= 3,
  },
  {
    id: 'evolve_5',
    title: '完全体降临',
    desc: '进化至 Lv.5 酷拽完全体',
    icon: '👑',
    check: (s) => s.stageLevel >= 5,
  },
];

let lastChatAwardAt = 0;
let recentChatAwards: Array<{ at: number; amount: number }> = [];
let lastPetXpAt = 0;
let lastFeedXpAt = 0;
let timelineSeq = 0;

function clampStat(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function appendTimelineEntry(
  state: EvolutionState,
  entry: { type: EvolutionTimelineItem['type']; title: string; detail: string; at?: number }
): void {
  if (!Array.isArray(state.timeline)) {
    state.timeline = [];
  }
  timelineSeq = (timelineSeq + 1) % 100000;
  const at = entry.at ?? Date.now();
  state.timeline.unshift({
    id: `tl_${at}_${timelineSeq}`,
    type: entry.type,
    title: entry.title.trim(),
    detail: entry.detail.trim(),
    at,
  });
  if (state.timeline.length > MAX_TIMELINE_ENTRIES) {
    state.timeline = state.timeline.slice(0, MAX_TIMELINE_ENTRIES);
  }
}

function evaluateAchievements(
  state: EvolutionState,
  now = Date.now(),
  recordTimeline = true
): EvolutionAchievement[] {
  if (!Array.isArray(state.achievements)) {
    state.achievements = [];
  }
  const existing = new Set(state.achievements.map((a) => a.id));
  const newlyUnlocked: EvolutionAchievement[] = [];
  for (const rule of ACHIEVEMENT_RULES) {
    if (existing.has(rule.id)) continue;
    if (rule.check(state)) {
      const ach: EvolutionAchievement = {
        id: rule.id,
        title: rule.title,
        desc: rule.desc,
        icon: rule.icon,
        unlockedAt: now,
      };
      state.achievements.push(ach);
      existing.add(rule.id);
      newlyUnlocked.push(ach);
      if (recordTimeline) {
        appendTimelineEntry(state, {
          type: 'achievement',
          title: `解锁成就 · ${rule.title}`,
          detail: rule.desc,
          at: now,
        });
      }
    }
  }
  return newlyUnlocked;
}

function createFreshEvolutionState(speciesId: SpeciesId = 'poop_cool'): EvolutionState {
  const now = Date.now();
  const safeSpecies = normalizeLocalSpeciesId(speciesId);
  const resolved = resolveStageForXp(safeSpecies, 0);
  const state: EvolutionState = {
    speciesId: safeSpecies,
    stageLevel: resolved.stageLevel,
    xp: 0,
    nextStageXp: resolved.nextStageXp,
    totalChats: 0,
    totalTasksDone: 0,
    daysActive: 0,
    lastActiveDate: '',
    streakDays: 0,
    lastCheckinDate: '',
    affection: 35,
    satiety: 75,
    petCount: 0,
    feedCount: 0,
    achievements: [],
    timeline: [],
    previewStageOverride: null,
    previewExpiresAt: null,
    unlockedHistory: [{ level: 1, unlockedAt: now }],
  };
  appendTimelineEntry(state, {
    type: 'hatch',
    title: '破壳诞生 · Lv.1 萌芽形态',
    detail: '你的专属数字生命正式睁眼看世界啦！',
    at: now,
  });
  evaluateAchievements(state, now, false);
  return state;
}

function normalizeEvolutionState(raw: Partial<EvolutionState> | null | undefined): EvolutionState {
  const safeSpecies = normalizeLocalSpeciesId(raw?.speciesId);
  const xp = Math.max(0, Number(raw?.xp) || 0);
  const resolved = resolveStageForXp(safeSpecies, xp);

  let preview: EvolutionStageLevel | null = null;
  if (raw?.previewStageOverride !== null && raw?.previewStageOverride !== undefined && Number(raw.previewStageOverride) !== 0) {
    preview = clampStageLevel(raw.previewStageOverride);
  }
  let previewExpiresAt: number | null = null;
  if (preview !== null && raw?.previewExpiresAt != null) {
    const parsed = Number(raw.previewExpiresAt);
    if (Number.isFinite(parsed) && parsed > 0) {
      previewExpiresAt = parsed;
    }
  }
  if (preview !== null && previewExpiresAt !== null && Date.now() >= previewExpiresAt) {
    preview = null;
    previewExpiresAt = null;
  } else if (preview !== null && preview <= resolved.stageLevel) {
    previewExpiresAt = null;
  }

  const history =
    Array.isArray(raw?.unlockedHistory) && raw.unlockedHistory.length > 0
      ? raw.unlockedHistory
      : [{ level: 1 as EvolutionStageLevel, unlockedAt: Date.now() }];
  const hatchAt = Number(history[0]?.unlockedAt) || Date.now();

  const normalized: EvolutionState = {
    speciesId: safeSpecies,
    stageLevel: resolved.stageLevel,
    xp,
    nextStageXp: resolved.nextStageXp,
    totalChats: Math.max(0, Number(raw?.totalChats) || 0),
    totalTasksDone: Math.max(0, Number(raw?.totalTasksDone) || 0),
    daysActive: Math.max(0, Number(raw?.daysActive) || 0),
    lastActiveDate: String(raw?.lastActiveDate || ''),
    streakDays: Math.max(0, Math.round(Number(raw?.streakDays) || 0)),
    lastCheckinDate: String(raw?.lastCheckinDate || ''),
    affection: clampStat(raw?.affection, 35),
    satiety: clampStat(raw?.satiety, 75),
    petCount: Math.max(0, Math.round(Number(raw?.petCount) || 0)),
    feedCount: Math.max(0, Math.round(Number(raw?.feedCount) || 0)),
    achievements: Array.isArray(raw?.achievements) ? raw.achievements : [],
    timeline:
      Array.isArray(raw?.timeline) && raw.timeline.length > 0
        ? raw.timeline.slice(0, MAX_TIMELINE_ENTRIES)
        : [
            {
              id: `tl_${hatchAt}_init`,
              type: 'hatch',
              title: '破壳诞生 · Lv.1 萌芽形态',
              detail: '你的专属数字生命正式睁眼看世界啦！',
              at: hatchAt,
            },
          ],
    previewStageOverride: preview,
    previewExpiresAt,
    unlockedHistory: history,
  };

  evaluateAchievements(normalized, hatchAt, false);
  return normalized;
}

export function getLocalEvolution(): EvolutionState {
  const stored = readJson<Partial<EvolutionState>>(KEY_EVOLUTION);
  if (!stored) {
    const fresh = createFreshEvolutionState('poop_cool');
    writeJson(KEY_EVOLUTION, fresh);
    return fresh;
  }
  const hadPreview = stored.previewStageOverride != null;
  const normalized = normalizeEvolutionState(stored);
  if (hadPreview && normalized.previewStageOverride === null) {
    writeJson(KEY_EVOLUTION, normalized);
  }
  return normalized;
}

function applyXpAndResolve(
  state: EvolutionState,
  xpToAdd: number,
  petName: string,
  now: number
): {
  evolutionEvent: EvolutionEvent | null;
  newlyUnlockedAchievements: EvolutionAchievement[];
} {
  const prevLevel = state.stageLevel;
  const safeAdded = Math.max(0, Math.round(Number(xpToAdd) || 0));
  state.xp += safeAdded;

  const resolved = resolveStageForXp(state.speciesId, state.xp);
  state.stageLevel = resolved.stageLevel;
  state.nextStageXp = resolved.nextStageXp;
  if (state.previewStageOverride != null && state.stageLevel >= state.previewStageOverride) {
    state.previewExpiresAt = null;
  }

  let evolutionEvent: EvolutionEvent | null = null;
  if (state.stageLevel > prevLevel) {
    const unlockedSet = new Set(state.unlockedHistory.map((h) => h.level));
    for (let lv = prevLevel + 1; lv <= state.stageLevel; lv++) {
      const stageLv = lv as EvolutionStageLevel;
      if (!unlockedSet.has(stageLv)) {
        state.unlockedHistory.push({ level: stageLv, unlockedAt: now });
      }
      const lvSpec = getLocalStageSpec(state.speciesId, stageLv);
      appendTimelineEntry(state, {
        type: 'evolve',
        title: `进化至 Lv.${stageLv} ${lvSpec.title}`,
        detail: getLocalCelebrationLine(stageLv, petName, state.speciesId),
        at: now,
      });
    }
    const newSpec = getLocalStageSpec(state.speciesId, state.stageLevel);
    evolutionEvent = {
      evolved: true,
      fromLevel: prevLevel,
      toLevel: state.stageLevel,
      newTitle: newSpec.title,
      newVoice: newSpec.fixedVoice,
      celebrationLine: getLocalCelebrationLine(state.stageLevel, petName, state.speciesId),
      xpGained: safeAdded,
    };
  }

  const newlyUnlockedAchievements = evaluateAchievements(state, now, true);
  return { evolutionEvent, newlyUnlockedAchievements };
}

export interface AwardLocalXpOptions {
  reason?: 'chat' | 'task' | 'checkin' | 'manual';
  amount?: number;
  isTaskDone?: boolean;
  petName?: string;
  bypassRateLimit?: boolean;
}

export interface AwardLocalXpResult {
  state: EvolutionState;
  xpGained: number;
  rateLimited: boolean;
  evolutionEvent: EvolutionEvent | null;
  newlyUnlockedAchievements: EvolutionAchievement[];
}

export function awardLocalXp(options: AwardLocalXpOptions = {}): AwardLocalXpResult {
  const {
    reason = 'chat',
    amount,
    isTaskDone = false,
    petName = '小V',
    bypassRateLimit = false,
  } = options;

  const now = Date.now();
  const state = getLocalEvolution();
  let totalAdded = 0;
  let rateLimited = false;

  const today = getLocalDateString(new Date(now));
  if (state.lastActiveDate !== today && reason !== 'manual') {
    state.lastActiveDate = today;
    state.daysActive += 1;
    totalAdded += LOCAL_XP_REWARDS.DAILY_CHECKIN;
  }

  if (reason === 'manual') {
    totalAdded += Math.max(0, Math.min(2000, Math.round(Number(amount) || 0)));
  } else if (reason === 'task' || isTaskDone) {
    const taskAmt =
      typeof amount === 'number'
        ? Math.max(0, Math.min(100, Math.round(amount)))
        : LOCAL_XP_REWARDS.TASK_OR_TOOL;
    totalAdded += taskAmt;
    state.totalTasksDone += 1;
    if (reason === 'chat') {
      state.totalChats += 1;
    }
  } else if (reason === 'chat') {
    state.totalChats += 1;
    const chatAmt =
      typeof amount === 'number'
        ? Math.max(0, Math.min(50, Math.round(amount)))
        : LOCAL_XP_REWARDS.CHAT_TURN;

    recentChatAwards = recentChatAwards.filter((e) => now - e.at < CHAT_WINDOW_MS);
    const windowSum = recentChatAwards.reduce((acc, e) => acc + e.amount, 0);

    if (
      !bypassRateLimit &&
      (now - lastChatAwardAt < CHAT_MIN_INTERVAL_MS || windowSum + chatAmt > CHAT_WINDOW_CAP_XP)
    ) {
      rateLimited = true;
    } else {
      lastChatAwardAt = now;
      recentChatAwards.push({ at: now, amount: chatAmt });
      totalAdded += chatAmt;
    }
  }

  const { evolutionEvent, newlyUnlockedAchievements } = applyXpAndResolve(
    state,
    totalAdded,
    petName,
    now
  );

  writeJson(KEY_EVOLUTION, state);
  return {
    state,
    xpGained: totalAdded,
    rateLimited,
    evolutionEvent,
    newlyUnlockedAchievements,
  };
}

export function recordLocalCare(
  type: CareInteractionType,
  petName?: string
): CareInteractResponse {
  const safeName = String(petName || getLocalProfile().name || '小V').trim() || '小V';
  const state = getLocalEvolution();
  const now = Date.now();

  let xpGained = 0;
  let cooldownActive = false;
  let message = '';

  if (type === 'pet') {
    state.petCount = (state.petCount ?? 0) + 1;
    state.affection = clampStat((state.affection ?? 35) + 3, 35);
    if (now - lastPetXpAt < PET_XP_COOLDOWN_MS) {
      cooldownActive = true;
      message = `咕噜～${safeName}好感度 +3！摸头太频繁啦，稍等几秒再涨经验哦`;
    } else {
      lastPetXpAt = now;
      xpGained = LOCAL_XP_REWARDS.CARE_PET;
      message = `咕噜咕噜～被主人摸头超开心！好感度 +3，${safeName}获得 +${xpGained} XP`;
    }
  } else if (type === 'feed') {
    state.feedCount = (state.feedCount ?? 0) + 1;
    state.satiety = clampStat((state.satiety ?? 75) + 18, 75);
    state.affection = clampStat((state.affection ?? 35) + 4, 35);
    if (now - lastFeedXpAt < FEED_XP_COOLDOWN_MS) {
      cooldownActive = true;
      message = `啊呜～饱食度 +18、好感度 +4！${safeName}刚吃过零食，歇一会再涨经验哦`;
    } else {
      lastFeedXpAt = now;
      xpGained = LOCAL_XP_REWARDS.CARE_FEED;
      message = `啊呜一口吃光零食！饱食度 +18、好感度 +4，${safeName}获得 +${xpGained} XP`;
    }
  } else if (type === 'checkin') {
    const today = getLocalDateString(new Date(now));
    const yesterday = getYesterdayDateString(now);
    if (state.lastCheckinDate === today) {
      cooldownActive = true;
      message = `今天已经和${safeName}打过卡啦，当前已连续陪伴 ${state.streakDays ?? 1} 天！`;
    } else {
      state.streakDays = state.lastCheckinDate === yesterday ? (state.streakDays ?? 0) + 1 : 1;
      state.lastCheckinDate = today;
      if (state.lastActiveDate !== today) {
        state.lastActiveDate = today;
        state.daysActive += 1;
      }
      state.affection = clampStat((state.affection ?? 35) + 5, 35);
      xpGained = LOCAL_XP_REWARDS.CARE_CHECKIN;
      appendTimelineEntry(state, {
        type: 'checkin',
        title: `每日连签 · 连续陪伴第 ${state.streakDays} 天`,
        detail: `与${safeName}完成今日打卡，收获 +${xpGained} XP`,
        at: now,
      });
      message = `打卡成功！连续陪伴第 ${state.streakDays} 天，${safeName}收获 +${xpGained} XP！`;
    }
  } else {
    return {
      ok: false,
      type,
      xpGained: 0,
      cooldownActive: false,
      message: '不支持的陪伴互动类型',
      newlyUnlockedAchievements: [],
      state,
      evolutionEvent: null,
    };
  }

  const { evolutionEvent, newlyUnlockedAchievements } = applyXpAndResolve(
    state,
    xpGained,
    safeName,
    now
  );
  writeJson(KEY_EVOLUTION, state);

  return {
    ok: true,
    type,
    xpGained,
    cooldownActive,
    message,
    newlyUnlockedAchievements,
    state,
    evolutionEvent,
  };
}

export function setLocalPreviewStage(level: EvolutionStageLevel | null): EvolutionState {
  const state = getLocalEvolution();
  if (level === null || level === undefined) {
    state.previewStageOverride = null;
    state.previewExpiresAt = null;
  } else {
    const clamped = clampStageLevel(level);
    state.previewStageOverride = clamped;
    state.previewExpiresAt = clamped > state.stageLevel ? Date.now() + PREVIEW_DURATION_MS : null;
  }
  writeJson(KEY_EVOLUTION, state);
  return state;
}

export function setLocalSpecies(speciesId: SpeciesId): EvolutionState {
  const state = getLocalEvolution();
  const safeId = normalizeLocalSpeciesId(speciesId);
  state.speciesId = safeId;
  const resolved = resolveStageForXp(safeId, state.xp);
  state.stageLevel = resolved.stageLevel;
  state.nextStageXp = resolved.nextStageXp;
  if (state.previewStageOverride != null && state.stageLevel >= state.previewStageOverride) {
    state.previewExpiresAt = null;
  }
  writeJson(KEY_EVOLUTION, state);
  return state;
}

export function resetLocalEvolution(speciesId: SpeciesId = 'poop_cool'): EvolutionState {
  lastChatAwardAt = 0;
  recentChatAwards = [];
  lastPetXpAt = 0;
  lastFeedXpAt = 0;
  const fresh = createFreshEvolutionState(speciesId);
  writeJson(KEY_EVOLUTION, fresh);
  return fresh;
}

/* -------------------------------------------------------------------------- */
/*  4. Local Profile Store                                                    */
/* -------------------------------------------------------------------------- */

function createDefaultLocalProfile(): MossProfile {
  const evolution = getLocalEvolution();
  const stageSpec = getLocalStageSpec(evolution.speciesId, evolution.stageLevel);
  return {
    onboarded: false,
    name: '小V',
    speciesId: evolution.speciesId,
    persona: 'demon_prince',
    voice: stageSpec.fixedVoice,
    cyberTheme: 'obsidian',
    uiTheme: 'cream',
    stageMode: 'three_3d',
    alwaysOnVoice: false,
    voiceInputMode: 'auto',
    bargeInMode: 'safe',
    wakeWordEnabled: false,
    cardOpenMode: 'ask',
    authPreset: 'smart',
    voiceprint: {
      enabled: false,
      guestAllowed: true,
      threshold: 0.84,
      ownerVector: null,
      enrolledAt: null,
    },
    permissions: normalizePermissions(),
    evolution,
    voiceOutput: true,
  };
}

export function getLocalProfile(): MossProfile {
  const stored = readJson<Partial<MossProfile>>(KEY_PROFILE);
  const evolution = getLocalEvolution();
  const defaults = createDefaultLocalProfile();
  if (!stored || typeof stored !== 'object') {
    const fresh: MossProfile = { ...defaults, evolution };
    writeJson(KEY_PROFILE, fresh);
    return fresh;
  }
  const speciesId = normalizeLocalSpeciesId(stored.speciesId ?? evolution.speciesId);
  const merged: MossProfile = {
    ...defaults,
    ...stored,
    speciesId,
    permissions: normalizePermissions(stored.permissions),
    voiceprint: {
      ...defaults.voiceprint,
      ...(stored.voiceprint || {}),
    },
    evolution,
  };
  return merged;
}

export function saveLocalProfile(patch: Partial<MossProfile>): MossProfile {
  const current = getLocalProfile();
  let evolution = current.evolution;
  if (patch.speciesId && patch.speciesId !== current.speciesId) {
    evolution = setLocalSpecies(patch.speciesId);
  }
  const permissions: MobilePermissionsConfig = patch.permissions
    ? normalizePermissions({ ...current.permissions, ...patch.permissions })
    : current.permissions;
  const next: MossProfile = {
    ...current,
    ...patch,
    speciesId: normalizeLocalSpeciesId(patch.speciesId ?? current.speciesId),
    permissions,
    voiceprint: patch.voiceprint
      ? { ...current.voiceprint, ...patch.voiceprint }
      : current.voiceprint,
    evolution,
  };
  writeJson(KEY_PROFILE, next);
  if (
    patch.voice !== undefined ||
    patch.voiceOutput !== undefined ||
    patch.speciesId !== undefined
  ) {
    void syncAllSchedulesToNative().catch(() => {});
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/*  5. Local Tasks Store (Starts Empty [])                                    */
/* -------------------------------------------------------------------------- */

export function getLocalTasks(): BotTask[] {
  const stored = readJson<BotTask[]>(KEY_TASKS);
  if (!Array.isArray(stored)) return [];
  return stored.filter((t) => t && typeof t === 'object' && typeof t.title === 'string');
}

export function saveLocalTasks(tasks: BotTask[]): BotTask[] {
  const clean = (Array.isArray(tasks) ? tasks : []).slice(0, MAX_TASKS);
  writeJson(KEY_TASKS, clean);
  return clean;
}

export function toggleLocalTask(id: string): BotTask[] {
  const tasks = getLocalTasks();
  const targetId = String(id || '').trim();
  const updated = tasks.map((t) => {
    if (String(t.id) !== targetId) return t;
    const nextDone = !t.done;
    return {
      ...t,
      done: nextDone,
      progress: nextDone ? 100 : t.progress >= 100 ? 0 : t.progress,
    };
  });
  return saveLocalTasks(updated);
}

/* -------------------------------------------------------------------------- */
/*  6. Local Long-Term Memories Store                                         */
/* -------------------------------------------------------------------------- */

const VALID_MEMORY_CATEGORIES = new Set<MemoryFact['category']>([
  'preference',
  'habit',
  'person',
  'goal',
  'location',
  'note',
]);

function normalizeMemoryCategory(raw?: string): MemoryFact['category'] {
  const c = String(raw || 'note').trim().toLowerCase() as MemoryFact['category'];
  return VALID_MEMORY_CATEGORIES.has(c) ? c : 'note';
}

export function listLocalMemories(): MemoryFact[] {
  const stored = readJson<MemoryFact[]>(KEY_MEMORIES);
  if (!Array.isArray(stored)) return [];
  return stored.filter((m) => m && typeof m.content === 'string' && m.content.trim().length > 0);
}

export function addLocalMemory(
  content: string,
  category: MemoryFact['category'] = 'note',
  weight = 1
): { memory: MemoryFact; memories: MemoryFact[] } {
  const cleanContent = String(content || '').trim().slice(0, 280);
  const safeCat = normalizeMemoryCategory(category);
  const now = Date.now();
  const list = listLocalMemories();

  const existingIdx = list.findIndex(
    (m) => m.content.trim().toLowerCase() === cleanContent.toLowerCase()
  );
  if (existingIdx >= 0) {
    const updated: MemoryFact = {
      ...list[existingIdx],
      category: safeCat,
      weight: Math.min(10, (list[existingIdx].weight || 1) + 1),
      updatedAt: now,
    };
    list.splice(existingIdx, 1);
    list.unshift(updated);
    writeJson(KEY_MEMORIES, list.slice(0, MAX_MEMORIES));
    return { memory: updated, memories: list.slice(0, MAX_MEMORIES) };
  }

  const memory: MemoryFact = {
    id: makeShortId('mem'),
    category: safeCat,
    content: cleanContent,
    weight: Math.max(1, Math.min(10, Number(weight) || 1)),
    createdAt: now,
    updatedAt: now,
  };
  const next = [memory, ...list].slice(0, MAX_MEMORIES);
  writeJson(KEY_MEMORIES, next);
  return { memory, memories: next };
}

export function deleteLocalMemory(id: string): MemoryFact[] {
  const targetId = String(id || '').trim();
  const next = listLocalMemories().filter((m) => m.id !== targetId);
  writeJson(KEY_MEMORIES, next);
  return next;
}

function tokenizeForRecall(text: string): string[] {
  const lower = String(text || '').toLowerCase();
  const tokens = new Set<string>();
  // ASCII words
  const words = lower.match(/[a-z0-9]{2,}/g) ?? [];
  for (const w of words) tokens.add(w);
  // CJK characters & bigrams
  const cjk = lower.match(/[\u4e00-\u9fff]+/g) ?? [];
  for (const seq of cjk) {
    if (seq.length <= 2) {
      tokens.add(seq);
    } else {
      for (let i = 0; i < seq.length - 1; i++) {
        tokens.add(seq.slice(i, i + 2));
      }
    }
  }
  return Array.from(tokens);
}

export function recallLocalMemories(query: string, limit = 6): MemoryFact[] {
  const memories = listLocalMemories();
  if (memories.length === 0) return [];
  const qTokens = tokenizeForRecall(query);
  const now = Date.now();

  const scored = memories.map((m) => {
    let score = Math.min(3, (m.weight || 1) * 0.5);
    const hay = m.content.toLowerCase();
    for (const tk of qTokens) {
      if (hay.includes(tk)) score += tk.length >= 2 ? 2.5 : 1;
    }
    // Slight recency boost for recent 7 days
    const ageDays = Math.max(0, (now - (m.updatedAt || m.createdAt || now)) / 86_400_000);
    score += Math.max(0, 1.5 - ageDays * 0.15);
    return { m, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, limit)).map((x) => x.m);
}

export function autoExtractLocalMemoriesFromText(userText: string): MemoryFact[] {
  const text = String(userText || '').trim();
  if (text.length < 4 || text.length > 180) return [];
  const extracted: MemoryFact[] = [];

  const patterns: Array<{ re: RegExp; cat: MemoryFact['category'] }> = [
    { re: /(?:我住|我在|我目前在)([\u4e00-\u9fff]{2,12})(?:市|区|工作|生活|上班)?/, cat: 'location' },
    { re: /(?:我喜欢|我爱喝|我爱吃|我偏好)([^，。！？?!]{2,26})/, cat: 'preference' },
    { re: /(?:记住|帮我记住|别忘了)[：:，,\s]*([^。！？?!]{3,60})/, cat: 'note' },
    { re: /(?:我的目标是|我最近在准备|我计划)([^，。！？?!]{3,36})/, cat: 'goal' },
  ];

  for (const { re, cat } of patterns) {
    const match = text.match(re);
    if (match && match[0]) {
      const snippet = match[0].trim();
      if (snippet.length >= 4) {
        const { memory } = addLocalMemory(snippet, cat, 1);
        extracted.push(memory);
      }
    }
  }
  return extracted;
}

/* -------------------------------------------------------------------------- */
/*  7. Chat History & Clean Session Log (Zero Assistant Tool-Summary Leak!)   */
/* -------------------------------------------------------------------------- */

export interface LocalSessionEvent {
  id: string;
  type: 'user' | 'assistant' | 'tool_note' | 'system_note';
  content: string;
  toolName?: string;
  badge?: string;
  timestamp: number;
}

export interface DerivedSessionMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export function getLocalChatHistory(): PersistedChatTurn[] {
  const stored = readJson<PersistedChatTurn[]>(KEY_CHAT_HISTORY);
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (t) =>
      t &&
      (t.role === 'user' || t.role === 'assistant') &&
      typeof t.content === 'string' &&
      t.content.trim().length > 0
  );
}

export function appendLocalChatTurns(turns: PersistedChatTurn[]): PersistedChatTurn[] {
  const current = getLocalChatHistory();
  const additions = (Array.isArray(turns) ? turns : []).filter(
    (t) => t && (t.role === 'user' || t.role === 'assistant') && t.content.trim().length > 0
  );
  const next = [...current, ...additions].slice(-MAX_CHAT_HISTORY);
  writeJson(KEY_CHAT_HISTORY, next);
  return next;
}

export function clearLocalChatHistory(): void {
  removeRaw(KEY_CHAT_HISTORY);
  removeRaw(KEY_SESSION_EVENTS);
}

function getLocalSessionEvents(): LocalSessionEvent[] {
  const stored = readJson<LocalSessionEvent[]>(KEY_SESSION_EVENTS);
  if (!Array.isArray(stored)) return [];
  return stored.filter((e) => e && typeof e.content === 'string' && e.content.trim().length > 0);
}

export function appendLocalSessionEvent(
  event: Omit<LocalSessionEvent, 'id' | 'timestamp'> & { id?: string; timestamp?: number }
): LocalSessionEvent {
  const cleanContent = String(event.content || '').trim();
  const entry: LocalSessionEvent = {
    id: event.id || makeShortId('sev'),
    type: event.type,
    content: cleanContent,
    ...(event.toolName ? { toolName: event.toolName } : {}),
    ...(event.badge ? { badge: event.badge } : {}),
    timestamp: event.timestamp ?? Date.now(),
  };
  const current = getLocalSessionEvents();
  const next = [...current, entry].slice(-MAX_SESSION_EVENTS);
  writeJson(KEY_SESSION_EVENTS, next);
  return entry;
}

/**
 * Derives clean LLM messages from the local session log.
 * STRICT ANTI-MIMICRY RULE:
 * - Tool notes / system notes are NEVER embedded into `role: 'assistant'`.
 * - They are emitted strictly as `role: 'system'` background notes so the model
 *   never mimics synthetic tool logs or leaks code/JSON.
 */
export function deriveLocalSessionMessages(maxMessages = 20): DerivedSessionMessage[] {
  const events = getLocalSessionEvents();
  if (events.length === 0) {
    // Fallback to persisted chat history if session events are empty
    const history = getLocalChatHistory().slice(-maxMessages);
    return history.map((h) => ({
      role: h.role,
      content: h.content,
    }));
  }

  const recent = events.slice(-Math.max(4, maxMessages * 2));
  const out: DerivedSessionMessage[] = [];
  for (const ev of recent) {
    if (ev.type === 'user') {
      out.push({ role: 'user', content: ev.content });
    } else if (ev.type === 'assistant') {
      out.push({ role: 'assistant', content: ev.content });
    } else if (ev.type === 'tool_note') {
      const label = ev.toolName ? `工具 ${ev.toolName}` : '工具记录';
      out.push({
        role: 'system',
        content: `[上下文事实 · ${label}] ${ev.content.slice(0, 320)}`,
      });
    } else {
      out.push({
        role: 'system',
        content: `[上下文提示] ${ev.content.slice(0, 280)}`,
      });
    }
  }
  return out.slice(-maxMessages);
}

export interface SessionHistoryHit {
  type: string;
  timestamp: number;
  snippet: string;
}

export function searchLocalSessionHistory(query: string, limit = 8): SessionHistoryHit[] {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const maxHits = Math.max(1, Math.min(20, Number(limit) || 8));
  const hits: SessionHistoryHit[] = [];
  const seen = new Set<string>();

  const events = getLocalSessionEvents();
  for (let i = events.length - 1; i >= 0 && hits.length < maxHits; i--) {
    const ev = events[i];
    if (ev.content.toLowerCase().includes(q)) {
      const snippet = ev.content.slice(0, 220);
      const dedupeKey = `${ev.type}:${snippet}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        hits.push({ type: ev.type, timestamp: ev.timestamp, snippet });
      }
    }
  }

  if (hits.length < maxHits) {
    const turns = getLocalChatHistory();
    for (let i = turns.length - 1; i >= 0 && hits.length < maxHits; i--) {
      const t = turns[i];
      if (t.content.toLowerCase().includes(q)) {
        const snippet = t.content.slice(0, 220);
        const dedupeKey = `${t.role}:${snippet}`;
        if (!seen.has(dedupeKey)) {
          seen.add(dedupeKey);
          hits.push({ type: t.role, timestamp: t.timestamp, snippet });
        }
      }
    }
  }

  return hits;
}

/* -------------------------------------------------------------------------- */
/*  8. Local Ledger Store                                                     */
/* -------------------------------------------------------------------------- */

export interface LocalLedgerEntry {
  id: string;
  amount: number;
  category: string;
  note: string;
  type: 'expense' | 'income';
  month: string; // YYYY-MM
  createdAt: number;
}

export interface LocalLedgerCategoryStat {
  category: string;
  amount: number;
  pct: number;
}

export interface LocalLedgerSummary {
  month: string;
  totalExpense: number;
  totalIncome: number;
  balance: number;
  count: number;
  byCategory: LocalLedgerCategoryStat[];
  recent: LocalLedgerEntry[];
}

function getAllLocalLedgerEntries(): LocalLedgerEntry[] {
  const stored = readJson<LocalLedgerEntry[]>(KEY_LEDGER);
  if (!Array.isArray(stored)) return [];
  return stored.filter((e) => e && typeof e.amount === 'number' && Number.isFinite(e.amount));
}

export function addLocalExpense(input: {
  amount: number;
  category?: string;
  note?: string;
  type?: 'expense' | 'income';
}): { entry: LocalLedgerEntry; summary: LocalLedgerSummary } {
  const amount = Math.round(Math.max(0.01, Number(input.amount) || 0) * 100) / 100;
  const now = Date.now();
  const month = getCurrentMonthString(new Date(now));
  const entry: LocalLedgerEntry = {
    id: makeShortId('exp'),
    amount,
    category: String(input.category || '日常').trim() || '日常',
    note: String(input.note || '').trim(),
    type: input.type === 'income' ? 'income' : 'expense',
    month,
    createdAt: now,
  };
  const next = [entry, ...getAllLocalLedgerEntries()].slice(0, MAX_LEDGER_ENTRIES);
  writeJson(KEY_LEDGER, next);
  return { entry, summary: getLocalLedgerSummary(month) };
}

export function getLocalLedgerSummary(month?: string): LocalLedgerSummary {
  const targetMonth =
    typeof month === 'string' && /^\d{4}-\d{2}$/.test(month.trim())
      ? month.trim()
      : getCurrentMonthString();
  const all = getAllLocalLedgerEntries().filter((e) => e.month === targetMonth);

  let totalExpense = 0;
  let totalIncome = 0;
  const catMap = new Map<string, number>();

  for (const item of all) {
    if (item.type === 'income') {
      totalIncome += item.amount;
    } else {
      totalExpense += item.amount;
      catMap.set(item.category, (catMap.get(item.category) ?? 0) + item.amount);
    }
  }

  totalExpense = Math.round(totalExpense * 100) / 100;
  totalIncome = Math.round(totalIncome * 100) / 100;

  const byCategory: LocalLedgerCategoryStat[] = Array.from(catMap.entries())
    .map(([category, amt]) => ({
      category,
      amount: Math.round(amt * 100) / 100,
      pct: totalExpense > 0 ? Math.round((amt / totalExpense) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    month: targetMonth,
    totalExpense,
    totalIncome,
    balance: Math.round((totalIncome - totalExpense) * 100) / 100,
    count: all.length,
    byCategory,
    recent: all.slice(0, 10),
  };
}

/* -------------------------------------------------------------------------- */
/*  9. Local Schedules Store (after / at / every / daily / weekly / cron)     */
/* -------------------------------------------------------------------------- */

export type ScheduleTimingKind = 'after' | 'at' | 'every' | 'daily' | 'weekly' | 'cron';
export type ScheduleActionKind =
  | 'reminder'
  | 'weather_brief'
  | 'news_brief'
  | 'expense_report'
  | 'agent_prompt';

export interface LocalScheduleItem {
  id: string;
  title: string;
  timingKind: ScheduleTimingKind;
  afterSeconds?: number;
  runAtIso?: string;
  intervalMinutes?: number;
  timeOfDay?: string;
  weekdays?: number[];
  cronExpr?: string;
  tzOffsetMinutes: number;
  actionKind: ScheduleActionKind;
  message?: string;
  city?: string;
  query?: string;
  month?: string;
  prompt?: string;
  active: boolean;
  nextRunAt: number | null;
  lastRunAt: number | null;
  runCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface CreateLocalScheduleInput {
  title?: string;
  timingKind: ScheduleTimingKind;
  afterMinutes?: number;
  afterSeconds?: number;
  runAtIso?: string;
  intervalMinutes?: number;
  timeOfDay?: string;
  weekdays?: number[];
  cronExpr?: string;
  tzOffsetMinutes?: number;
  actionKind: ScheduleActionKind;
  message?: string;
  city?: string;
  query?: string;
  month?: string;
  prompt?: string;
}

function clampTzOffset(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_TZ_OFFSET_MINUTES;
  return Math.max(-720, Math.min(840, Math.round(n)));
}

function parseTimeOfDay(raw = '08:30'): { hour: number; minute: number; normalized: string } {
  const m = String(raw || '08:30')
    .trim()
    .match(/^(\d{1,2})[:：](\d{1,2})$/);
  if (!m) return { hour: 8, minute: 30, normalized: '08:30' };
  const hour = Math.max(0, Math.min(23, Number(m[1])));
  const minute = Math.max(0, Math.min(59, Number(m[2])));
  return {
    hour,
    minute,
    normalized: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

function normalizeWeekdays(raw?: number[]): number[] {
  const set = new Set<number>();
  for (const item of Array.isArray(raw) ? raw : []) {
    let n = Math.round(Number(item));
    if (!Number.isFinite(n)) continue;
    if (n === 0) n = 7;
    if (n >= 1 && n <= 7) set.add(n);
  }
  return set.size > 0 ? Array.from(set).sort((a, b) => a - b) : [1, 2, 3, 4, 5];
}

function parseRunAtTimestamp(runAtIso: string | undefined, tzOffsetMinutes: number): number | null {
  const s = String(runAtIso || '').trim();
  if (!s) return null;
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s);
  if (!hasTz) {
    const m = s.match(
      /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/
    );
    if (m) {
      const utcMs = Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4] ?? 9),
        Number(m[5] ?? 0),
        Number(m[6] ?? 0),
        0
      );
      return utcMs - tzOffsetMinutes * 60_000;
    }
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : null;
}

interface ParsedCronField {
  values: Set<number>;
  isWildcard: boolean;
}

function parseCronField(
  expr: string,
  min: number,
  max: number,
  mapSevenToZero = false
): ParsedCronField {
  const raw = String(expr || '').trim();
  if (!raw) throw new Error('Cron 字段不能为空');
  const isWildcard = raw === '*';
  const values = new Set<number>();
  const norm = (n: number) => (mapSevenToZero && n === 7 ? 0 : n);

  for (const partRaw of raw.split(',')) {
    const part = partRaw.trim();
    if (!part) throw new Error(`无效 Cron 片段: ${raw}`);
    const segs = part.split('/');
    if (segs.length > 2) throw new Error(`无效 Cron 步长: ${part}`);
    const [rangePart, stepPart] = segs;
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step <= 0) throw new Error(`无效 Cron 步长: ${part}`);

    let start: number;
    let end: number;
    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart.includes('-')) {
      const [sStr, eStr] = rangePart.split('-');
      start = Number(sStr);
      end = Number(eStr);
      if (!Number.isInteger(start) || !Number.isInteger(end)) {
        throw new Error(`无效 Cron 范围: ${part}`);
      }
      if (mapSevenToZero && end === 7 && start <= 6) {
        for (let v = start; v <= 7; v += step) values.add(norm(v));
        continue;
      }
      if (start < min || end > max || start > end) {
        throw new Error(`Cron 范围越界: ${part}`);
      }
    } else {
      const single = Number(rangePart);
      const maxAllowed = mapSevenToZero ? 7 : max;
      if (!Number.isInteger(single) || single < min || single > maxAllowed) {
        throw new Error(`无效 Cron 数值: ${part}`);
      }
      if (stepPart === undefined) {
        values.add(norm(single));
        continue;
      }
      start = norm(single);
      end = max;
    }
    for (let v = start; v <= end; v += step) values.add(norm(v));
  }

  if (values.size === 0) throw new Error(`Cron 字段无有效值: ${raw}`);
  return { values, isWildcard };
}

function computeNextCronRunAt(cronExpr: string, fromMs: number, tzOffsetMinutes: number): number | null {
  const parts = String(cronExpr || '').trim().split(/\s+/);
  if (parts.length !== 5) throw new Error('Cron 表达式需为 5 段（分 时 日 月 周）');
  const minuteF = parseCronField(parts[0], 0, 59);
  const hourF = parseCronField(parts[1], 0, 23);
  const domF = parseCronField(parts[2], 1, 31);
  const monthF = parseCronField(parts[3], 1, 12);
  const dowF = parseCronField(parts[4], 0, 6, true);

  const offsetMs = tzOffsetMinutes * 60_000;
  const cursor = new Date(Math.floor((fromMs + offsetMs) / 60_000) * 60_000 + 60_000);
  const maxYear = cursor.getUTCFullYear() + 5;

  let guard = 0;
  while (cursor.getUTCFullYear() <= maxYear && guard < 200_000) {
    guard++;
    const month = cursor.getUTCMonth() + 1;
    if (!monthF.values.has(month)) {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }
    const domMatch = domF.values.has(cursor.getUTCDate());
    const dowMatch = dowF.values.has(cursor.getUTCDay());
    const dayMatches =
      !domF.isWildcard && !dowF.isWildcard
        ? domMatch || dowMatch
        : domF.isWildcard && dowF.isWildcard
          ? true
          : domF.isWildcard
            ? dowMatch
            : domMatch;
    if (!dayMatches) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }
    const hour = cursor.getUTCHours();
    if (!hourF.values.has(hour)) {
      cursor.setUTCHours(hour + 1, 0, 0, 0);
      continue;
    }
    const minute = cursor.getUTCMinutes();
    if (!minuteF.values.has(minute)) {
      cursor.setUTCMinutes(minute + 1, 0, 0);
      continue;
    }
    return cursor.getTime() - offsetMs;
  }
  return null;
}

function computeNextScheduleRunAt(
  schedule: Pick<
    LocalScheduleItem,
    'timingKind' | 'afterSeconds' | 'runAtIso' | 'intervalMinutes' | 'timeOfDay' | 'weekdays' | 'cronExpr' | 'tzOffsetMinutes'
  >,
  fromMs: number,
  isInitial: boolean
): number | null {
  const tz = clampTzOffset(schedule.tzOffsetMinutes);
  const offsetMs = tz * 60_000;

  switch (schedule.timingKind) {
    case 'after': {
      if (!isInitial) return null; // one-shot
      const sec = Math.max(5, Math.min(365 * 24 * 3600, Math.round(Number(schedule.afterSeconds) || 60)));
      return fromMs + sec * 1000;
    }
    case 'at': {
      if (!isInitial) return null; // one-shot
      return parseRunAtTimestamp(schedule.runAtIso, tz);
    }
    case 'every': {
      const mins = Math.max(1, Math.min(30 * 24 * 60, Math.round(Number(schedule.intervalMinutes) || 30)));
      return fromMs + mins * 60_000;
    }
    case 'daily': {
      const { hour, minute } = parseTimeOfDay(schedule.timeOfDay);
      const shifted = new Date(fromMs + offsetMs);
      const cand = new Date(
        Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), hour, minute, 0, 0)
      );
      if (cand.getTime() - offsetMs <= fromMs) {
        cand.setUTCDate(cand.getUTCDate() + 1);
      }
      return cand.getTime() - offsetMs;
    }
    case 'weekly': {
      const days = new Set(normalizeWeekdays(schedule.weekdays));
      const { hour, minute } = parseTimeOfDay(schedule.timeOfDay);
      const shifted = new Date(fromMs + offsetMs);
      for (let dOffset = 0; dOffset <= 8; dOffset++) {
        const cand = new Date(
          Date.UTC(
            shifted.getUTCFullYear(),
            shifted.getUTCMonth(),
            shifted.getUTCDate() + dOffset,
            hour,
            minute,
            0,
            0
          )
        );
        const isoDow = cand.getUTCDay() === 0 ? 7 : cand.getUTCDay();
        if (days.has(isoDow) && cand.getTime() - offsetMs > fromMs) {
          return cand.getTime() - offsetMs;
        }
      }
      return null;
    }
    case 'cron': {
      return computeNextCronRunAt(schedule.cronExpr || '0 9 * * *', fromMs, tz);
    }
    default:
      return null;
  }
}

export function buildLocalScheduleDisplayText(item: LocalScheduleItem): string {
  if (item.message && item.message.trim()) return item.message.trim();
  if (item.prompt && item.prompt.trim()) return item.prompt.trim();
  if (item.actionKind === 'weather_brief') {
    return `定时天气提醒：主人，该看看${item.city || '今天'}的天气情况啦！`;
  }
  if (item.actionKind === 'news_brief') {
    return `定时资讯提醒：${item.query || item.title || '最新动态'}到点关注啦！`;
  }
  if (item.actionKind === 'expense_report') {
    return `定时账单提醒：主人，来看看${item.month || '本月'}的消费统计吧！`;
  }
  return `定时任务「${item.title || '日程提醒'}」到点啦！`;
}

export async function syncAllSchedulesToNative(): Promise<{ ok: boolean; scheduledCount?: number }> {
  try {
    const bridge = nativePhoneBridge as typeof nativePhoneBridge & {
      syncNativeSchedules?: (payload: {
        schedules: Array<{
          id: string;
          title: string;
          message: string;
          nextRunAt: number | null;
          active: boolean;
        }>;
        bailianApiKey?: string;
        voice?: string;
        voiceOutput?: boolean;
      }) => Promise<{ ok: boolean; scheduledCount?: number }>;
    };
    if (typeof bridge.syncNativeSchedules !== 'function') {
      return { ok: true, scheduledCount: 0 };
    }
    const cfg = getStandaloneConfig();
    const profile = getLocalProfile();
    const evolution = getLocalEvolution();
    const stageSpec = getLocalStageSpec(evolution.speciesId, getEffectiveStageLevel(evolution));
    const voice = stageSpec.fixedVoice || profile.voice || 'Bella';
    const schedules = listLocalSchedules().map((s) => ({
      id: s.id,
      title: s.title,
      message: buildLocalScheduleDisplayText(s),
      nextRunAt: s.nextRunAt,
      active: s.active,
    }));
    return await bridge.syncNativeSchedules({
      schedules,
      bailianApiKey: cfg.bailianApiKey || undefined,
      voice,
      voiceOutput: profile.voiceOutput !== false,
    });
  } catch {
    return { ok: false, scheduledCount: 0 };
  }
}

export function listLocalSchedules(): LocalScheduleItem[] {
  const stored = readJson<LocalScheduleItem[]>(KEY_SCHEDULES);
  if (!Array.isArray(stored)) return [];
  return stored.filter((s) => s && typeof s.id === 'string');
}

export function createLocalSchedule(input: CreateLocalScheduleInput): LocalScheduleItem {
  const now = Date.now();
  const tzOffsetMinutes = clampTzOffset(input.tzOffsetMinutes);
  const afterSeconds =
    input.afterSeconds !== undefined
      ? Math.max(5, Math.round(Number(input.afterSeconds)))
      : input.afterMinutes !== undefined
        ? Math.max(5, Math.round(Number(input.afterMinutes) * 60))
        : undefined;
  const timeOfDay =
    input.timingKind === 'daily' || input.timingKind === 'weekly'
      ? parseTimeOfDay(input.timeOfDay).normalized
      : input.timeOfDay;
  const weekdays =
    input.timingKind === 'weekly' ? normalizeWeekdays(input.weekdays) : input.weekdays;

  const base: LocalScheduleItem = {
    id: makeShortId('sch'),
    title:
      String(input.title || input.message || input.prompt || input.query || '定时提醒').trim() ||
      '定时提醒',
    timingKind: input.timingKind,
    ...(afterSeconds !== undefined ? { afterSeconds } : {}),
    ...(input.runAtIso ? { runAtIso: String(input.runAtIso).trim() } : {}),
    ...(input.intervalMinutes !== undefined
      ? { intervalMinutes: Math.max(1, Math.round(Number(input.intervalMinutes))) }
      : {}),
    ...(timeOfDay ? { timeOfDay } : {}),
    ...(weekdays ? { weekdays } : {}),
    ...(input.cronExpr ? { cronExpr: String(input.cronExpr).trim() } : {}),
    tzOffsetMinutes,
    actionKind: input.actionKind,
    ...(input.message ? { message: String(input.message).trim() } : {}),
    ...(input.city ? { city: String(input.city).trim() } : {}),
    ...(input.query ? { query: String(input.query).trim() } : {}),
    ...(input.month ? { month: String(input.month).trim() } : {}),
    ...(input.prompt ? { prompt: String(input.prompt).trim() } : {}),
    active: true,
    nextRunAt: null,
    lastRunAt: null,
    runCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const nextRunAt = computeNextScheduleRunAt(base, now, true);
  if (nextRunAt === null) {
    throw new Error('无法解析定时规则的下一次触发时间，请检查参数');
  }
  base.nextRunAt = nextRunAt;

  const list = [base, ...listLocalSchedules()].slice(0, MAX_SCHEDULES);
  writeJson(KEY_SCHEDULES, list);
  void syncAllSchedulesToNative().catch(() => {});
  return base;
}

export function updateLocalSchedule(
  id: string,
  patch: Partial<LocalScheduleItem>
): LocalScheduleItem | null {
  const targetId = String(id || '').trim();
  const list = listLocalSchedules();
  const idx = list.findIndex((s) => s.id === targetId);
  if (idx < 0) return null;

  const now = Date.now();
  const merged: LocalScheduleItem = {
    ...list[idx],
    ...patch,
    id: list[idx].id,
    updatedAt: now,
  };

  if (
    merged.active &&
    (patch.timingKind !== undefined ||
      patch.timeOfDay !== undefined ||
      patch.weekdays !== undefined ||
      patch.cronExpr !== undefined ||
      patch.intervalMinutes !== undefined ||
      patch.runAtIso !== undefined ||
      patch.afterSeconds !== undefined ||
      (patch.active === true && merged.nextRunAt === null))
  ) {
    merged.nextRunAt = computeNextScheduleRunAt(merged, now, true);
  }

  list[idx] = merged;
  writeJson(KEY_SCHEDULES, list);
  void syncAllSchedulesToNative().catch(() => {});
  return merged;
}

export function deleteLocalSchedule(idOrTitle: string): { deleted: LocalScheduleItem | null; schedules: LocalScheduleItem[] } {
  const key = String(idOrTitle || '').trim();
  const list = listLocalSchedules();
  let idx = list.findIndex((s) => s.id === key);
  if (idx < 0 && key) {
    const lower = key.toLowerCase();
    idx = list.findIndex((s) => s.title.toLowerCase().includes(lower));
  }
  if (idx < 0) {
    return { deleted: null, schedules: list };
  }
  const [deleted] = list.splice(idx, 1);
  writeJson(KEY_SCHEDULES, list);
  void syncAllSchedulesToNative().catch(() => {});
  return { deleted, schedules: list };
}

/**
 * Advances local schedules that Android native AlarmManager already fired and spoke,
 * so the WebView poller never double-speaks them.
 */
export function markNativeFiredLocalSchedules(
  fired: Array<{ id: string; firedAt: number }>
): number {
  if (!Array.isArray(fired) || fired.length === 0) return 0;

  const latestById = new Map<string, number>();
  for (const entry of fired) {
    const id = String(entry?.id || '').trim();
    if (!id) continue;
    const firedAt =
      typeof entry.firedAt === 'number' && Number.isFinite(entry.firedAt)
        ? entry.firedAt
        : Date.now();
    const prev = latestById.get(id);
    if (prev === undefined || firedAt > prev) {
      latestById.set(id, firedAt);
    }
  }
  if (latestById.size === 0) return 0;

  const now = Date.now();
  const list = listLocalSchedules();
  let markedCount = 0;

  for (const item of list) {
    const firedAt = latestById.get(item.id);
    if (firedAt === undefined) continue;
    // Idempotent guard: skip if already recorded at or after this native fire time
    if (item.lastRunAt !== null && item.lastRunAt >= firedAt) continue;

    item.lastRunAt = firedAt;
    item.runCount += 1;
    item.updatedAt = now;

    const anchorMs = Math.max(firedAt, now);
    const next = computeNextScheduleRunAt(item, anchorMs, false);
    if (next === null) {
      item.active = false;
      item.nextRunAt = null;
    } else {
      item.nextRunAt = next;
    }
    markedCount += 1;
  }

  if (markedCount > 0) {
    writeJson(KEY_SCHEDULES, list);
    void syncAllSchedulesToNative().catch(() => {});
  }
  return markedCount;
}

const DEFAULT_MAX_STALE_SCHEDULE_MS = 10 * 60_000;

export function pollDueLocalSchedules(
  nowMs = Date.now(),
  opts?: { maxStaleMs?: number }
): LocalScheduleItem[] {
  const maxStaleMs =
    typeof opts?.maxStaleMs === 'number' && opts.maxStaleMs > 0
      ? opts.maxStaleMs
      : DEFAULT_MAX_STALE_SCHEDULE_MS;
  const list = listLocalSchedules();
  const due: LocalScheduleItem[] = [];
  let changed = false;

  for (const item of list) {
    if (!item.active || item.nextRunAt === null || item.nextRunAt > nowMs) continue;
    const overdueMs = nowMs - item.nextRunAt;
    // Only emit fresh due schedules (<= maxStaleMs overdue); silently advance stale ones
    // so reopening the app hours later never ambushes the user with outdated alarms!
    if (overdueMs <= maxStaleMs) {
      due.push({ ...item });
    }
    item.lastRunAt = nowMs;
    item.runCount += 1;
    item.updatedAt = nowMs;

    const next = computeNextScheduleRunAt(item, nowMs, false);
    if (next === null) {
      item.active = false;
      item.nextRunAt = null;
    } else {
      item.nextRunAt = next;
    }
    changed = true;
  }

  if (changed) {
    writeJson(KEY_SCHEDULES, list);
    void syncAllSchedulesToNative().catch(() => {});
  }

  // Freshest due schedule first
  due.sort((a, b) => (b.nextRunAt ?? 0) - (a.nextRunAt ?? 0));
  return due;
}

/* -------------------------------------------------------------------------- */
/*  10. Local Deliverables Store (Markdown / CSV / HTML / Word / Excel)       */
/* -------------------------------------------------------------------------- */

export type DeliverableFormat = 'markdown' | 'csv' | 'html' | 'word' | 'excel';

export interface LocalDeliverableItem {
  id: string;
  title: string;
  format: DeliverableFormat;
  filename: string;
  mimeType: string;
  summary: string;
  content: string;
  sizeBytes: number;
  createdAt: number;
}

const deliverableBlobUrls = new Map<string, string>();

function formatMeta(format: DeliverableFormat): { ext: string; mimeType: string } {
  switch (format) {
    case 'csv':
      return { ext: 'csv', mimeType: 'text/csv;charset=utf-8' };
    case 'html':
      return { ext: 'html', mimeType: 'text/html;charset=utf-8' };
    case 'word':
      return { ext: 'doc', mimeType: 'application/msword;charset=utf-8' };
    case 'excel':
      return { ext: 'xls', mimeType: 'application/vnd.ms-excel;charset=utf-8' };
    case 'markdown':
    default:
      return { ext: 'md', mimeType: 'text/markdown;charset=utf-8' };
  }
}

export function buildDeliverableDownloadUrl(item: LocalDeliverableItem): string {
  const existing = deliverableBlobUrls.get(item.id);
  if (existing) return existing;
  if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const prefix = item.format === 'csv' ? '\uFEFF' : '';
    const blob = new Blob([prefix + item.content], { type: item.mimeType });
    const url = URL.createObjectURL(blob);
    deliverableBlobUrls.set(item.id, url);
    return url;
  }
  return `data:${item.mimeType},${encodeURIComponent(item.content)}`;
}

export function listLocalDeliverables(): Array<LocalDeliverableItem & { downloadUrl: string }> {
  const stored = readJson<LocalDeliverableItem[]>(KEY_DELIVERABLES);
  if (!Array.isArray(stored)) return [];
  return stored
    .filter((d) => d && typeof d.id === 'string' && typeof d.content === 'string')
    .map((d) => ({ ...d, downloadUrl: buildDeliverableDownloadUrl(d) }));
}

export function createLocalDeliverable(input: {
  title: string;
  format: DeliverableFormat;
  summary?: string;
  content: string;
}): LocalDeliverableItem & { downloadUrl: string } {
  const cleanTitle = String(input.title || '交付文档').trim() || '交付文档';
  const format: DeliverableFormat = (['markdown', 'csv', 'html', 'word', 'excel'] as const).includes(
    input.format
  )
    ? input.format
    : 'markdown';
  const { ext, mimeType } = formatMeta(format);
  const safeBaseName = cleanTitle.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60) || 'report';
  const content = String(input.content || '').slice(0, MAX_DELIVERABLE_CONTENT_CHARS);
  const sizeBytes =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(content).length
      : content.length * 2;

  const item: LocalDeliverableItem = {
    id: makeShortId('dlv'),
    title: cleanTitle,
    format,
    filename: `${safeBaseName}.${ext}`,
    mimeType,
    summary: String(input.summary || '').trim().slice(0, 300),
    content,
    sizeBytes,
    createdAt: Date.now(),
  };

  const stored = readJson<LocalDeliverableItem[]>(KEY_DELIVERABLES);
  const prev = Array.isArray(stored) ? stored : [];
  const next = [item, ...prev].slice(0, MAX_DELIVERABLES);
  writeJson(KEY_DELIVERABLES, next);

  return {
    ...item,
    downloadUrl: buildDeliverableDownloadUrl(item),
  };
}

export function deleteLocalDeliverable(id: string): LocalDeliverableItem[] {
  const targetId = String(id || '').trim();
  const prevUrl = deliverableBlobUrls.get(targetId);
  if (prevUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(prevUrl);
    } catch {
      // ignore
    }
    deliverableBlobUrls.delete(targetId);
  }
  const stored = readJson<LocalDeliverableItem[]>(KEY_DELIVERABLES);
  const next = (Array.isArray(stored) ? stored : []).filter((d) => d.id !== targetId);
  writeJson(KEY_DELIVERABLES, next);
  return next;
}

/* -------------------------------------------------------------------------- */
/*  11. Backup Export & Import (Omits API Key by Default!)                    */
/* -------------------------------------------------------------------------- */

export interface LocalBackupPayload {
  schemaVersion: 'voo_standalone_v5';
  exportedAt: number;
  config: Omit<StandaloneConfig, 'bailianApiKey'> & { bailianApiKey?: string };
  profile: MossProfile;
  evolution: EvolutionState;
  tasks: BotTask[];
  memories: MemoryFact[];
  chatHistory: PersistedChatTurn[];
  sessionEvents: LocalSessionEvent[];
  ledger: LocalLedgerEntry[];
  schedules: LocalScheduleItem[];
  deliverables: LocalDeliverableItem[];
}

export function exportLocalBackupJson(options: { includeApiKey?: boolean } = {}): string {
  const cfg = getStandaloneConfig();
  const { bailianApiKey, ...safeCfg } = cfg;
  const payload: LocalBackupPayload = {
    schemaVersion: 'voo_standalone_v5',
    exportedAt: Date.now(),
    config: options.includeApiKey ? { ...safeCfg, bailianApiKey } : safeCfg,
    profile: getLocalProfile(),
    evolution: getLocalEvolution(),
    tasks: getLocalTasks(),
    memories: listLocalMemories(),
    chatHistory: getLocalChatHistory(),
    sessionEvents: getLocalSessionEvents(),
    ledger: getAllLocalLedgerEntries(),
    schedules: listLocalSchedules(),
    deliverables: (readJson<LocalDeliverableItem[]>(KEY_DELIVERABLES) ?? []).slice(0, MAX_DELIVERABLES),
  };
  return JSON.stringify(payload, null, 2);
}

export function importLocalBackupJson(raw: string): {
  ok: boolean;
  error?: string;
  restoredSections?: string[];
} {
  try {
    const parsed = JSON.parse(String(raw || '')) as Partial<LocalBackupPayload> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: '备份内容不是合法的 JSON 对象' };
    }
    if (parsed.schemaVersion && parsed.schemaVersion !== 'voo_standalone_v5') {
      return { ok: false, error: `不支持的备份版本：${String(parsed.schemaVersion)}` };
    }

    const restored: string[] = [];

    if (parsed.config && typeof parsed.config === 'object') {
      const existing = getStandaloneConfig();
      const nextPatch: Partial<StandaloneConfig> = {
        runMode: parsed.config.runMode,
        llmModel: parsed.config.llmModel,
        customBaseUrl: parsed.config.customBaseUrl,
        visionModel: parsed.config.visionModel,
        enableWebSearch: parsed.config.enableWebSearch,
        telemetryEnabled: parsed.config.telemetryEnabled,
      };
      // Only overwrite local API key if the backup explicitly includes a non-empty one
      if (typeof parsed.config.bailianApiKey === 'string' && parsed.config.bailianApiKey.trim()) {
        nextPatch.bailianApiKey = parsed.config.bailianApiKey.trim();
      } else {
        nextPatch.bailianApiKey = existing.bailianApiKey;
      }
      saveStandaloneConfig(nextPatch);
      restored.push('config');
    }

    if (parsed.evolution && typeof parsed.evolution === 'object') {
      const normEvo = normalizeEvolutionState(parsed.evolution);
      writeJson(KEY_EVOLUTION, normEvo);
      restored.push('evolution');
    }

    if (parsed.profile && typeof parsed.profile === 'object') {
      saveLocalProfile(parsed.profile);
      restored.push('profile');
    }

    if (Array.isArray(parsed.tasks)) {
      saveLocalTasks(parsed.tasks);
      restored.push('tasks');
    }

    if (Array.isArray(parsed.memories)) {
      writeJson(KEY_MEMORIES, parsed.memories.slice(0, MAX_MEMORIES));
      restored.push('memories');
    }

    if (Array.isArray(parsed.chatHistory)) {
      writeJson(KEY_CHAT_HISTORY, parsed.chatHistory.slice(-MAX_CHAT_HISTORY));
      restored.push('chatHistory');
    }

    if (Array.isArray(parsed.sessionEvents)) {
      writeJson(KEY_SESSION_EVENTS, parsed.sessionEvents.slice(-MAX_SESSION_EVENTS));
      restored.push('sessionEvents');
    }

    if (Array.isArray(parsed.ledger)) {
      writeJson(KEY_LEDGER, parsed.ledger.slice(0, MAX_LEDGER_ENTRIES));
      restored.push('ledger');
    }

    if (Array.isArray(parsed.schedules)) {
      writeJson(KEY_SCHEDULES, parsed.schedules.slice(0, MAX_SCHEDULES));
      restored.push('schedules');
      void syncAllSchedulesToNative().catch(() => {});
    }

    if (Array.isArray(parsed.deliverables)) {
      writeJson(KEY_DELIVERABLES, parsed.deliverables.slice(0, MAX_DELIVERABLES));
      restored.push('deliverables');
    }

    if (restored.length === 0) {
      return { ok: false, error: '备份文件中未找到任何可恢复的数据模块' };
    }

    return { ok: true, restoredSections: restored };
  } catch (err) {
    return {
      ok: false,
      error: `备份 JSON 解析失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/* -------------------------------------------------------------------------- */
/*  12. Convenience Local State Snapshot (Drop-in for ServerStateResponse)    */
/* -------------------------------------------------------------------------- */

export function getLocalAppStateSnapshot(): {
  profile: MossProfile;
  tasks: BotTask[];
  voices: VoiceOption[];
  evolution: EvolutionState;
  stages: EvolutionStageSpec[];
  speciesCatalog: SpeciesCatalogEntry[];
  pendingConfirmations: [];
  watches: [];
  unreadAlerts: [];
} {
  const evolution = getLocalEvolution();
  const profile = getLocalProfile();
  return {
    profile,
    tasks: getLocalTasks(),
    voices: LOCAL_QWEN_VOICES,
    evolution,
    stages: getLocalSpeciesStages(evolution.speciesId),
    speciesCatalog: listLocalSpeciesCatalog(),
    pendingConfirmations: [],
    watches: [],
    unreadAlerts: [],
  };
}

// Re-export type for downstream convenience
export type { EvolutionStageCode, QwenVoiceId };
