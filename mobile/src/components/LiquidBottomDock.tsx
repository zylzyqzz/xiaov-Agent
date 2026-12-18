import React, { useEffect, useRef, useState } from 'react';
import { Camera, Hand, Keyboard, ListChecks, Mic, MicOff, SendHorizontal } from 'lucide-react';
import { getLiveMicLevel } from '../core/voiceEngine';
import type { VoiceInputMode } from '../types';

export interface LiquidBottomDockProps {
  alwaysOnVoice: boolean;
  voiceInputMode: VoiceInputMode;
  isListening: boolean;
  isSpeaking: boolean;
  isPttHolding?: boolean;
  micLevel: number;
  pendingTaskCount: number;
  showTasks: boolean;
  showKeyboard: boolean;
  textDraft: string;
  petName: string;
  highlightSlot?: 'tasks' | 'voice' | 'input' | null;
  onToggleTasks: () => void;
  onVoicePress: () => void;
  onPttStart?: () => void;
  onPttEnd?: (cancelled: boolean) => void;
  onToggleKeyboard: () => void;
  onChangeText: (val: string) => void;
  onSubmitText: (e: React.FormEvent) => void;
  onPickImage?: (imageDataUrl: string) => void;
}

const STYLE_ID = 'moss-cracked-dock-styles-v3';

const CRACKED_DOCK_CSS = `
.moss-cd-wrap {
  position: absolute;
  left: 0;
  right: 0;
  bottom: max(10px, env(safe-area-inset-bottom, 0px));
  padding: 0 18px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
  contain: layout style;
}

/* Floating input bar when Right button is toggled */
.moss-cd-input-form {
  pointer-events: auto;
  width: min(100%, 340px);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 5px 5px 13px;
  border-radius: 999px;
  background: var(--moss-dock-bg, linear-gradient(180deg, rgba(26, 33, 48, 0.88) 0%, rgba(12, 16, 26, 0.94) 100%));
  border: 1px solid var(--moss-dock-border, rgba(255, 255, 255, 0.18));
  backdrop-filter: blur(14px) saturate(165%);
  -webkit-backdrop-filter: blur(14px) saturate(165%);
  box-shadow:
    0 10px 24px rgba(0, 0, 0, 0.34),
    inset 0 1px 0 rgba(255, 255, 255, 0.52),
    inset 0 -1px 0 rgba(255, 255, 255, 0.14);
  animation: mossCdSlideUp 0.18s cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes mossCdSlideUp {
  from { opacity: 0; transform: translate3d(0, 8px, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}

.moss-cd-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--moss-dock-text, #f4f7ff);
  font-size: 13px;
  line-height: 1.35;
}

.moss-cd-input::placeholder {
  color: var(--moss-text-muted, rgba(203, 213, 232, 0.52));
}

.moss-cd-send {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: none;
  background: var(--moss-accent, linear-gradient(135deg, rgba(56, 232, 255, 0.88), rgba(255, 71, 87, 0.84)));
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65);
}

[data-ui-theme="obsidian"] .moss-cd-send {
  background: linear-gradient(135deg, rgba(56, 232, 255, 0.88), rgba(255, 71, 87, 0.84));
  color: #fff;
}

/* Ultra-slim compact horizontal 3-button cracked-glass capsule (~40px height) */
.moss-cd-base {
  pointer-events: auto;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 4px 8px;
  border-radius: 999px;
  isolation: isolate;
  overflow: hidden;
  border: 1px solid var(--moss-dock-border, rgba(255, 255, 255, 0.18));
  backdrop-filter: blur(14px) saturate(175%);
  -webkit-backdrop-filter: blur(14px) saturate(175%);
  background: var(--moss-dock-bg, rgba(255, 249, 241, 0.82));
  box-shadow:
    0 10px 26px -6px rgba(0, 0, 0, 0.36),
    0 3px 8px rgba(0, 0, 0, 0.18),
    inset 0 1.2px 0 rgba(255, 255, 255, 0.72),
    inset 0 -1px 0 rgba(255, 255, 255, 0.24),
    inset 1px 0 0 rgba(255, 255, 255, 0.34),
    inset -1px 0 0 rgba(255, 255, 255, 0.34);
}

[data-ui-theme="obsidian"] .moss-cd-base {
  backdrop-filter: blur(14px) saturate(180%) brightness(0.95);
  -webkit-backdrop-filter: blur(14px) saturate(180%) brightness(0.95);
  background: linear-gradient(
    180deg,
    rgba(28, 36, 52, 0.84) 0%,
    rgba(11, 15, 24, 0.92) 56%,
    rgba(16, 22, 34, 0.90) 100%
  );
  box-shadow:
    0 12px 28px -6px rgba(0, 0, 0, 0.76),
    0 3px 8px rgba(0, 0, 0, 0.42),
    inset 0 1.2px 0 rgba(255, 255, 255, 0.54),
    inset 0 -1px 0 rgba(255, 255, 255, 0.16),
    inset 1px 0 0 rgba(255, 255, 255, 0.24),
    inset -1px 0 0 rgba(255, 255, 255, 0.24);
}

/* Cracked-glass crystalline facet overlay inside base */
.moss-cd-shards {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  opacity: 0.68;
}

.moss-cd-specular {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  background: radial-gradient(
    96px 52px at var(--mx, 50%) var(--my, 12%),
    rgba(255, 255, 255, 0.56),
    rgba(180, 224, 255, 0.12) 48%,
    rgba(255, 255, 255, 0) 74%
  );
  opacity: 0.48;
  transition: opacity 0.2s ease;
}

.moss-cd-base.is-burst .moss-cd-specular {
  opacity: 0.88;
}

/* Slim circular Left (待办) & Right (输入) buttons with cracked-glass bevel rings */
.moss-cd-circle {
  position: relative;
  z-index: 2;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1px solid var(--moss-card-border, rgba(255, 255, 255, 0.14));
  padding: 0;
  color: var(--moss-dock-text, #2b241f);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  background: linear-gradient(
    150deg,
    rgba(255, 255, 255, 0.52) 0%,
    rgba(255, 255, 255, 0.22) 52%,
    rgba(255, 255, 255, 0.12) 100%
  );
  box-shadow:
    0 2px 8px rgba(0, 0, 0, 0.12),
    inset 0 1.2px 0 rgba(255, 255, 255, 0.78),
    inset 0 -1px 0 rgba(255, 255, 255, 0.22);
  transition: transform 0.16s cubic-bezier(0.3, 1.4, 0.4, 1), background 0.18s ease, box-shadow 0.18s ease;
}

[data-ui-theme="obsidian"] .moss-cd-circle {
  border-color: transparent;
  color: rgba(232, 240, 255, 0.86);
  background: linear-gradient(
    150deg,
    rgba(255, 255, 255, 0.16) 0%,
    rgba(130, 175, 235, 0.08) 46%,
    rgba(255, 255, 255, 0.04) 100%
  );
  box-shadow:
    0 3px 10px rgba(0, 0, 0, 0.34),
    inset 0 1.2px 0 rgba(255, 255, 255, 0.62),
    inset 0 -1px 0 rgba(255, 255, 255, 0.14),
    inset 1px 0 0 rgba(255, 255, 255, 0.24),
    inset -1px 0 0 rgba(255, 255, 255, 0.24);
}

/* Subtle diagonal glass-shard reflection across each circular ring */
.moss-cd-circle::before {
  content: "";
  position: absolute;
  inset: 1px;
  border-radius: 50%;
  pointer-events: none;
  background: linear-gradient(
    130deg,
    rgba(255, 255, 255, 0.34) 0%,
    rgba(255, 255, 255, 0.05) 42%,
    transparent 45%,
    rgba(255, 255, 255, 0.16) 78%,
    rgba(255, 255, 255, 0.24) 100%
  );
}

.moss-cd-circle:active {
  transform: scale(0.92);
}

.moss-cd-circle.is-on {
  color: var(--moss-accent, #ff6b6b);
  border-color: var(--moss-accent, #ff6b6b);
  background: var(--moss-accent-soft, rgba(255, 107, 107, 0.16));
  box-shadow:
    0 3px 12px var(--moss-accent-soft, rgba(255, 107, 107, 0.22)),
    inset 0 1.4px 0 rgba(255, 255, 255, 0.84);
}

[data-ui-theme="obsidian"] .moss-cd-circle.is-on {
  color: #ffffff;
  border-color: transparent;
  background: linear-gradient(
    150deg,
    rgba(134, 210, 255, 0.34) 0%,
    rgba(74, 148, 236, 0.22) 54%,
    rgba(124, 194, 255, 0.28) 100%
  );
  box-shadow:
    0 4px 14px rgba(56, 200, 255, 0.28),
    inset 0 1.4px 0 rgba(255, 255, 255, 0.84),
    inset 0 -1px 2px rgba(120, 215, 255, 0.34);
}

.moss-cd-badge {
  position: absolute;
  top: -2px;
  right: -2px;
  min-width: 14px;
  height: 14px;
  padding: 0 3.5px;
  border-radius: 999px;
  background: linear-gradient(135deg, #ff5b6c, #e12d45);
  color: #fff;
  font-size: 9px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--moss-sheet-bg, #fffaf3);
  box-shadow: 0 2px 6px rgba(255, 71, 87, 0.45);
}

/* Slim inline Center audio pill with cracked-glass ring & zero-rerender audio pulse */
.moss-cd-voice {
  position: relative;
  z-index: 2;
  height: 32px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid var(--moss-card-border, rgba(255, 255, 255, 0.14));
  color: var(--moss-dock-text, #2b241f);
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  cursor: pointer;
  overflow: hidden;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
  background: linear-gradient(
    160deg,
    rgba(255, 255, 255, 0.56) 0%,
    rgba(255, 255, 255, 0.24) 50%,
    rgba(255, 255, 255, 0.14) 100%
  );
  box-shadow:
    0 2px 10px rgba(0, 0, 0, 0.12),
    inset 0 1.4px 0 rgba(255, 255, 255, 0.82),
    inset 0 -1px 0 rgba(255, 255, 255, 0.24);
  transition: transform 0.16s cubic-bezier(0.3, 1.4, 0.4, 1), box-shadow 0.2s ease, background 0.2s ease;
}

[data-ui-theme="obsidian"] .moss-cd-voice {
  border-color: transparent;
  color: rgba(232, 240, 255, 0.88);
  background: linear-gradient(
    160deg,
    rgba(255, 255, 255, 0.16) 0%,
    rgba(120, 165, 225, 0.10) 50%,
    rgba(255, 255, 255, 0.06) 100%
  );
  box-shadow:
    0 4px 12px rgba(0, 0, 0, 0.36),
    inset 0 1.4px 0 rgba(255, 255, 255, 0.68),
    inset 0 -1px 0 rgba(255, 255, 255, 0.16),
    inset 1px 0 0 rgba(255, 255, 255, 0.26),
    inset -1px 0 0 rgba(255, 255, 255, 0.26);
}

.moss-cd-voice::before {
  content: "";
  position: absolute;
  inset: 1px;
  border-radius: 999px;
  pointer-events: none;
  background: linear-gradient(
    125deg,
    rgba(255, 255, 255, 0.32) 0%,
    rgba(255, 255, 255, 0.05) 38%,
    transparent 42%,
    rgba(120, 226, 255, 0.12) 68%,
    rgba(255, 255, 255, 0.24) 100%
  );
}

.moss-cd-voice:active {
  transform: scale(0.95);
}

.moss-cd-voice.is-live {
  color: var(--moss-dock-text, #2b241f);
  border-color: var(--moss-accent, #ff6b6b);
  background: var(--moss-accent-soft, rgba(255, 107, 107, 0.16));
  box-shadow:
    0 3px 14px var(--moss-accent-soft, rgba(255, 107, 107, 0.22)),
    inset 0 1.5px 0 rgba(255, 255, 255, 0.86);
}

[data-ui-theme="obsidian"] .moss-cd-voice.is-live {
  color: #f0fdff;
  border-color: transparent;
  background: linear-gradient(
    145deg,
    rgba(72, 222, 255, 0.28) 0%,
    rgba(116, 152, 245, 0.18) 52%,
    rgba(255, 92, 118, 0.24) 100%
  );
  box-shadow:
    0 4px 18px rgba(56, 232, 255, 0.24),
    inset 0 1.5px 0 rgba(255, 255, 255, 0.84),
    inset 0 -1px 2px rgba(120, 224, 255, 0.34),
    inset 1px 0 0 rgba(255, 255, 255, 0.32),
    inset -1px 0 0 rgba(255, 255, 255, 0.32);
}

.moss-cd-voice.is-speaking {
  color: #fff;
  border-color: transparent;
  background: linear-gradient(
    145deg,
    rgba(255, 174, 72, 0.88) 0%,
    rgba(255, 86, 112, 0.88) 100%
  );
  box-shadow:
    0 4px 16px rgba(255, 130, 92, 0.32),
    inset 0 1.5px 0 rgba(255, 240, 196, 0.86);
}

[data-ui-theme="obsidian"] .moss-cd-voice.is-speaking {
  background: linear-gradient(
    145deg,
    rgba(255, 198, 96, 0.28) 0%,
    rgba(255, 86, 112, 0.24) 100%
  );
}

.moss-cd-voice.is-ptt-hold {
  color: #ffffff;
  border-color: transparent;
  transform: scale(0.97);
  background: var(--moss-accent, #ff6b6b);
  box-shadow:
    0 5px 18px var(--moss-accent-soft, rgba(255, 107, 107, 0.38)),
    inset 0 1.5px 0 rgba(255, 255, 255, 0.9);
}

[data-ui-theme="obsidian"] .moss-cd-voice.is-ptt-hold {
  color: #ffffff;
  background: linear-gradient(
    145deg,
    rgba(56, 232, 255, 0.42) 0%,
    rgba(116, 152, 245, 0.32) 52%,
    rgba(255, 86, 118, 0.34) 100%
  );
  box-shadow:
    0 6px 22px rgba(56, 232, 255, 0.38),
    inset 0 1.5px 0 rgba(255, 255, 255, 0.92);
}

.moss-cd-voice.is-ptt-cancel {
  color: #ffe4e6;
  border-color: transparent;
  background: linear-gradient(
    145deg,
    rgba(244, 63, 94, 0.88) 0%,
    rgba(190, 24, 60, 0.88) 100%
  );
  box-shadow:
    0 4px 16px rgba(244, 63, 94, 0.36),
    inset 0 1.5px 0 rgba(255, 200, 210, 0.82);
}

.moss-cd-voice-meter {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  pointer-events: none;
  border: 1.5px solid var(--moss-accent, rgba(90, 238, 255, 0.78));
  opacity: 0;
  transform: scale(1);
  will-change: transform, opacity;
}

.moss-cd-guide-ring {
  outline: 2px solid var(--moss-accent, rgba(56, 232, 255, 0.82));
  outline-offset: 2px;
}
`;

function ensureDockStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = STYLE_ID;
  el.textContent = CRACKED_DOCK_CSS;
  document.head.appendChild(el);
}

export const LiquidBottomDock: React.FC<LiquidBottomDockProps> = ({
  alwaysOnVoice,
  voiceInputMode,
  isListening,
  isSpeaking,
  isPttHolding = false,
  pendingTaskCount,
  showTasks,
  showKeyboard,
  textDraft,
  petName,
  highlightSlot,
  onToggleTasks,
  onVoicePress,
  onPttStart,
  onPttEnd,
  onToggleKeyboard,
  onChangeText,
  onSubmitText,
  onPickImage,
}) => {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const meterRingRef = useRef<HTMLSpanElement | null>(null);
  const [bursting, setBursting] = useState(false);
  const burstTimerRef = useRef<number | null>(null);
  const pttStartYRef = useRef<number | null>(null);
  const pttPointerIdRef = useRef<number | null>(null);
  const [pttCancelIntent, setPttCancelIntent] = useState(false);
  const pttCancelRef = useRef(false);

  useEffect(() => {
    ensureDockStyles();
    return () => {
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    };
  }, []);

  // Zero-React-rerender live mic ring pulse via rAF (works for both Auto-VAD & PTT Hold)
  useEffect(() => {
    const activePulse =
      (voiceInputMode === 'ptt' && isPttHolding) ||
      (voiceInputMode === 'auto' && alwaysOnVoice && isListening && !isSpeaking);
    if (!activePulse) {
      if (meterRingRef.current) {
        meterRingRef.current.style.opacity = '0';
        meterRingRef.current.style.transform = 'scale(1)';
      }
      return;
    }
    let raf = 0;
    let alive = true;
    const loop = () => {
      if (!alive) return;
      const lvl = getLiveMicLevel();
      if (meterRingRef.current) {
        const op = Math.min(0.9, Math.max(0.2, lvl * 1.8));
        const sc = 1 + Math.min(0.06, lvl * 0.08);
        meterRingRef.current.style.opacity = op.toFixed(2);
        meterRingRef.current.style.transform = `scale(${sc.toFixed(3)})`;
      }
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => {
      alive = false;
      window.cancelAnimationFrame(raf);
    };
  }, [alwaysOnVoice, voiceInputMode, isListening, isSpeaking, isPttHolding]);

  const triggerBurst = (xPct: number) => {
    if (baseRef.current) {
      baseRef.current.style.setProperty('--mx', `${xPct}%`);
      baseRef.current.style.setProperty('--my', '25%');
    }
    setBursting(true);
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    burstTimerRef.current = window.setTimeout(() => setBursting(false), 320);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const px = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const py = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    el.style.setProperty('--mx', `${px.toFixed(1)}%`);
    el.style.setProperty('--my', `${py.toFixed(1)}%`);
  };

  const isPttMode = voiceInputMode === 'ptt';
  const voiceLabel = isSpeaking
    ? '点击打断'
    : isPttMode
      ? isPttHolding
        ? pttCancelIntent
          ? '松开取消'
          : '松开发送'
        : '按住说话'
      : alwaysOnVoice
        ? isListening
          ? '直接说话'
          : '准备收音'
        : '点我说话';

  const handlePttPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isPttMode) return;
    triggerBurst(50);
    if (isSpeaking) {
      onVoicePress();
      return;
    }
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    pttPointerIdRef.current = e.pointerId;
    pttStartYRef.current = e.clientY;
    pttCancelRef.current = false;
    setPttCancelIntent(false);
    onPttStart?.();
  };

  const handlePttPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isPttMode || pttPointerIdRef.current !== e.pointerId || pttStartYRef.current === null) {
      return;
    }
    const deltaY = pttStartYRef.current - e.clientY;
    const shouldCancel = deltaY > 48;
    if (shouldCancel !== pttCancelRef.current) {
      pttCancelRef.current = shouldCancel;
      setPttCancelIntent(shouldCancel);
    }
  };

  const finishPttPointer = (e: React.PointerEvent<HTMLButtonElement>, forceCancel: boolean) => {
    if (!isPttMode || pttPointerIdRef.current !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const cancelled = forceCancel || pttCancelRef.current;
    pttPointerIdRef.current = null;
    pttStartYRef.current = null;
    pttCancelRef.current = false;
    setPttCancelIntent(false);
    onPttEnd?.(cancelled);
  };

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onPickImage) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) return;
      const img = new Image();
      img.onload = () => {
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          onPickImage(canvas.toDataURL('image/jpeg', 0.82));
        } else {
          onPickImage(rawUrl);
        }
      };
      img.onerror = () => onPickImage(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="moss-cd-wrap">
      {showKeyboard && (
        <form className="moss-cd-input-form" onSubmit={onSubmitText}>
          {onPickImage && (
            <>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleImageFileChange}
              />
              <button
                type="button"
                className="moss-cd-send"
                style={{
                  background: 'rgba(255, 255, 255, 0.12)',
                  color: 'inherit',
                  boxShadow: 'none',
                }}
                onClick={() => imageInputRef.current?.click()}
                aria-label="拍照或选图识图搜索"
                title="AI 识图搜索"
              >
                <Camera size={15} strokeWidth={1.9} />
              </button>
            </>
          )}
          <input
            className="moss-cd-input"
            value={textDraft}
            onChange={(e) => onChangeText(e.target.value)}
            placeholder={`跟 ${petName} 说点什么，或点左侧拍照识图…`}
            autoFocus
          />
          <button type="submit" className="moss-cd-send" aria-label="发送">
            <SendHorizontal size={14} strokeWidth={2} />
          </button>
        </form>
      )}

      {/* Original compact 3-button dock shape with cracked/liquid glass on base & button rings */}
      <div
        ref={baseRef}
        className={`moss-cd-base ${bursting ? 'is-burst' : ''}`}
        onPointerMove={handlePointerMove}
        role="navigation"
        aria-label="底部快捷栏"
      >
        {/* Subtle cracked-glass crystalline prism facets inside the capsule base */}
        <svg
          className="moss-cd-shards"
          viewBox="0 0 260 52"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="mossShardGradA" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.22)" />
              <stop offset="50%" stopColor="rgba(140,218,255,0.06)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
            <linearGradient id="mossShardGradB" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.16)" />
              <stop offset="60%" stopColor="rgba(255,130,165,0.05)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
          </defs>
          <polygon points="0,0 74,0 52,52 0,52" fill="url(#mossShardGradA)" />
          <polygon points="88,0 162,0 138,52 70,52" fill="url(#mossShardGradB)" />
          <polygon points="184,0 260,0 260,52 204,52" fill="url(#mossShardGradA)" />
          <path
            d="M52 0 L74 26 L56 52 M126 0 L144 22 L120 52 M198 0 L182 28 L206 52 M32 24 L92 14 M156 36 L224 18"
            fill="none"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="0.7"
          />
        </svg>
        <div className="moss-cd-specular" aria-hidden="true" />

        {/* Left: 待办 circle */}
        <button
          type="button"
          className={`moss-cd-circle ${showTasks ? 'is-on' : ''} ${highlightSlot === 'tasks' ? 'moss-cd-guide-ring' : ''}`}
          onClick={() => {
            triggerBurst(18);
            onToggleTasks();
          }}
          aria-label="待办清单"
          title="待办清单"
        >
          <ListChecks size={15} strokeWidth={1.85} />
          {pendingTaskCount > 0 && (
            <span className="moss-cd-badge">{pendingTaskCount > 9 ? '9+' : pendingTaskCount}</span>
          )}
        </button>

        {/* Center: 音频 inline pill (supports both Auto-VAD tap and Push-To-Talk hold!) */}
        <button
          type="button"
          className={`moss-cd-voice ${!isPttMode && alwaysOnVoice ? 'is-live' : ''} ${isSpeaking ? 'is-speaking' : ''} ${isPttMode && isPttHolding ? (pttCancelIntent ? 'is-ptt-cancel' : 'is-ptt-hold') : ''} ${highlightSlot === 'voice' ? 'moss-cd-guide-ring' : ''}`}
          onClick={() => {
            if (isPttMode) return;
            triggerBurst(50);
            onVoicePress();
          }}
          onPointerDown={handlePttPointerDown}
          onPointerMove={handlePttPointerMove}
          onPointerUp={(e) => finishPttPointer(e, false)}
          onPointerCancel={(e) => finishPttPointer(e, true)}
          onContextMenu={(e) => {
            if (isPttMode) e.preventDefault();
          }}
          aria-label={voiceLabel}
          title={voiceLabel}
        >
          <span ref={meterRingRef} className="moss-cd-voice-meter" aria-hidden="true" />
          {isPttMode ? (
            <Hand size={13.5} strokeWidth={1.9} />
          ) : alwaysOnVoice ? (
            <Mic size={13.5} strokeWidth={1.9} />
          ) : (
            <MicOff size={13.5} strokeWidth={1.9} />
          )}
          <span>{voiceLabel}</span>
        </button>

        {/* Right: 输入框 circle */}
        <button
          type="button"
          className={`moss-cd-circle ${showKeyboard ? 'is-on' : ''} ${highlightSlot === 'input' ? 'moss-cd-guide-ring' : ''}`}
          onClick={() => {
            triggerBurst(82);
            onToggleKeyboard();
          }}
          aria-label="文字输入"
          title="文字输入"
        >
          <Keyboard size={15} strokeWidth={1.85} />
        </button>
      </div>
    </div>
  );
};

export default LiquidBottomDock;
