import type { MossMood } from '../types';
import type { EvolutionStageLevel } from './evolutionTypes';

export type ProactiveMomentId =
  | 'morning_greet'
  | 'low_battery'
  | 'late_night'
  | 'stretch_break';

export interface ProactiveCompanionInput {
  petName?: string;
  stageLevel: EvolutionStageLevel | number;
  battery?: number | null;
  charging?: boolean;
  pendingTaskCount?: number;
  topTaskTitle?: string | null;
  sessionMinutes?: number;
  now?: Date;
}

export interface ProactiveMoment {
  id: ProactiveMomentId;
  badge: string;
  text: string;
  mood: MossMood;
  actionId: string;
}

const STORAGE_KEY = 'moss_proactive_companion_guards_v1';
const LOW_BATTERY_COOLDOWN_MS = 35 * 60 * 1000;
const STRETCH_BREAK_COOLDOWN_MS = 45 * 60 * 1000;

interface ProactiveGuardState {
  morningDate?: string;
  lateNightKey?: string;
  lowBatteryAt?: number;
  stretchBreakAt?: number;
}

let memoryGuards: ProactiveGuardState = {};

function readGuards(): ProactiveGuardState {
  if (typeof window === 'undefined') return memoryGuards;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return memoryGuards;
    const parsed = JSON.parse(raw) as ProactiveGuardState | null;
    if (parsed && typeof parsed === 'object') {
      memoryGuards = { ...parsed };
      return memoryGuards;
    }
  } catch {
    // Ignore storage unavailability
  }
  return memoryGuards;
}

function writeGuards(next: ProactiveGuardState): void {
  memoryGuards = { ...next };
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryGuards));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function resetProactiveCooldowns(): void {
  memoryGuards = {};
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function clampStage(level: number): EvolutionStageLevel {
  if (level <= 1) return 1;
  if (level >= 5) return 5;
  return Math.round(level) as EvolutionStageLevel;
}

function formatCalendarDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Computes a single night key for 23:00..04:59 so late-night reminders
 * fire at most once across midnight for the same night.
 */
function formatNightKey(d: Date): string {
  const shifted = new Date(d.getTime());
  if (shifted.getHours() < 5) {
    shifted.setDate(shifted.getDate() - 1);
  }
  return formatCalendarDate(shifted);
}

const STAGE_ACTIONS: Record<ProactiveMomentId, Record<EvolutionStageLevel, string>> = {
  morning_greet: {
    1: 'lv1_jelly_bounce',
    2: 'lv2_greeting_hop',
    3: 'lv3_wave_both',
    4: 'lv4_peace_wink',
    5: 'lv5_coffee_toast',
  },
  low_battery: {
    1: 'lv1_low_battery_melt',
    2: 'lv2_puff_angry',
    3: 'lv3_pout_kick',
    4: 'lv4_cool_lean_slip',
    5: 'lv5_battery_charge',
  },
  late_night: {
    1: 'lv1_sleepy_sway',
    2: 'lv2_sleep_snore',
    3: 'lv3_sleep_flop',
    4: 'lv4_sleepy_hood',
    5: 'lv5_night_yawn_scold',
  },
  stretch_break: {
    1: 'lv1_stretch_tall',
    2: 'lv2_music_groove',
    3: 'lv3_stretch_stubby',
    4: 'lv4_fist_pump_hop',
    5: 'lv5_evolution_flex',
  },
};

function buildMorningText(
  petName: string,
  stage: EvolutionStageLevel,
  pendingTaskCount: number,
  topTaskTitle?: string | null
): string {
  const cleanTask = (topTaskTitle || '').trim();
  const hasTasks = pendingTaskCount > 0;
  const taskSuffix = hasTasks
    ? cleanTask
      ? `今天还有 ${pendingTaskCount} 件待办，先盯着「${cleanTask}」搞定吧。`
      : `今天清单上还有 ${pendingTaskCount} 件事，随时喊我一起推进。`
    : '今天清单很清爽，想查天气还是排日程随时叫我。';

  switch (stage) {
    case 1:
      return `早安呀主人，${petName} 刚揉开眼睛就来找你啦！${taskSuffix}`;
    case 2:
      return `早安！${petName} 的呆毛已经满血竖起来了，${taskSuffix}`;
    case 3:
      return `早安报到！${petName} 已经系好红领巾、翻开小本本了，${taskSuffix}`;
    case 4:
      return `哟，早啊。${petName} 顺手帮你瞄了眼今天状态，${taskSuffix}`;
    case 5:
    default:
      return `早安，主理人。${petName} 已上线待命，冰美式备好没？${taskSuffix}`;
  }
}

function buildLowBatteryText(
  petName: string,
  stage: EvolutionStageLevel,
  battery: number
): string {
  switch (stage) {
    case 1:
      return `呜……手机只剩 ${battery}% 电量了，${petName} 快融化成小软饼了，快插上充电器嘛！`;
    case 2:
      return `喂喂！电量只剩 ${battery}% 啦，再不插电 ${petName} 就要气鼓鼓关机给你看咯！`;
    case 3:
      return `紧急播报，电量掉到 ${battery}% 了！快给手机续口电，不然我跑腿到一半会断线的！`;
    case 4:
      return `啧，电量都只剩 ${battery}% 了还不充？别真把我憋黑屏了，快找根线插上。`;
    case 5:
    default:
      return `电量仅剩 ${battery}% 了。先给咱俩续上电再继续折腾，我可不想半路失联。`;
  }
}

function buildLateNightText(petName: string, stage: EvolutionStageLevel): string {
  switch (stage) {
    case 1:
      return `夜深啦，${petName} 眼皮都在打架了……主人也早点盖好被子休息吧，明天我还在。`;
    case 2:
      return `都这么晚了还在刷手机呀？快去睡觉，不然明天 ${petName} 要用呆毛戳你起床！`;
    case 3:
      return `深夜值班提醒：已经很晚啦，剩下的事交给我记着，主人先安心去睡一觉吧。`;
    case 4:
      return `喂，熬夜对状态可不好。把手机放下早点睡，明天的事交给我盯着就行。`;
    case 5:
    default:
      return `时间不早了，别硬扛着熬夜。先去好好睡一觉，天亮了我继续替你兜底。`;
  }
}

function buildStretchBreakText(
  petName: string,
  stage: EvolutionStageLevel,
  sessionMinutes: number
): string {
  const mins = Math.max(45, Math.round(sessionMinutes));
  switch (stage) {
    case 1:
      return `主人已经连续专注 ${mins} 分钟啦，快站起来像 ${petName} 一样拉长身体伸个懒腰、喝口水吧！`;
    case 2:
      return `已经盯屏幕 ${mins} 分钟咯！快起身晃晃肩、喝杯温水，充完电再回来找我玩！`;
    case 3:
      return `健康巡逻提醒：连续用手机 ${mins} 分钟啦，快站起来活动下颈椎顺便喝口水！`;
    case 4:
      return `连续高强度运转 ${mins} 分钟了，别把脖子坐僵了。起身伸个懒腰喝口水，两分钟不耽误事。`;
    case 5:
    default:
      return `已连续专注 ${mins} 分钟。起身舒展一下肩颈、补杯水，节奏张弛有度才更稳。`;
  }
}

/**
 * Pure local life-rhythm companion evaluator with localStorage cooldown guards.
 * Generates timely, persona-aware companion moments without spending cloud LLM tokens.
 */
export function evaluateProactiveMoment(
  input: ProactiveCompanionInput
): ProactiveMoment | null {
  const now = input.now instanceof Date ? input.now : new Date();
  const nowMs = now.getTime();
  const hour = now.getHours();
  const minute = now.getMinutes();
  const totalMinutes = hour * 60 + minute;

  const stage = clampStage(input.stageLevel);
  const petName = (input.petName || 'Moss').trim() || 'Moss';
  const pendingTaskCount = Math.max(0, Math.floor(input.pendingTaskCount ?? 0));
  const guards = readGuards();

  // 1. Morning greeting (06:00 - 10:30, once per calendar day)
  if (totalMinutes >= 6 * 60 && totalMinutes <= 10 * 60 + 30) {
    const todayKey = formatCalendarDate(now);
    if (guards.morningDate !== todayKey) {
      writeGuards({ ...guards, morningDate: todayKey });
      return {
        id: 'morning_greet',
        badge: '早安问候',
        text: buildMorningText(petName, stage, pendingTaskCount, input.topTaskTitle),
        mood: 'celebrate',
        actionId: STAGE_ACTIONS.morning_greet[stage],
      };
    }
  }

  // 2. Low battery pout (battery <= 20 && !charging, 35-min cooldown)
  if (
    typeof input.battery === 'number' &&
    Number.isFinite(input.battery) &&
    input.battery > 0 &&
    input.battery <= 20 &&
    !input.charging
  ) {
    const lastAt = guards.lowBatteryAt ?? 0;
    if (nowMs - lastAt >= LOW_BATTERY_COOLDOWN_MS) {
      writeGuards({ ...guards, lowBatteryAt: nowMs });
      return {
        id: 'low_battery',
        badge: `低电量 ${Math.round(input.battery)}%`,
        text: buildLowBatteryText(petName, stage, Math.round(input.battery)),
        mood: 'tsundere',
        actionId: STAGE_ACTIONS.low_battery[stage],
      };
    }
  }

  // 3. Late night care (23:00 - 04:59, once per night)
  if (hour >= 23 || hour < 5) {
    const nightKey = formatNightKey(now);
    if (guards.lateNightKey !== nightKey) {
      writeGuards({ ...guards, lateNightKey: nightKey });
      return {
        id: 'late_night',
        badge: '深夜关怀',
        text: buildLateNightText(petName, stage),
        mood: 'idle',
        actionId: STAGE_ACTIONS.late_night[stage],
      };
    }
  }

  // 4. Stretch & hydration break (sessionMinutes >= 45, 45-min cooldown)
  if (
    typeof input.sessionMinutes === 'number' &&
    Number.isFinite(input.sessionMinutes) &&
    input.sessionMinutes >= 45
  ) {
    const lastAt = guards.stretchBreakAt ?? 0;
    if (nowMs - lastAt >= STRETCH_BREAK_COOLDOWN_MS) {
      writeGuards({ ...guards, stretchBreakAt: nowMs });
      return {
        id: 'stretch_break',
        badge: '久坐提醒',
        text: buildStretchBreakText(petName, stage, input.sessionMinutes),
        mood: 'celebrate',
        actionId: STAGE_ACTIONS.stretch_break[stage],
      };
    }
  }

  return null;
}
