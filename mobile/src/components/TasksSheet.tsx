import React, { useState } from 'react';
import {
  CalendarClock,
  Check,
  Clock,
  CloudSun,
  Globe,
  ListTodo,
  Newspaper,
  Plus,
  Radar,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { BotTask } from '../types';
import type { WatchJob, WatchJobKind } from '../core/apiClient';
import { SchedulesTab } from './SchedulesTab';

export interface CreateWatchInput {
  title: string;
  kind: WatchJobKind;
  query: string;
  intervalMinutes: number;
}

interface TasksSheetProps {
  petName: string;
  tasks: BotTask[];
  onToggleTask: (id: string) => void;
  onTriggerProactive: () => void;
  onClose: () => void;
  watches?: WatchJob[];
  onCreateWatch?: (payload: CreateWatchInput) => void | Promise<void>;
  onDeleteWatch?: (id: string) => void | Promise<void>;
  onRunWatchNow?: (id: string) => void | Promise<void>;
  watchBusyId?: string | null;
  serverUrl?: string;
  accessToken?: string;
  deviceId?: string;
  onToast?: (msg: string) => void;
}

type SheetTab = 'tasks' | 'schedules' | 'watches';

const WATCH_KINDS: Array<{
  id: WatchJobKind;
  label: string;
  placeholder: string;
}> = [
  { id: 'news', label: '热点新闻', placeholder: '输入关注话题，如：AI大模型、黄金价格' },
  { id: 'weather', label: '城市天气', placeholder: '输入城市名称，如：上海、北京、深圳' },
  { id: 'webpage', label: '网页更新', placeholder: '粘贴网页链接 https://...' },
];

const INTERVAL_OPTIONS: Array<{ minutes: number; label: string }> = [
  { minutes: 15, label: '15分钟' },
  { minutes: 30, label: '30分钟' },
  { minutes: 60, label: '1小时' },
];

function renderKindIcon(kind: string, size = 12) {
  if (kind === 'weather') return <CloudSun size={size} />;
  if (kind === 'webpage') return <Globe size={size} />;
  return <Newspaper size={size} />;
}

function getKindLabel(kind: string): string {
  if (kind === 'weather') return '城市天气';
  if (kind === 'webpage') return '网页更新';
  return '热点新闻';
}

function formatIntervalLabel(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) {
    return `每 ${minutes / 60} 小时`;
  }
  return `每 ${minutes} 分钟`;
}

function formatShortTime(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const TasksSheet: React.FC<TasksSheetProps> = ({
  petName,
  tasks,
  onToggleTask,
  onTriggerProactive,
  onClose,
  watches = [],
  onCreateWatch,
  onDeleteWatch,
  onRunWatchNow,
  watchBusyId = null,
  serverUrl,
  accessToken,
  deviceId,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<SheetTab>('tasks');
  const [watchTarget, setWatchTarget] = useState('');
  const [watchKind, setWatchKind] = useState<WatchJobKind>('news');
  const [intervalMinutes, setIntervalMinutes] = useState<number>(30);
  const [submitting, setSubmitting] = useState(false);

  const openTaskCount = tasks.filter((t) => !t.done).length;
  const activeWatchCount = watches.filter((w) => w.active !== false).length;
  const selectedKindMeta = WATCH_KINDS.find((k) => k.id === watchKind) || WATCH_KINDS[0];

  const handleSubmitWatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = watchTarget.trim();
    if (!trimmed || !onCreateWatch || submitting) return;

    setSubmitting(true);
    try {
      await onCreateWatch({
        title: trimmed,
        kind: watchKind,
        query: trimmed,
        intervalMinutes,
      });
      setWatchTarget('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet-panel"
        style={{
          background: 'var(--moss-sheet-bg, rgba(13, 16, 23, 0.95))',
          borderTop: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
          color: 'var(--moss-text-primary, #f1f5f9)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-header" style={{ marginBottom: 12 }}>
          <h3 style={{ color: 'var(--moss-text-primary, #f1f5f9)' }}>{petName} 正在盯的事务</h3>
          <button
            className="circle-icon-btn"
            style={{
              background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
              border: '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
              color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
            }}
            onClick={onClose}
            aria-label="关闭任务"
          >
            <X size={18} />
          </button>
        </div>

        {/* Theme-aware 3-tab switcher */}
        <div
          role="tablist"
          aria-label="事务视图切换"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 5,
            padding: 4,
            borderRadius: 14,
            background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
            border: '1px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
            marginBottom: 14,
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tasks'}
            onClick={() => setActiveTab('tasks')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              padding: '8px 6px',
              borderRadius: 10,
              border:
                activeTab === 'tasks'
                  ? '1px solid var(--moss-accent, #67e8f9)'
                  : '1px solid transparent',
              background:
                activeTab === 'tasks'
                  ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                  : 'transparent',
              color:
                activeTab === 'tasks'
                  ? 'var(--moss-text-primary, #f1f5f9)'
                  : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.18s ease',
              whiteSpace: 'nowrap',
            }}
          >
            <ListTodo size={13.5} />
            <span>待办清单</span>
            {openTaskCount > 0 && (
              <span
                style={{
                  fontSize: 10,
                  padding: '1px 5px',
                  borderRadius: 999,
                  background: 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))',
                  color: 'var(--moss-accent, #67e8f9)',
                }}
              >
                {openTaskCount}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'schedules'}
            onClick={() => setActiveTab('schedules')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              padding: '8px 6px',
              borderRadius: 10,
              border:
                activeTab === 'schedules'
                  ? '1px solid var(--moss-accent, #67e8f9)'
                  : '1px solid transparent',
              background:
                activeTab === 'schedules'
                  ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                  : 'transparent',
              color:
                activeTab === 'schedules'
                  ? 'var(--moss-text-primary, #f1f5f9)'
                  : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.18s ease',
              whiteSpace: 'nowrap',
            }}
          >
            <CalendarClock size={13.5} />
            <span>定时任务</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'watches'}
            onClick={() => setActiveTab('watches')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              padding: '8px 6px',
              borderRadius: 10,
              border:
                activeTab === 'watches'
                  ? '1px solid var(--moss-accent, #67e8f9)'
                  : '1px solid transparent',
              background:
                activeTab === 'watches'
                  ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                  : 'transparent',
              color:
                activeTab === 'watches'
                  ? 'var(--moss-text-primary, #f1f5f9)'
                  : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.18s ease',
              whiteSpace: 'nowrap',
            }}
          >
            <Radar size={13.5} />
            <span>持续监控</span>
            {activeWatchCount > 0 && (
              <span
                style={{
                  fontSize: 10,
                  padding: '1px 5px',
                  borderRadius: 999,
                  background: 'rgba(244, 63, 94, 0.15)',
                  color: '#f43f5e',
                }}
              >
                {activeWatchCount}
              </span>
            )}
          </button>
        </div>

        {activeTab === 'tasks' ? (
          <>
            {tasks.length === 0 ? (
              <p
                style={{
                  fontSize: 13,
                  color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                  padding: '16px 0',
                }}
              >
                暂无待办。直接跟 {petName} 说“提醒我明天十点开会”就能语音创建！
              </p>
            ) : (
              tasks.map((task) => (
                <div
                  key={task.id}
                  className={`task-item ${task.done ? 'done' : ''}`}
                  style={{
                    background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                    border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                    color: 'var(--moss-text-primary, #f1f5f9)',
                  }}
                >
                  <button
                    type="button"
                    className="task-check"
                    onClick={() => onToggleTask(task.id)}
                    aria-label="切换完成状态"
                  >
                    {task.done && <Check size={13} strokeWidth={3} />}
                  </button>
                  <div className="task-info">
                    <div
                      className="task-title"
                      style={{ color: 'var(--moss-text-primary, #f1f5f9)' }}
                    >
                      #{task.id} {task.title}
                    </div>
                    <div
                      className="task-meta"
                      style={{ color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))' }}
                    >
                      截止：{task.dueLabel} · 进度 {task.progress}%
                    </div>
                  </div>
                </div>
              ))
            )}

            <button
              type="button"
              className="secondary-cta"
              style={{
                background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                border: '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                color: 'var(--moss-text-primary, #f1f5f9)',
              }}
              onClick={() => {
                onClose();
                onTriggerProactive();
              }}
            >
              <Sparkles size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
              让 {petName} 现在主动汇报一次进度
            </button>
          </>
        ) : activeTab === 'schedules' ? (
          <SchedulesTab
            serverUrl={serverUrl || ''}
            accessToken={accessToken || ''}
            deviceId={deviceId || 'default'}
            onToast={onToast}
          />
        ) : (
          <div>
            {/* Quick-add inline watch form */}
            <form
              onSubmit={handleSubmitWatch}
              style={{
                padding: 12,
                borderRadius: 16,
                background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                border: '1px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                marginBottom: 12,
              }}
            >
              <input
                type="text"
                className="field-input"
                value={watchTarget}
                onChange={(e) => setWatchTarget(e.target.value)}
                placeholder={selectedKindMeta.placeholder}
                disabled={!onCreateWatch || submitting}
                style={{
                  marginBottom: 10,
                  background: 'var(--moss-input-bg, rgba(255, 255, 255, 0.04))',
                  border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                  color: 'var(--moss-text-primary, #f1f5f9)',
                }}
              />

              {/* Kind pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {WATCH_KINDS.map((item) => {
                  const selected = watchKind === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setWatchKind(item.id)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '5px 10px',
                        borderRadius: 999,
                        border: selected
                          ? '1px solid var(--moss-accent, #67e8f9)'
                          : '1px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                        background: selected
                          ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                          : 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                        color: selected
                          ? 'var(--moss-text-primary, #f1f5f9)'
                          : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {renderKindIcon(item.id, 12)}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Interval pills + submit CTA */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Clock size={12} style={{ color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))' }} />
                  {INTERVAL_OPTIONS.map((opt) => {
                    const selected = intervalMinutes === opt.minutes;
                    return (
                      <button
                        key={opt.minutes}
                        type="button"
                        onClick={() => setIntervalMinutes(opt.minutes)}
                        style={{
                          padding: '4px 9px',
                          borderRadius: 999,
                          border: selected
                            ? '1px solid rgba(244, 63, 94, 0.55)'
                            : '1px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                          background: selected
                            ? 'rgba(244, 63, 94, 0.15)'
                            : 'var(--moss-input-bg, rgba(255, 255, 255, 0.04))',
                          color: selected
                            ? '#f43f5e'
                            : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                          fontSize: 11,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="submit"
                  disabled={!onCreateWatch || !watchTarget.trim() || submitting}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '6px 13px',
                    borderRadius: 999,
                    border: 'none',
                    background:
                      !onCreateWatch || !watchTarget.trim() || submitting
                        ? 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))'
                        : 'var(--moss-text-primary, #f1f5f9)',
                    color:
                      !onCreateWatch || !watchTarget.trim() || submitting
                        ? 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))'
                        : 'var(--moss-sheet-bg, rgba(13, 16, 23, 0.95))',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor:
                      !onCreateWatch || !watchTarget.trim() || submitting
                        ? 'not-allowed'
                        : 'pointer',
                  }}
                >
                  <Plus size={13} strokeWidth={2.6} />
                  <span>{submitting ? '创建中...' : '开始盯盘'}</span>
                </button>
              </div>
            </form>

            {/* Active watch list */}
            {watches.length === 0 ? (
              <p
                style={{
                  fontSize: 13,
                  color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                  padding: '12px 2px',
                  lineHeight: 1.55,
                }}
              >
                还没有后台盯盘任务。添加话题、城市天气或网页链接，{petName} 会按设定周期自动巡检并主动通知你。
              </p>
            ) : (
              watches.map((watch) => {
                const isBusy = watchBusyId === watch.id;
                const nextTime = formatShortTime(watch.nextCheckAt);
                const lastTime = formatShortTime(watch.lastCheckedAt);

                return (
                  <div
                    key={watch.id}
                    style={{
                      padding: '11px 12px',
                      borderRadius: 14,
                      background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                      border: '1px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                      marginBottom: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        marginBottom: 5,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '2px 7px',
                            borderRadius: 999,
                            background: 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))',
                            border: '0.5px solid var(--moss-accent, #67e8f9)',
                            color: 'var(--moss-accent, #67e8f9)',
                            fontSize: 10.5,
                            fontWeight: 600,
                            flexShrink: 0,
                          }}
                        >
                          {renderKindIcon(watch.kind, 11)}
                          <span>{getKindLabel(watch.kind)}</span>
                        </span>
                        <span
                          className="task-title"
                          style={{
                            color: 'var(--moss-text-primary, #f1f5f9)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {watch.title}
                        </span>
                      </div>

                      <span
                        style={{
                          fontSize: 10.5,
                          color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                          flexShrink: 0,
                        }}
                      >
                        {formatIntervalLabel(watch.intervalMinutes)}
                      </span>
                    </div>

                    <div
                      style={{
                        fontSize: 12,
                        color: watch.lastSummary
                          ? 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))'
                          : 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                        lineHeight: 1.45,
                        marginBottom: 8,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {watch.lastSummary || '尚未巡检，等待首次周期巡检或点击右侧立即巡检。'}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <span
                        className="task-meta"
                        style={{
                          marginTop: 0,
                          color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                        }}
                      >
                        {lastTime ? `上次 ${lastTime}` : '待首检'}
                        {nextTime ? ` · 下次 ${nextTime}` : ''}
                        {watch.hitCount > 0 ? ` · 推送 ${watch.hitCount} 次` : ''}
                      </span>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {onRunWatchNow && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onRunWatchNow(watch.id)}
                            aria-label={`立即巡检 ${watch.title}`}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '4px 9px',
                              borderRadius: 999,
                              border: '0.5px solid var(--moss-accent, #67e8f9)',
                              background: 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))',
                              color: 'var(--moss-text-primary, #f1f5f9)',
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: isBusy ? 'wait' : 'pointer',
                              opacity: isBusy ? 0.65 : 1,
                            }}
                          >
                            <RefreshCw size={11} />
                            <span>{isBusy ? '巡检中...' : '立即巡检'}</span>
                          </button>
                        )}

                        {onDeleteWatch && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onDeleteWatch(watch.id)}
                            aria-label={`删除盯盘 ${watch.title}`}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '4px 8px',
                              borderRadius: 999,
                              border: '1px solid rgba(244, 63, 94, 0.34)',
                              background: 'rgba(244, 63, 94, 0.12)',
                              color: '#f43f5e',
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: isBusy ? 'not-allowed' : 'pointer',
                              opacity: isBusy ? 0.5 : 1,
                            }}
                          >
                            <Trash2 size={11} />
                            <span>删除</span>
                          </button>
                        )}
                      </div>
                    </div>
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
