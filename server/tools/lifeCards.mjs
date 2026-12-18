import fs from 'node:fs';
import { tenantFilePath } from '../harness/tenantContext.mjs';

const MAX_LEDGER_ENTRIES = 500;

function getLedgerFile() {
  return tenantFilePath('ledger.json');
}

function getLocalDateParts(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return {
    date: `${y}-${m}-${d}`,
    month: `${y}-${m}`,
    time: `${hh}:${mm}`,
  };
}

function roundMoney(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatMoney(n) {
  return roundMoney(n).toFixed(2);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readLedgerRaw() {
  const file = getLedgerFile();
  try {
    if (!fs.existsSync(file)) {
      return { entries: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
    return { entries };
  } catch {
    return { entries: [] };
  }
}

function writeLedgerRaw(data) {
  fs.writeFileSync(getLedgerFile(), JSON.stringify(data, null, 2), 'utf8');
}

/**
 * Adds a quick expense or income entry to the current tenant's `ledger.json`.
 */
export function addLedgerEntry({ amount, category = '日常', note = '', type = 'expense' } = {}) {
  const numericAmount = roundMoney(Math.abs(Number(amount)));
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('金额必须为大于 0 的数字');
  }

  const now = Date.now();
  const { date, month, time } = getLocalDateParts(new Date(now));
  const entryType = String(type || 'expense').toLowerCase() === 'income' ? 'income' : 'expense';
  const safeCategory = String(category || (entryType === 'income' ? '收入' : '日常')).trim().slice(0, 16) || '日常';
  const safeNote = String(note || '').trim().slice(0, 80);

  const entry = {
    id: `led_${now}_${Math.random().toString(36).slice(2, 6)}`,
    type: entryType,
    amount: numericAmount,
    category: safeCategory,
    note: safeNote,
    date,
    month,
    time,
    at: now,
  };

  const data = readLedgerRaw();
  data.entries.unshift(entry);
  if (data.entries.length > MAX_LEDGER_ENTRIES) {
    data.entries = data.entries.slice(0, MAX_LEDGER_ENTRIES);
  }
  writeLedgerRaw(data);

  return {
    entry,
    summary: getLedgerSummary(month),
  };
}

/**
 * Computes monthly totals, category breakdown, and the 5 most recent entries for the current tenant.
 */
export function getLedgerSummary(targetMonth = getLocalDateParts().month) {
  const month = String(targetMonth || getLocalDateParts().month).trim();
  const { entries } = readLedgerRaw();

  let monthExpense = 0;
  let monthIncome = 0;
  let monthCount = 0;
  const catMap = new Map();

  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    const eMonth = String(e.month || (typeof e.date === 'string' ? e.date.slice(0, 7) : ''));
    if (eMonth !== month) continue;
    const amt = roundMoney(e.amount);
    monthCount += 1;
    if (e.type === 'income') {
      monthIncome += amt;
    } else {
      monthExpense += amt;
      const cat = String(e.category || '日常');
      catMap.set(cat, roundMoney((catMap.get(cat) || 0) + amt));
    }
  }

  const byCategory = Array.from(catMap.entries())
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  const recent = entries.slice(0, 5).map((e) => ({
    id: e.id,
    type: e.type === 'income' ? 'income' : 'expense',
    amount: roundMoney(e.amount),
    category: String(e.category || '日常'),
    note: String(e.note || ''),
    date: String(e.date || ''),
    time: String(e.time || ''),
    at: Number(e.at) || 0,
  }));

  return {
    month,
    monthExpense: roundMoney(monthExpense),
    monthIncome: roundMoney(monthIncome),
    monthNet: roundMoney(monthIncome - monthExpense),
    monthCount,
    byCategory,
    recent,
  };
}

/**
 * Deletes a ledger entry by ID from the current tenant's `ledger.json`.
 */
export function deleteLedgerEntry(id) {
  const targetId = String(id || '').trim();
  if (!targetId) {
    return { ok: false, deleted: false, id: '', summary: getLedgerSummary() };
  }
  const data = readLedgerRaw();
  const prevLen = data.entries.length;
  data.entries = data.entries.filter((e) => String(e?.id || '') !== targetId);
  const deleted = data.entries.length !== prevLen;
  if (deleted) {
    writeLedgerRaw(data);
  }
  return {
    ok: true,
    deleted,
    id: targetId,
    summary: getLedgerSummary(),
  };
}

const LIQUID_GLASS_SHELL_CSS = `
:root {
  color-scheme: dark;
  --obsidian: #070a12;
  --surface: rgba(16, 22, 37, 0.78);
  --surface-strong: rgba(22, 30, 50, 0.88);
  --border: rgba(255, 255, 255, 0.11);
  --border-bright: rgba(255, 255, 255, 0.20);
  --text: #f4f7ff;
  --muted: #93a1be;
  --cyan: #22d3ee;
  --coral: #ff4757;
  --mint: #34d399;
  --amber: #fbbf24;
}
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body {
  margin: 0;
  padding: 0;
  min-height: 100%;
  background:
    radial-gradient(circle at 88% 8%, rgba(34, 211, 238, 0.18), transparent 44%),
    radial-gradient(circle at 12% 92%, rgba(255, 71, 87, 0.18), transparent 48%),
    radial-gradient(circle at 50% 42%, rgba(99, 102, 241, 0.10), transparent 58%),
    var(--obsidian);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
body { padding: 14px; font-size: 14px; }
.shell { max-width: 520px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
.glass {
  position: relative;
  background: linear-gradient(145deg, rgba(24, 33, 54, 0.84), rgba(11, 15, 27, 0.86));
  border: 1px solid var(--border);
  border-radius: 20px;
  padding: 16px;
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(18px);
}
.eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--cyan);
  background: rgba(34, 211, 238, 0.12);
  border: 1px solid rgba(34, 211, 238, 0.28);
  padding: 3px 10px;
  border-radius: 999px;
}
.eyebrow-coral {
  color: #ff7b86;
  background: rgba(255, 71, 87, 0.14);
  border-color: rgba(255, 71, 87, 0.30);
}
.dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; box-shadow: 0 0 8px currentColor; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.kpi {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 14px;
  padding: 11px 12px;
}
.kpi-label { font-size: 11px; color: var(--muted); margin-bottom: 4px; }
.kpi-val { font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
.hero-num {
  font-size: 40px;
  font-weight: 800;
  line-height: 1.08;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
  background: linear-gradient(135deg, #ffffff 15%, #9eeeff 65%, #ff8590 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.muted { color: var(--muted); font-size: 12px; }
.pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #e6eeff;
}
.advice-box {
  border-radius: 15px;
  padding: 12px 14px;
  background: linear-gradient(135deg, rgba(34, 211, 238, 0.12), rgba(16, 22, 37, 0.65));
  border: 1px solid rgba(34, 211, 238, 0.25);
}
.advice-box.coral {
  background: linear-gradient(135deg, rgba(255, 71, 87, 0.14), rgba(16, 22, 37, 0.65));
  border-color: rgba(255, 71, 87, 0.28);
}
.advice-title { font-size: 12px; font-weight: 700; margin-bottom: 4px; color: #eef5ff; }
.advice-text { font-size: 13px; color: #d7e1f7; margin: 0; }
.list { display: flex; flex-direction: column; gap: 8px; }
.list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.brief-item {
  display: flex;
  gap: 11px;
  align-items: flex-start;
  padding: 11px 12px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.brief-idx {
  flex: 0 0 24px;
  height: 24px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 800;
  color: #071019;
  background: linear-gradient(135deg, var(--cyan), #7dd3fc);
}
.amt-expense { color: #ff6b7a; font-weight: 700; font-variant-numeric: tabular-nums; }
.amt-income { color: var(--mint); font-weight: 700; font-variant-numeric: tabular-nums; }
.bar-track {
  width: 100%;
  height: 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
  margin-top: 6px;
}
.bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--cyan), #818cf8, var(--coral));
  box-shadow: 0 0 10px rgba(34, 211, 238, 0.35);
}
.forecast-row {
  display: grid;
  grid-template-columns: 52px 1fr auto auto;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.footer-brand { text-align: center; font-size: 11px; color: rgba(147, 161, 190, 0.65); letter-spacing: 0.04em; padding-top: 2px; }
`;

function wrapCardShell(title, bodyHtml) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>${LIQUID_GLASS_SHELL_CSS}</style>
</head>
<body>
  <div class="shell">
    ${bodyHtml}
    <div class="footer-brand">MOSS V3.0 · LIQUID GLASS CARD</div>
  </div>
</body>
</html>`;
}

function formatTemp(val, fallback = '--') {
  if (val === null || val === undefined || val === '') return fallback;
  const s = String(val).trim();
  return /°|℃/.test(s) ? s : `${s}°C`;
}

function weatherGlyphFor(condition = '') {
  const s = String(condition || '');
  if (/雨|阵雨|雷/.test(s)) return '🌧️';
  if (/雪/.test(s)) return '❄️';
  if (/晴/.test(s)) return '☀️';
  if (/雾|霾/.test(s)) return '🌫️';
  return '⛅';
}

function renderWeatherCard(data = {}) {
  const city = escapeHtml(data.city || '当前城市');
  const condition = escapeHtml(data.condition || data.desc || '多云');
  const temp = escapeHtml(formatTemp(data.temp ?? data.tempC, '22°C'));
  const feelsLike = escapeHtml(formatTemp(data.feelsLike ?? data.feelsLikeC, temp));
  const humidity = escapeHtml(data.humidity || '--');
  const wind = escapeHtml(data.wind || '--');
  const aqi = escapeHtml(data.aqi || '良好');
  const lowVal = data.low ?? data.todayMinC;
  const highVal = data.high ?? data.todayMaxC;
  const rangeText =
    lowVal !== undefined && lowVal !== null || highVal !== undefined && highVal !== null
      ? `${escapeHtml(formatTemp(lowVal, '--'))} ~ ${escapeHtml(formatTemp(highVal, '--'))}`
      : '';
  const outfitAdvice = escapeHtml(
    data.outfitAdvice ||
      data.dressingTip ||
      data.dressing ||
      '早晚略有温差，建议轻薄长袖搭配防风外套，舒适又显利落。'
  );
  const travelTip = escapeHtml(
    data.travelTip ||
      data.umbrellaTip ||
      data.commuteTip ||
      data.tip ||
      '能见度不错，适合步行或公共交通通勤，记得随身补水。'
  );

  const weatherGlyph = weatherGlyphFor(condition);
  const forecastList = Array.isArray(data.forecast) ? data.forecast.slice(0, 3) : [];
  const forecastBlock =
    forecastList.length > 0
      ? `
    <div class="glass" style="padding:14px;">
      <div class="row" style="margin-bottom:10px;">
        <div style="font-size:13px;font-weight:700;">未来 3 天预报</div>
        <span class="muted">气温与降水概率</span>
      </div>
      <div class="list">
        ${forecastList
          .map((day, idx) => {
            const label = escapeHtml(day?.label || day?.date?.slice(5) || `第${idx + 1}天`);
            const dayCond = escapeHtml(day?.condition || '多云');
            const glyph = weatherGlyphFor(day?.condition);
            const rain = Number(day?.rainChance ?? 0);
            const rainBadge =
              rain > 0
                ? `<span class="pill" style="color:#7dd3fc;border-color:rgba(34,211,238,0.28);background:rgba(34,211,238,0.10);">💧 ${rain}%</span>`
                : `<span class="muted" style="font-size:11px;">💧 0%</span>`;
            const minT = escapeHtml(formatTemp(day?.minTempC ?? day?.low, '--'));
            const maxT = escapeHtml(formatTemp(day?.maxTempC ?? day?.high, '--'));
            return `
              <div class="forecast-row">
                <div style="font-weight:700;font-size:13px;">${label}</div>
                <div style="font-size:12px;color:#d7e1f7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${glyph} ${dayCond}</div>
                <div>${rainBadge}</div>
                <div style="font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;">${minT} / ${maxT}</div>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>`
      : '';

  const body = `
    <div class="glass">
      <div class="row" style="margin-bottom:12px;">
        <span class="eyebrow"><span class="dot"></span>WEATHER &amp; OUTFIT</span>
        <span class="pill">${city}</span>
      </div>
      <div class="row" style="align-items:flex-end;margin-bottom:14px;">
        <div>
          <div class="hero-num">${temp}</div>
          <div style="margin-top:4px;font-size:15px;font-weight:600;">${condition}${rangeText ? ` <span class="muted" style="margin-left:6px;">${rangeText}</span>` : ''}</div>
        </div>
        <div style="font-size:44px;line-height:1;filter:drop-shadow(0 6px 14px rgba(34,211,238,0.3));">${weatherGlyph}</div>
      </div>
      <div class="grid-3">
        <div class="kpi">
          <div class="kpi-label">体感温度</div>
          <div class="kpi-val" style="font-size:15px;">${feelsLike}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">湿度 / 空气</div>
          <div class="kpi-val" style="font-size:15px;">${humidity === '--' ? aqi : humidity}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">风力</div>
          <div class="kpi-val" style="font-size:15px;">${wind}</div>
        </div>
      </div>
    </div>
    ${forecastBlock}
    <div class="advice-box">
      <div class="advice-title">👕 今日穿衣建议</div>
      <p class="advice-text">${outfitAdvice}</p>
    </div>
    <div class="advice-box coral">
      <div class="advice-title">☂️ 雨具与出行提示</div>
      <p class="advice-text">${travelTip}</p>
    </div>
  `;

  return wrapCardShell(`${data.city || '今日'}天气穿衣卡`, body);
}

function renderLedgerCard(data = {}) {
  const summary = data.summary || getLedgerSummary(data.month);
  const entry = data.entry || null;
  const recent = Array.isArray(data.recent) ? data.recent : summary.recent || [];
  const monthLabel = escapeHtml(summary.month || getLocalDateParts().month);
  const monthExpense = formatMoney(data.monthExpense ?? summary.monthExpense ?? 0);
  const monthIncome = formatMoney(data.monthIncome ?? summary.monthIncome ?? 0);
  const monthCount = Number(summary.monthCount || 0);

  let heroBlock = '';
  if (entry) {
    const isIncome = entry.type === 'income';
    const sign = isIncome ? '+' : '-';
    const amtColor = isIncome ? '#34d399' : '#ff5e6e';
    heroBlock = `
      <div style="margin:6px 0 14px;padding:14px;border-radius:16px;background:rgba(255,255,255,0.045);border:1px solid rgba(255,255,255,0.1);">
        <div class="row" style="margin-bottom:6px;">
          <span class="pill" style="background:${isIncome ? 'rgba(52,211,153,0.16)' : 'rgba(255,71,87,0.16)'};border-color:${isIncome ? 'rgba(52,211,153,0.35)' : 'rgba(255,71,87,0.35)'};color:${amtColor};">
            ${escapeHtml(entry.category || '日常')}
          </span>
          <span class="muted">${escapeHtml(entry.date || '')} ${escapeHtml(entry.time || '')}</span>
        </div>
        <div style="font-size:34px;font-weight:800;letter-spacing:-0.02em;font-variant-numeric:tabular-nums;color:${amtColor};">
          ${sign}¥${formatMoney(entry.amount)}
        </div>
        ${entry.note ? `<div style="margin-top:4px;font-size:13px;color:#dce5fa;">📝 ${escapeHtml(entry.note)}</div>` : ''}
      </div>
    `;
  }

  const recentRows =
    recent.length > 0
      ? recent
          .slice(0, 5)
          .map((item) => {
            const isInc = item.type === 'income';
            const cls = isInc ? 'amt-income' : 'amt-expense';
            const sign = isInc ? '+' : '-';
            const titleText = escapeHtml(item.note || item.category || '消费记录');
            const metaText = `${escapeHtml(item.category || '日常')} · ${escapeHtml(item.date || '')}`;
            return `
              <div class="list-item">
                <div style="min-width:0;">
                  <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${titleText}</div>
                  <div class="muted" style="font-size:11px;">${metaText}</div>
                </div>
                <div class="${cls}" style="font-size:14px;white-space:nowrap;">${sign}¥${formatMoney(item.amount)}</div>
              </div>
            `;
          })
          .join('')
      : `<div class="muted" style="text-align:center;padding:12px;">本月还没有记录，对我说“记一笔咖啡 28 块”就能开始记账啦！</div>`;

  const body = `
    <div class="glass">
      <div class="row" style="margin-bottom:10px;">
        <span class="eyebrow eyebrow-coral"><span class="dot"></span>SMART LEDGER</span>
        <span class="pill">${monthLabel} 月账单</span>
      </div>
      ${heroBlock}
      <div class="grid-2">
        <div class="kpi">
          <div class="kpi-label">本月总支出</div>
          <div class="kpi-val" style="color:#ff6b7a;">¥${monthExpense}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">本月收入 / 笔数</div>
          <div class="kpi-val" style="color:#22d3ee;">${Number(monthIncome) > 0 ? `¥${monthIncome}` : `${monthCount} 笔`}</div>
        </div>
      </div>
    </div>
    <div class="glass" style="padding:14px;">
      <div class="row" style="margin-bottom:10px;">
        <div style="font-size:13px;font-weight:700;">最近 5 笔账目</div>
        <span class="muted">共 ${monthCount} 笔</span>
      </div>
      <div class="list">${recentRows}</div>
    </div>
  `;

  return wrapCardShell('一句话记账卡', body);
}

function renderBriefingCard(data = {}) {
  const title = escapeHtml(data.title || 'Moss 今日简报');
  const subtitle = escapeHtml(data.subtitle || data.dateLabel || `${getLocalDateParts().date} · 重点速览`);
  const tag = escapeHtml(data.tag || 'DAILY BRIEFING');
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items = rawItems.length > 0 ? rawItems : [{ title: '今日状态良好', detail: '暂无紧急事项，按节奏推进即可。' }];
  const actionAdvice = escapeHtml(
    data.actionAdvice || data.suggestion || data.footerTip || '优先完成最重要的一件事，剩下的交给 Moss 帮你盯着。'
  );

  const itemHtml = items
    .slice(0, 8)
    .map((item, idx) => {
      if (typeof item === 'string') {
        return `
          <div class="brief-item">
            <div class="brief-idx">${idx + 1}</div>
            <div style="flex:1;font-size:13px;color:#e8effd;">${escapeHtml(item)}</div>
          </div>
        `;
      }
      const itemTitle = escapeHtml(item?.title || `要点 ${idx + 1}`);
      const itemDetail = escapeHtml(item?.detail || item?.summary || '');
      const itemMeta = [item?.time, item?.tag].filter(Boolean).map(escapeHtml).join(' · ');
      return `
        <div class="brief-item">
          <div class="brief-idx">${idx + 1}</div>
          <div style="flex:1;min-width:0;">
            <div class="row" style="align-items:baseline;margin-bottom:2px;">
              <div style="font-size:13px;font-weight:700;color:#f4f7ff;">${itemTitle}</div>
              ${itemMeta ? `<span class="muted" style="font-size:11px;white-space:nowrap;">${itemMeta}</span>` : ''}
            </div>
            ${itemDetail ? `<div style="font-size:12px;color:#b8c4de;">${itemDetail}</div>` : ''}
          </div>
        </div>
      `;
    })
    .join('');

  const body = `
    <div class="glass">
      <div class="row" style="margin-bottom:10px;">
        <span class="eyebrow"><span class="dot"></span>${tag}</span>
        <span class="muted">${subtitle}</span>
      </div>
      <div style="font-size:20px;font-weight:800;letter-spacing:-0.01em;margin-bottom:12px;">${title}</div>
      <div class="list">${itemHtml}</div>
    </div>
    <div class="advice-box coral">
      <div class="advice-title">⚡ 行动建议</div>
      <p class="advice-text">${actionAdvice}</p>
    </div>
  `;

  return wrapCardShell(data.title || 'Moss 今日简报', body);
}

/**
 * Builds a sleek dark liquid-glass spending report card with category percentage bars,
 * total spent, entry count, and recent items.
 */
export function buildLedgerReportHtml(summaryInput = null) {
  const summary = summaryInput && typeof summaryInput === 'object' ? summaryInput : getLedgerSummary();
  const monthLabel = escapeHtml(summary.month || getLocalDateParts().month);
  const totalSpent = roundMoney(summary.monthExpense || 0);
  const totalIncome = roundMoney(summary.monthIncome || 0);
  const entryCount = Number(summary.monthCount || 0);
  const categories = Array.isArray(summary.byCategory) ? summary.byCategory : [];
  const recent = Array.isArray(summary.recent) ? summary.recent : [];

  const categoryRows =
    categories.length > 0 && totalSpent > 0
      ? categories
          .map((cat) => {
            const amt = roundMoney(cat.amount);
            const pct = Math.max(1, Math.min(100, Math.round((amt / totalSpent) * 100)));
            return `
              <div style="padding:10px 12px;border-radius:13px;background:rgba(255,255,255,0.035);border:1px solid rgba(255,255,255,0.07);">
                <div class="row">
                  <div style="font-weight:700;font-size:13px;">${escapeHtml(cat.category || '日常')}</div>
                  <div style="font-size:13px;font-variant-numeric:tabular-nums;">
                    <span class="amt-expense">¥${formatMoney(amt)}</span>
                    <span class="muted" style="margin-left:6px;">${pct}%</span>
                  </div>
                </div>
                <div class="bar-track">
                  <div class="bar-fill" style="width:${pct}%;"></div>
                </div>
              </div>
            `;
          })
          .join('')
      : `<div class="muted" style="text-align:center;padding:10px;">本月暂无支出分类数据，随时对我说“咖啡 28 块”记一笔吧！</div>`;

  const recentRows =
    recent.length > 0
      ? recent
          .slice(0, 6)
          .map((item) => {
            const isInc = item.type === 'income';
            const cls = isInc ? 'amt-income' : 'amt-expense';
            const sign = isInc ? '+' : '-';
            const titleText = escapeHtml(item.note || item.category || '消费记录');
            const metaText = `${escapeHtml(item.category || '日常')} · ${escapeHtml(item.date || '')}${item.time ? ` ${escapeHtml(item.time)}` : ''}`;
            return `
              <div class="list-item">
                <div style="min-width:0;">
                  <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${titleText}</div>
                  <div class="muted" style="font-size:11px;">${metaText}</div>
                </div>
                <div class="${cls}" style="font-size:14px;white-space:nowrap;">${sign}¥${formatMoney(item.amount)}</div>
              </div>
            `;
          })
          .join('')
      : `<div class="muted" style="text-align:center;padding:10px;">暂无最近账单记录</div>`;

  const body = `
    <div class="glass">
      <div class="row" style="margin-bottom:10px;">
        <span class="eyebrow eyebrow-coral"><span class="dot"></span>SPENDING ANALYTICS</span>
        <span class="pill">${monthLabel} 账单报告</span>
      </div>
      <div style="margin:6px 0 14px;">
        <div class="muted" style="margin-bottom:2px;">本月累计支出</div>
        <div class="hero-num">¥${formatMoney(totalSpent)}</div>
      </div>
      <div class="grid-3">
        <div class="kpi">
          <div class="kpi-label">记账笔数</div>
          <div class="kpi-val" style="font-size:16px;color:var(--cyan);">${entryCount} 笔</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">本月收入</div>
          <div class="kpi-val" style="font-size:16px;color:var(--mint);">¥${formatMoney(totalIncome)}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">分类数</div>
          <div class="kpi-val" style="font-size:16px;">${categories.length} 类</div>
        </div>
      </div>
    </div>
    <div class="glass" style="padding:14px;">
      <div class="row" style="margin-bottom:10px;">
        <div style="font-size:13px;font-weight:700;">支出分类占比</div>
        <span class="muted">Top ${Math.min(5, categories.length)}</span>
      </div>
      <div class="list">${categoryRows}</div>
    </div>
    <div class="glass" style="padding:14px;">
      <div class="row" style="margin-bottom:10px;">
        <div style="font-size:13px;font-weight:700;">最近账目明细</div>
        <span class="muted">共 ${entryCount} 笔</span>
      </div>
      <div class="list">${recentRows}</div>
    </div>
  `;

  return wrapCardShell(`${summary.month || '本月'}消费账单分析`, body);
}

/**
 * Clean zero-ad AI Search Summary Card (replaces noisy ad-filled browser popups by default!).
 */
export function buildSearchSummaryCardHtml(query = '', results = [], deepExcerpt = '') {
  const safeQuery = escapeHtml(query || 'AI 实时搜索');
  const items = Array.isArray(results) ? results.slice(0, 5) : [];
  const rows =
    items.length > 0
      ? items
          .map((item, idx) => {
            const title = escapeHtml(item?.title || `资讯 ${idx + 1}`);
            const snippet = escapeHtml(item?.snippet || '点击来源可查看详情');
            const source = escapeHtml(item?.source || '权威来源');
            const url = escapeHtml(item?.url || '');
            return `
              <div class="list-item" style="flex-direction:column;align-items:stretch;gap:6px;">
                <div class="row">
                  <span style="font-size:13px;font-weight:700;line-height:1.4;color:var(--text);">${idx + 1}. ${title}</span>
                </div>
                <div style="font-size:12px;line-height:1.55;color:var(--muted);">${snippet}</div>
                <div class="row" style="margin-top:2px;">
                  <span class="chip">${source}</span>
                  ${url ? `<a href="${url}" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--cyan);text-decoration:none;font-weight:600;">查看原文 ↗</a>` : ''}
                </div>
              </div>
            `;
          })
          .join('')
      : '<div class="muted" style="padding:10px 4px;">暂未检索到更多公开摘要，小V 已结合知识库为你总结。</div>';

  const excerptBlock = deepExcerpt
    ? `<div class="glass" style="padding:13px 14px;border-color:rgba(103,232,249,0.28);">
         <div class="pill" style="margin-bottom:8px;">AI 正文精读摘录</div>
         <div style="font-size:12.5px;line-height:1.65;color:var(--text);">${escapeHtml(deepExcerpt.slice(0, 420))}</div>
       </div>`
    : '';

  const body = `
    <div class="glass card-pad">
      <div class="row" style="margin-bottom:8px;">
        <span class="pill">AI 精准直搜 · 零广告</span>
        <span class="muted">${items.length} 条精选来源</span>
      </div>
      <div class="title">${safeQuery}</div>
    </div>
    ${excerptBlock}
    <div class="glass" style="padding:14px;">
      <div class="row" style="margin-bottom:10px;">
        <div style="font-size:13px;font-weight:700;">精选信息汇总</div>
        <span class="muted">纯净阅读</span>
      </div>
      <div class="list">${rows}</div>
    </div>
  `;
  return wrapCardShell(`AI 精搜 · ${query || '资讯'}`, body);
}

/**
 * Clean zero-ad AI Vision Recognition + Web Search Card (powered by DeepSeek Multimodal).
 */
export function buildVisionSummaryCardHtml({
  subject = '图片识别结果',
  category = '智能识图',
  summary = '',
  highlights = [],
  searchQuery = '',
  webResults = [],
} = {}) {
  const hlBlock =
    Array.isArray(highlights) && highlights.length > 0
      ? `<div class="glass" style="padding:14px;">
           <div style="font-size:13px;font-weight:700;margin-bottom:9px;">画面关键细节</div>
           <div class="list">
             ${highlights
               .map(
                 (h, idx) =>
                   `<div class="list-item"><span class="chip" style="min-width:24px;justify-content:center;">${idx + 1}</span><span style="flex:1;font-size:12.5px;line-height:1.5;">${escapeHtml(h)}</span></div>`
               )
               .join('')}
           </div>
         </div>`
      : '';

  const webBlock =
    Array.isArray(webResults) && webResults.length > 0
      ? `<div class="glass" style="padding:14px;">
           <div class="row" style="margin-bottom:9px;">
             <div style="font-size:13px;font-weight:700;">关联联网延伸</div>
             <span class="muted">${escapeHtml(searchQuery || '')}</span>
           </div>
           <div class="list">
             ${webResults
               .slice(0, 3)
               .map(
                 (r) =>
                   `<div class="list-item" style="flex-direction:column;align-items:stretch;gap:4px;">
                      <div style="font-size:12.5px;font-weight:700;">${escapeHtml(r?.title || '')}</div>
                      <div style="font-size:11.5px;color:var(--muted);line-height:1.45;">${escapeHtml(r?.snippet || '')}</div>
                    </div>`
               )
               .join('')}
           </div>
         </div>`
      : '';

  const body = `
    <div class="glass card-pad">
      <div class="row" style="margin-bottom:8px;">
        <span class="pill">DeepSeek AI 识图</span>
        <span class="chip">${escapeHtml(category)}</span>
      </div>
      <div class="title" style="margin-bottom:8px;">${escapeHtml(subject)}</div>
      <div style="font-size:13px;line-height:1.65;color:var(--text);">${escapeHtml(summary)}</div>
    </div>
    ${hlBlock}
    ${webBlock}
  `;
  return wrapCardShell(`AI 识图 · ${subject}`, body);
}

/**
 * Builds self-contained dark liquid-glass HTML cards (`weather` | `ledger` | `briefing`)
 * with zero external CDN dependencies.
 */
export function buildLifeCardHtml(cardType, data = {}) {
  const kind = String(cardType || 'briefing').trim().toLowerCase();
  if (kind === 'weather') return renderWeatherCard(data);
  if (kind === 'ledger') return renderLedgerCard(data);
  return renderBriefingCard(data);
}
