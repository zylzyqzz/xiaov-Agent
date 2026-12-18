import React from 'react';
import { ArrowDownToLine, X } from 'lucide-react';
import { CURRENT_APP_VERSION_CODE } from '../core/apiClient';
import type { AppVersionInfo } from '../core/evolutionTypes';

export interface UpdateBannerProps {
  remoteVersion: AppVersionInfo | null;
  currentVersionCode?: number;
  onUpdate: () => void;
  onDismiss: () => void;
}

function formatApkSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}

export const UpdateBanner: React.FC<UpdateBannerProps> = ({
  remoteVersion,
  currentVersionCode = CURRENT_APP_VERSION_CODE,
  onUpdate,
  onDismiss,
}) => {
  if (!remoteVersion || remoteVersion.versionCode <= currentVersionCode) {
    return null;
  }

  const changelogItems = Array.isArray(remoteVersion.changelog)
    ? remoteVersion.changelog.filter((line) => typeof line === 'string' && line.trim().length > 0).slice(0, 3)
    : [];
  const sizeLabel = formatApkSize(remoteVersion.apkSizeBytes);
  const isRecommended =
    typeof remoteVersion.minVersionCode === 'number' &&
    remoteVersion.minVersionCode > currentVersionCode;

  return (
    <div
      role="dialog"
      aria-label={`发现新版本 v${remoteVersion.versionName}`}
      style={{
        position: 'absolute',
        top: 'max(14px, calc(env(safe-area-inset-top) + 10px))',
        left: 14,
        right: 14,
        zIndex: 45,
        borderRadius: 16,
        background: 'rgba(13, 16, 23, 0.92)',
        border: '0.5px solid rgba(103, 232, 249, 0.24)',
        boxShadow: '0 14px 36px rgba(0, 0, 0, 0.56)',
        backdropFilter: 'blur(24px)',
        WebkitBackdropFilter: 'blur(24px)',
        padding: '12px 14px',
        color: '#f1f5f9',
        animation: 'fadeUp 0.2s ease',
      }}
    >
      {/* Top Row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: 8,
            background: 'rgba(103, 232, 249, 0.10)',
            border: '0.5px solid rgba(103, 232, 249, 0.18)',
            color: '#67e8f9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <ArrowDownToLine size={15} strokeWidth={1.75} />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexWrap: 'wrap',
            }}
          >
            <span
              style={{
                fontSize: 13.5,
                fontWeight: 600,
                color: '#f8fafc',
                letterSpacing: '-0.01em',
              }}
            >
              发现新版本 v{remoteVersion.versionName}
            </span>
            {isRecommended && (
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 600,
                  color: '#67e8f9',
                  background: 'rgba(103, 232, 249, 0.12)',
                  border: '0.5px solid rgba(103, 232, 249, 0.24)',
                  borderRadius: 999,
                  padding: '1px 6px',
                }}
              >
                建议升级
              </span>
            )}
          </div>
          {(sizeLabel || remoteVersion.releaseDate) && (
            <div
              style={{
                fontSize: 11,
                color: 'rgba(203, 213, 225, 0.52)',
                marginTop: 1,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {[remoteVersion.releaseDate, sizeLabel].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="关闭更新提示"
          style={{
            width: 26,
            height: 26,
            borderRadius: '50%',
            border: '0.5px solid rgba(255, 255, 255, 0.10)',
            background: 'rgba(255, 255, 255, 0.05)',
            color: 'rgba(203, 213, 225, 0.68)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <X size={13} strokeWidth={1.75} />
        </button>
      </div>

      {/* Changelog Bullets */}
      {changelogItems.length > 0 && (
        <div
          style={{
            marginTop: 9,
            paddingTop: 8,
            borderTop: '0.5px solid rgba(255, 255, 255, 0.07)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          {changelogItems.map((item, idx) => (
            <div
              key={`${idx}-${item}`}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 7,
                fontSize: 11.5,
                lineHeight: 1.4,
                color: 'rgba(226, 232, 240, 0.78)',
              }}
            >
              <span
                style={{
                  width: 4,
                  height: 4,
                  borderRadius: '50%',
                  background: '#67e8f9',
                  marginTop: 6,
                  flexShrink: 0,
                }}
              />
              <span style={{ flex: 1, minWidth: 0 }}>{item}</span>
            </div>
          ))}
        </div>
      )}

      {/* Action Buttons */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginTop: 11,
        }}
      >
        <button
          type="button"
          onClick={onUpdate}
          style={{
            flex: 1,
            height: 32,
            borderRadius: 10,
            border: 'none',
            background: '#f8fafc',
            color: '#0b0e14',
            fontSize: 12.5,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          立即更新
        </button>
        <button
          type="button"
          onClick={onDismiss}
          style={{
            height: 32,
            padding: '0 14px',
            borderRadius: 10,
            border: '0.5px solid rgba(255, 255, 255, 0.12)',
            background: 'rgba(255, 255, 255, 0.05)',
            color: 'rgba(226, 232, 240, 0.78)',
            fontSize: 12,
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          稍后
        </button>
      </div>
    </div>
  );
};
