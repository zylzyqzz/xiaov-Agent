import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getPlaybackProgress } from '../core/voiceEngine';
import {
  measureVisualUnits,
  splitIntoSubtitleLines,
  type SubtitleCue,
} from '../core/subtitleStepper';

export interface LiveSubtitleProps {
  text: string;
  interimText?: string;
  actionBadge?: string;
  isSpeaking?: boolean;
  isThinking?: boolean;
  thinkingStatus?: string;
  onFinished?: () => void;
}

const KEYFRAMES_STYLE_ID = 'moss-live-subtitle-keyframes-v2';

function ensureSubtitleKeyframes(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(KEYFRAMES_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = KEYFRAMES_STYLE_ID;
  style.textContent = `
@keyframes mossSubSlideIn {
  0% {
    opacity: 0;
    transform: translateY(6px);
  }
  100% {
    opacity: 1;
    transform: translateY(0);
  }
}
@keyframes mossSubPrevIn {
  0% {
    opacity: 0.92;
    transform: translateY(4px);
  }
  100% {
    opacity: 0.55;
    transform: translateY(0);
  }
}
@keyframes mossThinkDotBounce {
  0%, 80%, 100% {
    transform: translateY(0) scale(0.84);
    opacity: 0.42;
  }
  40% {
    transform: translateY(-3.5px) scale(1.12);
    opacity: 1;
  }
}
`;
  document.head.appendChild(style);
}

/**
 * Keeps only the trailing ~30 visual units of live voice recognition interim text
 * so the user always sees their latest spoken words inside a strict 2-line pill.
 */
function formatTrailingInterim(raw: string, maxUnits = 30): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (measureVisualUnits(cleaned) <= maxUnits) return cleaned;

  const chars = Array.from(cleaned);
  let acc = 0;
  let startIdx = chars.length;
  for (let i = chars.length - 1; i >= 0; i--) {
    const u = (chars[i].codePointAt(0) ?? 0) <= 0x7f ? 0.55 : 1.0;
    if (acc + u > maxUnits - 1) break;
    acc += u;
    startIdx = i;
  }
  return `…${chars.slice(startIdx).join('').trimStart()}`;
}

function findCueIndexForProgress(cues: SubtitleCue[], progress: number): number {
  if (cues.length <= 1) return 0;
  if (progress >= 1) return cues.length - 1;
  for (let i = 0; i < cues.length; i++) {
    if (progress < cues[i].endRatio) return i;
  }
  return cues.length - 1;
}

export const LiveSubtitle: React.FC<LiveSubtitleProps> = ({
  text,
  interimText,
  actionBadge,
  isSpeaking = false,
  isThinking = false,
  thinkingStatus,
  onFinished,
}) => {
  const trimmedInterim = (interimText || '').trim();
  const trimmedText = (text || '').trim();
  const showThinkingIndicator = Boolean(isThinking && !isSpeaking && !trimmedInterim);

  const cues = useMemo(() => splitIntoSubtitleLines(trimmedText, 16), [trimmedText]);

  const [cueState, setCueState] = useState<{ text: string; index: number }>({
    text: trimmedText,
    index: 0,
  });
  const [sessionId, setSessionId] = useState(0);

  const activeIndexRef = useRef(0);
  const manualFloorRef = useRef(0);
  const cueStartedAtRef = useRef(0);
  const wasAudioSyncedRef = useRef(false);
  const audioEndedAtRef = useRef<number | null>(null);
  const finishedCalledRef = useRef(false);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const isSpeakingRef = useRef(isSpeaking);
  isSpeakingRef.current = isSpeaking;

  useEffect(() => {
    ensureSubtitleKeyframes();
  }, []);

  // Reset stepper immediately to cue 0 whenever incoming agent text changes
  useEffect(() => {
    activeIndexRef.current = 0;
    manualFloorRef.current = 0;
    cueStartedAtRef.current = performance.now();
    wasAudioSyncedRef.current = false;
    audioEndedAtRef.current = null;
    finishedCalledRef.current = false;
    setCueState({ text: trimmedText, index: 0 });
    setSessionId((n) => n + 1);
    if (progressBarRef.current) {
      progressBarRef.current.style.transform = 'scaleX(0)';
    }
  }, [trimmedText]);

  // Smooth requestAnimationFrame loop: Qwen3-TTS audio-synced first, timer fallback otherwise
  useEffect(() => {
    if (trimmedInterim || showThinkingIndicator || cues.length === 0) return;

    let rafId = 0;
    let cancelled = false;

    const setBarProgress = (ratio: number) => {
      if (!progressBarRef.current) return;
      const clamped = Math.max(0, Math.min(1, ratio));
      progressBarRef.current.style.transform = `scaleX(${clamped.toFixed(4)})`;
    };

    const fireFinishedOnce = () => {
      if (finishedCalledRef.current) return;
      finishedCalledRef.current = true;
      onFinishedRef.current?.();
    };

    const tick = (now: number) => {
      if (cancelled) return;

      const pb = getPlaybackProgress();

      if (pb.active && pb.duration > 0) {
        wasAudioSyncedRef.current = true;
        audioEndedAtRef.current = null;

        // Audio-lead (+0.38s) + trailing-silence (-0.34s) compensation so lines flip crisply with speech
        const effectiveDuration = Math.max(0.45, pb.duration - 0.34);
        const syncedProgress = Math.max(
          0,
          Math.min(1, (pb.currentTime + 0.38) / effectiveDuration)
        );

        const audioIdx = findCueIndexForProgress(cues, syncedProgress);
        const nextIdx = Math.max(audioIdx, manualFloorRef.current);

        if (nextIdx !== activeIndexRef.current) {
          activeIndexRef.current = nextIdx;
          cueStartedAtRef.current = now;
          setCueState({ text: trimmedText, index: nextIdx });
        }

        const effectiveProgress =
          manualFloorRef.current > audioIdx
            ? Math.max(syncedProgress, cues[nextIdx].startRatio)
            : syncedProgress;
        setBarProgress(effectiveProgress);
      } else if (wasAudioSyncedRef.current) {
        // Real Qwen3-TTS audio just completed: settle on final line and notify once
        const lastIdx = cues.length - 1;
        if (activeIndexRef.current !== lastIdx) {
          activeIndexRef.current = lastIdx;
          setCueState({ text: trimmedText, index: lastIdx });
        }
        setBarProgress(1);

        if (audioEndedAtRef.current === null) {
          audioEndedAtRef.current = now;
        }
        if (!isSpeakingRef.current || now - audioEndedAtRef.current >= 450) {
          fireFinishedOnce();
          return;
        }
      } else {
        // Timer-based fallback (muted, Web Speech fallback, short toast, or pre-playback buffer)
        const idx = Math.min(activeIndexRef.current, cues.length - 1);
        const cue = cues[idx];
        const elapsed = Math.max(0, now - cueStartedAtRef.current);
        const cueFrac = Math.min(1, elapsed / Math.max(1, cue.durationMs));
        setBarProgress((idx + cueFrac) / cues.length);

        if (elapsed >= cue.durationMs) {
          if (idx < cues.length - 1) {
            const nextIdx = idx + 1;
            activeIndexRef.current = nextIdx;
            cueStartedAtRef.current = now;
            setCueState({ text: trimmedText, index: nextIdx });
          } else {
            setBarProgress(1);
            fireFinishedOnce();
            return;
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [cues, trimmedInterim, showThinkingIndicator, trimmedText]);

  const handleTapAdvance = useCallback(() => {
    if (cues.length <= 1) return;
    const cur = activeIndexRef.current;
    if (cur < cues.length - 1) {
      const next = cur + 1;
      activeIndexRef.current = next;
      manualFloorRef.current = next;
      cueStartedAtRef.current = performance.now();
      setCueState({ text: trimmedText, index: next });
    }
  }, [cues.length, trimmedText]);

  // Restrained, cute thinking indicator pill (3 bouncing dots + 1 tiny warm-yellow micro-status line)
  if (showThinkingIndicator) {
    const microStatus = (thinkingStatus || '').trim() || '正在整理思路…';
    return (
      <div className="subtitle-area">
        <div
          aria-live="polite"
          style={{
            display: 'inline-flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '3px',
            padding: '6px 14px',
            borderRadius: '14px',
            background: 'rgba(13, 16, 24, 0.72)',
            border: '1px solid rgba(252, 211, 77, 0.26)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            boxShadow: '0 6px 20px rgba(0, 0, 0, 0.28)',
            animation: 'mossSubSlideIn 0.2s cubic-bezier(0.22, 1, 0.36, 1) both',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              height: '12px',
            }}
            aria-hidden="true"
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                style={{
                  width: '5px',
                  height: '5px',
                  borderRadius: '50%',
                  background: '#fde68a',
                  boxShadow: '0 0 6px rgba(252, 211, 77, 0.55)',
                  display: 'inline-block',
                  animation: `mossThinkDotBounce 1.1s ease-in-out ${i * 0.16}s infinite`,
                }}
              />
            ))}
          </div>
          <div
            style={{
              maxWidth: '240px',
              fontSize: '10.5px',
              fontWeight: 500,
              lineHeight: 1.3,
              color: '#fcd34d',
              letterSpacing: '0.02em',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              textAlign: 'center',
            }}
          >
            {microStatus}
          </div>
        </div>
      </div>
    );
  }

  if (!trimmedInterim && cues.length === 0) {
    return null;
  }

  // Interim live voice recognition pill (strict 2-line clamp)
  if (trimmedInterim) {
    const displayInterim = formatTrailingInterim(trimmedInterim, 30);
    return (
      <div className="subtitle-area">
        <div
          style={{
            maxWidth: '92%',
            padding: '8px 14px',
            borderRadius: '16px',
            background: 'rgba(10, 14, 22, 0.68)',
            border: '1px solid rgba(56, 232, 255, 0.38)',
            backdropFilter: 'blur(16px)',
            WebkitBackdropFilter: 'blur(16px)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.34)',
            color: '#d6fbff',
            fontSize: '13.5px',
            lineHeight: 1.4,
            textAlign: 'center',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            wordBreak: 'break-word',
          }}
        >
          🎙 {displayInterim}
        </div>
      </div>
    );
  }

  // Snap immediately to cue 0 on text change without waiting a render frame
  const activeIndex = cueState.text === trimmedText ? cueState.index : 0;
  const safeIndex = Math.min(activeIndex, cues.length - 1);
  const prevCue = safeIndex > 0 ? cues[safeIndex - 1] : null;
  const activeCue = cues[safeIndex];
  const showProgressMeta = cues.length > 2;

  return (
    <div className="subtitle-area">
      {actionBadge && (
        <div
          className="action-pill"
          style={{
            maxWidth: '88%',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {actionBadge}
        </div>
      )}

      <div
        role={cues.length > 1 ? 'button' : undefined}
        tabIndex={cues.length > 1 ? 0 : undefined}
        onClick={handleTapAdvance}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleTapAdvance();
          }
        }}
        title={cues.length > 1 ? '轻点切换到下一行' : undefined}
        style={{
          pointerEvents: 'auto',
          maxWidth: '90%',
          padding: '7px 13px',
          borderRadius: '15px',
          background: 'rgba(10, 13, 20, 0.68)',
          border: '1px solid rgba(255, 255, 255, 0.11)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          boxShadow: '0 8px 22px rgba(0, 0, 0, 0.32)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          overflow: 'hidden',
          cursor: cues.length > 1 ? 'pointer' : 'default',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        {prevCue && (
          <div
            key={`prev-${sessionId}-${safeIndex}`}
            style={{
              maxWidth: '100%',
              fontSize: '12.5px',
              lineHeight: 1.35,
              color: 'rgba(244, 246, 251, 0.55)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              textAlign: 'center',
              marginBottom: '2px',
              animation: 'mossSubPrevIn 0.22s ease-out both',
            }}
          >
            {prevCue.text}
          </div>
        )}

        <div
          key={`cur-${sessionId}-${safeIndex}`}
          style={{
            maxWidth: '100%',
            fontSize: '14px',
            fontWeight: 500,
            lineHeight: 1.4,
            color: 'rgba(255, 255, 255, 0.98)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            textAlign: 'center',
            letterSpacing: '0.01em',
            animation: 'mossSubSlideIn 0.24s cubic-bezier(0.22, 1, 0.36, 1) both',
          }}
        >
          {activeCue.text}
        </div>

        {showProgressMeta && (
          <div
            style={{
              width: '100%',
              minWidth: '120px',
              marginTop: '5px',
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
            }}
          >
            <div
              style={{
                flex: 1,
                height: '2px',
                borderRadius: '999px',
                background: 'rgba(255, 255, 255, 0.12)',
                overflow: 'hidden',
              }}
            >
              <div
                ref={progressBarRef}
                style={{
                  width: '100%',
                  height: '100%',
                  transformOrigin: 'left center',
                  transform: 'scaleX(0)',
                  background:
                    'linear-gradient(90deg, rgba(56, 232, 255, 0.82), rgba(255, 255, 255, 0.9))',
                  willChange: 'transform',
                }}
              />
            </div>
            <span
              style={{
                fontSize: '10px',
                lineHeight: 1,
                color: 'rgba(216, 224, 240, 0.56)',
                fontVariantNumeric: 'tabular-nums',
                flexShrink: 0,
              }}
            >
              {safeIndex + 1}/{cues.length}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default LiveSubtitle;
