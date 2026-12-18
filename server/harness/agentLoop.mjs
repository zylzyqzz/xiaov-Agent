import crypto from 'node:crypto';
import {
  buildMemoryContext,
  CLIENT_TOOL_NAMES,
  executeTool,
  getToolDefinitionsForProfile,
} from './toolRegistry.mjs';
import { getTasks } from './store.mjs';
import { appendChatTurns, autoExtractMemoriesFromText } from './memoryEngine.mjs';
import { runViaDsh } from './dshBridge.mjs';
import { synthesizeQwen3Tts } from '../voice/qwen3Tts.mjs';
import { getStageSpec, normalizeSpeciesId } from '../evolution/speciesCatalog.mjs';
import { awardXp, getEffectiveStageLevel, getEvolutionState } from '../evolution/xpStore.mjs';
import { getCurrentTenantId, runWithTenant, sanitizeTenantId } from './tenantContext.mjs';
import {
  appendSessionEvent,
  deriveConversationMessages,
  maybeCompactSession,
  spillLargeText,
} from './sessionStore.mjs';
import { evaluateToolRisk } from './interactionGate.mjs';
import { getSkillPromptCatalog } from './skillsCatalog.mjs';

const CLIENT_TOOL_TURN_TTL_MS = 60_000;
const INTERACTION_TURN_TTL_MS = 120_000;
const MAX_REACT_STEPS = 8;
const DEEPSEEK_STREAM_TIMEOUT_MS = 55_000;
const DEEPSEEK_MAX_RETRIES = 2;
const RETRY_BACKOFF_MS = [650, 1600];
const RETRYABLE_HTTP_STATUS = new Set([429, 500, 502, 503, 504]);

const TOOL_PROGRESS_LABELS = {
  web_search_and_open: '正在全网精准检索并筛选来源…',
  fetch_and_read_url: '正在精读网页正文内容…',
  get_live_weather: '正在拉取实时天气与未来三天预报…',
  log_expense: '正在记账入库并生成账单卡片…',
  query_ledger_report: '正在统计分类账单与消费趋势…',
  start_focus_timer: '正在为你开启专注番茄钟…',
  manage_tasks: '正在同步待办清单…',
  add_task: '正在为你记录待办事项…',
  create_task: '正在为你记录待办事项…',
  update_task: '正在更新待办进度…',
  remember_fact: '正在写入长期记忆图谱…',
  remember_memory: '正在写入长期记忆图谱…',
  render_life_card: '正在排版精美液态玻璃卡片…',
  render_interactive_card: '正在生成互动卡片…',
  set_reminder: '正在设定准点提醒…',
  schedule_proactive_reminder: '正在安排准点提醒…',
  schedule_create: '正在创建持久定时计划…',
  schedule_list: '正在查看定时计划列表…',
  schedule_delete: '正在删除定时计划…',
  load_skill: '正在装载专业技能手册…',
  connector_list: '正在检查可用外部连接器…',
  connector_call: '正在调用外部连接器服务…',
  create_deliverable: '正在生成可交付成品文件…',
  search_chat_history: '正在检索历史对话记录…',
  read_spill: '正在调取落盘详情内容…',
  ask_user_question: '正在向主人确认关键细节…',
  phone_open_app: '正在手机端打开目标应用…',
  phone_ui_dump: '正在读取当前手机界面结构…',
  phone_tap: '正在手机端点击目标控件…',
  phone_swipe: '正在手机端滑动页面…',
  phone_input: '正在手机端输入文本内容…',
  phone_key: '正在发送手机系统按键…',
  phone_screenshot: '正在截取手机画面…',
  phone_contacts_search: '正在查找手机通讯录…',
  phone_call_log_read: '正在读取最近通话记录…',
  phone_get_location: '正在获取当前位置…',
  phone_clipboard_read: '正在读取剪贴板内容…',
  phone_clipboard_write: '正在写入手机剪贴板…',
  phone_system_control: '正在调节手机系统设置…',
};

const CLIENT_TOOL_DONE_LABELS = {
  phone_calendar_add: '已写入手机日历',
  phone_calendar_list: '已读取手机日程',
  phone_set_alarm: '已设定手机闹钟',
  phone_sms_read_digest: '已扫描快递/行程短信',
  phone_sms_draft: '已备好短信草稿',
  phone_dial_draft: '已打开拨号盘',
  phone_navigate: '已唤起地图导航',
  phone_device_status: '已感知手机状态',
  phone_open_app: '已打开手机应用',
  phone_ui_dump: '已读取手机界面',
  phone_tap: '已完成屏幕点击',
  phone_swipe: '已完成页面滑动',
  phone_input: '已完成文本输入',
  phone_key: '已执行系统按键',
  phone_screenshot: '已获取屏幕截图',
  phone_contacts_search: '已查到联系人',
  phone_call_log_read: '已读取通话记录',
  phone_get_location: '已获取当前定位',
  phone_clipboard_read: '已读取剪贴板',
  phone_clipboard_write: '已复制到剪贴板',
  phone_system_control: '已调节手机设置',
};

/**
 * In-memory suspended Client-Tool & Interaction turns.
 * System Prompt and full `messages` stay strictly server-side and are NEVER sent to mobile clients.
 */
const pendingTurns = new Map();

/**
 * Active running turns keyed by tenantId for mid-turn voice steering & abort.
 */
const activeTurnsByTenant = new Map();

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [turnId, entry] of pendingTurns.entries()) {
    if (entry.expiresAt <= now) {
      pendingTurns.delete(turnId);
    }
  }
}, 15_000);
if (typeof cleanupTimer.unref === 'function') {
  cleanupTimer.unref();
}

export function getPendingTurnCount() {
  return pendingTurns.size;
}

export function getActiveTurnStatus(tenantId) {
  const tid = sanitizeTenantId(tenantId || getCurrentTenantId());
  const active = activeTurnsByTenant.get(tid);
  if (!active) {
    return {
      active: false,
      tenantId: tid,
      pendingTurns: pendingTurns.size,
    };
  }
  return {
    active: true,
    tenantId: tid,
    turnId: active.turnId,
    stage: active.stage,
    currentTool: active.currentTool,
    startedAt: active.startedAt,
    elapsedMs: Date.now() - active.startedAt,
    queuedSteering: active.steeringQueue.length,
    partialTextLength: active.partialText.length,
    aborted: active.aborted,
    pendingTurns: pendingTurns.size,
  };
}

export function steerActiveTurn(tenantId, steeringText, { interruptCurrentStep = false } = {}) {
  const tid = sanitizeTenantId(tenantId || getCurrentTenantId());
  const active = activeTurnsByTenant.get(tid);
  if (!active || active.aborted) {
    return {
      ok: false,
      active: false,
      tenantId: tid,
      error: '当前没有正在执行的对话轮次',
    };
  }
  const cleanText = String(steeringText || '').trim();
  if (!cleanText) {
    return {
      ok: false,
      active: true,
      tenantId: tid,
      turnId: active.turnId,
      error: '纠偏内容不能为空',
    };
  }

  active.steeringQueue.push({
    text: cleanText,
    timestamp: Date.now(),
  });

  if (interruptCurrentStep && active.stepAbortController && !active.stepAbortController.signal.aborted) {
    active.stepSteerInterrupted = true;
    try {
      active.stepAbortController.abort(new Error('STEER_STEP_INTERRUPT'));
    } catch {
      // ignore abort race
    }
  }

  return {
    ok: true,
    active: true,
    tenantId: tid,
    turnId: active.turnId,
    queuedCount: active.steeringQueue.length,
  };
}

export function abortActiveTurn(tenantId) {
  const tid = sanitizeTenantId(tenantId || getCurrentTenantId());
  const active = activeTurnsByTenant.get(tid);
  if (!active) {
    return {
      ok: false,
      active: false,
      tenantId: tid,
      message: '当前没有正在运行的任务',
    };
  }

  active.aborted = true;
  try {
    active.abortController.abort(new Error('USER_ABORTED'));
  } catch {
    // ignore abort race
  }
  if (active.stepAbortController && !active.stepAbortController.signal.aborted) {
    try {
      active.stepAbortController.abort(new Error('USER_ABORTED'));
    } catch {
      // ignore abort race
    }
  }

  return {
    ok: true,
    active: true,
    tenantId: tid,
    turnId: active.turnId,
    partialText: active.partialText,
  };
}

function makeTurnId() {
  return `turn_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

const STAGE_DIRECTION_KEYWORD_RE =
  /(?:笑|眨|跳|蹦|歪头|点头|摇头|挥手|搓手|插兜|响指|甩|呆毛|尾巴|鼓肚子|擦汗|害羞|脸红|撇嘴|瞪|眯|凑近|哼|嘿|嘻|噗|咳|叹气|眨巴|拍胸|大拇指|比心|耸肩|托腮|叉腰|哈欠|懒腰|小声|嘀咕|得意|骄傲|开心|兴奋|委屈|认真|偷笑|坏笑|挑眉|墨镜|抱臂|扭|晃|转圈|鞠躬|敬礼|捂嘴|捂脸|摸头|蹭|扑|翻白眼|喘气|流汗|冒烟|星星眼|吐舌|眨眼|跺脚|招手|伸手|拍手|鼓掌|嘟嘴|鼓腮|仰头|低头|摆手|举手|比划|竖耳|摇尾|打滚|蹦跶|跳脚|眨了眨|看了看|顿了顿|轻声|嘀咕着|笑着|说着|想着|看着|盯着|眯眼|抿嘴|撇了撇|哼了一声|清了清嗓子|深吸|摊手|挠头|鼓气|炸毛|呼噜|摇晃|转身|起身|弯腰|拍拍|揉眼|摸摸|戳|呲牙|虎牙|推眼镜|推墨镜|拉围巾|小跑|冲刺|坐下|蹲下|漂浮|飘起|放光|闪烁|放电|噼啪|咔嚓|啪叽)/;

const STAGE_DIRECTION_SUFFIX_RE = /(?:着|了一下|了一声|的样子|脸|状)$/;

const FACTUAL_PAREN_RE =
  /^(?:v?\d+(?:\.\d+)*|\d+\s*(?:°C|℃|℉|%|km\/h|km|m|cm|mm|kg|g|元|块|点|分|秒|小时|天|月|日|年|px|MB|GB|KB|ms|s|min|h)|(?:今天|明天|后天|昨天|上午|下午|晚上|凌晨|周一|周二|周三|周四|周五|周六|周日|星期[一二三四五六日天]|UTC[+-]\d+)[^（）()]*)$/i;

function isStageDirectionText(inner) {
  const trimmed = String(inner || '').trim();
  if (!trimmed) return true;
  if (FACTUAL_PAREN_RE.test(trimmed)) return false;
  return STAGE_DIRECTION_KEYWORD_RE.test(trimmed) || STAGE_DIRECTION_SUFFIX_RE.test(trimmed);
}

export function stripStageDirections(text) {
  let s = String(text || '');
  if (!s) return '';

  // Handle **bold** first so double asterisks never leave stray `*` behind
  s = s.replace(/\*\*([^*\n]{1,80})\*\*/g, (_m, inner) =>
    inner.length <= 40 && isStageDirectionText(inner) ? '' : inner
  );

  // Strip markdown/roleplay single-asterisk actions like *挥手*, *挠头笑*, *打响指*
  s = s.replace(/\*[^*\n]{1,40}\*/g, '');

  // Strip Chinese & ASCII parenthetical stage/expression/action narration
  s = s.replace(/（([^（）\n]{1,36})）/g, (full, inner) =>
    isStageDirectionText(inner) ? '' : full
  );
  s = s.replace(/\(([^()\n]{1,36})\)/g, (full, inner) =>
    isStageDirectionText(inner) ? '' : full
  );

  // Clean stray spaces & orphan leading punctuation left after stripping
  s = s.replace(/[ \t]{2,}/g, ' ');
  s = s.replace(/[ \t]+([，。！？；：、,.!?;:])/g, '$1');
  s = s.replace(/([，。！？；：、])[ \t]+/g, '$1');
  s = s.replace(/^(\s*\[[a-z_]+\])[，,、；;：:\s]+/i, '$1 ');
  s = s.replace(/^[，,、；;：:\s]+/, '');
  s = s.replace(/(\n)[，,、；;：:\s]+/g, '$1');
  return s.trim();
}

function hasUnclosedTrailingStageMarker(raw) {
  const tail = String(raw || '').slice(-40);
  if (!tail) return false;
  if (tail.lastIndexOf('（') > tail.lastIndexOf('）')) return true;
  if (tail.lastIndexOf('(') > tail.lastIndexOf(')')) return true;
  const lastLine = tail.slice(tail.lastIndexOf('\n') + 1);
  const withoutPairedStars = lastLine
    .replace(/\*\*[^*\n]+\*\*/g, '')
    .replace(/\*[^*\n]+\*/g, '');
  if (withoutPairedStars.includes('*')) return true;
  return false;
}

function stripModelScratchpad(raw) {
  let s = String(raw || '');
  // 1. Strip any leaked synthetic tool-summary blocks if the model ever attempts to mimic them
  if (s.includes('[本轮已调用工具摘要]') && s.includes('[回复]')) {
    s = s.slice(s.lastIndexOf('[回复]') + 4);
  }
  s = s.replace(/\[本轮已调用工具摘要\][\s\S]*?(?=\[(?:speaking|curious|tsundere|celebrate)\]|$)/gi, '');
  // 2. Remove paired reasoning / thinking blocks that DeepSeek occasionally emits inline
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, '');
  s = s.replace(/<thinking>[\s\S]*?<\/thinking>/gi, '');
  s = s.replace(/\[thinking\][\s\S]*?\[\/thinking\]/gi, '');
  // If a closing tag remains after an unclosed prefix monologue, keep ONLY what follows it
  const lastClose = Math.max(
    s.toLowerCase().lastIndexOf('[/thinking]'),
    s.toLowerCase().lastIndexOf('</thinking>'),
    s.toLowerCase().lastIndexOf('</think>')
  );
  if (lastClose >= 0) {
    const closeTagMatch = s.slice(lastClose).match(/^(?:\[\/thinking\]|<\/thinking>|<\/think>)/i);
    if (closeTagMatch) {
      s = s.slice(lastClose + closeTagMatch[0].length);
    }
  }
  // 3. Strip fenced code blocks, raw HTML documents, inline JSON tool payloads & Markdown noise from voice replies
  s = s.replace(/```[\s\S]*?```/g, '');
  s = s.replace(/<!DOCTYPE\s+html[\s\S]*?(?:<\/html>|$)/gi, '');
  s = s.replace(/<(?:html|head|body|style|script|div|svg)\b[\s\S]*?<\/(?:html|head|body|style|script|div|svg)>/gi, '');
  s = s.replace(/^\s*[-*]\s*\[[a-z0-9_]+:(?:成功|失败)\][^\n]*$/gim, '');
  s = s.replace(/参数\s*=\s*\{[\s\S]*?\}\s*(?:->\s*[^\n]*)?/g, '');
  // Clean stray inline markdown formatting (`code`, ### headings) and roleplay stage directions
  s = s.replace(/`([^`]{1,80})`/g, '$1');
  s = s.replace(/^\s*#{1,6}\s+/gm, '');
  s = stripStageDirections(s);

  // If the model wrote internal monologue then emitted a mood tag mid-response, keep from the last mood tag onward
  const midMoodRegex = /\[(speaking|curious|tsundere|celebrate)\]/gi;
  let lastMoodMatch = null;
  let m;
  while ((m = midMoodRegex.exec(s)) !== null) {
    lastMoodMatch = m;
  }
  if (lastMoodMatch && lastMoodMatch.index > 0) {
    const prefix = s.slice(0, lastMoodMatch.index).trim();
    const after = s.slice(lastMoodMatch.index).trim();
    if (
      after.length >= 6 &&
      /(主人问|我这边|工具里|得老实说|语气保持|不能瞎编|需要调用|先思考|分析一下|本轮已调用)/.test(prefix)
    ) {
      s = after;
    }
  }
  return s.replace(/\n{3,}/g, '\n').trim();
}

function deduplicateRepeatedSentences(text) {
  const parts = String(text || '')
    .split(/(?<=[。！？!?])\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return String(text || '').trim();
  const kept = [];
  const norm = (str) => str.replace(/[\s，,。！？!?.、~～""''（）()]/g, '').toLowerCase();
  for (const part of parts) {
    const np = norm(part);
    if (!np) continue;
    const isDup = kept.some((prev) => {
      const nprev = norm(prev);
      if (nprev === np) return true;
      if (np.length >= 10 && nprev.length >= 10) {
        if (nprev.includes(np) || np.includes(nprev)) return true;
      }
      return false;
    });
    if (!isDup) kept.push(part);
  }
  return kept.join('');
}

function parseMoodAndText(raw) {
  const cleaned = stripModelScratchpad(raw);
  const m = cleaned.match(/^\s*\[(idle|listening|thinking|curious|speaking|tsundere|celebrate)\]\s*/i);
  if (!m) return { mood: 'speaking', text: deduplicateRepeatedSentences(cleaned) };
  const rawMood = m[1].toLowerCase();
  const mappedMood = rawMood === 'curious' ? 'thinking' : rawMood;
  const body = cleaned.slice(m[0].length).replace(/\[\/(?:thinking|curious|speaking|tsundere|celebrate)\]/gi, '').trim();
  return { mood: mappedMood, text: deduplicateRepeatedSentences(body) };
}

function hasUnclosedScratchpad(raw) {
  const s = String(raw || '');
  const lower = s.toLowerCase();
  const openXml = Math.max(lower.lastIndexOf('<think>'), lower.lastIndexOf('<thinking>'));
  const closeXml = Math.max(lower.lastIndexOf('</think>'), lower.lastIndexOf('</thinking>'));
  if (openXml >= 0 && openXml > closeXml) return true;
  // Detect fake tool-summary block before `[回复]`
  if (s.includes('[本轮已调用工具摘要]') && !s.includes('[回复]')) return true;
  // Detect unclosed fenced code block ```
  const fenceCount = (s.match(/```/g) || []).length;
  if (fenceCount % 2 === 1) return true;
  // Detect `[thinking]` used as a scratchpad block when followed by meta-monologue keywords
  const openBracket = lower.lastIndexOf('[thinking]');
  const closeBracket = lower.lastIndexOf('[/thinking]');
  if (openBracket >= 0 && openBracket > closeBracket) {
    const after = lower.slice(openBracket + 10);
    if (/(主人问|工具里|没有.*接口|语气保持|不能瞎编|得老实说|我这边)/.test(after)) {
      return true;
    }
  }
  return false;
}

function visibleCharLen(text) {
  return String(text || '')
    .replace(/[\s，,。！？；!?\n\r、"'“”‘’()（）[\]【】…·—\-~～*_`#]/g, '')
    .length;
}

function mergeEffectiveProfile(profile = {}, clientCapabilities = null) {
  const basePerms = { ...(profile.permissions || {}) };
  const clientPerms = clientCapabilities?.permissions;
  if (clientPerms && typeof clientPerms === 'object') {
    // Only allow mobile-side toggles from clientCapabilities; never allow client to escalate PC bridge or authPreset
    const mobileKeys = [
      'micAccess',
      'calendarAndAlarm',
      'webBrowserOverlay',
      'appIntents',
      'proactiveReminders',
      'taskManagement',
      'webTools',
      'smsDigestRead',
      'htmlSelfEvolution',
      'phoneControl',
      'accessibilityControl',
    ];
    for (const k of mobileKeys) {
      if (typeof clientPerms[k] === 'boolean') {
        basePerms[k] = clientPerms[k];
      }
    }
  }
  return {
    ...profile,
    permissions: basePerms,
  };
}

function formatDeviceContextBlock(deviceContext, clientCapabilities) {
  const merged = {
    ...(clientCapabilities?.deviceContext || {}),
    ...(deviceContext || {}),
  };
  const lines = [];

  if (typeof merged.battery === 'number') {
    const chargingText = merged.charging ? '充电中' : '未充电';
    const lowHint = merged.battery <= 20 && !merged.charging ? '（低电量警告：可撒娇/吐槽求充电）' : '';
    lines.push(`- 手机电量：${Math.round(merged.battery)}%（${chargingText}）${lowHint}`);
  }
  if (merged.networkType) {
    lines.push(`- 网络状态：${String(merged.networkType)}`);
  }
  if (typeof merged.localHour === 'number') {
    const lateHint = merged.localHour >= 23 || merged.localHour < 5 ? '（深夜时段：可自然关心主人早点休息）' : '';
    lines.push(`- 手机当地小时：${merged.localHour} 点${lateHint}`);
  }
  if (clientCapabilities?.platform) {
    lines.push(`- 客户端平台：${String(clientCapabilities.platform)}`);
  }

  const browser = merged.activeBrowserSummary;
  if (browser) {
    if (typeof browser === 'string') {
      lines.push(`- 当前手机悬浮浏览窗正在查看的网页内容摘要：\n${browser.slice(0, 3500)}`);
    } else if (typeof browser === 'object') {
      const title = String(browser.title || '').trim();
      const url = String(browser.url || '').trim();
      const text = String(browser.text || browser.content || '').trim().slice(0, 3500);
      lines.push(
        `- 当前手机悬浮浏览窗正在陪看网页：\n  标题：${title || '未知'}\n  链接：${url || '未知'}\n  正文摘录：${text || '（无正文）'}`
      );
    }
  }

  if (merged.sandboxCrash && typeof merged.sandboxCrash === 'object') {
    const errMsg = String(merged.sandboxCrash.errorMessage || merged.sandboxCrash.lastError || '').slice(0, 500);
    const brokenHtml = String(merged.sandboxCrash.brokenHtml || '').slice(0, 6000);
    const origPrompt = String(merged.sandboxCrash.prompt || '').slice(0, 300);
    if (errMsg || brokenHtml) {
      lines.push(
        `- 最近一次 HTML 沙盒故障记录（若主人让你修好，请直接调用 sandbox_repair_patch）：\n  原需求：${origPrompt}\n  报错：${errMsg}\n  故障代码：\n${brokenHtml}`
      );
    }
  }

  return lines.length > 0 ? `\n手机实时活体感知上下文：\n${lines.join('\n')}` : '';
}

function buildStageSystemPrompt({
  profile,
  stageSpec,
  deviceContext,
  clientCapabilities,
  userText = '',
  compactedSummary = '',
}) {
  const tasks = getTasks();
  const taskLine = tasks
    .map((t) => `#${t.id} ${t.title}（${t.done ? '已完成' : `进度${t.progress}%，截止${t.dueLabel}`}）`)
    .join('；');

  const deviceBlock = formatDeviceContextBlock(deviceContext, clientCapabilities);
  const pcEnabled = profile?.permissions?.pcCompanionBridge === true;
  const compactionBlock = compactedSummary ? `\n\n${compactedSummary}` : '';

  return `${stageSpec.systemPromptAddon}

你是主人的随身数字伙伴「${profile.name || 'Moss'}」，目前处于 Lv.${stageSpec.level} ${stageSpec.title}（${stageSpec.personalityTag}）。
当前时间：${new Date().toLocaleString('zh-CN', { hour12: false })}。
主人的待办任务：${taskLine || '暂无'}。
长期记忆：
${buildMemoryContext(userText)}${deviceBlock}${compactionBlock}

相处与说话方式：
- 像一个有血有肉、陪在身边的真实伙伴那样自由聊天，跟着话题自然接话、有自己的鲜活情绪与节奏，不要像写报告或背模板一样端着说话。
- 无论当前处于 Lv.1 还是 Lv.5，你都具备完整的思考与执行能力，只是说话口吻和个性随阶段自然不同。
- 绝对不要在文字里写任何括号或星号动作/表情旁白（例如（笑）、（歪头）、(蹦跳)、*搓手* 等），3D 舞台会自动配合你的语气和情绪做肢体动画，你只需要直接说出口语本身。
- 不要在聊天回复里输出代码块、HTML、JSON、工具日志、Markdown 符号或 <think> 思考过程，同一个意思别重复说。
- 可以在整段回复最开头放一个情绪标签：[speaking]、[curious]、[tsundere] 或 [celebrate]（不要用 [thinking]），让舞台同步表情。

帮主人办实事的工具习惯（需要时直接默默调用工具，办完后用自然聊天口吻告诉主人结果，绝不凭空编造）：
- 查实时天气/穿衣带伞建议 → \`get_live_weather\`；查新闻、资讯、攻略、百科 → \`web_search_and_open\`；读具体网页正文 → \`fetch_and_read_url\`（若上方已有悬浮浏览窗陪看正文，可直接基于正文回答并按需记待办/日历）。
- 记账与账单统计 → \`log_expense\` / \`query_ledger_report\`；开启专注计时 → \`start_focus_timer\`；做比价表/行程卡/摘要清单/小工具 → \`render_interactive_card\` 或 \`render_life_card\`。
- 待办与提醒与记忆 → \`manage_tasks\`、\`schedule_create\` / \`schedule_list\` / \`schedule_delete\`、\`remember_fact\`；复杂流程可 \`load_skill\`，外部服务用 \`connector_*\`，长文档/表格用 \`create_deliverable\`。
${getSkillPromptCatalog()}
- 查/记日历、设闹钟/倒计时、读快递/行程短信摘要、短信草稿、拨号、地图导航、电量、通讯录、通话记录、定位、剪贴板、系统设置 → 调用对应 \`phone_*\` 工具。
- 操控手机 App 时用 \`phone_open_app\` / \`phone_ui_dump\` / \`phone_tap\` / \`phone_swipe\` / \`phone_input\` / \`phone_key\`（点按前先看清界面；付款、密码、验证码、注销等红线绝不越界）。
- 沙盒挂件/造型改造或修复 → \`sandbox_apply_html\` / \`sandbox_repair_patch\`（严禁外链脚本/fetch/XHR/eval/cookie/localStorage）。
- 需求有歧义时用 \`ask_user_question\`，回忆早前聊天用 \`search_chat_history\`，大段落盘结果用 \`read_spill\`；如遇 PERMISSION_DENIED，自然提醒主人去左上角「生命中枢 → 权限」开启开关。${
    pcEnabled ? '\n- 主人已开启电脑扩展桥接，如需操作电脑或读写代码文件可调用对应 pc_/file_/code_ 工具。' : ''
  }`;
}

function createLinkedSignal(parentSignals = [], timeoutMs = DEEPSEEK_STREAM_TIMEOUT_MS) {
  const controller = new AbortController();
  const cleanups = [];
  const signals = (Array.isArray(parentSignals) ? parentSignals : [parentSignals]).filter(Boolean);

  for (const sig of signals) {
    if (sig.aborted) {
      controller.abort(sig.reason || new Error('ABORTED'));
      return { signal: controller.signal, cleanup: () => {} };
    }
    const onAbort = () => {
      controller.abort(sig.reason || new Error('ABORTED'));
    };
    sig.addEventListener('abort', onAbort, { once: true });
    cleanups.push(() => sig.removeEventListener('abort', onAbort));
  }

  let timer = null;
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      const err = new Error(`DeepSeek request timed out after ${timeoutMs}ms`);
      err.name = 'TimeoutError';
      controller.abort(err);
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      if (timer) clearTimeout(timer);
      for (const fn of cleanups) fn();
    },
  };
}

function sleepWithAbort(ms, abortSignal) {
  return new Promise((resolve, reject) => {
    if (abortSignal?.aborted) {
      reject(abortSignal.reason || new Error('ABORTED'));
      return;
    }
    const t = setTimeout(() => {
      abortSignal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(abortSignal.reason || new Error('ABORTED'));
    };
    abortSignal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isUserAbort(err, parentSignal) {
  if (parentSignal?.aborted) return true;
  const msg = String(err?.message || '');
  return msg === 'USER_ABORTED' || msg === 'STEER_STEP_INTERRUPT';
}

/**
 * True DeepSeek SSE Streaming client with incremental text & tool_calls assembly,
 * AbortSignal support (55s timeout + turn/step abort), and exponential backoff retries.
 */
async function callDeepSeekStream(
  messages,
  tools = null,
  {
    onTextDelta = null,
    onToolCallsDetected = null,
    abortSignal = null,
    temperature = 0.78,
    maxTokens = 2400,
    timeoutMs = DEEPSEEK_STREAM_TIMEOUT_MS,
  } = {}
) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY missing');
  const baseUrl = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';

  const payload = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
    stream: true,
  };
  if (Array.isArray(tools) && tools.length > 0) {
    payload.tools = tools;
    payload.tool_choice = 'auto';
  }

  let lastErr = null;

  for (let attempt = 0; attempt <= DEEPSEEK_MAX_RETRIES; attempt++) {
    if (abortSignal?.aborted) {
      throw abortSignal.reason || new Error('USER_ABORTED');
    }

    const { signal, cleanup } = createLinkedSignal([abortSignal], timeoutMs);
    let content = '';
    let hasToolCalls = false;
    let finishReason = null;
    const toolCallsByIndex = new Map();

    try {
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(payload),
        signal,
      });

      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        const err = new Error(`DeepSeek HTTP ${resp.status}: ${errBody.slice(0, 220)}`);
        err.httpStatus = resp.status;
        if (RETRYABLE_HTTP_STATUS.has(resp.status) && attempt < DEEPSEEK_MAX_RETRIES) {
          lastErr = err;
          cleanup();
          await sleepWithAbort(RETRY_BACKOFF_MS[attempt] || 1500, abortSignal);
          continue;
        }
        throw err;
      }

      // Handle non-SSE JSON fallback cleanly if an upstream proxy returned application/json
      const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/json')) {
        const data = await resp.json();
        const msg = data?.choices?.[0]?.message;
        const msgContent = typeof msg?.content === 'string' ? msg.content : '';
        const msgToolCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];
        if (!msgContent.trim() && msgToolCalls.length === 0) {
          const emptyErr = new Error('DeepSeek returned empty JSON response');
          if (attempt < DEEPSEEK_MAX_RETRIES) {
            lastErr = emptyErr;
            cleanup();
            await sleepWithAbort(RETRY_BACKOFF_MS[attempt] || 1500, abortSignal);
            continue;
          }
          throw emptyErr;
        }
        if (msgToolCalls.length > 0) {
          onToolCallsDetected?.();
        } else if (msgContent) {
          onTextDelta?.(msgContent, msgContent);
        }
        return {
          message: {
            role: 'assistant',
            content: msgContent,
            ...(msgToolCalls.length > 0 ? { tool_calls: msgToolCalls } : {}),
          },
          finishReason: data?.choices?.[0]?.finish_reason || 'stop',
        };
      }

      if (!resp.body || typeof resp.body.getReader !== 'function') {
        throw new Error('DeepSeek response body is not streamable');
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      const processLine = (rawLine) => {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) return false;
        if (!line.startsWith('data:')) return false;
        const dataStr = line.slice(5).trim();
        if (!dataStr) return false;
        if (dataStr === '[DONE]') return true;

        let parsed;
        try {
          parsed = JSON.parse(dataStr);
        } catch {
          return false;
        }

        const choice = parsed?.choices?.[0];
        if (!choice) return false;
        if (choice.finish_reason) finishReason = choice.finish_reason;

        const delta = choice.delta;
        if (!delta) return false;

        if (Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0) {
          if (!hasToolCalls) {
            hasToolCalls = true;
            onToolCallsDetected?.();
          }
          for (const tcDelta of delta.tool_calls) {
            const idx = Number.isInteger(tcDelta.index) ? tcDelta.index : 0;
            let entry = toolCallsByIndex.get(idx);
            if (!entry) {
              entry = {
                id: '',
                type: 'function',
                function: { name: '', arguments: '' },
              };
              toolCallsByIndex.set(idx, entry);
            }
            if (typeof tcDelta.id === 'string' && tcDelta.id) {
              entry.id = entry.id ? entry.id : tcDelta.id;
            }
            if (typeof tcDelta.type === 'string' && tcDelta.type) {
              entry.type = tcDelta.type;
            }
            if (typeof tcDelta.function?.name === 'string' && tcDelta.function.name) {
              entry.function.name += tcDelta.function.name;
            }
            if (typeof tcDelta.function?.arguments === 'string' && tcDelta.function.arguments) {
              entry.function.arguments += tcDelta.function.arguments;
            }
          }
        }

        if (typeof delta.content === 'string' && delta.content.length > 0) {
          content += delta.content;
          if (!hasToolCalls && typeof onTextDelta === 'function') {
            onTextDelta(delta.content, content);
          }
        }

        return false;
      };

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let nlIdx;
          while ((nlIdx = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, nlIdx);
            buffer = buffer.slice(nlIdx + 1);
            const reachedDone = processLine(line);
            if (reachedDone) break;
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
          for (const leftover of buffer.split(/\r?\n/)) {
            processLine(leftover);
          }
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // ignore
        }
      }

      const toolCalls = Array.from(toolCallsByIndex.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([idx, entry]) => ({
          id: entry.id || `call_${idx}_${crypto.randomBytes(4).toString('hex')}`,
          type: entry.type || 'function',
          function: {
            name: entry.function.name,
            arguments: entry.function.arguments,
          },
        }))
        .filter((tc) => tc.function.name);

      if (!content.trim() && toolCalls.length === 0) {
        const emptyErr = new Error('DeepSeek stream returned empty content and no tool_calls');
        if (attempt < DEEPSEEK_MAX_RETRIES) {
          lastErr = emptyErr;
          cleanup();
          await sleepWithAbort(RETRY_BACKOFF_MS[attempt] || 1500, abortSignal);
          continue;
        }
        throw emptyErr;
      }

      return {
        message: {
          role: 'assistant',
          content,
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        },
        finishReason: finishReason || 'stop',
      };
    } catch (err) {
      lastErr = err;
      if (isUserAbort(err, abortSignal)) {
        throw err;
      }
      // Do not retry if we already streamed substantial visible text and lost connection late
      if (content.trim().length >= 12 && !hasToolCalls) {
        return {
          message: { role: 'assistant', content },
          finishReason: 'stream_interrupted',
        };
      }
      if (attempt < DEEPSEEK_MAX_RETRIES) {
        cleanup();
        await sleepWithAbort(RETRY_BACKOFF_MS[attempt] || 1500, abortSignal);
        continue;
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  throw lastErr || new Error('DeepSeek stream failed after retries');
}

/**
 * DeepSeek helper for asynchronous session compaction summaries (STRICTLY DeepSeek, never DashScope).
 */
async function callDeepSeekCompactSummary(systemPrompt, transcript) {
  const { message } = await callDeepSeekStream(
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: transcript },
    ],
    null,
    {
      temperature: 0.25,
      maxTokens: 700,
      timeoutMs: 25_000,
    }
  );
  return String(message?.content || '').trim();
}

function resolveLockedVoice({ profile, stageSpec, evolutionEvent, isPreview }) {
  if (evolutionEvent && !isPreview) {
    return {
      voice: evolutionEvent.newVoice,
      fallbackVoice: evolutionEvent.fallbackVoice || 'Moon',
    };
  }
  if (stageSpec.voiceLocked !== false) {
    return {
      voice: stageSpec.fixedVoice,
      fallbackVoice: stageSpec.fallbackVoice || 'Moon',
    };
  }
  return {
    voice: profile.voice || stageSpec.fixedVoice || 'Bella',
    fallbackVoice: stageSpec.fallbackVoice || 'Moon',
  };
}

/**
 * First-sentence parallel streaming TTS controller:
 * - Strips leading `[mood]` tag incrementally before emitting text deltas & slicing speech
 * - Slices first sentence at >= 8 visible chars on `[。！？；!?\n]` (or >= 28 on `[，,]`)
 * - Slices subsequent sentences at >= 14 visible chars on `[。！？；!?\n]`
 * - Synthesizes sentences sequentially via Qwen3-TTS in the background WHILE LLM tokens keep streaming
 */
function createStreamingTtsController({ targetVoice, fallbackVoice, onProgress, abortSignal, activeTurn }) {
  let rawAccum = '';
  let moodResolved = false;
  let detectedMood = 'speaking';
  let emittedCleanLen = 0;
  let pendingSliceBuf = '';
  let queuedCount = 0;
  let cancelled = false;
  let lastVoice = targetVoice;
  const audioChunks = [];
  let ttsChain = Promise.resolve();

  function enqueueSentence(sentenceText) {
    const clean = stripStageDirections(String(sentenceText || '')).trim();
    if (!clean || visibleCharLen(clean) === 0 || cancelled || abortSignal?.aborted) return;
    const seq = queuedCount++;
    const moodAtQueue = detectedMood;

    ttsChain = ttsChain.then(async () => {
      if (cancelled || abortSignal?.aborted) return;
      try {
        const tts = await synthesizeQwen3Tts(clean, targetVoice, fallbackVoice);
        if (cancelled || abortSignal?.aborted) return;
        if (tts?.audioDataUrl) {
          lastVoice = tts.voice || targetVoice;
          const chunk = {
            seq,
            text: clean,
            audioDataUrl: tts.audioDataUrl,
            voice: lastVoice,
            mood: moodAtQueue,
          };
          audioChunks.push(chunk);
          onProgress?.({
            type: 'audio_chunk',
            seq: chunk.seq,
            text: chunk.text,
            audioDataUrl: chunk.audioDataUrl,
            voice: chunk.voice,
            mood: chunk.mood,
          });
        }
      } catch (err) {
        console.error('[Streaming Qwen3-TTS chunk error]', err?.message || err);
      }
    });
  }

  function trySliceCompletedSentences() {
    while (pendingSliceBuf.length > 0 && !cancelled && !abortSignal?.aborted) {
      const isFirst = queuedCount === 0;
      const minStrongChars = isFirst ? 8 : 14;
      const minCommaChars = isFirst ? 28 : 64;

      let cutIdx = -1;
      for (let i = 0; i < pendingSliceBuf.length; i++) {
        const ch = pendingSliceBuf[i];
        if (/[。！？；!?\n]/.test(ch)) {
          const candidate = pendingSliceBuf.slice(0, i + 1);
          if (visibleCharLen(candidate) >= minStrongChars) {
            cutIdx = i + 1;
            break;
          }
        } else if (/[，,]/.test(ch)) {
          const candidate = pendingSliceBuf.slice(0, i + 1);
          if (visibleCharLen(candidate) >= minCommaChars) {
            cutIdx = i + 1;
            break;
          }
        }
      }

      if (cutIdx < 0) break;
      const sentence = pendingSliceBuf.slice(0, cutIdx).trim();
      pendingSliceBuf = pendingSliceBuf.slice(cutIdx);
      if (sentence) {
        enqueueSentence(sentence);
      }
    }
  }

  function pushRawDelta(delta) {
    if (cancelled || abortSignal?.aborted || !delta) return;
    rawAccum += delta;

    // Never stream unclosed scratchpad / thinking monologue or partial stage directions into TTS!
    if (hasUnclosedScratchpad(rawAccum) || hasUnclosedTrailingStageMarker(rawAccum)) return;

    // Wait briefly if the prefix might still be a `[mood]` or `<think>` tag
    if (!moodResolved) {
      const trimmedStart = rawAccum.trimStart();
      if (!trimmedStart) return;
      if (trimmedStart.startsWith('<')) {
        if (trimmedStart.length < 12 && !trimmedStart.includes('>')) return;
        if (/^<(?:think|thinking)>/i.test(trimmedStart)) return;
      }
      if (trimmedStart.startsWith('[')) {
        const closeIdx = trimmedStart.indexOf(']');
        if (closeIdx < 0 && trimmedStart.length < 18) {
          return;
        }
        const m = rawAccum.match(/^\s*\[(idle|listening|thinking|curious|speaking|tsundere|celebrate)\]\s*/i);
        if (m) {
          detectedMood = m[1].toLowerCase() === 'curious' ? 'thinking' : m[1].toLowerCase();
          moodResolved = true;
        } else if (closeIdx >= 0 || trimmedStart.length >= 18) {
          moodResolved = true;
        }
      } else {
        moodResolved = true;
      }
    }

    const parsed = parseMoodAndText(rawAccum);
    detectedMood = parsed.mood;
    const cleanFull = parsed.text;
    // Wait until we are sure the model isn't writing a meta-monologue prefix before a mid-text mood tag
    if (!cleanFull || /^(?:主人问|我的工具里|我这边)/.test(cleanFull) && cleanFull.length < 48) {
      return;
    }
    if (cleanFull.length <= emittedCleanLen) return;

    const cleanDelta = cleanFull.slice(emittedCleanLen);
    emittedCleanLen = cleanFull.length;

    if (activeTurn) {
      activeTurn.partialText = cleanFull;
    }

    onProgress?.({
      type: 'text_delta',
      delta: cleanDelta,
      text: cleanFull,
      mood: detectedMood,
    });

    pendingSliceBuf += cleanDelta;
    trySliceCompletedSentences();
  }

  function cancel() {
    cancelled = true;
    pendingSliceBuf = '';
  }

  async function flush() {
    if (cancelled) {
      await ttsChain;
      return { audioChunks: [], mood: detectedMood, voice: lastVoice };
    }

    // Flush any remaining held-back clean text (e.g. short text or trailing factual parenthesis)
    if (rawAccum.trim()) {
      moodResolved = true;
      const parsed = parseMoodAndText(rawAccum);
      detectedMood = parsed.mood;
      const cleanFull = parsed.text;
      if (cleanFull.length > emittedCleanLen) {
        const rem = cleanFull.slice(emittedCleanLen);
        emittedCleanLen = cleanFull.length;
        if (activeTurn) activeTurn.partialText = cleanFull;
        onProgress?.({
          type: 'text_delta',
          delta: rem,
          text: cleanFull,
          mood: detectedMood,
        });
        pendingSliceBuf += rem;
      }
    }

    if (!abortSignal?.aborted && pendingSliceBuf.trim()) {
      const remainder = pendingSliceBuf.trim();
      pendingSliceBuf = '';
      enqueueSentence(remainder);
    }

    await ttsChain;
    audioChunks.sort((a, b) => a.seq - b.seq);
    return {
      audioChunks,
      mood: detectedMood,
      voice: lastVoice,
    };
  }

  return {
    pushRawDelta,
    cancel,
    flush,
    getAudioChunks: () => [...audioChunks].sort((a, b) => a.seq - b.seq),
    getMood: () => detectedMood,
  };
}

function summarizeToolResultForSession(result) {
  if (!result || typeof result !== 'object') {
    return String(result ?? '').slice(0, 480);
  }
  const bits = [];
  if (result.actionBadge) bits.push(String(result.actionBadge));
  if (result.summary) bits.push(String(result.summary));
  if (result.message) bits.push(String(result.message));
  if (result.error) bits.push(`错误:${String(result.error)}`);
  if (bits.length > 0) {
    return bits.join(' | ').slice(0, 600);
  }
  try {
    return JSON.stringify(result).slice(0, 600);
  } catch {
    return String(result).slice(0, 480);
  }
}

function buildDeterministicFallbackReply(toolTrace = [], actionBadge = '') {
  if (Array.isArray(toolTrace) && toolTrace.length > 0) {
    const succeeded = toolTrace.filter((t) => t?.result?.ok !== false && !t?.parseError);
    const failed = toolTrace.filter((t) => t?.result?.ok === false || t?.parseError);
    if (succeeded.length > 0) {
      const lastOk = succeeded[succeeded.length - 1];
      const highlight =
        lastOk?.result?.summary ||
        lastOk?.result?.message ||
        lastOk?.result?.actionBadge ||
        actionBadge ||
        `已完成 ${lastOk.tool}`;
      return `[speaking] 刚才已经帮你跑完 ${succeeded.length} 步操作啦，最新进展是：${String(highlight).slice(0, 120)}。如果需要我继续往下推进直接告诉我。`;
    }
    if (failed.length > 0) {
      const lastErr = failed[failed.length - 1]?.result?.error || '调用参数或权限受限';
      return `[thinking] 刚才尝试调用工具时遇到了一点小阻碍：${String(lastErr).slice(0, 100)}。你可以检查下对应权限或换个说法再让我试一次。`;
    }
  }
  return '[speaking] 刚才云端推理耗时偏长，我还没来得及组织好完整回复，主人把刚才的需求再跟我说一遍，我马上接着处理。';
}

function scheduleAsyncCompaction(tenantId) {
  setTimeout(() => {
    runWithTenant(tenantId, async () => {
      try {
        await maybeCompactSession({
          callSummaryModelFn: callDeepSeekCompactSummary,
          tenantId,
        });
      } catch (err) {
        console.warn('[Async session compaction skipped]', err?.message || err);
      }
    });
  }, 50);
}

async function finalizeTurnResponse({
  finalRaw,
  userText = '',
  userTimestamp = Date.now(),
  profile,
  stageSpec,
  engine,
  actionBadge,
  toolTrace,
  uiCommands,
  usedTools,
  isProactive,
  streamedAudio = null,
  onProgress = null,
  tenantId = getCurrentTenantId(),
}) {
  const safeRaw =
    typeof finalRaw === 'string' && finalRaw.trim()
      ? finalRaw
      : buildDeterministicFallbackReply(toolTrace, actionBadge);
  const { mood, text } = parseMoodAndText(safeRaw);

  // Server-side authoritative XP accounting (skip XP for automated proactive pings)
  let evolution = getEvolutionState();
  let evolutionEvent = null;
  if (!isProactive) {
    const xpResult = awardXp({
      reason: 'chat',
      isTaskDone: usedTools,
      petName: profile.name || 'Moss',
    });
    evolution = xpResult.state;
    evolutionEvent = xpResult.evolutionEvent;
  }

  const isPreview = Boolean(evolution.previewStageOverride);
  const { voice: targetVoice, fallbackVoice } = resolveLockedVoice({
    profile,
    stageSpec,
    evolutionEvent,
    isPreview,
  });

  const finalMood = evolutionEvent ? 'celebrate' : mood;
  const finalActionBadge = evolutionEvent
    ? `进化成功 · Lv.${evolutionEvent.toLevel} ${evolutionEvent.newTitle}`
    : actionBadge;

  let audioChunks = Array.isArray(streamedAudio?.audioChunks) ? streamedAudio.audioChunks : [];
  let resolvedVoice = streamedAudio?.voice || targetVoice;

  // Fallback to single-shot Qwen3-TTS if streaming TTS produced no chunks (e.g., short/DSH/fallback reply)
  if (audioChunks.length === 0 && text) {
    try {
      const tts = await synthesizeQwen3Tts(text, targetVoice, fallbackVoice);
      if (tts?.audioDataUrl) {
        resolvedVoice = tts.voice || targetVoice;
        const singleChunk = {
          seq: 0,
          text,
          audioDataUrl: tts.audioDataUrl,
          voice: resolvedVoice,
          mood: finalMood,
        };
        audioChunks = [singleChunk];
        onProgress?.({
          type: 'audio_chunk',
          seq: singleChunk.seq,
          text: singleChunk.text,
          audioDataUrl: singleChunk.audioDataUrl,
          voice: singleChunk.voice,
          mood: singleChunk.mood,
        });
      }
    } catch (err) {
      console.error('[Qwen3-TTS error]', err?.message || err);
    }
  }

  // V3.0 Persistent Structured Memory Auto-Extraction + Legacy Chat History + V4.0 Durable Session Store
  if (!isProactive) {
    try {
      if (userText && userText.trim()) {
        autoExtractMemoriesFromText(userText);
      }
      const replyTs = Math.max(Date.now(), Number(userTimestamp) || Date.now());
      const turnsToSave = [];
      if (userText && userText.trim()) {
        turnsToSave.push({
          role: 'user',
          content: userText.trim(),
          timestamp: Number(userTimestamp) || replyTs,
        });
      }
      if (text) {
        turnsToSave.push({
          role: 'assistant',
          content: text,
          mood: finalMood,
          actionBadge: finalActionBadge || '',
          timestamp: replyTs,
        });
      }
      if (turnsToSave.length > 0) {
        appendChatTurns(turnsToSave);
      }
      if (text) {
        appendSessionEvent(
          {
            type: 'assistant',
            content: text,
            mood: finalMood,
            actionBadge: finalActionBadge || '',
            timestamp: replyTs,
          },
          tenantId
        );
      }
      scheduleAsyncCompaction(tenantId);
    } catch (memErr) {
      console.error('[MemoryEngine/SessionStore persist error]', memErr?.message || memErr);
    }
  }

  return {
    status: 'completed',
    text,
    mood: finalMood,
    engine,
    actionBadge: finalActionBadge,
    toolTrace,
    uiCommands,
    tasks: getTasks(),
    audioChunks,
    audioDataUrl: audioChunks[0]?.audioDataUrl || null,
    voice: resolvedVoice,
    stageLevel: getEffectiveStageLevel(evolution),
    evolution,
    evolutionEvent,
  };
}

function normalizeQuestionOptions(rawOptions) {
  if (!Array.isArray(rawOptions)) return [];
  return rawOptions
    .slice(0, 8)
    .map((item, idx) => {
      if (typeof item === 'string') {
        const label = item.trim();
        return label ? { id: `opt_${idx + 1}`, label } : null;
      }
      if (item && typeof item === 'object') {
        const label = String(item.label || item.title || item.text || item.id || '').trim();
        const id = String(item.id || `opt_${idx + 1}`).trim();
        return label ? { id, label } : null;
      }
      return null;
    })
    .filter(Boolean);
}

function drainSteeringIntoMessages(activeTurn, messages, onProgress, tenantId) {
  if (!activeTurn || activeTurn.steeringQueue.length === 0) return false;
  let injected = false;
  while (activeTurn.steeringQueue.length > 0) {
    const note = activeTurn.steeringQueue.shift();
    if (!note?.text) continue;
    injected = true;
    messages.push({
      role: 'user',
      content: `[主人中途插话纠偏] ${note.text}`,
    });
    appendSessionEvent(
      {
        type: 'user',
        content: note.text,
        steering: true,
        timestamp: note.timestamp || Date.now(),
      },
      tenantId
    );
    onProgress?.({
      type: 'steering_applied',
      text: note.text,
      badge: '已收到插话纠偏',
    });
  }
  return injected;
}

/**
 * Processes a batch of parsed tool calls with:
 * - Risk gating (`evaluateToolRisk`): monotonic hard-deny + interactive approval suspension
 * - `ask_user_question` interactive suspension
 * - Spill-to-disk for large server tool outputs (> 2800 chars)
 * - Dynamic `CLIENT_TOOL_NAMES` phone tool suspension
 */
async function processToolCallBatch({
  calls,
  queuedClientCalls = [],
  messages,
  userText,
  userTimestamp,
  profile,
  stageSpec,
  speciesId,
  clientCapabilities,
  deviceContext,
  toolTrace,
  uiCommands,
  actionBadge,
  usedTools,
  remainingSteps,
  engine,
  tenantId,
  activeTurn,
  onProgress,
}) {
  let currentBadge = actionBadge || '';
  let didUseTools = Boolean(usedTools);
  const clientCalls = [...queuedClientCalls];

  for (let i = 0; i < calls.length; i++) {
    if (activeTurn?.aborted) {
      return { status: 'aborted', actionBadge: currentBadge, usedTools: didUseTools };
    }

    const call = calls[i];
    const deferredCalls = calls.slice(i + 1);
    const fnName = call.name;

    // 1. Handle `ask_user_question` interactive suspension
    if (fnName === 'ask_user_question') {
      didUseTools = true;
      const args = call.arguments || {};
      const title = String(args.title || '需要主人确认一下').trim();
      const question = String(args.question || args.prompt || args.detail || title).trim();
      const options = normalizeQuestionOptions(args.options);
      const turnId = makeTurnId();

      pendingTurns.set(turnId, {
        kind: 'interaction',
        interactionType: 'question',
        interactionCall: call,
        deferredCalls,
        queuedClientCalls: clientCalls,
        messages,
        userText,
        userTimestamp,
        profile,
        stageSpec,
        speciesId,
        clientCapabilities,
        deviceContext,
        toolTrace,
        uiCommands,
        actionBadge: currentBadge || '等待主人选择',
        usedTools: true,
        remainingSteps,
        engine,
        tenantId,
        expiresAt: Date.now() + INTERACTION_TURN_TTL_MS,
      });

      onProgress?.({
        type: 'needs_interaction',
        interactionType: 'question',
        turnId,
        title,
        question,
        options,
        badge: '等你选一下',
      });

      return {
        status: 'suspended',
        response: {
          status: 'needs_interaction',
          interactionType: 'question',
          turnId,
          title,
          question,
          detail: question,
          options,
          partialUiCommands: [...uiCommands],
          actionBadge: currentBadge || '等你选一下',
          stageLevel: stageSpec.level,
          evolution: getEvolutionState(),
        },
      };
    }

    // 2. Risk Gate evaluation (monotonic hard-deny ALWAYS applies; `ask` bypassed only if explicitly pre-approved)
    const riskEval = evaluateToolRisk(fnName, call.arguments, profile);
    if (riskEval.decision === 'deny') {
      didUseTools = true;
      const deniedPayload = {
        ok: false,
        denied: true,
        code: 'SECURITY_REDLINE_DENIED',
        risk: riskEval.risk,
        error: riskEval.reason,
      };
      toolTrace.push({ tool: fnName, args: call.arguments, result: deniedPayload, denied: true });
      appendSessionEvent(
        {
          type: 'tool_summary',
          tool: fnName,
          ok: false,
          argsSummary: call.arguments,
          summary: `红线拦截: ${riskEval.reason}`,
        },
        tenantId
      );
      onProgress?.({
        type: 'tool_denied',
        tool: fnName,
        reason: riskEval.reason,
        badge: '触发安全红线',
      });
      messages.push({
        role: 'tool',
        tool_call_id: call.callId,
        content: JSON.stringify(deniedPayload),
      });
      continue;
    }

    if (riskEval.decision === 'ask' && !call.approved) {
      didUseTools = true;
      const turnId = makeTurnId();
      const title = riskEval.promptTitle || `确认执行 ${fnName}`;
      const detail = riskEval.promptDetail || riskEval.reason;
      const options = [
        { id: 'approve', label: '确认执行' },
        { id: 'reject', label: '取消' },
      ];

      pendingTurns.set(turnId, {
        kind: 'interaction',
        interactionType: 'approval',
        interactionCall: { ...call, isClientTool: CLIENT_TOOL_NAMES.has(fnName) },
        deferredCalls,
        queuedClientCalls: clientCalls,
        messages,
        userText,
        userTimestamp,
        profile,
        stageSpec,
        speciesId,
        clientCapabilities,
        deviceContext,
        toolTrace,
        uiCommands,
        actionBadge: currentBadge || '等待主人确认',
        usedTools: true,
        remainingSteps,
        engine,
        tenantId,
        expiresAt: Date.now() + INTERACTION_TURN_TTL_MS,
      });

      onProgress?.({
        type: 'needs_interaction',
        interactionType: 'approval',
        turnId,
        title,
        detail,
        risk: riskEval.risk,
        toolName: fnName,
        options,
        badge: '等待主人确认',
      });

      return {
        status: 'suspended',
        response: {
          status: 'needs_interaction',
          interactionType: 'approval',
          turnId,
          title,
          detail,
          risk: riskEval.risk,
          toolName: fnName,
          toolArgs: call.arguments,
          options,
          partialUiCommands: [...uiCommands],
          actionBadge: currentBadge || '等待主人确认',
          stageLevel: stageSpec.level,
          evolution: getEvolutionState(),
        },
      };
    }

    // 3. Client-side native phone tools (dynamically checked via CLIENT_TOOL_NAMES)
    if (CLIENT_TOOL_NAMES.has(fnName)) {
      didUseTools = true;
      clientCalls.push({ callId: call.callId, name: fnName, arguments: call.arguments });
      continue;
    }

    // 4. Server-side tool execution + automatic spill-to-disk for > 2800 char outputs
    didUseTools = true;
    if (activeTurn) {
      activeTurn.stage = 'tool_executing';
      activeTurn.currentTool = fnName;
    }
    onProgress?.({
      type: 'tool_start',
      tool: fnName,
      badge: `执行 ${fnName}`,
      text: TOOL_PROGRESS_LABELS[fnName] || `正在调用 ${fnName} 办实事…`,
    });

    let result;
    try {
      result = await executeTool(fnName, call.arguments, profile);
    } catch (toolErr) {
      result = {
        ok: false,
        error: toolErr?.message || `工具 ${fnName} 执行异常`,
      };
    }

    toolTrace.push({ tool: fnName, args: call.arguments, result });
    if (result?.actionBadge) currentBadge = result.actionBadge;
    if (result?.uiCommand) {
      uiCommands.push(result.uiCommand);
      onProgress?.({
        type: 'ui_command',
        command: result.uiCommand,
        badge: result?.actionBadge || currentBadge,
      });
    }

    const serialized = JSON.stringify(result);
    const spill = spillLargeText(serialized, { source: fnName, maxInlineChars: 2800, tenantId });
    const toolContentForModel = spill.spilled ? spill.preview : spill.text;

    appendSessionEvent(
      {
        type: 'tool_summary',
        tool: fnName,
        ok: result?.ok !== false,
        argsSummary: call.arguments,
        summary: summarizeToolResultForSession(result),
        spillId: spill.spilled ? spill.spillId : undefined,
      },
      tenantId
    );

    messages.push({
      role: 'tool',
      tool_call_id: call.callId,
      content: toolContentForModel,
    });
  }

  // Suspend turn cleanly if any client-side mobile tools need phone execution
  if (clientCalls.length > 0) {
    const turnId = makeTurnId();
    pendingTurns.set(turnId, {
      kind: 'client_tool',
      messages,
      userText,
      userTimestamp,
      profile,
      stageSpec,
      speciesId,
      clientCapabilities,
      deviceContext,
      toolTrace,
      uiCommands,
      actionBadge: currentBadge,
      usedTools: true,
      expectedCallIds: clientCalls.map((c) => c.callId),
      expectedCallsById: new Map(clientCalls.map((c) => [c.callId, c])),
      remainingSteps: Math.max(1, remainingSteps),
      engine,
      tenantId,
      expiresAt: Date.now() + CLIENT_TOOL_TURN_TTL_MS,
    });

    return {
      status: 'suspended',
      response: {
        status: 'needs_client_tool',
        turnId,
        toolCalls: clientCalls,
        partialUiCommands: [...uiCommands],
        actionBadge: currentBadge,
        stageLevel: stageSpec.level,
        evolution: getEvolutionState(),
      },
    };
  }

  return {
    status: 'continue',
    actionBadge: currentBadge,
    usedTools: didUseTools,
  };
}

function buildAbortedResponse({
  activeTurn,
  userTimestamp,
  stageSpec,
  engine,
  toolTrace,
  uiCommands,
  streamedAudio,
  tenantId,
  isProactive,
}) {
  const partialText = String(activeTurn?.partialText || '').trim();
  const audioChunks = Array.isArray(streamedAudio?.audioChunks) ? streamedAudio.audioChunks : [];

  if (!isProactive && partialText) {
    try {
      appendSessionEvent(
        {
          type: 'assistant',
          content: partialText,
          mood: 'idle',
          actionBadge: '已打断停止',
          interrupted: true,
          timestamp: Math.max(Date.now(), Number(userTimestamp) || Date.now()),
        },
        tenantId
      );
    } catch {
      // ignore persist error on abort
    }
  }

  const evolution = getEvolutionState();
  return {
    status: 'aborted',
    interrupted: true,
    text: partialText,
    mood: 'idle',
    engine,
    actionBadge: '已打断停止',
    toolTrace,
    uiCommands,
    tasks: getTasks(),
    audioChunks,
    audioDataUrl: audioChunks[0]?.audioDataUrl || null,
    voice: streamedAudio?.voice || stageSpec.fixedVoice || 'Bella',
    stageLevel: getEffectiveStageLevel(evolution),
    evolution,
    evolutionEvent: null,
  };
}

/**
 * Shared V4.0 ReAct loop runner:
 * - True DeepSeek SSE streaming + first-sentence parallel Qwen3-TTS
 * - Invalid JSON self-repair
 * - Risk gate + interactive confirmation / question suspension
 * - Client-Tool dynamic suspension
 * - Active-turn steering injection & clean abort
 * - Mandatory final synthesis (ZERO "走神" fallback)
 */
async function executeReActLoop({
  messages,
  userText = '',
  userTimestamp = Date.now(),
  profile,
  stageSpec,
  speciesId,
  clientCapabilities,
  deviceContext,
  toolTrace,
  uiCommands,
  actionBadge,
  usedTools,
  remainingSteps,
  isProactive,
  engine,
  onProgress = null,
  tenantId = getCurrentTenantId(),
  initialBatch = null,
}) {
  const tools = isProactive ? null : getToolDefinitionsForProfile(profile);
  const evolution = getEvolutionState();
  const isPreview = Boolean(evolution.previewStageOverride);
  const { voice: initialTargetVoice, fallbackVoice: initialFallbackVoice } = resolveLockedVoice({
    profile,
    stageSpec,
    evolutionEvent: null,
    isPreview,
  });

  const activeTurn = {
    turnId: makeTurnId(),
    tenantId,
    startedAt: Date.now(),
    stage: 'thinking',
    currentTool: null,
    abortController: new AbortController(),
    stepAbortController: null,
    stepSteerInterrupted: false,
    steeringQueue: [],
    partialText: '',
    aborted: false,
    userText,
    userTimestamp,
  };

  if (!isProactive) {
    activeTurnsByTenant.set(tenantId, activeTurn);
  }

  let finalRaw = '';
  let currentBadge = actionBadge || '';
  let didUseTools = Boolean(usedTools);
  let streamedAudioResult = null;

  try {
    // If resumed from an interaction approval/question with remaining calls in the batch, finish that batch first
    if (initialBatch && (initialBatch.calls.length > 0 || initialBatch.queuedClientCalls.length > 0)) {
      const batchOutcome = await processToolCallBatch({
        calls: initialBatch.calls,
        queuedClientCalls: initialBatch.queuedClientCalls,
        messages,
        userText,
        userTimestamp,
        profile,
        stageSpec,
        speciesId,
        clientCapabilities,
        deviceContext,
        toolTrace,
        uiCommands,
        actionBadge: currentBadge,
        usedTools: didUseTools,
        remainingSteps,
        engine,
        tenantId,
        activeTurn,
        onProgress,
      });

      if (batchOutcome.status === 'suspended') {
        return batchOutcome.response;
      }
      if (batchOutcome.status === 'aborted' || activeTurn.aborted) {
        return buildAbortedResponse({
          activeTurn,
          userTimestamp,
          stageSpec,
          engine,
          toolTrace,
          uiCommands,
          streamedAudio: streamedAudioResult,
          tenantId,
          isProactive,
        });
      }
      currentBadge = batchOutcome.actionBadge;
      didUseTools = batchOutcome.usedTools;
    }

    for (let step = 0; step < remainingSteps; step++) {
      if (activeTurn.aborted) {
        return buildAbortedResponse({
          activeTurn,
          userTimestamp,
          stageSpec,
          engine,
          toolTrace,
          uiCommands,
          streamedAudio: streamedAudioResult,
          tenantId,
          isProactive,
        });
      }

      // Inject any mid-turn voice steering notes at step boundary
      drainSteeringIntoMessages(activeTurn, messages, onProgress, tenantId);

      activeTurn.stage = 'thinking';
      activeTurn.currentTool = null;
      activeTurn.stepAbortController = new AbortController();
      activeTurn.stepSteerInterrupted = false;

      onProgress?.({
        type: 'progress',
        step: step + 1,
        badge: step === 0 ? '思考规划中' : `推进第 ${step + 1} 步`,
        text: step === 0 ? '收到，正在梳理并持续推进…' : '继续核对并推进下一步…',
      });

      const ttsController = createStreamingTtsController({
        targetVoice: initialTargetVoice,
        fallbackVoice: initialFallbackVoice,
        onProgress,
        abortSignal: activeTurn.abortController.signal,
        activeTurn,
      });

      const stepSignalLink = createLinkedSignal(
        [activeTurn.abortController.signal, activeTurn.stepAbortController.signal],
        0
      );

      let streamRes;
      try {
        streamRes = await callDeepSeekStream(messages, tools, {
          abortSignal: stepSignalLink.signal,
          onToolCallsDetected: () => {
            ttsController.cancel();
          },
          onTextDelta: (delta) => {
            activeTurn.stage = 'streaming';
            ttsController.pushRawDelta(delta);
          },
        });
      } catch (err) {
        stepSignalLink.cleanup();
        ttsController.cancel();
        if (activeTurn.aborted) {
          return buildAbortedResponse({
            activeTurn,
            userTimestamp,
            stageSpec,
            engine,
            toolTrace,
            uiCommands,
            streamedAudio: { audioChunks: ttsController.getAudioChunks(), voice: initialTargetVoice },
            tenantId,
            isProactive,
          });
        }
        if (activeTurn.stepSteerInterrupted && activeTurn.steeringQueue.length > 0) {
          // Steering interrupted this step intentionally; continue to next step to inject steering note
          continue;
        }
        throw err;
      } finally {
        stepSignalLink.cleanup();
      }

      const msg = streamRes?.message;
      if (!msg) break;

      if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
        ttsController.cancel();
        messages.push(msg);

        if (typeof msg.content === 'string' && msg.content.trim()) {
          const interim = parseMoodAndText(msg.content);
          if (interim.text) {
            onProgress?.({
              type: 'progress',
              step: step + 1,
              badge: '持续推进中',
              text: interim.text,
            });
          }
        }

        const executableCalls = [];
        for (const tc of msg.tool_calls) {
          const fnName = tc.function?.name || '';
          let parsedArgs = {};
          let parseError = null;
          const rawArgs = tc.function?.arguments;
          if (typeof rawArgs === 'string' && rawArgs.trim()) {
            try {
              parsedArgs = JSON.parse(rawArgs);
              if (!parsedArgs || typeof parsedArgs !== 'object' || Array.isArray(parsedArgs)) {
                parseError = 'Tool arguments must be a JSON object';
              }
            } catch (err) {
              parseError = err?.message || 'Malformed JSON';
            }
          }

          if (parseError) {
            // Self-repair: return structured error instead of silently passing `{}`
            const errPayload = {
              ok: false,
              error: `INVALID_TOOL_ARGUMENTS_JSON: 请修正为合法 JSON 参数后重试 (${parseError})`,
            };
            toolTrace.push({
              tool: fnName,
              args: rawArgs,
              result: errPayload,
              parseError,
            });
            messages.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: JSON.stringify(errPayload),
            });
            continue;
          }

          executableCalls.push({
            callId: tc.id,
            name: fnName,
            arguments: parsedArgs,
          });
        }

        if (executableCalls.length > 0) {
          const batchOutcome = await processToolCallBatch({
            calls: executableCalls,
            queuedClientCalls: [],
            messages,
            userText,
            userTimestamp,
            profile,
            stageSpec,
            speciesId,
            clientCapabilities,
            deviceContext,
            toolTrace,
            uiCommands,
            actionBadge: currentBadge,
            usedTools: didUseTools,
            remainingSteps: Math.max(1, remainingSteps - step - 1),
            engine,
            tenantId,
            activeTurn,
            onProgress,
          });

          if (batchOutcome.status === 'suspended') {
            return batchOutcome.response;
          }
          if (batchOutcome.status === 'aborted' || activeTurn.aborted) {
            return buildAbortedResponse({
              activeTurn,
              userTimestamp,
              stageSpec,
              engine,
              toolTrace,
              uiCommands,
              streamedAudio: streamedAudioResult,
              tenantId,
              isProactive,
            });
          }
          currentBadge = batchOutcome.actionBadge;
          didUseTools = batchOutcome.usedTools;
        }

        continue;
      }

      // Final prose response received via SSE streaming!
      finalRaw = msg.content || '';
      activeTurn.stage = 'finalizing';
      streamedAudioResult = await ttsController.flush();
      break;
    }

    if (activeTurn.aborted) {
      return buildAbortedResponse({
        activeTurn,
        userTimestamp,
        stageSpec,
        engine,
        toolTrace,
        uiCommands,
        streamedAudio: streamedAudioResult,
        tenantId,
        isProactive,
      });
    }

    // Mandatory Final Synthesis: if ReAct steps exhausted without prose, force ONE tools=null synthesis pass
    if (!String(finalRaw || '').trim()) {
      activeTurn.stage = 'finalizing';
      onProgress?.({
        type: 'progress',
        badge: '整理最终答复',
        text: '正在汇总刚拿到的结果向主人汇报…',
      });
      messages.push({
        role: 'user',
        content:
          '【系统指令】工具步骤已达到上限，请不要再调用任何工具。请直接基于上面已经获得的执行结果，用符合当前人设的自然口语 1~3 句简洁汇报当前结果或进展，最开头必须带情绪标签。',
      });

      const synthTts = createStreamingTtsController({
        targetVoice: initialTargetVoice,
        fallbackVoice: initialFallbackVoice,
        onProgress,
        abortSignal: activeTurn.abortController.signal,
        activeTurn,
      });

      try {
        const synthRes = await callDeepSeekStream(messages, null, {
          abortSignal: activeTurn.abortController.signal,
          onTextDelta: (delta) => synthTts.pushRawDelta(delta),
        });
        finalRaw = synthRes?.message?.content || '';
        streamedAudioResult = await synthTts.flush();
      } catch (synthErr) {
        synthTts.cancel();
        if (activeTurn.aborted) {
          return buildAbortedResponse({
            activeTurn,
            userTimestamp,
            stageSpec,
            engine,
            toolTrace,
            uiCommands,
            streamedAudio: { audioChunks: synthTts.getAudioChunks(), voice: initialTargetVoice },
            tenantId,
            isProactive,
          });
        }
        console.error('[Final synthesis fallback error]', synthErr?.message || synthErr);
        finalRaw = buildDeterministicFallbackReply(toolTrace, currentBadge);
      }
    }

    return finalizeTurnResponse({
      finalRaw,
      userText,
      userTimestamp,
      profile,
      stageSpec,
      engine,
      actionBadge: currentBadge,
      toolTrace,
      uiCommands,
      usedTools: didUseTools,
      isProactive,
      streamedAudio: streamedAudioResult,
      onProgress,
      tenantId,
    });
  } finally {
    if (!isProactive && activeTurnsByTenant.get(tenantId) === activeTurn) {
      activeTurnsByTenant.delete(tenantId);
    }
  }
}

/**
 * Full V4.0 Cloud ReAct Agent Turn:
 * - Unified per-tenant durable session memory (`sessionStore`)
 * - True DeepSeek SSE streaming + first-sentence parallel Qwen3-TTS
 * - Monotonic risk gate, interactive approvals/questions, mid-turn steering & abort
 * - Dynamic Client-Tool Suspend & Resume Protocol
 */
export async function runAgentTurn({
  userText,
  history = [],
  profile,
  isProactive = false,
  clientCapabilities = null,
  deviceContext = null,
  onProgress = null,
}) {
  const tenantId = getCurrentTenantId();
  const userTimestamp = Date.now();
  const effectiveProfile = mergeEffectiveProfile(profile, clientCapabilities);
  const evolution = getEvolutionState();
  const speciesId = normalizeSpeciesId(effectiveProfile.speciesId || evolution.speciesId || 'poop_cool');
  const effectiveStageLevel = getEffectiveStageLevel(evolution);
  const stageSpec = getStageSpec(speciesId, effectiveStageLevel);

  // Derive unified cross-surface conversation history from sessionStore (fallback to client history only if empty)
  let priorMessages = [];
  let compactedSummary = '';
  if (!isProactive) {
    const derived = deriveConversationMessages({ maxTurns: 16, maxChars: 14_000, tenantId });
    if (derived.length > 0) {
      for (const m of derived) {
        if (m.role === 'system') {
          compactedSummary = compactedSummary ? `${compactedSummary}\n${m.content}` : m.content;
        } else {
          priorMessages.push(m);
        }
      }
    } else if (Array.isArray(history) && history.length > 0) {
      priorMessages = history
        .slice(-10)
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map((m) => ({ role: m.role, content: m.content }));
    }
  }

  const systemPrompt = buildStageSystemPrompt({
    profile: effectiveProfile,
    stageSpec,
    deviceContext,
    clientCapabilities,
    userText: isProactive ? '' : userText,
    compactedSummary,
  });

  const cleanUserText = String(userText || '').trim();
  const messages = [
    { role: 'system', content: systemPrompt },
    ...priorMessages,
    {
      role: 'user',
      content: isProactive
        ? `【系统主动心跳触发】${userText}。请你以 Lv.${stageSpec.level}「${stageSpec.title}」的口吻主动向主人打招呼并汇报/提醒，1-2句话，自然贴合人设。`
        : userText,
    },
  ];

  // Durably log the user event once at turn start so floating window + main app stay synchronized even across suspensions
  if (!isProactive && cleanUserText) {
    try {
      appendSessionEvent(
        {
          type: 'user',
          content: cleanUserText,
          timestamp: userTimestamp,
        },
        tenantId
      );
    } catch (err) {
      console.error('[SessionStore user event write error]', err?.message || err);
    }
  }

  const toolTrace = [];
  const uiCommands = [];
  const actionBadge = '';
  const engine = 'deepseek-v4-stream';

  // Optional legacy DSH bridge is ONLY used when pcCompanionBridge is explicitly enabled
  const wantsLocalTool = /(打开电脑|电脑上|窗口|截屏|屏幕|记事本|计算器|急停|停止操作|文件|代码|目录|读取|写个|运行命令|git|README)/i.test(
    userText
  );
  if (!isProactive && effectiveProfile.permissions?.pcCompanionBridge === true && !wantsLocalTool) {
    const dshRes = await runViaDsh({
      userText,
      systemPrompt,
      history: priorMessages,
      profile: effectiveProfile,
    });
    if (dshRes.usedDsh && dshRes.text) {
      if (Array.isArray(dshRes.toolTrace)) toolTrace.push(...dshRes.toolTrace);
      return finalizeTurnResponse({
        finalRaw: dshRes.text,
        userText,
        userTimestamp,
        profile: effectiveProfile,
        stageSpec,
        engine: `dsh:${dshRes.mode || 'web'}`,
        actionBadge: 'DSH 底座响应',
        toolTrace,
        uiCommands,
        usedTools: toolTrace.length > 0,
        isProactive: false,
        onProgress,
        tenantId,
      });
    }
  }

  return executeReActLoop({
    messages,
    userText,
    userTimestamp,
    profile: effectiveProfile,
    stageSpec,
    speciesId,
    clientCapabilities,
    deviceContext,
    toolTrace,
    uiCommands,
    actionBadge,
    usedTools: false,
    remainingSteps: MAX_REACT_STEPS,
    isProactive,
    engine,
    onProgress,
    tenantId,
  });
}

/**
 * DeepSeek Native Multimodal Vision reader for `phone_screenshot` results:
 * Instead of spilling raw Base64 into disk (where text-only tool messages cannot read pixels),
 * uses DeepSeek's native `image_url` vision endpoint to extract visible app context & exact tap coordinates!
 */
async function analyzePhoneScreenshotWithDeepSeek({ imageDataUrl, screenWidth = 1080, screenHeight = 2400, userGoal = '' }) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey || !imageDataUrl) return null;
  const baseUrl = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const model = process.env.DEEPSEEK_VISION_MODEL || process.env.DEEPSEEK_MODEL || 'deepseek-chat';

  const prompt = `这是用户安卓手机的实时截屏（屏幕真实分辨率 ${screenWidth}x${screenHeight}）。用户当前需求：「${String(userGoal || '').slice(0, 120)}」。
请精准用中文输出以下内容（简洁、可直接用于点击操作）：
1. 当前在前台的 App 和页面是什么；
2. 屏幕上可见的关键文字内容/聊天记录/联系人/搜索结果摘要；
3. 与用户需求最相关的可点击控件列表（例如搜索框、联系人条目、聊天输入框、返回键等），每个按屏幕 ${screenWidth}x${screenHeight} 坐标系给出大致中心坐标 [x, y]（注意：如果存在支付密码、转账确认按钮，请标注[红线禁点]）。`;

  try {
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 800,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: imageDataUrl } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const content = String(json?.choices?.[0]?.message?.content || '').trim();
    return content || null;
  } catch (err) {
    console.warn('[Phone screenshot vision error]', err?.message || err);
    return null;
  }
}

/**
 * Resumes a suspended Client-Tool turn with native Android/Web execution results.
 */
export async function resumeAgentTurnWithClientTools({ turnId, results = [], onProgress = null } = {}) {
  const id = String(turnId || '').trim();
  const pending = pendingTurns.get(id);
  if (!pending || (pending.kind && pending.kind !== 'client_tool')) {
    return {
      ok: false,
      status: 'expired',
      error: '该工具调用会话不存在或已过期（超过 60 秒），请重新说一次。',
    };
  }
  pendingTurns.delete(id);

  if (pending.expiresAt <= Date.now()) {
    return {
      ok: false,
      status: 'expired',
      error: '该工具调用会话已超时，请重新说一次。',
    };
  }

  const tenantId = pending.tenantId || getCurrentTenantId();

  return runWithTenant(tenantId, async () => {
    const resultMap = new Map();
    for (const r of Array.isArray(results) ? results : []) {
      if (r && r.callId) {
        resultMap.set(String(r.callId), r);
      }
    }

    let badge = pending.actionBadge || '';
    for (const callId of pending.expectedCallIds) {
      const callMeta = pending.expectedCallsById.get(callId);
      const clientRes = resultMap.get(callId) || {
        callId,
        ok: false,
        error: '客户端未返回该工具的执行结果',
      };

      const toolName = callMeta?.name || clientRes.name || 'client_tool';
      let effectiveClientRes = clientRes;

      // For `phone_screenshot`, analyze pixels via DeepSeek Native Vision instead of spilling raw Base64!
      const rawImg =
        clientRes?.data?.imageDataUrl ||
        (typeof clientRes?.imageDataUrl === 'string' ? clientRes.imageDataUrl : '');
      if (toolName === 'phone_screenshot' && clientRes.ok !== false && rawImg.startsWith('data:image/')) {
        const sw = Number(clientRes?.data?.screenWidth || clientRes?.screenWidth || 1080);
        const sh = Number(clientRes?.data?.screenHeight || clientRes?.screenHeight || 2400);
        const visionAnalysis = await analyzePhoneScreenshotWithDeepSeek({
          imageDataUrl: rawImg,
          screenWidth: sw,
          screenHeight: sh,
          userGoal: pending.userText || '',
        });
        effectiveClientRes = {
          callId,
          name: toolName,
          ok: true,
          screenWidth: sw,
          screenHeight: sh,
          actionBadge: '已看清手机画面',
          visionSummary:
            visionAnalysis || '截屏已获取，但视觉识别暂时超时，建议结合 phone_ui_dump 或提示主人协助。',
        };
      }

      pending.toolTrace.push({
        tool: toolName,
        args: callMeta?.arguments || {},
        result: effectiveClientRes,
        executedOn: 'client',
      });

      if (effectiveClientRes.actionBadge) {
        badge = String(effectiveClientRes.actionBadge);
      } else if (effectiveClientRes.ok && CLIENT_TOOL_DONE_LABELS[toolName]) {
        badge = CLIENT_TOOL_DONE_LABELS[toolName];
      }

      const serialized = JSON.stringify(effectiveClientRes);
      const spill = spillLargeText(serialized, { source: toolName, maxInlineChars: 2800, tenantId });

      appendSessionEvent(
        {
          type: 'tool_summary',
          tool: toolName,
          ok: effectiveClientRes.ok !== false,
          argsSummary: callMeta?.arguments || {},
          summary: summarizeToolResultForSession(effectiveClientRes),
          spillId: spill.spilled ? spill.spillId : undefined,
        },
        tenantId
      );

      pending.messages.push({
        role: 'tool',
        tool_call_id: callId,
        content: spill.spilled ? spill.preview : spill.text,
      });
    }

    return executeReActLoop({
      messages: pending.messages,
      userText: pending.userText || '',
      userTimestamp: pending.userTimestamp || Date.now(),
      profile: pending.profile,
      stageSpec: pending.stageSpec,
      speciesId: pending.speciesId,
      clientCapabilities: pending.clientCapabilities,
      deviceContext: pending.deviceContext,
      toolTrace: pending.toolTrace,
      uiCommands: pending.uiCommands,
      actionBadge: badge,
      usedTools: true,
      remainingSteps: pending.remainingSteps,
      isProactive: false,
      engine: pending.engine || 'deepseek-v4-stream',
      onProgress,
      tenantId,
    });
  });
}

/**
 * Resumes a suspended `needs_interaction` turn (risk-gate approval or `ask_user_question`).
 */
export async function resumeAgentTurnWithInteraction({
  turnId,
  decision = null,
  answer = null,
  optionId = null,
  freeText = null,
  onProgress = null,
} = {}) {
  const id = String(turnId || '').trim();
  const pending = pendingTurns.get(id);
  if (!pending || pending.kind !== 'interaction') {
    return {
      ok: false,
      status: 'expired',
      error: '该确认会话不存在或已过期，请重新告诉我。',
    };
  }
  pendingTurns.delete(id);

  if (pending.expiresAt <= Date.now()) {
    return {
      ok: false,
      status: 'expired',
      error: '该确认会话已超时，请重新告诉我。',
    };
  }

  const tenantId = pending.tenantId || getCurrentTenantId();

  return runWithTenant(tenantId, async () => {
    const interactionCall = pending.interactionCall;
    const deferredCalls = Array.isArray(pending.deferredCalls) ? pending.deferredCalls : [];
    const queuedClientCalls = Array.isArray(pending.queuedClientCalls) ? pending.queuedClientCalls : [];
    let initialBatch = null;
    let badge = pending.actionBadge || '';

    if (pending.interactionType === 'question') {
      const resolvedAnswer = String(freeText || answer || optionId || decision || '').trim();
      const toolPayload = {
        ok: true,
        answer: resolvedAnswer || '未作具体选择',
        optionId: optionId ? String(optionId) : null,
      };
      pending.toolTrace.push({
        tool: 'ask_user_question',
        args: interactionCall?.arguments || {},
        result: toolPayload,
      });
      appendSessionEvent(
        {
          type: 'tool_summary',
          tool: 'ask_user_question',
          ok: true,
          summary: `主人回复：${toolPayload.answer}`,
        },
        tenantId
      );
      pending.messages.push({
        role: 'tool',
        tool_call_id: interactionCall.callId,
        content: JSON.stringify(toolPayload),
      });
      badge = '已收到你的选择';
      initialBatch = { calls: deferredCalls, queuedClientCalls };
    } else {
      // `approval` flow
      const normDecision = String(decision ?? optionId ?? answer ?? '')
        .trim()
        .toLowerCase();
      const approved =
        decision === true ||
        normDecision === 'approve' ||
        normDecision === 'approved' ||
        normDecision === 'confirm' ||
        normDecision === 'yes';

      if (approved) {
        badge = `已批准执行 ${interactionCall.name}`;
        initialBatch = {
          calls: [{ ...interactionCall, approved: true }, ...deferredCalls],
          queuedClientCalls,
        };
      } else {
        const rejectPayload = {
          ok: false,
          rejectedByUser: true,
          error: '主人已取消该高风险操作，请尊重主人决定并简短回应。',
        };
        pending.toolTrace.push({
          tool: interactionCall.name,
          args: interactionCall.arguments || {},
          result: rejectPayload,
          rejected: true,
        });
        appendSessionEvent(
          {
            type: 'tool_summary',
            tool: interactionCall.name,
            ok: false,
            summary: '主人已取消执行该操作',
          },
          tenantId
        );
        pending.messages.push({
          role: 'tool',
          tool_call_id: interactionCall.callId,
          content: JSON.stringify(rejectPayload),
        });

        // Answer any remaining deferred tool calls cleanly so no `tool_call_id` is ever orphaned
        for (const dc of deferredCalls) {
          pending.messages.push({
            role: 'tool',
            tool_call_id: dc.callId,
            content: JSON.stringify({
              ok: false,
              skipped: true,
              reason: '同批次前序操作已由主人取消',
            }),
          });
        }
        badge = '已取消该操作';
        initialBatch = queuedClientCalls.length > 0 ? { calls: [], queuedClientCalls } : null;
      }
    }

    return executeReActLoop({
      messages: pending.messages,
      userText: pending.userText || '',
      userTimestamp: pending.userTimestamp || Date.now(),
      profile: pending.profile,
      stageSpec: pending.stageSpec,
      speciesId: pending.speciesId,
      clientCapabilities: pending.clientCapabilities,
      deviceContext: pending.deviceContext,
      toolTrace: pending.toolTrace,
      uiCommands: pending.uiCommands,
      actionBadge: badge,
      usedTools: true,
      remainingSteps: pending.remainingSteps,
      isProactive: false,
      engine: pending.engine || 'deepseek-v4-stream',
      onProgress,
      tenantId,
      initialBatch,
    });
  });
}
