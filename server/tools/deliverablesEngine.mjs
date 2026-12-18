import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { tenantFilePath } from '../harness/tenantContext.mjs';

const MAX_DELIVERABLES_PER_TENANT = 60;

const FORMAT_SPECS = {
  csv: {
    canonical: 'csv',
    ext: '.csv',
    mimeType: 'text/csv; charset=utf-8',
    label: 'CSV 表格',
    icon: '📊',
    accent: '#34d399',
  },
  excel: {
    canonical: 'excel',
    ext: '.xls',
    mimeType: 'application/vnd.ms-excel; charset=utf-8',
    label: 'Excel 表格',
    icon: '📗',
    accent: '#34d399',
  },
  word: {
    canonical: 'word',
    ext: '.doc',
    mimeType: 'application/msword; charset=utf-8',
    label: 'Word 文档',
    icon: '📘',
    accent: '#38bdf8',
  },
  markdown: {
    canonical: 'markdown',
    ext: '.md',
    mimeType: 'text/markdown; charset=utf-8',
    label: 'Markdown 文档',
    icon: '📝',
    accent: '#a78bfa',
  },
  html: {
    canonical: 'html',
    ext: '.html',
    mimeType: 'text/html; charset=utf-8',
    label: '交互式报告',
    icon: '✨',
    accent: '#22d3ee',
  },
};

function getDeliverablesDir() {
  const dir = tenantFilePath('deliverables');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getIndexPath() {
  return tenantFilePath('deliverables-index.json');
}

function readIndex() {
  const indexPath = getIndexPath();
  try {
    if (!fs.existsSync(indexPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeIndex(list) {
  const indexPath = getIndexPath();
  fs.mkdirSync(path.dirname(indexPath), { recursive: true });
  fs.writeFileSync(indexPath, JSON.stringify(list.slice(0, MAX_DELIVERABLES_PER_TENANT), null, 2), 'utf8');
}

function normalizeFormat(raw) {
  const f = String(raw || 'word').trim().toLowerCase();
  if (f === 'csv') return FORMAT_SPECS.csv;
  if (f === 'excel' || f === 'xls' || f === 'xlsx' || f === 'sheet' || f === 'table') return FORMAT_SPECS.excel;
  if (f === 'word' || f === 'doc' || f === 'docx') return FORMAT_SPECS.word;
  if (f === 'markdown' || f === 'md') return FORMAT_SPECS.markdown;
  if (f === 'html' || f === 'report' || f === 'web') return FORMAT_SPECS.html;
  return FORMAT_SPECS.word;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeFilenameBase(title) {
  const clean = String(title || 'Moss交付文档')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean || 'Moss_Deliverable';
}

function formatByteSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatCnDate(ms = Date.now()) {
  const d = new Date(ms + 8 * 3600_000);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}-${mo}-${day} ${hh}:${mm}`;
}

/**
 * Extracts table headers & rows from explicit inputs or fallback markdown table / lines in content.
 */
function normalizeTableData(headers, rows, content = '') {
  let outHeaders = Array.isArray(headers) ? headers.map((h) => String(h ?? '').trim()) : [];
  let outRows = Array.isArray(rows)
    ? rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : [String(r ?? '')]))
    : [];

  if (outHeaders.length === 0 && outRows.length === 0 && content) {
    const lines = String(content)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    // Detect markdown pipe table
    const pipeLines = lines.filter((l) => l.includes('|'));
    if (pipeLines.length >= 2) {
      const splitPipe = (line) =>
        line
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const first = splitPipe(pipeLines[0]);
      const secondIsSep = /^[\s|:-]+$/.test(pipeLines[1]);
      outHeaders = first;
      const bodyLines = secondIsSep ? pipeLines.slice(2) : pipeLines.slice(1);
      outRows = bodyLines.map(splitPipe);
    } else if (lines.length > 0) {
      outHeaders = ['序号', '内容'];
      outRows = lines.map((line, i) => [String(i + 1), line]);
    }
  }

  if (outHeaders.length === 0 && outRows.length > 0) {
    outHeaders = outRows[0].map((_, idx) => `列 ${idx + 1}`);
  }

  return { headers: outHeaders, rows: outRows };
}

/**
 * Lightweight, safe Markdown-to-HTML renderer (headings, bold, italic, code, lists, tables, blockquotes).
 */
function renderMarkdownToHtml(mdText = '') {
  const lines = String(mdText || '').split(/\r?\n/);
  const html = [];
  let inUl = false;
  let inOl = false;
  let tableBuffer = [];

  const renderInline = (line) =>
    escapeHtml(line)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');

  const closeLists = () => {
    if (inUl) {
      html.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      html.push('</ol>');
      inOl = false;
    }
  };

  const flushTable = () => {
    if (tableBuffer.length === 0) return;
    const splitRow = (l) =>
      l
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
    const headerCells = splitRow(tableBuffer[0]);
    const hasSep = tableBuffer.length > 1 && /^[\s|:-]+$/.test(tableBuffer[1]);
    const bodyLines = hasSep ? tableBuffer.slice(2) : tableBuffer.slice(1);
    html.push('<table><thead><tr>');
    for (const h of headerCells) html.push(`<th>${renderInline(h)}</th>`);
    html.push('</tr></thead><tbody>');
    for (const rowLine of bodyLines) {
      const cells = splitRow(rowLine);
      html.push('<tr>');
      for (let i = 0; i < Math.max(headerCells.length, cells.length); i++) {
        html.push(`<td>${renderInline(cells[i] ?? '')}</td>`);
      }
      html.push('</tr>');
    }
    html.push('</tbody></table>');
    tableBuffer = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      closeLists();
      tableBuffer.push(trimmed);
      continue;
    }
    flushTable();

    if (!trimmed) {
      closeLists();
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeLists();
      const level = Math.min(4, hMatch[1].length);
      html.push(`<h${level}>${renderInline(hMatch[2])}</h${level}>`);
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      closeLists();
      html.push('<hr />');
      continue;
    }

    if (trimmed.startsWith('>')) {
      closeLists();
      html.push(`<blockquote>${renderInline(trimmed.replace(/^>\s*/, ''))}</blockquote>`);
      continue;
    }

    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (inOl) {
        html.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        html.push('<ul>');
        inUl = true;
      }
      html.push(`<li>${renderInline(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = trimmed.match(/^\d+[.)、]\s+(.+)$/);
    if (olMatch) {
      if (inUl) {
        html.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        html.push('<ol>');
        inOl = true;
      }
      html.push(`<li>${renderInline(olMatch[1])}</li>`);
      continue;
    }

    closeLists();
    html.push(`<p>${renderInline(trimmed)}</p>`);
  }

  flushTable();
  closeLists();
  return html.join('\n');
}

function buildCsvContent(headers, rows) {
  const escapeCell = (val) => {
    const s = String(val ?? '');
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const allRows = [];
  if (headers.length > 0) allRows.push(headers.map(escapeCell).join(','));
  for (const row of rows) {
    allRows.push(row.map(escapeCell).join(','));
  }
  return `\uFEFF${allRows.join('\r\n')}\r\n`;
}

function buildExcelHtmlContent({ title, summary, headers, rows, createdAt }) {
  const headerHtml = headers
    .map((h) => `<th>${escapeHtml(h)}</th>`)
    .join('');
  const bodyHtml = rows
    .map((row, rIdx) => {
      const cells = headers
        .map((_, cIdx) => {
          const val = row[cIdx] ?? '';
          const isNumeric = typeof val === 'number' || (/^-?\d+(?:\.\d+)?$/.test(String(val).trim()) && String(val).trim().length <= 12);
          return `<td class="${isNumeric ? 'num' : 'txt'}">${escapeHtml(val)}</td>`;
        })
        .join('');
      return `<tr class="${rIdx % 2 === 1 ? 'alt' : ''}">${cells}</tr>`;
    })
    .join('\n');

  const colSpan = Math.max(1, headers.length);
  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Type" content="application/vnd.ms-excel; charset=utf-8" />
  <title>${escapeHtml(title)}</title>
  <!--[if gte mso 9]><xml>
    <x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>
      <x:Name>${escapeHtml(title.slice(0, 28) || 'Sheet1')}</x:Name>
      <x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
    </x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook>
  </xml><![endif]-->
  <style>
    body { font-family: "Microsoft YaHei", "PingFang SC", Arial, sans-serif; font-size: 11pt; color: #1e293b; }
    table { border-collapse: collapse; width: 100%; }
    .title-cell { font-size: 15pt; font-weight: bold; background: #0f172a; color: #f8fafc; padding: 10px 12px; text-align: left; }
    .meta-cell { font-size: 9.5pt; background: #f1f5f9; color: #475569; padding: 6px 12px; text-align: left; }
    th { background: #1e293b; color: #ffffff; font-weight: bold; border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    td { border: 1px solid #cbd5e1; padding: 7px 10px; vertical-align: top; mso-number-format:"\\@"; }
    td.num { text-align: right; mso-number-format:General; }
    tr.alt td { background: #f8fafc; }
  </style>
</head>
<body>
  <table>
    <tr><td colspan="${colSpan}" class="title-cell">${escapeHtml(title)}</td></tr>
    <tr><td colspan="${colSpan}" class="meta-cell">${escapeHtml(summary ? `${summary} · ` : '')}由 Moss V4.0 生成于 ${formatCnDate(createdAt)}</td></tr>
    <thead><tr>${headerHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
</body>
</html>`;
}

function buildWordDocContent({ title, summary, content, headers, rows, createdAt }) {
  const proseHtml = renderMarkdownToHtml(content);
  const tableHtml =
    headers.length > 0 && rows.length > 0
      ? `<h2>附表：数据明细</h2>
      <table>
        <thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
        <tbody>${rows
          .map((r) => `<tr>${headers.map((_, i) => `<td>${escapeHtml(r[i] ?? '')}</td>`).join('')}</tr>`)
          .join('')}</tbody>
      </table>`
      : '';

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <!--[if gte mso 9]><xml>
    <w:WordDocument>
      <w:View>Print</w:View>
      <w:Zoom>100</w:Zoom>
      <w:DoNotOptimizeForBrowser/>
    </w:WordDocument>
  </xml><![endif]-->
  <style>
    @page { size: A4; margin: 2.2cm 2.0cm; }
    body {
      font-family: "PingFang SC", "Microsoft YaHei", "SimSun", sans-serif;
      font-size: 11pt;
      line-height: 1.75;
      color: #1f2937;
    }
    .doc-header { border-bottom: 2px solid #0f172a; padding-bottom: 10pt; margin-bottom: 16pt; }
    .doc-title { font-size: 20pt; font-weight: bold; color: #0f172a; margin: 0 0 6pt 0; }
    .doc-meta { font-size: 9.5pt; color: #64748b; }
    .summary-box {
      background: #f8fafc;
      border-left: 4pt solid #0284c7;
      padding: 10pt 12pt;
      margin: 12pt 0 18pt 0;
      font-size: 10.5pt;
      color: #334155;
    }
    h1 { font-size: 16pt; color: #0f172a; margin-top: 18pt; }
    h2 { font-size: 13.5pt; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 4pt; margin-top: 16pt; }
    h3 { font-size: 11.5pt; color: #1e3a8a; margin-top: 12pt; }
    p { margin: 6pt 0; }
    ul, ol { margin: 6pt 0 10pt 18pt; }
    li { margin: 3pt 0; }
    blockquote { border-left: 3pt solid #94a3b8; margin: 8pt 0; padding: 4pt 10pt; color: #475569; background: #f8fafc; }
    code { font-family: Consolas, monospace; background: #f1f5f9; padding: 1pt 4pt; font-size: 9.5pt; }
    table { border-collapse: collapse; width: 100%; margin: 12pt 0; font-size: 10pt; }
    th { background: #1e293b; color: #ffffff; padding: 6pt 8pt; border: 1px solid #cbd5e1; text-align: left; }
    td { padding: 6pt 8pt; border: 1px solid #cbd5e1; vertical-align: top; }
    tr:nth-child(even) td { background: #f8fafc; }
    .doc-footer { margin-top: 24pt; padding-top: 8pt; border-top: 1px solid #e2e8f0; font-size: 9pt; color: #94a3b8; text-align: right; }
  </style>
</head>
<body>
  <div class="doc-header">
    <div class="doc-title">${escapeHtml(title)}</div>
    <div class="doc-meta">生成时间：${formatCnDate(createdAt)} · 来源：Moss V4.0 云端交付引擎</div>
  </div>
  ${summary ? `<div class="summary-box"><strong>核心摘要：</strong>${escapeHtml(summary)}</div>` : ''}
  ${proseHtml || '<p>（暂无正文内容）</p>'}
  ${tableHtml}
  <div class="doc-footer">Generated by Moss V4.0 Cloud Deliverables Engine</div>
</body>
</html>`;
}

function buildMarkdownContent({ title, summary, content, headers, rows, createdAt }) {
  const parts = [`# ${title}`, '', `> 生成时间：${formatCnDate(createdAt)} · Moss V4.0`, ''];
  if (summary) {
    parts.push(`## 核心摘要`, '', summary, '');
  }
  if (content) {
    parts.push(String(content).trim(), '');
  }
  if (headers.length > 0 && rows.length > 0) {
    parts.push('## 数据明细', '');
    parts.push(`| ${headers.join(' | ')} |`);
    parts.push(`| ${headers.map(() => '---').join(' | ')} |`);
    for (const r of rows) {
      parts.push(`| ${headers.map((_, i) => String(r[i] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`);
    }
    parts.push('');
  }
  return parts.join('\n');
}

function buildInteractiveReportHtml({ title, summary, content, headers, rows, createdAt }) {
  const proseHtml = renderMarkdownToHtml(content);
  const tableHtml =
    headers.length > 0 && rows.length > 0
      ? `<section class="panel">
          <h2>结构化数据表</h2>
          <div class="table-wrap">
            <table>
              <thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
              <tbody>${rows
                .map((r) => `<tr>${headers.map((_, i) => `<td>${escapeHtml(r[i] ?? '')}</td>`).join('')}</tr>`)
                .join('')}</tbody>
            </table>
          </div>
        </section>`
      : '';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #080b14;
      --panel: rgba(20, 27, 45, 0.82);
      --border: rgba(255, 255, 255, 0.12);
      --text: #f1f5f9;
      --muted: #94a3b8;
      --cyan: #22d3ee;
      --warm: #f59e0b;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px 16px 48px;
      background:
        radial-gradient(circle at 85% 10%, rgba(34, 211, 238, 0.16), transparent 42%),
        radial-gradient(circle at 15% 88%, rgba(245, 158, 11, 0.14), transparent 46%),
        var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
      line-height: 1.72;
    }
    .wrap { max-width: 820px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    .hero {
      padding: 24px;
      border-radius: 22px;
      background: linear-gradient(145deg, rgba(28, 37, 62, 0.9), rgba(12, 17, 30, 0.9));
      border: 1px solid var(--border);
      box-shadow: 0 22px 48px rgba(0, 0, 0, 0.42);
    }
    .eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: var(--cyan);
      background: rgba(34, 211, 238, 0.12);
      border: 1px solid rgba(34, 211, 238, 0.3);
      padding: 4px 11px;
      border-radius: 999px;
      margin-bottom: 12px;
    }
    h1 { margin: 0 0 8px; font-size: 26px; line-height: 1.3; }
    .meta-row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; align-items: center; color: var(--muted); font-size: 13px; }
    .print-btn {
      border: 1px solid rgba(34, 211, 238, 0.35);
      background: rgba(34, 211, 238, 0.14);
      color: #e0f2fe;
      border-radius: 999px;
      padding: 6px 14px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .summary {
      margin-top: 14px;
      padding: 14px 16px;
      border-radius: 14px;
      background: rgba(245, 158, 11, 0.1);
      border: 1px solid rgba(245, 158, 11, 0.28);
      color: #fef3c7;
      font-size: 14px;
    }
    .panel {
      padding: 20px 22px;
      border-radius: 20px;
      background: var(--panel);
      border: 1px solid var(--border);
      backdrop-filter: blur(18px);
    }
    .panel h2 { font-size: 18px; margin: 16px 0 8px; color: #e2e8f0; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 6px; }
    .panel h3 { font-size: 15px; margin: 14px 0 6px; color: var(--cyan); }
    .panel p { margin: 8px 0; color: #dbe5f6; }
    .panel ul, .panel ol { padding-left: 20px; color: #dbe5f6; }
    .panel li { margin: 5px 0; }
    .panel blockquote { margin: 10px 0; padding: 8px 14px; border-left: 3px solid var(--cyan); background: rgba(255,255,255,0.04); border-radius: 0 10px 10px 0; color: #cbd5e1; }
    .panel code { background: rgba(255,255,255,0.08); padding: 2px 6px; border-radius: 6px; font-size: 12.5px; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; margin-top: 8px; }
    th { text-align: left; padding: 10px 12px; background: rgba(34, 211, 238, 0.14); border-bottom: 1px solid rgba(34, 211, 238, 0.28); color: #f8fafc; }
    td { padding: 9px 12px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); color: #dbe5f6; }
    tr:hover td { background: rgba(255, 255, 255, 0.03); }
    .footer { text-align: center; font-size: 12px; color: var(--muted); padding-top: 6px; }
    @media print {
      body { background: #ffffff; color: #0f172a; padding: 0; }
      .hero, .panel { background: #ffffff; color: #0f172a; border-color: #cbd5e1; box-shadow: none; }
      .print-btn { display: none; }
      .panel p, .panel li, td { color: #1e293b; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="hero">
      <div class="eyebrow">MOSS V4.0 · INTERACTIVE REPORT</div>
      <h1>${escapeHtml(title)}</h1>
      <div class="meta-row">
        <span>生成于 ${formatCnDate(createdAt)}</span>
        <button class="print-btn" onclick="window.print()">打印 / 导出 PDF</button>
      </div>
      ${summary ? `<div class="summary"><strong>核心结论：</strong>${escapeHtml(summary)}</div>` : ''}
    </header>
    ${proseHtml ? `<main class="panel">${proseHtml}</main>` : ''}
    ${tableHtml}
    <div class="footer">MOSS V4.0 CLOUD DELIVERABLES ENGINE</div>
  </div>
</body>
</html>`;
}

function buildDeliverablePreviewCardHtml({ meta, downloadUrl, previewUrl, headers, rows, content }) {
  const spec = FORMAT_SPECS[meta.format] || FORMAT_SPECS.word;

  let previewBlock = '';
  if (headers.length > 0 && rows.length > 0) {
    const sampleHeaders = headers.slice(0, 4);
    const sampleRows = rows.slice(0, 4);
    previewBlock = `
      <div class="glass" style="padding:13px;">
        <div class="row" style="margin-bottom:8px;">
          <div style="font-size:12.5px;font-weight:700;">数据表预览</div>
          <span class="muted">${rows.length} 行 × ${headers.length} 列</span>
        </div>
        <div style="overflow-x:auto;">
          <table class="mini-table">
            <thead><tr>${sampleHeaders.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
            <tbody>${sampleRows
              .map(
                (r) =>
                  `<tr>${sampleHeaders
                    .map((_, i) => `<td>${escapeHtml(String(r[i] ?? '').slice(0, 32))}</td>`)
                    .join('')}</tr>`
              )
              .join('')}</tbody>
          </table>
        </div>
        ${rows.length > 4 ? `<div class="muted" style="margin-top:6px;text-align:right;">还有 ${rows.length - 4} 行，下载文件查看完整表格</div>` : ''}
      </div>`;
  } else if (content) {
    const plainExcerpt = String(content)
      .replace(/^#+\s*/gm, '')
      .replace(/[*_`>#]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 220);
    previewBlock = `
      <div class="glass" style="padding:13px;">
        <div style="font-size:12.5px;font-weight:700;margin-bottom:6px;">内容节选预览</div>
        <div style="font-size:12.5px;line-height:1.65;color:#cbd5e1;">${escapeHtml(plainExcerpt)}${plainExcerpt.length >= 220 ? '…' : ''}</div>
      </div>`;
  }

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <title>${escapeHtml(meta.title)}</title>
  <style>
    :root {
      color-scheme: dark;
      --obsidian: #070a12;
      --border: rgba(255, 255, 255, 0.12);
      --text: #f4f7ff;
      --muted: #93a1be;
      --cyan: #22d3ee;
      --accent: ${spec.accent};
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0; padding: 0; min-height: 100%;
      background:
        radial-gradient(circle at 86% 10%, rgba(34, 211, 238, 0.2), transparent 44%),
        radial-gradient(circle at 12% 90%, rgba(255, 71, 87, 0.16), transparent 46%),
        var(--obsidian);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    }
    body { padding: 14px; font-size: 14px; }
    .shell { max-width: 520px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .glass {
      background: linear-gradient(145deg, rgba(24, 33, 54, 0.86), rgba(11, 15, 27, 0.88));
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 16px;
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.12);
      backdrop-filter: blur(18px);
    }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .eyebrow {
      display: inline-flex; align-items: center; gap: 6px;
      font-size: 11px; font-weight: 700; letter-spacing: 0.06em;
      color: var(--accent);
      background: rgba(34, 211, 238, 0.12);
      border: 1px solid rgba(34, 211, 238, 0.28);
      padding: 3px 10px; border-radius: 999px;
    }
    .pill {
      display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 999px;
      font-size: 11px; font-weight: 600; background: rgba(255,255,255,0.08);
      border: 1px solid rgba(255,255,255,0.12); color: #e2e8f0;
    }
    .muted { color: var(--muted); font-size: 12px; }
    .doc-title { font-size: 19px; font-weight: 800; line-height: 1.35; margin: 10px 0 6px; }
    .doc-summary { font-size: 13px; color: #cbd5e1; line-height: 1.6; margin: 0 0 14px; }
    .meta-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 14px; }
    .kpi { background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 9px 10px; }
    .kpi-label { font-size: 10.5px; color: var(--muted); margin-bottom: 2px; }
    .kpi-val { font-size: 13px; font-weight: 700; color: #f8fafc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .btn-row { display: flex; gap: 10px; }
    .btn-primary {
      flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      padding: 12px 16px; border-radius: 14px; text-decoration: none;
      font-size: 14px; font-weight: 700; color: #051018;
      background: linear-gradient(135deg, #22d3ee, #34d399);
      box-shadow: 0 10px 24px rgba(34, 211, 238, 0.3);
    }
    .btn-secondary {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      padding: 12px 14px; border-radius: 14px; text-decoration: none;
      font-size: 13px; font-weight: 600; color: #e2e8f0;
      background: rgba(255, 255, 255, 0.08); border: 1px solid rgba(255, 255, 255, 0.14);
    }
    .mini-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    .mini-table th { text-align: left; padding: 6px 8px; background: rgba(34, 211, 238, 0.12); color: #e2e8f0; border-bottom: 1px solid rgba(255,255,255,0.12); }
    .mini-table td { padding: 6px 8px; color: #cbd5e1; border-bottom: 1px solid rgba(255,255,255,0.06); }
    .footer-brand { text-align: center; font-size: 11px; color: rgba(147, 161, 190, 0.65); letter-spacing: 0.04em; }
  </style>
</head>
<body>
  <div class="shell">
    <div class="glass">
      <div class="row">
        <span class="eyebrow">${spec.icon} ${escapeHtml(spec.label)}</span>
        <span class="pill">${escapeHtml(formatByteSize(meta.byteSize))}</span>
      </div>
      <div class="doc-title">${escapeHtml(meta.title)}</div>
      <p class="doc-summary">${escapeHtml(meta.summary || '文档已生成完毕，点击下方按钮即可下载保存或转发分享。')}</p>
      <div class="meta-grid">
        <div class="kpi">
          <div class="kpi-label">文件名</div>
          <div class="kpi-val">${escapeHtml(meta.filename)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">格式</div>
          <div class="kpi-val">${escapeHtml(meta.format.toUpperCase())}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">生成时间</div>
          <div class="kpi-val">${escapeHtml(formatCnDate(meta.createdAt).slice(5))}</div>
        </div>
      </div>
      <div class="btn-row">
        <a class="btn-primary" href="${escapeHtml(downloadUrl)}" download="${escapeHtml(meta.filename)}" target="_blank" rel="noopener noreferrer">⬇️ 下载 / 保存文件</a>
        ${meta.format === 'html' ? `<a class="btn-secondary" href="${escapeHtml(previewUrl)}" target="_blank" rel="noopener noreferrer">在线预览</a>` : ''}
      </div>
    </div>
    ${previewBlock}
    <div class="footer-brand">MOSS V4.0 · CLOUD DELIVERABLE CARD</div>
  </div>
</body>
</html>`;
}

/**
 * Generates a real downloadable deliverable file under the current tenant's isolated deliverables folder,
 * updates `deliverables-index.json`, and returns metadata + liquid-glass preview card `uiCommand`.
 */
export function createDeliverable({
  title = 'Moss 交付文档',
  format = 'word',
  content = '',
  headers = [],
  rows = [],
  summary = '',
} = {}) {
  const cleanTitle = String(title || 'Moss 交付文档').trim().slice(0, 80) || 'Moss 交付文档';
  const spec = normalizeFormat(format);
  const createdAt = Date.now();
  const id = `deliv_${createdAt.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const cleanSummary = String(summary || '').trim().slice(0, 260);

  const table = normalizeTableData(headers, rows, spec.canonical === 'csv' || spec.canonical === 'excel' ? content : '');

  let fileText = '';
  if (spec.canonical === 'csv') {
    fileText = buildCsvContent(table.headers, table.rows);
  } else if (spec.canonical === 'excel') {
    fileText = buildExcelHtmlContent({
      title: cleanTitle,
      summary: cleanSummary,
      headers: table.headers,
      rows: table.rows,
      createdAt,
    });
  } else if (spec.canonical === 'word') {
    fileText = buildWordDocContent({
      title: cleanTitle,
      summary: cleanSummary,
      content: String(content || ''),
      headers: Array.isArray(headers) ? headers.map((h) => String(h ?? '')) : [],
      rows: Array.isArray(rows) ? rows : [],
      createdAt,
    });
  } else if (spec.canonical === 'markdown') {
    fileText = buildMarkdownContent({
      title: cleanTitle,
      summary: cleanSummary,
      content: String(content || ''),
      headers: Array.isArray(headers) ? headers.map((h) => String(h ?? '')) : [],
      rows: Array.isArray(rows) ? rows : [],
      createdAt,
    });
  } else {
    fileText = buildInteractiveReportHtml({
      title: cleanTitle,
      summary: cleanSummary,
      content: String(content || ''),
      headers: Array.isArray(headers) ? headers.map((h) => String(h ?? '')) : [],
      rows: Array.isArray(rows) ? rows : [],
      createdAt,
    });
  }

  const dir = getDeliverablesDir();
  const storedName = `${id}${spec.ext}`;
  const filePath = path.join(dir, storedName);
  const buffer = Buffer.from(fileText, 'utf8');
  fs.writeFileSync(filePath, buffer);

  const filename = `${sanitizeFilenameBase(cleanTitle)}${spec.ext}`;
  const downloadUrl = `/api/deliverables/${id}/download`;
  const previewUrl = `/api/deliverables/${id}/preview`;

  const meta = {
    id,
    title: cleanTitle,
    format: spec.canonical,
    formatLabel: spec.label,
    icon: spec.icon,
    filename,
    storedName,
    mimeType: spec.mimeType,
    byteSize: buffer.byteLength,
    summary:
      cleanSummary ||
      (table.rows.length > 0
        ? `包含 ${table.rows.length} 行 × ${table.headers.length} 列结构化数据，可直接下载打开。`
        : '文档已生成完毕，点击下载即可保存到手机或转发分享。'),
    downloadUrl,
    previewUrl,
    rowCount: table.rows.length,
    createdAt,
  };

  const existing = readIndex();
  const nextIndex = [meta, ...existing].slice(0, MAX_DELIVERABLES_PER_TENANT);
  writeIndex(nextIndex);

  const previewCardHtml = buildDeliverablePreviewCardHtml({
    meta,
    downloadUrl,
    previewUrl,
    headers: table.headers,
    rows: table.rows,
    content: String(content || ''),
  });

  const uiCommand = {
    type: 'show_card',
    title: `${spec.icon} ${cleanTitle}`,
    html: previewCardHtml,
    deliverableId: id,
    downloadUrl,
  };

  return {
    ok: true,
    deliverable: meta,
    downloadUrl,
    previewUrl,
    previewCardHtml,
    uiCommand,
    uiCommands: [uiCommand],
    actionBadge: `已生成${spec.label}：${cleanTitle.slice(0, 12)}`,
  };
}

export function listDeliverables() {
  const dir = getDeliverablesDir();
  const items = readIndex();
  return items
    .filter((item) => item && typeof item === 'object' && item.id && item.storedName)
    .map((item) => {
      const fullPath = path.resolve(dir, path.basename(String(item.storedName)));
      const exists = fullPath.startsWith(path.resolve(dir) + path.sep) && fs.existsSync(fullPath);
      return {
        ...item,
        exists,
        sizeLabel: formatByteSize(item.byteSize),
        createdLabel: formatCnDate(item.createdAt),
      };
    })
    .filter((item) => item.exists)
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
}

export function getDeliverableFile(id) {
  const cleanId = String(id || '').trim();
  if (!/^[a-z0-9_-]{4,64}$/i.test(cleanId)) {
    return null;
  }

  const items = readIndex();
  const meta = items.find((item) => String(item?.id) === cleanId);
  if (!meta || !meta.storedName) return null;

  const dir = path.resolve(getDeliverablesDir());
  const filePath = path.resolve(dir, path.basename(String(meta.storedName)));
  if (!filePath.startsWith(dir + path.sep)) {
    return null;
  }
  if (!fs.existsSync(filePath)) {
    return null;
  }

  return {
    meta,
    filePath,
    mimeType: meta.mimeType || 'application/octet-stream',
    filename: meta.filename || `${cleanId}${path.extname(filePath)}`,
  };
}

export function deleteDeliverable(id) {
  const cleanId = String(id || '').trim();
  if (!/^[a-z0-9_-]{4,64}$/i.test(cleanId)) {
    return { ok: false, deleted: false };
  }
  const items = readIndex();
  const idx = items.findIndex((item) => String(item?.id) === cleanId);
  if (idx < 0) return { ok: true, deleted: false };

  const [removed] = items.splice(idx, 1);
  writeIndex(items);

  try {
    if (removed?.storedName) {
      const dir = path.resolve(getDeliverablesDir());
      const filePath = path.resolve(dir, path.basename(String(removed.storedName)));
      if (filePath.startsWith(dir + path.sep) && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
  } catch {
    // Ignore file unlink failure
  }

  return { ok: true, deleted: true, id: cleanId };
}
