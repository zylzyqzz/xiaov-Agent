import { runSmartSearch } from './smartSearch.mjs';
import { buildVisionSummaryCardHtml } from './lifeCards.mjs';

/**
 * DeepSeek Native Multimodal Vision + Web Search Engine
 * Uses ONLY the configured DeepSeek endpoint (`DEEPSEEK_API_KEY`) for visual recognition & reasoning.
 * Never touches Alibaba DashScope (which is strictly reserved for voice TTS/ASR).
 */
export async function analyzeImageAndSearch({
  imageDataUrl,
  userPrompt = '',
  searchWeb = true,
  petName = '小V',
} = {}) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    throw new Error('未配置 DEEPSEEK_API_KEY，无法执行识图分析');
  }

  const baseUrl = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const model = process.env.DEEPSEEK_VISION_MODEL || process.env.DEEPSEEK_MODEL || 'deepseek-flash';

  const promptText = [
    userPrompt ? `主人拍/传了一张图并问：「${userPrompt}」` : '主人拍/传了一张图，请你仔细识别图片里的核心物体、文字、场景或商品，并给出实用解答。',
    '请严格输出合法 JSON（不要 markdown 代码块包裹），字段如下：',
    '{',
    '  "subject": "图片核心识别主体（简短 2-14 字）",',
    '  "category": "物体/商品/动植物/美食/截图文字/地标/代码/其他",',
    '  "summary": "用可爱灵动的口吻 2-3 句话直接回答主人（适合直接语音播报）",',
    '  "highlights": ["关键细节1", "关键细节2", "关键细节3"],',
    '  "searchQuery": "如果需要补充最新资讯/价格/百科，给出最精炼的 2-6 个中文检索词；若纯文字截图无需联网则留空字符串"',
    '}',
  ].join('\n');

  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      max_tokens: 650,
      messages: [
        {
          role: 'system',
          content: `你是随身数字生命「${petName}」，具备精准的识图与信息提炼能力。只返回纯 JSON 对象。`,
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: promptText },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(35_000),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`DeepSeek 识图接口错误 HTTP ${resp.status}: ${errText.slice(0, 180)}`);
  }

  const data = await resp.json();
  const raw = String(data?.choices?.[0]?.message?.content || '').trim();
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  let parsed = {
    subject: '图片识别结果',
    category: '智能识图',
    summary: raw || '我看到这张图啦，看起来很有意思呢！',
    highlights: [],
    searchQuery: '',
  };
  if (jsonMatch) {
    try {
      const obj = JSON.parse(jsonMatch[0]);
      parsed = {
        subject: String(obj.subject || '图片识别结果').trim(),
        category: String(obj.category || '智能识图').trim(),
        summary: String(obj.summary || '').trim() || raw,
        highlights: Array.isArray(obj.highlights)
          ? obj.highlights.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 5)
          : [],
        searchQuery: String(obj.searchQuery || '').trim(),
      };
    } catch {
      // keep raw summary fallback
    }
  }

  let webResults = [];
  if (searchWeb && parsed.searchQuery) {
    try {
      const sr = await runSmartSearch(parsed.searchQuery, { limit: 4 });
      webResults = sr.results || [];
    } catch {
      webResults = [];
    }
  }

  const cardTitle = `AI 识图 · ${parsed.subject.slice(0, 14)}`;
  const cardHtml = buildVisionSummaryCardHtml({
    subject: parsed.subject,
    category: parsed.category,
    summary: parsed.summary,
    highlights: parsed.highlights,
    searchQuery: parsed.searchQuery,
    webResults,
  });

  return {
    ok: true,
    ...parsed,
    webResults,
    cardTitle,
    cardHtml,
    actionBadge: `AI 识图 · ${parsed.subject.slice(0, 12)}`,
  };
}
