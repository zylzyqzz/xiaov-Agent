import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { getProfile, getReminders, getTasks, saveProfile, saveReminders, saveTasks } from './harness/store.mjs';
import {
  extractTenantIdFromRequest,
  getCurrentTenantId,
  runWithTenant,
} from './harness/tenantContext.mjs';
import {
  abortActiveTurn,
  getActiveTurnStatus,
  resumeAgentTurnWithClientTools,
  resumeAgentTurnWithInteraction,
  runAgentTurn,
  steerActiveTurn,
} from './harness/agentLoop.mjs';
import {
  createSchedule,
  deleteSchedule,
  listSchedules,
  startScheduleLoop,
  triggerScheduleNow,
  updateSchedule,
} from './harness/scheduleEngine.mjs';
import {
  deleteConnector,
  listConnectors,
  loadConnectorTools,
  probeConnector,
  upsertConnector,
} from './harness/mcpConnectorHub.mjs';
import { listSkillCatalog } from './harness/skillsCatalog.mjs';
import {
  deleteDeliverable,
  getDeliverableFile,
  listDeliverables,
} from './tools/deliverablesEngine.mjs';
import { getDshStatus } from './harness/dshBridge.mjs';
import { executeComputerUseTool, getComputerUseState, resetEmergencyStop } from './tools/computerUse.mjs';
import { listPendingConfirmations, resolvePendingConfirmation } from './tools/visionComputerUse.mjs';
import {
  deleteSpeaker,
  enrollSpeaker,
  getVoiceprintEngineInfo,
  listSpeakers,
  setSpeakerEnabled,
  verifySpeaker,
} from './voice/voiceprintEngine.mjs';
import { QWEN_VOICES, synthesizeQwen3Tts } from './voice/qwen3Tts.mjs';
import { transcribeQwen3Asr } from './voice/qwen3Asr.mjs';
import { analyzeImageAndSearch } from './tools/visionSearch.mjs';
import {
  getPublicSpeciesStages,
  getPublicStageManifest,
  getStageSpec,
  listPublicSpecies,
  normalizeSpeciesId,
} from './evolution/speciesCatalog.mjs';
import {
  addMemoryFact,
  appendChatTurns,
  clearChatHistory,
  deleteMemoryFact,
  getChatHistory,
  listMemories,
} from './harness/memoryEngine.mjs';
import {
  PREVIEW_DURATION_MS,
  awardXp,
  getEffectiveStageLevel,
  getEvolutionState,
  getPreviewRemainingSec,
  recordCareInteraction,
  resetEvolution,
  setEvolutionSpecies,
  setPreviewStageOverride,
} from './evolution/xpStore.mjs';
import { getQuotaStatus, recordUsage } from './harness/quotaStore.mjs';
import {
  createWatch,
  deleteWatch,
  executeWatchCheck,
  listAllTenantIds,
  listUnreadAlerts,
  listWatches,
  markAlertsRead,
  runDueWatchesForTenant,
  toggleWatch,
} from './harness/watchManager.mjs';
import {
  getTelemetryDashboardData,
  recordTelemetryEvent,
} from './harness/telemetryStore.mjs';

// Load server/.env cleanly (zero external dotenv dependency needed)
const envPath = path.resolve(import.meta.dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const PORT = Number(process.env.PORT || 3456);
const STATIC_DIR = path.resolve(import.meta.dirname, '..', 'mobile', 'dist');
const WEBSITE_DIR = path.resolve(import.meta.dirname, '..', 'website');
const BRAND_DIR = path.resolve(import.meta.dirname, '..', 'assets', 'brand');
const RELEASE_DIR = path.resolve(import.meta.dirname, '..', 'release');
const APK_CANDIDATES = [
  'Voo-v5.0.1-opensource-release.apk',
  'Voo-v5.0.0-opensource-release.apk',
  'Voo-v4.1.0-release.apk',
  'Voo-v4.0.2-release.apk',
  'Voo-v4.0.1-release.apk',
  'Voo-v4.0.0-release.apk',
  'Voo-v3.3.0-release.apk',
  'Moss-v3.3.0-release.apk',
  'Moss-v3.2.0-release.apk',
  'Moss-v3.1.1-release.apk',
  'Moss-v3.1.0-release.apk',
  'Moss-v3.0.0-release.apk',
  'Moss-v3.0.apk',
  'Moss-v2.2.apk',
  'Moss-v2.0.apk',
  'Moss-v1.0.apk',
];
const TUNNEL_INFO_PATH = path.resolve(import.meta.dirname, 'data', 'remote-tunnel.json');

function resolveLatestApk() {
  for (const filename of APK_CANDIDATES) {
    const filePath = path.join(RELEASE_DIR, filename);
    if (fs.existsSync(filePath)) {
      return { filePath, filename };
    }
  }
  return null;
}

function getRemoteTunnelInfo() {
  try {
    if (!fs.existsSync(TUNNEL_INFO_PATH)) return null;
    return JSON.parse(fs.readFileSync(TUNNEL_INFO_PATH, 'utf8'));
  } catch {
    return null;
  }
}

function isLocalOrLanRequest(req) {
  // Public tunnel / reverse proxy headers always force remote Bearer token auth
  if (req.headers['cf-connecting-ip']) return false;
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (/(?:\.trycloudflare\.com|\.lhr\.life|\.localhost\.run|\.ngrok-free\.app)(?::\d+)?$/.test(hostHeader)) {
    return false;
  }
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const remote = fwd || String(req.socket?.remoteAddress || '');
  const ip = remote.replace(/^::ffff:/, '');
  if (!ip || ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('192.168.') || ip.startsWith('10.')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return true;
  return false;
}

function checkRemoteAuth(req, url) {
  const expected = String(process.env.MOSS_ACCESS_TOKEN || '').trim();
  if (!expected) return true;
  // Never add friction on home Wi-Fi / localhost unless client explicitly sends a wrong token
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const queryToken = String(url.searchParams.get('token') || '').trim();
  const supplied = bearer || queryToken;
  if (supplied) return supplied === expected;
  return isLocalOrLanRequest(req);
}

// Connected SSE mobile clients mapped to their isolated tenant/device archive ID
const sseClients = new Map(); // Map<ServerResponse, string>

function broadcastEvent(eventName, data, targetTenantId = null) {
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const [res, clientTenant] of sseClients.entries()) {
    if (targetTenantId && clientTenant !== targetTenantId) continue;
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function hasConnectedSseClient(tenantId) {
  for (const clientTenant of sseClients.values()) {
    if (clientTenant === tenantId) return true;
  }
  return false;
}

async function synthesizeTenantVoice(text) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return null;
  try {
    const profile = getProfile();
    const evolution = getEvolutionState();
    const speciesId = normalizeSpeciesId(profile.speciesId || evolution.speciesId || 'poop_cool');
    const stageSpec = getStageSpec(speciesId, getEffectiveStageLevel(evolution));
    const voice =
      stageSpec.voiceLocked !== false
        ? stageSpec.fixedVoice
        : profile.voice || stageSpec.fixedVoice || 'Bella';
    const fallbackVoice = stageSpec.fallbackVoice || 'Moon';
    const tts = await synthesizeQwen3Tts(cleanText.slice(0, 150), voice, fallbackVoice);
    if (tts?.audioDataUrl) {
      recordUsage('tts');
    }
    return tts?.audioDataUrl || null;
  } catch (err) {
    console.error('[Watch TTS error]', err?.message || err);
    return null;
  }
}

// Background Heartbeat Loop (isolated per active connected tenant)
setInterval(async () => {
  if (sseClients.size === 0) return;
  const activeTenants = new Set(sseClients.values());
  const now = Date.now();

  for (const tenantId of activeTenants) {
    await runWithTenant(tenantId, async () => {
      const profile = getProfile();
      if (!profile.onboarded || !profile.permissions?.proactiveReminders) return;

      const reminders = getReminders();
      const due = reminders.filter((r) => !r.fired && r.fireAt <= now);
      if (due.length === 0) return;

      for (const rem of due) {
        rem.fired = true;
        saveReminders(reminders);
        try {
          const reply = await runAgentTurn({
            userText: `你之前给主人定好的定时提醒到时间了：${rem.message}`,
            profile,
            isProactive: true,
          });
          broadcastEvent('proactive', { ...reply, actionBadge: `定时提醒：${rem.message}` }, tenantId);
        } catch (e) {
          console.error('[Heartbeat reminder error]', tenantId, e.message);
        }
      }
    });
  }
}, 5000);

// V4.0 Persistent Multi-Rule Schedule Engine (DSH-inspired `after/at/every/daily/weekly/cron`)
startScheduleLoop({
  intervalMs: 20_000,
  onFire: async ({ tenantId, schedule, title, summary, speakText, badge, url, alert }) => {
    if (!hasConnectedSseClient(tenantId)) return;
    await runWithTenant(tenantId, async () => {
      const spoken = String(speakText || `${title}：${summary}`).trim();
      const audioDataUrl = await synthesizeTenantVoice(spoken);
      broadcastEvent(
        'watch_alert',
        {
          ...(alert || {}),
          id: alert?.id || `sched_${Date.now()}`,
          scheduleId: schedule?.id || '',
          title,
          summary,
          text: spoken,
          mood: 'celebrate',
          actionBadge: badge || `定时任务：${title}`,
          url: url || undefined,
          audioDataUrl,
        },
        tenantId
      );
    });
  },
});

// V3.1 Background Watch Scheduler (checks all tenants every 60s, even when offline)
let watchSchedulerBusy = false;
setInterval(async () => {
  if (watchSchedulerBusy) return;
  watchSchedulerBusy = true;
  try {
    const tenantIds = listAllTenantIds();
    for (const tid of tenantIds) {
      await runWithTenant(tid, () =>
        runDueWatchesForTenant(async (alert) => {
          if (!hasConnectedSseClient(tid)) return;
          const spoken = `${alert.title}有新动态：${alert.summary}`;
          const audioDataUrl = await synthesizeTenantVoice(spoken);
          broadcastEvent(
            'watch_alert',
            {
              ...alert,
              audioDataUrl,
              text: alert.summary,
              mood: 'celebrate',
              actionBadge: alert.badge,
            },
            tid
          );
        })
      );
    }
  } catch (err) {
    console.error('[Watch scheduler error]', err?.message || err);
  } finally {
    watchSchedulerBusy = false;
  }
}, 60_000);

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Moss-Device-Id, X-Admin-Key',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  });
  res.end(JSON.stringify(data));
}

function checkAdminStatsAuth(req, url) {
  const expected = String(process.env.VOO_ADMIN_KEY || 'voo2026').trim();
  if (!expected) return false;
  const queryKey = String(url.searchParams.get('key') || '').trim();
  const headerKey = String(req.headers['x-admin-key'] || '').trim();
  const supplied = headerKey || queryKey;
  return Boolean(supplied && supplied === expected);
}

function renderAdminStatsHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Voo 5.0 实时产品遥测看板</title>
  <style>
    :root {
      --bg: #070b14;
      --bg-elev: rgba(17, 24, 39, 0.78);
      --bg-card: rgba(20, 29, 47, 0.86);
      --border: rgba(148, 163, 184, 0.16);
      --border-strong: rgba(56, 189, 248, 0.35);
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --accent2: #a78bfa;
      --green: #34d399;
      --amber: #fbbf24;
      --rose: #fb7185;
      --radius: 16px;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      background:
        radial-gradient(900px 500px at 10% -10%, rgba(56, 189, 248, 0.14), transparent 60%),
        radial-gradient(800px 460px at 90% 0%, rgba(167, 139, 250, 0.14), transparent 60%),
        var(--bg);
      color: var(--text);
      min-height: 100vh;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    .hidden { display: none !important; }

    /* Lock Screen */
    .lock-wrap {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .lock-card {
      width: 100%;
      max-width: 400px;
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 22px;
      padding: 32px 28px;
      backdrop-filter: blur(18px);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
      text-align: center;
    }
    .brand-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 999px;
      background: rgba(56, 189, 248, 0.12);
      border: 1px solid rgba(56, 189, 248, 0.28);
      color: var(--accent);
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.4px;
      margin-bottom: 16px;
    }
    .lock-card h1 {
      font-size: 22px;
      font-weight: 700;
      margin-bottom: 8px;
    }
    .lock-card p {
      font-size: 13px;
      color: var(--muted);
      margin-bottom: 22px;
    }
    .lock-form { display: flex; flex-direction: column; gap: 12px; }
    .lock-input {
      width: 100%;
      padding: 12px 14px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: rgba(7, 11, 20, 0.72);
      color: var(--text);
      font-size: 15px;
      outline: none;
      transition: border-color 0.2s;
    }
    .lock-input:focus { border-color: var(--accent); }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 10px 16px;
      border-radius: 12px;
      border: 1px solid transparent;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.18s ease;
    }
    .btn-primary {
      background: linear-gradient(135deg, #38bdf8, #818cf8);
      color: #06101f;
      padding: 12px 18px;
      font-size: 14px;
    }
    .btn-primary:hover { filter: brightness(1.08); transform: translateY(-1px); }
    .btn-ghost {
      background: rgba(148, 163, 184, 0.1);
      border-color: var(--border);
      color: var(--text);
    }
    .btn-ghost:hover { border-color: var(--border-strong); background: rgba(56, 189, 248, 0.12); }
    .lock-err {
      min-height: 18px;
      font-size: 12px;
      color: var(--rose);
      margin-top: 4px;
    }

    /* Dashboard Layout */
    .container {
      max-width: 1320px;
      margin: 0 auto;
      padding: 22px 20px 44px;
    }
    .topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 22px;
      padding: 16px 20px;
      border-radius: var(--radius);
      background: var(--bg-card);
      border: 1px solid var(--border);
      backdrop-filter: blur(16px);
    }
    .topbar-left { display: flex; flex-direction: column; gap: 4px; }
    .topbar-title {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 20px;
      font-weight: 700;
    }
    .live-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--green);
      box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.7);
      animation: pulse 2s infinite;
    }
    @keyframes pulse {
      0% { box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.7); }
      70% { box-shadow: 0 0 0 9px rgba(52, 211, 153, 0); }
      100% { box-shadow: 0 0 0 0 rgba(52, 211, 153, 0); }
    }
    .topbar-sub { font-size: 12px; color: var(--muted); }
    .topbar-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }
    .toggle-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      border-radius: 12px;
      background: rgba(148, 163, 184, 0.08);
      border: 1px solid var(--border);
      font-size: 12px;
      color: var(--muted);
      cursor: pointer;
      user-select: none;
    }
    .toggle-pill input { accent-color: var(--accent); cursor: pointer; }

    /* KPI Grid */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(172px, 1fr));
      gap: 14px;
      margin-bottom: 20px;
    }
    .kpi-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 16px 18px;
      position: relative;
      overflow: hidden;
    }
    .kpi-card::after {
      content: "";
      position: absolute;
      inset: 0 0 auto 0;
      height: 2px;
      background: linear-gradient(90deg, var(--kpi-color, var(--accent)), transparent);
      opacity: 0.85;
    }
    .kpi-label {
      font-size: 12px;
      color: var(--muted);
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }
    .kpi-value {
      font-size: 28px;
      font-weight: 700;
      letter-spacing: -0.5px;
      font-variant-numeric: tabular-nums;
    }
    .kpi-sub {
      margin-top: 6px;
      font-size: 11px;
      color: var(--muted);
    }

    /* Main Panels */
    .grid-2 {
      display: grid;
      grid-template-columns: 1.55fr 1fr;
      gap: 16px;
      margin-bottom: 18px;
    }
    .grid-3 {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
      margin-bottom: 18px;
    }
    @media (max-width: 980px) {
      .grid-2, .grid-3 { grid-template-columns: 1fr; }
    }
    .panel {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 18px 20px;
    }
    .panel-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 14px;
    }
    .panel-title { font-size: 15px; font-weight: 600; }
    .panel-meta { font-size: 12px; color: var(--muted); }

    /* 14-Day Bar Chart */
    .chart-legend {
      display: flex;
      gap: 14px;
      font-size: 12px;
      color: var(--muted);
    }
    .legend-dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 3px;
      margin-right: 5px;
      vertical-align: middle;
    }
    .bar-chart {
      display: grid;
      grid-template-columns: repeat(14, minmax(0, 1fr));
      gap: 8px;
      align-items: end;
      height: 210px;
      padding-top: 22px;
      border-bottom: 1px solid var(--border);
    }
    .bar-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      height: 100%;
      justify-content: flex-end;
      position: relative;
    }
    .bar-pair {
      display: flex;
      align-items: flex-end;
      gap: 3px;
      height: 160px;
      width: 100%;
      justify-content: center;
    }
    .bar {
      width: 42%;
      max-width: 16px;
      min-height: 3px;
      border-radius: 5px 5px 2px 2px;
      transition: height 0.35s ease, filter 0.15s;
    }
    .bar-dau { background: linear-gradient(180deg, #38bdf8, #0284c7); }
    .bar-new { background: linear-gradient(180deg, #c084fc, #7c3aed); }
    .bar-col:hover .bar { filter: brightness(1.25); }
    .bar-date {
      margin-top: 8px;
      font-size: 10px;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .bar-tip {
      display: none;
      position: absolute;
      bottom: calc(100% - 4px);
      left: 50%;
      transform: translateX(-50%);
      background: #0f172a;
      border: 1px solid var(--border-strong);
      border-radius: 10px;
      padding: 7px 10px;
      font-size: 11px;
      white-space: nowrap;
      z-index: 20;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.5);
      pointer-events: none;
    }
    .bar-col:hover .bar-tip { display: block; }

    /* Heatbars & Breakdowns */
    .bar-list { display: flex; flex-direction: column; gap: 11px; }
    .bar-row { display: flex; flex-direction: column; gap: 5px; }
    .bar-row-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
      gap: 8px;
    }
    .bar-row-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .bar-row-val {
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      flex-shrink: 0;
    }
    .track {
      height: 8px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.12);
      overflow: hidden;
    }
    .fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, #38bdf8, #818cf8);
      transition: width 0.35s ease;
    }
    .fill-warm { background: linear-gradient(90deg, #34d399, #38bdf8); }
    .fill-purple { background: linear-gradient(90deg, #a78bfa, #f472b6); }

    /* Table */
    .table-wrap { overflow-x: auto; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    th, td {
      text-align: left;
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
      white-space: nowrap;
    }
    th {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    tr:hover td { background: rgba(56, 189, 248, 0.05); }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      background: rgba(148, 163, 184, 0.14);
      color: var(--text);
    }
    .pill-green { background: rgba(52, 211, 153, 0.15); color: #6ee7b7; }
    .pill-cyan { background: rgba(56, 189, 248, 0.15); color: #7dd3fc; }
    .pill-purple { background: rgba(167, 139, 250, 0.16); color: #c4b5fd; }
    .empty-state {
      text-align: center;
      color: var(--muted);
      font-size: 13px;
      padding: 24px 8px;
    }
    .footer-note {
      margin-top: 22px;
      text-align: center;
      font-size: 12px;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <!-- Auth Lock View -->
  <div id="lockView" class="lock-wrap">
    <div class="lock-card">
      <div class="brand-badge">VOO V5.0 OPEN-SOURCE TELEMETRY</div>
      <h1>产品实时数据看板</h1>
      <p>请输入管理员访问密钥解锁匿名聚合指标（密钥仅保存在当前浏览器会话中）。</p>
      <form id="lockForm" class="lock-form">
        <input id="keyInput" class="lock-input" type="password" placeholder="输入 Admin Key..." autocomplete="current-password" required />
        <button class="btn btn-primary" type="submit">解锁实时看板</button>
        <div id="lockErr" class="lock-err"></div>
      </form>
    </div>
  </div>

  <!-- Main Dashboard View -->
  <div id="dashView" class="container hidden">
    <header class="topbar">
      <div class="topbar-left">
        <div class="topbar-title">
          <span class="live-dot"></span>
          <span>Voo 5.0 实时产品遥测看板</span>
        </div>
        <div id="metaSubtitle" class="topbar-sub">加载中...</div>
      </div>
      <div class="topbar-actions">
        <label class="toggle-pill">
          <input id="autoRefreshToggle" type="checkbox" checked />
          <span id="autoRefreshLabel">自动刷新 (30s)</span>
        </label>
        <button id="refreshBtn" class="btn btn-ghost" type="button">立即刷新</button>
        <button id="logoutBtn" class="btn btn-ghost" type="button">锁定退出</button>
      </div>
    </header>

    <section id="kpiGrid" class="kpi-grid"></section>

    <section class="grid-2">
      <div class="panel">
        <div class="panel-head">
          <div>
            <div class="panel-title">近 14 天活跃 & 新增趋势（北京时间 UTC+8）</div>
            <div class="panel-meta">悬停柱状图查看每日人均使用时长</div>
          </div>
          <div class="chart-legend">
            <span><i class="legend-dot" style="background:#38bdf8"></i>DAU</span>
            <span><i class="legend-dot" style="background:#c084fc"></i>新增设备</span>
          </div>
        </div>
        <div id="trendChart" class="bar-chart"></div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div class="panel-title">核心功能热度排行</div>
          <div id="featureTotalMeta" class="panel-meta">0 次</div>
        </div>
        <div id="featureList" class="bar-list"></div>
      </div>
    </section>

    <section class="grid-3">
      <div class="panel">
        <div class="panel-head"><div class="panel-title">大模型偏好分布</div><div class="panel-meta">按设备</div></div>
        <div id="modelDist" class="bar-list"></div>
      </div>
      <div class="panel">
        <div class="panel-head"><div class="panel-title">宠物进化阶段</div><div class="panel-meta">按设备</div></div>
        <div id="stageDist" class="bar-list"></div>
      </div>
      <div class="panel">
        <div class="panel-head"><div class="panel-title">UI 主题风格</div><div class="panel-meta">按设备</div></div>
        <div id="themeDist" class="bar-list"></div>
      </div>
      <div class="panel">
        <div class="panel-head"><div class="panel-title">物种偏好分布</div><div class="panel-meta">按设备</div></div>
        <div id="speciesDist" class="bar-list"></div>
      </div>
      <div class="panel">
        <div class="panel-head"><div class="panel-title">App 版本分布</div><div class="panel-meta">按设备</div></div>
        <div id="versionDist" class="bar-list"></div>
      </div>
      <div class="panel">
        <div class="panel-head"><div class="panel-title">运行模式分布</div><div class="panel-meta">按设备</div></div>
        <div id="runModeDist" class="bar-list"></div>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div class="panel-title">最近活跃匿名设备（Top 15）</div>
        <div class="panel-meta">仅展示脱敏随机 ID，零个人隐私信息</div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>匿名 ID</th>
              <th>版本 / 平台</th>
              <th>进化阶段</th>
              <th>物种 / 主题</th>
              <th>使用模型</th>
              <th>模式</th>
              <th>累计时长</th>
              <th>引导</th>
              <th>最近活跃</th>
            </tr>
          </thead>
          <tbody id="recentBody"></tbody>
        </table>
      </div>
    </section>

    <footer class="footer-note">
      隐私与开源透明承诺：仅采集可关闭的匿名聚合产品指标，严禁采集 API Key、聊天记录、语音内容、通讯录、短信、定位或任何个人身份信息。
    </footer>
  </div>

  <script>
    (function () {
      const STORAGE_KEY = 'voo_admin_stats_key_v1';
      const FEATURE_LABELS = {
        voice_chat: '语音对话',
        text_chat: '文字对话',
        phone_control: '手机自动操控',
        vision_search: '视觉拍照识别',
        schedule: '定时任务调度',
        care_interact: '宠物养成互动',
        deliverable: '云端交付物',
        onboarding_done: '完成新手引导',
      };

      const lockView = document.getElementById('lockView');
      const dashView = document.getElementById('dashView');
      const lockForm = document.getElementById('lockForm');
      const keyInput = document.getElementById('keyInput');
      const lockErr = document.getElementById('lockErr');
      const autoRefreshToggle = document.getElementById('autoRefreshToggle');
      const autoRefreshLabel = document.getElementById('autoRefreshLabel');
      const refreshBtn = document.getElementById('refreshBtn');
      const logoutBtn = document.getElementById('logoutBtn');

      let adminKey = '';
      let refreshTimer = null;
      let countdown = 30;

      function esc(str) {
        return String(str ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function formatRelTime(ts) {
        if (!ts) return '-';
        const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts)) / 1000));
        if (diffSec < 30) return '刚刚';
        if (diffSec < 60) return diffSec + ' 秒前';
        if (diffSec < 3600) return Math.floor(diffSec / 60) + ' 分钟前';
        if (diffSec < 86400) return Math.floor(diffSec / 3600) + ' 小时前';
        return Math.floor(diffSec / 86400) + ' 天前';
      }

      function showLock(errMsg) {
        stopAutoRefresh();
        dashView.classList.add('hidden');
        lockView.classList.remove('hidden');
        lockErr.textContent = errMsg || '';
        setTimeout(() => keyInput.focus(), 50);
      }

      function showDash() {
        lockView.classList.add('hidden');
        dashView.classList.remove('hidden');
        startAutoRefresh();
      }

      function renderBarList(elId, items, fillClass, labelMap) {
        const el = document.getElementById(elId);
        if (!items || items.length === 0) {
          el.innerHTML = '<div class="empty-state">暂无上报数据</div>';
          return;
        }
        const top = items.slice(0, 8);
        const max = Math.max(1, ...top.map((x) => x.count || 0));
        el.innerHTML = top
          .map((item) => {
            const rawKey = item.feature || item.key || 'unknown';
            const displayLabel = (labelMap && labelMap[rawKey]) ? labelMap[rawKey] + ' (' + rawKey + ')' : rawKey;
            const width = Math.max(3, Math.round(((item.count || 0) / max) * 100));
            return (
              '<div class="bar-row">' +
                '<div class="bar-row-top">' +
                  '<span class="bar-row-label" title="' + esc(displayLabel) + '">' + esc(displayLabel) + '</span>' +
                  '<span class="bar-row-val">' + esc(item.count) + ' · ' + esc(item.pct) + '%</span>' +
                '</div>' +
                '<div class="track"><div class="fill ' + (fillClass || '') + '" style="width:' + width + '%"></div></div>' +
              '</div>'
            );
          })
          .join('');
      }

      function renderDashboard(data) {
        const updatedStr = new Date(data.generatedAt || Date.now()).toLocaleTimeString('zh-CN', { hour12: false });
        document.getElementById('metaSubtitle').textContent =
          '统计日期（UTC+8）：' + esc(data.todayDate || '-') + '  ·  最近刷新：' + updatedStr + '  ·  7日活跃 WAU：' + (data.last7dActiveDevices || 0);

        const kpis = [
          {
            label: '累计激活设备',
            value: data.totalActivatedDevices ?? 0,
            sub: '匿名独立安装数',
            color: '#38bdf8',
          },
          {
            label: '今日新增',
            value: data.todayNewDevices ?? 0,
            sub: '今日首次激活',
            color: '#a78bfa',
          },
          {
            label: '今日活跃 DAU',
            value: data.todayActiveDevices ?? 0,
            sub: '7日活跃 WAU ' + (data.last7dActiveDevices ?? 0),
            color: '#34d399',
          },
          {
            label: '当前在线',
            value: data.onlineNowDevices ?? 0,
            sub: '近 5 分钟内有心跳',
            color: '#22c55e',
          },
          {
            label: '人均使用分钟',
            value: (data.avgDailyMinutesPerActiveUser ?? 0) + 'm',
            sub: '累计总时长 ' + (data.totalUsageHours ?? 0) + ' 小时',
            color: '#fbbf24',
          },
          {
            label: '次日 / 7日留存',
            value: (data.retentionD1Pct ?? 0) + '% / ' + (data.retentionD7Pct ?? 0) + '%',
            sub: '样本 D1:' + (data.retentionD1Cohort ?? 0) + ' / D7:' + (data.retentionD7Cohort ?? 0),
            color: '#f472b6',
          },
          {
            label: '完成引导率',
            value: (data.onboardingCompletionRate ?? 0) + '%',
            sub: '完成首次配置引导占比',
            color: '#60a5fa',
          },
        ];

        document.getElementById('kpiGrid').innerHTML = kpis
          .map(
            (k) =>
              '<div class="kpi-card" style="--kpi-color:' + k.color + '">' +
                '<div class="kpi-label">' + esc(k.label) + '</div>' +
                '<div class="kpi-value">' + esc(k.value) + '</div>' +
                '<div class="kpi-sub">' + esc(k.sub) + '</div>' +
              '</div>'
          )
          .join('');

        // 14-day trend bar chart
        const trend = Array.isArray(data.trend14Days) ? data.trend14Days : [];
        const maxTrend = Math.max(1, ...trend.map((d) => Math.max(d.dau || 0, d.newDevices || 0)));
        document.getElementById('trendChart').innerHTML = trend
          .map((d) => {
            const dauH = d.dau > 0 ? Math.max(6, Math.round((d.dau / maxTrend) * 100)) : 2;
            const newH = d.newDevices > 0 ? Math.max(6, Math.round((d.newDevices / maxTrend) * 100)) : 2;
            const shortDate = String(d.date || '').slice(5);
            return (
              '<div class="bar-col">' +
                '<div class="bar-tip">' +
                  '<div><strong>' + esc(d.date) + '</strong></div>' +
                  '<div>DAU：' + esc(d.dau) + ' · 新增：' + esc(d.newDevices) + '</div>' +
                  '<div>人均时长：' + esc(d.avgMinutes) + ' 分钟</div>' +
                '</div>' +
                '<div class="bar-pair">' +
                  '<div class="bar bar-dau" style="height:' + dauH + '%"></div>' +
                  '<div class="bar bar-new" style="height:' + newH + '%"></div>' +
                '</div>' +
                '<div class="bar-date">' + esc(shortDate) + '</div>' +
              '</div>'
            );
          })
          .join('');

        // Features
        const feats = Array.isArray(data.featureBreakdown) ? data.featureBreakdown : [];
        const totalFeats = feats.reduce((acc, f) => acc + (f.count || 0), 0);
        document.getElementById('featureTotalMeta').textContent = '累计 ' + totalFeats + ' 次';
        renderBarList('featureList', feats, 'fill-warm', FEATURE_LABELS);

        // Distributions
        renderBarList('modelDist', data.modelDistribution, '');
        renderBarList('stageDist', data.stageDistribution, 'fill-warm');
        renderBarList('themeDist', data.themeDistribution, 'fill-purple');
        renderBarList('speciesDist', data.speciesDistribution, 'fill-warm');
        renderBarList('versionDist', data.versionDistribution, '');
        renderBarList('runModeDist', data.runModeDistribution, 'fill-purple');

        // Recent devices
        const recent = Array.isArray(data.recentDevices) ? data.recentDevices : [];
        const tbody = document.getElementById('recentBody');
        if (recent.length === 0) {
          tbody.innerHTML = '<tr><td colspan="9" class="empty-state">暂无活跃设备上报</td></tr>';
        } else {
          tbody.innerHTML = recent
            .map((r) => {
              const online = Date.now() - Number(r.lastSeenAt || 0) <= 5 * 60 * 1000;
              return (
                '<tr>' +
                  '<td class="mono">' + (online ? '<span style="color:#34d399">● </span>' : '') + esc(r.anonId) + '</td>' +
                  '<td><span class="pill pill-cyan">' + esc(r.appVersion || '-') + '</span> <span class="pill">' + esc(r.platform || '-') + '</span></td>' +
                  '<td>' + (r.stageLevel ? 'Stage ' + esc(r.stageLevel) : '-') + '</td>' +
                  '<td>' + esc(r.speciesId || '-') + ' / ' + esc(r.uiTheme || '-') + '</td>' +
                  '<td class="mono">' + esc(r.llmModel || '-') + '</td>' +
                  '<td><span class="pill pill-purple">' + esc(r.runMode || '-') + '</span></td>' +
                  '<td>' + esc(r.totalMinutes) + ' 分钟 (' + esc(r.totalSessions) + '次)</td>' +
                  '<td>' + (r.onboardingDone ? '<span class="pill pill-green">已完成</span>' : '<span class="pill">未完成</span>') + '</td>' +
                  '<td>' + esc(formatRelTime(r.lastSeenAt)) + '</td>' +
                '</tr>'
              );
            })
            .join('');
        }
      }

      async function fetchStats(key, isInitial) {
        try {
          const resp = await fetch('/api/admin/stats', {
            headers: { 'X-Admin-Key': key },
            cache: 'no-store',
          });
          if (resp.status === 401) {
            sessionStorage.removeItem(STORAGE_KEY);
            adminKey = '';
            showLock(isInitial ? '访问密钥无效，请重新输入。' : '会话已失效，请重新验证密钥。');
            return false;
          }
          const json = await resp.json();
          if (!resp.ok || !json.ok) {
            if (isInitial) lockErr.textContent = json.error || '加载失败';
            return false;
          }
          adminKey = key;
          sessionStorage.setItem(STORAGE_KEY, key);
          showDash();
          renderDashboard(json);
          countdown = 30;
          return true;
        } catch (err) {
          if (isInitial) lockErr.textContent = '网络请求失败，请检查服务是否在线。';
          return false;
        }
      }

      function stopAutoRefresh() {
        if (refreshTimer) {
          clearInterval(refreshTimer);
          refreshTimer = null;
        }
      }

      function startAutoRefresh() {
        stopAutoRefresh();
        countdown = 30;
        refreshTimer = setInterval(() => {
          if (!autoRefreshToggle.checked || !adminKey) {
            autoRefreshLabel.textContent = '自动刷新已暂停';
            return;
          }
          countdown -= 1;
          if (countdown <= 0) {
            countdown = 30;
            fetchStats(adminKey, false);
          }
          autoRefreshLabel.textContent = '自动刷新 (' + countdown + 's)';
        }, 1000);
      }

      lockForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const k = keyInput.value.trim();
        if (!k) return;
        lockErr.textContent = '正在验证...';
        await fetchStats(k, true);
      });

      refreshBtn.addEventListener('click', () => {
        if (adminKey) fetchStats(adminKey, false);
      });

      autoRefreshToggle.addEventListener('change', () => {
        if (autoRefreshToggle.checked) {
          countdown = 30;
          autoRefreshLabel.textContent = '自动刷新 (30s)';
        } else {
          autoRefreshLabel.textContent = '自动刷新已暂停';
        }
      });

      logoutBtn.addEventListener('click', () => {
        sessionStorage.removeItem(STORAGE_KEY);
        adminKey = '';
        keyInput.value = '';
        showLock('');
      });

      // Auto-login via ?key=... (stripped from URL bar) or sessionStorage
      const params = new URLSearchParams(window.location.search);
      const urlKey = (params.get('key') || '').trim();
      if (urlKey) {
        try {
          window.history.replaceState({}, document.title, window.location.pathname);
        } catch {}
        fetchStats(urlKey, true);
      } else {
        const saved = (sessionStorage.getItem(STORAGE_KEY) || '').trim();
        if (saved) {
          fetchStats(saved, true);
        } else {
          showLock('');
        }
      }
    })();
  </script>
</body>
</html>`;
}

function readBody(req, maxBytes = 2_000_000) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let totalBytes = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      totalBytes += Buffer.byteLength(chunk);
      if (totalBytes > maxBytes) {
        rejected = true;
        reject(new Error('Body too large'));
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (rejected) return;
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', (err) => {
      if (!rejected) reject(err);
    });
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.apk': 'application/vnd.android.package-archive',
};

function streamStaticFile(req, res, filePath, cacheControl = '') {
  const ext = path.extname(filePath).toLowerCase();
  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  const contentType = MIME[ext] || 'application/octet-stream';
  const baseHeaders = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
  };
  if (cacheControl) baseHeaders['Cache-Control'] = cacheControl;

  const rangeHeader = req.headers?.range;
  if (rangeHeader && /^bytes=\d*-\d*$/i.test(String(rangeHeader).trim())) {
    const [, startStr, endStr] = String(rangeHeader).trim().match(/^bytes=(\d*)-(\d*)$/i);
    let start = startStr ? Number.parseInt(startStr, 10) : 0;
    let end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;
    if (!startStr && endStr) {
      const suffix = Number.parseInt(endStr, 10);
      start = Math.max(0, totalSize - suffix);
      end = totalSize - 1;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
      res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
      res.end();
      return;
    }
    end = Math.min(end, totalSize - 1);
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      ...baseHeaders,
      'Content-Range': `bytes ${start}-${end}/${totalSize}`,
      'Content-Length': chunkSize,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    ...baseHeaders,
    'Content-Length': totalSize,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

function serveStatic(req, res, pathname) {
  // 1. Official Brand Assets (/brand/*)
  if (pathname.startsWith('/brand/')) {
    const rel = pathname.slice('/brand/'.length).replace(/^\/+/, '');
    const filePath = path.resolve(BRAND_DIR, rel);
    if (filePath.startsWith(BRAND_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return streamStaticFile(req, res, filePath, 'public, max-age=86400');
    }
    res.writeHead(404);
    res.end('Brand asset not found');
    return;
  }

  // 2. Official Landing Website (/ or /index.html or /website/*)
  if (pathname === '/' || pathname === '/index.html') {
    const landingPage = path.join(WEBSITE_DIR, 'index.html');
    if (fs.existsSync(landingPage)) {
      return streamStaticFile(req, res, landingPage, 'no-cache');
    }
  }
  if (pathname.startsWith('/website/')) {
    const rel = pathname.slice('/website/'.length).replace(/^\/+/, '');
    const filePath = path.resolve(WEBSITE_DIR, rel);
    if (filePath.startsWith(WEBSITE_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const cache = ext === '.mp4' || ext === '.jpg' || ext === '.png' ? 'public, max-age=86400' : 'public, max-age=3600';
      return streamStaticFile(req, res, filePath, cache);
    }
  }

  // 3. Built WebApp (/app, /app/*, and Vite assets /assets/*, /audio/*, etc.)
  if (!fs.existsSync(STATIC_DIR)) {
    res.writeHead(404);
    res.end('Frontend dist not built yet');
    return;
  }
  if (pathname === '/app' || pathname === '/app/' || pathname.startsWith('/app/')) {
    return streamStaticFile(req, res, path.join(STATIC_DIR, 'index.html'), 'no-cache');
  }
  const rel = pathname.replace(/^\/+/, '');
  let filePath = path.resolve(STATIC_DIR, rel);
  if (!filePath.startsWith(STATIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(STATIC_DIR, 'index.html');
  }
  return streamStaticFile(req, res, filePath);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const pathname = url.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Moss-Device-Id, X-Admin-Key',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    });
    res.end();
    return;
  }

  const tenantId = extractTenantIdFromRequest(req, url);

  return runWithTenant(tenantId, async () => {
  try {
    // Direct native Android APK download route for easy Wi-Fi / 5G phone install
    if (pathname === '/download/Moss.apk' && (req.method === 'GET' || req.method === 'HEAD')) {
      const apk = resolveLatestApk();
      if (!apk) {
        return sendJson(res, 404, { ok: false, error: 'Moss APK 尚未构建完成。' });
      }
      const stat = fs.statSync(apk.filePath);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Length': stat.size,
        'Content-Disposition': `attachment; filename="${apk.filename}"`,
        'Access-Control-Allow-Origin': '*',
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(apk.filePath).pipe(res);
      return;
    }

    // V5.0 Public version & APK metadata endpoint (used by official website & in-app updater)
    if (pathname === '/api/version' && req.method === 'GET') {
      const apk = resolveLatestApk();
      const apkSizeBytes = apk ? fs.statSync(apk.filePath).size : 0;
      return sendJson(res, 200, {
        ok: true,
        versionCode: 501,
        versionName: '5.0.1',
        minVersionCode: 100,
        releaseDate: '2026-12-18',
        apkUrl: '/download/Moss.apk',
        apkSizeBytes,
        changelog: [
          'V5.0.1 对话丝滑与准点定时大升级：彻底去除括号动作旁白、人设更自然自由、全局单通道防语音重叠、Android 原生后台精准闹钟与悬浮小V 准点主动开口播报',
        ],
      });
    }

    // V5.0 Public Anonymous Product Telemetry ingest (bypasses checkRemoteAuth for open-source APKs)
    if (pathname === '/api/telemetry' && req.method === 'POST') {
      try {
        const body = await readBody(req, 32_768);
        recordTelemetryEvent(body);
        return sendJson(res, 200, { ok: true });
      } catch (err) {
        const status = err?.message === 'Body too large' ? 413 : 400;
        return sendJson(res, status, { ok: false });
      }
    }

    // V5.0 Admin Analytics JSON API (protected by VOO_ADMIN_KEY)
    if (pathname === '/api/admin/stats' && req.method === 'GET') {
      if (!checkAdminStatsAuth(req, url)) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized: invalid admin key' });
      }
      return sendJson(res, 200, { ok: true, ...getTelemetryDashboardData() });
    }

    // V5.0 Self-contained Real-Time Analytics Dashboard UI
    if ((pathname === '/admin/stats' || pathname === '/admin/stats/') && req.method === 'GET') {
      const html = renderAdminStatsHtml();
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(html);
      return;
    }

    // Enforce Bearer/query token on /api/* when accessed via public remote tunnel
    if (pathname.startsWith('/api/') && !checkRemoteAuth(req, url)) {
      return sendJson(res, 401, {
        ok: false,
        code: 'REMOTE_AUTH_REQUIRED',
        error: '公网远程访问需要安全令牌（Access Token），请在 App 设置 → 远程连接家里电脑中填入。',
      });
    }

    if (pathname === '/api/remote-info' && req.method === 'GET') {
      const tunnel = getRemoteTunnelInfo();
      const apk = resolveLatestApk();
      return sendJson(res, 200, {
        ok: true,
        port: PORT,
        apkReady: Boolean(apk),
        apkFilename: apk?.filename || null,
        apkSizeBytes: apk ? fs.statSync(apk.filePath).size : 0,
        tokenConfigured: Boolean(String(process.env.MOSS_ACCESS_TOKEN || '').trim()),
        tunnelUrl: tunnel?.url || null,
        tunnelStartedAt: tunnel?.startedAt || null,
      });
    }

    if (pathname === '/api/quota' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        deviceId: getCurrentTenantId(),
        quota: getQuotaStatus(),
      });
    }

    if (pathname === '/api/health') {
      const dsh = await getDshStatus();
      const evolution = getEvolutionState();
      return sendJson(res, 200, {
        ok: true,
        version: '5.0.1',
        deviceId: getCurrentTenantId(),
        brain: `DeepSeek (${process.env.DEEPSEEK_MODEL || 'deepseek-chat'})`,
        voice: `Alibaba DashScope (${process.env.QWEN_TTS_MODEL || 'qwen3-tts-flash'})`,
        asr: `Alibaba DashScope (${process.env.QWEN_ASR_MODEL || 'qwen3-asr-flash'})`,
        dsh,
        computerUse: getComputerUseState(),
        voices: QWEN_VOICES,
        evolution,
        quota: getQuotaStatus(),
      });
    }

    if (pathname === '/api/state' && req.method === 'GET') {
      const dsh = await getDshStatus();
      const profile = getProfile();
      const evolution = getEvolutionState();
      const speciesId = normalizeSpeciesId(profile.speciesId || evolution.speciesId || 'poop_cool');
      return sendJson(res, 200, {
        deviceId: getCurrentTenantId(),
        profile,
        tasks: getTasks(),
        voices: QWEN_VOICES,
        evolution,
        quota: getQuotaStatus(),
        stages: getPublicSpeciesStages(speciesId),
        speciesCatalog: listPublicSpecies(),
        dsh,
        computerUse: getComputerUseState(),
        pendingConfirmations: listPendingConfirmations(),
        voiceprintEngine: getVoiceprintEngineInfo(),
        speakers: listSpeakers(),
      });
    }

    // Public species catalog & stage manifest (strictly strips server-only systemPromptAddon)
    if (pathname === '/api/species' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        species: listPublicSpecies(),
      });
    }

    const stageManifestMatch = pathname.match(/^\/api\/species\/([^/]+)\/stage\/(\d+)\/manifest$/);
    if (stageManifestMatch && req.method === 'GET') {
      const speciesId = decodeURIComponent(stageManifestMatch[1]);
      const level = Number(stageManifestMatch[2]);
      const manifest = getPublicStageManifest(speciesId, level);
      return sendJson(res, 200, {
        ok: true,
        manifest,
      });
    }

    // Care interaction: pet / feed / daily checkin
    if (pathname === '/api/evolution/interact' && req.method === 'POST') {
      const body = await readBody(req);
      const profile = getProfile();
      const result = recordCareInteraction({
        type: body.type,
        petName: profile.name || 'Moss',
      });
      return sendJson(res, result.ok ? 200 : 400, {
        ...result,
        evolution: result.state,
      });
    }

    // Developer / owner instant 5-stage preview switch (does NOT mutate real XP)
    if (pathname === '/api/evolution/preview' && req.method === 'POST') {
      const body = await readBody(req);
      const level = body.level === undefined ? null : body.level;
      const evolution = setPreviewStageOverride(level);
      const effectiveLevel = getEffectiveStageLevel(evolution);
      const activeStage = getPublicStageManifest(evolution.speciesId, effectiveLevel);
      return sendJson(res, 200, {
        ok: true,
        evolution,
        effectiveStageLevel: effectiveLevel,
        activeStage,
        previewExpiresAt: evolution.previewExpiresAt,
        previewDurationSec: Math.round(PREVIEW_DURATION_MS / 1000),
        previewRemainingSec: getPreviewRemainingSec(evolution),
      });
    }

    // Fresh Lv.1 hatch reset
    if (pathname === '/api/evolution/reset' && req.method === 'POST') {
      const body = await readBody(req);
      const profile = getProfile();
      const targetSpecies = normalizeSpeciesId(body.speciesId || profile.speciesId || 'poop_cool');
      const evolution = resetEvolution(targetSpecies);
      if (body.speciesId) {
        saveProfile({ speciesId: targetSpecies });
      }
      return sendJson(res, 200, {
        ok: true,
        evolution,
        stages: getPublicSpeciesStages(targetSpecies),
      });
    }

    // Optional local/LAN-only helper for testing evolution ceremony cleanly
    if (pathname === '/api/evolution/add-xp' && req.method === 'POST') {
      if (!isLocalOrLanRequest(req)) {
        return sendJson(res, 403, {
          ok: false,
          error: '该进化测试接口仅限本机或局域网调试使用。',
        });
      }
      const body = await readBody(req);
      const profile = getProfile();
      const amount = Number(body.amount ?? 120);
      const resXp = awardXp({
        reason: 'manual',
        amount,
        petName: profile.name || 'Moss',
        bypassRateLimit: true,
      });
      return sendJson(res, 200, {
        ok: true,
        xpGained: resXp.xpGained,
        evolution: resXp.state,
        evolutionEvent: resXp.evolutionEvent,
      });
    }

    if (pathname === '/api/confirmations' && req.method === 'GET') {
      return sendJson(res, 200, { pending: listPendingConfirmations() });
    }

    if (pathname === '/api/confirmations/resolve' && req.method === 'POST') {
      const body = await readBody(req);
      const resConfirm = await resolvePendingConfirmation(
        String(body.id || ''),
        Boolean(body.approved),
        getProfile().permissions
      );
      return sendJson(res, 200, {
        ...resConfirm,
        pending: listPendingConfirmations(),
      });
    }

    if (pathname === '/api/voiceprints' && req.method === 'GET') {
      return sendJson(res, 200, {
        engine: getVoiceprintEngineInfo(),
        speakers: listSpeakers(),
      });
    }

    if (pathname === '/api/voiceprints/enroll' && req.method === 'POST') {
      const body = await readBody(req);
      const enrolled = enrollSpeaker(body);
      return sendJson(res, 200, { enrolled, speakers: listSpeakers() });
    }

    if (pathname === '/api/voiceprints/verify' && req.method === 'POST') {
      const body = await readBody(req);
      const check = verifySpeaker(body);
      return sendJson(res, 200, check);
    }

    if (pathname === '/api/voiceprints/toggle' && req.method === 'POST') {
      const body = await readBody(req);
      const updated = setSpeakerEnabled(String(body.id || ''), Boolean(body.enabled));
      return sendJson(res, 200, { updated, speakers: listSpeakers() });
    }

    if (pathname === '/api/voiceprints/delete' && req.method === 'POST') {
      const body = await readBody(req);
      const removed = deleteSpeaker(String(body.id || ''));
      return sendJson(res, 200, { removed, speakers: listSpeakers() });
    }

    if (pathname === '/api/pc/emergency-stop' && req.method === 'POST') {
      const result = await executeComputerUseTool('pc_emergency_stop', {}, getProfile().permissions);
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/pc/reset-stop' && req.method === 'POST') {
      resetEmergencyStop();
      return sendJson(res, 200, { ok: true, computerUse: getComputerUseState() });
    }

    if (pathname === '/api/profile' && req.method === 'POST') {
      const body = await readBody(req);
      const next = saveProfile(body);
      if (body.speciesId) {
        setEvolutionSpecies(body.speciesId);
      }
      const evolution = getEvolutionState();
      return sendJson(res, 200, {
        profile: next,
        evolution,
        stages: getPublicSpeciesStages(next.speciesId || evolution.speciesId || 'poop_cool'),
      });
    }

    if (pathname === '/api/tasks/toggle' && req.method === 'POST') {
      const body = await readBody(req);
      const tasks = getTasks().map((t) =>
        t.id === body.id ? { ...t, done: !t.done, progress: !t.done ? 100 : 25 } : t
      );
      saveTasks(tasks);
      return sendJson(res, 200, { tasks });
    }

    // V3.0 Persistent Chat History Endpoints
    if (pathname === '/api/history' && req.method === 'GET') {
      const limitParam = Number(url.searchParams.get('limit') || 100);
      return sendJson(res, 200, {
        ok: true,
        history: getChatHistory(limitParam),
      });
    }

    if (pathname === '/api/history' && req.method === 'DELETE') {
      clearChatHistory();
      return sendJson(res, 200, {
        ok: true,
        history: [],
      });
    }

    // V3.0 Structured Long-Term Memory Graph Endpoints
    if (pathname === '/api/memories' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        memories: listMemories(),
      });
    }

    if (pathname === '/api/memories' && req.method === 'POST') {
      const body = await readBody(req);
      const content = String(body.content || '').trim();
      if (!content) {
        return sendJson(res, 400, { ok: false, error: '记忆内容 content 不能为空' });
      }
      const memory = addMemoryFact({
        content,
        category: body.category || 'note',
        weight: body.weight ?? 1.5,
      });
      return sendJson(res, 200, {
        ok: true,
        memory,
        memories: listMemories(),
      });
    }

    const memoryDeleteMatch = pathname.match(/^\/api\/memories\/([^/]+)$/);
    if (memoryDeleteMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(memoryDeleteMatch[1]);
      const result = deleteMemoryFact(id);
      return sendJson(res, 200, {
        ok: true,
        deleted: result.deleted,
        id,
        memories: listMemories(),
      });
    }

    // V3.1 Background Watch & Async Alert Endpoints (Tenant-Isolated)
    if (pathname === '/api/watches' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        watches: listWatches(),
        unreadAlerts: listUnreadAlerts(),
      });
    }

    if (pathname === '/api/watches' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const watch = createWatch({
          title: body.title,
          kind: body.kind,
          query: body.query,
          intervalMinutes: body.intervalMinutes,
        });
        return sendJson(res, 200, {
          ok: true,
          watch,
          watches: listWatches(),
        });
      } catch (err) {
        return sendJson(res, 400, {
          ok: false,
          error: err?.message || '创建持续监控失败',
        });
      }
    }

    const watchRunMatch = pathname.match(/^\/api\/watches\/([^/]+)\/run$/);
    if (watchRunMatch && req.method === 'POST') {
      const id = decodeURIComponent(watchRunMatch[1]);
      const watch = listWatches().find((w) => String(w.id) === id);
      if (!watch) {
        return sendJson(res, 404, { ok: false, error: '未找到对应的监控任务' });
      }
      const check = await executeWatchCheck(watch, { forceAlert: true });
      const summaryText = check.alert?.summary || check.watch?.lastSummary || '';
      const audioDataUrl = summaryText
        ? await synthesizeTenantVoice(`${watch.title}最新动态：${summaryText}`)
        : null;
      return sendJson(res, 200, {
        ok: true,
        alert: check.alert,
        watch: check.watch,
        audioDataUrl,
        watches: listWatches(),
      });
    }

    const watchItemMatch = pathname.match(/^\/api\/watches\/([^/]+)$/);
    if (watchItemMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(watchItemMatch[1]);
      deleteWatch(id);
      return sendJson(res, 200, {
        ok: true,
        watches: listWatches(),
      });
    }

    if (watchItemMatch && req.method === 'PATCH') {
      const id = decodeURIComponent(watchItemMatch[1]);
      const body = await readBody(req);
      const updated = toggleWatch(id, typeof body.active === 'boolean' ? body.active : undefined);
      if (!updated) {
        return sendJson(res, 404, { ok: false, error: '未找到对应的监控任务' });
      }
      return sendJson(res, 200, {
        ok: true,
        watch: updated,
        watches: listWatches(),
      });
    }

    if (pathname === '/api/alerts/pending' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        alerts: listUnreadAlerts(),
      });
    }

    if (pathname === '/api/alerts/ack' && req.method === 'POST') {
      const body = await readBody(req);
      markAlertsRead(Array.isArray(body.ids) ? body.ids : undefined);
      return sendJson(res, 200, { ok: true });
    }

    // V3.0 On-Demand TTS Replay / Synthesis Endpoint (Alibaba DashScope Qwen3-TTS-Flash ONLY)
    if (pathname === '/api/tts' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const text = String(body.text || '').trim();
        if (!text) {
          return sendJson(res, 400, { ok: false, error: 'Missing text' });
        }
        const profile = getProfile();
        const evolution = getEvolutionState();
        const speciesId = normalizeSpeciesId(profile.speciesId || evolution.speciesId || 'poop_cool');
        const stageSpec = getStageSpec(speciesId, getEffectiveStageLevel(evolution));
        const defaultVoice =
          stageSpec.voiceLocked !== false
            ? stageSpec.fixedVoice
            : profile.voice || stageSpec.fixedVoice || 'Bella';
        const requestedVoice = typeof body.voice === 'string' && body.voice.trim() ? body.voice.trim() : defaultVoice;
        const fallbackVoice = stageSpec.fallbackVoice || 'Moon';

        const tts = await synthesizeQwen3Tts(text, requestedVoice, fallbackVoice);
        if (tts?.audioDataUrl) {
          recordUsage('tts');
        }
        return sendJson(res, 200, {
          ok: true,
          audioDataUrl: tts?.audioDataUrl || null,
          voice: tts?.voice || requestedVoice,
        });
      } catch (err) {
        console.error('[TTS endpoint error]', err?.message || err);
        return sendJson(res, 500, {
          ok: false,
          error: err?.message || '语音合成失败',
        });
      }
    }

    if (pathname === '/api/vision/search' && req.method === 'POST') {
      try {
        const body = await readBody(req, 8_000_000);
        const imageDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
        if (!imageDataUrl || !imageDataUrl.startsWith('data:image/')) {
          return sendJson(res, 400, { ok: false, error: '请提供有效的图片数据（imageDataUrl）' });
        }
        const profile = getProfile();
        const userPrompt = String(body.prompt || '').trim();
        recordUsage('chat');
        const vis = await analyzeImageAndSearch({
          imageDataUrl,
          userPrompt,
          searchWeb: body.searchWeb !== false,
          petName: profile.name || '小V',
        });

        const xpRes = awardXp({
          reason: 'chat',
          isTaskDone: true,
          petName: profile.name || '小V',
        });
        const effLevel = getEffectiveStageLevel(xpRes.state);
        const stageManifest = getPublicStageManifest(
          normalizeSpeciesId(profile.speciesId || xpRes.state.speciesId || 'poop_cool'),
          effLevel
        );
        let tts = null;
        try {
          tts = await synthesizeQwen3Tts(vis.summary, stageManifest.fixedVoice || profile.voice || 'Bella');
          if (tts?.audioDataUrl) recordUsage('tts');
        } catch {
          // ignore tts failure
        }
        appendChatTurns([
          { role: 'user', content: userPrompt ? `[识图] ${userPrompt}` : '[拍照识图搜索]', timestamp: Date.now() },
          { role: 'assistant', content: vis.summary, mood: 'celebrate', actionBadge: vis.actionBadge, timestamp: Date.now() },
        ]);

        return sendJson(res, 200, {
          ok: true,
          status: 'completed',
          text: vis.summary,
          mood: 'celebrate',
          engine: 'deepseek-vision-search',
          actionBadge: vis.actionBadge,
          audioDataUrl: tts?.audioDataUrl || null,
          voice: tts?.voice || stageManifest.fixedVoice,
          stageLevel: effLevel,
          evolution: xpRes.state,
          evolutionEvent: xpRes.evolutionEvent,
          uiCommands: [
            {
              type: 'show_card',
              title: vis.cardTitle,
              html: vis.cardHtml,
            },
          ],
        });
      } catch (err) {
        console.error('[Vision search error]', err?.message || err);
        return sendJson(res, 500, { ok: false, error: err?.message || '识图搜索失败' });
      }
    }

    if (pathname === '/api/asr' && req.method === 'POST') {
      try {
        const body = await readBody(req, 8_000_000);
        const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
        if (!audioBase64) {
          return sendJson(res, 400, { ok: false, error: 'Missing audioBase64' });
        }
        const quota = recordUsage('asr');
        if (!quota.allowed) {
          return sendJson(res, 429, { ok: false, code: 'QUOTA_EXCEEDED', error: '今日语音识别额度已用完', quota });
        }
        const mimeType =
          typeof body.mimeType === 'string' && body.mimeType.trim()
            ? body.mimeType.trim()
            : 'audio/wav';
        const language =
          typeof body.language === 'string' && body.language.trim()
            ? body.language.trim()
            : 'zh';
        const result = await transcribeQwen3Asr({ audioBase64, mimeType, language });
        return sendJson(res, 200, {
          ok: true,
          text: result.text || '',
          model: result.model,
          quota,
        });
      } catch (err) {
        console.error('[ASR error]', err?.message || err);
        const status = err?.message === 'Body too large' ? 413 : 500;
        return sendJson(res, status, {
          ok: false,
          error: err?.message || '语音识别失败',
        });
      }
    }

    if (pathname === '/api/chat/stream' && req.method === 'POST') {
      const body = await readBody(req);
      const profile = getProfile();
      recordUsage('chat');
      res.writeHead(200, {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Moss-Device-Id',
      });
      let closed = false;
      req.on('close', () => {
        closed = true;
      });
      const emitLine = (obj) => {
        if (closed) return;
        try {
          res.write(`${JSON.stringify(obj)}\n`);
        } catch {
          closed = true;
        }
      };
      try {
        const result = await runAgentTurn({
          userText: String(body.text || ''),
          history: Array.isArray(body.history) ? body.history : [],
          profile,
          clientCapabilities: body.clientCapabilities || null,
          deviceContext: body.deviceContext || null,
          onProgress: (ev) => emitLine(ev),
        });
        if (result?.audioDataUrl) recordUsage('tts');
        emitLine({
          type: 'final',
          payload: {
            ...result,
            pendingConfirmations: listPendingConfirmations(),
          },
        });
      } catch (err) {
        emitLine({ type: 'error', error: err?.message || '云端执行异常' });
      }
      if (!closed) res.end();
      return;
    }

    if (pathname === '/api/chat' && req.method === 'POST') {
      const body = await readBody(req);
      const chatQuota = recordUsage('chat');
      if (!chatQuota.allowed) {
        return sendJson(res, 429, {
          ok: false,
          code: 'QUOTA_EXCEEDED',
          error: '今日对话额度已达上限',
          quota: chatQuota,
        });
      }
      const profile = getProfile();
      const result = await runAgentTurn({
        userText: String(body.text || ''),
        history: Array.isArray(body.history) ? body.history : [],
        profile,
        clientCapabilities: body.clientCapabilities || null,
        deviceContext: body.deviceContext || null,
      });
      if (result?.audioDataUrl) {
        recordUsage('tts');
      }
      return sendJson(res, 200, {
        ...result,
        quota: getQuotaStatus(),
        pendingConfirmations: listPendingConfirmations(),
      });
    }

    // Section 5.1: Resume suspended Client-Tool turn with phone execution results
    if (pathname === '/api/chat/tool-result' && req.method === 'POST') {
      const body = await readBody(req);
      const result = await resumeAgentTurnWithClientTools({
        turnId: String(body.turnId || ''),
        results: Array.isArray(body.results) ? body.results : [],
      });
      if (result?.audioDataUrl) {
        recordUsage('tts');
      }
      return sendJson(res, result.status === 'expired' ? 404 : 200, {
        ...result,
        quota: getQuotaStatus(),
        pendingConfirmations: listPendingConfirmations(),
      });
    }

    // V4.0: Resume suspended structured Interaction / Approval turn (stream or JSON)
    if (pathname === '/api/chat/interaction' && req.method === 'POST') {
      const body = await readBody(req);
      const result = await resumeAgentTurnWithInteraction({
        turnId: String(body.turnId || ''),
        decision: body.decision ?? (typeof body.approved === 'boolean' ? (body.approved ? 'approve' : 'reject') : null),
        answer: body.answer ?? body.label ?? null,
        optionId: body.optionId ?? null,
        freeText: body.freeText ?? body.customText ?? null,
      });
      if (result?.audioDataUrl) {
        recordUsage('tts');
      }
      return sendJson(res, result.status === 'expired' ? 404 : 200, {
        ...result,
        quota: getQuotaStatus(),
        pendingConfirmations: listPendingConfirmations(),
      });
    }

    // V4.0: Mid-turn Voice Steering & Abort
    if (pathname === '/api/chat/steer' && req.method === 'POST') {
      const body = await readBody(req);
      const resSteer = steerActiveTurn(getCurrentTenantId(), String(body.text || ''), {
        interruptCurrentStep: body.interruptCurrentStep !== false,
      });
      return sendJson(res, 200, resSteer);
    }

    if (pathname === '/api/chat/abort' && req.method === 'POST') {
      const resAbort = abortActiveTurn(getCurrentTenantId());
      return sendJson(res, 200, resAbort);
    }

    if (pathname === '/api/chat/active' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, ...getActiveTurnStatus(getCurrentTenantId()) });
    }

    // V4.0: Persistent Multi-Rule Schedule APIs
    if (pathname === '/api/schedules' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, schedules: listSchedules() });
    }

    if (pathname === '/api/schedules' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const schedule = createSchedule(body);
        return sendJson(res, 200, { ok: true, schedule, schedules: listSchedules() });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err?.message || '创建定时任务失败' });
      }
    }

    const schedRunMatch = pathname.match(/^\/api\/schedules\/([^/]+)\/run$/);
    if (schedRunMatch && req.method === 'POST') {
      try {
        const id = decodeURIComponent(schedRunMatch[1]);
        const fired = await triggerScheduleNow(id);
        if (fired?.ok && hasConnectedSseClient(tenantId)) {
          const spoken = String(fired.speakText || `${fired.title}：${fired.summary}`).trim();
          const audioDataUrl = await synthesizeTenantVoice(spoken);
          broadcastEvent(
            'watch_alert',
            {
              ...(fired.alert || {}),
              id: fired.alert?.id || `sched_${Date.now()}`,
              scheduleId: id,
              title: fired.title,
              summary: fired.summary,
              text: spoken,
              mood: 'celebrate',
              actionBadge: fired.badge || `定时任务：${fired.title}`,
              audioDataUrl,
            },
            tenantId
          );
        }
        return sendJson(res, fired?.ok ? 200 : 404, { ...fired, schedules: listSchedules() });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err?.message || '执行定时任务失败' });
      }
    }

    const schedIdMatch = pathname.match(/^\/api\/schedules\/([^/]+)$/);
    if (schedIdMatch && req.method === 'PATCH') {
      try {
        const id = decodeURIComponent(schedIdMatch[1]);
        const body = await readBody(req);
        const updated = updateSchedule(id, body);
        if (!updated) return sendJson(res, 404, { ok: false, error: '定时任务不存在' });
        return sendJson(res, 200, { ok: true, schedule: updated, schedules: listSchedules() });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err?.message || '更新定时任务失败' });
      }
    }

    if (schedIdMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(schedIdMatch[1]);
      const removed = deleteSchedule(id);
      return sendJson(res, removed ? 200 : 404, { ok: Boolean(removed), schedules: listSchedules() });
    }

    // V4.0: Card-based External App & MCP Connector Hub APIs
    if (pathname === '/api/connectors' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, connectors: listConnectors({ maskSecrets: true }) });
    }

    if (pathname === '/api/connectors' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const connector = upsertConnector(body);
        return sendJson(res, 200, {
          ok: true,
          connector,
          connectors: listConnectors({ maskSecrets: true }),
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err?.message || '保存连接器失败' });
      }
    }

    const connProbeMatch = pathname.match(/^\/api\/connectors\/([^/]+)\/probe$/);
    if (connProbeMatch && req.method === 'POST') {
      const id = decodeURIComponent(connProbeMatch[1]);
      const result = await probeConnector(id);
      return sendJson(res, 200, { ...result, connectors: listConnectors({ maskSecrets: true }) });
    }

    const connToolsMatch = pathname.match(/^\/api\/connectors\/([^/]+)\/tools$/);
    if (connToolsMatch && req.method === 'GET') {
      const id = decodeURIComponent(connToolsMatch[1]);
      const result = await loadConnectorTools(id);
      return sendJson(res, 200, result);
    }

    const connIdMatch = pathname.match(/^\/api\/connectors\/([^/]+)$/);
    if (connIdMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(connIdMatch[1]);
      const deleted = deleteConnector(id);
      return sendJson(res, deleted ? 200 : 404, {
        ok: Boolean(deleted),
        connectors: listConnectors({ maskSecrets: true }),
      });
    }

    // V4.0: On-Demand Skills Catalog API
    if (pathname === '/api/skills' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, skills: listSkillCatalog() });
    }

    // V4.0: Cloud Deliverables Listing & Download APIs
    if (pathname === '/api/deliverables' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, deliverables: listDeliverables() });
    }

    const delivDownloadMatch = pathname.match(/^\/api\/deliverables\/([^/]+)\/(download|preview)$/);
    if (delivDownloadMatch && (req.method === 'GET' || req.method === 'HEAD')) {
      const id = decodeURIComponent(delivDownloadMatch[1]);
      const mode = delivDownloadMatch[2];
      const fileInfo = getDeliverableFile(id);
      if (!fileInfo || !fs.existsSync(fileInfo.filePath)) {
        return sendJson(res, 404, { ok: false, error: '交付物文件不存在或已被清理' });
      }
      const stat = fs.statSync(fileInfo.filePath);
      const disp = mode === 'preview' ? 'inline' : 'attachment';
      const encodedName = encodeURIComponent(fileInfo.filename);
      res.writeHead(200, {
        'Content-Type': fileInfo.mimeType || 'application/octet-stream',
        'Content-Length': stat.size,
        'Content-Disposition': `${disp}; filename*=UTF-8''${encodedName}`,
        'Access-Control-Allow-Origin': '*',
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(fileInfo.filePath).pipe(res);
      return;
    }

    const delivIdMatch = pathname.match(/^\/api\/deliverables\/([^/]+)$/);
    if (delivIdMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(delivIdMatch[1]);
      const removed = deleteDeliverable(id);
      return sendJson(res, removed ? 200 : 404, { ok: Boolean(removed), deliverables: listDeliverables() });
    }

    if (pathname === '/api/proactive' && req.method === 'POST') {
      const profile = getProfile();
      const openTasks = getTasks().filter((t) => !t.done);
      const hint =
        openTasks.length > 0
          ? `现在主动汇报最紧迫的一条待办「#${openTasks[0].id} ${openTasks[0].title}」（进度${openTasks[0].progress}%，截止${openTasks[0].dueLabel}），问主人要不要往前推或改期`
          : '现在待办都完成了，主动调皮地跟主人聊两句提醒休息';
      const result = await runAgentTurn({
        userText: hint,
        profile,
        isProactive: true,
      });
      if (result?.audioDataUrl) {
        recordUsage('tts');
      }
      return sendJson(res, 200, { ...result, actionBadge: result.actionBadge || '主动冒泡' });
    }

    if (pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, deviceId: tenantId })}\n\n`);
      sseClients.set(res, tenantId);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // Serve built mobile app & media files
    return serveStatic(req, res, pathname);
  } catch (err) {
    console.error('[Server error]', err);
    return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Voo V4.0 DSH-Grade Cloud Brain] Listening on http://127.0.0.1:${PORT}`);
  console.log(`[Brain] DeepSeek SSE Stream (${process.env.DEEPSEEK_MODEL || 'deepseek-chat'})`);
  console.log(`[Voice] DashScope ${process.env.QWEN_TTS_MODEL || 'qwen3-tts-flash'} (First-Sentence Parallel TTS)`);
});
