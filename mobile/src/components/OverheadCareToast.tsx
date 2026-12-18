import React, { useEffect } from 'react';
import { Flame, Heart, Sparkles, Utensils } from 'lucide-react';
import type { CareInteractionType } from '../core/evolutionTypes';

export interface OverheadToastItem {
  id: number;
  type: CareInteractionType | 'achievement';
  primary: string;
  secondary?: string;
}

export interface OverheadCareToastProps {
  item: OverheadToastItem | null;
}

const STYLE_ID = 'moss-overhead-care-toast-css';

const TOAST_CSS = `
@keyframes mossFloatOverhead {
  0% {
    opacity: 0;
    transform: translate3d(-50%, 14px, 0) scale(0.88);
  }
  16% {
    opacity: 1;
    transform: translate3d(-50%, 0px, 0) scale(1.02);
  }
  78% {
    opacity: 1;
    transform: translate3d(-50%, -10px, 0) scale(1);
  }
  100% {
    opacity: 0;
    transform: translate3d(-50%, -22px, 0) scale(0.96);
  }
}

.moss-overhead-toast {
  position: absolute;
  top: max(15.5%, calc(env(safe-area-inset-top, 0px) + 64px));
  left: 50%;
  z-index: 16;
  pointer-events: none;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 13px;
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(24, 30, 44, 0.84) 0%, rgba(12, 16, 26, 0.90) 100%);
  backdrop-filter: blur(12px) saturate(165%);
  -webkit-backdrop-filter: blur(12px) saturate(165%);
  border: 0.5px solid rgba(255, 255, 255, 0.24);
  box-shadow:
    0 10px 26px rgba(0, 0, 0, 0.45),
    inset 0 1px 0 rgba(255, 255, 255, 0.48);
  white-space: nowrap;
  animation: mossFloatOverhead 2.15s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.moss-overhead-primary {
  font-size: 12.5px;
  font-weight: 700;
  color: #f8fafc;
  letter-spacing: 0.01em;
}

.moss-overhead-secondary {
  font-size: 11px;
  font-weight: 600;
  color: rgba(165, 243, 252, 0.88);
}
`;

export const OverheadCareToast: React.FC<OverheadCareToastProps> = ({ item }) => {
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = TOAST_CSS;
    document.head.appendChild(style);
  }, []);

  if (!item) return null;

  const iconEl =
    item.type === 'pet' ? (
      <Heart size={13} strokeWidth={2.2} color="#fb7185" fill="#fb7185" />
    ) : item.type === 'feed' ? (
      <Utensils size={13} strokeWidth={2.2} color="#fcd34d" />
    ) : item.type === 'checkin' ? (
      <Flame size={13} strokeWidth={2.2} color="#38e8ff" />
    ) : (
      <Sparkles size={13} strokeWidth={2.2} color="#c084fc" />
    );

  return (
    <div key={item.id} className="moss-overhead-toast" role="status" aria-live="polite">
      {iconEl}
      <span className="moss-overhead-primary">{item.primary}</span>
      {item.secondary && <span className="moss-overhead-secondary">{item.secondary}</span>}
    </div>
  );
};

export default OverheadCareToast;
