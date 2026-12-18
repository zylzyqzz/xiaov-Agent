import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sanitizeTenantId, tenantFilePath } from './tenantContext.mjs';
import { fetchLiveWeather } from '../tools/weather.mjs';
import { fetchReadableWebpage, runSmartSearch } from '../tools/smartSearch.mjs';

const VALID_KINDS = new Set(['news', 'weather', 'webpage', 'custom']);
const MAX_WATCHES_PER_TENANT = 20;
const MAX_ALERTS_PER_TENANT = 30;
const MIN_INTERVAL_MINUTES = 5;
const MAX_INTERVAL_MINUTES = 1440;
const DEFAULT_INTERVAL_MINUTES = 30;

const USERS_DIR = path.resolve(import.meta.dirname, '..', 'data', 'users');

function getWatchesPath() {
  return tenantFilePath('watches.json');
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
  fs.writeFileSync(filePath, JSON.stringify(list, null, 2), 'utf8');
}

function clampIntervalMinutes(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_INTERVAL_MINUTES;
  return Math.max(MIN_INTERVAL_MINUTES, Math.min(MAX_INTERVAL_MINUTES, Math.round(n)));
}

function normalizeKind(rawKind, query = '', title = '') {
  const k = String(rawKind || '').trim().toLowerCase();
  if (VALID_KINDS.has(k)) return k;
  if (/^https?:\/\//i.test(String(query || '').trim())) return 'webpage';
  if (/(天气|气温|降雨|下雨|台风|空气质量)/.test(`${title} ${query}`)) return 'weather';
  return 'news';
}

function computeFingerprint(text) {
  return crypto
    .createHash('sha1')
    .update(String(text || '').trim())
    .digest('hex')
    .slice(0, 12);
}

function sanitizeWatchItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const query = String(raw.query || '').trim();
  const title = String(raw.title || query).trim();
  if (!query && !title) return null;

  const now = Date.now();
  const intervalMinutes = clampIntervalMinutes(raw.intervalMinutes);
  const createdAt = Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : now;
  const lastCheckedAt =
    raw.lastCheckedAt !== null && raw.lastCheckedAt !== undefined && Number.isFinite(Number(raw.lastCheckedAt))
      ? Number(raw.lastCheckedAt)
      : null;
  const nextCheckAt = Number.isFinite(Number(raw.nextCheckAt))
    ? Number(raw.nextCheckAt)
    : now + intervalMinutes * 60_000;

  return {
    id: String(raw.id || `watch_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`),
    title: title.slice(0, 80),
    kind: normalizeKind(raw.kind, query, title),
    query: (query || title).slice(0, 320),
    intervalMinutes,
    active: raw.active !== false,
    lastCheckedAt,
    nextCheckAt,
    lastFingerprint: String(raw.lastFingerprint || ''),
    lastSummary: String(raw.lastSummary || ''),
    hitCount: Number.isFinite(Number(raw.hitCount)) ? Math.max(0, Math.round(Number(raw.hitCount))) : 0,
    createdAt,
  };
}

function sanitizeAlertItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const summary = String(raw.summary || '').trim();
  if (!summary) return null;
  const item = {
    id: String(raw.id || `alert_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`),
    watchId: String(raw.watchId || ''),
    title: String(raw.title || 'Moss 监控提醒').trim().slice(0, 80),
    summary: summary.slice(0, 400),
    badge: String(raw.badge || '持续监控提醒').trim().slice(0, 60),
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
    read: Boolean(raw.read),
  };
  if (raw.url && /^https?:\/\//i.test(String(raw.url).trim())) {
    item.url = String(raw.url).trim();
  }
  return item;
}

function saveWatches(watches) {
  writeJsonArray(getWatchesPath(), watches.slice(0, MAX_WATCHES_PER_TENANT));
}

function readAllAlerts() {
  return readJsonArray(getAlertsPath())
    .map(sanitizeAlertItem)
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt);
}

function appendAlert(alert) {
  const existing = readAllAlerts();
  const next = [alert, ...existing].slice(0, MAX_ALERTS_PER_TENANT);
  writeJsonArray(getAlertsPath(), next);
  return alert;
}

export function listWatches() {
  return readJsonArray(getWatchesPath())
    .map(sanitizeWatchItem)
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function createWatch({ title, kind, query, intervalMinutes } = {}) {
  const cleanQuery = String(query || title || '').trim().slice(0, 320);
  const cleanTitle = String(title || cleanQuery).trim().slice(0, 80);
  if (!cleanQuery) {
    throw new Error('监控目标 query 不能为空');
  }

  const now = Date.now();
  const safeInterval = clampIntervalMinutes(intervalMinutes);
  const safeKind = normalizeKind(kind, cleanQuery, cleanTitle);

  const watch = {
    id: `watch_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    title: cleanTitle,
    kind: safeKind,
    query: cleanQuery,
    intervalMinutes: safeInterval,
    active: true,
    lastCheckedAt: null,
    nextCheckAt: now + safeInterval * 60_000,
    lastFingerprint: '',
    lastSummary: '',
    hitCount: 0,
    createdAt: now,
  };

  const watches = listWatches();
  const next = [watch, ...watches].slice(0, MAX_WATCHES_PER_TENANT);
  saveWatches(next);
  return watch;
}

export function deleteWatch(id) {
  const targetId = String(id || '').trim();
  const watches = listWatches();
  const idx = watches.findIndex((w) => String(w.id) === targetId);
  if (idx < 0) {
    return { deleted: false, watch: null };
  }
  const [removed] = watches.splice(idx, 1);
  saveWatches(watches);
  return { deleted: true, watch: removed };
}

export function toggleWatch(id, active) {
  const targetId = String(id || '').trim();
  const watches = listWatches();
  const idx = watches.findIndex((w) => String(w.id) === targetId);
  if (idx < 0) return null;

  const current = watches[idx];
  const nextActive = typeof active === 'boolean' ? active : !current.active;
  const now = Date.now();
  const updated = {
    ...current,
    active: nextActive,
    nextCheckAt:
      nextActive && (!current.nextCheckAt || current.nextCheckAt <= now)
        ? now + current.intervalMinutes * 60_000
        : current.nextCheckAt,
  };
  watches[idx] = updated;
  saveWatches(watches);
  return updated;
}

export function listUnreadAlerts() {
  return readAllAlerts().filter((a) => !a.read);
}

export function markAlertsRead(ids) {
  const alerts = readAllAlerts();
  const hasFilter = Array.isArray(ids) && ids.length > 0;
  const idSet = hasFilter ? new Set(ids.map((x) => String(x))) : null;

  let marked = 0;
  const updated = alerts.map((a) => {
    if (!a.read && (!idSet || idSet.has(String(a.id)))) {
      marked++;
      return { ...a, read: true };
    }
    return a;
  });

  if (marked > 0) {
    writeJsonArray(getAlertsPath(), updated);
  }
  return { ok: true, marked };
}

function buildWeatherSummary(weather) {
  const tempPart = weather.tempC !== null && weather.tempC !== undefined ? `${weather.tempC}°C` : '--°C';
  const feelsPart =
    weather.feelsLikeC !== null && weather.feelsLikeC !== undefined ? `（体感 ${weather.feelsLikeC}°C）` : '';
  const rainPart = Number(weather.rainChance) > 0 ? `，降水概率 ${weather.rainChance}%` : '';
  const tip = String(weather.umbrellaTip || weather.dressingTip || '').trim();
  return `${weather.city}当前 ${tempPart} ${weather.condition}${feelsPart}${rainPart}。${tip}`.trim();
}

function persistUpdatedWatch(updatedWatch) {
  const watches = listWatches();
  const idx = watches.findIndex((w) => String(w.id) === String(updatedWatch.id));
  if (idx >= 0) {
    watches[idx] = updatedWatch;
    saveWatches(watches);
  }
}

export async function executeWatchCheck(watchInput, { forceAlert = false, silentBaseline = false } = {}) {
  const watches = listWatches();
  const targetWatch =
    typeof watchInput === 'string'
      ? watches.find((w) => String(w.id) === watchInput)
      : watches.find((w) => String(w.id) === String(watchInput?.id)) || sanitizeWatchItem(watchInput);

  if (!targetWatch) {
    return { changed: false, alert: null, watch: null, error: '未找到对应的监控任务' };
  }

  const now = Date.now();
  const nextCheckAt = now + clampIntervalMinutes(targetWatch.intervalMinutes) * 60_000;

  let summary = '';
  let badge = `监控更新 · ${targetWatch.title.slice(0, 12)}`;
  let url = undefined;
  let fetchError = null;

  try {
    if (targetWatch.kind === 'weather') {
      const weather = await fetchLiveWeather(targetWatch.query);
      if (weather?.ok) {
        summary = buildWeatherSummary(weather);
        badge = `天气监控 · ${weather.city} ${weather.tempC ?? '--'}°C ${weather.condition}`.slice(0, 48);
      } else {
        fetchError = weather?.error || '实时天气获取失败';
      }
    } else if (targetWatch.kind === 'webpage' && /^https?:\/\//i.test(targetWatch.query)) {
      const page = await fetchReadableWebpage(targetWatch.query);
      if (page?.ok) {
        const headline = String(page.title || targetWatch.title).trim();
        const lead = String(page.content || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 140);
        summary = `${headline}${lead ? `：${lead}${page.content.length > 140 ? '…' : ''}` : ''}`;
        url = page.finalUrl || targetWatch.query;
        badge = `网页监控 · ${targetWatch.title.slice(0, 12)}`;
      } else {
        fetchError = page?.error || '网页读取失败';
      }
    } else {
      const search = await runSmartSearch(targetWatch.query, { limit: 3 });
      const results = Array.isArray(search?.results) ? search.results : [];
      if (search?.ok && results.length > 0) {
        const top = results[0];
        const snippet = String(top.snippet || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 100);
        const secondTitle = results[1]?.title ? `；另讯：${String(results[1].title).trim().slice(0, 36)}` : '';
        summary = `${String(top.title || '').trim()}${snippet ? ` — ${snippet}` : ''}${secondTitle}`;
        url = top.url || search.topUrl || undefined;
        badge = `动态追踪 · ${targetWatch.title.slice(0, 12)}`;
      } else if (forceAlert) {
        summary = `暂未检索到关于「${targetWatch.title}」的最新公开更新，Moss 会继续帮你盯着。`;
        url = search?.topUrl || undefined;
        badge = `巡检汇报 · ${targetWatch.title.slice(0, 12)}`;
      } else {
        fetchError = '未检索到可比对的最新结果';
      }
    }
  } catch (err) {
    fetchError = err?.message || '监控巡检执行异常';
  }

  if (!summary) {
    const failedWatch = {
      ...targetWatch,
      lastCheckedAt: now,
      nextCheckAt,
    };
    persistUpdatedWatch(failedWatch);
    return { changed: false, alert: null, watch: failedWatch, error: fetchError || '监控检查暂无结果' };
  }

  const fp = computeFingerprint(summary);
  const prevFp = String(targetWatch.lastFingerprint || '');
  const hasChange = Boolean(forceAlert || (prevFp && prevFp !== fp) || !prevFp);

  if (silentBaseline && !forceAlert) {
    const baselineWatch = {
      ...targetWatch,
      lastCheckedAt: now,
      nextCheckAt,
      lastFingerprint: fp,
      lastSummary: summary,
    };
    persistUpdatedWatch(baselineWatch);
    return { changed: false, alert: null, watch: baselineWatch, url };
  }

  const updatedWatch = {
    ...targetWatch,
    lastCheckedAt: now,
    nextCheckAt,
    lastFingerprint: fp,
    lastSummary: summary,
    hitCount: hasChange ? (Number(targetWatch.hitCount) || 0) + 1 : Number(targetWatch.hitCount) || 0,
  };
  persistUpdatedWatch(updatedWatch);

  if (!hasChange) {
    return { changed: false, alert: null, watch: updatedWatch };
  }

  const alert = {
    id: `alert_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    watchId: updatedWatch.id,
    title: updatedWatch.title,
    summary,
    badge,
    ...(url ? { url } : {}),
    createdAt: now,
    read: false,
  };
  appendAlert(alert);

  return { changed: true, alert, watch: updatedWatch };
}

export async function runDueWatchesForTenant(onAlert) {
  const now = Date.now();
  const due = listWatches().filter((w) => w.active && Number(w.nextCheckAt || 0) <= now);
  if (due.length === 0) {
    return { checkedCount: 0, alerts: [] };
  }

  const triggeredAlerts = [];
  for (const watch of due) {
    try {
      const result = await executeWatchCheck(watch, { forceAlert: false });
      if (result.changed && result.alert) {
        triggeredAlerts.push(result.alert);
        if (typeof onAlert === 'function') {
          await onAlert(result.alert, result.watch);
        }
      }
    } catch (err) {
      console.error('[Watch check error]', watch.id, err?.message || err);
    }
  }

  return { checkedCount: due.length, alerts: triggeredAlerts };
}

export function listAllTenantIds() {
  const ids = new Set(['default']);
  try {
    if (fs.existsSync(USERS_DIR)) {
      const entries = fs.readdirSync(USERS_DIR, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const safe = sanitizeTenantId(entry.name);
        if (safe !== 'default' && safe === entry.name.toLowerCase()) {
          ids.add(safe);
        }
      }
    }
  } catch (err) {
    console.error('[listAllTenantIds error]', err?.message || err);
  }
  return [...ids];
}
