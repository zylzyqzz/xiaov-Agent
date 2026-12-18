import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  getCurrentTenantId,
  runWithTenant,
  sanitizeTenantId,
  tenantFilePath,
} from './tenantContext.mjs';
import { fetchLiveWeather } from '../tools/weather.mjs';
import { runSmartSearch } from '../tools/smartSearch.mjs';
import { getLedgerSummary } from '../tools/lifeCards.mjs';

const USERS_DIR = path.resolve(import.meta.dirname, '..', 'data', 'users');
const DEFAULT_TZ_OFFSET_MINUTES = 480; // Asia/Shanghai (UTC+8)
const MAX_SCHEDULES_PER_TENANT = 40;
const MAX_ALERTS_PER_TENANT = 30;
const MIN_AFTER_SECONDS = 5;
const MAX_AFTER_SECONDS = 365 * 24 * 3600;
const MIN_EVERY_MINUTES = 5;
const MAX_EVERY_MINUTES = 30 * 24 * 60;

const VALID_TIMING_KINDS = new Set(['after', 'at', 'every', 'daily', 'weekly', 'cron']);
const VALID_ACTION_KINDS = new Set([
  'reminder',
  'weather_brief',
  'news_brief',
  'expense_report',
  'agent_prompt',
]);

let loopTimer = null;
let tickInFlight = false;

function getSchedulesPath() {
  return tenantFilePath('schedules.json');
}

function getAlertsPath() {
  return tenantFilePath('alerts.json');
}

function readJsonArray(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonArray(filePath, list) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(list, null, 2), 'utf8');
}

function clampTzOffset(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_TZ_OFFSET_MINUTES;
  return Math.max(-720, Math.min(840, Math.round(n)));
}

function parseTimeOfDay(raw = '08:30') {
  const s = String(raw || '08:30').trim();
  const m = s.match(/^(\d{1,2})[:：](\d{1,2})$/);
  if (!m) return { hour: 8, minute: 30, normalized: '08:30' };
  const hour = Math.max(0, Math.min(23, Number(m[1])));
  const minute = Math.max(0, Math.min(59, Number(m[2])));
  return {
    hour,
    minute,
    normalized: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

function normalizeWeekdays(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  const set = new Set();
  for (const item of arr) {
    let n = Number(item);
    if (!Number.isFinite(n)) continue;
    n = Math.round(n);
    if (n === 0) n = 7; // Normalize Sunday 0 -> ISO 7
    if (n >= 1 && n <= 7) set.add(n);
  }
  if (set.size === 0) return [1, 2, 3, 4, 5];
  return [...set].sort((a, b) => a - b);
}

/**
 * Parses an ISO or local date-time string into epoch ms.
 * If timezone designator is omitted (e.g. "2026-12-18 09:30"), interprets in `tzOffsetMinutes`.
 */
function parseRunAtTimestamp(runAtIso, tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES) {
  if (typeof runAtIso === 'number' && Number.isFinite(runAtIso)) {
    return Math.round(runAtIso);
  }
  const s = String(runAtIso || '').trim();
  if (!s) return null;

  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s);
  if (!hasTz) {
    const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
    if (m) {
      const year = Number(m[1]);
      const month = Number(m[2]) - 1;
      const day = Number(m[3]);
      const hour = Number(m[4] ?? 9);
      const minute = Number(m[5] ?? 0);
      const second = Number(m[6] ?? 0);
      const utcMs = Date.UTC(year, month, day, hour, minute, second, 0);
      return utcMs - tzOffsetMinutes * 60_000;
    }
  }

  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : null;
}

// Pure-JS 5-field Vixie cron parser supporting wildcards (*), steps (step /n), ranges (a-b), and lists (a,b,c).
// Fields: minute (0-59), hour (0-23), dayOfMonth (1-31), month (1-12), dayOfWeek (0-6, 7=Sun).
function parseCronField(expr, min, max, { mapSevenToZero = false } = {}) {
  const raw = String(expr || '').trim();
  if (!raw) throw new Error('Cron 字段不能为空');

  const isWildcard = raw === '*';
  const values = new Set();

  const normalizeVal = (n) => {
    if (mapSevenToZero && n === 7) return 0;
    return n;
  };

  for (const partRaw of raw.split(',')) {
    const part = partRaw.trim();
    if (!part) throw new Error(`无效的 Cron 片段: ${raw}`);

    const [rangePart, stepPart] = part.split('/');
    if (part.split('/').length > 2) {
      throw new Error(`无效的 Cron 步长表达式: ${part}`);
    }

    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(`Cron 步长必须为正整数: ${part}`);
    }

    let start;
    let end;
    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart.includes('-')) {
      const [sStr, eStr] = rangePart.split('-');
      start = Number(sStr);
      end = Number(eStr);
      if (!Number.isInteger(start) || !Number.isInteger(end)) {
        throw new Error(`无效的 Cron 范围: ${part}`);
      }
      if (mapSevenToZero && end === 7 && start <= 6) {
        // e.g. 5-7 -> 5, 6, 0
        for (let v = start; v <= 7; v += step) {
          values.add(normalizeVal(v));
        }
        continue;
      }
      if (start < min || end > max || start > end) {
        throw new Error(`Cron 范围越界 (${min}-${max}): ${part}`);
      }
    } else {
      const single = Number(rangePart);
      if (!Number.isInteger(single)) {
        throw new Error(`无效的 Cron 数值: ${part}`);
      }
      const mapped = normalizeVal(single);
      const maxAllowed = mapSevenToZero ? 7 : max;
      if (single < min || single > maxAllowed) {
        throw new Error(`Cron 数值越界 (${min}-${max}): ${part}`);
      }
      if (stepPart === undefined) {
        values.add(mapped);
        continue;
      }
      start = mapped;
      end = max;
    }

    for (let v = start; v <= end; v += step) {
      values.add(normalizeVal(v));
    }
  }

  if (values.size === 0) {
    throw new Error(`Cron 字段没有有效取值: ${raw}`);
  }

  return { values, isWildcard };
}

export function parseCronExpression(cronExpr) {
  const parts = String(cronExpr || '').trim().split(/\s+/);
  if (parts.length !== 5) {
    throw new Error(`Cron 表达式必须包含 5 个字段（分 时 日 月 周），收到: "${cronExpr}"`);
  }
  return {
    minute: parseCronField(parts[0], 0, 59),
    hour: parseCronField(parts[1], 0, 23),
    dom: parseCronField(parts[2], 1, 31),
    month: parseCronField(parts[3], 1, 12),
    dow: parseCronField(parts[4], 0, 6, { mapSevenToZero: true }),
    raw: parts.join(' '),
  };
}

function computeNextCronRunAt(cronExpr, fromMs, tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES) {
  const parsed = parseCronExpression(cronExpr);
  const offsetMs = tzOffsetMinutes * 60_000;

  // Start from the next whole minute strictly after fromMs in the target timezone
  const shiftedStart = Math.floor((fromMs + offsetMs) / 60_000) * 60_000 + 60_000;
  const cursor = new Date(shiftedStart);
  const maxYear = cursor.getUTCFullYear() + 5;

  let guard = 0;
  while (cursor.getUTCFullYear() <= maxYear && guard < 200_000) {
    guard++;
    const month = cursor.getUTCMonth() + 1;
    if (!parsed.month.values.has(month)) {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }

    const dom = cursor.getUTCDate();
    const dow = cursor.getUTCDay();
    const domMatch = parsed.dom.values.has(dom);
    const dowMatch = parsed.dow.values.has(dow);
    const dayMatches =
      !parsed.dom.isWildcard && !parsed.dow.isWildcard
        ? domMatch || dowMatch
        : parsed.dom.isWildcard && parsed.dow.isWildcard
          ? true
          : parsed.dom.isWildcard
            ? dowMatch
            : domMatch;

    if (!dayMatches) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }

    const hour = cursor.getUTCHours();
    if (!parsed.hour.values.has(hour)) {
      cursor.setUTCHours(hour + 1, 0, 0, 0);
      continue;
    }

    const minute = cursor.getUTCMinutes();
    if (!parsed.minute.values.has(minute)) {
      cursor.setUTCMinutes(minute + 1, 0, 0);
      continue;
    }

    return cursor.getTime() - offsetMs;
  }

  return null;
}

function computeNextDailyRunAt(timeOfDay, fromMs, tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES) {
  const { hour, minute } = parseTimeOfDay(timeOfDay);
  const offsetMs = tzOffsetMinutes * 60_000;
  const shiftedNow = new Date(fromMs + offsetMs);
  const candidate = new Date(
    Date.UTC(
      shiftedNow.getUTCFullYear(),
      shiftedNow.getUTCMonth(),
      shiftedNow.getUTCDate(),
      hour,
      minute,
      0,
      0
    )
  );
  if (candidate.getTime() - offsetMs <= fromMs) {
    candidate.setUTCDate(candidate.getUTCDate() + 1);
  }
  return candidate.getTime() - offsetMs;
}

function computeNextWeeklyRunAt(weekdays, timeOfDay, fromMs, tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES) {
  const days = normalizeWeekdays(weekdays);
  const daySet = new Set(days);
  const { hour, minute } = parseTimeOfDay(timeOfDay);
  const offsetMs = tzOffsetMinutes * 60_000;
  const shiftedNow = new Date(fromMs + offsetMs);

  const base = new Date(
    Date.UTC(
      shiftedNow.getUTCFullYear(),
      shiftedNow.getUTCMonth(),
      shiftedNow.getUTCDate(),
      hour,
      minute,
      0,
      0
    )
  );

  for (let delta = 0; delta <= 14; delta++) {
    const cand = new Date(base.getTime() + delta * 86_400_000);
    const utcDow = cand.getUTCDay();
    const isoDow = utcDow === 0 ? 7 : utcDow;
    if (!daySet.has(isoDow)) continue;
    const realMs = cand.getTime() - offsetMs;
    if (realMs > fromMs) {
      return realMs;
    }
  }
  return null;
}

/**
 * Computes the next strictly-future epoch ms (`> fromMs`) for a schedule rule.
 * For one-shot rules (`after`, `at`), returns null when `afterFire` is true.
 */
export function computeNextRunAt(schedule, fromMs = Date.now(), { afterFire = false } = {}) {
  const kind = schedule.timingKind;
  const cfg = schedule.timing || {};
  const tzOffset = clampTzOffset(schedule.tzOffsetMinutes);

  if (kind === 'after') {
    if (afterFire) return null;
    const sec = Number.isFinite(Number(cfg.afterSeconds))
      ? Number(cfg.afterSeconds)
      : Number(cfg.afterMinutes || 5) * 60;
    const clampedSec = Math.max(MIN_AFTER_SECONDS, Math.min(MAX_AFTER_SECONDS, Math.round(sec)));
    return fromMs + clampedSec * 1000;
  }

  if (kind === 'at') {
    if (afterFire) return null;
    const ts = parseRunAtTimestamp(cfg.runAtIso, tzOffset);
    return ts;
  }

  if (kind === 'every') {
    const mins = Math.max(
      MIN_EVERY_MINUTES,
      Math.min(MAX_EVERY_MINUTES, Math.round(Number(cfg.intervalMinutes) || 60))
    );
    return fromMs + mins * 60_000;
  }

  if (kind === 'daily') {
    return computeNextDailyRunAt(cfg.timeOfDay || '08:30', fromMs, tzOffset);
  }

  if (kind === 'weekly') {
    return computeNextWeeklyRunAt(cfg.weekdays, cfg.timeOfDay || '09:00', fromMs, tzOffset);
  }

  if (kind === 'cron') {
    return computeNextCronRunAt(cfg.cronExpr, fromMs, tzOffset);
  }

  return null;
}

function formatLocalTime(ms, tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES) {
  if (!Number.isFinite(Number(ms))) return '';
  const d = new Date(Number(ms) + tzOffsetMinutes * 60_000);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const h = String(d.getUTCHours()).padStart(2, '0');
  const m = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}-${mo}-${day} ${h}:${m}`;
}

function describeTimingRule(schedule) {
  const cfg = schedule.timing || {};
  switch (schedule.timingKind) {
    case 'after': {
      const s = Number(cfg.afterSeconds || 0);
      if (s >= 60 && s % 60 === 0) return `${s / 60} 分钟后（一次性）`;
      return `${s} 秒后（一次性）`;
    }
    case 'at':
      return `定时 ${formatLocalTime(schedule.nextRunAt || parseRunAtTimestamp(cfg.runAtIso, schedule.tzOffsetMinutes), schedule.tzOffsetMinutes)}（一次性）`;
    case 'every':
      return `每 ${cfg.intervalMinutes || 60} 分钟循环`;
    case 'daily':
      return `每天 ${cfg.timeOfDay || '08:30'}`;
    case 'weekly': {
      const map = { 1: '一', 2: '二', 3: '三', 4: '四', 5: '五', 6: '六', 7: '日' };
      const labels = normalizeWeekdays(cfg.weekdays).map((d) => `周${map[d]}`).join('、');
      return `每${labels} ${cfg.timeOfDay || '09:00'}`;
    }
    case 'cron':
      return `Cron (${cfg.cronExpr})`;
    default:
      return '自定义计划';
  }
}

function normalizeTimingSpec(spec = {}, tzOffsetMinutes = DEFAULT_TZ_OFFSET_MINUTES) {
  const rawKind = String(spec.timingKind || spec.kind || '').trim().toLowerCase();
  const timingIn = spec.timing && typeof spec.timing === 'object' ? spec.timing : spec;

  let timingKind = VALID_TIMING_KINDS.has(rawKind) ? rawKind : '';
  if (!timingKind) {
    if (timingIn.cronExpr) timingKind = 'cron';
    else if (Array.isArray(timingIn.weekdays) && timingIn.weekdays.length > 0) timingKind = 'weekly';
    else if (timingIn.timeOfDay) timingKind = 'daily';
    else if (timingIn.intervalMinutes !== undefined) timingKind = 'every';
    else if (timingIn.runAtIso !== undefined) timingKind = 'at';
    else timingKind = 'after';
  }

  if (timingKind === 'after') {
    const rawSec =
      timingIn.afterSeconds !== undefined
        ? Number(timingIn.afterSeconds)
        : Number(timingIn.afterMinutes ?? 5) * 60;
    const afterSeconds = Math.max(
      MIN_AFTER_SECONDS,
      Math.min(MAX_AFTER_SECONDS, Math.round(Number.isFinite(rawSec) ? rawSec : 300))
    );
    return {
      timingKind: 'after',
      timing: {
        afterSeconds,
        afterMinutes: Math.round((afterSeconds / 60) * 100) / 100,
      },
    };
  }

  if (timingKind === 'at') {
    const ts = parseRunAtTimestamp(timingIn.runAtIso, tzOffsetMinutes);
    if (!ts) {
      throw new Error('定时规则 at 必须提供有效的 runAtIso 时间戳');
    }
    return {
      timingKind: 'at',
      timing: {
        runAtIso: new Date(ts).toISOString(),
      },
    };
  }

  if (timingKind === 'every') {
    const intervalMinutes = Math.max(
      MIN_EVERY_MINUTES,
      Math.min(MAX_EVERY_MINUTES, Math.round(Number(timingIn.intervalMinutes) || 60))
    );
    return {
      timingKind: 'every',
      timing: { intervalMinutes },
    };
  }

  if (timingKind === 'daily') {
    const { normalized } = parseTimeOfDay(timingIn.timeOfDay || '08:30');
    return {
      timingKind: 'daily',
      timing: { timeOfDay: normalized },
    };
  }

  if (timingKind === 'weekly') {
    const { normalized } = parseTimeOfDay(timingIn.timeOfDay || '09:00');
    const weekdays = normalizeWeekdays(timingIn.weekdays);
    return {
      timingKind: 'weekly',
      timing: { weekdays, timeOfDay: normalized },
    };
  }

  // cron
  const parsed = parseCronExpression(timingIn.cronExpr || '0 9 * * *');
  return {
    timingKind: 'cron',
    timing: { cronExpr: parsed.raw },
  };
}

function normalizeActionKind(rawKind) {
  const k = String(rawKind || 'reminder').trim().toLowerCase();
  return VALID_ACTION_KINDS.has(k) ? k : 'reminder';
}

function sanitizeScheduleItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title || raw.payload?.message || raw.payload?.prompt || '定时任务')
    .trim()
    .slice(0, 80);
  if (!title) return null;

  const tzOffsetMinutes = clampTzOffset(raw.tzOffsetMinutes);
  let timingKind = VALID_TIMING_KINDS.has(raw.timingKind) ? raw.timingKind : 'daily';
  let timing = raw.timing && typeof raw.timing === 'object' ? { ...raw.timing } : { timeOfDay: '08:30' };
  try {
    const norm = normalizeTimingSpec({ timingKind, timing }, tzOffsetMinutes);
    timingKind = norm.timingKind;
    timing = norm.timing;
  } catch {
    timingKind = 'daily';
    timing = { timeOfDay: '08:30' };
  }

  const now = Date.now();
  const enabled = raw.enabled !== false;
  const status =
    typeof raw.status === 'string' && raw.status
      ? raw.status
      : enabled
        ? 'scheduled'
        : 'paused';

  let nextRunAt =
    raw.nextRunAt !== null && raw.nextRunAt !== undefined && Number.isFinite(Number(raw.nextRunAt))
      ? Number(raw.nextRunAt)
      : null;

  if (enabled && nextRunAt === null && status !== 'completed') {
    nextRunAt = computeNextRunAt({ timingKind, timing, tzOffsetMinutes }, now);
  }

  const item = {
    id: String(raw.id || `sched_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`),
    title,
    timingKind,
    timing,
    tzOffsetMinutes,
    actionKind: normalizeActionKind(raw.actionKind),
    payload: raw.payload && typeof raw.payload === 'object' ? { ...raw.payload } : {},
    enabled,
    status,
    nextRunAt,
    nextRunLabel: nextRunAt ? formatLocalTime(nextRunAt, tzOffsetMinutes) : '',
    lastRunAt: Number.isFinite(Number(raw.lastRunAt)) ? Number(raw.lastRunAt) : null,
    lastResultSummary: String(raw.lastResultSummary || '').slice(0, 500),
    runCount: Number.isFinite(Number(raw.runCount)) ? Math.max(0, Math.round(Number(raw.runCount))) : 0,
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : now,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : now,
  };
  item.ruleLabel = describeTimingRule(item);
  return item;
}

function saveSchedules(list) {
  writeJsonArray(getSchedulesPath(), list.slice(0, MAX_SCHEDULES_PER_TENANT));
}

function appendScheduleAlert(alert) {
  const existing = readJsonArray(getAlertsPath());
  const next = [alert, ...existing].slice(0, MAX_ALERTS_PER_TENANT);
  writeJsonArray(getAlertsPath(), next);
  return alert;
}

export function listSchedules() {
  return readJsonArray(getSchedulesPath())
    .map(sanitizeScheduleItem)
    .filter(Boolean)
    .sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      const aNext = a.nextRunAt ?? Number.MAX_SAFE_INTEGER;
      const bNext = b.nextRunAt ?? Number.MAX_SAFE_INTEGER;
      return aNext - bNext;
    });
}

export function createSchedule(spec = {}) {
  const now = Date.now();
  const tzOffsetMinutes = clampTzOffset(spec.tzOffsetMinutes);
  const { timingKind, timing } = normalizeTimingSpec(spec, tzOffsetMinutes);
  const actionKind = normalizeActionKind(spec.actionKind);

  const payload = spec.payload && typeof spec.payload === 'object' ? { ...spec.payload } : {};
  if (spec.message && !payload.message) payload.message = String(spec.message).trim();
  if (spec.city && !payload.city) payload.city = String(spec.city).trim();
  if (spec.query && !payload.query) payload.query = String(spec.query).trim();
  if (spec.month && !payload.month) payload.month = String(spec.month).trim();
  if (spec.prompt && !payload.prompt) payload.prompt = String(spec.prompt).trim();

  const defaultTitle =
    actionKind === 'weather_brief'
      ? `${payload.city || '本地'}天气简报`
      : actionKind === 'news_brief'
        ? `${payload.query || '每日'}热点简报`
        : actionKind === 'expense_report'
          ? '账单消费汇总'
          : payload.message || payload.prompt || '定时提醒';

  const title = String(spec.title || defaultTitle).trim().slice(0, 80) || '定时任务';
  const enabled = spec.enabled !== false;

  const nextRunAt = enabled
    ? computeNextRunAt({ timingKind, timing, tzOffsetMinutes }, now)
    : null;

  if (enabled && timingKind === 'at' && nextRunAt && nextRunAt <= now - 5_000) {
    throw new Error('一次性定时时间已过期，请指定一个未来的时间点');
  }

  const schedule = sanitizeScheduleItem({
    id: `sched_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    title,
    timingKind,
    timing,
    tzOffsetMinutes,
    actionKind,
    payload,
    enabled,
    status: enabled ? 'scheduled' : 'paused',
    nextRunAt,
    lastRunAt: null,
    lastResultSummary: '',
    runCount: 0,
    createdAt: now,
    updatedAt: now,
  });

  const existing = listSchedules();
  saveSchedules([schedule, ...existing]);
  return schedule;
}

export function updateSchedule(id, patch = {}) {
  const targetId = String(id || '').trim();
  const list = listSchedules();
  const idx = list.findIndex((s) => String(s.id) === targetId);
  if (idx < 0) return null;

  const curr = list[idx];
  const now = Date.now();
  const tzOffsetMinutes =
    patch.tzOffsetMinutes !== undefined ? clampTzOffset(patch.tzOffsetMinutes) : curr.tzOffsetMinutes;

  let timingKind = curr.timingKind;
  let timing = curr.timing;
  const timingTouched =
    patch.timingKind !== undefined ||
    patch.timing !== undefined ||
    patch.afterMinutes !== undefined ||
    patch.afterSeconds !== undefined ||
    patch.runAtIso !== undefined ||
    patch.intervalMinutes !== undefined ||
    patch.timeOfDay !== undefined ||
    patch.weekdays !== undefined ||
    patch.cronExpr !== undefined;

  if (timingTouched) {
    const norm = normalizeTimingSpec(
      {
        timingKind: patch.timingKind || curr.timingKind,
        timing: patch.timing ? { ...curr.timing, ...patch.timing } : { ...curr.timing, ...patch },
      },
      tzOffsetMinutes
    );
    timingKind = norm.timingKind;
    timing = norm.timing;
  }

  const enabled = typeof patch.enabled === 'boolean' ? patch.enabled : curr.enabled;
  let nextRunAt = curr.nextRunAt;
  if (!enabled) {
    nextRunAt = curr.nextRunAt;
  } else if (timingTouched || (!curr.enabled && enabled) || !nextRunAt || nextRunAt <= now) {
    nextRunAt = computeNextRunAt({ timingKind, timing, tzOffsetMinutes }, now);
  }

  const updated = sanitizeScheduleItem({
    ...curr,
    title: patch.title !== undefined ? String(patch.title).trim().slice(0, 80) || curr.title : curr.title,
    timingKind,
    timing,
    tzOffsetMinutes,
    actionKind: patch.actionKind !== undefined ? normalizeActionKind(patch.actionKind) : curr.actionKind,
    payload:
      patch.payload && typeof patch.payload === 'object'
        ? { ...curr.payload, ...patch.payload }
        : curr.payload,
    enabled,
    status: enabled ? 'scheduled' : patch.status || 'paused',
    nextRunAt,
    updatedAt: now,
  });

  list[idx] = updated;
  saveSchedules(list);
  return updated;
}

export function deleteSchedule(id) {
  const targetId = String(id || '').trim();
  const list = listSchedules();
  const idx = list.findIndex((s) => String(s.id) === targetId);
  if (idx < 0) {
    return { deleted: false, schedule: null };
  }
  const [removed] = list.splice(idx, 1);
  saveSchedules(list);
  return { deleted: true, schedule: removed };
}

async function computeScheduleExecution(schedule) {
  const payload = schedule.payload || {};
  const actionKind = schedule.actionKind || 'reminder';

  if (actionKind === 'weather_brief') {
    const city = String(payload.city || schedule.title.replace(/天气.*$/, '') || '北京').trim() || '北京';
    const weather = await fetchLiveWeather(city);
    if (weather?.ok) {
      const tempPart = weather.tempC !== null && weather.tempC !== undefined ? `${weather.tempC}°C` : '--°C';
      const rainPart = Number(weather.rainChance) > 0 ? `，降水概率 ${weather.rainChance}%` : '';
      const tip = String(weather.umbrellaTip || weather.dressingTip || '').trim();
      const summary = `${weather.city}当前 ${tempPart} ${weather.condition}${rainPart}。${tip}`.trim();
      return {
        title: `${weather.city}定时天气简报`,
        summary,
        speakText: `主人，定时天气播报来啦。${summary}`,
        badge: `定时天气 · ${weather.city} ${tempPart}`,
      };
    }
    const fallback = `${city}实时天气暂时获取失败（${weather?.error || '网络波动'}），稍后可再让我查一下。`;
    return {
      title: `${city}定时天气简报`,
      summary: fallback,
      speakText: fallback,
      badge: `定时天气 · ${city}`,
    };
  }

  if (actionKind === 'news_brief') {
    const query = String(payload.query || schedule.title || '今日AI科技热点新闻').trim();
    const search = await runSmartSearch(query, { limit: 4 });
    const results = Array.isArray(search?.results) ? search.results : [];
    if (search?.ok && results.length > 0) {
      const topLines = results
        .slice(0, 3)
        .map((r, i) => `${i + 1}. ${String(r.title || '').trim()}`)
        .join('；');
      const leadSnippet = String(results[0]?.snippet || '').trim().slice(0, 90);
      const summary = `${topLines}${leadSnippet ? `（焦点：${leadSnippet}）` : ''}`;
      return {
        title: schedule.title || `定时简报 · ${query.slice(0, 14)}`,
        summary,
        speakText: `主人，你的定时资讯简报到了。${topLines}`,
        badge: `定时简报 · ${query.slice(0, 12)}`,
        url: results[0]?.url || search.topUrl || undefined,
      };
    }
    const emptyMsg = `关于「${query}」暂未抓到新的公开快讯，下个周期我会继续为你汇总。`;
    return {
      title: schedule.title,
      summary: emptyMsg,
      speakText: emptyMsg,
      badge: `定时简报 · ${schedule.title.slice(0, 12)}`,
    };
  }

  if (actionKind === 'expense_report') {
    const summaryData = getLedgerSummary(payload.month);
    const topCats = (summaryData.byCategory || [])
      .slice(0, 3)
      .map((c) => `${c.category} ¥${Number(c.amount || 0).toFixed(2)}`)
      .join('、');
    const summary = `${summaryData.month} 累计支出 ¥${summaryData.monthExpense.toFixed(2)}（共 ${summaryData.monthCount} 笔），收入 ¥${summaryData.monthIncome.toFixed(2)}${topCats ? `；主要花在：${topCats}` : ''}。`;
    return {
      title: `${summaryData.month} 定时账单汇总`,
      summary,
      speakText: `主人，定时账单汇报来啦。${summary}`,
      badge: `定时账单 · ¥${summaryData.monthExpense.toFixed(0)}`,
    };
  }

  if (actionKind === 'agent_prompt') {
    const promptText = String(payload.prompt || payload.message || schedule.title).trim();
    const summary = `定时任务「${schedule.title}」已到点触发：${promptText}`;
    return {
      title: schedule.title,
      summary,
      speakText: `主人，你安排的定时任务「${schedule.title}」到时间啦，${promptText}`,
      badge: `定时任务 · ${schedule.title.slice(0, 12)}`,
    };
  }

  // Default: reminder
  const msg = String(payload.message || schedule.title || '你有一个定时提醒到时间啦').trim();
  return {
    title: schedule.title || '定时提醒',
    summary: msg,
    speakText: `主人，提醒一下：${msg}`,
    badge: `定时提醒 · ${schedule.title.slice(0, 12)}`,
  };
}

async function fireScheduleInternal(schedule, { isManual = false } = {}) {
  const now = Date.now();
  const tenantId = getCurrentTenantId();

  let execResult;
  try {
    execResult = await computeScheduleExecution(schedule);
  } catch (err) {
    execResult = {
      title: schedule.title,
      summary: `定时任务执行遇到波动：${err?.message || '未知错误'}`,
      speakText: `主人，定时任务「${schedule.title}」刚执行时遇到一点网络波动。`,
      badge: `定时任务 · ${schedule.title.slice(0, 12)}`,
    };
  }

  const isOneShot = schedule.timingKind === 'after' || schedule.timingKind === 'at';
  let nextEnabled = schedule.enabled;
  let nextStatus = schedule.status;
  let nextRunAt = schedule.nextRunAt;

  if (!isManual) {
    if (isOneShot) {
      nextEnabled = false;
      nextStatus = 'completed';
      nextRunAt = null;
    } else {
      // Latest-only catch-up: always advance strictly past `now` so restarts never cause a storm!
      nextRunAt = computeNextRunAt(schedule, now, { afterFire: true });
      nextStatus = nextRunAt ? 'scheduled' : 'completed';
      if (!nextRunAt) nextEnabled = false;
    }
  }

  const list = listSchedules();
  const idx = list.findIndex((s) => String(s.id) === String(schedule.id));
  const updated = sanitizeScheduleItem({
    ...(idx >= 0 ? list[idx] : schedule),
    enabled: nextEnabled,
    status: nextStatus,
    nextRunAt,
    lastRunAt: now,
    lastResultSummary: String(execResult.summary || '').slice(0, 500),
    runCount: (Number(schedule.runCount) || 0) + 1,
    updatedAt: now,
  });

  if (idx >= 0) {
    list[idx] = updated;
    saveSchedules(list);
  }

  const alert = {
    id: `alert_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    watchId: '',
    scheduleId: updated.id,
    title: execResult.title,
    summary: String(execResult.summary || '').slice(0, 400),
    badge: String(execResult.badge || '定时任务提醒').slice(0, 60),
    ...(execResult.url ? { url: execResult.url } : {}),
    createdAt: now,
    read: false,
  };
  appendScheduleAlert(alert);

  return {
    tenantId,
    schedule: updated,
    title: execResult.title,
    summary: execResult.summary,
    speakText: execResult.speakText,
    badge: execResult.badge,
    url: execResult.url || null,
    alert,
  };
}

export async function triggerScheduleNow(id) {
  const targetId = String(id || '').trim();
  const list = listSchedules();
  const target = list.find((s) => String(s.id) === targetId);
  if (!target) {
    return { ok: false, error: '未找到对应的定时计划' };
  }
  const fired = await fireScheduleInternal(target, { isManual: true });
  return { ok: true, ...fired };
}

function listScheduleTenantIds() {
  const ids = new Set(['default']);
  try {
    if (fs.existsSync(USERS_DIR)) {
      const entries = fs.readdirSync(USERS_DIR, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const safe = sanitizeTenantId(entry.name);
        if (safe !== 'default' && safe === entry.name.toLowerCase()) {
          const schedFile = path.join(USERS_DIR, entry.name, 'schedules.json');
          if (fs.existsSync(schedFile)) {
            ids.add(safe);
          }
        }
      }
    }
  } catch (err) {
    console.error('[ScheduleEngine listTenants error]', err?.message || err);
  }
  return [...ids];
}

export async function runDueSchedulesTick(onFire) {
  const tenantIds = listScheduleTenantIds();
  const firedPayloads = [];

  for (const tenantId of tenantIds) {
    await runWithTenant(tenantId, async () => {
      const now = Date.now();
      const schedules = listSchedules();
      const due = schedules.filter(
        (s) => s.enabled && s.status !== 'completed' && Number.isFinite(Number(s.nextRunAt)) && s.nextRunAt <= now
      );
      for (const sched of due) {
        try {
          const payload = await fireScheduleInternal(sched, { isManual: false });
          firedPayloads.push(payload);
          if (typeof onFire === 'function') {
            await onFire(payload);
          }
        } catch (err) {
          console.error('[ScheduleEngine fire error]', tenantId, sched.id, err?.message || err);
        }
      }
    });
  }

  return firedPayloads;
}

export function startScheduleLoop({ onFire, intervalMs = 20_000 } = {}) {
  stopScheduleLoop();
  const safeInterval = Math.max(5_000, Math.min(300_000, Number(intervalMs) || 20_000));

  const runTick = async () => {
    if (tickInFlight) return;
    tickInFlight = true;
    try {
      await runDueSchedulesTick(onFire);
    } catch (err) {
      console.error('[ScheduleEngine tick error]', err?.message || err);
    } finally {
      tickInFlight = false;
    }
  };

  // Run one latest-only catch-up pass shortly after startup
  setTimeout(runTick, 1500);
  loopTimer = setInterval(runTick, safeInterval);
  return { running: true, intervalMs: safeInterval };
}

export function stopScheduleLoop() {
  if (loopTimer) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
}
