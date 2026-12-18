import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, X } from 'lucide-react';

export interface FocusTimerPillProps {
  active: boolean;
  label: string;
  totalSeconds: number;
  onComplete: (label: string) => void;
  onClose: () => void;
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const FocusTimerPill: React.FC<FocusTimerPillProps> = ({
  active,
  label,
  totalSeconds,
  onComplete,
  onClose,
}) => {
  const safeTotal = Math.max(1, Math.round(totalSeconds));
  const [remainingSeconds, setRemainingSeconds] = useState<number>(safeTotal);
  const [paused, setPaused] = useState<boolean>(false);

  const completedRef = useRef<boolean>(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const labelRef = useRef(label);
  labelRef.current = label;

  useEffect(() => {
    if (!active) {
      completedRef.current = false;
      setPaused(false);
      return;
    }
    completedRef.current = false;
    setPaused(false);
    setRemainingSeconds(Math.max(1, Math.round(totalSeconds)));
  }, [active, totalSeconds, label]);

  useEffect(() => {
    if (!active || paused || remainingSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active, paused, remainingSeconds <= 0]);

  useEffect(() => {
    if (active && remainingSeconds === 0 && !completedRef.current) {
      completedRef.current = true;
      onCompleteRef.current(labelRef.current);
    }
  }, [active, remainingSeconds]);

  if (!active) return null;

  const progress = Math.max(0, Math.min(1, remainingSeconds / safeTotal));
  const radius = 9.5;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);
  const ringColor = remainingSeconds === 0 ? '#30d158' : paused ? '#fcd34d' : '#67e8f9';

  return (
    <div
      style={{
        position: 'fixed',
        top: 'max(50px, calc(env(safe-area-inset-top) + 38px))',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 12,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        height: 36,
        padding: '0 8px 0 9px',
        borderRadius: 999,
        background: 'rgba(13, 16, 23, 0.78)',
        border: '0.5px solid rgba(255, 255, 255, 0.14)',
        boxShadow: '0 8px 26px rgba(0, 0, 0, 0.42), inset 0 0.5px 0 rgba(255, 255, 255, 0.10)',
        backdropFilter: 'blur(22px)',
        WebkitBackdropFilter: 'blur(22px)',
        maxWidth: 'calc(100vw - 28px)',
        pointerEvents: 'auto',
      }}
    >
      {/* Crisp SVG Circular Progress Ring */}
      <svg
        width={22}
        height={22}
        viewBox="0 0 24 24"
        style={{ flexShrink: 0, transform: 'rotate(-90deg)' }}
        aria-hidden="true"
      >
        <circle
          cx={12}
          cy={12}
          r={radius}
          fill="none"
          stroke="rgba(255, 255, 255, 0.12)"
          strokeWidth={2.2}
        />
        <circle
          cx={12}
          cy={12}
          r={radius}
          fill="none"
          stroke={ringColor}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 0.35s linear, stroke 0.2s ease' }}
        />
      </svg>

      {/* Monospace MM:SS Countdown */}
      <span
        style={{
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
          fontSize: 13,
          fontWeight: 600,
          letterSpacing: '0.02em',
          color: '#f8fafc',
          fontVariantNumeric: 'tabular-nums',
          flexShrink: 0,
        }}
      >
        {formatCountdown(remainingSeconds)}
      </span>

      {/* Label */}
      {label && (
        <>
          <span
            style={{
              width: 0.5,
              height: 12,
              background: 'rgba(255, 255, 255, 0.14)',
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 500,
              color: 'rgba(220, 228, 242, 0.78)',
              maxWidth: 118,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
        </>
      )}

      {/* Play / Pause Toggle */}
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        aria-label={paused ? '继续专注计时' : '暂停专注计时'}
        style={{
          width: 24,
          height: 24,
          borderRadius: '50%',
          border: '0.5px solid rgba(255, 255, 255, 0.12)',
          background: paused ? 'rgba(252, 211, 77, 0.14)' : 'rgba(255, 255, 255, 0.07)',
          color: paused ? '#fcd34d' : '#e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          padding: 0,
          flexShrink: 0,
        }}
      >
        {paused ? <Play size={11} strokeWidth={2} /> : <Pause size={11} strokeWidth={2} />}
      </button>

      {/* Close Button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="关闭专注计时"
        style={{
          width: 22,
          height: 22,
          borderRadius: '50%',
          border: 'none',
          background: 'transparent',
          color: 'rgba(203, 213, 225, 0.56)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          padding: 0,
          flexShrink: 0,
        }}
      >
        <X size={13} strokeWidth={1.85} />
      </button>
    </div>
  );
};
