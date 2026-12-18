import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  ExternalLink,
  Globe,
  Maximize2,
  Minimize2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  getStageSpec,
  type EvolutionStageLevel,
  type SearchSummaryCard,
} from '../core/evolutionTypes';

export interface FloatingStageSheetProps {
  visible: boolean;
  mode: 'card' | 'browser_fallback';
  title: string;
  html?: string;
  url?: string;
  summaryCards?: SearchSummaryCard[];
  stageLevel: EvolutionStageLevel;
  petName: string;
  onClose: () => void;
  onAskMoss: (context: { title: string; url?: string; text: string }) => void;
}

type EnrichedSummaryCard = SearchSummaryCard & {
  publishedAt?: string | null;
  score?: number;
};

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeHostname(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '');
  } catch {
    return rawUrl;
  }
}

function formatRelativeTime(isoDate?: string | null): string {
  if (!isoDate) return '';
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return '';
  const diffMs = Date.now() - ts;
  if (diffMs < 0) return '刚刚';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 2) return '刚刚';
  if (mins < 60) return `${mins}分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days === 1) return '昨天';
  if (days < 7) return `${days}天前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function buildCardSrcDoc(html: string): string {
  const trimmed = (html || '').trim();
  if (/<!doctype|<html/i.test(trimmed)) {
    return trimmed;
  }
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 16px;
    background: #0a0d14;
    color: #f2f6ff;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Microsoft YaHei", sans-serif;
    line-height: 1.58;
    -webkit-font-smoothing: antialiased;
  }
  a { color: #86c6ff; }
</style>
</head>
<body>${trimmed}</body>
</html>`;
}

const SHEET_LOCAL_STYLES = `
@keyframes mossLgPulse {
  0%, 100% { transform: scale(1); opacity: 0.92; }
  50% { transform: scale(1.22); opacity: 1; }
}
.moss-lg-icon-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.20);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.05) 100%);
  color: rgba(238, 244, 255, 0.92);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  text-decoration: none;
  flex-shrink: 0;
  box-shadow:
    0 4px 12px rgba(0, 0, 0, 0.34),
    inset 0 1px 0 rgba(255, 255, 255, 0.44),
    inset 0 -1px 0 rgba(255, 255, 255, 0.08);
  transition: transform 0.16s cubic-bezier(0.3, 1.45, 0.4, 1), background 0.18s ease, border-color 0.18s ease;
  -webkit-tap-highlight-color: transparent;
}
.moss-lg-icon-btn:active {
  transform: scale(0.90);
  background: rgba(134, 198, 255, 0.22);
  border-color: rgba(255, 255, 255, 0.36);
}
.moss-lg-card {
  position: relative;
  border-radius: 16px;
  padding: 13px 14px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.075) 0%, rgba(255, 255, 255, 0.032) 100%);
  border: 1px solid rgba(255, 255, 255, 0.11);
  box-shadow:
    0 6px 20px rgba(0, 0, 0, 0.26),
    inset 0 1px 0 rgba(255, 255, 255, 0.24),
    inset 0 -1px 0 rgba(255, 255, 255, 0.05);
  cursor: pointer;
  overflow: hidden;
  transition: transform 0.18s cubic-bezier(0.3, 1.4, 0.4, 1), border-color 0.18s ease, background 0.18s ease;
  -webkit-tap-highlight-color: transparent;
}
.moss-lg-card:active {
  transform: scale(0.985);
}
.moss-lg-card.is-selected {
  background: linear-gradient(180deg, rgba(134, 198, 255, 0.17) 0%, rgba(74, 136, 232, 0.08) 100%);
  border-color: rgba(164, 214, 255, 0.42);
  box-shadow:
    0 8px 24px rgba(0, 0, 0, 0.34),
    inset 0 1.5px 0 rgba(255, 255, 255, 0.56),
    inset 0 -1px 2px rgba(130, 200, 255, 0.22);
}
.moss-lg-orb {
  transition: transform 0.18s cubic-bezier(0.3, 1.45, 0.4, 1), box-shadow 0.22s ease;
  -webkit-tap-highlight-color: transparent;
}
.moss-lg-orb:active {
  transform: scale(0.94);
}
`;

export const FloatingStageSheet: React.FC<FloatingStageSheetProps> = ({
  visible,
  mode,
  title,
  html,
  url,
  summaryCards,
  stageLevel,
  petName,
  onClose,
  onAskMoss,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [selectedUrl, setSelectedUrl] = useState<string | undefined>(url);
  const [showPreviewFrame, setShowPreviewFrame] = useState(false);

  useEffect(() => {
    if (visible) {
      setExpanded(false);
      setSelectedUrl(url);
      setShowPreviewFrame(false);
    }
  }, [visible, url, title, mode]);

  const stageSpec = getStageSpec(stageLevel);
  const cards = (summaryCards || []) as EnrichedSummaryCard[];
  const activeUrl = selectedUrl || url;
  const activeCard = useMemo(
    () => cards.find((c) => c.url === activeUrl) || cards[0],
    [cards, activeUrl]
  );
  const hostLabel = useMemo(() => safeHostname(activeUrl), [activeUrl]);
  const subtitleLabel = activeCard?.source || hostLabel || (mode === 'card' ? '交互液态卡片' : '实时精准检索');
  const cardDoc = useMemo(() => buildCardSrcDoc(html || ''), [html]);

  if (!visible) return null;

  const handleAskCompanion = () => {
    let extractedText = '';
    if (mode === 'card' && html) {
      extractedText = stripHtmlToPlainText(html);
    } else {
      const parts: string[] = [];
      if (title) parts.push(`标题：${title}`);
      if (activeUrl) parts.push(`链接：${activeUrl}`);
      if (cards.length > 0) {
        cards.forEach((card, idx) => {
          parts.push(
            `${idx + 1}. ${card.title}${card.source ? `（${card.source}）` : ''}：${card.snippet}`
          );
        });
      }
      extractedText = parts.join('\n');
    }
    onAskMoss({
      title,
      url: activeUrl,
      text: extractedText.slice(0, 4000),
    });
  };

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 28,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        background: 'rgba(4, 6, 12, 0.58)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        animation: 'fadeIn 0.2s ease',
      }}
      onClick={onClose}
    >
      <style>{SHEET_LOCAL_STYLES}</style>

      {/* Obsidian Cracked / Liquid Glass Sheet Shell */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: expanded ? '94%' : '70%',
          transition: 'height 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '24px 24px 0 0',
          isolation: 'isolate',
          backdropFilter: 'blur(28px) saturate(190%) brightness(0.92)',
          WebkitBackdropFilter: 'blur(28px) saturate(190%) brightness(0.92)',
          background:
            'linear-gradient(180deg, rgba(24, 30, 44, 0.92) 0%, rgba(12, 16, 26, 0.96) 36%, rgba(10, 13, 20, 0.97) 100%)',
          boxShadow:
            '0 -18px 54px -4px rgba(0, 0, 0, 0.84), 0 -4px 16px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.48), inset 1px 0 0 rgba(255, 255, 255, 0.16), inset -1px 0 0 rgba(255, 255, 255, 0.16)',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Liquid-Glass Header with Crystalline Facet Sheen */}
        <div
          style={{
            position: 'relative',
            flexShrink: 0,
            overflow: 'hidden',
            background:
              'linear-gradient(180deg, rgba(32, 41, 60, 0.72) 0%, rgba(16, 21, 34, 0.64) 100%)',
            borderBottom: '1px solid rgba(255, 255, 255, 0.11)',
          }}
        >
          {/* Crystalline cracked-glass diagonal prism facets + top specular glow */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              background:
                'radial-gradient(220px 72px at 50% 0%, rgba(255, 255, 255, 0.24), rgba(134, 198, 255, 0.08) 46%, rgba(255, 255, 255, 0) 76%), linear-gradient(124deg, rgba(255, 255, 255, 0.09) 0%, rgba(255, 255, 255, 0.0) 34%, rgba(155, 218, 255, 0.07) 48%, rgba(255, 255, 255, 0.0) 56%, rgba(255, 255, 255, 0.05) 78%, rgba(255, 255, 255, 0) 100%)',
            }}
          />

          {/* Centered Translucent Drag Handle */}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? '收起至半屏' : '展开至全屏'}
            style={{
              position: 'relative',
              zIndex: 2,
              width: '100%',
              padding: '10px 0 4px',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              justifyContent: 'center',
            }}
          >
            <span
              style={{
                width: 38,
                height: 4,
                borderRadius: 999,
                background:
                  'linear-gradient(90deg, rgba(255,255,255,0.22), rgba(255,255,255,0.58), rgba(255,255,255,0.22))',
                boxShadow: '0 1px 4px rgba(0, 0, 0, 0.45)',
              }}
            />
          </button>

          {/* Navigation Row */}
          <div
            style={{
              position: 'relative',
              zIndex: 2,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '4px 14px 12px',
            }}
          >
            {/* Leading Frosted Domain Emblem */}
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 12,
                background:
                  'linear-gradient(180deg, rgba(134, 198, 255, 0.24) 0%, rgba(74, 136, 232, 0.14) 100%)',
                border: '1px solid rgba(255, 255, 255, 0.24)',
                boxShadow:
                  '0 4px 12px rgba(0, 0, 0, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.58)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#d8f0ff',
                flexShrink: 0,
              }}
            >
              {mode === 'card' ? <Sparkles size={15} /> : <Globe size={15} />}
            </div>

            {/* Title & Source Subtitle */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: 14.5,
                  fontWeight: 700,
                  color: '#f5f8ff',
                  letterSpacing: '-0.01em',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  textShadow: '0 1px 4px rgba(0, 0, 0, 0.55)',
                }}
              >
                {title || '实时视窗'}
              </div>
              <div
                style={{
                  marginTop: 2,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: 'rgba(208, 224, 248, 0.66)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {subtitleLabel}
                </span>
                {mode === 'browser_fallback' && cards.length > 0 && (
                  <span style={{ opacity: 0.7, flexShrink: 0 }}>· {cards.length} 条精选</span>
                )}
              </div>
            </div>

            {/* Right Circular Frosted-Glass Action Buttons */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
              <button
                type="button"
                className="moss-lg-icon-btn"
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? '切换半屏' : '切换全屏'}
                title={expanded ? '半屏' : '全屏'}
              >
                {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>

              {activeUrl && (
                <a
                  href={activeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="moss-lg-icon-btn"
                  aria-label="在外部浏览器打开"
                  title="浏览器打开"
                  style={{ color: '#bfe4ff' }}
                >
                  <ExternalLink size={14} />
                </a>
              )}

              <button
                type="button"
                className="moss-lg-icon-btn"
                onClick={onClose}
                aria-label="关闭悬浮窗"
                title="关闭"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* Main Content Surface */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            position: 'relative',
            overflowY: mode === 'card' ? 'hidden' : 'auto',
            WebkitOverflowScrolling: 'touch',
            background:
              'radial-gradient(280px 180px at 85% 0%, rgba(92, 162, 255, 0.08), transparent 70%), rgba(9, 12, 19, 0.6)',
          }}
        >
          {mode === 'card' ? (
            <iframe
              title={title || 'Moss Interactive Card'}
              sandbox="allow-scripts"
              srcDoc={cardDoc}
              style={{
                width: '100%',
                height: '100%',
                border: 'none',
                display: 'block',
                background: '#0a0d14',
              }}
            />
          ) : (
            <div style={{ padding: '14px 14px 96px' }}>
              {/* Sleek Liquid-Glass Active Destination Bar */}
              {activeUrl && (
                <div
                  style={{
                    position: 'relative',
                    borderRadius: 18,
                    padding: '12px 13px',
                    marginBottom: 14,
                    background:
                      'linear-gradient(180deg, rgba(30, 42, 66, 0.66) 0%, rgba(16, 22, 36, 0.78) 100%)',
                    border: '1px solid rgba(164, 214, 255, 0.24)',
                    boxShadow:
                      '0 10px 26px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.42), inset 0 -1px 0 rgba(255, 255, 255, 0.08)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      marginBottom: 10,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      <Globe size={13} color="#9cd6ff" style={{ flexShrink: 0 }} />
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: 'rgba(232, 242, 255, 0.92)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {hostLabel || '网页直达'}
                      </span>
                    </div>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 600,
                        color: 'rgba(186, 220, 255, 0.76)',
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: 'rgba(255, 255, 255, 0.07)',
                        border: '1px solid rgba(255, 255, 255, 0.12)',
                        flexShrink: 0,
                      }}
                    >
                      真实直链
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 8 }}>
                    <a
                      href={activeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        flex: 1,
                        height: 36,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        padding: '0 12px',
                        borderRadius: 12,
                        background:
                          'linear-gradient(180deg, rgba(134, 198, 255, 0.36) 0%, rgba(74, 136, 232, 0.28) 100%)',
                        border: '1px solid rgba(190, 226, 255, 0.38)',
                        boxShadow:
                          '0 4px 14px rgba(0, 0, 0, 0.32), inset 0 1.5px 0 rgba(255, 255, 255, 0.72)',
                        color: '#ffffff',
                        fontSize: 12.5,
                        fontWeight: 700,
                        textDecoration: 'none',
                      }}
                    >
                      <ExternalLink size={13} />
                      <span>打开原文网页</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => setShowPreviewFrame((v) => !v)}
                      style={{
                        height: 36,
                        padding: '0 13px',
                        borderRadius: 12,
                        border: '1px solid rgba(255, 255, 255, 0.16)',
                        background: showPreviewFrame
                          ? 'rgba(255, 255, 255, 0.14)'
                          : 'rgba(255, 255, 255, 0.06)',
                        boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.28)',
                        color: '#e4eeff',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      {showPreviewFrame ? '收起预览' : '内嵌预览'}
                    </button>
                  </div>

                  {showPreviewFrame && (
                    <div
                      style={{
                        marginTop: 11,
                        borderRadius: 13,
                        overflow: 'hidden',
                        border: '1px solid rgba(255, 255, 255, 0.14)',
                        background: '#070a10',
                      }}
                    >
                      <iframe
                        title="Web Fallback Preview"
                        src={activeUrl}
                        sandbox="allow-scripts allow-popups"
                        referrerPolicy="no-referrer"
                        style={{
                          width: '100%',
                          height: expanded ? 430 : 250,
                          border: 'none',
                          display: 'block',
                          background: '#ffffff',
                        }}
                      />
                      <div
                        style={{
                          padding: '7px 10px',
                          fontSize: 10.5,
                          color: 'rgba(208, 222, 245, 0.62)',
                          background: 'rgba(12, 16, 26, 0.92)',
                        }}
                      >
                        部分站点限制浏览器内嵌，若页面空白可点上方「打开原文网页」。
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Crisp Inset Liquid-Glass Search / News Cards */}
              {cards.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0 2px',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: 'rgba(206, 222, 248, 0.56)',
                        letterSpacing: '0.06em',
                      }}
                    >
                      精准检索结果
                    </span>
                    <span
                      style={{
                        fontSize: 10.5,
                        color: 'rgba(186, 212, 248, 0.52)',
                      }}
                    >
                      点卡片切换 · 右上直达
                    </span>
                  </div>

                  {cards.map((card, idx) => {
                    const isSelected = activeUrl === card.url;
                    const relTime = formatRelativeTime(card.publishedAt);
                    const sourceLabel = card.source || safeHostname(card.url);

                    return (
                      <div
                        key={`${card.url}-${idx}`}
                        className={`moss-lg-card${isSelected ? ' is-selected' : ''}`}
                        onClick={() => setSelectedUrl(card.url)}
                      >
                        {/* Meta Row: Source Pill + Relative Time + Direct Open Chevron */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            marginBottom: 7,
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
                                fontSize: 10.5,
                                fontWeight: 600,
                                color: isSelected ? '#d6efff' : 'rgba(206, 226, 255, 0.84)',
                                padding: '2px 8px',
                                borderRadius: 999,
                                background: isSelected
                                  ? 'rgba(134, 198, 255, 0.24)'
                                  : 'rgba(255, 255, 255, 0.08)',
                                border: isSelected
                                  ? '1px solid rgba(164, 214, 255, 0.36)'
                                  : '1px solid rgba(255, 255, 255, 0.10)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                maxWidth: '62%',
                              }}
                            >
                              {sourceLabel}
                            </span>

                            {relTime && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 3,
                                  fontSize: 10.5,
                                  color: 'rgba(192, 210, 238, 0.58)',
                                  flexShrink: 0,
                                }}
                              >
                                <Clock size={10} />
                                {relTime}
                              </span>
                            )}
                          </div>

                          <a
                            href={card.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`打开 ${card.title}`}
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: '50%',
                              background: 'rgba(255, 255, 255, 0.08)',
                              border: '1px solid rgba(255, 255, 255, 0.16)',
                              boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.35)',
                              color: isSelected ? '#ffffff' : '#b8dcff',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              textDecoration: 'none',
                            }}
                          >
                            <ArrowUpRight size={13} />
                          </a>
                        </div>

                        {/* Bold 2-Line Clamped Title */}
                        <div
                          style={{
                            fontSize: 13.8,
                            fontWeight: 700,
                            color: '#f5f8ff',
                            lineHeight: 1.42,
                            marginBottom: card.snippet ? 6 : 0,
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {card.title}
                        </div>

                        {/* Muted 2-Line Clamped Summary */}
                        {card.snippet && (
                          <div
                            style={{
                              fontSize: 12,
                              color: 'rgba(210, 222, 242, 0.68)',
                              lineHeight: 1.52,
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                            }}
                          >
                            {card.snippet}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                !activeUrl && (
                  <div
                    style={{
                      padding: '40px 16px',
                      textAlign: 'center',
                      fontSize: 13,
                      color: 'rgba(208, 222, 245, 0.56)',
                    }}
                  >
                    暂无可展示内容
                  </div>
                )
              )}
            </div>
          )}
        </div>

        {/* Bottom-Right Floating Liquid-Glass Companion Orb ("问问 Moss") */}
        <button
          type="button"
          className="moss-lg-orb"
          onClick={handleAskCompanion}
          style={{
            position: 'absolute',
            right: 14,
            bottom: 'max(16px, env(safe-area-inset-bottom))',
            zIndex: 6,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            height: 44,
            padding: '0 15px 0 10px',
            borderRadius: 999,
            border: '1px solid rgba(255, 255, 255, 0.28)',
            backdropFilter: 'blur(24px) saturate(190%)',
            WebkitBackdropFilter: 'blur(24px) saturate(190%)',
            background:
              'linear-gradient(180deg, rgba(44, 62, 92, 0.88) 0%, rgba(16, 22, 36, 0.94) 58%, rgba(22, 30, 48, 0.92) 100%)',
            color: '#f8fbff',
            cursor: 'pointer',
            boxShadow:
              '0 12px 30px rgba(0, 0, 0, 0.64), 0 0 18px rgba(134, 198, 255, 0.24), inset 0 1.5px 0 rgba(255, 255, 255, 0.78), inset 0 -1px 3px rgba(130, 200, 255, 0.30)',
          }}
        >
          {/* Water-drop liquid lens icon pill */}
          <span
            style={{
              position: 'relative',
              width: 26,
              height: 26,
              borderRadius: '50%',
              background:
                'linear-gradient(180deg, rgba(255, 220, 128, 0.42) 0%, rgba(134, 198, 255, 0.32) 100%)',
              boxShadow:
                'inset 0 1.5px 0 rgba(255, 255, 255, 0.85), 0 0 10px rgba(134, 198, 255, 0.35)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
            }}
          >
            <Sparkles size={13} />
            <span
              style={{
                position: 'absolute',
                top: -1,
                right: -1,
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: stageSpec.accentColor || '#38e8ff',
                boxShadow: `0 0 8px ${stageSpec.accentColor || '#38e8ff'}`,
                animation: 'mossLgPulse 2s ease-in-out infinite',
              }}
            />
          </span>

          <span
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              letterSpacing: '0.01em',
              color: '#ffffff',
              textShadow: '0 1px 4px rgba(0, 0, 0, 0.6)',
              whiteSpace: 'nowrap',
            }}
          >
            问问 {petName || 'Moss'}
          </span>
        </button>
      </div>
    </div>
  );
};
