/**
 * High-Precision Multi-Source Chinese + Global Search Engine for Moss V2.0.
 * Pure Node ESM, zero external dependencies.
 *
 * Features:
 * - Conversational filler stripping & intent classification (news / encyclopedia / howto / web)
 * - Real target URL unwrapping (Bing News apiclick.aspx, Bing Web /ck/a base64url, DuckDuckGo/Baidu/360 redirects)
 * - Parallel China-accessible search sources:
 *     1) Bocha / Tavily API (if API keys configured)
 *     2) 360 Search HTML (native Chinese compound understanding + direct `data-mdurl` real URLs)
 *     3) Baidu News HTML (fresh Chinese news with timestamps & direct real URLs)
 *     4) Bing China News RSS + Bing China Web HTML (`li.b_algo`) + Bing China Web RSS (focused query)
 *     5) Encyclopedia fallback (Baidu Baike / Zhihu / Wikipedia) for encyclopedia intent
 * - Keyword coverage scoring, authoritative domain weighting, freshness boost,
 *   spam & calendar-noise filtering, per-host diversity cap & near-duplicate removal
 */

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const DEFAULT_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

const TIER1_DOMAINS = [
  '36kr.com',
  'jiqizhixin.com',
  'qbitai.com',
  'sspai.com',
  'zhihu.com',
  'thepaper.cn',
  'cls.cn',
  'ithome.com',
  'github.com',
  'baike.baidu.com',
  'wikipedia.org',
  'news.cctv.com',
  'cctv.com',
  'xinhuanet.com',
  'news.cn',
  'weather.com.cn',
  'nmc.cn',
  'qweather.com',
  'deepseek.com',
  'openai.com',
  'anthropic.com',
  'huggingface.co',
  'arxiv.org',
];

const TIER2_DOMAINS = [
  'cnbeta.com',
  'cnbeta.com.tw',
  'sina.com.cn',
  '163.com',
  'qq.com',
  'sohu.com',
  'bilibili.com',
  'ifeng.com',
  'caixin.com',
  'yicai.com',
  'huxiu.com',
  'geekpark.net',
  'leiphone.com',
  'oschina.net',
  'juejin.cn',
  'csdn.net',
  'cnblogs.com',
  'tianqi.com',
  'moji.com',
  'msn.cn',
  'chinanews.com.cn',
  'guancha.cn',
  'stcn.com',
  'eastmoney.com',
  'wallstreetcn.com',
  'baijiahao.baidu.com',
  'ai-bot.cn',
  'aibase.com',
  '2345.com',
];

const WEATHER_DOMAINS = [
  'weather.com.cn',
  'nmc.cn',
  'tianqi.com',
  'qweather.com',
  'moji.com',
  'msn.cn',
  '2345.com',
];

const SPAM_HOST_PREFIXES = ['ad.', 'ads.', 'click.', 'clk.', 'track.', 'union.', 'p4p.', 's.click.', 'pos.'];

const SPAM_DOMAIN_PATTERNS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.',
  'taboola.com',
  'outbrain.com',
  'e.baidu.com',
  'pos.baidu.com',
  'passport.',
  'top.baidu.com',
];

const CALENDAR_NOISE_HOSTS = ['wannianli.', 'tthuangli.com', 'huangli.', 'lishi.yyxw.com'];

const TRACKING_PARAMS = new Set([
  'spm',
  'from',
  'ref',
  'ref_src',
  'fbclid',
  'gclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'vd_source',
  'bd_vid',
  'eqid',
  'rsv_spt',
  'share_source',
  'share_medium',
  'ocid',
  'cvid',
  'wfr',
  'for',
]);

const CJK_STOP_CHARS = new Set([
  '的', '了', '和', '与', '在', '是', '有', '吗', '呢', '吧', '啊', '呀', '哦', '嘛',
  '个', '这', '那', '也', '都', '就', '很', '为', '对', '把', '被', '给', '到', '从',
  '之', '及', '或', '而', '但', '并', '且', '等', '一', '下', '中', '上', '里', '去',
]);

const TEMPORAL_GENERIC_TOKENS = new Set(['今天', '今日', '明天', '明日', '昨天', '昨日', '最新', '刚刚', '现在']);

export function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<\/?(?:em|strong|b|i|u|mark|font|span)\b[^>]*>/gi, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&ensp;/g, ' ')
    .replace(/&emsp;/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&hellip;/g, '…')
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = block.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i'));
  return m ? decodeHtmlEntities(m[1]) : '';
}

function extractXmlTagRaw(block, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = block.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i'));
  if (!m) return '';
  return String(m[1] || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .trim();
}

/**
 * Extract meaningful Chinese + English search tokens for relevance scoring.
 */
export function extractQueryTokens(text) {
  const input = String(text || '').trim();
  if (!input) return { coreTokens: [], topicTokens: [], matchTokens: [] };

  const coreSet = new Set();
  const topicSet = new Set();
  const matchSet = new Set();

  // English & numeric tokens (e.g. AI, DeepSeek, GPT-4o, 2026)
  const latinMatches = input.match(/[a-zA-Z0-9][a-zA-Z0-9._+-]*/g) || [];
  for (const raw of latinMatches) {
    const tok = raw.toLowerCase();
    if (tok.length >= 2) {
      coreSet.add(tok);
      topicSet.add(tok);
      matchSet.add(tok);
    }
  }

  // Split common known Chinese topic words so compound phrases like "上海明天天气" or "圈热点新闻"
  // don't get stuck as one unmatchable 6-char blob.
  const preSplit = input
    .replace(/(今天|今日|明天|明日|最新|热点|新闻|资讯|头条|天气预报|天气|穿衣建议|穿衣指数|穿衣|建议|模型|教程|攻略|推荐|对比|评测|百科|介绍|原理)/g, ' $1 ')
    .replace(/\s+/g, ' ')
    .trim();

  const cjkRuns = preSplit.match(/[\u4e00-\u9fff]+/g) || [];
  for (const run of cjkRuns) {
    let cur = '';
    const pieces = [];
    for (const ch of run) {
      if (CJK_STOP_CHARS.has(ch)) {
        if (cur) {
          pieces.push(cur);
          cur = '';
        }
      } else {
        cur += ch;
      }
    }
    if (cur) pieces.push(cur);

    for (const piece of pieces) {
      if (piece.length === 1) {
        if (!CJK_STOP_CHARS.has(piece) && piece !== '圈') {
          matchSet.add(piece);
        }
        continue;
      }
      coreSet.add(piece);
      if (!TEMPORAL_GENERIC_TOKENS.has(piece)) {
        topicSet.add(piece);
      }
      matchSet.add(piece);
      if (piece.length >= 3) {
        for (let i = 0; i <= piece.length - 2; i++) {
          const bg = piece.slice(i, i + 2);
          matchSet.add(bg);
          if (!TEMPORAL_GENERIC_TOKENS.has(bg)) {
            topicSet.add(bg);
          }
        }
      }
    }
  }

  return {
    coreTokens: [...coreSet],
    topicTokens: topicSet.size > 0 ? [...topicSet] : [...coreSet],
    matchTokens: [...matchSet],
  };
}

/**
 * Clean conversational filler words and classify user search intent.
 */
export function cleanSearchQuery(rawQuery) {
  const original = String(rawQuery || '').trim();
  const normalized = original
    .replace(/[？?!！。，,、；;：:“”"'「」【】（）()《》~～…]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Detect intent BEFORE stripping conversational terms
  let intent = 'web';
  if (/(热点|新闻|资讯|头条|今天|今日|最新|刚刚|热搜|快讯|发生|大事件|动态|刚刚发布|宣布)/.test(original)) {
    intent = 'news';
  } else if (/(是什么|是谁|百科|原理|定义|意思|含义|简介|起源)/.test(original)) {
    intent = 'encyclopedia';
  } else if (/(怎么|如何|教程|攻略|步骤|推荐|对比|评测|穿衣|建议|指南|方法|技巧)/.test(original)) {
    intent = 'howto';
  }

  const isWeatherQuery = /(天气|气温|降雨|下雨|穿衣|台风|空气质量)/.test(original);
  if (isWeatherQuery && !/(新闻|热点|快讯|头条)/.test(original)) {
    intent = 'howto';
  }

  const wantsCalendar = /(农历|黄历|老黄历|万年历|几月几日|历史上的今天)/.test(original);

  // Strip conversational fillers while preserving domain keywords
  let cleaned = normalized
    .replace(/^(请|麻烦|能不能|可以|能否|帮我|给我|替我|请帮我|帮我去|去帮我)+/g, ' ')
    .replace(
      /(请帮我|帮我|给我|替我|麻烦你|麻烦|找一下|查一下|搜一下|搜索一下|搜一搜|查一查|找一找|搜索|查找|查询|看看|看下|看一下|弹出来|弹出|打开网页|打开|网页|告诉我|说一下|讲一下|有什么|有哪些|一下)/g,
      ' '
    )
    .replace(/(今天|今日|明天|明日)的\s*/g, '$1 ')
    .replace(/[呢吧吗啊呀哦嘛哈]+(?=\s|$)/g, '')
    .replace(/(^|\s)(请|的|呢|吧|吗|啊|呀|哦|嘛|哈)(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.replace(/\s+/g, '').length < 2) {
    cleaned = normalized || original;
  }

  const { coreTokens, topicTokens, matchTokens } = extractQueryTokens(cleaned);

  // Focused Bing query: Bing CN malfunctions when queries start with "今天" (returns almanac)
  // or contain long unspaced Chinese weather sentences.
  let bingFocusedQuery = cleaned;
  if (isWeatherQuery) {
    // Extract city + 天气预报 so Bing returns authoritative weather pages
    const cityMatch = cleaned.match(/^([\u4e00-\u9fff]{2,5}?)(?:今天|今日|明天|明日|后天|最近|本周)?(?:天气|气温)/);
    if (cityMatch && cityMatch[1]) {
      bingFocusedQuery = `${cityMatch[1]} 天气预报`;
    } else {
      bingFocusedQuery = cleaned.replace(/[和与及]/g, ' ').replace(/\s+/g, ' ').trim();
    }
  } else if (intent === 'news') {
    const stripped = cleaned
      .replace(/^(今天|今日)\s*/g, '')
      .replace(/圈(?=\s|热点|新闻|资讯|动态)/g, ' ')
      .replace(/(热点)(新闻|资讯)/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim();
    if (stripped.length >= 2) {
      bingFocusedQuery = stripped;
    }
  }

  return {
    original,
    cleanedQuery: cleaned,
    bingFocusedQuery,
    intent,
    isWeatherQuery,
    wantsCalendar,
    tokens: matchTokens,
    coreTokens,
    topicTokens,
  };
}

/**
 * Unwrap Bing News apiclick.aspx, Bing Web /ck/a base64url, Baidu/DDG/360 redirects,
 * and strip tracking parameters to return a clean target URL.
 */
export function unwrapRedirectUrl(rawUrl) {
  let current = String(rawUrl || '')
    .replace(/&amp;/g, '&')
    .trim();
  if (!current) return '';
  if (current.startsWith('//')) current = `https:${current}`;

  for (let hop = 0; hop < 3; hop++) {
    let parsed;
    try {
      parsed = new URL(current);
    } catch {
      return '';
    }

    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    let next = '';

    // 1. Bing News apiclick.aspx?...&url=<encoded>
    if (host.endsWith('bing.com') && pathname.includes('apiclick.aspx')) {
      const target = parsed.searchParams.get('url');
      if (target && /^https?:\/\//i.test(target)) {
        next = target;
      }
    }

    // 2. Bing Web /ck/a?...&u=a1<base64url>
    if (!next && host.endsWith('bing.com') && pathname.includes('/ck/a')) {
      const uParam = parsed.searchParams.get('u') || '';
      if (uParam) {
        const b64Raw = uParam.startsWith('a1') ? uParam.slice(2) : uParam;
        try {
          const normalizedB64 = b64Raw.replace(/-/g, '+').replace(/_/g, '/');
          const padLen = (4 - (normalizedB64.length % 4)) % 4;
          const decoded = Buffer.from(normalizedB64 + '='.repeat(padLen), 'base64').toString('utf8');
          if (/^https?:\/\//i.test(decoded)) {
            next = decoded;
          }
        } catch {
          // ignore malformed base64
        }
      }
    }

    // 3. DuckDuckGo / generic search redirectors
    if (
      !next &&
      (host.includes('duckduckgo.com') ||
        host.endsWith('bing.com') ||
        host.endsWith('sogou.com') ||
        host.endsWith('so.com') ||
        host.endsWith('google.com'))
    ) {
      for (const key of ['uddg', 'url', 'target', 'ru', 'r']) {
        const candidate = parsed.searchParams.get(key);
        if (candidate && /^https?:\/\//i.test(candidate)) {
          next = candidate;
          break;
        }
      }
    }

    if (next && next !== current) {
      current = next.trim();
    } else {
      break;
    }
  }

  try {
    const finalUrl = new URL(current);
    if (finalUrl.protocol !== 'http:' && finalUrl.protocol !== 'https:') {
      return '';
    }
    const keysToDelete = [];
    for (const [k] of finalUrl.searchParams.entries()) {
      const lower = k.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      finalUrl.searchParams.delete(k);
    }
    return finalUrl.toString();
  } catch {
    return '';
  }
}

function isSpamOrBlockedUrl(url, title = '') {
  if (!url || !/^https?:\/\//i.test(url)) return true;
  if (String(title || '').trim().length < 3) return true;

  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    const path = u.pathname.toLowerCase();

    if (SPAM_HOST_PREFIXES.some((p) => host.startsWith(p))) return true;
    if (SPAM_DOMAIN_PATTERNS.some((p) => host.includes(p))) return true;

    // Un-unwrapped redirect / ad click / internal search engine meta-pages
    if (
      host.endsWith('bing.com') &&
      (path.includes('/aclick') ||
        path.includes('/ck/a') ||
        path.includes('apiclick.aspx') ||
        path.startsWith('/search') ||
        path.startsWith('/images'))
    ) {
      return true;
    }
    if (
      host.endsWith('baidu.com') &&
      (path.includes('/baidu.php') || path.includes('/link') || path === '/s')
    ) {
      return true;
    }
    if (
      host === 'so.com' ||
      host === 'www.so.com' ||
      host === 'news.so.com' ||
      host === 'image.so.com' ||
      host === 'video.so.com'
    ) {
      return true;
    }
    if (/^\/(login|signin|sign-in|register|passport)(\/|$)/i.test(path)) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function safeHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function matchesDomainList(host, list) {
  return list.some((d) => host === d || host.endsWith(`.${d}`));
}

function normalizeUrlForDedup(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return `${host}${path}${u.search}`;
  } catch {
    return String(url || '').toLowerCase();
  }
}

function titleBigramSet(title) {
  const clean = String(title || '')
    .toLowerCase()
    .replace(/\d{4}年\d{1,2}月\d{1,2}日\d{0,2}时?/g, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '');
  const set = new Set();
  if (clean.length < 2) {
    if (clean) set.add(clean);
    return set;
  }
  for (let i = 0; i < clean.length - 1; i++) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

function titleSimilarity(a, b) {
  const sa = titleBigramSet(a);
  const sb = titleBigramSet(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const tok of sa) {
    if (sb.has(tok)) inter++;
  }
  return (2 * inter) / (sa.size + sb.size);
}

/**
 * Parse standard ISO/RFC dates AND Chinese relative dates ("2天前", "前天11:40", "1小时前", "2026年12月15日").
 */
export function parsePublishedAt(rawDate) {
  const s = String(rawDate || '').trim();
  if (!s) return null;

  const now = Date.now();

  if (/刚刚|刚才/.test(s)) {
    return new Date(now).toISOString();
  }
  let m = s.match(/(\d+)\s*分钟前/);
  if (m) {
    return new Date(now - Number(m[1]) * 60_000).toISOString();
  }
  m = s.match(/(\d+)\s*小时前/);
  if (m) {
    return new Date(now - Number(m[1]) * 3_600_000).toISOString();
  }
  m = s.match(/(\d+)\s*天前/);
  if (m) {
    return new Date(now - Number(m[1]) * 86_400_000).toISOString();
  }
  if (s.includes('昨天')) {
    return new Date(now - 86_400_000).toISOString();
  }
  if (s.includes('前天')) {
    return new Date(now - 2 * 86_400_000).toISOString();
  }

  m = s.match(/(\d{4})[年\-/](\d{1,2})[月\-/](\d{1,2})/);
  if (m) {
    const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}T00:00:00Z`;
    const ts = Date.parse(iso);
    if (Number.isFinite(ts)) return new Date(ts).toISOString();
  }

  m = s.match(/(\d{1,2})月(\d{1,2})日/);
  if (m) {
    const nowDate = new Date(now);
    let year = nowDate.getUTCFullYear();
    const candidate = Date.UTC(year, Number(m[1]) - 1, Number(m[2]));
    if (candidate > now + 86_400_000 * 7) {
      year -= 1;
    }
    return new Date(Date.UTC(year, Number(m[1]) - 1, Number(m[2]))).toISOString();
  }

  const ts = Date.parse(s);
  if (Number.isFinite(ts)) {
    return new Date(ts).toISOString();
  }
  return null;
}

// ============================================================
// Search Providers
// ============================================================

async function searchBocha(query) {
  const key = process.env.BOCHA_API_KEY;
  if (!key) return [];
  const resp = await fetch('https://api.bochaai.com/v1/web-search', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, summary: true, count: 8 }),
    signal: AbortSignal.timeout(7000),
  });
  if (!resp.ok) return [];
  const data = await resp.json();
  const list = data?.data?.webPages?.value || [];
  return list
    .map((item) => {
      const url = unwrapRedirectUrl(item.url);
      return {
        title: String(item.name || '').trim(),
        snippet: String(item.summary || item.snippet || '').trim().slice(0, 240),
        url,
        source: String(item.siteName || safeHost(url) || 'Bocha').trim(),
        publishedAt: parsePublishedAt(item.datePublished || item.dateLastCrawled),
        provider: 'bocha',
      };
    })
    .filter((r) => !isSpamOrBlockedUrl(r.url, r.title));
}

async function searchTavily(query) {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return [];
  const resp = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: key, query, max_results: 8, search_depth: 'basic' }),
    signal: AbortSignal.timeout(7000),
  });
  if (!resp.ok) return [];
  const data = await resp.json();
  return (data?.results || [])
    .map((item) => {
      const url = unwrapRedirectUrl(item.url);
      return {
        title: String(item.title || '').trim(),
        snippet: String(item.content || '').trim().slice(0, 240),
        url,
        source: safeHost(url) || 'Tavily',
        publishedAt: parsePublishedAt(item.published_date),
        provider: 'tavily',
      };
    })
    .filter((r) => !isSpamOrBlockedUrl(r.url, r.title));
}

/**
 * 360 Search (so.com) — excels at Chinese compound queries and exposes real target URLs in `data-mdurl`.
 */
async function search360Web(query) {
  const endpoint = `https://www.so.com/s?q=${encodeURIComponent(query)}`;
  const resp = await fetch(endpoint, {
    headers: DEFAULT_HEADERS,
    signal: AbortSignal.timeout(6500),
  });
  if (!resp.ok) return [];
  const html = await resp.text();
  const blocks = html.split(/<li[^>]*class="[^"]*\bres-list\b[^"]*"/i).slice(1);
  const results = [];

  for (const rawBlock of blocks.slice(0, 12)) {
    const block = rawBlock.slice(0, 5000);
    const h3Match = block.match(/<h3[^>]*>[\s\S]*?<a([^>]*)>([\s\S]*?)<\/a>/i);
    if (!h3Match) continue;

    const attrs = h3Match[1] || '';
    const title = decodeHtmlEntities(h3Match[2]);

    const mdurlMatch = attrs.match(/data-mdurl="([^"]+)"/i);
    const hrefMatch = attrs.match(/href="([^"]+)"/i);
    const rawUrl = mdurlMatch?.[1] || hrefMatch?.[1] || '';
    const url = unwrapRedirectUrl(rawUrl);
    if (isSpamOrBlockedUrl(url, title)) continue;

    // Extract clean summary & date
    let snippet = '';
    const sumMatch =
      block.match(/<span[^>]*data-result-summary[^>]*>([\s\S]*?)<\/span>/i) ||
      block.match(/<p[^>]*class="[^"]*\bres-desc\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i) ||
      block.match(/<div[^>]*class="[^"]*\bres-rich\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (sumMatch) {
      snippet = decodeHtmlEntities(sumMatch[1])
        .replace(/^\d+(?:分钟|小时|天)前\s*[-·]\s*/g, '')
        .replace(/^\d{4}年\d{1,2}月\d{1,2}日\s*[-·]\s*/g, '')
        .slice(0, 240);
    }

    const dateSpan = block.match(/<span[^>]*class="[^"]*g-c-gray[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const publishedAt = parsePublishedAt(dateSpan ? decodeHtmlEntities(dateSpan[1]) : title);

    const citeMatch = block.match(/<cite[^>]*>([\s\S]*?)<\/cite>/i);
    const citeText = citeMatch ? decodeHtmlEntities(citeMatch[1]).split(/\s+/)[0] : '';

    results.push({
      title,
      snippet,
      url,
      source: citeText && citeText.length <= 30 ? citeText : safeHost(url) || '360搜索',
      publishedAt,
      provider: 'so360',
    });
  }
  return results;
}

/**
 * Baidu News HTML — strong for Chinese real-time news with direct real article URLs.
 */
async function searchBaiduNews(query) {
  const endpoint = `https://www.baidu.com/s?tn=news&rtt=1&bsst=1&cl=2&wd=${encodeURIComponent(query)}`;
  const resp = await fetch(endpoint, {
    headers: DEFAULT_HEADERS,
    signal: AbortSignal.timeout(6500),
  });
  if (!resp.ok) return [];
  const html = await resp.text();
  const blocks = html.split(/<div[^>]*class="[^"]*\bresult-op\b[^"]*"/i).slice(1);
  const results = [];

  for (const rawBlock of blocks.slice(0, 12)) {
    const block = rawBlock.slice(0, 5000);
    // Skip Baidu sidebar hotboard widgets
    if (/tpl="right_toplist/i.test(block)) continue;

    const h3Match = block.match(/<h3[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!h3Match) continue;

    const url = unwrapRedirectUrl(h3Match[1]);
    const title = decodeHtmlEntities(h3Match[2]);
    if (isSpamOrBlockedUrl(url, title)) continue;

    const snpMatch = block.match(/<span[^>]*class="[^"]*c-font-normal[^"]*c-color-text[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const snippet = snpMatch ? decodeHtmlEntities(snpMatch[1]).slice(0, 240) : '';

    const srcMatch =
      block.match(/aria-label="新闻来源[：:]([^"]+)"/i) ||
      block.match(/<span[^>]*class="[^"]*c-color-gray\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const timeMatch = block.match(/<span[^>]*class="[^"]*c-color-gray2\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i);

    const timeText = timeMatch ? decodeHtmlEntities(timeMatch[1]) : '';
    const publishedAt = parsePublishedAt(timeText);
    let source = srcMatch ? decodeHtmlEntities(srcMatch[1]) : '';
    // Avoid using timestamp string as source name
    if (!source || source === timeText || /(\d+(分钟|小时|天)前|昨天|前天|\d+月\d+日)/.test(source)) {
      source = safeHost(url) || '百度资讯';
    }

    results.push({
      title,
      snippet,
      url,
      source,
      publishedAt,
      provider: 'baidu_news',
    });
  }
  return results;
}

async function searchBingNewsRss(query) {
  const endpoint = `https://cn.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&mkt=zh-CN&setlang=zh-Hans`;
  const resp = await fetch(endpoint, {
    headers: DEFAULT_HEADERS,
    signal: AbortSignal.timeout(5500),
  });
  if (!resp.ok) return [];
  const xml = await resp.text();
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  const results = [];

  for (const item of items.slice(0, 10)) {
    const rawTitle = extractXmlTag(item, 'title');
    const rawLink = extractXmlTagRaw(item, 'link');
    const snippet = extractXmlTag(item, 'description');
    const pubDate = extractXmlTag(item, 'pubDate');
    const newsSource =
      extractXmlTag(item, 'News:Source') ||
      extractXmlTag(item, 'news:Source') ||
      extractXmlTag(item, 'source');

    const url = unwrapRedirectUrl(rawLink);
    if (isSpamOrBlockedUrl(url, rawTitle)) continue;

    let cleanTitle = rawTitle;
    if (newsSource && cleanTitle.endsWith(` - ${newsSource}`)) {
      cleanTitle = cleanTitle.slice(0, -(` - ${newsSource}`).length).trim();
    }

    results.push({
      title: cleanTitle,
      snippet: snippet.slice(0, 240),
      url,
      source: newsSource || safeHost(url) || 'Bing News',
      publishedAt: parsePublishedAt(pubDate),
      provider: 'bing_news',
    });
  }
  return results;
}

async function searchBingWebHtml(query) {
  const endpoint = `https://cn.bing.com/search?q=${encodeURIComponent(query)}&mkt=zh-CN&setlang=zh-Hans&ensearch=0&count=10`;
  const resp = await fetch(endpoint, {
    headers: DEFAULT_HEADERS,
    signal: AbortSignal.timeout(6500),
  });
  if (!resp.ok) return [];
  const html = await resp.text();
  const results = [];

  const blocks = html.split(/<li[^>]*class="[^"]*\bb_algo\b[^"]*"[^>]*>/i).slice(1);

  for (const rawBlock of blocks.slice(0, 12)) {
    const block = rawBlock.slice(0, 6000);
    const h2Match = block.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/h2>/i);
    if (!h2Match) continue;

    const rawHref = h2Match[1];
    const title = decodeHtmlEntities(h2Match[2]);
    const url = unwrapRedirectUrl(rawHref);
    if (isSpamOrBlockedUrl(url, title)) continue;

    let snippet = '';
    const capMatch =
      block.match(/<div[^>]*class="[^"]*\bb_caption\b[^"]*"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
      block.match(/<p[^>]*class="[^"]*\bb_lineclamp\d*\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i) ||
      block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    if (capMatch) {
      snippet = decodeHtmlEntities(capMatch[1])
        .replace(/阅读更多\s*$/g, '')
        .slice(0, 240);
    }

    const publishedAt = parsePublishedAt(snippet);

    results.push({
      title,
      snippet,
      url,
      source: safeHost(url) || 'Bing',
      publishedAt,
      provider: 'bing_web_html',
    });
  }
  return results;
}

async function searchBingWebRss(query) {
  const endpoint = `https://cn.bing.com/search?q=${encodeURIComponent(query)}&format=rss&mkt=zh-CN`;
  const resp = await fetch(endpoint, {
    headers: DEFAULT_HEADERS,
    signal: AbortSignal.timeout(6000),
  });
  if (!resp.ok) return [];
  const xml = await resp.text();
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  const results = [];

  for (const item of items.slice(0, 10)) {
    const title = extractXmlTag(item, 'title');
    const rawLink = extractXmlTagRaw(item, 'link');
    const snippet = extractXmlTag(item, 'description');
    const pubDate = extractXmlTag(item, 'pubDate');
    const url = unwrapRedirectUrl(rawLink);
    if (isSpamOrBlockedUrl(url, title)) continue;

    results.push({
      title,
      snippet: snippet.slice(0, 240),
      url,
      source: safeHost(url) || 'Bing',
      publishedAt: parsePublishedAt(pubDate || snippet),
      provider: 'bing_web_rss',
    });
  }
  return results;
}

async function searchEncyclopediaSources(query) {
  const scoped = `${query} (site:baike.baidu.com OR site:zhihu.com OR site:zh.wikipedia.org)`;
  const tasks = [
    searchBingWebRss(scoped).then((items) =>
      items.map((it) => ({ ...it, provider: 'encyclopedia_bing' }))
    ),
    (async () => {
      const endpoint = `https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=3&format=json&utf8=1`;
      const resp = await fetch(endpoint, {
        headers: DEFAULT_HEADERS,
        signal: AbortSignal.timeout(3500),
      });
      if (!resp.ok) return [];
      const data = await resp.json();
      return (data?.query?.search || []).map((row) => ({
        title: `${row.title} - 维基百科`,
        snippet: decodeHtmlEntities(row.snippet || '').slice(0, 240),
        url: `https://zh.wikipedia.org/wiki/${encodeURIComponent(String(row.title || '').replace(/\s+/g, '_'))}`,
        source: 'zh.wikipedia.org',
        publishedAt: parsePublishedAt(row.timestamp),
        provider: 'wikipedia',
      }));
    })().catch(() => []),
  ];

  const settled = await Promise.allSettled(tasks);
  const out = [];
  for (const s of settled) {
    if (s.status === 'fulfilled' && Array.isArray(s.value)) {
      out.push(...s.value);
    }
  }
  return out;
}

// ============================================================
// Scoring & Deduplication
// ============================================================

function scoreResult(item, queryInfo) {
  const { cleanedQuery, intent, isWeatherQuery, wantsCalendar, topicTokens, coreTokens, tokens } = queryInfo;
  const titleLower = String(item.title || '').toLowerCase();
  const snippetLower = String(item.snippet || '').toLowerCase();
  const combined = `${titleLower} ${snippetLower}`;
  const host = safeHost(item.url);

  // Hard filter almanac / calendar noise unless user asked for lunar calendar
  if (!wantsCalendar) {
    if (CALENDAR_NOISE_HOSTS.some((p) => host.includes(p))) return -999;
    if (/(农历几月几日|今日黄历|老黄历|黄道吉日|历史上的今天)/.test(item.title)) return -999;
  }

  let score = 0;

  // 1. Provider base quality
  if (item.provider === 'bocha' || item.provider === 'tavily') score += 22;
  else if (item.provider === 'bing_news' || item.provider === 'baidu_news') {
    score += intent === 'news' ? 16 : 6;
  } else if (item.provider === 'so360') score += 14;
  else if (item.provider === 'bing_web_html') score += 13;
  else if (item.provider === 'bing_web_rss') score += 10;
  else if (item.provider === 'encyclopedia_bing' || item.provider === 'wikipedia') {
    score += intent === 'encyclopedia' ? 18 : 8;
  }

  // 2. Topic keyword coverage (non-temporal core words weigh heaviest!)
  let topicTitleHits = 0;
  let topicAnyHits = 0;
  for (const tok of topicTokens) {
    const inTitle = titleLower.includes(tok);
    const inSnippet = snippetLower.includes(tok);
    if (inTitle) {
      topicTitleHits++;
      topicAnyHits++;
      score += 20;
    } else if (inSnippet) {
      topicAnyHits++;
      score += 10;
    }
  }

  // Temporal / secondary core tokens
  for (const tok of coreTokens) {
    if (topicTokens.includes(tok)) continue;
    if (titleLower.includes(tok)) score += 6;
    else if (snippetLower.includes(tok)) score += 3;
  }

  // Bigram sub-token coverage
  let subHits = 0;
  for (const tok of tokens) {
    if (topicTokens.includes(tok) || coreTokens.includes(tok)) continue;
    if (titleLower.includes(tok)) {
      subHits++;
      score += 5;
    } else if (snippetLower.includes(tok)) {
      subHits++;
      score += 2;
    }
  }

  // Coverage ratio bonus / zero-topic penalty
  if (topicTokens.length > 0) {
    const coverage = topicAnyHits / topicTokens.length;
    if (coverage >= 0.99) {
      score += 28;
    } else if (coverage >= 0.65) {
      score += 14;
    } else if (topicAnyHits === 0) {
      // Matched zero real topic tokens — heavily demote!
      score -= 45;
    }
  } else if (subHits === 0) {
    score -= 25;
  }

  // Exact cleaned phrase in title
  const compactClean = cleanedQuery.toLowerCase().replace(/\s+/g, '');
  const compactTitle = titleLower.replace(/\s+/g, '');
  if (compactClean.length >= 4 && compactTitle.includes(compactClean)) {
    score += 18;
  }

  // 3. Authoritative domain boost
  if (matchesDomainList(host, TIER1_DOMAINS)) {
    score += 16;
  } else if (matchesDomainList(host, TIER2_DOMAINS)) {
    score += 10;
  }

  // Weather domain relevance boost
  if (isWeatherQuery) {
    if (matchesDomainList(host, WEATHER_DOMAINS)) score += 22;
    if (/(天气|预报|穿衣|气温|温度)/.test(item.title)) score += 16;
    else score -= 24;
  }

  // Encyclopedia boost
  if (
    intent === 'encyclopedia' &&
    (host.includes('baike.baidu.com') || host.includes('wikipedia.org') || host.includes('zhihu.com'))
  ) {
    score += 14;
  }

  // 4. Freshness boost (especially for 'news', weather, or '最新'/'今天')
  const wantsFresh =
    intent === 'news' || isWeatherQuery || /(今天|今日|最新|刚刚|2026|明天)/.test(cleanedQuery);
  if (item.publishedAt) {
    const ageHours = (Date.now() - Date.parse(item.publishedAt)) / 3600000;
    if (ageHours >= -12 && ageHours <= 48) {
      score += wantsFresh ? 20 : 6;
    } else if (ageHours > 48 && ageHours <= 24 * 7) {
      score += wantsFresh ? 12 : 3;
    } else if (ageHours > 24 * 60 && wantsFresh) {
      score -= isWeatherQuery ? 48 : 22;
    } else if (ageHours > 24 * 30 && wantsFresh) {
      score -= isWeatherQuery ? 28 : 10;
    }
  }

  if (wantsFresh) {
    const staleYears = ['2020', '2021', '2022', '2023', '2024'];
    for (const y of staleYears) {
      if (titleLower.includes(y) && !cleanedQuery.includes(y)) {
        score -= 14;
        break;
      }
    }
  }

  // 5. URL depth & snippet richness hygiene
  try {
    const u = new URL(item.url);
    if (u.pathname === '/' || u.pathname === '') {
      score -= 8;
    }
  } catch {
    // ignore
  }
  if (!item.snippet || item.snippet.length < 15) {
    score -= 6;
  }

  // Prefer Chinese-language results when query is predominantly Chinese
  const queryHasCjk = /[\u4e00-\u9fff]/.test(cleanedQuery);
  const resultHasCjk = /[\u4e00-\u9fff]/.test(combined);
  if (queryHasCjk && !resultHasCjk && topicTitleHits === 0) {
    score -= 14;
  }

  return Math.round(score);
}

function deduplicateAndRank(candidates, queryInfo, limit = 6) {
  const scored = candidates
    .map((item) => ({
      title: String(item.title || '').trim(),
      snippet: String(item.snippet || '').trim(),
      url: item.url,
      source: String(item.source || safeHost(item.url) || 'Web').trim(),
      publishedAt: item.publishedAt || null,
      score: scoreResult(item, queryInfo),
    }))
    .filter((item) => item.score > -100)
    .sort((a, b) => b.score - a.score);

  const seenUrls = new Set();
  const hostCounts = new Map();
  const kept = [];

  for (const item of scored) {
    const normUrl = normalizeUrlForDedup(item.url);
    if (seenUrls.has(normUrl)) continue;

    // Limit max 2 items per exact host so one site's hourly feed doesn't drown out diversity
    const host = safeHost(item.url);
    const prevHostCount = hostCounts.get(host) || 0;
    if (host && prevHostCount >= 2) continue;

    // Deduplicate near-identical headlines (> 65% similarity)
    const isNearDup = kept.some((existing) => titleSimilarity(existing.title, item.title) > 0.65);
    if (isNearDup) continue;

    seenUrls.add(normUrl);
    if (host) hostCounts.set(host, prevHostCount + 1);
    kept.push(item);
    if (kept.length >= limit) break;
  }

  return kept;
}

// ============================================================
// Public Entrypoint
// ============================================================

export async function runSmartSearch(rawQuery, options = {}) {
  const limit = Math.max(1, Math.min(10, Number(options.limit) || 6));
  const queryInfo = cleanSearchQuery(rawQuery);
  const q = queryInfo.cleanedQuery;
  const bingQ = queryInfo.bingFocusedQuery || q;

  if (!q) {
    return {
      ok: false,
      query: String(rawQuery || ''),
      cleanedQuery: '',
      intent: 'web',
      topUrl: '',
      topTitle: '',
      results: [],
    };
  }

  const providerTasks = [];

  // Optional premium API keys first (in parallel)
  if (process.env.BOCHA_API_KEY) {
    providerTasks.push(searchBocha(q));
  }
  if (process.env.TAVILY_API_KEY) {
    providerTasks.push(searchTavily(q));
  }

  // Parallel China-accessible high-precision sources tailored to intent
  if (queryInfo.intent === 'news') {
    providerTasks.push(search360Web(q));
    providerTasks.push(searchBaiduNews(bingQ));
    providerTasks.push(searchBingNewsRss(bingQ));
    providerTasks.push(searchBingWebHtml(bingQ));
    providerTasks.push(searchBingWebRss(bingQ));
  } else if (queryInfo.intent === 'encyclopedia') {
    providerTasks.push(search360Web(q));
    providerTasks.push(searchBingWebHtml(bingQ));
    providerTasks.push(searchBingWebRss(bingQ));
    providerTasks.push(searchEncyclopediaSources(q));
  } else {
    providerTasks.push(search360Web(q));
    providerTasks.push(searchBingWebHtml(bingQ));
    providerTasks.push(searchBingWebRss(bingQ));
    if (!queryInfo.isWeatherQuery) {
      providerTasks.push(searchBaiduNews(bingQ));
    }
  }

  const settled = await Promise.allSettled(providerTasks);
  const allCandidates = [];
  for (const res of settled) {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      allCandidates.push(...res.value);
    }
  }

  const results = deduplicateAndRank(allCandidates, queryInfo, limit);
  const top = results[0] || null;

  return {
    ok: results.length > 0,
    query: queryInfo.original,
    cleanedQuery: queryInfo.cleanedQuery,
    intent: queryInfo.intent,
    topUrl: top?.url || `https://cn.bing.com/search?q=${encodeURIComponent(bingQ)}`,
    topTitle: top?.title || queryInfo.cleanedQuery,
    results,
  };
}

// ============================================================
// Deep Webpage Reader (V3.0) with SSRF Protection
// ============================================================

function isBlockedPrivateHost(hostname) {
  const host = String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === 'localhost.' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::'
  ) {
    return true;
  }

  // Handle IPv4-mapped IPv6 like ::ffff:127.0.0.1
  const ipv4Candidate = host.startsWith('::ffff:') ? host.slice(7) : host;

  // Check IPv4 private / loopback / link-local ranges
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ipv4Candidate)) {
    const parts = ipv4Candidate.split('.').map(Number);
    if (parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // Block IPv6 unique local (fc00::/7) and link-local (fe80::/10)
  if (host.includes(':')) {
    if (/^(fc|fd|fe8|fe9|fea|feb)/i.test(host)) return true;
  }

  return false;
}

function validatePublicHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: '无效的网页链接格式' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: '仅支持 http:// 或 https:// 协议的公开网页' };
  }
  if (isBlockedPrivateHost(parsed.hostname)) {
    return { ok: false, error: '出于安全限制，禁止访问内网或本机地址' };
  }
  return { ok: true, url: parsed.toString() };
}

/**
 * Fetches and extracts clean readable text from a public HTTP(S) webpage (max 2800 chars).
 * Protects against SSRF on private/localhost ranges and enforces a 7s timeout.
 */
export async function fetchReadableWebpage(rawUrl) {
  const check = validatePublicHttpUrl(rawUrl);
  if (!check.ok) {
    return { ok: false, url: String(rawUrl || ''), error: check.error };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const resp = await fetch(check.url, {
      headers: DEFAULT_HEADERS,
      redirect: 'follow',
      signal: controller.signal,
    });

    const finalUrl = resp.url || check.url;
    const finalCheck = validatePublicHttpUrl(finalUrl);
    if (!finalCheck.ok) {
      return { ok: false, url: check.url, error: '重定向目标命中安全拦截策略' };
    }

    if (!resp.ok) {
      return { ok: false, url: finalUrl, error: `网页返回错误状态码 HTTP ${resp.status}` };
    }

    const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
    if (contentType && !/(text\/|application\/xhtml|application\/xml|application\/json)/.test(contentType)) {
      return { ok: false, url: finalUrl, error: `不支持的网页内容类型：${contentType.split(';')[0]}` };
    }

    const rawHtml = (await resp.text()).slice(0, 600_000);
    const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).slice(0, 140) : safeHost(finalUrl) || '网页正文';

    const cleanedHtml = rawHtml
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ')
      .replace(/<(script|style|svg|noscript|nav|footer|iframe|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/?(?:p|div|section|article|main|br|li|tr|h[1-6]|blockquote)\b[^>]*>/gi, '\n');

    const decoded = decodeHtmlEntities(cleanedHtml)
      .replace(/\s+/g, ' ')
      .trim();

    const maxChars = 2800;
    const truncated = decoded.length > maxChars;
    const content = truncated ? `${decoded.slice(0, maxChars)}…` : decoded;

    if (!content) {
      return { ok: false, url: finalUrl, title, error: '该网页未提取到可读正文（可能为纯动态渲染或需登录页面）' };
    }

    return {
      ok: true,
      url: check.url,
      finalUrl,
      source: safeHost(finalUrl),
      title,
      content,
      length: content.length,
      truncated,
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      url: check.url,
      error: isTimeout ? '网页读取超时（超过 7 秒）' : `读取网页失败：${err?.message || '网络异常'}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
