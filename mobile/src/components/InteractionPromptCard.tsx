import React, { useState } from 'react';
import {
  Check,
  Loader2,
  MessageCircleQuestion,
  Mic,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';

export interface InteractionOption {
  id: string;
  label: string;
  description?: string;
  variant?: 'primary' | 'danger' | 'secondary';
}

export interface PendingInteraction {
  turnId: string;
  interactionType: 'question' | 'approval';
  title: string;
  detail?: string;
  options: InteractionOption[];
}

export interface InteractionChoice {
  optionId: string;
  label: string;
  approved?: boolean;
  customText?: string;
}

export interface InteractionPromptCardProps {
  interaction: PendingInteraction | null;
  busy?: boolean;
  onSelect: (choice: InteractionChoice) => void;
  onDismiss: () => void;
}

const CN_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

function isApprovalConfirmOption(opt: InteractionOption, index: number): boolean {
  const id = opt.id.toLowerCase();
  if (id === 'approve' || id === 'confirm' || id === 'yes' || id === 'ok') return true;
  if (id === 'reject' || id === 'cancel' || id === 'no' || id === 'deny') return false;
  if (opt.variant === 'danger' || opt.variant === 'primary') return true;
  if (opt.variant === 'secondary') return false;
  return index === 0;
}

export const InteractionPromptCard: React.FC<InteractionPromptCardProps> = ({
  interaction,
  busy = false,
  onSelect,
  onDismiss,
}) => {
  const [customText, setCustomText] = useState('');
  const [showCustomInput, setShowCustomInput] = useState(false);

  if (!interaction) return null;

  const isApproval = interaction.interactionType === 'approval';
  const effectiveOptions: InteractionOption[] =
    interaction.options.length > 0
      ? interaction.options
      : isApproval
        ? [
            { id: 'approve', label: '确认执行', variant: 'danger' },
            { id: 'cancel', label: '取消', variant: 'secondary' },
          ]
        : [];

  const handleOptionClick = (opt: InteractionOption, index: number) => {
    if (busy) return;
    if (isApproval) {
      const approved = isApprovalConfirmOption(opt, index);
      onSelect({
        optionId: opt.id,
        label: opt.label,
        approved,
      });
      return;
    }
    onSelect({
      optionId: opt.id,
      label: opt.label,
    });
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customText.trim();
    if (!trimmed || busy) return;
    onSelect({
      optionId: 'custom',
      label: trimmed,
      customText: trimmed,
      ...(isApproval ? { approved: false } : {}),
    });
    setCustomText('');
    setShowCustomInput(false);
  };

  const firstHintNum = CN_NUMERALS[0] || '一';
  const voiceHint = isApproval
    ? '可直接说「确认执行」或「取消」'
    : `可直接说「选${firstHintNum}」或轻点确认`;

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label={interaction.title}
      style={{
        position: 'relative',
        width: '100%',
        maxWidth: 420,
        margin: '0 auto 10px',
        padding: '14px 15px 13px',
        borderRadius: 22,
        background: 'var(--moss-sheet-bg, var(--moss-surface, rgba(255, 250, 243, 0.94)))',
        border: isApproval
          ? '1px solid rgba(239, 68, 68, 0.42)'
          : '1px solid var(--moss-sheet-border, var(--moss-border, rgba(165, 128, 92, 0.22)))',
        boxShadow: isApproval
          ? '0 14px 36px rgba(239, 68, 68, 0.16), 0 4px 14px rgba(0, 0, 0, 0.16)'
          : '0 14px 36px rgba(0, 0, 0, 0.18), 0 2px 10px rgba(0, 0, 0, 0.08)',
        backdropFilter: 'blur(22px) saturate(150%)',
        WebkitBackdropFilter: 'blur(22px) saturate(150%)',
        color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
        zIndex: 18,
      }}
    >
      {/* Header badge & dismiss */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 8,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 10px',
            borderRadius: 999,
            fontSize: 11.5,
            fontWeight: 700,
            letterSpacing: '0.02em',
            background: isApproval
              ? 'rgba(239, 68, 68, 0.14)'
              : 'var(--moss-accent-soft, rgba(255, 107, 107, 0.14))',
            color: isApproval ? '#ef4444' : 'var(--moss-accent, #ff6b6b)',
          }}
        >
          {isApproval ? <ShieldAlert size={13.5} /> : <MessageCircleQuestion size={13.5} />}
          <span>{isApproval ? '高风险操作 · 需主人确认' : '小V 请示你的意见'}</span>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          disabled={busy}
          aria-label="暂时收起"
          style={{
            width: 26,
            height: 26,
            borderRadius: '50%',
            border: '0.5px solid var(--moss-btn-border, var(--moss-border, rgba(165, 128, 92, 0.22)))',
            background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.11))',
            color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.5 : 1,
            flexShrink: 0,
          }}
        >
          <X size={14} />
        </button>
      </div>

      {/* Title & Detail */}
      <div
        style={{
          fontSize: 15,
          fontWeight: 700,
          lineHeight: 1.4,
          color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
          marginBottom: interaction.detail ? 4 : 10,
        }}
      >
        {interaction.title}
      </div>

      {interaction.detail && (
        <div
          style={{
            fontSize: 12.5,
            lineHeight: 1.5,
            color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
            marginBottom: 10,
            padding: isApproval ? '7px 10px' : 0,
            borderRadius: isApproval ? 11 : 0,
            background: isApproval ? 'rgba(239, 68, 68, 0.07)' : 'transparent',
            border: isApproval ? '0.5px solid rgba(239, 68, 68, 0.2)' : 'none',
          }}
        >
          {interaction.detail}
        </div>
      )}

      {/* Options */}
      {isApproval ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: effectiveOptions.length === 2 ? '1fr 1fr' : '1fr',
            gap: 8,
            marginBottom: 8,
          }}
        >
          {effectiveOptions.map((opt, idx) => {
            const isConfirm = isApprovalConfirmOption(opt, idx);
            const isDanger = opt.variant === 'danger' || (isConfirm && opt.variant !== 'secondary');
            return (
              <button
                key={opt.id}
                type="button"
                disabled={busy}
                onClick={() => handleOptionClick(opt, idx)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '10px 12px',
                  borderRadius: 14,
                  border: isDanger
                    ? 'none'
                    : '1px solid var(--moss-btn-border, var(--moss-border, rgba(165, 128, 92, 0.22)))',
                  background: isDanger
                    ? 'linear-gradient(135deg, #ef4444, #dc2626)'
                    : 'var(--moss-btn-bg, rgba(165, 128, 92, 0.11))',
                  color: isDanger
                    ? '#ffffff'
                    : 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: busy ? 'not-allowed' : 'pointer',
                  opacity: busy ? 0.65 : 1,
                  boxShadow: isDanger ? '0 6px 16px rgba(239, 68, 68, 0.28)' : 'none',
                  transition: 'transform 0.14s ease, opacity 0.14s ease',
                }}
              >
                {busy && isConfirm ? (
                  <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />
                ) : isConfirm ? (
                  <Check size={15} />
                ) : (
                  <X size={14} />
                )}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
            marginBottom: 8,
          }}
        >
          {effectiveOptions.map((opt, idx) => {
            const isPrimary = opt.variant === 'primary';
            const isDanger = opt.variant === 'danger';
            return (
              <button
                key={opt.id}
                type="button"
                disabled={busy}
                onClick={() => handleOptionClick(opt, idx)}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '9px 11px',
                  borderRadius: 14,
                  border: isDanger
                    ? '1px solid rgba(239, 68, 68, 0.36)'
                    : isPrimary
                      ? '1px solid var(--moss-accent, #ff6b6b)'
                      : '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.18)))',
                  background: isDanger
                    ? 'rgba(239, 68, 68, 0.1)'
                    : isPrimary
                      ? 'var(--moss-accent-soft, rgba(255, 107, 107, 0.14))'
                      : 'var(--moss-card-bg, rgba(165, 128, 92, 0.08))',
                  color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                  cursor: busy ? 'not-allowed' : 'pointer',
                  opacity: busy ? 0.6 : 1,
                  transition: 'transform 0.14s ease, background 0.16s ease',
                }}
              >
                <span
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 999,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 11.5,
                    fontWeight: 800,
                    flexShrink: 0,
                    background: isDanger
                      ? '#ef4444'
                      : isPrimary
                        ? 'var(--moss-accent, #ff6b6b)'
                        : 'var(--moss-btn-bg, rgba(165, 128, 92, 0.16))',
                    color: isDanger || isPrimary
                      ? '#ffffff'
                      : 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                  }}
                >
                  {idx + 1}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span
                    style={{
                      display: 'block',
                      fontSize: 13.5,
                      fontWeight: 600,
                      lineHeight: 1.35,
                      color: isDanger
                        ? '#ef4444'
                        : 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                    }}
                  >
                    {opt.label}
                  </span>
                  {opt.description && (
                    <span
                      style={{
                        display: 'block',
                        fontSize: 11.5,
                        lineHeight: 1.35,
                        marginTop: 2,
                        color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                      }}
                    >
                      {opt.description}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Inline Custom Answer Option */}
      {showCustomInput ? (
        <form
          onSubmit={handleCustomSubmit}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            marginBottom: 8,
            padding: '4px 5px 4px 11px',
            borderRadius: 12,
            background: 'var(--moss-input-bg, rgba(255, 255, 255, 0.78))',
            border: '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.22)))',
          }}
        >
          <input
            type="text"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="输入你的补充想法或自定义回答…"
            disabled={busy}
            autoFocus
            style={{
              flex: 1,
              minWidth: 0,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
              fontSize: 13,
            }}
          />
          <button
            type="submit"
            disabled={busy || !customText.trim()}
            aria-label="发送自定义回答"
            style={{
              width: 28,
              height: 28,
              borderRadius: 9,
              border: 'none',
              background: customText.trim()
                ? 'var(--moss-accent, #ff6b6b)'
                : 'var(--moss-btn-bg, rgba(165, 128, 92, 0.14))',
              color: customText.trim()
                ? '#ffffff'
                : 'var(--moss-text-muted, rgba(43, 36, 31, 0.48))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: busy || !customText.trim() ? 'not-allowed' : 'pointer',
              flexShrink: 0,
            }}
          >
            <Send size={13} />
          </button>
        </form>
      ) : null}

      {/* Voice Hint + Compact Toggle for Custom Reply */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          paddingTop: 4,
          borderTop: '0.5px solid var(--moss-divider, rgba(165, 128, 92, 0.14))',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 11.5,
            color: 'var(--moss-text-muted, rgba(43, 36, 31, 0.56))',
          }}
        >
          <Mic size={11.5} style={{ color: 'var(--moss-accent, #ff6b6b)' }} />
          <span>{voiceHint}</span>
        </span>

        <button
          type="button"
          disabled={busy}
          onClick={() => setShowCustomInput((prev) => !prev)}
          style={{
            border: 'none',
            background: 'transparent',
            padding: '2px 4px',
            fontSize: 11.5,
            fontWeight: 600,
            color: 'var(--moss-accent, #ff6b6b)',
            cursor: busy ? 'not-allowed' : 'pointer',
            flexShrink: 0,
          }}
        >
          {showCustomInput ? '收起输入' : '自定义回复'}
        </button>
      </div>
    </div>
  );
};

export default InteractionPromptCard;
