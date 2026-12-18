import fs from 'node:fs';
import crypto from 'node:crypto';
import { tenantFilePath } from './tenantContext.mjs';

const VALID_CATEGORIES = new Set(['preference', 'habit', 'person', 'goal', 'location', 'note']);
const CATEGORY_LABELS = {
  preference: '偏好',
  habit: '习惯',
  person: '人物',
  goal: '目标',
  location: '地点',
  note: '记忆',
};

const MAX_MEMORIES = 120;
const MAX_CHAT_TURNS = 150;

function getMemoryGraphPath() {
  return tenantFilePath('memory-graph.json');
}

function getChatHistoryPath() {
  return tenantFilePath('chat-history.json');
}

function readJsonArray(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.items)) return parsed.items;
    if (Array.isArray(parsed?.turns)) return parsed.turns;
    return [];
  } catch {
    return [];
  }
}

function writeJsonSafe(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function normalizeCategory(category) {
  const c = String(category || 'note').trim().toLowerCase();
  return VALID_CATEGORIES.has(c) ? c : 'note';
}

function normalizeCompareText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function extractBigrams(text) {
  const clean = normalizeCompareText(text);
  const set = new Set();
  if (clean.length < 2) {
    if (clean) set.add(clean);
    return set;
  }
  for (let i = 0; i < clean.length - 1; i++) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

function diceSimilarity(a, b) {
  const sa = extractBigrams(a);
  const sb = extractBigrams(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const tok of sa) {
    if (sb.has(tok)) inter++;
  }
  return (2 * inter) / (sa.size + sb.size);
}

function extractRecallTokens(text) {
  const input = String(text || '').trim().toLowerCase();
  const tokens = new Set();
  if (!input) return tokens;

  const latin = input.match(/[a-z0-9][a-z0-9._+-]*/g) || [];
  for (const tok of latin) {
    if (tok.length >= 2) tokens.add(tok);
  }

  const cjkRuns = input.match(/[\u4e00-\u9fff]+/g) || [];
  for (const run of cjkRuns) {
    if (run.length === 1) {
      tokens.add(run);
      continue;
    }
    if (run.length <= 4) {
      tokens.add(run);
    }
    for (let i = 0; i <= run.length - 2; i++) {
      tokens.add(run.slice(i, i + 2));
    }
  }
  return tokens;
}

function sanitizeMemoryItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const content = String(raw.content || '').trim();
  if (!content) return null;
  const now = Date.now();
  const createdAt = Number(raw.createdAt) || now;
  const updatedAt = Number(raw.updatedAt) || createdAt;
  const weight = Number.isFinite(Number(raw.weight)) ? Math.max(0.1, Math.min(20, Number(raw.weight))) : 1;
  return {
    id: String(raw.id || `mem_${crypto.randomBytes(5).toString('hex')}`),
    category: normalizeCategory(raw.category),
    content: content.slice(0, 180),
    weight: Math.round(weight * 100) / 100,
    createdAt,
    updatedAt,
  };
}

/**
 * Lists all structured long-term memory facts for the current tenant.
 */
export function listMemories() {
  const rawList = readJsonArray(getMemoryGraphPath());
  return rawList
    .map(sanitizeMemoryItem)
    .filter(Boolean)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Adds a structured memory fact with similarity deduplication and a 120-fact cap.
 */
export function addMemoryFact({ content, category = 'note', weight = 1 } = {}) {
  const cleanContent = String(content || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
  if (cleanContent.length < 2) return null;

  const safeCategory = normalizeCategory(category);
  const safeWeight = Number.isFinite(Number(weight)) ? Math.max(0.5, Math.min(10, Number(weight))) : 1;
  const now = Date.now();
  const memories = listMemories();
  const normNew = normalizeCompareText(cleanContent);

  // Deduplicate exact or highly similar existing memory facts
  const existingIdx = memories.findIndex((item) => {
    const normOld = normalizeCompareText(item.content);
    if (!normOld || !normNew) return false;
    if (normOld === normNew) return true;
    if (normNew.length >= 6 && normOld.length >= 6) {
      if (normOld.includes(normNew) || normNew.includes(normOld)) {
        const ratio = Math.min(normOld.length, normNew.length) / Math.max(normOld.length, normNew.length);
        if (ratio >= 0.72) return true;
      }
    }
    return diceSimilarity(normOld, normNew) >= 0.78;
  });

  let savedItem;
  if (existingIdx >= 0) {
    const prev = memories[existingIdx];
    const nextContent = cleanContent.length > prev.content.length ? cleanContent : prev.content;
    const nextCategory = prev.category === 'note' && safeCategory !== 'note' ? safeCategory : prev.category;
    savedItem = {
      ...prev,
      category: nextCategory,
      content: nextContent,
      weight: Math.round(Math.min(10, (Number(prev.weight) || 1) + Math.max(0.5, safeWeight * 0.5)) * 100) / 100,
      updatedAt: now,
    };
    memories[existingIdx] = savedItem;
  } else {
    savedItem = {
      id: `mem_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      category: safeCategory,
      content: cleanContent,
      weight: safeWeight,
      createdAt: now,
      updatedAt: now,
    };
    memories.unshift(savedItem);
  }

  // Enforce MAX_MEMORIES (120) by keeping highest-value & freshest facts
  let finalList = memories;
  if (finalList.length > MAX_MEMORIES) {
    const newestTs = now;
    finalList = [...finalList]
      .sort((a, b) => {
        const recA = 1 / (1 + Math.max(0, newestTs - a.updatedAt) / (86_400_000 * 14));
        const recB = 1 / (1 + Math.max(0, newestTs - b.updatedAt) / (86_400_000 * 14));
        const scoreA = a.weight * 2 + recA;
        const scoreB = b.weight * 2 + recB;
        return scoreB - scoreA;
      })
      .slice(0, MAX_MEMORIES)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  writeJsonSafe(getMemoryGraphPath(), finalList);
  return savedItem;
}

/**
 * Deletes a structured memory fact by ID for the current tenant.
 */
export function deleteMemoryFact(id) {
  const targetId = String(id || '').trim();
  if (!targetId) {
    return { ok: false, deleted: false, id: '' };
  }
  const memories = listMemories();
  const next = memories.filter((m) => m.id !== targetId);
  const deleted = next.length !== memories.length;
  if (deleted) {
    writeJsonSafe(getMemoryGraphPath(), next);
  }
  return { ok: true, deleted, id: targetId, remaining: next.length };
}

const EXTRACTION_RULES = [
  {
    category: 'location',
    weight: 2,
    regex: /我(?:目前|现在|平时|家)?(?:住在|住|在|来自)([\u4e00-\u9fffA-Za-z0-9·\-]{2,24})/,
    prefix: (m) => m[0],
  },
  {
    category: 'preference',
    weight: 2,
    regex: /我(?:平时|最|超|非常|特别|比较|挺)?(?:喜欢|爱吃|爱喝|常喝|常吃|偏好)([^，,。！？!?；;\n]{2,36})/,
    prefix: (m) => m[0],
  },
  {
    category: 'preference',
    weight: 2,
    regex: /我(?:从来|平时|基本|一般)?不(?:吃|喜欢|爱吃|爱喝|喝)([^，,。！？!?；;\n]{1,32})/,
    prefix: (m) => m[0],
  },
  {
    category: 'person',
    weight: 2.5,
    regex: /我(?:叫|名字是|的名字是|姓)([\u4e00-\u9fffA-Za-z0-9_\-]{1,20})/,
    prefix: (m) => m[0],
  },
  {
    category: 'habit',
    weight: 1.8,
    regex: /我(?:每天|通常|习惯|一般|经常|总是)([^，,。！？!?；;\n]{3,42})/,
    prefix: (m) => m[0],
  },
  {
    category: 'goal',
    weight: 2,
    regex: /我(?:想要|打算|计划|目标是|今年要|最近想|准备)([^，,。！？!?；;\n]{3,42})/,
    prefix: (m) => m[0],
  },
];

function isInterrogativeClause(clause) {
  const s = String(clause || '').trim();
  if (!s) return true;
  if (/[?？]$/.test(s)) return true;
  if (/(什么|哪个|哪里|哪儿|怎么|多少|几点|是不是|能不能|可以吗|好不好|吗$|呢$)/.test(s)) return true;
  return false;
}

function cleanExtractedFact(raw) {
  return String(raw || '')
    .replace(/^[，,、\s]+/, '')
    .replace(/[，,、；;。！？!?~～\s]+$/g, '')
    .replace(/(?:呀|啊|哦|啦|吧|哈|咯|噢)+$/g, '')
    .trim();
}

/**
 * Fast, zero-latency Chinese heuristic extractor capturing clear user self-disclosures
 * and persisting them cleanly to the tenant's memory graph.
 */
export function autoExtractMemoriesFromText(userText) {
  const raw = String(userText || '').trim();
  if (raw.length < 4 || raw.length > 600) return [];

  const clauses = raw
    .split(/[。！？!?；;\n]+/)
    .map((c) => c.trim())
    .filter((c) => c.length >= 4);

  const saved = [];
  const seenKeys = new Set();

  for (const clause of clauses) {
    if (isInterrogativeClause(clause)) continue;

    // Split comma-separated sub-clauses for clean atomic facts (e.g. "我住上海，我喜欢喝冰美式")
    const subClauses = clause.split(/[，,]+/).map((s) => s.trim()).filter((s) => s.length >= 4);
    const candidates = subClauses.length > 0 ? subClauses : [clause];

    for (const part of candidates) {
      if (isInterrogativeClause(part)) continue;

      for (const rule of EXTRACTION_RULES) {
        const m = part.match(rule.regex);
        if (!m) continue;

        const payloadTail = String(m[1] || '').trim();
        // Skip generic location phrases like "我在家里看电视" / "我在想" / "我在外面" / "我在忙"
        if (
          rule.category === 'location' &&
          /^(想|看|做|吃|喝|玩|忙|等|用|写|听|问|说|找|查|上班|开会|睡觉|休息|家里|公司|学校|这里|那里|哪)/.test(
            payloadTail
          )
        ) {
          continue;
        }
        if (payloadTail.length < 1) continue;

        const factText = cleanExtractedFact(rule.prefix(m));
        if (factText.length < 4 || factText.length > 64) continue;

        const dedupKey = `${rule.category}:${normalizeCompareText(factText)}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        const item = addMemoryFact({
          content: factText,
          category: rule.category,
          weight: rule.weight,
        });
        if (item) saved.push(item);
        break;
      }
    }
  }

  return saved;
}

/**
 * Ranks memories by keyword token overlap + weight + recency and returns concise
 * bullet lines for system prompt injection.
 */
export function recallRelevantMemories(queryText = '', limit = 8) {
  const maxItems = Math.max(1, Math.min(24, Number(limit) || 8));
  const memories = listMemories();
  if (memories.length === 0) return '';

  const queryTokens = extractRecallTokens(queryText);
  const now = Date.now();

  const ranked = memories
    .map((mem) => {
      const memTokens = extractRecallTokens(mem.content);
      let overlap = 0;
      if (queryTokens.size > 0 && memTokens.size > 0) {
        for (const tok of queryTokens) {
          if (memTokens.has(tok)) overlap += 1;
        }
      }

      const ageDays = Math.max(0, (now - mem.updatedAt) / 86_400_000);
      const recencyBoost = 1 / (1 + ageDays / 14); // 1.0 today, 0.5 at 14 days
      const weightBoost = Math.min(10, Number(mem.weight) || 1) * 0.8;
      const overlapBoost = overlap * 4.5;
      const score = overlapBoost + weightBoost + recencyBoost * 1.5;

      return { mem, score, overlap };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, maxItems);

  return ranked
    .map(({ mem }) => {
      const label = CATEGORY_LABELS[mem.category] || '记忆';
      return `- [${label}] ${mem.content}`;
    })
    .join('\n');
}

/**
 * Reads the current tenant's persistent chat history (newest `limit` turns in chronological order).
 */
export function getChatHistory(limit = 80) {
  const safeLimit = Math.max(1, Math.min(MAX_CHAT_TURNS, Number(limit) || 80));
  const list = readJsonArray(getChatHistoryPath());
  return list.slice(-safeLimit);
}

/**
 * Appends one or more chat turns to the current tenant's persistent chat history,
 * capping storage at the newest 150 turns.
 */
export function appendChatTurns(turns = []) {
  const incoming = (Array.isArray(turns) ? turns : [turns])
    .filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string')
    .map((t) => {
      const clean = {
        role: t.role,
        content: t.content.trim().slice(0, 2000),
        timestamp: Number(t.timestamp) || Date.now(),
      };
      if (t.mood) clean.mood = String(t.mood);
      if (t.actionBadge) clean.actionBadge = String(t.actionBadge);
      return clean;
    })
    .filter((t) => t.content.length > 0);

  if (incoming.length === 0) return getChatHistory(MAX_CHAT_TURNS);

  const existing = readJsonArray(getChatHistoryPath());
  const merged = [...existing, ...incoming].slice(-MAX_CHAT_TURNS);
  writeJsonSafe(getChatHistoryPath(), merged);
  return merged;
}

/**
 * Clears the current tenant's persistent chat history.
 */
export function clearChatHistory() {
  writeJsonSafe(getChatHistoryPath(), []);
  return { ok: true };
}
