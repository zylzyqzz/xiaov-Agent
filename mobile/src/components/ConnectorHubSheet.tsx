import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Link2,
  Loader2,
  MessageSquare,
  Plug,
  Receipt,
  RefreshCw,
  Route,
  Search,
  Smartphone,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { nativePhoneBridge } from '../core/nativeBridge';

export interface ConnectorHubSheetProps {
  open: boolean;
  onClose: () => void;
  serverUrl: string;
  accessToken: string;
  deviceId: string;
  phoneControlEnabled: boolean;
  onOpenPhoneControlGuide: () => void;
  onToast?: (msg: string) => void;
}

type HubTab = 'connectors' | 'skills' | 'deliverables';

interface ConnectorFieldMeta {
  key: string;
  label: string;
  type: 'url' | 'password' | 'text' | 'select' | 'boolean' | 'json';
  required?: boolean;
  placeholder?: string;
  options?: string[];
}

interface ConnectorRecord {
  id: string;
  name: string;
  subtitle?: string;
  description?: string;
  category?: string;
  icon?: string;
  kind?: string;
  type?: string;
  enabled: boolean;
  configured?: boolean;
  status?: 'unconfigured' | 'ready' | 'connected' | 'error';
  hasSecret?: boolean;
  toolCount?: number;
  fields?: ConnectorFieldMeta[];
  config?: Record<string, unknown>;
  url?: string;
  endpoint?: string;
  token?: string;
  lastProbeStatus?: string | null;
  lastProbeOk?: boolean;
  lastProbeMessage?: string;
  lastProbeLatencyMs?: number;
}

interface SkillRecord {
  id?: string;
  name: string;
  title?: string;
  summary?: string;
  description?: string;
  category?: string;
  tags?: string[];
  estimatedSteps?: string;
  enabled?: boolean;
  badge?: string;
}

interface DeliverableRecord {
  id: string;
  title?: string;
  filename?: string;
  name?: string;
  format?: string;
  mimeType?: string;
  sizeBytes?: number;
  createdAt?: number | string;
  downloadUrl?: string;
  summary?: string;
}

const FALLBACK_CONNECTOR_PRESETS: ConnectorRecord[] = [
  {
    id: 'feishu_bot',
    name: '飞书机器人',
    subtitle: 'Webhook 推送与协同 · 一键发送群消息与富文本卡片',
    category: 'collaboration',
    kind: 'webhook_feishu',
    enabled: false,
    fields: [
      {
        key: 'webhookUrl',
        label: 'Webhook 地址',
        type: 'url',
        required: true,
        placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/...',
      },
      {
        key: 'secret',
        label: '签名校验密钥（可选）',
        type: 'password',
        placeholder: '飞书机器人安全设置中的签名密钥',
      },
    ],
  },
  {
    id: 'dingtalk_bot',
    name: '钉钉机器人',
    subtitle: '群消息与日程同步 · 支持加签安全校验与 Markdown 播报',
    category: 'collaboration',
    kind: 'webhook_dingtalk',
    enabled: false,
    fields: [
      {
        key: 'webhookUrl',
        label: 'Webhook 地址',
        type: 'url',
        required: true,
        placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=...',
      },
      {
        key: 'secret',
        label: '加签密钥 SEC...（可选）',
        type: 'password',
        placeholder: 'SECxxxxxxxxxxxxxxxx',
      },
    ],
  },
  {
    id: 'wecom_bot',
    name: '企业微信机器人',
    subtitle: '工作流通知 · 支持文本与 Markdown 推送到企微群',
    category: 'collaboration',
    kind: 'webhook_wecom',
    enabled: false,
    fields: [
      {
        key: 'webhookUrl',
        label: 'Webhook 地址',
        type: 'url',
        required: true,
        placeholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...',
      },
    ],
  },
  {
    id: 'notion_api',
    name: 'Notion 笔记',
    subtitle: '搜索与写入页面 · REST API Token 免 YAML 直连知识库',
    category: 'knowledge',
    kind: 'notion_rest',
    enabled: false,
    fields: [
      {
        key: 'apiKey',
        label: 'Notion Integration Token',
        type: 'password',
        required: true,
        placeholder: 'ntn_... 或 secret_...',
      },
      {
        key: 'defaultParentId',
        label: '默认父页面 / 数据库 ID（可选）',
        type: 'text',
        placeholder: '写入页面时使用的默认 page_id 或 database_id',
      },
    ],
  },
  {
    id: 'custom_mcp',
    name: '自定义 MCP 服务',
    subtitle: '标准 Streamable HTTP MCP 协议 · 支持 on-demand 按需加载工具',
    category: 'mcp',
    kind: 'streamable_http_mcp',
    enabled: false,
    fields: [
      {
        key: 'endpoint',
        label: 'MCP Endpoint URL',
        type: 'url',
        required: true,
        placeholder: 'https://your-mcp-server.example.com/mcp',
      },
      {
        key: 'authToken',
        label: 'Bearer Token（可选）',
        type: 'password',
        placeholder: '无需包含 Bearer 前缀',
      },
    ],
  },
  {
    id: 'cloud_dsh_bridge',
    name: '云端 DSH 深度引擎',
    subtitle: '重度代码 / 深度调研 / 多智能体路由开关',
    category: 'engine',
    kind: 'dsh_bridge',
    enabled: false,
    fields: [
      {
        key: 'endpoint',
        label: 'DSH 节点地址（留空使用系统默认）',
        type: 'url',
        placeholder: 'http://127.0.0.1:3080',
      },
      {
        key: 'autoRouteComplex',
        label: '自动委派重度任务',
        type: 'boolean',
      },
    ],
  },
];

const DEFAULT_SKILLS: SkillRecord[] = [
  {
    id: 'phone_operator',
    name: 'phone_operator',
    title: '手机代驾',
    summary: '通过 Android 无障碍帮主人打开 App、识屏点击、查价下单（红线硬拦截）',
    category: 'device',
    enabled: true,
    badge: '手脚',
  },
  {
    id: 'deep_research',
    name: 'deep_research',
    title: '深度调研',
    summary: '多源交叉检索与资料汇总，结构化输出观点对比与参考来源',
    category: 'research',
    enabled: true,
    badge: '调研',
  },
  {
    id: 'travel_planner',
    name: 'travel_planner',
    title: '行程规划',
    summary: '结合天气、交通与偏好，按天生成可执行出行攻略与预算清单',
    category: 'lifestyle',
    enabled: true,
    badge: '出行',
  },
  {
    id: 'bill_analyzer',
    name: 'bill_analyzer',
    title: '账单分析',
    summary: '自动归类消费记录、发现高频支出并给出温和的省钱复盘建议',
    category: 'finance',
    enabled: true,
    badge: '账单',
  },
  {
    id: 'report_generator',
    name: 'report_generator',
    title: '报告生成',
    summary: '一键产出可下载的 Excel 表格、Word 文档、Markdown 与互动网页简报',
    category: 'document',
    enabled: true,
    badge: '文档',
  },
  {
    id: 'smart_scheduler',
    name: 'smart_scheduler',
    title: '智能定时',
    summary: '支持每天、每周、间隔与一次性延迟提醒，到点主动语音或卡片播报',
    category: 'schedule',
    enabled: true,
    badge: '定时',
  },
];

function normalizeBaseUrl(url: string): string {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '');
}

function buildAuthHeaders(accessToken: string, deviceId: string, hasBody = false): HeadersInit {
  const headers: Record<string, string> = {};
  if (hasBody) headers['Content-Type'] = 'application/json';
  const cleanToken = String(accessToken || '').trim();
  if (cleanToken) headers.Authorization = `Bearer ${cleanToken}`;
  const cleanDevice = String(deviceId || '').trim();
  if (cleanDevice) headers['X-Moss-Device-Id'] = cleanDevice;
  return headers;
}

function extractArray<T>(payload: unknown, keys: string[]): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object') {
    const rec = payload as Record<string, unknown>;
    for (const k of keys) {
      if (Array.isArray(rec[k])) return rec[k] as T[];
    }
  }
  return [];
}

function formatFileSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateTime(ts?: number | string): string {
  if (!ts) return '';
  const d = typeof ts === 'number' ? new Date(ts) : new Date(String(ts));
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${min}`;
}

function renderConnectorIcon(connector: ConnectorRecord) {
  const kind = `${connector.kind || ''} ${connector.category || ''} ${connector.id}`.toLowerCase();
  if (kind.includes('feishu') || kind.includes('dingtalk') || kind.includes('wecom') || kind.includes('webhook')) {
    return <MessageSquare size={16} />;
  }
  if (kind.includes('notion') || kind.includes('knowledge')) {
    return <FileText size={16} />;
  }
  if (kind.includes('dsh') || kind.includes('engine')) {
    return <Cloud size={16} />;
  }
  return <Plug size={16} />;
}

function renderSkillIcon(skill: SkillRecord) {
  const key = `${skill.id || ''} ${skill.name || ''} ${skill.title || ''}`.toLowerCase();
  if (key.includes('phone') || key.includes('手机')) return <Smartphone size={16} />;
  if (key.includes('research') || key.includes('调研')) return <Search size={16} />;
  if (key.includes('trip') || key.includes('travel') || key.includes('行程') || key.includes('旅行')) {
    return <Route size={16} />;
  }
  if (key.includes('bill') || key.includes('expense') || key.includes('账单')) return <Receipt size={16} />;
  if (key.includes('report') || key.includes('deliverable') || key.includes('报告')) {
    return <FileSpreadsheet size={16} />;
  }
  if (key.includes('sched') || key.includes('定时')) return <Clock size={16} />;
  return <Sparkles size={16} />;
}

function renderDeliverableIcon(item: DeliverableRecord) {
  const hint = `${item.format || ''} ${item.filename || ''} ${item.mimeType || ''}`.toLowerCase();
  if (hint.includes('xls') || hint.includes('csv') || hint.includes('sheet')) {
    return <FileSpreadsheet size={17} style={{ color: '#10b981' }} />;
  }
  if (hint.includes('html') || hint.includes('htm')) {
    return <FileCode2 size={17} style={{ color: '#3b82f6' }} />;
  }
  return <FileText size={17} style={{ color: 'var(--moss-accent, #ff6b6b)' }} />;
}

function getFieldsForConnector(c: ConnectorRecord): ConnectorFieldMeta[] {
  if (Array.isArray(c.fields) && c.fields.length > 0) return c.fields;
  const fallback = FALLBACK_CONNECTOR_PRESETS.find((p) => p.id === c.id);
  if (fallback?.fields) return fallback.fields;
  return [
    { key: 'endpoint', label: '服务地址 (URL)', type: 'url', placeholder: 'https://...' },
    { key: 'authToken', label: 'Token / Secret（可选）', type: 'password', placeholder: '填写访问令牌' },
  ];
}

export const ConnectorHubSheet: React.FC<ConnectorHubSheetProps> = ({
  open,
  onClose,
  serverUrl,
  accessToken,
  deviceId,
  phoneControlEnabled,
  onOpenPhoneControlGuide,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<HubTab>('connectors');

  const [connectors, setConnectors] = useState<ConnectorRecord[]>(FALLBACK_CONNECTOR_PRESETS);
  const [skills, setSkills] = useState<SkillRecord[]>(DEFAULT_SKILLS);
  const [deliverables, setDeliverables] = useState<DeliverableRecord[]>([]);

  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [draftConfig, setDraftConfig] = useState<Record<string, string | boolean>>({});
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [visibleSecrets, setVisibleSecrets] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [probeFeedback, setProbeFeedback] = useState<
    Record<string, { ok: boolean; message: string; latencyMs?: number }>
  >({});

  const baseUrl = useMemo(() => normalizeBaseUrl(serverUrl), [serverUrl]);

  const fetchConnectors = useCallback(async () => {
    try {
      const res = await fetch(`${baseUrl}/api/connectors`, {
        headers: buildAuthHeaders(accessToken, deviceId),
      });
      if (!res.ok) return;
      const json = (await res.json()) as unknown;
      const list = extractArray<ConnectorRecord>(json, ['connectors', 'items', 'data']);
      if (list.length > 0) {
        setConnectors(list);
      }
    } catch {
      // Keep fallback presets editable even when offline
    }
  }, [baseUrl, accessToken, deviceId]);

  const fetchSkills = useCallback(async () => {
    try {
      const res = await fetch(`${baseUrl}/api/skills`, {
        headers: buildAuthHeaders(accessToken, deviceId),
      });
      if (!res.ok) return;
      const json = (await res.json()) as unknown;
      const list = extractArray<SkillRecord>(json, ['skills', 'items', 'data']);
      if (list.length > 0) {
        setSkills(list);
      } else {
        setSkills(DEFAULT_SKILLS);
      }
    } catch {
      setSkills(DEFAULT_SKILLS);
    }
  }, [baseUrl, accessToken, deviceId]);

  const fetchDeliverables = useCallback(async () => {
    try {
      const res = await fetch(`${baseUrl}/api/deliverables`, {
        headers: buildAuthHeaders(accessToken, deviceId),
      });
      if (!res.ok) return;
      const json = (await res.json()) as unknown;
      const list = extractArray<DeliverableRecord>(json, ['deliverables', 'files', 'items', 'data']);
      setDeliverables(list);
    } catch {
      // Leave current list
    }
  }, [baseUrl, accessToken, deviceId]);

  const refreshActiveTab = useCallback(
    async (tab: HubTab) => {
      setLoading(true);
      try {
        if (tab === 'connectors') await fetchConnectors();
        else if (tab === 'skills') await fetchSkills();
        else await fetchDeliverables();
      } finally {
        setLoading(false);
      }
    },
    [fetchConnectors, fetchSkills, fetchDeliverables]
  );

  useEffect(() => {
    if (!open) return;
    void refreshActiveTab(activeTab);
  }, [open, activeTab, refreshActiveTab]);

  if (!open) return null;

  const handleToggleExpand = (connector: ConnectorRecord) => {
    if (expandedId === connector.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(connector.id);
    const fields = getFieldsForConnector(connector);
    const cfg = connector.config && typeof connector.config === 'object' ? connector.config : {};
    const nextDraft: Record<string, string | boolean> = {};

    for (const f of fields) {
      const existing = cfg[f.key];
      if (f.type === 'boolean') {
        nextDraft[f.key] = Boolean(existing);
      } else if (f.type === 'json' && existing && typeof existing === 'object') {
        try {
          nextDraft[f.key] = JSON.stringify(existing);
        } catch {
          nextDraft[f.key] = '';
        }
      } else if (typeof existing === 'string') {
        // Avoid pre-filling masked secrets so user only types when changing them
        nextDraft[f.key] = f.type === 'password' && existing.includes('***') ? '' : existing;
      } else if (f.key === 'endpoint' && connector.endpoint) {
        nextDraft[f.key] = connector.endpoint;
      } else if (f.key === 'webhookUrl' && connector.url) {
        nextDraft[f.key] = connector.url;
      } else {
        nextDraft[f.key] = '';
      }
    }

    setDraftConfig(nextDraft);
    setDraftEnabled(connector.enabled !== false);
    setVisibleSecrets({});
  };

  const handleSaveAndProbe = async (connector: ConnectorRecord) => {
    if (savingId) return;
    setSavingId(connector.id);

    try {
      const fields = getFieldsForConnector(connector);
      const cleanConfig: Record<string, unknown> = {};

      for (const f of fields) {
        const val = draftConfig[f.key];
        if (f.type === 'boolean') {
          cleanConfig[f.key] = Boolean(val);
        } else if (f.type === 'json') {
          const rawStr = String(val ?? '').trim();
          if (rawStr) {
            try {
              cleanConfig[f.key] = JSON.parse(rawStr);
            } catch {
              setProbeFeedback((prev) => ({
                ...prev,
                [connector.id]: { ok: false, message: `${f.label} 不是合法的 JSON 格式` },
              }));
              setSavingId(null);
              return;
            }
          }
        } else {
          const strVal = String(val ?? '').trim();
          // Skip blank password fields if a secret is already saved on server
          if (f.type === 'password' && !strVal && connector.hasSecret) {
            continue;
          }
          if (strVal) {
            cleanConfig[f.key] = strVal;
          }
        }
      }

      const saveRes = await fetch(`${baseUrl}/api/connectors`, {
        method: 'POST',
        headers: buildAuthHeaders(accessToken, deviceId, true),
        body: JSON.stringify({
          id: connector.id,
          name: connector.name,
          kind: connector.kind || connector.type || 'streamable_http_mcp',
          enabled: draftEnabled,
          config: cleanConfig,
        }),
      });

      if (!saveRes.ok) {
        const errText = await saveRes.text().catch(() => '');
        const msg = errText || `保存失败 (${saveRes.status})`;
        setProbeFeedback((prev) => ({
          ...prev,
          [connector.id]: { ok: false, message: msg },
        }));
        onToast?.(`保存「${connector.name}」失败`);
        return;
      }

      const probeRes = await fetch(
        `${baseUrl}/api/connectors/${encodeURIComponent(connector.id)}/probe`,
        {
          method: 'POST',
          headers: buildAuthHeaders(accessToken, deviceId, true),
          body: JSON.stringify({}),
        }
      );

      const probeJson = (await probeRes.json().catch(() => ({}))) as {
        ok?: boolean;
        reachable?: boolean;
        message?: string;
        error?: string;
        latencyMs?: number;
        toolCount?: number;
      };

      const probeOk = probeRes.ok && probeJson.ok !== false && probeJson.reachable !== false;
      const feedbackMsg = probeOk
        ? probeJson.message ||
          (typeof probeJson.latencyMs === 'number'
            ? `连接成功 · ${probeJson.latencyMs}ms`
            : '连接已保存且测试通过')
        : probeJson.error || probeJson.message || `已保存，但连通性测试未通过 (${probeRes.status})`;

      setProbeFeedback((prev) => ({
        ...prev,
        [connector.id]: {
          ok: probeOk,
          message: feedbackMsg,
          latencyMs: probeJson.latencyMs,
        },
      }));

      onToast?.(probeOk ? `${connector.name} 已连通` : `${connector.name} 已保存（测试未通过）`);
      await fetchConnectors();
    } catch (err) {
      const message = err instanceof Error ? err.message : '网络请求失败';
      setProbeFeedback((prev) => ({
        ...prev,
        [connector.id]: { ok: false, message },
      }));
      onToast?.(`连接「${connector.name}」出错`);
    } finally {
      setSavingId(null);
    }
  };

  const handleOpenDeliverable = async (item: DeliverableRecord) => {
    const rawHref = item.downloadUrl
      ? item.downloadUrl.startsWith('http')
        ? item.downloadUrl
        : `${baseUrl}${item.downloadUrl.startsWith('/') ? '' : '/'}${item.downloadUrl}`
      : `${baseUrl}/api/deliverables/${encodeURIComponent(item.id)}/download`;

    const queryParts: string[] = [];
    if (accessToken.trim()) {
      queryParts.push(`token=${encodeURIComponent(accessToken.trim())}`);
    }
    if (deviceId.trim()) {
      queryParts.push(`deviceId=${encodeURIComponent(deviceId.trim())}`);
    }
    const finalUrl =
      queryParts.length > 0
        ? `${rawHref}${rawHref.includes('?') ? '&' : '?'}${queryParts.join('&')}`
        : rawHref;

    const res = await nativePhoneBridge.openDownloadUrl(finalUrl);
    if (!res.ok) {
      onToast?.(res.error || '打开文件失败');
    } else {
      onToast?.(`正在打开 ${item.title || item.filename || item.name || '文件'}`);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet-panel"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--moss-sheet-bg, var(--moss-surface, rgba(255, 250, 243, 0.96)))',
          borderTop: '1px solid var(--moss-sheet-border, var(--moss-border, rgba(165, 128, 92, 0.22)))',
          color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
          maxHeight: '88%',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginBottom: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 12,
                background: 'var(--moss-accent-soft, rgba(255, 107, 107, 0.14))',
                color: 'var(--moss-accent, #ff6b6b)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Link2 size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>连接与技能中心</h3>
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                }}
              >
                零配置卡片管理外部工具、技能与产出文件
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={() => void refreshActiveTab(activeTab)}
              disabled={loading}
              aria-label="刷新列表"
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.11))',
                border: '0.5px solid var(--moss-btn-border, rgba(165, 128, 92, 0.22))',
                color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <RefreshCw
                size={14}
                style={loading ? { animation: 'spin 1s linear infinite' } : undefined}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭连接与技能中心"
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.11))',
                border: '0.5px solid var(--moss-btn-border, rgba(165, 128, 92, 0.22))',
                color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={17} />
            </button>
          </div>
        </div>

        {/* 3 Segmented Tabs */}
        <div
          role="tablist"
          aria-label="连接中心分类"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 5,
            padding: 4,
            borderRadius: 14,
            background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.09))',
            border: '0.5px solid var(--moss-card-border, rgba(165, 128, 92, 0.16))',
            marginBottom: 14,
          }}
        >
          {(
            [
              { id: 'connectors', label: '外部连接', icon: <Plug size={13} /> },
              { id: 'skills', label: '已装技能', icon: <Cpu size={13} /> },
              { id: 'deliverables', label: '产出文件', icon: <FolderOpen size={13} /> },
            ] as Array<{ id: HubTab; label: string; icon: React.ReactNode }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  padding: '8px 6px',
                  borderRadius: 10,
                  border: active
                    ? '0.5px solid var(--moss-sheet-border, rgba(165, 128, 92, 0.24))'
                    : '0.5px solid transparent',
                  background: active
                    ? 'var(--moss-sheet-bg, var(--moss-surface, #fffaf3))'
                    : 'transparent',
                  color: active
                    ? 'var(--moss-accent, #ff6b6b)'
                    : 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                  fontSize: 12.5,
                  fontWeight: active ? 700 : 600,
                  cursor: 'pointer',
                  boxShadow: active ? '0 2px 8px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: CONNECTORS */}
        {activeTab === 'connectors' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {/* Featured Phone Control Card */}
            <div
              onClick={onOpenPhoneControlGuide}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onOpenPhoneControlGuide();
              }}
              style={{
                padding: '12px 13px',
                borderRadius: 16,
                background: phoneControlEnabled
                  ? 'rgba(16, 185, 129, 0.11)'
                  : 'var(--moss-accent-soft, rgba(255, 107, 107, 0.12))',
                border: phoneControlEnabled
                  ? '1px solid rgba(16, 185, 129, 0.34)'
                  : '1px solid var(--moss-accent, rgba(255, 107, 107, 0.36))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 12,
                    background: phoneControlEnabled
                      ? 'rgba(16, 185, 129, 0.2)'
                      : 'var(--moss-accent, #ff6b6b)',
                    color: phoneControlEnabled ? '#10b981' : '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Smartphone size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 700 }}>手机代驾 · 无障碍手脚</span>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: '1px 7px',
                        borderRadius: 999,
                        background: phoneControlEnabled
                          ? 'rgba(16, 185, 129, 0.2)'
                          : 'rgba(245, 158, 11, 0.18)',
                        color: phoneControlEnabled ? '#10b981' : '#d97706',
                      }}
                    >
                      {phoneControlEnabled ? '已就绪' : '未开启'}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      marginTop: 2,
                      color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                    }}
                  >
                    {phoneControlEnabled
                      ? '点击管理托管档位与安全红线设置'
                      : '30 秒开启无障碍，解锁打开 App / 识屏点击能力'}
                  </div>
                </div>
              </div>
              <ChevronRight
                size={16}
                style={{ color: 'var(--moss-text-muted, rgba(43, 36, 31, 0.5))', flexShrink: 0 }}
              />
            </div>

            {/* Preset & Custom Connectors */}
            {connectors.map((connector) => {
              const isExpanded = expandedId === connector.id;
              const isConfigured = Boolean(connector.configured || connector.status === 'connected' || connector.status === 'ready');
              const isEnabled = Boolean(connector.enabled);
              const isConnected = connector.status === 'connected' || connector.lastProbeStatus === 'ok';
              const probe = probeFeedback[connector.id];
              const isBusy = savingId === connector.id;
              const fields = getFieldsForConnector(connector);

              return (
                <div
                  key={connector.id}
                  style={{
                    borderRadius: 15,
                    background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.08))',
                    border: isExpanded
                      ? '1px solid var(--moss-accent, #ff6b6b)'
                      : '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.16)))',
                    overflow: 'hidden',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleExpand(connector)}
                    style={{
                      width: '100%',
                      border: 'none',
                      background: 'transparent',
                      padding: '11px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      textAlign: 'left',
                      color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 11,
                          background: isEnabled
                            ? 'var(--moss-accent-soft, rgba(255, 107, 107, 0.16))'
                            : 'var(--moss-btn-bg, rgba(165, 128, 92, 0.12))',
                          color: isEnabled
                            ? 'var(--moss-accent, #ff6b6b)'
                            : 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {renderConnectorIcon(connector)}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 13.5, fontWeight: 700 }}>{connector.name}</span>
                          {(isConfigured || isEnabled) && (
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: 999,
                                background:
                                  isEnabled && isConnected
                                    ? 'rgba(16, 185, 129, 0.16)'
                                    : isEnabled
                                      ? 'var(--moss-accent-soft, rgba(255, 107, 107, 0.16))'
                                      : 'var(--moss-btn-bg, rgba(165, 128, 92, 0.15))',
                                color:
                                  isEnabled && isConnected
                                    ? '#10b981'
                                    : isEnabled
                                      ? 'var(--moss-accent, #ff6b6b)'
                                      : 'var(--moss-text-muted, rgba(43, 36, 31, 0.56))',
                              }}
                            >
                              {isEnabled ? (isConnected ? '已连通' : '已启用') : '已停用'}
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: 11.5,
                            marginTop: 2,
                            color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {connector.subtitle || connector.description || '点击展开配置连接参数'}
                        </div>
                      </div>
                    </div>
                    {isExpanded ? (
                      <ChevronDown size={16} style={{ opacity: 0.65, flexShrink: 0 }} />
                    ) : (
                      <ChevronRight size={16} style={{ opacity: 0.65, flexShrink: 0 }} />
                    )}
                  </button>

                  {isExpanded && (
                    <div
                      style={{
                        padding: '10px 12px 12px',
                        borderTop: '0.5px solid var(--moss-divider, rgba(165, 128, 92, 0.14))',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 9,
                      }}
                    >
                      {fields.map((field) => {
                        const val = draftConfig[field.key];
                        if (field.type === 'boolean') {
                          return (
                            <label
                              key={field.key}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 8,
                                fontSize: 12.5,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(val)}
                                onChange={(e) =>
                                  setDraftConfig((prev) => ({
                                    ...prev,
                                    [field.key]: e.target.checked,
                                  }))
                                }
                                style={{ accentColor: 'var(--moss-accent, #ff6b6b)' }}
                              />
                              <span>{field.label}</span>
                            </label>
                          );
                        }

                        if (field.type === 'select' && Array.isArray(field.options)) {
                          return (
                            <div key={field.key}>
                              <label
                                style={{
                                  display: 'block',
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  marginBottom: 4,
                                  color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                                }}
                              >
                                {field.label}
                              </label>
                              <select
                                value={String(val || field.options[0] || '')}
                                onChange={(e) =>
                                  setDraftConfig((prev) => ({
                                    ...prev,
                                    [field.key]: e.target.value,
                                  }))
                                }
                                style={{
                                  width: '100%',
                                  padding: '8px 10px',
                                  borderRadius: 10,
                                  border: '1px solid var(--moss-card-border, rgba(165, 128, 92, 0.22))',
                                  background: 'var(--moss-input-bg, rgba(255, 255, 255, 0.78))',
                                  color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                                  fontSize: 12.5,
                                  outline: 'none',
                                }}
                              >
                                {field.options.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        }

                        const isSecret = field.type === 'password';
                        const revealed = Boolean(visibleSecrets[field.key]);

                        return (
                          <div key={field.key}>
                            <label
                              style={{
                                display: 'block',
                                fontSize: 11.5,
                                fontWeight: 600,
                                marginBottom: 4,
                                color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                              }}
                            >
                              {field.label}
                            </label>
                            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                              <input
                                type={isSecret && !revealed ? 'password' : field.type === 'url' ? 'url' : 'text'}
                                value={String(val ?? '')}
                                onChange={(e) =>
                                  setDraftConfig((prev) => ({
                                    ...prev,
                                    [field.key]: e.target.value,
                                  }))
                                }
                                placeholder={
                                  isSecret && connector.hasSecret
                                    ? '已保存密钥（留空则保持原密钥不变）'
                                    : field.placeholder || ''
                                }
                                style={{
                                  width: '100%',
                                  padding: isSecret ? '8px 34px 8px 10px' : '8px 10px',
                                  borderRadius: 10,
                                  border: '1px solid var(--moss-card-border, rgba(165, 128, 92, 0.22))',
                                  background: 'var(--moss-input-bg, rgba(255, 255, 255, 0.78))',
                                  color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                                  fontSize: 12.5,
                                  outline: 'none',
                                }}
                              />
                              {isSecret && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setVisibleSecrets((prev) => ({
                                      ...prev,
                                      [field.key]: !prev[field.key],
                                    }))
                                  }
                                  aria-label={revealed ? '隐藏密钥' : '显示密钥'}
                                  style={{
                                    position: 'absolute',
                                    right: 8,
                                    border: 'none',
                                    background: 'transparent',
                                    color: 'var(--moss-text-muted, rgba(43, 36, 31, 0.55))',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                  }}
                                >
                                  {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          marginTop: 2,
                        }}
                      >
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 12.5,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={draftEnabled}
                            onChange={(e) => setDraftEnabled(e.target.checked)}
                            style={{ accentColor: 'var(--moss-accent, #ff6b6b)' }}
                          />
                          <span>启用此连接</span>
                        </label>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveAndProbe(connector)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '8px 14px',
                            borderRadius: 11,
                            border: 'none',
                            background: 'var(--moss-accent, #ff6b6b)',
                            color: '#ffffff',
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: isBusy ? 'wait' : 'pointer',
                            opacity: isBusy ? 0.7 : 1,
                          }}
                        >
                          {isBusy && (
                            <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} />
                          )}
                          <span>保存并测试连接</span>
                        </button>
                      </div>

                      {(probe || connector.lastProbeMessage) && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '7px 10px',
                            borderRadius: 10,
                            fontSize: 12,
                            background: (probe ? probe.ok : isConnected)
                              ? 'rgba(16, 185, 129, 0.12)'
                              : 'rgba(239, 68, 68, 0.1)',
                            color: (probe ? probe.ok : isConnected) ? '#10b981' : '#ef4444',
                          }}
                        >
                          {(probe ? probe.ok : isConnected) ? (
                            <CheckCircle2 size={14} />
                          ) : (
                            <XCircle size={14} />
                          )}
                          <span>{probe ? probe.message : connector.lastProbeMessage}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 2: SKILLS */}
        {activeTab === 'skills' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 9 }}>
            {skills.map((skill) => {
              const active = skill.enabled !== false;
              const displayTitle = skill.title || skill.name;
              const displayDesc = skill.summary || skill.description || '';
              const badges = Array.isArray(skill.tags) && skill.tags.length > 0
                ? skill.tags.slice(0, 3)
                : skill.badge
                  ? [skill.badge]
                  : skill.category
                    ? [skill.category]
                    : [];

              return (
                <div
                  key={skill.id || skill.name}
                  style={{
                    padding: '12px 13px',
                    borderRadius: 15,
                    background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.08))',
                    border: '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.16)))',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 11,
                      background: 'var(--moss-accent-soft, rgba(255, 107, 107, 0.14))',
                      color: 'var(--moss-accent, #ff6b6b)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: 1,
                    }}
                  >
                    {renderSkillIcon(skill)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        marginBottom: 4,
                      }}
                    >
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>{displayTitle}</span>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          color: active ? '#10b981' : 'var(--moss-text-muted)',
                          flexShrink: 0,
                        }}
                      >
                        {active ? '按需激活' : '未启用'}
                      </span>
                    </div>
                    {displayDesc && (
                      <div
                        style={{
                          fontSize: 12,
                          lineHeight: 1.48,
                          color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                          marginBottom: badges.length > 0 ? 6 : 0,
                        }}
                      >
                        {displayDesc}
                      </div>
                    )}
                    {badges.length > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        {badges.map((tag) => (
                          <span
                            key={tag}
                            style={{
                              fontSize: 10.5,
                              fontWeight: 600,
                              padding: '1px 7px',
                              borderRadius: 999,
                              background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.14))',
                              color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                            }}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: DELIVERABLES */}
        {activeTab === 'deliverables' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {deliverables.length === 0 ? (
              <div
                style={{
                  padding: '28px 16px',
                  borderRadius: 16,
                  textAlign: 'center',
                  background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.07))',
                  border: '1px dashed var(--moss-card-border, rgba(165, 128, 92, 0.22))',
                }}
              >
                <FolderOpen
                  size={28}
                  style={{
                    color: 'var(--moss-text-muted, rgba(43, 36, 31, 0.45))',
                    marginBottom: 8,
                  }}
                />
                <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>
                  还没有产出文件
                </div>
                <div
                  style={{
                    fontSize: 12,
                    lineHeight: 1.5,
                    color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                  }}
                >
                  试着对小V 说「帮我做一份本周开支 Excel 表」或「把这次调研整理成 Word 报告」
                </div>
              </div>
            ) : (
              deliverables.map((item) => {
                const displayName = item.title || item.filename || item.name || `文件 ${item.id}`;
                const metaParts = [
                  item.format ? item.format.toUpperCase() : '',
                  formatFileSize(item.sizeBytes),
                  formatDateTime(item.createdAt),
                ].filter(Boolean);

                return (
                  <div
                    key={item.id}
                    style={{
                      padding: '11px 12px',
                      borderRadius: 15,
                      background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.08))',
                      border: '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.16)))',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 11,
                          background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.12))',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {renderDeliverableIcon(item)}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 13.5,
                            fontWeight: 700,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {displayName}
                        </div>
                        {metaParts.length > 0 && (
                          <div
                            style={{
                              fontSize: 11,
                              marginTop: 2,
                              color: 'var(--moss-text-muted, rgba(43, 36, 31, 0.54))',
                            }}
                          >
                            {metaParts.join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleOpenDeliverable(item)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '7px 11px',
                        borderRadius: 10,
                        border: 'none',
                        background: 'var(--moss-accent, #ff6b6b)',
                        color: '#ffffff',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <Download size={13} />
                      <span>下载 / 打开</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ConnectorHubSheet;
