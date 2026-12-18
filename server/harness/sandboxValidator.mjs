/**
 * Moss V2.0 HTML Sandbox & Interactive Card Static Security Validator (Section 6.1)
 *
 * Guarantees that AI-generated HTML/CSS/SVG/Canvas overlays or cards:
 * 1. Cannot exceed 48 KB.
 * 2. Cannot make outbound network calls (fetch/XHR/WebSocket/Beacon/external scripts/links/imgs).
 * 3. Cannot read storage, cookies, or break out of the sandbox iframe (window.top/parent.document).
 * 4. Cannot dynamically execute strings (eval / new Function / dynamic import / javascript:).
 */

const MAX_SANDBOX_BYTES = 48 * 1024;

const DANGEROUS_PATTERNS = [
  { id: 'fetch', regex: /\bfetch\s*\(/i, message: '禁止使用 fetch() 发起网络请求' },
  { id: 'xhr', regex: /\bXMLHttpRequest\b/i, message: '禁止使用 XMLHttpRequest' },
  { id: 'websocket', regex: /\bWebSocket\b/i, message: '禁止使用 WebSocket' },
  { id: 'eventsource', regex: /\bEventSource\b/i, message: '禁止使用 EventSource' },
  { id: 'sendbeacon', regex: /\bsendBeacon\s*\(/i, message: '禁止使用 navigator.sendBeacon' },
  { id: 'localStorage', regex: /\blocalStorage\b/i, message: '禁止访问 localStorage' },
  { id: 'sessionStorage', regex: /\bsessionStorage\b/i, message: '禁止访问 sessionStorage' },
  { id: 'indexedDB', regex: /\bindexedDB\b/i, message: '禁止访问 indexedDB' },
  { id: 'cookie', regex: /\bdocument\s*\.\s*cookie\b/i, message: '禁止访问 document.cookie' },
  { id: 'window_top', regex: /\bwindow\s*\.\s*top\b/i, message: '禁止访问 window.top' },
  { id: 'top_location', regex: /\btop\s*\.\s*(?:location|document)\b/i, message: '禁止访问 top.location/document' },
  {
    id: 'parent_location',
    regex: /\b(?:window\s*\.\s*)?parent\s*\.\s*location\b/i,
    message: '禁止访问 window.parent.location',
  },
  {
    id: 'parent_document',
    regex: /\b(?:window\s*\.\s*)?parent\s*\.\s*document\b/i,
    message: '禁止访问 parent.document',
  },
  { id: 'window_opener', regex: /\bwindow\s*\.\s*opener\b/i, message: '禁止访问 window.opener' },
  { id: 'eval', regex: /\beval\s*\(/i, message: '禁止使用 eval()' },
  { id: 'new_function', regex: /\bnew\s+Function\b/i, message: '禁止使用 new Function' },
  {
    id: 'function_ctor',
    regex: /(?:^|[^\w$.])Function\s*\(/,
    message: '禁止调用 Function() 构造器',
  },
  { id: 'dynamic_import', regex: /\bimport\s*\(/i, message: '禁止使用动态 import()' },
  { id: 'import_scripts', regex: /\bimportScripts\s*\(/i, message: '禁止使用 importScripts()' },
  { id: 'script_src', regex: /<script\b[^>]*\bsrc\s*=/i, message: '禁止加载外部 <script src=...>' },
  { id: 'iframe', regex: /<iframe\b/i, message: '禁止嵌套 <iframe>' },
  { id: 'object', regex: /<object\b/i, message: '禁止使用 <object>' },
  { id: 'embed', regex: /<embed\b/i, message: '禁止使用 <embed>' },
  { id: 'javascript_uri', regex: /javascript\s*:/i, message: '禁止使用 javascript: 伪协议' },
  {
    id: 'meta_refresh',
    regex: /<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh/i,
    message: '禁止使用 meta refresh 跳转',
  },
];

/**
 * Strips external stylesheet <link>, external <img src="http..."> (preserving data: URI),
 * and external CSS url(...) / @import references.
 */
export function stripExternalResources(html) {
  let out = String(html || '');

  // Strip external <link rel="stylesheet" href="http..."> or protocol-relative //
  out = out.replace(
    /<link\b[^>]*\bhref\s*=\s*["']\s*(?:https?:|\/\/)[^"']*["'][^>]*>/gi,
    '<!-- external link stripped -->'
  );

  // Strip external <img src="http..."> or // while keeping safe data:image/* URIs
  out = out.replace(
    /<img\b([^>]*?)\bsrc\s*=\s*(["'])\s*(?:https?:|\/\/)[^"']*\2([^>]*)>/gi,
    '<!-- external img stripped -->'
  );

  // Strip CSS @import url(...) referencing http(s) or //
  out = out.replace(/@import\s+(?:url\s*\(\s*)?["']?\s*(?:https?:|\/\/)[^;)]*["']?\s*\)?\s*;?/gi, '');

  // Strip CSS url(http...)
  out = out.replace(/url\(\s*["']?\s*(?:https?:|\/\/)[^)]*["']?\s*\)/gi, 'none');

  return out;
}

/**
 * Static security validator for AI-generated Avatar Sandbox HTML/CSS/SVG/Canvas.
 */
export function validateSandboxHtml(htmlCode) {
  const raw = String(htmlCode ?? '');
  const trimmed = raw.trim();
  const violations = [];

  if (!trimmed) {
    return {
      ok: false,
      violations: [{ id: 'empty', message: 'HTML 内容不能为空' }],
      sanitizedHtml: '',
      byteSize: 0,
    };
  }

  const byteSize = Buffer.byteLength(trimmed, 'utf8');
  if (byteSize > MAX_SANDBOX_BYTES) {
    violations.push({
      id: 'size_limit',
      message: `HTML 体积 (${byteSize} bytes) 超过安全上限 (${MAX_SANDBOX_BYTES} bytes / 48KB)`,
    });
  }

  for (const rule of DANGEROUS_PATTERNS) {
    if (rule.regex.test(trimmed)) {
      violations.push({ id: rule.id, message: rule.message });
    }
  }

  const sanitizedHtml = stripExternalResources(trimmed);

  return {
    ok: violations.length === 0,
    violations,
    sanitizedHtml,
    byteSize,
  };
}

function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const DARK_GLASS_BASE_CSS = `
:root {
  color-scheme: dark;
  --moss-bg: #0b0e17;
  --moss-card: rgba(20, 25, 38, 0.86);
  --moss-border: rgba(255, 255, 255, 0.10);
  --moss-text: #f3f6ff;
  --moss-muted: #98a2b8;
  --moss-accent: #ff4757;
  --moss-cyan: #22d3ee;
}
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body {
  margin: 0;
  padding: 0;
  background: radial-gradient(circle at top right, rgba(34,211,238,0.12), transparent 45%),
              radial-gradient(circle at bottom left, rgba(255,71,87,0.14), transparent 50%),
              var(--moss-bg);
  color: var(--moss-text);
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  line-height: 1.55;
  min-height: 100%;
}
body { padding: 14px; font-size: 14px; }
h1, h2, h3 { margin: 0 0 10px; font-weight: 700; letter-spacing: 0.01em; }
p { margin: 0 0 10px; color: var(--moss-text); }
a { color: var(--moss-cyan); text-decoration: none; }
table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 13px; }
th, td { padding: 8px 10px; border-bottom: 1px solid var(--moss-border); text-align: left; }
th { color: var(--moss-muted); font-weight: 600; }
.card, section, article {
  background: var(--moss-card);
  border: 1px solid var(--moss-border);
  border-radius: 14px;
  padding: 12px 14px;
  margin-bottom: 10px;
  backdrop-filter: blur(12px);
}
.badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  background: rgba(34,211,238,0.15);
  color: var(--moss-cyan);
  border: 1px solid rgba(34,211,238,0.3);
}
`;

/**
 * Sanitizes HTML for `render_interactive_card` and wraps it in a sleek dark-glass
 * mobile-friendly shell with zero external network leaks.
 */
export function sanitizeInteractiveCardHtml(html, title = 'Moss 交互卡片') {
  let cleaned = stripExternalResources(String(html || ''));

  // Remove external script tags, iframes, objects, embeds, meta refresh
  cleaned = cleaned
    .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
    .replace(/<iframe\b[^>]*>/gi, '')
    .replace(/<object\b[\s\S]*?<\/object>/gi, '')
    .replace(/<embed\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh[^>]*>/gi, '')
    .replace(/javascript\s*:/gi, 'void:');

  // Inspect inline <script> blocks: drop any block containing forbidden network/breakout/eval APIs
  cleaned = cleaned.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/gi, (full, body) => {
    for (const rule of DANGEROUS_PATTERNS) {
      if (rule.regex.test(body)) {
        return '<!-- unsafe script removed -->';
      }
    }
    return full;
  });

  // Enforce 48KB size cap gracefully
  if (Buffer.byteLength(cleaned, 'utf8') > MAX_SANDBOX_BYTES) {
    cleaned = cleaned.slice(0, 20_000);
  }

  const safeTitle = escapeHtmlText(title);
  if (/<html[\s>]/i.test(cleaned)) {
    // Inject base dark-glass style into existing <head> if missing
    if (/<head[\s>]/i.test(cleaned)) {
      return cleaned.replace(/<head([^>]*)>/i, `<head$1><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${DARK_GLASS_BASE_CSS}</style>`);
    }
    return cleaned;
  }

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <title>${safeTitle}</title>
  <style>${DARK_GLASS_BASE_CSS}</style>
</head>
<body>
${cleaned}
</body>
</html>`;
}
