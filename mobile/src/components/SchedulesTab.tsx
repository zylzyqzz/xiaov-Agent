import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CalendarClock,
  CloudSun,
  Loader2,
  Newspaper,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  createLocalSchedule,
  deleteLocalSchedule,
  getStandaloneConfig,
  listLocalSchedules,
  updateLocalSchedule,
} from '../core/localBrainStore';

export interface SchedulesTabProps {
  serverUrl: string;
  accessToken: string;
  deviceId: string;
  onToast?: (msg: string) => void;
}

type ScheduleTimingKind = 'daily' | 'after' | 'every';
type ScheduleActionKind = 'reminder' | 'weather_brief' | 'news_brief' | 'expense_report';

interface ScheduleTimingSpec {
  timeOfDay?: string;
  weekdays?: number[];
  intervalMinutes?: number;
  afterSeconds?: number;
  afterMinutes?: number;
  cronExpr?: string;
  runAtIso?: string;
  // Legacy / alias fields
  kind?: string;
  type?: string;
  time?: string;
  hour?: number;
  minute?: number;
  daysOfWeek?: number[];
  delayMinutes?: number;
  cron?: string;
}

interface ScheduleItem {
  id: string;
  title: string;
  enabled?: boolean;
  active?: boolean;
  timingKind?: string;
  timing?: ScheduleTimingSpec;
  rule?: ScheduleTimingSpec | string;
  ruleKind?: string;
  ruleLabel?: string;
  actionKind?: string;
  actionType?: string;
  action?: { type?: string; target?: string; prompt?: string };
  payload?: Record<string, unknown>;
  nextRunAt?: number | string | null;
  nextRunLabel?: string;
  lastRunAt?: number | string | null;
  lastResultSummary?: string | null;
  lastSummary?: string | null;
  lastResult?: string | null;
}

const ACTION_OPTIONS: Array<{
  id: ScheduleActionKind;
  label: string;
  placeholder: string;
}> = [
  { id: 'reminder', label: '语音提醒', placeholder: '例如：喝水站起来活动 3 分钟' },
  { id: 'weather_brief', label: '天气播报', placeholder: '例如：上海今日天气与穿衣建议' },
  { id: 'news_brief', label: '资讯速递', placeholder: '例如：AI 与科技圈早间速报' },
  { id: 'expense_report', label: '账单复盘', placeholder: '例如：汇总昨日消费与预算提醒' },
];

const DELAY_PRESETS = [10, 30, 60, 120];
const INTERVAL_PRESETS = [15, 30, 60, 180];
const WEEKDAY_CN: Record<number, string> = {
  0: '日',
  1: '一',
  2: '二',
  3: '三',
  4: '四',
  5: '五',
  6: '六',
  7: '日',
};

function normalizeBaseUrl(url: string): string {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '');
}

function buildHeaders(accessToken: string, deviceId: string, hasBody = false): HeadersInit {
  const headers: Record<string, string> = {};
  if (hasBody) headers['Content-Type'] = 'application/json';
  const cleanToken = String(accessToken || '').trim();
  if (cleanToken) headers.Authorization = `Bearer ${cleanToken}`;
  const cleanDevice = String(deviceId || '').trim();
  if (cleanDevice) headers['X-Moss-Device-Id'] = cleanDevice;
  return headers;
}

function extractSchedules(payload: unknown): ScheduleItem[] {
  if (Array.isArray(payload)) return payload as ScheduleItem[];
  if (payload && typeof payload === 'object') {
    const rec = payload as Record<string, unknown>;
    for (const key of ['schedules', 'items', 'jobs', 'data']) {
      if (Array.isArray(rec[key])) return rec[key] as ScheduleItem[];
    }
  }
  return [];
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function formatRuleBadge(item: ScheduleItem): string {
  if (item.ruleLabel && item.ruleLabel.trim()) return item.ruleLabel.trim();

  const spec: ScheduleTimingSpec =
    (item.timing && typeof item.timing === 'object' ? item.timing : null) ||
    (item.rule && typeof item.rule === 'object' ? item.rule : {}) ||
    {};

  const kind = String(
    item.timingKind || spec.kind || spec.type || item.ruleKind || ''
  ).toLowerCase();

  const timeStr =
    spec.timeOfDay ||
    spec.time ||
    (typeof spec.hour === 'number' ? `${pad2(spec.hour)}:${pad2(spec.minute ?? 0)}` : '');

  const days = spec.weekdays || spec.daysOfWeek;
  if (kind === 'weekly' || (Array.isArray(days) && days.length > 0 && days.length < 7)) {
    const labels = (days || [1, 2, 3, 4, 5])
      .map((d) => WEEKDAY_CN[d])
      .filter(Boolean)
      .join('');
    return `每周${labels}${timeStr ? ` ${timeStr}` : ''}`;
  }

  if (kind === 'every' || kind === 'interval' || typeof spec.intervalMinutes === 'number') {
    const mins = Number(spec.intervalMinutes || 30);
    if (mins >= 60 && mins % 60 === 0) return `每 ${mins / 60} 小时`;
    return `每 ${mins} 分钟`;
  }

  if (kind === 'daily') {
    return `每天 ${timeStr || '08:30'}`;
  }

  if (kind === 'after' || kind === 'once' || kind === 'delay') {
    const mins =
      spec.afterMinutes ??
      spec.delayMinutes ??
      (typeof spec.afterSeconds === 'number' ? Math.round(spec.afterSeconds / 60) : undefined);
    if (mins && mins > 0) return `${mins} 分钟后`;
    return timeStr ? `一次性 ${timeStr}` : '一次性提醒';
  }

  const cronExpr = spec.cronExpr || spec.cron || (typeof item.rule === 'string' ? item.rule : '');
  if (cronExpr) return `Cron · ${cronExpr}`;

  if (timeStr) return `每天 ${timeStr}`;
  return '定时任务';
}

function formatNextRun(item: ScheduleItem): string {
  const ts = item.nextRunAt;
  if (!ts) {
    return item.nextRunLabel || '未排期';
  }
  const d = typeof ts === 'number' ? new Date(ts) : new Date(String(ts));
  if (Number.isNaN(d.getTime())) return item.nextRunLabel || String(ts);

  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();

  const hhmm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (sameDay) return `今天 ${hhmm}`;
  if (isTomorrow) return `明天 ${hhmm}`;
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hhmm}`;
}

function getActionMeta(actionKind?: string): { label: string; icon: React.ReactNode } {
  const key = String(actionKind || '').toLowerCase();
  if (key.includes('weather') || key.includes('天气')) {
    return { label: '天气播报', icon: <CloudSun size={12} /> };
  }
  if (key.includes('news') || key.includes('资讯')) {
    return { label: '资讯速递', icon: <Newspaper size={12} /> };
  }
  if (key.includes('expense') || key.includes('bill') || key.includes('账单')) {
    return { label: '账单复盘', icon: <Receipt size={12} /> };
  }
  return { label: '语音提醒', icon: <BellRing size={12} /> };
}

export const SchedulesTab: React.FC<SchedulesTabProps> = ({
  serverUrl,
  accessToken,
  deviceId,
  onToast,
}) => {
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Create form state
  const [title, setTitle] = useState('');
  const [timingKind, setTimingKind] = useState<ScheduleTimingKind>('daily');
  const [dailyTime, setDailyTime] = useState('08:30');
  const [delayMinutes, setDelayMinutes] = useState(30);
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [actionKind, setActionKind] = useState<ScheduleActionKind>('reminder');
  const [submitting, setSubmitting] = useState(false);

  const baseUrl = useMemo(() => normalizeBaseUrl(serverUrl), [serverUrl]);

  const fetchSchedules = useCallback(async () => {
    if (getStandaloneConfig().runMode !== 'server') {
      setSchedules(listLocalSchedules() as unknown as ScheduleItem[]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${baseUrl}/api/schedules`, {
        headers: buildHeaders(accessToken, deviceId),
      });
      if (!res.ok) return;
      const json = (await res.json()) as unknown;
      setSchedules(extractSchedules(json));
    } catch {
      // Keep current list on transient network errors
    } finally {
      setLoading(false);
    }
  }, [baseUrl, accessToken, deviceId]);

  useEffect(() => {
    void fetchSchedules();
  }, [fetchSchedules]);

  const handleToggleEnabled = async (item: ScheduleItem) => {
    if (busyId) return;
    const currentlyEnabled = item.enabled !== false && item.active !== false;
    const nextEnabled = !currentlyEnabled;
    if (getStandaloneConfig().runMode !== 'server') {
      updateLocalSchedule(item.id, { active: nextEnabled });
      setSchedules(listLocalSchedules() as unknown as ScheduleItem[]);
      onToast?.(nextEnabled ? `已开启「${item.title}」` : `已暂停「${item.title}」`);
      return;
    }
    setBusyId(item.id);

    try {
      const res = await fetch(`${baseUrl}/api/schedules/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: buildHeaders(accessToken, deviceId, true),
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (res.ok) {
        setSchedules((prev) =>
          prev.map((s) =>
            s.id === item.id ? { ...s, enabled: nextEnabled, active: nextEnabled } : s
          )
        );
        onToast?.(nextEnabled ? `已开启「${item.title}」` : `已暂停「${item.title}」`);
      } else {
        onToast?.('更新定时任务状态失败');
      }
    } catch {
      onToast?.('网络异常，切换定时状态失败');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunNow = async (item: ScheduleItem) => {
    if (busyId) return;
    if (getStandaloneConfig().runMode !== 'server') {
      updateLocalSchedule(item.id, {
        lastRunAt: Date.now(),
      });
      setSchedules(listLocalSchedules() as unknown as ScheduleItem[]);
      onToast?.(`已立即触发「${item.title}」`);
      return;
    }
    setBusyId(item.id);
    try {
      const res = await fetch(`${baseUrl}/api/schedules/${encodeURIComponent(item.id)}/run`, {
        method: 'POST',
        headers: buildHeaders(accessToken, deviceId, true),
        body: JSON.stringify({}),
      });
      if (res.ok) {
        onToast?.(`已立即触发「${item.title}」`);
        await fetchSchedules();
      } else {
        onToast?.('触发执行失败');
      }
    } catch {
      onToast?.('网络异常，执行失败');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: ScheduleItem) => {
    if (busyId) return;
    if (getStandaloneConfig().runMode !== 'server') {
      deleteLocalSchedule(item.id);
      setSchedules(listLocalSchedules() as unknown as ScheduleItem[]);
      onToast?.(`已删除「${item.title}」`);
      return;
    }
    setBusyId(item.id);
    try {
      const res = await fetch(`${baseUrl}/api/schedules/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
        headers: buildHeaders(accessToken, deviceId),
      });
      if (res.ok) {
        setSchedules((prev) => prev.filter((s) => s.id !== item.id));
        onToast?.(`已删除「${item.title}」`);
      } else {
        onToast?.('删除定时任务失败');
      }
    } catch {
      onToast?.('网络异常，删除失败');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle || submitting) return;

    setSubmitting(true);
    try {
      const [hhRaw, mmRaw] = dailyTime.split(':');
      const hour = Number.parseInt(hhRaw || '8', 10);
      const minute = Number.parseInt(mmRaw || '30', 10);
      const timeOfDay = `${pad2(Number.isFinite(hour) ? hour : 8)}:${pad2(Number.isFinite(minute) ? minute : 30)}`;

      const timingPayload: Record<string, unknown> =
        timingKind === 'daily'
          ? { timeOfDay }
          : timingKind === 'after'
            ? { afterSeconds: delayMinutes * 60, afterMinutes: delayMinutes }
            : { intervalMinutes };

      const actionPayload: Record<string, unknown> =
        actionKind === 'weather_brief'
          ? { city: cleanTitle, message: cleanTitle }
          : actionKind === 'news_brief'
            ? { query: cleanTitle, topic: cleanTitle }
            : { message: cleanTitle, prompt: cleanTitle };

      const tzOffsetMinutes = -new Date().getTimezoneOffset();

      if (getStandaloneConfig().runMode !== 'server') {
        createLocalSchedule({
          title: cleanTitle,
          timingKind,
          timeOfDay: timingKind === 'daily' ? timeOfDay : undefined,
          afterMinutes: timingKind === 'after' ? delayMinutes : undefined,
          intervalMinutes: timingKind === 'every' ? intervalMinutes : undefined,
          actionKind,
          message: cleanTitle,
          city: actionKind === 'weather_brief' ? cleanTitle : undefined,
          query: actionKind === 'news_brief' ? cleanTitle : undefined,
        });
        setTitle('');
        setShowCreateForm(false);
        setSchedules(listLocalSchedules() as unknown as ScheduleItem[]);
        onToast?.(`已创建本地定时任务「${cleanTitle}」`);
        return;
      }

      const res = await fetch(`${baseUrl}/api/schedules`, {
        method: 'POST',
        headers: buildHeaders(accessToken, deviceId, true),
        body: JSON.stringify({
          title: cleanTitle,
          enabled: true,
          timingKind,
          timing: timingPayload,
          tzOffsetMinutes,
          actionKind,
          payload: actionPayload,
        }),
      });

      if (res.ok) {
        setTitle('');
        setShowCreateForm(false);
        onToast?.(`已创建定时任务「${cleanTitle}」`);
        await fetchSchedules();
      } else {
        const msg = await res.text().catch(() => '');
        onToast?.(msg || '创建定时任务失败');
      }
    } catch {
      onToast?.('网络异常，创建失败');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedActionMeta =
    ACTION_OPTIONS.find((a) => a.id === actionKind) || ACTION_OPTIONS[0];

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
      }}
    >
      {/* Top Action Row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <button
          type="button"
          onClick={() => setShowCreateForm((prev) => !prev)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 13px',
            borderRadius: 12,
            border: showCreateForm
              ? '1px solid var(--moss-btn-border, rgba(165, 128, 92, 0.24))'
              : 'none',
            background: showCreateForm
              ? 'var(--moss-btn-bg, rgba(165, 128, 92, 0.12))'
              : 'var(--moss-accent, #ff6b6b)',
            color: showCreateForm
              ? 'var(--moss-text-primary, var(--moss-ink, #2b241f))'
              : '#ffffff',
            fontSize: 12.5,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {showCreateForm ? <X size={14} /> : <Plus size={14} />}
          <span>{showCreateForm ? '收起新建表单' : '新建定时任务'}</span>
        </button>

        <button
          type="button"
          onClick={() => void fetchSchedules()}
          disabled={loading}
          aria-label="刷新定时任务"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '7px 10px',
            borderRadius: 10,
            border: '0.5px solid var(--moss-btn-border, rgba(165, 128, 92, 0.22))',
            background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.1))',
            color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <RefreshCw
            size={13}
            style={loading ? { animation: 'spin 1s linear infinite' } : undefined}
          />
          <span>刷新</span>
        </button>
      </div>

      {/* Inline Quick Create Mini Form */}
      {showCreateForm && (
        <form
          onSubmit={(e) => void handleCreateSchedule(e)}
          style={{
            padding: '12px',
            borderRadius: 16,
            background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.09))',
            border: '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.2)))',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {/* Title */}
          <div>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                marginBottom: 4,
                color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
              }}
            >
              任务标题 / 提醒内容
            </div>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={selectedActionMeta.placeholder}
              required
              style={{
                width: '100%',
                padding: '8px 11px',
                borderRadius: 10,
                border: '1px solid var(--moss-card-border, rgba(165, 128, 92, 0.22))',
                background: 'var(--moss-input-bg, rgba(255, 255, 255, 0.8))',
                color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                fontSize: 13,
                outline: 'none',
              }}
            />
          </div>

          {/* Timing Kind */}
          <div>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                marginBottom: 5,
                color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
              }}
            >
              触发周期
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {(
                [
                  { id: 'daily', label: '每天定时' },
                  { id: 'after', label: '一次性延迟' },
                  { id: 'every', label: '固定间隔' },
                ] as Array<{ id: ScheduleTimingKind; label: string }>
              ).map((opt) => {
                const active = timingKind === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTimingKind(opt.id)}
                    style={{
                      padding: '7px 6px',
                      borderRadius: 10,
                      border: active
                        ? '1px solid var(--moss-accent, #ff6b6b)'
                        : '1px solid var(--moss-card-border, rgba(165, 128, 92, 0.18))',
                      background: active
                        ? 'var(--moss-accent-soft, rgba(255, 107, 107, 0.16))'
                        : 'var(--moss-input-bg, rgba(255, 255, 255, 0.6))',
                      color: active
                        ? 'var(--moss-accent, #ff6b6b)'
                        : 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                      fontSize: 12,
                      fontWeight: active ? 700 : 600,
                      cursor: 'pointer',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time / Delay / Interval Picker */}
          {timingKind === 'daily' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                }}
              >
                每天时间
              </span>
              <input
                type="time"
                value={dailyTime}
                onChange={(e) => setDailyTime(e.target.value)}
                style={{
                  padding: '6px 10px',
                  borderRadius: 10,
                  border: '1px solid var(--moss-card-border, rgba(165, 128, 92, 0.22))',
                  background: 'var(--moss-input-bg, rgba(255, 255, 255, 0.8))',
                  color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              />
            </div>
          )}

          {timingKind === 'after' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                }}
              >
                多久后提醒：
              </span>
              {DELAY_PRESETS.map((mins) => {
                const active = delayMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setDelayMinutes(mins)}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 999,
                      border: active
                        ? '1px solid var(--moss-accent, #ff6b6b)'
                        : '1px solid var(--moss-card-border, rgba(165, 128, 92, 0.18))',
                      background: active
                        ? 'var(--moss-accent, #ff6b6b)'
                        : 'var(--moss-input-bg, rgba(255, 255, 255, 0.65))',
                      color: active ? '#ffffff' : 'var(--moss-text-primary, #2b241f)',
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {mins >= 60 ? `${mins / 60}小时` : `${mins}分钟`}
                  </button>
                );
              })}
            </div>
          )}

          {timingKind === 'every' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                }}
              >
                循环间隔：
              </span>
              {INTERVAL_PRESETS.map((mins) => {
                const active = intervalMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setIntervalMinutes(mins)}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 999,
                      border: active
                        ? '1px solid var(--moss-accent, #ff6b6b)'
                        : '1px solid var(--moss-card-border, rgba(165, 128, 92, 0.18))',
                      background: active
                        ? 'var(--moss-accent, #ff6b6b)'
                        : 'var(--moss-input-bg, rgba(255, 255, 255, 0.65))',
                      color: active ? '#ffffff' : 'var(--moss-text-primary, #2b241f)',
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {mins >= 60 ? `每${mins / 60}小时` : `每${mins}分钟`}
                  </button>
                );
              })}
            </div>
          )}

          {/* Action Type */}
          <div>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                marginBottom: 5,
                color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
              }}
            >
              动作类型
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
              {ACTION_OPTIONS.map((opt) => {
                const active = actionKind === opt.id;
                const meta = getActionMeta(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setActionKind(opt.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 5,
                      padding: '7px 8px',
                      borderRadius: 10,
                      border: active
                        ? '1px solid var(--moss-accent, #ff6b6b)'
                        : '1px solid var(--moss-card-border, rgba(165, 128, 92, 0.18))',
                      background: active
                        ? 'var(--moss-accent-soft, rgba(255, 107, 107, 0.16))'
                        : 'var(--moss-input-bg, rgba(255, 255, 255, 0.6))',
                      color: active
                        ? 'var(--moss-accent, #ff6b6b)'
                        : 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                      fontSize: 12,
                      fontWeight: active ? 700 : 600,
                      cursor: 'pointer',
                    }}
                  >
                    {meta.icon}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !title.trim()}
            style={{
              width: '100%',
              padding: '9px 12px',
              borderRadius: 11,
              border: 'none',
              background: title.trim()
                ? 'var(--moss-accent, #ff6b6b)'
                : 'var(--moss-btn-bg, rgba(165, 128, 92, 0.16))',
              color: title.trim() ? '#ffffff' : 'var(--moss-text-muted)',
              fontSize: 13,
              fontWeight: 700,
              cursor: submitting || !title.trim() ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            {submitting && (
              <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />
            )}
            <span>保存定时任务</span>
          </button>
        </form>
      )}

      {/* Schedules List */}
      {schedules.length === 0 ? (
        <div
          style={{
            padding: '26px 14px',
            borderRadius: 16,
            textAlign: 'center',
            background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.07))',
            border: '1px dashed var(--moss-card-border, rgba(165, 128, 92, 0.22))',
          }}
        >
          <CalendarClock
            size={26}
            style={{
              color: 'var(--moss-text-muted, rgba(43, 36, 31, 0.45))',
              marginBottom: 7,
            }}
          />
          <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>
            还没有定时任务
          </div>
          <div
            style={{
              fontSize: 12,
              lineHeight: 1.5,
              color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
            }}
          >
            可以点上方「新建定时任务」，或直接对小V 说「每天早上 8 点半提醒我查天气」
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          {schedules.map((item) => {
            const isEnabled = item.enabled !== false && item.active !== false;
            const isBusy = busyId === item.id;
            const ruleBadge = formatRuleBadge(item);
            const actionMeta = getActionMeta(
              item.actionKind || item.actionType || item.action?.type
            );
            const summaryText = item.lastResultSummary || item.lastSummary || item.lastResult || '';

            return (
              <div
                key={item.id}
                style={{
                  padding: '11px 12px',
                  borderRadius: 15,
                  background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.08))',
                  border: '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.16)))',
                  opacity: isEnabled ? 1 : 0.68,
                }}
              >
                {/* Row 1: Title + Switch */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    marginBottom: 6,
                  }}
                >
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: 700,
                      lineHeight: 1.35,
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    {item.title}
                  </div>

                  {/* Pill Toggle Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isEnabled}
                    aria-label={isEnabled ? '暂停定时任务' : '开启定时任务'}
                    disabled={isBusy}
                    onClick={() => void handleToggleEnabled(item)}
                    style={{
                      width: 40,
                      height: 22,
                      borderRadius: 999,
                      border: 'none',
                      padding: 2,
                      background: isEnabled
                        ? 'var(--moss-accent, #ff6b6b)'
                        : 'var(--moss-btn-bg, rgba(165, 128, 92, 0.25))',
                      cursor: isBusy ? 'wait' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: isEnabled ? 'flex-end' : 'flex-start',
                      flexShrink: 0,
                      transition: 'background 0.2s ease',
                    }}
                  >
                    <span
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        background: '#ffffff',
                        boxShadow: '0 1px 4px rgba(0,0,0,0.2)',
                      }}
                    />
                  </button>
                </div>

                {/* Row 2: Rule badge + Action badge + Next run */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    flexWrap: 'wrap',
                    marginBottom: summaryText ? 6 : 8,
                  }}
                >
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: 'var(--moss-accent-soft, rgba(255, 107, 107, 0.14))',
                      color: 'var(--moss-accent, #ff6b6b)',
                    }}
                  >
                    <CalendarClock size={11} />
                    <span>{ruleBadge}</span>
                  </span>

                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.14))',
                      color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                    }}
                  >
                    {actionMeta.icon}
                    <span>{actionMeta.label}</span>
                  </span>

                  <span
                    style={{
                      fontSize: 11,
                      color: 'var(--moss-text-muted, rgba(43, 36, 31, 0.56))',
                    }}
                  >
                    下次：{formatNextRun(item)}
                  </span>
                </div>

                {/* Row 3: Last Summary */}
                {summaryText && (
                  <div
                    style={{
                      fontSize: 11.5,
                      lineHeight: 1.45,
                      padding: '6px 9px',
                      borderRadius: 10,
                      marginBottom: 8,
                      background: 'var(--moss-input-bg, rgba(255, 255, 255, 0.55))',
                      color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.76))',
                    }}
                  >
                    上次结果：{summaryText}
                  </div>
                )}

                {/* Row 4: Controls */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    gap: 7,
                  }}
                >
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleRunNow(item)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '5px 10px',
                      borderRadius: 9,
                      border: '0.5px solid var(--moss-btn-border, rgba(165, 128, 92, 0.22))',
                      background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.11))',
                      color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: isBusy ? 'wait' : 'pointer',
                    }}
                  >
                    {isBusy ? (
                      <Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} />
                    ) : (
                      <Play size={11.5} />
                    )}
                    <span>立即执行</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDelete(item)}
                    aria-label={`删除 ${item.title}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '5px 9px',
                      borderRadius: 9,
                      border: '0.5px solid rgba(239, 68, 68, 0.26)',
                      background: 'rgba(239, 68, 68, 0.09)',
                      color: '#ef4444',
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: isBusy ? 'wait' : 'pointer',
                    }}
                  >
                    <Trash2 size={12} />
                    <span>删除</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SchedulesTab;
