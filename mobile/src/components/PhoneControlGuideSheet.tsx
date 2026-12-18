import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import {
  getPhoneControlStatus,
  openAccessibilitySettings,
  openAppDetailsSettings,
  type PhoneControlStatus,
} from '../core/phoneControlBridge';

export type PhoneAuthPreset = 'conservative' | 'smart' | 'autonomous';

export interface PhoneControlGuideSheetProps {
  open: boolean;
  onClose: () => void;
  authPreset: PhoneAuthPreset;
  onChangeAuthPreset: (p: PhoneAuthPreset) => void;
  onStatusChanged?: (enabled: boolean) => void;
}

const AUTH_PRESET_ITEMS: Array<{
  id: PhoneAuthPreset;
  title: string;
  badge?: string;
  desc: string;
}> = [
  {
    id: 'conservative',
    title: '保守模式',
    desc: '每次点击与输入前都会先向主人请示确认',
  },
  {
    id: 'smart',
    title: '智能托管',
    badge: '推荐',
    desc: '浏览、搜索、比价自动完成，下单发消息前请示主人',
  },
  {
    id: 'autonomous',
    title: '全托管',
    desc: '除安全红线外全程自动代劳，随时可喊「停」接管',
  },
];

export const PhoneControlGuideSheet: React.FC<PhoneControlGuideSheetProps> = ({
  open,
  onClose,
  authPreset,
  onChangeAuthPreset,
  onStatusChanged,
}) => {
  const [status, setStatus] = useState<PhoneControlStatus>({
    enabled: false,
    serviceConnected: false,
    overlayPermission: false,
    emergencyStopped: false,
  });
  const [checking, setChecking] = useState(false);
  const [actionHint, setActionHint] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    setChecking(true);
    try {
      const next = await getPhoneControlStatus();
      setStatus(next);
      onStatusChanged?.(next.enabled);
    } finally {
      setChecking(false);
    }
  }, [onStatusChanged]);

  useEffect(() => {
    if (!open) return;
    void refreshStatus();

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void refreshStatus();
      }
    };
    const handleFocus = () => {
      void refreshStatus();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleFocus);
    }

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleFocus);
      }
    };
  }, [open, refreshStatus]);

  if (!open) return null;

  const handleOpenAppDetails = async () => {
    setActionHint(null);
    const res = await openAppDetailsSettings();
    if (!res.ok && res.error) {
      setActionHint(res.error);
    }
  };

  const handleOpenAccessibility = async () => {
    setActionHint(null);
    const res = await openAccessibilitySettings();
    if (!res.ok && res.error) {
      setActionHint(res.error);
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
        {/* Sheet Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginBottom: 14,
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
                flexShrink: 0,
              }}
            >
              <Smartphone size={18} />
            </div>
            <div>
              <h3
                style={{
                  fontSize: 16,
                  fontWeight: 700,
                  margin: 0,
                  color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                }}
              >
                解锁小V 手机手脚
              </h3>
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                }}
              >
                3 步开启无障碍服务，让小V 帮你操作 App
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭手机控制向导"
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.11))',
              border: '0.5px solid var(--moss-btn-border, var(--moss-border, rgba(165, 128, 92, 0.22)))',
              color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={17} />
          </button>
        </div>

        {/* Live Status Banner */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '11px 13px',
            borderRadius: 16,
            marginBottom: 14,
            background: status.enabled
              ? 'rgba(16, 185, 129, 0.13)'
              : 'var(--moss-accent-soft, rgba(255, 107, 107, 0.12))',
            border: status.enabled
              ? '1px solid rgba(16, 185, 129, 0.34)'
              : '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.2)))',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
            {status.enabled ? (
              <CheckCircle2 size={19} style={{ color: '#10b981', flexShrink: 0 }} />
            ) : (
              <Sparkles size={18} style={{ color: 'var(--moss-accent, #ff6b6b)', flexShrink: 0 }} />
            )}
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 13.5,
                  fontWeight: 700,
                  color: status.enabled
                    ? '#10b981'
                    : 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                }}
              >
                {status.enabled ? '已解锁手脚 · 就绪' : '未开启 · 点下面 30 秒搞定'}
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  marginTop: 2,
                  color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                }}
              >
                {status.enabled
                  ? '小V 现在可以帮你打开应用、识别屏幕并完成跑腿任务'
                  : status.webFallback
                    ? '当前在网页端预览，安装 Android 版小V 后即可一键开启'
                    : '去系统设置打开开关后，切回小V 会自动检测生效'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void refreshStatus()}
            disabled={checking}
            aria-label="刷新权限状态"
            style={{
              width: 30,
              height: 30,
              borderRadius: 10,
              border: '0.5px solid var(--moss-btn-border, rgba(165, 128, 92, 0.22))',
              background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.1))',
              color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: checking ? 'wait' : 'pointer',
              flexShrink: 0,
            }}
          >
            <RefreshCw
              size={14}
              style={checking ? { animation: 'spin 1s linear infinite' } : undefined}
            />
          </button>
        </div>

        {/* 3 Crystal-Clear Steps */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 9,
            marginBottom: 14,
          }}
        >
          {/* Step 1 */}
          <div
            style={{
              padding: '11px 12px',
              borderRadius: 15,
              background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.08))',
              border: '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.16)))',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
              <span
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 999,
                  background: 'var(--moss-accent-soft, rgba(255, 107, 107, 0.16))',
                  color: 'var(--moss-accent, #ff6b6b)',
                  fontSize: 12,
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: 1,
                }}
              >
                1
              </span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 3 }}>
                  若系统提示「受限制的设置」（Android 13+ 侧载常见）
                </div>
                <div
                  style={{
                    fontSize: 12,
                    lineHeight: 1.45,
                    color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                    marginBottom: 8,
                  }}
                >
                  点下面直达应用详情 → 点击右上角「⋮」三点 → 选择「允许受限制的设置」。
                </div>
                <button
                  type="button"
                  onClick={() => void handleOpenAppDetails()}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 12px',
                    borderRadius: 10,
                    border: '1px solid var(--moss-btn-border, rgba(165, 128, 92, 0.24))',
                    background: 'var(--moss-btn-bg, rgba(165, 128, 92, 0.12))',
                    color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <Wrench size={13} />
                  <span>直达应用详情</span>
                  <ExternalLink size={12} />
                </button>
              </div>
            </div>
          </div>

          {/* Step 2 */}
          <div
            style={{
              padding: '11px 12px',
              borderRadius: 15,
              background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.08))',
              border: '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.16)))',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
              <span
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 999,
                  background: 'var(--moss-accent, #ff6b6b)',
                  color: '#ffffff',
                  fontSize: 12,
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: 1,
                }}
              >
                2
              </span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 3 }}>
                  开启「小V 手机助手」无障碍开关
                </div>
                <div
                  style={{
                    fontSize: 12,
                    lineHeight: 1.45,
                    color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                    marginBottom: 8,
                  }}
                >
                  点下面直达系统无障碍列表 → 在「已下载的应用」中找到「小V 手机助手」并打开开关。
                </div>
                <button
                  type="button"
                  onClick={() => void handleOpenAccessibility()}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '8px 14px',
                    borderRadius: 11,
                    border: 'none',
                    background: 'var(--moss-accent, #ff6b6b)',
                    color: '#ffffff',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 6px 16px rgba(255, 107, 107, 0.25)',
                  }}
                >
                  <span>直达无障碍设置</span>
                  <ExternalLink size={13} />
                </button>
              </div>
            </div>
          </div>

          {/* Step 3 */}
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 15,
              background: 'var(--moss-card-bg, rgba(165, 128, 92, 0.08))',
              border: '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.16)))',
              display: 'flex',
              alignItems: 'center',
              gap: 9,
            }}
          >
            <span
              style={{
                width: 22,
                height: 22,
                borderRadius: 999,
                background: status.enabled
                  ? '#10b981'
                  : 'var(--moss-btn-bg, rgba(165, 128, 92, 0.16))',
                color: status.enabled
                  ? '#ffffff'
                  : 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                fontSize: 12,
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              3
            </span>
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              切回小V 自动生效！
              <span
                style={{
                  marginLeft: 6,
                  fontSize: 12,
                  fontWeight: 400,
                  color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                }}
              >
                {status.enabled ? '已完成校验，可以开始指挥啦' : '无需重启 App'}
              </span>
            </div>
          </div>
        </div>

        {actionHint && (
          <div
            style={{
              marginBottom: 12,
              padding: '8px 11px',
              borderRadius: 11,
              fontSize: 12,
              background: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.28)',
              color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
            }}
          >
            {actionHint}
          </div>
        )}

        {/* 3-Tier Authorization Selector */}
        <div style={{ marginBottom: 14 }}>
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              marginBottom: 8,
              color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.76))',
            }}
          >
            托管权限档位
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr',
              gap: 7,
            }}
          >
            {AUTH_PRESET_ITEMS.map((item) => {
              const selected = authPreset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeAuthPreset(item.id)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: 14,
                    border: selected
                      ? '1.5px solid var(--moss-accent, #ff6b6b)'
                      : '1px solid var(--moss-card-border, var(--moss-border, rgba(165, 128, 92, 0.16)))',
                    background: selected
                      ? 'var(--moss-accent-soft, rgba(255, 107, 107, 0.14))'
                      : 'var(--moss-card-bg, rgba(165, 128, 92, 0.06))',
                    color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>{item.title}</span>
                      {item.badge && (
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: 999,
                            background: 'var(--moss-accent, #ff6b6b)',
                            color: '#ffffff',
                          }}
                        >
                          {item.badge}
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        marginTop: 2,
                        color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.72))',
                      }}
                    >
                      {item.desc}
                    </div>
                  </div>
                  <span
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: '50%',
                      border: selected
                        ? '5px solid var(--moss-accent, #ff6b6b)'
                        : '1.5px solid var(--moss-text-muted, rgba(43, 36, 31, 0.4))',
                      flexShrink: 0,
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Prominent Redline Safety Promise Box */}
        <div
          style={{
            padding: '12px 13px',
            borderRadius: 15,
            background: 'rgba(16, 185, 129, 0.1)',
            border: '1px solid rgba(16, 185, 129, 0.3)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
          }}
        >
          <ShieldCheck
            size={20}
            style={{ color: '#10b981', flexShrink: 0, marginTop: 1 }}
          />
          <div>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: '#10b981',
                marginBottom: 3,
              }}
            >
              底层安全红线承诺
            </div>
            <div
              style={{
                fontSize: 12,
                lineHeight: 1.5,
                color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
              }}
            >
              支付密码、转账确认、短信验证码、注销删除底层硬拦截，绝不自动点；执行中随时点击悬浮球红色停止键或喊一声「停」，毫秒级归还控制权。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PhoneControlGuideSheet;
