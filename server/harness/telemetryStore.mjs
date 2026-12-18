import fs from 'node:fs';
import path from 'node:path';

/**
 * Voo V5.0 Anonymous Product Telemetry Store
 *
 * PRIVACY GUARANTEE:
 * - Strictly allowlists anonymous product metrics only.
 * - Drops any unexpected or personal fields on ingest (never stores IP, UA,
 *   API keys, messages, transcripts, contacts, SMS, or locations).
 * - Persists lightweight aggregates to server/data/telemetry-devices.json and
 *   server/data/telemetry-daily.json using debounced atomic writes.
 */

const DATA_DIR = path.resolve(import.meta.dirname, '..', 'data');
const DEVICES_FILE = path.join(DATA_DIR, 'telemetry-devices.json');
const DAILY_FILE = path.join(DATA_DIR, 'telemetry-daily.json');

const MAX_DEVICES = 200_000;
const MAX_DAILY_RECORDS = 365;
const MAX_DURATION_SEC_PER_PING = 3600;
const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const SESSION_GAP_MS = 30 * 60 * 1000;
const FLUSH_DEBOUNCE_MS = 3000;
const CHINA_TZ_OFFSET_MS = 8 * 60 * 60 * 1000;

const ALLOWED_EVENTS = new Set(['activate', 'session_ping', 'feature_use']);

/** @type {Map<string, any>} LRU-ordered Map<anonId, DeviceRecord> */
const devicesMap = new Map();
/** @type {Map<string, any>} Map<YYYY-MM-DD, DailyRecord> */
const dailyMap = new Map();

let dirtyDevices = false;
let dirtyDaily = false;
let flushTimer = null;

function ensureDataDir() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    // Ignore if already exists
  }
}

function toChinaDateString(ts = Date.now()) {
  const d = new Date(ts + CHINA_TZ_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getLastNDatesChina(days, now = Date.now()) {
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    out.push(toChinaDateString(now - i * 86_400_000));
  }
  return out;
}

function dateDiffDays(startDateStr, endDateStr) {
  if (!startDateStr || !endDateStr) return 0;
  const a = Date.parse(`${startDateStr}T00:00:00Z`);
  const b = Date.parse(`${endDateStr}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

function round1(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10) / 10;
}

function safeWriteJsonAtomic(filePath, data) {
  ensureDataDir();
  const payload = JSON.stringify(data);
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      fs.writeFileSync(filePath, payload, 'utf8');
    } catch (err) {
      console.error('[TelemetryStore] Failed to persist', path.basename(filePath), err?.message || err);
    } finally {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore temp cleanup errors
      }
    }
  }
}

function flushToDiskSync() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  if (dirtyDevices) {
    dirtyDevices = false;
    const serialized = {};
    for (const [anonId, rec] of devicesMap.entries()) {
      serialized[anonId] = rec;
    }
    safeWriteJsonAtomic(DEVICES_FILE, {
      version: 1,
      updatedAt: Date.now(),
      devices: serialized,
    });
  }

  if (dirtyDaily) {
    dirtyDaily = false;
    // Prune oldest daily buckets if beyond retention cap
    if (dailyMap.size > MAX_DAILY_RECORDS) {
      const sortedDates = Array.from(dailyMap.keys()).sort();
      const removeCount = sortedDates.length - MAX_DAILY_RECORDS;
      for (let i = 0; i < removeCount; i += 1) {
        dailyMap.delete(sortedDates[i]);
      }
    }

    const serialized = {};
    for (const [date, rec] of dailyMap.entries()) {
      serialized[date] = {
        date: rec.date,
        newDevices: rec.newDevices,
        activeDeviceIds: Array.from(rec.activeDeviceIds),
        totalDurationSec: rec.totalDurationSec,
        featureCounts: rec.featureCounts,
      };
    }
    safeWriteJsonAtomic(DAILY_FILE, {
      version: 1,
      updatedAt: Date.now(),
      days: serialized,
    });
  }
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushToDiskSync();
  }, FLUSH_DEBOUNCE_MS);
  if (typeof flushTimer.unref === 'function') {
    flushTimer.unref();
  }
}

function loadFromDisk() {
  ensureDataDir();

  // Load devices
  try {
    if (fs.existsSync(DEVICES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DEVICES_FILE, 'utf8'));
      const rawDevices = parsed?.devices && typeof parsed.devices === 'object' ? parsed.devices : parsed;
      if (rawDevices && typeof rawDevices === 'object') {
        const entries = Object.entries(rawDevices)
          .filter(([id, rec]) => typeof id === 'string' && rec && typeof rec === 'object')
          .sort((a, b) => (Number(a[1].lastSeenAt) || 0) - (Number(b[1].lastSeenAt) || 0));

        const startIdx = Math.max(0, entries.length - MAX_DEVICES);
        for (let i = startIdx; i < entries.length; i += 1) {
          const [id, rec] = entries[i];
          devicesMap.set(id, {
            firstSeenAt: Number(rec.firstSeenAt) || Date.now(),
            lastSeenAt: Number(rec.lastSeenAt) || Date.now(),
            firstDate: typeof rec.firstDate === 'string' ? rec.firstDate : toChinaDateString(Number(rec.firstSeenAt) || Date.now()),
            lastDate: typeof rec.lastDate === 'string' ? rec.lastDate : toChinaDateString(Number(rec.lastSeenAt) || Date.now()),
            appVersion: typeof rec.appVersion === 'string' ? rec.appVersion : 'unknown',
            platform: rec.platform === 'android' ? 'android' : 'web',
            totalDurationSec: Math.max(0, Math.round(Number(rec.totalDurationSec) || 0)),
            totalSessions: Math.max(1, Math.round(Number(rec.totalSessions) || 1)),
            totalEvents: Math.max(1, Math.round(Number(rec.totalEvents) || 1)),
            stageLevel: Number.isFinite(Number(rec.stageLevel)) ? Number(rec.stageLevel) : null,
            speciesId: typeof rec.speciesId === 'string' ? rec.speciesId : null,
            uiTheme: typeof rec.uiTheme === 'string' ? rec.uiTheme : null,
            llmModel: typeof rec.llmModel === 'string' ? rec.llmModel : null,
            runMode: typeof rec.runMode === 'string' ? rec.runMode : null,
            activated: Boolean(rec.activated),
            onboardingDone: Boolean(rec.onboardingDone),
          });
        }
      }
    }
  } catch (err) {
    console.error('[TelemetryStore] Failed to load devices file:', err?.message || err);
  }

  // Load daily aggregates
  try {
    if (fs.existsSync(DAILY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DAILY_FILE, 'utf8'));
      const rawDays = parsed?.days && typeof parsed.days === 'object' ? parsed.days : parsed;
      if (rawDays && typeof rawDays === 'object') {
        for (const [date, rec] of Object.entries(rawDays)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !rec || typeof rec !== 'object') continue;
          const activeSet = new Set(
            Array.isArray(rec.activeDeviceIds)
              ? rec.activeDeviceIds.filter((x) => typeof x === 'string')
              : []
          );
          const featureCounts = {};
          if (rec.featureCounts && typeof rec.featureCounts === 'object') {
            for (const [fk, fv] of Object.entries(rec.featureCounts)) {
              const cnt = Math.max(0, Math.round(Number(fv) || 0));
              if (cnt > 0 && typeof fk === 'string') featureCounts[fk] = cnt;
            }
          }
          dailyMap.set(date, {
            date,
            newDevices: Math.max(0, Math.round(Number(rec.newDevices) || 0)),
            activeDeviceIds: activeSet,
            totalDurationSec: Math.max(0, Math.round(Number(rec.totalDurationSec) || 0)),
            featureCounts,
          });
        }
      }
    }
  } catch (err) {
    console.error('[TelemetryStore] Failed to load daily file:', err?.message || err);
  }
}

loadFromDisk();
process.on('exit', () => {
  flushToDiskSync();
});

function sanitizeAnonId(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{7,63}$/.test(trimmed)) return '';
  return trimmed;
}

function sanitizeToken(raw, maxLen = 32, pattern = /^[a-zA-Z0-9._:/-]+$/) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  // Extra privacy guard: reject anything shaped like an API key or secret token
  if (/^(sk-|pk-|ak-|bearer)/i.test(trimmed)) return null;
  if (!pattern.test(trimmed)) return null;
  return trimmed;
}

function getOrCreateDaily(date) {
  let day = dailyMap.get(date);
  if (!day) {
    day = {
      date,
      newDevices: 0,
      activeDeviceIds: new Set(),
      totalDurationSec: 0,
      featureCounts: {},
    };
    dailyMap.set(date, day);
  }
  return day;
}

function evictLruIfNeeded() {
  while (devicesMap.size > MAX_DEVICES) {
    const oldestKey = devicesMap.keys().next().value;
    if (oldestKey === undefined) break;
    devicesMap.delete(oldestKey);
  }
}

function maskAnonId(anonId) {
  const s = String(anonId || '');
  const tail = s.slice(-4) || '0000';
  return `voo_anon_${tail}`;
}

/**
 * Validate, sanitize, and record a single anonymous telemetry event.
 * Drops all unexpected or personal fields automatically.
 */
export function recordTelemetryEvent(payload, _meta = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, ignored: true };
  }

  const anonId = sanitizeAnonId(payload.anonId);
  const event = typeof payload.event === 'string' ? payload.event.trim() : '';
  if (!anonId || !ALLOWED_EVENTS.has(event)) {
    return { ok: false, ignored: true };
  }

  const now = Date.now();
  const today = toChinaDateString(now);

  const platform = String(payload.platform || '').trim().toLowerCase() === 'android' ? 'android' : 'web';
  const appVersion = sanitizeToken(payload.appVersion, 24, /^[a-zA-Z0-9._-]+$/) || null;
  const feature = sanitizeToken(payload.feature, 40, /^[a-zA-Z0-9_-]+$/)?.toLowerCase() || null;

  let durationSec = 0;
  if (payload.durationSec !== undefined && payload.durationSec !== null) {
    const n = Number(payload.durationSec);
    if (Number.isFinite(n) && n > 0) {
      durationSec = Math.min(MAX_DURATION_SEC_PER_PING, Math.round(n));
    }
  }

  let stageLevel = null;
  if (payload.stageLevel !== undefined && payload.stageLevel !== null) {
    const lvl = Math.round(Number(payload.stageLevel));
    if (Number.isFinite(lvl) && lvl >= 1 && lvl <= 10) {
      stageLevel = lvl;
    }
  }

  const speciesId = sanitizeToken(payload.speciesId, 32, /^[a-zA-Z0-9_-]+$/);
  const uiTheme = sanitizeToken(payload.uiTheme, 32, /^[a-zA-Z0-9_-]+$/);
  const llmModel = sanitizeToken(payload.llmModel, 64, /^[a-zA-Z0-9._:/-]+$/);
  const runMode = sanitizeToken(payload.runMode, 32, /^[a-zA-Z0-9_-]+$/);

  const existing = devicesMap.get(anonId);
  const isNewDevice = !existing;
  let device;

  if (isNewDevice) {
    device = {
      firstSeenAt: now,
      lastSeenAt: now,
      firstDate: today,
      lastDate: today,
      appVersion: appVersion || 'unknown',
      platform,
      totalDurationSec: durationSec,
      totalSessions: 1,
      totalEvents: 1,
      stageLevel,
      speciesId,
      uiTheme,
      llmModel,
      runMode,
      activated: event === 'activate',
      onboardingDone: feature === 'onboarding_done',
    };
  } else {
    // Move to end of Map to maintain LRU recency order
    devicesMap.delete(anonId);
    const isNewSession = event === 'activate' || now - existing.lastSeenAt > SESSION_GAP_MS;
    device = {
      ...existing,
      lastSeenAt: now,
      lastDate: today,
      appVersion: appVersion || existing.appVersion,
      platform: payload.platform ? platform : existing.platform,
      totalDurationSec: existing.totalDurationSec + durationSec,
      totalSessions: existing.totalSessions + (isNewSession ? 1 : 0),
      totalEvents: existing.totalEvents + 1,
      stageLevel: stageLevel !== null ? stageLevel : existing.stageLevel,
      speciesId: speciesId || existing.speciesId,
      uiTheme: uiTheme || existing.uiTheme,
      llmModel: llmModel || existing.llmModel,
      runMode: runMode || existing.runMode,
      activated: existing.activated || event === 'activate',
      onboardingDone: existing.onboardingDone || feature === 'onboarding_done',
    };
  }

  devicesMap.set(anonId, device);
  evictLruIfNeeded();

  // Update China-date daily aggregate
  const daily = getOrCreateDaily(today);
  if (isNewDevice) {
    daily.newDevices += 1;
  }
  daily.activeDeviceIds.add(anonId);
  if (durationSec > 0) {
    daily.totalDurationSec += durationSec;
  }
  if (feature) {
    daily.featureCounts[feature] = (daily.featureCounts[feature] || 0) + 1;
  }

  dirtyDevices = true;
  dirtyDaily = true;
  scheduleFlush();

  return { ok: true };
}

function buildDistribution(countsObj, totalBase) {
  const denom = Math.max(1, totalBase);
  return Object.entries(countsObj)
    .map(([key, count]) => ({
      key,
      count,
      pct: round1((count / denom) * 100),
    }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/**
 * Compute real-time anonymized product analytics KPIs and breakdowns.
 */
export function getTelemetryDashboardData() {
  const now = Date.now();
  const today = toChinaDateString(now);
  const last7Dates = getLastNDatesChina(7, now);
  const last14Dates = getLastNDatesChina(14, now);

  const todayDaily = dailyMap.get(today);
  const todayNewDevices = todayDaily ? todayDaily.newDevices : 0;
  const todayActiveDevices = todayDaily ? todayDaily.activeDeviceIds.size : 0;
  const todayDurationSec = todayDaily ? todayDaily.totalDurationSec : 0;

  // WAU: union of active anonymous IDs across the last 7 China calendar days
  const wauSet = new Set();
  for (const d of last7Dates) {
    const rec = dailyMap.get(d);
    if (!rec) continue;
    for (const id of rec.activeDeviceIds) {
      wauSet.add(id);
    }
  }
  const last7dActiveDevices = wauSet.size;

  // Per-device aggregations
  let onlineNowDevices = 0;
  let onboardingDoneCount = 0;
  let totalDurationSecAll = 0;

  let eligibleD1 = 0;
  let retainedD1 = 0;
  let eligibleD7 = 0;
  let retainedD7 = 0;

  const stageCounts = {};
  const speciesCounts = {};
  const themeCounts = {};
  const modelCounts = {};
  const versionCounts = {};
  const runModeCounts = {};
  const platformCounts = {};

  const deviceEntries = [];

  for (const [anonId, d] of devicesMap.entries()) {
    deviceEntries.push([anonId, d]);

    if (now - d.lastSeenAt <= ONLINE_WINDOW_MS) {
      onlineNowDevices += 1;
    }
    if (d.onboardingDone) {
      onboardingDoneCount += 1;
    }
    totalDurationSecAll += d.totalDurationSec || 0;

    // Clean cohort retention from firstDate vs lastDate
    const ageDays = dateDiffDays(d.firstDate, today);
    const spanDays = dateDiffDays(d.firstDate, d.lastDate);
    if (ageDays >= 1) {
      eligibleD1 += 1;
      if (spanDays >= 1) retainedD1 += 1;
    }
    if (ageDays >= 7) {
      eligibleD7 += 1;
      if (spanDays >= 7) retainedD7 += 1;
    }

    const stageKey = d.stageLevel ? `Stage ${d.stageLevel}` : '未上报';
    stageCounts[stageKey] = (stageCounts[stageKey] || 0) + 1;

    const speciesKey = d.speciesId || '未上报';
    speciesCounts[speciesKey] = (speciesCounts[speciesKey] || 0) + 1;

    const themeKey = d.uiTheme || '未上报';
    themeCounts[themeKey] = (themeCounts[themeKey] || 0) + 1;

    const modelKey = d.llmModel || '未上报';
    modelCounts[modelKey] = (modelCounts[modelKey] || 0) + 1;

    const versionKey = d.appVersion || 'unknown';
    versionCounts[versionKey] = (versionCounts[versionKey] || 0) + 1;

    const runModeKey = d.runMode || '未上报';
    runModeCounts[runModeKey] = (runModeCounts[runModeKey] || 0) + 1;

    const platformKey = d.platform || 'web';
    platformCounts[platformKey] = (platformCounts[platformKey] || 0) + 1;
  }

  const totalActivatedDevices = devicesMap.size;
  const onboardingCompletionRate =
    totalActivatedDevices > 0 ? round1((onboardingDoneCount / totalActivatedDevices) * 100) : 0;
  const retentionD1Pct = eligibleD1 > 0 ? round1((retainedD1 / eligibleD1) * 100) : 0;
  const retentionD7Pct = eligibleD7 > 0 ? round1((retainedD7 / eligibleD7) * 100) : 0;
  const avgDailyMinutesPerActiveUser =
    todayActiveDevices > 0 ? round1(todayDurationSec / 60 / todayActiveDevices) : 0;
  const totalUsageHours = round1(totalDurationSecAll / 3600);

  // 14-day trend
  const trend14Days = last14Dates.map((date) => {
    const rec = dailyMap.get(date);
    const dau = rec ? rec.activeDeviceIds.size : 0;
    const newDevices = rec ? rec.newDevices : 0;
    const avgMinutes = rec && dau > 0 ? round1(rec.totalDurationSec / 60 / dau) : 0;
    return {
      date,
      newDevices,
      dau,
      avgMinutes,
    };
  });

  // Feature breakdown aggregated across all recorded days
  const totalFeatureCounts = {};
  let totalFeatureEvents = 0;
  for (const rec of dailyMap.values()) {
    for (const [feature, count] of Object.entries(rec.featureCounts || {})) {
      totalFeatureCounts[feature] = (totalFeatureCounts[feature] || 0) + count;
      totalFeatureEvents += count;
    }
  }
  const featureBreakdown = Object.entries(totalFeatureCounts)
    .map(([feature, count]) => ({
      feature,
      count,
      pct: totalFeatureEvents > 0 ? round1((count / totalFeatureEvents) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count || a.feature.localeCompare(b.feature));

  // Latest 15 anonymized active devices (Map keeps most recently updated at end, still sort defensively)
  const recentDevices = deviceEntries
    .sort((a, b) => (b[1].lastSeenAt || 0) - (a[1].lastSeenAt || 0))
    .slice(0, 15)
    .map(([anonId, d]) => ({
      anonId: maskAnonId(anonId),
      appVersion: d.appVersion,
      platform: d.platform,
      stageLevel: d.stageLevel,
      speciesId: d.speciesId,
      uiTheme: d.uiTheme,
      llmModel: d.llmModel,
      runMode: d.runMode,
      totalMinutes: round1((d.totalDurationSec || 0) / 60),
      totalSessions: d.totalSessions || 1,
      onboardingDone: Boolean(d.onboardingDone),
      firstDate: d.firstDate,
      lastSeenAt: d.lastSeenAt,
    }));

  return {
    generatedAt: now,
    todayDate: today,
    totalActivatedDevices,
    todayNewDevices,
    todayActiveDevices,
    last7dActiveDevices,
    onlineNowDevices,
    onboardingCompletionRate,
    retentionD1Pct,
    retentionD7Pct,
    retentionD1Cohort: eligibleD1,
    retentionD7Cohort: eligibleD7,
    avgDailyMinutesPerActiveUser,
    totalUsageHours,
    trend14Days,
    featureBreakdown,
    stageDistribution: buildDistribution(stageCounts, totalActivatedDevices),
    speciesDistribution: buildDistribution(speciesCounts, totalActivatedDevices),
    themeDistribution: buildDistribution(themeCounts, totalActivatedDevices),
    modelDistribution: buildDistribution(modelCounts, totalActivatedDevices),
    versionDistribution: buildDistribution(versionCounts, totalActivatedDevices),
    runModeDistribution: buildDistribution(runModeCounts, totalActivatedDevices),
    platformDistribution: buildDistribution(platformCounts, totalActivatedDevices),
    recentDevices,
  };
}
