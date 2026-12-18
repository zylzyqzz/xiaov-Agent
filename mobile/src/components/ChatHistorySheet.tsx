import React, { useMemo, useState } from 'react';
import {
  Brain,
  Loader2,
  MessageSquareText,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { MemoryFact, PersistedChatTurn } from '../core/evolutionTypes';

export interface ChatHistorySheetProps {
  history: PersistedChatTurn[];
  memories: MemoryFact[];
  loading?: boolean;
  petName?: string;
  initialTab?: 'history' | 'memories';
  onClose: () => void;
  onClearHistory?: () => Promise<void> | void;
  onReplayVoice: (text: string) => Promise<void> | void;
  onAddMemory: (content: string, category: MemoryFact['category']) => Promise<void> | void;
  onDeleteMemory: (id: string) => Promise<void> | void;
}

type SheetTabId = 'history' | 'memories';
type MemoryFilterId = 'all' | MemoryFact['category'];

interface CategoryMeta {
  id: MemoryFact['category'];
  label: string;
  color: string;
  bg: string;
  border: string;
}

const MEMORY_CATEGORIES: readonly CategoryMeta[] = [
  {
    id: 'preference',
    label: '偏好',
    color: 'var(--moss-accent, #67e8f9)',
    bg: 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))',
    border: 'var(--moss-card-border, rgba(103, 232, 249, 0.24))',
  },
  {
    id: 'habit',
    label: '习惯',
    color: '#3b82f6',
    bg: 'rgba(59, 130, 246, 0.12)',
    border: 'rgba(59, 130, 246, 0.24)',
  },
  {
    id: 'person',
    label: '人物',
    color: '#f43f5e',
    bg: 'rgba(244, 63, 94, 0.12)',
    border: 'rgba(244, 63, 94, 0.24)',
  },
  {
    id: 'goal',
    label: '目标',
    color: '#d97706',
    bg: 'rgba(245, 158, 11, 0.13)',
    border: 'rgba(245, 158, 11, 0.26)',
  },
  {
    id: 'location',
    label: '地点',
    color: '#059669',
    bg: 'rgba(16, 185, 129, 0.12)',
    border: 'rgba(16, 185, 129, 0.24)',
  },
  {
    id: 'note',
    label: '笔记',
    color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
    bg: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
    border: 'var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
  },
] as const;

const CATEGORY_META_MAP: Record<MemoryFact['category'], CategoryMeta> = MEMORY_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<MemoryFact['category'], CategoryMeta>
);

function formatChatTime(ts: number): string {
  try {
    const d = new Date(ts);
    if (!Number.isFinite(d.getTime())) return '';
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (sameDay) return `${hh}:${mm}`;
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    return `${mo}-${da} ${hh}:${mm}`;
  } catch {
    return '';
  }
}

export const ChatHistorySheet: React.FC<ChatHistorySheetProps> = ({
  history,
  memories,
  loading = false,
  petName = 'Moss',
  initialTab = 'history',
  onClose,
  onClearHistory,
  onReplayVoice,
  onAddMemory,
  onDeleteMemory,
}) => {
  const [activeTab, setActiveTab] = useState<SheetTabId>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [replayingKey, setReplayingKey] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<MemoryFilterId>('all');
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCategory, setNewMemoryCategory] = useState<MemoryFact['category']>('preference');
  const [addingMemory, setAddingMemory] = useState(false);
  const [deletingMemoryId, setDeletingMemoryId] = useState<string | null>(null);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return history;
    return history.filter((turn) => {
      const textMatch = (turn.content || '').toLowerCase().includes(q);
      const badgeMatch = (turn.actionBadge || '').toLowerCase().includes(q);
      return textMatch || badgeMatch;
    });
  }, [history, searchQuery]);

  const filteredMemories = useMemo(() => {
    const sorted = [...memories].sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    if (selectedCategory === 'all') return sorted;
    return sorted.filter((m) => m.category === selectedCategory);
  }, [memories, selectedCategory]);

  const handleReplay = async (key: string, text: string) => {
    if (!text.trim() || replayingKey) return;
    setReplayingKey(key);
    try {
      await onReplayVoice(text);
    } finally {
      setReplayingKey((prev) => (prev === key ? null : prev));
    }
  };

  const handleConfirmClearHistory = async () => {
    if (!onClearHistory || clearingHistory) return;
    setClearingHistory(true);
    try {
      await onClearHistory();
      setConfirmClear(false);
    } finally {
      setClearingHistory(false);
    }
  };

  const handleAddMemorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMemoryText.trim();
    if (!trimmed || addingMemory) return;
    setAddingMemory(true);
    try {
      await onAddMemory(trimmed, newMemoryCategory);
      setNewMemoryText('');
    } finally {
      setAddingMemory(false);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    if (deletingMemoryId) return;
    setDeletingMemoryId(id);
    try {
      await onDeleteMemory(id);
    } finally {
      setDeletingMemoryId((prev) => (prev === id ? null : prev));
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <style>{`@keyframes mossSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      <div
        className="sheet-panel"
        style={{
          maxHeight: '86%',
          display: 'flex',
          flexDirection: 'column',
          padding: '12px 16px max(18px, env(safe-area-inset-bottom))',
          background: 'var(--moss-sheet-bg, rgba(13, 16, 23, 0.95))',
          borderTop: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.12))',
          color: 'var(--moss-text-primary, #f1f5f9)',
          backdropFilter: 'blur(28px)',
          WebkitBackdropFilter: 'blur(28px)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle */}
        <div
          style={{
            width: 36,
            height: 4,
            borderRadius: 999,
            background: 'var(--moss-btn-border, rgba(255, 255, 255, 0.18))',
            margin: '0 auto 12px',
            flexShrink: 0,
          }}
        />

        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginBottom: 14,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))',
                border: '0.5px solid var(--moss-card-border, rgba(103, 232, 249, 0.18))',
                color: 'var(--moss-accent, #67e8f9)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {activeTab === 'history' ? (
                <MessageSquareText size={15} strokeWidth={1.75} />
              ) : (
                <Brain size={15} strokeWidth={1.75} />
              )}
            </div>
            <div style={{ minWidth: 0 }}>
              <h3
                style={{
                  margin: 0,
                  fontSize: 16,
                  fontWeight: 600,
                  color: 'var(--moss-text-primary, #f1f5f9)',
                  letterSpacing: '-0.01em',
                }}
              >
                对话与记忆
              </h3>
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                  marginTop: 1,
                }}
              >
                {petName} 记住了 {memories.length} 条偏好与 {history.length} 条对话
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {activeTab === 'history' && onClearHistory && history.length > 0 && (
              !confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  style={{
                    height: 28,
                    padding: '0 10px',
                    borderRadius: 999,
                    border: '0.5px solid rgba(244, 63, 94, 0.3)',
                    background: 'rgba(244, 63, 94, 0.1)',
                    color: '#f43f5e',
                    fontSize: 11.5,
                    fontWeight: 500,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Trash2 size={12} strokeWidth={1.75} />
                  <span>清空记录</span>
                </button>
              ) : (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <button
                    type="button"
                    disabled={clearingHistory}
                    onClick={() => setConfirmClear(false)}
                    style={{
                      height: 26,
                      padding: '0 8px',
                      borderRadius: 999,
                      border: '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                      background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                      color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={clearingHistory}
                    onClick={() => void handleConfirmClearHistory()}
                    style={{
                      height: 26,
                      padding: '0 9px',
                      borderRadius: 999,
                      border: '0.5px solid rgba(244, 63, 94, 0.42)',
                      background: 'rgba(244, 63, 94, 0.18)',
                      color: '#f43f5e',
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: clearingHistory ? 'default' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    {clearingHistory && (
                      <Loader2
                        size={11}
                        strokeWidth={2}
                        style={{ animation: 'mossSpin 0.85s linear infinite' }}
                      />
                    )}
                    确认清空
                  </button>
                </div>
              )
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭对话与记忆"
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                border: '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* 2-Segment Control */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: 2,
            padding: 3,
            borderRadius: 12,
            background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
            border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
            marginBottom: 12,
            flexShrink: 0,
          }}
        >
          {(
            [
              { id: 'history' as const, label: '对话记录', count: history.length, Icon: MessageSquareText },
              { id: 'memories' as const, label: '长期记忆', count: memories.length, Icon: Brain },
            ] as const
          ).map(({ id, label, count, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setConfirmClear(false);
                }}
                style={{
                  height: 33,
                  borderRadius: 9,
                  border: active
                    ? '0.5px solid var(--moss-accent, #67e8f9)'
                    : '0.5px solid transparent',
                  background: active
                    ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                    : 'transparent',
                  color: active
                    ? 'var(--moss-text-primary, #f1f5f9)'
                    : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                  fontSize: 12.5,
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  transition: 'background 0.15s ease, color 0.15s ease',
                }}
              >
                <Icon size={13.5} strokeWidth={1.8} />
                <span>{label}</span>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                    opacity: active ? 0.8 : 0.55,
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: 对话记录 */}
        {activeTab === 'history' && (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {/* Search bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '0 12px',
                height: 36,
                borderRadius: 12,
                background: 'var(--moss-input-bg, rgba(255, 255, 255, 0.04))',
                border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                marginBottom: 12,
                flexShrink: 0,
              }}
            >
              <Search size={14} strokeWidth={1.75} color="var(--moss-text-muted, rgba(203, 213, 225, 0.52))" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索历史对话或动作标记..."
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: 'var(--moss-text-primary, #f1f5f9)',
                  fontSize: 13,
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空搜索"
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: '50%',
                    border: 'none',
                    background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                    color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <X size={11} strokeWidth={2} />
                </button>
              )}
            </div>

            {/* Messages list */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                paddingBottom: 6,
              }}
            >
              {loading && history.length === 0 ? (
                <div
                  style={{
                    padding: '36px 16px',
                    textAlign: 'center',
                    color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                    fontSize: 12.5,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Loader2
                    size={18}
                    strokeWidth={1.75}
                    style={{
                      animation: 'mossSpin 0.85s linear infinite',
                      color: 'var(--moss-accent, #67e8f9)',
                    }}
                  />
                  <span>正在加载历史记录…</span>
                </div>
              ) : filteredHistory.length === 0 ? (
                <div
                  style={{
                    padding: '36px 16px',
                    textAlign: 'center',
                    background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                    border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                    borderRadius: 16,
                    color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                    fontSize: 12.5,
                  }}
                >
                  {searchQuery.trim()
                    ? '未找到匹配的对话记录'
                    : `还没有和 ${petName} 的对话记录，开口打个招呼吧`}
                </div>
              ) : (
                filteredHistory.map((turn, idx) => {
                  const isUser = turn.role === 'user';
                  const bubbleKey = `${turn.timestamp}-${idx}`;
                  const isReplaying = replayingKey === bubbleKey;
                  return (
                    <div
                      key={bubbleKey}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: isUser ? 'flex-end' : 'flex-start',
                        gap: 4,
                      }}
                    >
                      <div
                        style={{
                          maxWidth: '86%',
                          padding: '10px 13px',
                          borderRadius: isUser ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                          background: isUser
                            ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                            : 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                          border: isUser
                            ? '0.5px solid var(--moss-accent, #67e8f9)'
                            : '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                          color: 'var(--moss-text-primary, #f1f5f9)',
                          fontSize: 13.5,
                          lineHeight: 1.5,
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {!isUser && turn.actionBadge && (
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              marginBottom: 6,
                              padding: '2px 7px',
                              borderRadius: 999,
                              background: 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))',
                              border: '0.5px solid var(--moss-accent, #67e8f9)',
                              color: 'var(--moss-accent, #67e8f9)',
                              fontSize: 10.5,
                              fontWeight: 500,
                            }}
                          >
                            <Sparkles size={10} strokeWidth={1.85} />
                            <span>{turn.actionBadge}</span>
                          </div>
                        )}
                        <div>{turn.content}</div>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '0 4px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: 10.5,
                            color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {formatChatTime(turn.timestamp)}
                        </span>

                        {!isUser && (
                          <button
                            type="button"
                            disabled={Boolean(replayingKey)}
                            onClick={() => void handleReplay(bubbleKey, turn.content)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              height: 22,
                              padding: '0 8px',
                              borderRadius: 999,
                              border: isReplaying
                                ? '0.5px solid var(--moss-accent, #67e8f9)'
                                : '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                              background: isReplaying
                                ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                                : 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                              color: isReplaying
                                ? 'var(--moss-accent, #67e8f9)'
                                : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                              fontSize: 10.5,
                              fontWeight: 500,
                              cursor: replayingKey ? 'default' : 'pointer',
                              opacity: replayingKey && !isReplaying ? 0.45 : 1,
                            }}
                          >
                            {isReplaying ? (
                              <Loader2
                                size={11}
                                strokeWidth={2}
                                style={{ animation: 'mossSpin 0.85s linear infinite' }}
                              />
                            ) : (
                              <Volume2 size={11} strokeWidth={1.8} />
                            )}
                            <span>{isReplaying ? '合成中' : '重播'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 2: 长期记忆 */}
        {activeTab === 'memories' && (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {/* Quick Add Inline Composer */}
            <form
              onSubmit={(e) => void handleAddMemorySubmit(e)}
              style={{
                background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                borderRadius: 14,
                padding: '10px 10px 9px',
                marginBottom: 11,
                flexShrink: 0,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="text"
                  value={newMemoryText}
                  onChange={(e) => setNewMemoryText(e.target.value)}
                  placeholder={`教 ${petName} 记住一件事（如：我喝咖啡不加糖）`}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: 34,
                    padding: '0 10px',
                    borderRadius: 10,
                    background: 'var(--moss-input-bg, rgba(255, 255, 255, 0.04))',
                    border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                    color: 'var(--moss-text-primary, #f1f5f9)',
                    fontSize: 12.5,
                    outline: 'none',
                  }}
                />
                <button
                  type="submit"
                  disabled={!newMemoryText.trim() || addingMemory}
                  style={{
                    height: 34,
                    padding: '0 12px',
                    borderRadius: 10,
                    border: newMemoryText.trim()
                      ? '0.5px solid var(--moss-accent, #67e8f9)'
                      : '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                    background: newMemoryText.trim()
                      ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                      : 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                    color: newMemoryText.trim()
                      ? 'var(--moss-accent, #67e8f9)'
                      : 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                    fontSize: 12,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    cursor: !newMemoryText.trim() || addingMemory ? 'default' : 'pointer',
                    flexShrink: 0,
                  }}
                >
                  {addingMemory ? (
                    <Loader2
                      size={13}
                      strokeWidth={2}
                      style={{ animation: 'mossSpin 0.85s linear infinite' }}
                    />
                  ) : (
                    <Plus size={14} strokeWidth={2} />
                  )}
                  <span>记住</span>
                </button>
              </div>

              {/* Inline category selector for new memory */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  marginTop: 8,
                  overflowX: 'auto',
                  scrollbarWidth: 'none',
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                    marginRight: 2,
                    flexShrink: 0,
                  }}
                >
                  分类
                </span>
                {MEMORY_CATEGORIES.map((cat) => {
                  const selected = newMemoryCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setNewMemoryCategory(cat.id)}
                      style={{
                        flex: '0 0 auto',
                        height: 23,
                        padding: '0 9px',
                        borderRadius: 999,
                        border: selected
                          ? `0.5px solid ${cat.border}`
                          : '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                        background: selected ? cat.bg : 'transparent',
                        color: selected
                          ? cat.color
                          : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                        fontSize: 11,
                        fontWeight: selected ? 600 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </form>

            {/* Category filter pills */}
            <div
              className="action-cat-tabs"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                marginBottom: 10,
                overflowX: 'auto',
                flexShrink: 0,
                scrollbarWidth: 'none',
              }}
            >
              {(
                [
                  { id: 'all' as const, label: '全部' },
                  ...MEMORY_CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
                ] as const
              ).map((pill) => {
                const active = selectedCategory === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setSelectedCategory(pill.id)}
                    style={{
                      flex: '0 0 auto',
                      height: 27,
                      padding: '0 11px',
                      borderRadius: 999,
                      border: active
                        ? '1px solid var(--moss-accent, #67e8f9)'
                        : '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                      background: active
                        ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                        : 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                      color: active
                        ? 'var(--moss-text-primary, #f1f5f9)'
                        : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                      fontSize: 11.5,
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            {/* Memory facts list */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                paddingBottom: 6,
              }}
            >
              {loading && memories.length === 0 ? (
                <div
                  style={{
                    padding: '36px 16px',
                    textAlign: 'center',
                    color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                    fontSize: 12.5,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Loader2
                    size={18}
                    strokeWidth={1.75}
                    style={{
                      animation: 'mossSpin 0.85s linear infinite',
                      color: 'var(--moss-accent, #67e8f9)',
                    }}
                  />
                  <span>正在读取长期记忆…</span>
                </div>
              ) : filteredMemories.length === 0 ? (
                <div
                  style={{
                    padding: '34px 16px',
                    textAlign: 'center',
                    background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                    border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                    borderRadius: 16,
                    color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                    fontSize: 12.5,
                  }}
                >
                  {selectedCategory === 'all'
                    ? `暂无长期记忆，在上方输入一条教给 ${petName} 吧`
                    : '该分类下暂无记忆条目'}
                </div>
              ) : (
                <div
                  style={{
                    background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                    border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                    borderRadius: 16,
                    overflow: 'hidden',
                  }}
                >
                  {filteredMemories.map((fact, idx) => {
                    const meta = CATEGORY_META_MAP[fact.category] ?? CATEGORY_META_MAP.note;
                    const isDeleting = deletingMemoryId === fact.id;
                    return (
                      <React.Fragment key={fact.id}>
                        {idx > 0 && (
                          <div
                            style={{
                              height: 0.5,
                              marginLeft: 14,
                              background: 'var(--moss-divider, rgba(255, 255, 255, 0.065))',
                            }}
                          />
                        )}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 10,
                            padding: '11px 14px',
                            opacity: isDeleting ? 0.5 : 1,
                            transition: 'opacity 0.15s ease',
                          }}
                        >
                          <span
                            style={{
                              flexShrink: 0,
                              marginTop: 1,
                              padding: '2px 7px',
                              borderRadius: 7,
                              background: meta.bg,
                              border: `0.5px solid ${meta.border}`,
                              color: meta.color,
                              fontSize: 10.5,
                              fontWeight: 600,
                              lineHeight: 1.4,
                            }}
                          >
                            {meta.label}
                          </span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: 13,
                                color: 'var(--moss-text-primary, #f1f5f9)',
                                lineHeight: 1.45,
                                wordBreak: 'break-word',
                              }}
                            >
                              {fact.content}
                            </div>
                            <div
                              style={{
                                fontSize: 10.5,
                                color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                                marginTop: 3,
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              更新于 {formatChatTime(fact.updatedAt || fact.createdAt)}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(deletingMemoryId)}
                            onClick={() => void handleDeleteMemory(fact.id)}
                            aria-label="删除记忆"
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: 8,
                              border: '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                              background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                              color: '#f43f5e',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: deletingMemoryId ? 'default' : 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            {isDeleting ? (
                              <Loader2
                                size={13}
                                strokeWidth={2}
                                style={{ animation: 'mossSpin 0.85s linear infinite' }}
                              />
                            ) : (
                              <Trash2 size={13} strokeWidth={1.75} />
                            )}
                          </button>
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
