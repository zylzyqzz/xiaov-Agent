import React, { useEffect } from 'react';
import {
  AlarmClock,
  ArrowDown,
  ArrowUpLeft,
  Check,
  ChevronRight,
  Mic,
  Newspaper,
  Sparkles,
  X,
} from 'lucide-react';

export interface GuidedIntroOverlayProps {
  visible: boolean;
  step: 0 | 1 | 2;
  petName: string;
  onStepChange: (next: 0 | 1 | 2) => void;
  onTryPrompt: (prompt: string) => void;
  onDismiss: () => void;
}

interface TryChipItem {
  id: string;
  label: string;
  prompt: string;
  Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}

const TRY_CHIPS: readonly TryChipItem[] = [
  {
    id: 'news',
    label: '查今天热点新闻',
    prompt: '帮我找今天 AI 圈热点新闻并弹出来看',
    Icon: Newspaper,
  },
  {
    id: 'alarm',
    label: '明早 8:30 设闹钟',
    prompt: '明天早上八点半设个闹钟叫我起床',
    Icon: AlarmClock,
  },
  {
    id: 'skills',
    label: '看看你能干啥',
    prompt: '介绍一下你现在都能帮我做什么，怎么陪你升级进化',
    Icon: Sparkles,
  },
] as const;

const AUTO_ADVANCE_MS = 6500;
const STYLE_ID = 'moss-guided-intro-styles';

const GUIDE_STYLES = `
.moss-guide-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 18;
  overflow: hidden;
}

/* Step 0 non-blocking halo around the top-left mini capsule */
.moss-guide-capsule-halo {
  position: absolute;
  top: max(9px, calc(env(safe-area-inset-top, 0px) - 3px));
  left: 11px;
  width: 142px;
  height: 34px;
  border-radius: 999px;
  border: 1.5px solid rgba(94, 238, 255, 0.85);
  box-shadow:
    0 0 18px rgba(56, 232, 255, 0.42),
    inset 0 0 10px rgba(56, 232, 255, 0.18);
  pointer-events: none;
  animation: mossGuidePulse 1.65s ease-in-out infinite;
}

@keyframes mossGuidePulse {
  0%, 100% {
    opacity: 0.95;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(1.04);
  }
}

/* Guided translucent step pill tucked cleanly below top-left capsule */
.moss-guide-pill-wrap {
  position: absolute;
  top: max(50px, calc(env(safe-area-inset-top, 0px) + 46px));
  left: 14px;
  right: 14px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  pointer-events: none;
}

.moss-guide-pointer-up {
  margin-left: 16px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: #aef9ff;
  background: rgba(14, 24, 38, 0.78);
  border: 1px solid rgba(94, 238, 255, 0.42);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  animation: mossGuideBobUp 1.4s ease-in-out infinite;
}

@keyframes mossGuideBobUp {
  0%, 100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-3px);
  }
}

.moss-guide-pill {
  position: relative;
  width: 100%;
  max-width: 348px;
  padding: 11px 13px 10px;
  border-radius: 20px;
  pointer-events: auto;
  overflow: hidden;
  isolation: isolate;
  backdrop-filter: blur(22px) saturate(185%) brightness(0.95);
  -webkit-backdrop-filter: blur(22px) saturate(185%) brightness(0.95);
  background: linear-gradient(
    180deg,
    rgba(22, 29, 44, 0.84) 0%,
    rgba(11, 15, 24, 0.90) 100%
  );
  box-shadow:
    0 14px 32px -6px rgba(0, 0, 0, 0.72),
    inset 0 1px 0 rgba(255, 255, 255, 0.42),
    inset 0 -1px 0 rgba(255, 255, 255, 0.12),
    inset 1px 0 0 rgba(255, 255, 255, 0.16),
    inset -1px 0 0 rgba(255, 255, 255, 0.16);
  animation: mossGuideCardIn 0.28s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.moss-guide-pill::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    linear-gradient(125deg, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0) 30%),
    linear-gradient(245deg, rgba(94, 238, 255, 0.11) 0%, rgba(94, 238, 255, 0) 36%);
}

@keyframes mossGuideCardIn {
  from {
    opacity: 0;
    transform: translate3d(0, -6px, 0) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale(1);
  }
}

.moss-guide-head {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.moss-guide-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 700;
  color: #bcefff;
  letter-spacing: 0.02em;
}

.moss-guide-badge-step {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  color: #ffe49c;
  background: rgba(255, 214, 108, 0.14);
  border: 1px solid rgba(255, 214, 108, 0.32);
  font-variant-numeric: tabular-nums;
}

.moss-guide-skip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: none;
  background: rgba(255, 255, 255, 0.07);
  color: rgba(220, 230, 248, 0.78);
  font-size: 11px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 999px;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease;
}

.moss-guide-skip:active {
  transform: scale(0.95);
}

.moss-guide-copy {
  position: relative;
  z-index: 1;
  font-size: 13px;
  line-height: 1.48;
  color: rgba(244, 247, 255, 0.96);
  font-weight: 500;
  letter-spacing: 0.01em;
}

.moss-guide-foot {
  position: relative;
  z-index: 1;
  margin-top: 9px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.moss-guide-dots {
  display: flex;
  align-items: center;
  gap: 6px;
}

.moss-guide-dot {
  width: 6px;
  height: 6px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.24);
  cursor: pointer;
  transition: width 0.24s cubic-bezier(0.3, 1.4, 0.4, 1), background 0.2s ease;
}

.moss-guide-dot.is-active {
  width: 18px;
  background: linear-gradient(90deg, #5eeeff, #ffe08a);
}

.moss-guide-next {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: 1px solid rgba(128, 238, 255, 0.44);
  background: linear-gradient(
    180deg,
    rgba(94, 238, 255, 0.24) 0%,
    rgba(44, 152, 224, 0.20) 100%
  );
  color: #e8fdff;
  font-size: 11.5px;
  font-weight: 700;
  padding: 5px 11px;
  border-radius: 999px;
  cursor: pointer;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.48);
  transition: transform 0.16s ease, background 0.18s ease;
}

.moss-guide-next:active {
  transform: scale(0.95);
}

/* Auto-advance hairline progress bar at bottom of pill */
.moss-guide-progress-track {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: rgba(255, 255, 255, 0.08);
  pointer-events: none;
}

.moss-guide-progress-fill {
  height: 100%;
  width: 100%;
  transform-origin: left center;
  background: linear-gradient(90deg, rgba(94, 238, 255, 0.85), rgba(255, 224, 138, 0.9));
  animation: mossGuideAutoBar 6.5s linear forwards;
}

@keyframes mossGuideAutoBar {
  from {
    transform: scaleX(0);
  }
  to {
    transform: scaleX(1);
  }
}

/* Step 1 downward beacon hovering cleanly above the center liquid-glass audio orb */
.moss-guide-voice-beacon {
  position: absolute;
  left: 50%;
  bottom: calc(96px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 700;
  color: #fff3c9;
  background: linear-gradient(
    180deg,
    rgba(28, 34, 48, 0.88) 0%,
    rgba(13, 17, 26, 0.94) 100%
  );
  border: 1px solid rgba(255, 214, 108, 0.52);
  box-shadow:
    0 10px 24px rgba(0, 0, 0, 0.56),
    0 0 18px rgba(245, 182, 56, 0.28),
    inset 0 1px 0 rgba(255, 240, 192, 0.55);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  pointer-events: none;
  white-space: nowrap;
  animation: mossGuideBobDown 1.35s ease-in-out infinite;
}

@keyframes mossGuideBobDown {
  0%, 100% {
    transform: translate(-50%, 0);
  }
  50% {
    transform: translate(-50%, 4px);
  }
}

/* Step 2 starter try-it chips right above the subtitle pill */
.moss-guide-chips-dock {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: calc(144px + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
  animation: mossGuideChipsIn 0.28s cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes mossGuideChipsIn {
  from {
    opacity: 0;
    transform: translate3d(0, 10px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

.moss-guide-chips-caption {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: rgba(218, 232, 250, 0.78);
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.85);
}

.moss-guide-chips-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  max-width: 376px;
  pointer-events: auto;
}

.moss-guide-chip {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.20);
  background: linear-gradient(
    180deg,
    rgba(26, 34, 50, 0.88) 0%,
    rgba(12, 16, 26, 0.94) 100%
  );
  color: #f3f7ff;
  font-size: 12px;
  font-weight: 650;
  letter-spacing: 0.01em;
  cursor: pointer;
  overflow: hidden;
  backdrop-filter: blur(18px) saturate(180%);
  -webkit-backdrop-filter: blur(18px) saturate(180%);
  box-shadow:
    0 10px 22px rgba(0, 0, 0, 0.56),
    inset 0 1px 0 rgba(255, 255, 255, 0.44);
  transition: transform 0.16s cubic-bezier(0.3, 1.45, 0.4, 1), border-color 0.2s ease, box-shadow 0.2s ease;
}

.moss-guide-chip:hover {
  border-color: rgba(94, 238, 255, 0.56);
  box-shadow:
    0 10px 24px rgba(0, 0, 0, 0.60),
    0 0 14px rgba(56, 232, 255, 0.22),
    inset 0 1px 0 rgba(255, 255, 255, 0.56);
}

.moss-guide-chip:active {
  transform: scale(0.95);
}

.moss-guide-chip-ico {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #8cf2ff;
}
`;

function ensureGuideStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = GUIDE_STYLES;
  document.head.appendChild(style);
}

export const GuidedIntroOverlay: React.FC<GuidedIntroOverlayProps> = ({
  visible,
  step,
  petName,
  onStepChange,
  onTryPrompt,
  onDismiss,
}) => {
  useEffect(() => {
    ensureGuideStyles();
  }, []);

  // Gently auto-advance steps 0 -> 1 -> 2 in sync with Moss's spoken intro
  useEffect(() => {
    if (!visible) return;
    if (step >= 2) return;
    const timer = window.setTimeout(() => {
      onStepChange((step + 1) as 0 | 1 | 2);
    }, AUTO_ADVANCE_MS);
    return () => window.clearTimeout(timer);
  }, [visible, step, onStepChange]);

  if (!visible) {
    return null;
  }

  const stepMeta: Record<
    0 | 1 | 2,
    {
      title: string;
      copy: string;
      Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
    }
  > = {
    0: {
      title: `${petName} 成长中枢`,
      copy: '点左上角小胶囊，随时查看我的 5 阶段进化图鉴、动作和设置',
      Icon: ArrowUpLeft,
    },
    1: {
      title: '碎玻璃底栏导览',
      copy: '中间话筒支持直接开口说话，左边管待办、右边可打字',
      Icon: Mic,
    },
    2: {
      title: '立即试试我的本事',
      copy: `点下面任意一句，让 ${petName} 现在就帮你查资讯、设闹钟或展示绝活`,
      Icon: Sparkles,
    },
  };

  const current = stepMeta[step];
  const StepIcon = current.Icon;

  const handleNext = () => {
    if (step === 0) onStepChange(1);
    else if (step === 1) onStepChange(2);
    else onDismiss();
  };

  return (
    <div className="moss-guide-layer" aria-live="polite">
      {/* Step 0: non-blocking luminous highlight halo around top-left mini capsule */}
      {step === 0 && <div className="moss-guide-capsule-halo" aria-hidden="true" />}

      {/* Upper guided step pill — never blocks Moss's 3D body in center viewport */}
      <div className="moss-guide-pill-wrap">
        {step === 0 && (
          <div className="moss-guide-pointer-up" aria-hidden="true">
            <ArrowUpLeft size={12} strokeWidth={2.4} />
            <span>点这里</span>
          </div>
        )}

        <div key={step} className="moss-guide-pill" role="region" aria-label={current.title}>
          <div className="moss-guide-head">
            <span className="moss-guide-badge">
              <StepIcon size={13} strokeWidth={2.2} />
              <span>{current.title}</span>
              <span className="moss-guide-badge-step">{step + 1}/3</span>
            </span>

            <button
              type="button"
              className="moss-guide-skip"
              onClick={onDismiss}
              aria-label="跳过引导"
            >
              <span>跳过</span>
              <X size={11} strokeWidth={2.2} />
            </button>
          </div>

          <p className="moss-guide-copy">{current.copy}</p>

          <div className="moss-guide-foot">
            <div className="moss-guide-dots" role="tablist" aria-label="新手引导步骤">
              {([0, 1, 2] as const).map((idx) => (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={step === idx}
                  aria-label={`第 ${idx + 1} 步`}
                  className={`moss-guide-dot${step === idx ? ' is-active' : ''}`}
                  onClick={() => onStepChange(idx)}
                />
              ))}
            </div>

            <button type="button" className="moss-guide-next" onClick={handleNext}>
              {step < 2 ? (
                <>
                  <span>下一步</span>
                  <ChevronRight size={13} strokeWidth={2.4} />
                </>
              ) : (
                <>
                  <span>知道了</span>
                  <Check size={12} strokeWidth={2.5} />
                </>
              )}
            </button>
          </div>

          {step < 2 && (
            <div className="moss-guide-progress-track" aria-hidden="true">
              <div key={`bar-${step}`} className="moss-guide-progress-fill" />
            </div>
          )}
        </div>
      </div>

      {/* Step 1: non-blocking beacon pointing directly down to center audio orb */}
      {step === 1 && (
        <div className="moss-guide-voice-beacon" aria-hidden="true">
          <Mic size={12} strokeWidth={2.3} />
          <span>中间音频主控</span>
          <ArrowDown size={12} strokeWidth={2.4} />
        </div>
      )}

      {/* Step 2: 3 crisp monochrome-icon starter try-it chips right above subtitle */}
      {step === 2 && (
        <div className="moss-guide-chips-dock">
          <div className="moss-guide-chips-caption">轻点一句马上体验</div>
          <div className="moss-guide-chips-row">
            {TRY_CHIPS.map((chip) => {
              const ChipIcon = chip.Icon;
              return (
                <button
                  key={chip.id}
                  type="button"
                  className="moss-guide-chip"
                  onClick={() => {
                    onTryPrompt(chip.prompt);
                    onDismiss();
                  }}
                >
                  <span className="moss-guide-chip-ico" aria-hidden="true">
                    <ChipIcon size={14} strokeWidth={2.1} />
                  </span>
                  <span>{chip.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default GuidedIntroOverlay;
