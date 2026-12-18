import fs from 'node:fs';
import { tenantFilePath } from './tenantContext.mjs';

const DEFAULT_DAILY_CHAT_LIMIT = 120;
const DEFAULT_DAILY_TTS_LIMIT = 120;
const DEFAULT_DAILY_ASR_LIMIT = 120;

function getQuotaFile() {
  return tenantFilePath('quota.json');
}

function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isQuotaEnforced() {
  return String(process.env.MOSS_ENFORCE_QUOTA || '').trim().toLowerCase() === 'true';
}

function createDefaultQuotaState(today = getLocalDateString()) {
  return {
    date: today,
    tier: 'free',
    chatTurns: 0,
    ttsCalls: 0,
    asrCalls: 0,
    dailyChatLimit: DEFAULT_DAILY_CHAT_LIMIT,
    dailyTtsLimit: DEFAULT_DAILY_TTS_LIMIT,
    dailyAsrLimit: DEFAULT_DAILY_ASR_LIMIT,
    totalChatTurns: 0,
    totalTtsCalls: 0,
    totalAsrCalls: 0,
    updatedAt: Date.now(),
  };
}

function writeQuotaFile(state) {
  fs.writeFileSync(getQuotaFile(), JSON.stringify(state, null, 2), 'utf8');
}

function loadAndRollQuotaState() {
  const file = getQuotaFile();
  const today = getLocalDateString();
  let state = null;
  let dirty = false;

  try {
    if (fs.existsSync(file)) {
      state = JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch {
    state = null;
  }

  if (!state || typeof state !== 'object') {
    state = createDefaultQuotaState(today);
    dirty = true;
  } else {
    const tier = state.tier === 'pro' ? 'pro' : 'free';
    const dailyChatLimit = Math.max(1, Math.round(Number(state.dailyChatLimit) || DEFAULT_DAILY_CHAT_LIMIT));
    const dailyTtsLimit = Math.max(1, Math.round(Number(state.dailyTtsLimit) || DEFAULT_DAILY_TTS_LIMIT));
    const dailyAsrLimit = Math.max(1, Math.round(Number(state.dailyAsrLimit) || DEFAULT_DAILY_ASR_LIMIT));

    if (state.date !== today) {
      state = {
        date: today,
        tier,
        chatTurns: 0,
        ttsCalls: 0,
        asrCalls: 0,
        dailyChatLimit,
        dailyTtsLimit,
        dailyAsrLimit,
        totalChatTurns: Math.max(0, Math.round(Number(state.totalChatTurns) || 0)),
        totalTtsCalls: Math.max(0, Math.round(Number(state.totalTtsCalls) || 0)),
        totalAsrCalls: Math.max(0, Math.round(Number(state.totalAsrCalls) || 0)),
        updatedAt: Date.now(),
      };
      dirty = true;
    } else {
      state = {
        date: today,
        tier,
        chatTurns: Math.max(0, Math.round(Number(state.chatTurns) || 0)),
        ttsCalls: Math.max(0, Math.round(Number(state.ttsCalls) || 0)),
        asrCalls: Math.max(0, Math.round(Number(state.asrCalls) || 0)),
        dailyChatLimit,
        dailyTtsLimit,
        dailyAsrLimit,
        totalChatTurns: Math.max(0, Math.round(Number(state.totalChatTurns) || 0)),
        totalTtsCalls: Math.max(0, Math.round(Number(state.totalTtsCalls) || 0)),
        totalAsrCalls: Math.max(0, Math.round(Number(state.totalAsrCalls) || 0)),
        updatedAt: Number(state.updatedAt) || Date.now(),
      };
    }
  }

  if (dirty) {
    writeQuotaFile(state);
  }
  return state;
}

function toPublicQuotaStatus(state, checkedKind = null) {
  const enforced = isQuotaEnforced();
  const chatRemaining = Math.max(0, state.dailyChatLimit - state.chatTurns);
  const ttsRemaining = Math.max(0, state.dailyTtsLimit - state.ttsCalls);
  const asrRemaining = Math.max(0, state.dailyAsrLimit - state.asrCalls);

  let allowed = true;
  if (enforced && state.tier !== 'pro') {
    if (checkedKind === 'chat') {
      allowed = state.chatTurns <= state.dailyChatLimit;
    } else if (checkedKind === 'tts') {
      allowed = state.ttsCalls <= state.dailyTtsLimit;
    } else if (checkedKind === 'asr') {
      allowed = state.asrCalls <= state.dailyAsrLimit;
    } else {
      allowed = state.chatTurns < state.dailyChatLimit && state.ttsCalls < state.dailyTtsLimit;
    }
  }

  return {
    date: state.date,
    tier: state.tier,
    chatTurns: state.chatTurns,
    ttsCalls: state.ttsCalls,
    asrCalls: state.asrCalls,
    dailyChatLimit: state.dailyChatLimit,
    dailyTtsLimit: state.dailyTtsLimit,
    dailyAsrLimit: state.dailyAsrLimit,
    chatRemaining,
    ttsRemaining,
    asrRemaining,
    totalChatTurns: state.totalChatTurns,
    totalTtsCalls: state.totalTtsCalls,
    totalAsrCalls: state.totalAsrCalls,
    enforced,
    allowed,
    updatedAt: state.updatedAt,
  };
}

/**
 * Returns today's per-tenant usage counters and quota telemetry.
 * Never hard-blocks the owner (`allowed: true`) unless `MOSS_ENFORCE_QUOTA=true`.
 */
export function getQuotaStatus() {
  const state = loadAndRollQuotaState();
  return toPublicQuotaStatus(state);
}

/**
 * Records a usage event (`'chat' | 'tts' | 'asr'`) for the current tenant
 * and returns the updated quota status.
 */
export function recordUsage(kind) {
  const normalized = String(kind || '').trim().toLowerCase();
  const state = loadAndRollQuotaState();

  if (normalized === 'chat') {
    state.chatTurns += 1;
    state.totalChatTurns += 1;
  } else if (normalized === 'tts') {
    state.ttsCalls += 1;
    state.totalTtsCalls += 1;
  } else if (normalized === 'asr') {
    state.asrCalls += 1;
    state.totalAsrCalls += 1;
  } else {
    return toPublicQuotaStatus(state);
  }

  state.updatedAt = Date.now();
  writeQuotaFile(state);
  return toPublicQuotaStatus(state, normalized);
}
