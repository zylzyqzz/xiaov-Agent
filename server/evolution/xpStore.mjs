import fs from 'node:fs';
import {
  clampStageLevel,
  getCelebrationLine,
  getStageSpec,
  normalizeSpeciesId,
  resolveStageForXp,
} from './speciesCatalog.mjs';
import { getCurrentTenantId, tenantFilePath } from '../harness/tenantContext.mjs';

function getEvolutionFile() {
  return tenantFilePath('evolution.json');
}

// Server-side XP economy constants (anti-cheat authoritative)
export const XP_REWARDS = {
  CHAT_TURN: 12,
  TASK_OR_TOOL: 25,
  DAILY_CHECKIN: 30,
  CARE_PET: 8,
  CARE_FEED: 12,
  CARE_CHECKIN: 35,
};

// Care interaction XP cooldowns (ms)
const PET_XP_COOLDOWN_MS = 8_000;
const FEED_XP_COOLDOWN_MS = 20_000;
const MAX_TIMELINE_ENTRIES = 40;

// Strict 60-second temporary preview duration for locked higher evolution stages
export const PREVIEW_DURATION_MS = 60_000;

// Per-tenant in-memory rate-limit state for anti-cheat chat spam protection
const CHAT_MIN_INTERVAL_MS = 1500;
const CHAT_WINDOW_MS = 60_000;
const CHAT_WINDOW_CAP_XP = 120;

const tenantRateLimitState = new Map();
const tenantCareCooldownState = new Map();

let timelineSeq = 0;

function getRateLimitBucket(tenantId = getCurrentTenantId()) {
  let bucket = tenantRateLimitState.get(tenantId);
  if (!bucket) {
    bucket = { lastChatAwardAt: 0, recentChatAwards: [] };
    tenantRateLimitState.set(tenantId, bucket);
  }
  return bucket;
}

function getCareCooldownBucket(tenantId = getCurrentTenantId()) {
  let bucket = tenantCareCooldownState.get(tenantId);
  if (!bucket) {
    bucket = { lastPetXpAt: 0, lastFeedXpAt: 0 };
    tenantCareCooldownState.set(tenantId, bucket);
  }
  return bucket;
}

function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayDateString(now = Date.now()) {
  const d = new Date(now);
  d.setDate(d.getDate() - 1);
  return getLocalDateString(d);
}

function clampStat(val, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export const ACHIEVEMENT_DEFS = [
  {
    id: 'first_hatch',
    title: '初次破壳',
    desc: '孵化你的专属数字生命',
    icon: '🥚',
    check: (state) => state.stageLevel >= 1 || (Array.isArray(state.unlockedHistory) && state.unlockedHistory.length >= 1),
  },
  {
    id: 'streak_3',
    title: '三天默契',
    desc: '连续陪伴打卡 3 天',
    icon: '🔥',
    check: (state) => state.streakDays >= 3,
  },
  {
    id: 'chat_10',
    title: '话痨搭子',
    desc: '累计深度对话 10 次',
    icon: '💬',
    check: (state) => state.totalChats >= 10,
  },
  {
    id: 'task_5',
    title: '真办事达人',
    desc: '累计协助办成 5 件事',
    icon: '⚡',
    check: (state) => state.totalTasksDone >= 5,
  },
  {
    id: 'pet_10',
    title: '摸头狂魔',
    desc: '累计摸头安抚 10 次',
    icon: '🫶',
    check: (state) => state.petCount >= 10,
  },
  {
    id: 'feed_5',
    title: '美食投喂官',
    desc: '累计投喂零食 5 次',
    icon: '🍪',
    check: (state) => state.feedCount >= 5,
  },
  {
    id: 'evolve_3',
    title: '手脚觉醒',
    desc: '进化至 Lv.3 长手脚形态',
    icon: '🐾',
    check: (state) => state.stageLevel >= 3,
  },
  {
    id: 'evolve_5',
    title: '完全体降临',
    desc: '进化至 Lv.5 酷拽完全体',
    icon: '👑',
    check: (state) => state.stageLevel >= 5,
  },
];

function appendTimelineEntry(state, { type = 'milestone', title, detail, at = Date.now() }) {
  if (!Array.isArray(state.timeline)) {
    state.timeline = [];
  }
  timelineSeq = (timelineSeq + 1) % 100000;
  const entry = {
    id: `tl_${at}_${timelineSeq}`,
    type,
    title: String(title || '').trim(),
    detail: String(detail || '').trim(),
    at: Number(at) || Date.now(),
  };
  state.timeline.unshift(entry);
  if (state.timeline.length > MAX_TIMELINE_ENTRIES) {
    state.timeline = state.timeline.slice(0, MAX_TIMELINE_ENTRIES);
  }
  return entry;
}

/**
 * Evaluates all 8 achievement rules against the current state, unlocking any newly met
 * achievements and recording them on `state.achievements` (and optionally `state.timeline`).
 */
export function evaluateAchievements(state, now = Date.now(), { recordTimeline = true } = {}) {
  if (!Array.isArray(state.achievements)) {
    state.achievements = [];
  }
  const existingIds = new Set(state.achievements.map((a) => a && a.id).filter(Boolean));
  const newlyUnlocked = [];

  for (const def of ACHIEVEMENT_DEFS) {
    if (existingIds.has(def.id)) continue;
    if (def.check(state)) {
      const unlocked = {
        id: def.id,
        title: def.title,
        desc: def.desc,
        icon: def.icon,
        unlockedAt: now,
      };
      state.achievements.push(unlocked);
      existingIds.add(def.id);
      newlyUnlocked.push(unlocked);
      if (recordTimeline) {
        appendTimelineEntry(state, {
          type: 'achievement',
          title: `解锁成就 · ${def.title}`,
          detail: def.desc,
          at: now,
        });
      }
    }
  }

  return newlyUnlocked;
}

function createInitialState(speciesId = 'poop_cool') {
  const now = Date.now();
  const safeSpecies = normalizeSpeciesId(speciesId);
  const resolved = resolveStageForXp(safeSpecies, 0);
  const state = {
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
  evaluateAchievements(state, now, { recordTimeline: false });
  return state;
}

function writeEvolutionFile(state) {
  fs.writeFileSync(getEvolutionFile(), JSON.stringify(state, null, 2), 'utf8');
}

function sanitizeAchievements(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push({
      id: String(item.id),
      title: String(item.title || ''),
      desc: String(item.desc || ''),
      icon: String(item.icon || '🏆'),
      unlockedAt: Number(item.unlockedAt) || Date.now(),
    });
  }
  return out;
}

function sanitizeTimeline(rawList, fallbackHatchAt) {
  const validTypes = new Set(['hatch', 'evolve', 'achievement', 'checkin', 'milestone']);
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return [
      {
        id: `tl_${fallbackHatchAt}_init`,
        type: 'hatch',
        title: '破壳诞生 · Lv.1 萌芽形态',
        detail: '你的专属数字生命正式睁眼看世界啦！',
        at: fallbackHatchAt,
      },
    ];
  }
  return rawList
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => ({
      id: String(item.id || `tl_${Number(item.at) || fallbackHatchAt}_${idx}`),
      type: validTypes.has(item.type) ? item.type : 'milestone',
      title: String(item.title || ''),
      detail: String(item.detail || ''),
      at: Number(item.at) || fallbackHatchAt,
    }))
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_TIMELINE_ENTRIES);
}

function normalizeState(raw) {
  const safeSpecies = normalizeSpeciesId(raw?.speciesId || 'poop_cool');
  const xp = Math.max(0, Number(raw?.xp) || 0);
  const resolved = resolveStageForXp(safeSpecies, xp);

  let preview = null;
  if (
    raw?.previewStageOverride !== null &&
    raw?.previewStageOverride !== undefined &&
    raw?.previewStageOverride !== '' &&
    Number(raw?.previewStageOverride) !== 0
  ) {
    preview = clampStageLevel(raw.previewStageOverride);
  }

  let previewExpiresAt = null;
  if (preview !== null && raw?.previewExpiresAt !== null && raw?.previewExpiresAt !== undefined) {
    const parsedExpires = Number(raw.previewExpiresAt);
    if (Number.isFinite(parsedExpires) && parsedExpires > 0) {
      previewExpiresAt = parsedExpires;
    }
  }

  // Auto-clear expired locked-stage preview immediately
  if (preview !== null && previewExpiresAt !== null && Date.now() >= previewExpiresAt) {
    preview = null;
    previewExpiresAt = null;
  } else if (preview !== null && preview <= resolved.stageLevel) {
    // Permanently unlocked stages never expire
    previewExpiresAt = null;
  }

  const history =
    Array.isArray(raw?.unlockedHistory) && raw.unlockedHistory.length > 0
      ? raw.unlockedHistory
      : [{ level: 1, unlockedAt: Date.now() }];
  const hatchAt = Number(history[0]?.unlockedAt) || Date.now();

  const normalized = {
    ...raw,
    speciesId: safeSpecies,
    xp,
    stageLevel: resolved.stageLevel,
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
    achievements: sanitizeAchievements(raw?.achievements),
    timeline: sanitizeTimeline(raw?.timeline, hatchAt),
    previewStageOverride: preview,
    previewExpiresAt,
    unlockedHistory: history,
  };

  // Backfill any already-qualified achievements quietly for legacy evolution.json saves
  evaluateAchievements(normalized, hatchAt, { recordTimeline: false });
  return normalized;
}

export function getPreviewRemainingSec(state) {
  if (!state || state.previewStageOverride === null || state.previewStageOverride === undefined) {
    return 0;
  }
  const expiresAt = Number(state.previewExpiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) {
    return 0;
  }
  const remainingMs = expiresAt - Date.now();
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 1000);
}

export function getEvolutionState() {
  const file = getEvolutionFile();
  try {
    if (!fs.existsSync(file)) {
      const initial = createInitialState('poop_cool');
      writeEvolutionFile(initial);
      return initial;
    }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const hadPreview = parsed?.previewStageOverride !== null && parsed?.previewStageOverride !== undefined;
    const normalized = normalizeState(parsed);
    if (hadPreview && normalized.previewStageOverride === null) {
      writeEvolutionFile(normalized);
    }
    return normalized;
  } catch {
    const fallback = createInitialState('poop_cool');
    writeEvolutionFile(fallback);
    return fallback;
  }
}

export function getEffectiveStageLevel(state = getEvolutionState()) {
  if (state?.previewStageOverride) {
    const expiresAt = Number(state.previewExpiresAt);
    if (Number.isFinite(expiresAt) && expiresAt > 0 && Date.now() >= expiresAt) {
      return clampStageLevel(state?.stageLevel || 1);
    }
    return clampStageLevel(state.previewStageOverride);
  }
  return clampStageLevel(state?.stageLevel || 1);
}

/**
 * Shared stage-resolution, evolution-event creation, timeline logging, and achievement evaluation.
 */
function applyXpAndResolve(state, xpToAdd, petName, now) {
  const prevLevel = state.stageLevel;
  const safeAdded = Math.max(0, Math.round(Number(xpToAdd) || 0));

  state.xp += safeAdded;
  const resolved = resolveStageForXp(state.speciesId, state.xp);
  state.stageLevel = resolved.stageLevel;
  state.nextStageXp = resolved.nextStageXp;
  if (state.previewStageOverride !== null && state.stageLevel >= state.previewStageOverride) {
    state.previewExpiresAt = null;
  }

  let evolutionEvent = null;
  if (state.stageLevel > prevLevel) {
    const unlockedSet = new Set(state.unlockedHistory.map((h) => h.level));
    for (let lv = prevLevel + 1; lv <= state.stageLevel; lv++) {
      if (!unlockedSet.has(lv)) {
        state.unlockedHistory.push({ level: lv, unlockedAt: now });
      }
      const lvSpec = getStageSpec(state.speciesId, lv);
      appendTimelineEntry(state, {
        type: 'evolve',
        title: `进化至 Lv.${lv} ${lvSpec.title}`,
        detail: getCelebrationLine(lv, petName),
        at: now,
      });
    }
    const newSpec = getStageSpec(state.speciesId, state.stageLevel);
    evolutionEvent = {
      evolved: true,
      fromLevel: prevLevel,
      toLevel: state.stageLevel,
      newCode: newSpec.code,
      newTitle: newSpec.title,
      newVoice: newSpec.fixedVoice,
      fallbackVoice: newSpec.fallbackVoice,
      celebrationLine: getCelebrationLine(state.stageLevel, petName),
      xpGained: safeAdded,
    };
  }

  const newlyUnlockedAchievements = evaluateAchievements(state, now, { recordTimeline: true });

  return {
    evolutionEvent,
    newlyUnlockedAchievements,
  };
}

/**
 * Server-side anti-cheat XP accounting.
 *
 * @param {object} opts
 * @param {'chat'|'task'|'checkin'|'manual'} [opts.reason='chat']
 * @param {number} [opts.amount]
 * @param {boolean} [opts.isTaskDone=false]
 * @param {string} [opts.petName='Moss']
 * @param {boolean} [opts.bypassRateLimit=false]
 */
export function awardXp({
  reason = 'chat',
  amount,
  isTaskDone = false,
  petName = 'Moss',
  bypassRateLimit = false,
} = {}) {
  const now = Date.now();
  const state = getEvolutionState();
  let totalAdded = 0;
  let rateLimited = false;

  // 1. Daily first active check-in (+30 XP once per local calendar day)
  const today = getLocalDateString(new Date(now));
  if (state.lastActiveDate !== today && reason !== 'manual') {
    state.lastActiveDate = today;
    state.daysActive += 1;
    totalAdded += XP_REWARDS.DAILY_CHECKIN;
  }

  // 2. Reason-specific XP with anti-cheat guard for chat spam bursts
  if (reason === 'manual') {
    const manualAmt = Math.max(0, Math.min(2000, Math.round(Number(amount) || 0)));
    totalAdded += manualAmt;
  } else if (reason === 'task' || isTaskDone) {
    const taskAmt =
      typeof amount === 'number'
        ? Math.max(0, Math.min(100, Math.round(amount)))
        : XP_REWARDS.TASK_OR_TOOL;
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
        : XP_REWARDS.CHAT_TURN;

    const bucket = getRateLimitBucket();
    bucket.recentChatAwards = bucket.recentChatAwards.filter((entry) => now - entry.at < CHAT_WINDOW_MS);
    const windowSum = bucket.recentChatAwards.reduce((acc, e) => acc + e.amount, 0);

    if (
      !bypassRateLimit &&
      (now - bucket.lastChatAwardAt < CHAT_MIN_INTERVAL_MS || windowSum + chatAmt > CHAT_WINDOW_CAP_XP)
    ) {
      rateLimited = true;
    } else {
      bucket.lastChatAwardAt = now;
      bucket.recentChatAwards.push({ at: now, amount: chatAmt });
      totalAdded += chatAmt;
    }
  } else if (reason === 'checkin') {
    // Already handled above if first time today
  }

  const { evolutionEvent, newlyUnlockedAchievements } = applyXpAndResolve(state, totalAdded, petName, now);

  writeEvolutionFile(state);
  return {
    state,
    xpGained: totalAdded,
    rateLimited,
    evolutionEvent,
    newlyUnlockedAchievements,
  };
}

/**
 * Care interactions: pet (摸头), feed (投喂), checkin (每日连签).
 * Includes per-tenant cooldown protection, affection/satiety/streak updates,
 * authoritative XP + stage evolution, achievement evaluation, and timeline logging.
 *
 * @param {object} opts
 * @param {'pet'|'feed'|'checkin'} opts.type
 * @param {string} [opts.petName='Moss']
 */
export function recordCareInteraction({ type, petName = 'Moss' } = {}) {
  const safeName = String(petName || 'Moss').trim() || 'Moss';
  const kind = String(type || '').trim().toLowerCase();
  const state = getEvolutionState();

  if (kind !== 'pet' && kind !== 'feed' && kind !== 'checkin') {
    return {
      ok: false,
      type: kind,
      xpGained: 0,
      cooldownActive: false,
      message: '不支持的陪伴互动类型（仅支持 pet / feed / checkin）',
      newlyUnlockedAchievements: [],
      state,
      evolutionEvent: null,
    };
  }

  const now = Date.now();
  const bucket = getCareCooldownBucket();
  let xpGained = 0;
  let cooldownActive = false;
  let message = '';

  if (kind === 'pet') {
    state.petCount += 1;
    state.affection = clampStat(state.affection + 3, 35);
    if (now - bucket.lastPetXpAt < PET_XP_COOLDOWN_MS) {
      cooldownActive = true;
      xpGained = 0;
      message = `咕噜～${safeName}好感度 +3！摸头太频繁啦，稍等几秒再涨经验哦`;
    } else {
      bucket.lastPetXpAt = now;
      xpGained = XP_REWARDS.CARE_PET;
      message = `咕噜咕噜～被主人摸头超开心！好感度 +3，${safeName}获得 +${xpGained} XP`;
    }
  } else if (kind === 'feed') {
    state.feedCount += 1;
    state.satiety = clampStat(state.satiety + 18, 75);
    state.affection = clampStat(state.affection + 4, 35);
    if (now - bucket.lastFeedXpAt < FEED_XP_COOLDOWN_MS) {
      cooldownActive = true;
      xpGained = 0;
      message = `啊呜～饱食度 +18、好感度 +4！${safeName}刚吃过零食，歇一会再涨经验哦`;
    } else {
      bucket.lastFeedXpAt = now;
      xpGained = XP_REWARDS.CARE_FEED;
      message = `啊呜一口吃光零食！饱食度 +18、好感度 +4，${safeName}获得 +${xpGained} XP`;
    }
  } else if (kind === 'checkin') {
    const today = getLocalDateString(new Date(now));
    const yesterday = getYesterdayDateString(now);

    if (state.lastCheckinDate === today) {
      cooldownActive = true;
      xpGained = 0;
      message = `今天已经和${safeName}打过卡啦，当前已连续陪伴 ${state.streakDays} 天！`;
    } else {
      if (state.lastCheckinDate === yesterday) {
        state.streakDays = (state.streakDays || 0) + 1;
      } else {
        state.streakDays = 1;
      }
      state.lastCheckinDate = today;
      if (state.lastActiveDate !== today) {
        state.lastActiveDate = today;
        state.daysActive += 1;
      }
      state.affection = clampStat(state.affection + 5, 35);
      xpGained = XP_REWARDS.CARE_CHECKIN;
      appendTimelineEntry(state, {
        type: 'checkin',
        title: `每日连签 · 连续陪伴第 ${state.streakDays} 天`,
        detail: `与${safeName}完成今日打卡，收获 +${xpGained} XP`,
        at: now,
      });
      message = `打卡成功！连续陪伴第 ${state.streakDays} 天，${safeName}收获 +${xpGained} XP！`;
    }
  }

  const { evolutionEvent, newlyUnlockedAchievements } = applyXpAndResolve(state, xpGained, safeName, now);
  writeEvolutionFile(state);

  return {
    ok: true,
    type: kind,
    xpGained,
    cooldownActive,
    message,
    newlyUnlockedAchievements,
    state,
    evolutionEvent,
  };
}

/**
 * Developer/owner instant 5-stage preview override WITHOUT mutating real XP or stageLevel.
 * Locked stages higher than `state.stageLevel` strictly expire after PREVIEW_DURATION_MS (60s).
 * Already unlocked stages (`<= state.stageLevel`) do not expire.
 */
export function setPreviewStageOverride(level) {
  const state = getEvolutionState();
  if (level === null || level === undefined || level === '' || level === 0 || level === '0') {
    state.previewStageOverride = null;
    state.previewExpiresAt = null;
  } else {
    const clampedLevel = clampStageLevel(level);
    state.previewStageOverride = clampedLevel;
    if (clampedLevel > state.stageLevel) {
      state.previewExpiresAt = Date.now() + PREVIEW_DURATION_MS;
    } else {
      state.previewExpiresAt = null;
    }
  }
  writeEvolutionFile(state);
  return state;
}

/**
 * Updates speciesId on evolution state without losing XP unless reset is explicitly called.
 */
export function setEvolutionSpecies(speciesId) {
  const state = getEvolutionState();
  const safeId = normalizeSpeciesId(speciesId);
  state.speciesId = safeId;
  const resolved = resolveStageForXp(safeId, state.xp);
  state.stageLevel = resolved.stageLevel;
  state.nextStageXp = resolved.nextStageXp;
  if (state.previewStageOverride !== null && state.stageLevel >= state.previewStageOverride) {
    state.previewExpiresAt = null;
  }
  writeEvolutionFile(state);
  return state;
}

/**
 * Fresh Lv.1 hatch reset.
 */
export function resetEvolution(speciesId = 'poop_cool') {
  const tenantId = getCurrentTenantId();
  tenantRateLimitState.delete(tenantId);
  tenantCareCooldownState.delete(tenantId);
  const fresh = createInitialState(speciesId);
  writeEvolutionFile(fresh);
  return fresh;
}
