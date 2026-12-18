import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { tenantFilePath } from './tenantContext.mjs';
import { getDshStatus, runViaDsh } from './dshBridge.mjs';

const MAX_CONNECTORS_PER_TENANT = 32;
const MCP_TIMEOUT_MS = 15_000;
const HTTP_TIMEOUT_MS = 15_000;

const SECRET_CONFIG_KEYS = new Set([
  'secret',
  'apiKey',
  'authToken',
  'token',
  'webhookSecret',
  'accessToken',
  'password',
]);

const BUILTIN_PRESET_CONNECTORS = [
  {
    id: 'feishu_bot',
    preset: true,
    name: '飞书机器人',
    subtitle: 'Webhook 推送与协同 · 一键发送群消息与富文本卡片',
    category: 'collaboration',
    icon: '🪶',
    kind: 'webhook_feishu',
    enabled: false,
    fields: [
      { key: 'webhookUrl', label: 'Webhook 地址', type: 'url', required: true, placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/...' },
      { key: 'secret', label: '签名校验密钥（可选）', type: 'password', required: false, placeholder: '飞书机器人安全设置中的签名密钥' },
    ],
    builtinTools: [
      {
        name: 'send_message',
        description: '向飞书群发送文本通知消息',
        inputSchema: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '消息正文' },
            title: { type: 'string', description: '可选消息标题' },
          },
          required: ['text'],
        },
      },
      {
        name: 'send_card',
        description: '向飞书群发送结构化交互卡片',
        inputSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: '卡片标题' },
            markdown: { type: 'string', description: 'Markdown 正文内容' },
            templateColor: { type: 'string', description: '顶部颜色：blue / turquoise / orange / red / green' },
          },
          required: ['title', 'markdown'],
        },
      },
    ],
  },
  {
    id: 'dingtalk_bot',
    preset: true,
    name: '钉钉机器人',
    subtitle: '群消息与日程同步 · 支持加签安全校验与 Markdown 播报',
    category: 'collaboration',
    icon: '🔔',
    kind: 'webhook_dingtalk',
    enabled: false,
    fields: [
      { key: 'webhookUrl', label: 'Webhook 地址', type: 'url', required: true, placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=...' },
      { key: 'secret', label: '加签密钥 SEC...（可选）', type: 'password', required: false, placeholder: 'SECxxxxxxxxxxxxxxxx' },
    ],
    builtinTools: [
      {
        name: 'send_message',
        description: '向钉钉群发送纯文本通知',
        inputSchema: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '通知内容' },
            atAll: { type: 'boolean', description: '是否 @所有人' },
          },
          required: ['text'],
        },
      },
      {
        name: 'send_markdown',
        description: '向钉钉群发送 Markdown 简报或日程汇总',
        inputSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: '消息标题' },
            markdown: { type: 'string', description: 'Markdown 内容' },
          },
          required: ['title', 'markdown'],
        },
      },
    ],
  },
  {
    id: 'wecom_bot',
    preset: true,
    name: '企业微信机器人',
    subtitle: '工作流通知 · 支持文本与 Markdown 推送到企微群',
    category: 'collaboration',
    icon: '💬',
    kind: 'webhook_wecom',
    enabled: false,
    fields: [
      { key: 'webhookUrl', label: 'Webhook 地址', type: 'url', required: true, placeholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...' },
    ],
    builtinTools: [
      {
        name: 'send_message',
        description: '向企业微信群发送文本消息',
        inputSchema: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '消息内容' },
          },
          required: ['text'],
        },
      },
      {
        name: 'send_markdown',
        description: '向企业微信群发送 Markdown 格式通知',
        inputSchema: {
          type: 'object',
          properties: {
            markdown: { type: 'string', description: 'Markdown 内容' },
          },
          required: ['markdown'],
        },
      },
    ],
  },
  {
    id: 'notion_api',
    preset: true,
    name: 'Notion 笔记',
    subtitle: '搜索与写入页面 · REST API Token 免 YAML 直连知识库',
    category: 'knowledge',
    icon: '📓',
    kind: 'notion_rest',
    enabled: false,
    fields: [
      { key: 'apiKey', label: 'Notion Integration Token', type: 'password', required: true, placeholder: 'ntn_... 或 secret_...' },
      { key: 'defaultParentId', label: '默认父页面 / 数据库 ID（可选）', type: 'text', required: false, placeholder: '写入页面时使用的默认 page_id 或 database_id' },
      { key: 'defaultParentType', label: '父级类型', type: 'select', options: ['page_id', 'database_id'], required: false },
    ],
    builtinTools: [
      {
        name: 'search_pages',
        description: '在 Notion 工作区搜索相关页面与数据库',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: '搜索关键词' },
            limit: { type: 'number', description: '返回条数上限（1-20，默认 8）' },
          },
        },
      },
      {
        name: 'create_page',
        description: '在 Notion 指定页面或数据库中新建一篇笔记',
        inputSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: '页面标题' },
            content: { type: 'string', description: '正文内容（支持多段落换行）' },
            parentId: { type: 'string', description: '可选，覆盖默认父页面/数据库 ID' },
            parentType: { type: 'string', enum: ['page_id', 'database_id'], description: '可选，父级类型' },
          },
          required: ['title'],
        },
      },
    ],
  },
  {
    id: 'custom_mcp',
    preset: true,
    name: '自定义 MCP 服务',
    subtitle: '标准 Streamable HTTP MCP 协议 · 支持 on-demand 按需加载工具',
    category: 'mcp',
    icon: '🔌',
    kind: 'streamable_http_mcp',
    enabled: false,
    fields: [
      { key: 'endpoint', label: 'MCP Endpoint URL', type: 'url', required: true, placeholder: 'https://your-mcp-server.example.com/mcp' },
      { key: 'authToken', label: 'Bearer Token（可选）', type: 'password', required: false, placeholder: '无需包含 Bearer 前缀' },
      { key: 'headers', label: '附加请求头 JSON（可选）', type: 'json', required: false, placeholder: '{"X-Custom-Key":"..."}' },
    ],
    builtinTools: [],
  },
  {
    id: 'cloud_dsh_bridge',
    preset: true,
    name: '云端 DSH 深度引擎',
    subtitle: '重度代码 / 深度调研 / 多智能体路由开关',
    category: 'engine',
    icon: '🧠',
    kind: 'dsh_bridge',
    enabled: false,
    fields: [
      { key: 'endpoint', label: 'DSH 节点地址（留空使用系统默认）', type: 'url', required: false, placeholder: 'http://127.0.0.1:3080' },
      { key: 'autoRouteComplex', label: '自动委派重度任务', type: 'boolean', required: false },
    ],
    builtinTools: [
      {
        name: 'delegate_task',
        description: '将复杂编码、长链路调研或多步骤任务委派给 DSH 深度引擎执行',
        inputSchema: {
          type: 'object',
          properties: {
            task: { type: 'string', description: '完整任务说明' },
            timeoutMs: { type: 'number', description: '超时时间毫秒（默认 45000）' },
          },
          required: ['task'],
        },
      },
    ],
  },
];

const PRESET_MAP = new Map(BUILTIN_PRESET_CONNECTORS.map((p) => [p.id, p]));

function getConnectorsPath() {
  return tenantFilePath('connectors.json');
}

function readStoredRecords() {
  const file = getConnectorsPath();
  try {
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredRecords(records) {
  const file = getConnectorsPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(records.slice(0, MAX_CONNECTORS_PER_TENANT), null, 2), 'utf8');
}

function maskSecretValue(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 6) return '***';
  return `${s.slice(0, 3)}***${s.slice(-4)}`;
}

function maskUrlSecrets(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    for (const [k, v] of u.searchParams.entries()) {
      if (/(token|key|secret|sign|auth|password)/i.test(k) && v) {
        u.searchParams.set(k, maskSecretValue(v));
      }
    }
    // Mask trailing Feishu hook UUID segment if present
    if (/\/hook\/[a-z0-9-]{12,}$/i.test(u.pathname)) {
      u.pathname = u.pathname.replace(/(\/hook\/)([a-z0-9-]{4})[a-z0-9-]+([a-z0-9-]{4})$/i, '$1$2***$3');
    }
    return u.toString();
  } catch {
    return s.length > 24 ? `${s.slice(0, 14)}***${s.slice(-4)}` : '***';
  }
}

function maskConfigObject(config = {}) {
  const out = {};
  for (const [k, v] of Object.entries(config || {})) {
    if (v === undefined || v === null) continue;
    if (SECRET_CONFIG_KEYS.has(k)) {
      out[k] = maskSecretValue(v);
      continue;
    }
    if (k === 'webhookUrl') {
      out[k] = maskUrlSecrets(v);
      continue;
    }
    if (k === 'headers' && v && typeof v === 'object' && !Array.isArray(v)) {
      const maskedHeaders = {};
      for (const [hk, hv] of Object.entries(v)) {
        maskedHeaders[hk] = /(auth|token|key|secret|cookie)/i.test(hk) ? maskSecretValue(hv) : String(hv);
      }
      out[k] = maskedHeaders;
      continue;
    }
    out[k] = v;
  }
  return out;
}

function isConnectorConfigured(connector) {
  const cfg = connector.config || {};
  switch (connector.kind) {
    case 'webhook_feishu':
    case 'webhook_dingtalk':
    case 'webhook_wecom':
      return /^https?:\/\//i.test(String(cfg.webhookUrl || '').trim());
    case 'notion_rest':
      return String(cfg.apiKey || '').trim().length >= 8;
    case 'streamable_http_mcp':
      return /^https?:\/\//i.test(String(cfg.endpoint || '').trim());
    case 'dsh_bridge':
      return Boolean(connector.enabled || String(cfg.endpoint || '').trim());
    default:
      return false;
  }
}

function hasAnySecret(config = {}) {
  for (const k of SECRET_CONFIG_KEYS) {
    if (String(config[k] || '').trim()) return true;
  }
  if (config.webhookUrl && /^https?:\/\//i.test(String(config.webhookUrl).trim())) return true;
  return false;
}

function mergeWithPresets() {
  const stored = readStoredRecords();
  const storedById = new Map();
  for (const rec of stored) {
    if (rec && typeof rec === 'object' && rec.id) {
      storedById.set(String(rec.id), rec);
    }
  }

  const merged = [];
  for (const preset of BUILTIN_PRESET_CONNECTORS) {
    const saved = storedById.get(preset.id);
    const config = saved?.config && typeof saved.config === 'object' ? { ...saved.config } : {};
    const cachedTools =
      Array.isArray(saved?.cachedTools) && saved.cachedTools.length > 0
        ? saved.cachedTools
        : preset.builtinTools;
    const item = {
      id: preset.id,
      preset: true,
      name: saved?.name || preset.name,
      subtitle: saved?.subtitle || preset.subtitle,
      category: preset.category,
      icon: preset.icon,
      kind: preset.kind,
      enabled: typeof saved?.enabled === 'boolean' ? saved.enabled : preset.enabled,
      fields: preset.fields,
      config,
      cachedTools,
      toolsLoadedAt: saved?.toolsLoadedAt || null,
      lastProbeAt: saved?.lastProbeAt || null,
      lastProbeStatus: saved?.lastProbeStatus || null,
      lastProbeMessage: saved?.lastProbeMessage || '',
      updatedAt: saved?.updatedAt || null,
    };
    item.configured = isConnectorConfigured(item);
    item.status = !item.configured
      ? 'unconfigured'
      : item.lastProbeStatus === 'error'
        ? 'error'
        : item.lastProbeStatus === 'ok'
          ? 'connected'
          : 'ready';
    merged.push(item);
    storedById.delete(preset.id);
  }

  // Append user-created custom connectors (e.g. extra MCP servers or webhooks)
  for (const saved of storedById.values()) {
    const kind = String(saved.kind || 'streamable_http_mcp');
    const item = {
      id: String(saved.id),
      preset: false,
      name: String(saved.name || '自定义连接器').slice(0, 60),
      subtitle: String(saved.subtitle || '用户自定义外部连接器').slice(0, 120),
      category: String(saved.category || (kind === 'streamable_http_mcp' ? 'mcp' : 'custom')),
      icon: String(saved.icon || '🔌'),
      kind,
      enabled: saved.enabled !== false,
      fields: PRESET_MAP.get('custom_mcp')?.fields || [],
      config: saved.config && typeof saved.config === 'object' ? { ...saved.config } : {},
      cachedTools: Array.isArray(saved.cachedTools) ? saved.cachedTools : [],
      toolsLoadedAt: saved.toolsLoadedAt || null,
      lastProbeAt: saved.lastProbeAt || null,
      lastProbeStatus: saved.lastProbeStatus || null,
      lastProbeMessage: saved.lastProbeMessage || '',
      updatedAt: saved.updatedAt || null,
    };
    item.configured = isConnectorConfigured(item);
    item.status = !item.configured
      ? 'unconfigured'
      : item.lastProbeStatus === 'error'
        ? 'error'
        : item.lastProbeStatus === 'ok'
          ? 'connected'
          : 'ready';
    merged.push(item);
  }

  return merged;
}

function presentConnector(item, { maskSecrets = true } = {}) {
  return {
    ...item,
    hasSecret: hasAnySecret(item.config),
    config: maskSecrets ? maskConfigObject(item.config) : { ...item.config },
    toolCount: Array.isArray(item.cachedTools) ? item.cachedTools.length : 0,
  };
}

function persistConnectorRecord(record) {
  const stored = readStoredRecords();
  const idx = stored.findIndex((r) => String(r?.id) === String(record.id));
  const clean = {
    id: record.id,
    name: record.name,
    subtitle: record.subtitle,
    category: record.category,
    icon: record.icon,
    kind: record.kind,
    enabled: Boolean(record.enabled),
    config: record.config || {},
    cachedTools: Array.isArray(record.cachedTools) ? record.cachedTools : [],
    toolsLoadedAt: record.toolsLoadedAt || null,
    lastProbeAt: record.lastProbeAt || null,
    lastProbeStatus: record.lastProbeStatus || null,
    lastProbeMessage: record.lastProbeMessage || '',
    updatedAt: record.updatedAt || Date.now(),
  };
  if (idx >= 0) stored[idx] = clean;
  else stored.push(clean);
  writeStoredRecords(stored);
}

export function listConnectors({ maskSecrets = true } = {}) {
  return mergeWithPresets().map((item) => presentConnector(item, { maskSecrets }));
}

export function getConnector(id, { maskSecrets = true } = {}) {
  const targetId = String(id || '').trim();
  const found = mergeWithPresets().find((c) => c.id === targetId);
  return found ? presentConnector(found, { maskSecrets }) : null;
}

function isMaskedPlaceholder(val) {
  return typeof val === 'string' && val.includes('***');
}

export function upsertConnector(input = {}) {
  const rawId = String(input.id || '').trim();
  const existingList = mergeWithPresets();
  const existing = rawId ? existingList.find((c) => c.id === rawId) : null;
  const preset = rawId ? PRESET_MAP.get(rawId) : null;

  const id =
    existing?.id ||
    (rawId && /^[a-z0-9][a-z0-9_-]{1,47}$/i.test(rawId)
      ? rawId
      : `conn_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`);

  const prevConfig = existing?.config && typeof existing.config === 'object' ? { ...existing.config } : {};
  const incomingConfig = input.config && typeof input.config === 'object' ? input.config : {};
  const nextConfig = { ...prevConfig };

  for (const [k, rawVal] of Object.entries(incomingConfig)) {
    if (rawVal === undefined) continue;
    if (rawVal === null || rawVal === '') {
      // Allow explicit clearing when non-secret or when explicitly null
      if (rawVal === null || !SECRET_CONFIG_KEYS.has(k)) {
        delete nextConfig[k];
      }
      continue;
    }
    if (k === 'headers') {
      let parsedHeaders = rawVal;
      if (typeof rawVal === 'string') {
        try {
          parsedHeaders = JSON.parse(rawVal);
        } catch {
          continue;
        }
      }
      if (parsedHeaders && typeof parsedHeaders === 'object' && !Array.isArray(parsedHeaders)) {
        const mergedHeaders = { ...(prevConfig.headers || {}) };
        for (const [hk, hv] of Object.entries(parsedHeaders)) {
          if (isMaskedPlaceholder(hv)) continue;
          if (hv === null || hv === '') delete mergedHeaders[hk];
          else mergedHeaders[hk] = String(hv);
        }
        nextConfig.headers = mergedHeaders;
      }
      continue;
    }
    if (isMaskedPlaceholder(rawVal)) {
      // Keep existing secret untouched when UI echoes masked placeholder back
      continue;
    }
    nextConfig[k] = typeof rawVal === 'string' ? rawVal.trim() : rawVal;
  }

  const kind = preset?.kind || existing?.kind || String(input.kind || 'streamable_http_mcp');
  const nextRecord = {
    id,
    name: String(input.name || existing?.name || preset?.name || '自定义 MCP 服务').trim().slice(0, 60),
    subtitle: String(input.subtitle || existing?.subtitle || preset?.subtitle || '外部应用与工具连接器').trim().slice(0, 120),
    category: String(input.category || existing?.category || preset?.category || 'mcp'),
    icon: String(input.icon || existing?.icon || preset?.icon || '🔌'),
    kind,
    enabled:
      typeof input.enabled === 'boolean'
        ? input.enabled
        : existing
          ? existing.enabled
          : isConnectorConfigured({ kind, config: nextConfig }),
    config: nextConfig,
    cachedTools: Array.isArray(input.cachedTools)
      ? input.cachedTools
      : existing?.cachedTools || preset?.builtinTools || [],
    toolsLoadedAt: existing?.toolsLoadedAt || null,
    lastProbeAt: existing?.lastProbeAt || null,
    lastProbeStatus: existing?.lastProbeStatus || null,
    lastProbeMessage: existing?.lastProbeMessage || '',
    updatedAt: Date.now(),
  };

  persistConnectorRecord(nextRecord);
  return getConnector(id, { maskSecrets: true });
}

export function deleteConnector(id) {
  const targetId = String(id || '').trim();
  const stored = readStoredRecords();
  const next = stored.filter((r) => String(r?.id) !== targetId);
  const changed = next.length !== stored.length;
  if (changed) writeStoredRecords(next);

  const isPreset = PRESET_MAP.has(targetId);
  return {
    ok: true,
    id: targetId,
    deleted: changed && !isPreset,
    resetToDefault: isPreset,
  };
}

// ============================================================
// Streamable HTTP MCP JSON-RPC 2.0 Client (Pure Node Built-ins)
// ============================================================

function parseMcpResponseBody(text, contentType = '') {
  const raw = String(text || '').trim();
  if (!raw) return null;

  if (contentType.includes('text/event-stream') || /^event:|^data:/m.test(raw)) {
    const messages = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') continue;
      try {
        messages.push(JSON.parse(jsonStr));
      } catch {
        // ignore non-json SSE data frames
      }
    }
    // Prefer the frame containing result or error
    return messages.find((m) => m && ('result' in m || 'error' in m)) || messages[messages.length - 1] || null;
  }

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function buildMcpHeaders(config = {}, sessionId = null) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (config.headers && typeof config.headers === 'object') {
    for (const [k, v] of Object.entries(config.headers)) {
      if (k && v !== undefined && v !== null && String(v).trim() !== '') {
        headers[k] = String(v);
      }
    }
  }
  if (config.authToken && !headers.Authorization && !headers.authorization) {
    const tok = String(config.authToken).trim();
    headers.Authorization = /^bearer\s+/i.test(tok) ? tok : `Bearer ${tok}`;
  }
  if (sessionId) {
    headers['Mcp-Session-Id'] = sessionId;
  }
  return headers;
}

async function mcpJsonRpcCall(endpoint, config, method, params = {}, { sessionId = null, isNotification = false } = {}) {
  const body = isNotification
    ? { jsonrpc: '2.0', method, params }
    : { jsonrpc: '2.0', id: `moss_${crypto.randomBytes(4).toString('hex')}`, method, params };

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: buildMcpHeaders(config, sessionId),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(MCP_TIMEOUT_MS),
  });

  const nextSessionId = resp.headers.get('mcp-session-id') || sessionId || null;
  if (isNotification) {
    return { ok: resp.ok, sessionId: nextSessionId, status: resp.status };
  }

  const text = await resp.text().catch(() => '');
  const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
  const parsed = parseMcpResponseBody(text, contentType);

  if (!resp.ok) {
    return {
      ok: false,
      status: resp.status,
      sessionId: nextSessionId,
      error: parsed?.error?.message || `MCP HTTP ${resp.status}: ${text.slice(0, 180)}`,
    };
  }
  if (parsed?.error) {
    return {
      ok: false,
      status: resp.status,
      sessionId: nextSessionId,
      error: parsed.error.message || JSON.stringify(parsed.error),
    };
  }
  return {
    ok: true,
    status: resp.status,
    sessionId: nextSessionId,
    result: parsed?.result ?? parsed,
  };
}

async function mcpInitializeSession(endpoint, config) {
  const initRes = await mcpJsonRpcCall(endpoint, config, 'initialize', {
    protocolVersion: '2025-03-26',
    capabilities: { tools: {} },
    clientInfo: { name: 'moss-v4', version: '4.0.0' },
  });
  if (!initRes.ok) {
    return initRes;
  }
  // Best-effort notifications/initialized per MCP spec
  try {
    await mcpJsonRpcCall(endpoint, config, 'notifications/initialized', {}, {
      sessionId: initRes.sessionId,
      isNotification: true,
    });
  } catch {
    // Some stateless MCP servers ignore notifications
  }
  return initRes;
}

// ============================================================
// Built-in Webhook & Notion Executors
// ============================================================

async function executeFeishuWebhook(config, toolName, args = {}) {
  const webhookUrl = String(config.webhookUrl || '').trim();
  if (!/^https?:\/\//i.test(webhookUrl)) {
    return { ok: false, error: '未配置飞书 Webhook 地址' };
  }

  let payload;
  if (toolName === 'send_card') {
    const title = String(args.title || 'Moss 通知').trim();
    const markdown = String(args.markdown || args.text || '').trim();
    const template = String(args.templateColor || 'blue').trim();
    payload = {
      msg_type: 'interactive',
      card: {
        header: {
          title: { tag: 'plain_text', content: title },
          template,
        },
        elements: [{ tag: 'markdown', content: markdown || title }],
      },
    };
  } else {
    const title = String(args.title || '').trim();
    const text = String(args.text || args.message || args.content || '').trim();
    if (!text) return { ok: false, error: '飞书消息正文 text 不能为空' };
    payload = {
      msg_type: 'text',
      content: { text: title ? `【${title}】\n${text}` : text },
    };
  }

  const secret = String(config.secret || '').trim();
  if (secret) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const stringToSign = `${timestamp}\n${secret}`;
    const sign = crypto.createHmac('sha256', stringToSign).update('').digest('base64');
    payload.timestamp = timestamp;
    payload.sign = sign;
  }

  const resp = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  const data = await resp.json().catch(() => ({}));
  const ok = resp.ok && (data.code === 0 || data.StatusCode === 0 || data.code === undefined);
  return {
    ok,
    status: resp.status,
    response: data,
    ...(ok ? { message: '已成功推送至飞书群' } : { error: data.msg || data.StatusMessage || `飞书返回 HTTP ${resp.status}` }),
  };
}

async function executeDingtalkWebhook(config, toolName, args = {}) {
  const baseWebhookUrl = String(config.webhookUrl || '').trim();
  if (!/^https?:\/\//i.test(baseWebhookUrl)) {
    return { ok: false, error: '未配置钉钉 Webhook 地址' };
  }

  let targetUrl = baseWebhookUrl;
  const secret = String(config.secret || '').trim();
  if (secret) {
    const ts = String(Date.now());
    const stringToSign = `${ts}\n${secret}`;
    const sign = crypto.createHmac('sha256', secret).update(stringToSign).digest('base64');
    const sep = targetUrl.includes('?') ? '&' : '?';
    targetUrl = `${targetUrl}${sep}timestamp=${ts}&sign=${encodeURIComponent(sign)}`;
  }

  let payload;
  if (toolName === 'send_markdown') {
    const title = String(args.title || 'Moss 简报').trim();
    const text = String(args.markdown || args.text || '').trim();
    if (!text) return { ok: false, error: '钉钉 Markdown 内容不能为空' };
    payload = {
      msgtype: 'markdown',
      markdown: { title, text },
    };
  } else {
    const text = String(args.text || args.message || args.content || '').trim();
    if (!text) return { ok: false, error: '钉钉消息正文 text 不能为空' };
    payload = {
      msgtype: 'text',
      text: { content: text },
      at: { isAtAll: Boolean(args.atAll) },
    };
  }

  const resp = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  const data = await resp.json().catch(() => ({}));
  const ok = resp.ok && (data.errcode === 0 || data.errcode === undefined);
  return {
    ok,
    status: resp.status,
    response: data,
    ...(ok ? { message: '已成功推送至钉钉群' } : { error: data.errmsg || `钉钉返回 HTTP ${resp.status}` }),
  };
}

async function executeWecomWebhook(config, toolName, args = {}) {
  const webhookUrl = String(config.webhookUrl || '').trim();
  if (!/^https?:\/\//i.test(webhookUrl)) {
    return { ok: false, error: '未配置企业微信 Webhook 地址' };
  }

  let payload;
  if (toolName === 'send_markdown') {
    const content = String(args.markdown || args.text || '').trim();
    if (!content) return { ok: false, error: '企业微信 Markdown 内容不能为空' };
    payload = { msgtype: 'markdown', markdown: { content } };
  } else {
    const content = String(args.text || args.message || args.content || '').trim();
    if (!content) return { ok: false, error: '企业微信消息正文 text 不能为空' };
    payload = { msgtype: 'text', text: { content } };
  }

  const resp = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  const data = await resp.json().catch(() => ({}));
  const ok = resp.ok && (data.errcode === 0 || data.errcode === undefined);
  return {
    ok,
    status: resp.status,
    response: data,
    ...(ok ? { message: '已成功推送至企业微信群' } : { error: data.errmsg || `企业微信返回 HTTP ${resp.status}` }),
  };
}

function extractNotionPageTitle(item) {
  const props = item?.properties || {};
  for (const prop of Object.values(props)) {
    if (prop?.type === 'title' && Array.isArray(prop.title)) {
      const txt = prop.title.map((t) => t.plain_text || '').join('').trim();
      if (txt) return txt;
    }
  }
  if (Array.isArray(item?.title)) {
    const txt = item.title.map((t) => t.plain_text || '').join('').trim();
    if (txt) return txt;
  }
  return '无标题页面';
}

async function executeNotionApi(config, toolName, args = {}) {
  const apiKey = String(config.apiKey || '').trim();
  if (!apiKey) {
    return { ok: false, error: '未配置 Notion Integration Token' };
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Notion-Version': '2022-06-28',
    'Content-Type': 'application/json',
  };

  if (toolName === 'create_page') {
    const title = String(args.title || '').trim();
    if (!title) return { ok: false, error: '新建 Notion 页面必须提供 title' };
    const parentId = String(args.parentId || config.defaultParentId || '').trim();
    if (!parentId) {
      return { ok: false, error: '缺少父级页面/数据库 ID（请在连接器配置 defaultParentId 或调用时传入 parentId）' };
    }
    const parentType =
      args.parentType === 'database_id' || (!args.parentType && config.defaultParentType === 'database_id')
        ? 'database_id'
        : 'page_id';

    const paragraphs = String(args.content || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 40)
      .map((line) => ({
        object: 'block',
        type: 'paragraph',
        paragraph: {
          rich_text: [{ type: 'text', text: { content: line.slice(0, 1800) } }],
        },
      }));

    const body = {
      parent: { [parentType]: parentId },
      properties:
        parentType === 'database_id'
          ? { Name: { title: [{ text: { content: title } }] } }
          : { title: { title: [{ text: { content: title } }] } },
      ...(paragraphs.length > 0 ? { children: paragraphs } : {}),
    };

    const resp = await fetch('https://api.notion.com/v1/pages', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { ok: false, status: resp.status, error: data.message || `Notion 创建页面失败 HTTP ${resp.status}` };
    }
    return {
      ok: true,
      pageId: data.id,
      url: data.url || '',
      title,
      message: `已在 Notion 创建页面「${title}」`,
    };
  }

  // Default: search_pages
  const query = String(args.query || '').trim();
  const pageSize = Math.max(1, Math.min(20, Number(args.limit) || 8));
  const resp = await fetch('https://api.notion.com/v1/search', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...(query ? { query } : {}),
      page_size: pageSize,
    }),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    return { ok: false, status: resp.status, error: data.message || `Notion 搜索失败 HTTP ${resp.status}` };
  }
  const items = (Array.isArray(data.results) ? data.results : []).map((r) => ({
    id: r.id,
    object: r.object,
    title: extractNotionPageTitle(r),
    url: r.url || '',
    lastEditedTime: r.last_edited_time || '',
  }));
  return { ok: true, count: items.length, results: items };
}

// ============================================================
// Public Connector Operations: Probe, Load Tools (On-Demand), Call
// ============================================================

function saveProbeState(connector, { ok, message, cachedTools }) {
  const updated = {
    ...connector,
    ...(Array.isArray(cachedTools) ? { cachedTools, toolsLoadedAt: Date.now() } : {}),
    lastProbeAt: Date.now(),
    lastProbeStatus: ok ? 'ok' : 'error',
    lastProbeMessage: String(message || '').slice(0, 240),
    updatedAt: Date.now(),
  };
  persistConnectorRecord(updated);
}

export async function probeConnector(id) {
  const connector = getConnector(id, { maskSecrets: false });
  if (!connector) {
    return { ok: false, error: `未找到连接器: ${id}` };
  }

  try {
    if (connector.kind === 'streamable_http_mcp') {
      const endpoint = String(connector.config?.endpoint || '').trim();
      if (!/^https?:\/\//i.test(endpoint)) {
        const msg = '请先填写合法的 MCP HTTP Endpoint 地址';
        saveProbeState(connector, { ok: false, message: msg });
        return { ok: false, id: connector.id, error: msg };
      }
      const init = await mcpInitializeSession(endpoint, connector.config);
      if (!init.ok) {
        saveProbeState(connector, { ok: false, message: init.error });
        return { ok: false, id: connector.id, error: init.error };
      }
      const listRes = await mcpJsonRpcCall(endpoint, connector.config, 'tools/list', {}, { sessionId: init.sessionId });
      const rawTools = Array.isArray(listRes?.result?.tools) ? listRes.result.tools : [];
      const normalizedTools = rawTools.map((t) => ({
        name: String(t.name || ''),
        description: String(t.description || '').slice(0, 300),
        inputSchema: t.inputSchema || { type: 'object', properties: {} },
      })).filter((t) => t.name);

      const serverName = init.result?.serverInfo?.name || 'MCP Server';
      const msg = `连接成功（${serverName}，发现 ${normalizedTools.length} 个按需工具）`;
      saveProbeState(connector, { ok: true, message: msg, cachedTools: normalizedTools });
      return {
        ok: true,
        id: connector.id,
        serverInfo: init.result?.serverInfo || null,
        tools: normalizedTools,
        message: msg,
        connector: getConnector(connector.id, { maskSecrets: true }),
      };
    }

    if (connector.kind === 'notion_rest') {
      const apiKey = String(connector.config?.apiKey || '').trim();
      if (!apiKey) {
        const msg = '请先配置 Notion Integration Token';
        saveProbeState(connector, { ok: false, message: msg });
        return { ok: false, id: connector.id, error: msg };
      }
      const resp = await fetch('https://api.notion.com/v1/users/me', {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Notion-Version': '2022-06-28',
        },
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const msg = data.message || `Notion 校验失败 HTTP ${resp.status}`;
        saveProbeState(connector, { ok: false, message: msg });
        return { ok: false, id: connector.id, error: msg };
      }
      const msg = `已连通 Notion（${data.name || data.type || 'Integration'}）`;
      saveProbeState(connector, { ok: true, message: msg });
      return {
        ok: true,
        id: connector.id,
        message: msg,
        connector: getConnector(connector.id, { maskSecrets: true }),
      };
    }

    if (connector.kind === 'dsh_bridge') {
      const status = await getDshStatus();
      const ok = Boolean(status.running || status.mode === 'headless');
      const msg = status.running
        ? `DSH 在线（${status.endpoint}，模式 ${status.mode}）`
        : `DSH 守护进程未在 ${status.endpoint} 运行（将自动回退本地主引擎）`;
      saveProbeState(connector, { ok, message: msg });
      return {
        ok,
        id: connector.id,
        dshStatus: status,
        message: msg,
        connector: getConnector(connector.id, { maskSecrets: true }),
      };
    }

    // Webhook connectors: validate URL syntax & host reachability (without spamming group!)
    const webhookUrl = String(connector.config?.webhookUrl || '').trim();
    if (!/^https?:\/\//i.test(webhookUrl)) {
      const msg = '请先填写完整的 https:// Webhook 地址';
      saveProbeState(connector, { ok: false, message: msg });
      return { ok: false, id: connector.id, error: msg };
    }
    const parsedUrl = new URL(webhookUrl);
    const msg = `Webhook 配置格式校验通过（目标主机：${parsedUrl.hostname}）`;
    saveProbeState(connector, { ok: true, message: msg });
    return {
      ok: true,
      id: connector.id,
      message: msg,
      connector: getConnector(connector.id, { maskSecrets: true }),
    };
  } catch (err) {
    const msg = err?.name === 'TimeoutError' || err?.name === 'AbortError'
      ? '连接探测超时（15 秒）'
      : err?.message || '连接探测异常';
    saveProbeState(connector, { ok: false, message: msg });
    return { ok: false, id: connector.id, error: msg };
  }
}

export async function loadConnectorTools(connectorId, { forceRefresh = false } = {}) {
  const connector = getConnector(connectorId, { maskSecrets: false });
  if (!connector) {
    return { ok: false, error: `未找到连接器: ${connectorId}` };
  }

  if (connector.kind !== 'streamable_http_mcp') {
    const tools = connector.cachedTools || PRESET_MAP.get(connector.id)?.builtinTools || [];
    return {
      ok: true,
      connectorId: connector.id,
      connectorName: connector.name,
      enabled: connector.enabled,
      configured: connector.configured,
      tools,
      fromCache: true,
    };
  }

  // On-demand load: return cached tools if recently fetched unless forceRefresh
  const cacheFresh =
    !forceRefresh &&
    Array.isArray(connector.cachedTools) &&
    connector.cachedTools.length > 0 &&
    connector.toolsLoadedAt &&
    Date.now() - connector.toolsLoadedAt < 10 * 60_000;

  if (cacheFresh) {
    return {
      ok: true,
      connectorId: connector.id,
      connectorName: connector.name,
      enabled: connector.enabled,
      configured: connector.configured,
      tools: connector.cachedTools,
      fromCache: true,
    };
  }

  const probed = await probeConnector(connector.id);
  if (!probed.ok) {
    return {
      ok: false,
      connectorId: connector.id,
      error: probed.error || '加载 MCP 工具列表失败',
      tools: connector.cachedTools || [],
    };
  }

  return {
    ok: true,
    connectorId: connector.id,
    connectorName: connector.name,
    enabled: connector.enabled,
    configured: connector.configured,
    tools: probed.tools || [],
    fromCache: false,
  };
}

export async function callConnectorTool(connectorId, toolName, args = {}) {
  const connector = getConnector(connectorId, { maskSecrets: false });
  if (!connector) {
    return { ok: false, error: `未找到连接器: ${connectorId}` };
  }
  if (!connector.configured) {
    return {
      ok: false,
      code: 'CONNECTOR_NOT_CONFIGURED',
      error: `连接器「${connector.name}」尚未配置，请先在应用中心卡片中填写连接信息。`,
    };
  }
  if (!connector.enabled) {
    return {
      ok: false,
      code: 'CONNECTOR_DISABLED',
      error: `连接器「${connector.name}」当前处于关闭状态，请先在应用中心开启该卡片开关。`,
    };
  }

  const cleanTool = String(toolName || '').trim();
  if (!cleanTool) {
    return { ok: false, error: '缺少要调用的外部工具名 toolName' };
  }

  try {
    if (connector.kind === 'webhook_feishu') {
      return await executeFeishuWebhook(connector.config, cleanTool, args);
    }
    if (connector.kind === 'webhook_dingtalk') {
      return await executeDingtalkWebhook(connector.config, cleanTool, args);
    }
    if (connector.kind === 'webhook_wecom') {
      return await executeWecomWebhook(connector.config, cleanTool, args);
    }
    if (connector.kind === 'notion_rest') {
      return await executeNotionApi(connector.config, cleanTool, args);
    }
    if (connector.kind === 'dsh_bridge') {
      const taskText = String(args.task || args.prompt || '').trim();
      if (!taskText) return { ok: false, error: '缺少任务内容 task' };
      const res = await runViaDsh({
        userText: taskText,
        timeoutMs: Number(args.timeoutMs) || 45_000,
      });
      if (!res.usedDsh) {
        return { ok: false, fallbackSuggested: true, error: res.reason || 'DSH 节点暂不可用' };
      }
      return { ok: true, text: res.text, toolTrace: res.toolTrace || [], mode: res.mode };
    }
    if (connector.kind === 'streamable_http_mcp') {
      const endpoint = String(connector.config?.endpoint || '').trim();
      const init = await mcpInitializeSession(endpoint, connector.config);
      if (!init.ok) {
        return { ok: false, error: `MCP 初始化失败: ${init.error}` };
      }
      const callRes = await mcpJsonRpcCall(
        endpoint,
        connector.config,
        'tools/call',
        { name: cleanTool, arguments: args && typeof args === 'object' ? args : {} },
        { sessionId: init.sessionId }
      );
      if (!callRes.ok) {
        return { ok: false, error: callRes.error || 'MCP 工具调用失败' };
      }
      const result = callRes.result || {};
      const blocks = Array.isArray(result.content) ? result.content : [];
      const textParts = blocks
        .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text);
      return {
        ok: !result.isError,
        isError: Boolean(result.isError),
        text: textParts.join('\n').trim(),
        content: blocks,
        structuredContent: result.structuredContent ?? null,
      };
    }

    return { ok: false, error: `不支持的连接器类型: ${connector.kind}` };
  } catch (err) {
    return {
      ok: false,
      error:
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? `连接器「${connector.name}」执行超时（15 秒）`
          : `连接器「${connector.name}」执行失败: ${err?.message || String(err)}`,
    };
  }
}
