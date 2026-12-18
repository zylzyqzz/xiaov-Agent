import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { tenantFilePath } from './tenantContext.mjs';

const SESSION_LOG_FILENAME = 'session-log.jsonl';
const SPILLS_DIRNAME = 'spills';
const MAX_SESSION_EVENTS = 400;
const MAX_SPILL_FILES = 120;
const COMPACT_EVENT_THRESHOLD = 24;
const COMPACT_CHAR_THRESHOLD = 18_000;
const COMPACT_RATIO = 0.6;
const RECENT_FULL_TURNS = 3;
const OLD_TOOL_SUMMARY_MAX_CHARS = 320;
const RECENT_TOOL_SUMMARY_MAX_CHARS = 950;

const VALID_EVENT_TYPES = new Set(['user', 'assistant', 'tool_summary', 'compaction_checkpoint']);

// Guard against concurrent compactions for the same tenant file
const compactionInFlight = new Set();

function getSessionLogPath(tenantId) {
  return tenantFilePath(SESSION_LOG_FILENAME, tenantId);
}

function getSpillsDir(tenantId) {
  const dir = tenantFilePath(SPILLS_DIRNAME, tenantId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function makeEventId(prefix = 'ev') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function safeStringify(value) {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value ?? '');
  }
}

function truncateText(text, maxChars) {
  const str = String(text || '');
  if (str.length <= maxChars) return str;
  if (maxChars <= 16) return str.slice(0, maxChars);
  return `${str.slice(0, maxChars - 3)}...`;
}

function readAllSessionEvents(tenantId) {
  const filePath = getSessionLogPath(tenantId);
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw) return [];
    const lines = raw.split(/\r?\n/);
    const events = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && VALID_EVENT_TYPES.has(parsed.type)) {
          events.push(parsed);
        }
      } catch {
        // Skip corrupted JSONL line safely
      }
    }
    return events;
  } catch {
    return [];
  }
}

function trimEventsBounded(events, maxEvents = MAX_SESSION_EVENTS) {
  if (events.length <= maxEvents) return events;

  // Locate earliest active compaction checkpoint (prefer keeping the latest checkpoint and everything after it)
  let latestCheckpointIdx = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i]?.type === 'compaction_checkpoint') {
      latestCheckpointIdx = i;
      break;
    }
  }

  if (latestCheckpointIdx < 0) {
    return events.slice(-maxEvents);
  }

  const fromCheckpoint = events.slice(latestCheckpointIdx);
  if (fromCheckpoint.length >= maxEvents) {
    // Keep the latest checkpoint itself plus the newest (maxEvents - 1) events after it
    return [events[latestCheckpointIdx], ...fromCheckpoint.slice(-(maxEvents - 1))];
  }

  // Trim oldest events before the active compaction checkpoint while keeping up to maxEvents total
  const headBudget = maxEvents - fromCheckpoint.length;
  const beforeCheckpoint = events.slice(0, latestCheckpointIdx);
  return [...beforeCheckpoint.slice(-headBudget), ...fromCheckpoint];
}

function writeAllSessionEvents(events, tenantId) {
  const filePath = getSessionLogPath(tenantId);
  const bounded = trimEventsBounded(events, MAX_SESSION_EVENTS);
  const body = bounded.length > 0 ? `${bounded.map((e) => JSON.stringify(e)).join('\n')}\n` : '';
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, body, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
    fs.writeFileSync(filePath, body, 'utf8');
  }
  return bounded;
}

function pruneSpillsDir(dir) {
  try {
    const entries = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.txt'))
      .map((name) => {
        const full = path.join(dir, name);
        try {
          const st = fs.statSync(full);
          return { full, mtimeMs: st.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    if (entries.length <= MAX_SPILL_FILES) return;
    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const removeList = entries.slice(0, entries.length - MAX_SPILL_FILES);
    for (const item of removeList) {
      try {
        fs.unlinkSync(item.full);
      } catch {
        // ignore unlink race
      }
    }
  } catch {
    // never fail caller on spill pruning
  }
}

/**
 * Spills large text payloads to per-tenant `spills/spill_<id>.txt` when exceeding `maxInlineChars`.
 */
export function spillLargeText(text, { source = 'tool', maxInlineChars = 2800, tenantId } = {}) {
  const str = safeStringify(text);
  const limit = Math.max(400, Number(maxInlineChars) || 2800);

  if (str.length <= limit) {
    return { spilled: false, text: str };
  }

  const spillsDir = getSpillsDir(tenantId);
  const idCore = `${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const spillId = `spill_${idCore}`;
  const filePath = path.join(spillsDir, `${spillId}.txt`);

  fs.writeFileSync(filePath, str, 'utf8');
  pruneSpillsDir(spillsDir);

  const bytes = Buffer.byteLength(str, 'utf8');
  const head = str.slice(0, 1600);
  const tail = str.slice(-700);
  const preview = `${head}\n... [已自动落盘，共 ${str.length} 字，可用 read_spill("${spillId}") 查阅详情] ...\n${tail}`;

  return {
    spilled: true,
    spillId,
    source: String(source || 'tool'),
    bytes,
    chars: str.length,
    preview,
  };
}

/**
 * Safely reads a chunk of a previously spilled file, strictly sanitizing `spillId` to prevent path traversal.
 */
export function readSpillChunk(spillId, { offset = 0, limit = 3000, tenantId } = {}) {
  const rawId = String(spillId || '').trim();
  if (!rawId || !/^[a-zA-Z0-9_-]+$/.test(rawId)) {
    return {
      ok: false,
      error: 'INVALID_SPILL_ID: spillId 仅允许字母、数字、下划线和连字符',
    };
  }

  const spillsDir = path.resolve(getSpillsDir(tenantId));
  const candidates = rawId.startsWith('spill_') ? [`${rawId}.txt`] : [`${rawId}.txt`, `spill_${rawId}.txt`];

  let targetPath = null;
  let resolvedId = rawId;
  for (const filename of candidates) {
    const candidatePath = path.resolve(spillsDir, filename);
    if (!candidatePath.startsWith(`${spillsDir}${path.sep}`)) {
      return { ok: false, error: 'INVALID_SPILL_PATH' };
    }
    if (fs.existsSync(candidatePath)) {
      targetPath = candidatePath;
      resolvedId = filename.replace(/\.txt$/, '');
      break;
    }
  }

  if (!targetPath) {
    return {
      ok: false,
      spillId: rawId,
      error: `SPILL_NOT_FOUND: 未找到落盘文件 ${rawId}`,
    };
  }

  try {
    const full = fs.readFileSync(targetPath, 'utf8');
    const safeOffset = Math.max(0, Math.min(full.length, Math.floor(Number(offset) || 0)));
    const safeLimit = Math.max(100, Math.min(12_000, Math.floor(Number(limit) || 3000)));
    const chunk = full.slice(safeOffset, safeOffset + safeLimit);
    const nextOffset = safeOffset + chunk.length;
    return {
      ok: true,
      spillId: resolvedId,
      offset: safeOffset,
      limit: safeLimit,
      totalChars: full.length,
      returnedChars: chunk.length,
      hasMore: nextOffset < full.length,
      nextOffset,
      content: chunk,
    };
  } catch (err) {
    return {
      ok: false,
      spillId: resolvedId,
      error: `SPILL_READ_ERROR: ${err?.message || '读取失败'}`,
    };
  }
}

/**
 * Normalizes and appends an event to the per-tenant `session-log.jsonl`, keeping the log bounded <= 400 events.
 */
export function appendSessionEvent(event = {}, tenantId) {
  if (!event || typeof event !== 'object') return null;
  const type = String(event.type || '').trim();
  if (!VALID_EVENT_TYPES.has(type)) return null;

  const now = Number(event.timestamp) || Date.now();
  const record = {
    id: String(event.id || makeEventId(type.slice(0, 4))),
    type,
    timestamp: now,
  };

  if (event.turnId) record.turnId = String(event.turnId);

  if (type === 'user') {
    const content = String(event.content || '').trim();
    if (!content) return null;
    record.content = truncateText(content, 4000);
    if (event.steering) record.steering = true;
  } else if (type === 'assistant') {
    const content = String(event.content || '').trim();
    if (!content && !event.interrupted) return null;
    record.content = truncateText(content, 4000);
    if (event.mood) record.mood = String(event.mood);
    if (event.actionBadge) record.actionBadge = String(event.actionBadge);
    if (event.interrupted) record.interrupted = true;
  } else if (type === 'tool_summary') {
    record.tool = String(event.tool || 'unknown_tool');
    if (event.ok !== undefined) record.ok = Boolean(event.ok);
    if (event.argsSummary) record.argsSummary = truncateText(safeStringify(event.argsSummary), 360);
    const summaryText = event.summary || event.resultSummary || event.content || '';
    record.summary = truncateText(safeStringify(summaryText), 1600);
    if (event.spillId) record.spillId = String(event.spillId);
  } else if (type === 'compaction_checkpoint') {
    const summary = String(event.summary || event.content || '').trim();
    if (!summary) return null;
    record.summary = truncateText(summary, 3000);
    if (Number.isFinite(Number(event.compactedCount))) {
      record.compactedCount = Number(event.compactedCount);
    }
    if (Number.isFinite(Number(event.compactedUntilTs))) {
      record.compactedUntilTs = Number(event.compactedUntilTs);
    }
  }

  const filePath = getSessionLogPath(tenantId);
  fs.appendFileSync(filePath, `${JSON.stringify(record)}\n`, 'utf8');

  // Auto-trim cleanly when file grows past MAX_SESSION_EVENTS
  const all = readAllSessionEvents(tenantId);
  if (all.length > MAX_SESSION_EVENTS) {
    writeAllSessionEvents(all, tenantId);
  }

  return record;
}

/**
 * Loads the newest `limit` events from the per-tenant `session-log.jsonl` in chronological order.
 */
export function loadSessionEvents(limit = 80, tenantId) {
  const all = readAllSessionEvents(tenantId);
  if (limit === Infinity || Number(limit) <= 0) return all;
  const safeLimit = Math.max(1, Math.min(MAX_SESSION_EVENTS, Number(limit) || 80));
  return all.slice(-safeLimit);
}

function formatToolSummaryLine(ev, maxChars) {
  const tool = ev.tool || 'tool';
  const statusTag = ev.ok === false ? '失败' : '成功';
  const spillPart = ev.spillId ? ` (spillId=${ev.spillId})` : '';
  const body = ev.summary || ev.content || '';
  const raw = `· ${tool}(${statusTag})${spillPart}：${body}`;
  return truncateText(raw, maxChars);
}

function cleanLegacyAssistantLeak(text) {
  let s = String(text || '');
  if (s.includes('[本轮已调用工具摘要]') && s.includes('[回复]')) {
    s = s.slice(s.lastIndexOf('[回复]') + 4);
  }
  s = s.replace(/\[本轮已调用工具摘要\][\s\S]*?(?=\n\n|$)/g, '');
  return s.trim();
}

/**
 * Derives rich, DeepSeek-ready conversation messages from `session-log.jsonl`:
 * - Starts from the latest `compaction_checkpoint` (if any) as a synthetic system context block
 * - Includes subsequent `user`, `assistant`, and compact `tool_summary` records
 * - Stage-1 Tool Result Pruner: older turns (> 3 turns ago) shrink `tool_summary` payloads to <= 320 chars
 */
export function deriveConversationMessages({ maxTurns = 16, maxChars = 14_000, tenantId } = {}) {
  const all = readAllSessionEvents(tenantId);
  if (all.length === 0) return [];

  let latestCpIdx = -1;
  for (let i = all.length - 1; i >= 0; i--) {
    if (all[i].type === 'compaction_checkpoint') {
      latestCpIdx = i;
      break;
    }
  }

  const checkpoint = latestCpIdx >= 0 ? all[latestCpIdx] : null;
  const activeEvents = latestCpIdx >= 0 ? all.slice(latestCpIdx + 1) : all;

  // Group events into logical turns so Stage-1 Tool Pruner knows exact turn recency
  const turns = [];
  let currentTurn = null;

  for (const ev of activeEvents) {
    if (ev.type === 'user') {
      if (currentTurn) turns.push(currentTurn);
      currentTurn = { user: ev, tools: [], assistant: null };
    } else if (ev.type === 'tool_summary') {
      if (!currentTurn) {
        currentTurn = { user: null, tools: [], assistant: null };
      }
      currentTurn.tools.push(ev);
    } else if (ev.type === 'assistant') {
      if (!currentTurn) {
        currentTurn = { user: null, tools: [], assistant: ev };
      } else if (!currentTurn.assistant) {
        currentTurn.assistant = ev;
      } else {
        turns.push(currentTurn);
        currentTurn = { user: null, tools: [], assistant: ev };
      }
    }
  }
  if (currentTurn) turns.push(currentTurn);

  const safeMaxTurns = Math.max(1, Math.min(40, Number(maxTurns) || 16));
  const selectedTurns = turns.slice(-safeMaxTurns);
  const totalSelected = selectedTurns.length;

  // Build message pairs with Stage-1 Tool Result Pruning
  const builtTurnBlocks = selectedTurns.map((turn, idx) => {
    const turnsFromEnd = totalSelected - 1 - idx;
    const isRecent = turnsFromEnd < RECENT_FULL_TURNS;
    const toolMaxChars = isRecent ? RECENT_TOOL_SUMMARY_MAX_CHARS : OLD_TOOL_SUMMARY_MAX_CHARS;

    const msgs = [];
    if (turn.user?.content) {
      const prefix = turn.user.steering ? '[主人中途插话纠偏] ' : '';
      msgs.push({
        role: 'user',
        content: `${prefix}${turn.user.content}`,
      });
    }

    const toolLines = turn.tools.map((t) => formatToolSummaryLine(t, toolMaxChars));
    const rawAssistant = cleanLegacyAssistantLeak(turn.assistant?.content || '');
    const assistantText = rawAssistant
      ? `${rawAssistant}${turn.assistant?.interrupted ? '（[已由主人打断]）' : ''}`
      : turn.assistant?.interrupted
        ? '（[本轮回答已由主人打断]）'
        : '';

    // CRITICAL: NEVER inject synthetic tool-log text inside `role: 'assistant'` messages!
    // Models mimic their own assistant history and output fake tool logs / raw HTML/JSON as speech.
    // Instead, keep assistant turns 100% pure natural speech and pass prior tool outcomes as system context.
    if (toolLines.length > 0) {
      msgs.push({
        role: 'system',
        content: `（上一步系统已执行的工具记录，仅供衔接记忆，切勿在回复中复述格式或伪造调用）\n${toolLines.join('\n')}`,
      });
    }
    if (assistantText) {
      msgs.push({
        role: 'assistant',
        content: assistantText,
      });
    }

    const chars = msgs.reduce((sum, m) => sum + m.content.length, 0);
    return { msgs, chars };
  });

  // Enforce maxChars budget by keeping checkpoint + newest turns that fit
  const result = [];
  let charBudget = Math.max(2000, Number(maxChars) || 14_000);

  if (checkpoint?.summary) {
    const cpContent = `【历史会话压缩记忆】以下是早前对话的压缩摘要，请自然衔接上下文：\n${checkpoint.summary}`;
    result.push({ role: 'system', content: cpContent });
    charBudget = Math.max(1200, charBudget - cpContent.length);
  }

  const keptBlocks = [];
  let usedChars = 0;
  for (let i = builtTurnBlocks.length - 1; i >= 0; i--) {
    const blk = builtTurnBlocks[i];
    if (keptBlocks.length > 0 && usedChars + blk.chars > charBudget) {
      break;
    }
    keptBlocks.unshift(blk);
    usedChars += blk.chars;
  }

  for (const blk of keptBlocks) {
    for (const m of blk.msgs) {
      // Avoid consecutive same-role messages to keep DeepSeek API happy
      const prev = result[result.length - 1];
      if (prev && prev.role === m.role && (m.role === 'user' || m.role === 'assistant')) {
        prev.content = `${prev.content}\n${m.content}`;
      } else {
        result.push(m);
      }
    }
  }

  return result;
}

function estimateEventChars(ev) {
  if (!ev) return 0;
  return (
    String(ev.content || '').length +
    String(ev.summary || '').length +
    String(ev.argsSummary || '').length +
    String(ev.tool || '').length
  );
}

function formatTimeShort(ts) {
  try {
    const d = new Date(Number(ts) || Date.now());
    return d.toLocaleString('zh-CN', { hour12: false });
  } catch {
    return '';
  }
}

function buildDeterministicSummary(prevCheckpointSummary, eventsToCompact) {
  const lines = [];
  if (prevCheckpointSummary) {
    const strippedPrev = prevCheckpointSummary
      .replace(/<\/?compacted-summary>/gi, '')
      .trim()
      .slice(0, 500);
    if (strippedPrev) {
      lines.push(`先前摘要：${strippedPrev}`);
    }
  }

  const startTs = eventsToCompact[0]?.timestamp;
  const endTs = eventsToCompact[eventsToCompact.length - 1]?.timestamp;
  if (startTs && endTs) {
    lines.push(`时段：${formatTimeShort(startTs)} ~ ${formatTimeShort(endTs)}（共 ${eventsToCompact.length} 条记录）`);
  }

  const userItems = [];
  const toolItems = [];
  const assistantItems = [];

  for (const ev of eventsToCompact) {
    if (ev.type === 'user' && ev.content) {
      userItems.push(truncateText(ev.content.replace(/\s+/g, ' '), 80));
    } else if (ev.type === 'tool_summary') {
      const tag = `${ev.tool || 'tool'}(${ev.ok === false ? '失败' : '完成'}): ${truncateText(
        String(ev.summary || '').replace(/\s+/g, ' '),
        90
      )}`;
      toolItems.push(tag);
    } else if (ev.type === 'assistant' && ev.content) {
      assistantItems.push(truncateText(ev.content.replace(/\s+/g, ' '), 80));
    }
  }

  if (userItems.length > 0) {
    lines.push(`主人诉求：${userItems.slice(-6).join('；')}`);
  }
  if (toolItems.length > 0) {
    lines.push(`关键工具执行：${toolItems.slice(-8).join('；')}`);
  }
  if (assistantItems.length > 0) {
    lines.push(`关键结论与回复：${assistantItems.slice(-4).join('；')}`);
  }

  const body = truncateText(lines.join('\n'), 1500);
  return `<compacted-summary>\n${body}\n</compacted-summary>`;
}

function formatTranscriptForCompaction(prevCheckpointSummary, eventsToCompact) {
  const parts = [];
  if (prevCheckpointSummary) {
    parts.push(`[先前压缩摘要]\n${prevCheckpointSummary}`);
  }
  for (const ev of eventsToCompact) {
    const t = formatTimeShort(ev.timestamp);
    if (ev.type === 'user') {
      parts.push(`[${t} 主人]: ${truncateText(ev.content, 300)}`);
    } else if (ev.type === 'tool_summary') {
      parts.push(`[${t} 工具 ${ev.tool}]: ${truncateText(ev.summary, 280)}`);
    } else if (ev.type === 'assistant') {
      parts.push(`[${t} 助手]: ${truncateText(ev.content, 300)}`);
    }
  }
  return truncateText(parts.join('\n'), 12_000);
}

/**
 * Compacts the oldest 60% of active uncompacted events into a concise Chinese `<compacted-summary>`
 * checkpoint whenever active events > 24 or active chars > 18000.
 */
export async function maybeCompactSession({ callSummaryModelFn = null, tenantId } = {}) {
  const lockKey = getSessionLogPath(tenantId);
  if (compactionInFlight.has(lockKey)) {
    return { compacted: false, reason: 'already_in_flight' };
  }

  const allBefore = readAllSessionEvents(tenantId);
  let latestCpIdx = -1;
  for (let i = allBefore.length - 1; i >= 0; i--) {
    if (allBefore[i].type === 'compaction_checkpoint') {
      latestCpIdx = i;
      break;
    }
  }

  const prevCheckpoint = latestCpIdx >= 0 ? allBefore[latestCpIdx] : null;
  const activeEvents = latestCpIdx >= 0 ? allBefore.slice(latestCpIdx + 1) : allBefore;
  const activeChars = activeEvents.reduce((sum, ev) => sum + estimateEventChars(ev), 0);

  if (activeEvents.length <= COMPACT_EVENT_THRESHOLD && activeChars <= COMPACT_CHAR_THRESHOLD) {
    return {
      compacted: false,
      activeCount: activeEvents.length,
      activeChars,
    };
  }

  const compactCount = Math.max(4, Math.min(activeEvents.length - 2, Math.floor(activeEvents.length * COMPACT_RATIO)));
  if (compactCount <= 0) {
    return { compacted: false, activeCount: activeEvents.length, activeChars };
  }

  const toCompact = activeEvents.slice(0, compactCount);
  const splitEvent = toCompact[toCompact.length - 1];
  const splitEventId = splitEvent.id;

  compactionInFlight.add(lockKey);
  try {
    let summary = '';
    if (typeof callSummaryModelFn === 'function') {
      try {
        const transcript = formatTranscriptForCompaction(prevCheckpoint?.summary || '', toCompact);
        const prompt =
          '你是会话记忆压缩器。请把下面的历史对话与工具执行记录浓缩为一份简明中文摘要，保留：主人的关键偏好/目标、已查过的关键事实/数据（天气、账单、搜索结论、日程、文件路径、spillId）、已完成的动作与未完成事项。总字数控制在 450 字以内，不要客套，直接输出摘要正文。';
        const raw = await callSummaryModelFn(prompt, transcript);
        const cleaned = String(raw || '').trim();
        if (cleaned.length >= 20) {
          summary = cleaned.includes('<compacted-summary>')
            ? truncateText(cleaned, 1800)
            : `<compacted-summary>\n${truncateText(cleaned, 1600)}\n</compacted-summary>`;
        }
      } catch (err) {
        console.warn('[SessionStore compaction LLM fallback]', err?.message || err);
      }
    }

    if (!summary) {
      summary = buildDeterministicSummary(prevCheckpoint?.summary || '', toCompact);
    }

    const checkpointEvent = {
      id: makeEventId('cp'),
      type: 'compaction_checkpoint',
      timestamp: Number(splitEvent.timestamp) || Date.now(),
      compactedCount: toCompact.length,
      compactedUntilTs: Number(splitEvent.timestamp) || Date.now(),
      summary,
    };

    // Re-read to preserve any events appended while LLM summary was running
    const latestAll = readAllSessionEvents(tenantId);
    const splitIdx = latestAll.findIndex((e) => e.id === splitEventId);
    let updated;
    if (splitIdx >= 0) {
      updated = [
        ...latestAll.slice(0, splitIdx + 1),
        checkpointEvent,
        ...latestAll.slice(splitIdx + 1),
      ];
    } else {
      updated = [...latestAll, checkpointEvent];
    }

    writeAllSessionEvents(updated, tenantId);
    return {
      compacted: true,
      compactedCount: toCompact.length,
      checkpointId: checkpointEvent.id,
      summaryLength: summary.length,
    };
  } finally {
    compactionInFlight.delete(lockKey);
  }
}

function tokenizeQuery(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const tokens = new Set();

  for (const part of q.split(/[\s,，。！？!?；;、]+/)) {
    const p = part.trim();
    if (p.length >= 1) tokens.add(p);
  }

  // Also add CJK bigrams for natural Chinese phrase recall
  const cjkRuns = q.match(/[\u4e00-\u9fff]+/g) || [];
  for (const run of cjkRuns) {
    if (run.length >= 2 && run.length <= 6) tokens.add(run);
    for (let i = 0; i <= run.length - 2; i++) {
      tokens.add(run.slice(i, i + 2));
    }
  }

  return Array.from(tokens);
}

/**
 * Case-insensitive multi-token search across `session-log.jsonl` (user + assistant + tool_summary).
 */
export function searchSessionHistory(query, limit = 10, tenantId) {
  const rawQuery = String(query || '').trim();
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 10));
  if (!rawQuery) return [];

  const lowerQuery = rawQuery.toLowerCase();
  const tokens = tokenizeQuery(rawQuery);
  if (tokens.length === 0) return [];

  const all = readAllSessionEvents(tenantId);
  const now = Date.now();
  const matches = [];

  for (const ev of all) {
    if (ev.type !== 'user' && ev.type !== 'assistant' && ev.type !== 'tool_summary') continue;
    const text =
      ev.type === 'tool_summary'
        ? `${ev.tool || ''} ${ev.argsSummary || ''} ${ev.summary || ''}`.trim()
        : String(ev.content || '').trim();
    if (!text) continue;

    const lowerText = text.toLowerCase();
    let hitCount = 0;
    let firstIdx = -1;

    for (const tok of tokens) {
      const idx = lowerText.indexOf(tok);
      if (idx >= 0) {
        hitCount += 1;
        if (firstIdx < 0 || idx < firstIdx) firstIdx = idx;
      }
    }

    if (hitCount === 0) continue;

    const exactIdx = lowerText.indexOf(lowerQuery);
    const exactBonus = exactIdx >= 0 ? 5 : 0;
    const coverage = hitCount / tokens.length;
    const ageHours = Math.max(0, (now - (Number(ev.timestamp) || now)) / 3_600_000);
    const recencyBoost = 1 / (1 + ageHours / 48);
    const score = Math.round((exactBonus + hitCount * 2 + coverage * 3 + recencyBoost) * 100) / 100;

    const anchor = exactIdx >= 0 ? exactIdx : Math.max(0, firstIdx);
    const start = Math.max(0, anchor - 50);
    const snippetCore = text.slice(start, start + 220);
    const snippet = `${start > 0 ? '...' : ''}${snippetCore}${start + 220 < text.length ? '...' : ''}`;

    matches.push({
      id: ev.id,
      type: ev.type,
      tool: ev.tool || undefined,
      timestamp: ev.timestamp,
      timeLabel: formatTimeShort(ev.timestamp),
      snippet,
      score,
    });
  }

  return matches
    .sort((a, b) => b.score - a.score || b.timestamp - a.timestamp)
    .slice(0, safeLimit);
}
