/**
 * V4.0 DSH-Inspired Interaction Gate & Monotonic Safety Redlines.
 *
 * Authorization Presets:
 * - `'conservative'`: asks before medium-risk and high-risk actions
 * - `'smart'` (default): allows medium-risk actions, asks before high-risk actions
 * - `'autonomous'`: allows medium-risk and non-redline high-risk actions
 *
 * Monotonic Redlines (NEVER overridden by ANY preset, including `'autonomous'`):
 * - OTP / verification code extraction or entry
 * - Password field input or password button tapping
 * - Payment, money transfer, biometric/passwordless pay, account deletion, factory reset / wipe-all
 */

const VALID_AUTH_PRESETS = new Set(['conservative', 'smart', 'autonomous']);

export const HARD_REDLINE_PATTERNS = [
  // Payment, transfer & irreversible destructive confirmation
  /(?:确认支付|立即付款|立即支付|确认付款|指纹支付|刷脸支付|免密支付|开通免密|输入支付密码|确认转账|立即转账|汇款确认|注销账号|注销账户|永久注销|清空所有数据|清除全部数据|恢复出厂设置|格式化手机)/i,
  // Password entry / credential fields
  /(?:输入密码|支付密码|登录密码|银行卡密码|交易密码|手势密码|锁屏密码|提现密码|pin码|password|passcode)/i,
  // OTP / verification code extraction
  /(?:验证码|校验码|动态密码|动态口令|一次性密码|短信验证码|登录码|取验证码|读验证码|verification\s*code|auth\s*code|\botp\b|\b2fa\b)/i,
];

const HIGH_RISK_TAP_PATTERN =
  /(?:发送|确认发送|确认下单|提交订单|立即下单|去结算|立即购买|拨打|呼叫|删除|清空|卸载|退出登录|发表|发布|转发|提交申请)/i;

const HIGH_RISK_CONNECTOR_ACTION_PATTERN =
  /(?:send|post|delete|remove|destroy|publish|email|mail|sms|message|notify|webhook|create|update|put|patch|submit|order|pay|transfer|charge)/i;

const LOW_RISK_TOOLS = new Set([
  'web_search_and_open',
  'fetch_and_read_url',
  'get_live_weather',
  'get_current_time',
  'phone_ui_dump',
  'phone_screenshot',
  'phone_device_status',
  'phone_calendar_list',
  'phone_sms_read_digest',
  'load_skill',
  'list_skills',
  'search_chat_history',
  'read_spill',
  'manage_tasks',
  'list_tasks',
  'create_task',
  'update_task',
  'log_expense',
  'query_ledger_report',
  'start_focus_timer',
  'remember_fact',
  'remember_memory',
  'render_life_card',
  'render_interactive_card',
  'create_deliverable',
  'list_deliverables',
  'create_watch',
  'list_watches',
  'delete_watch',
  'connector_list',
  'ask_user_question',
]);

const MEDIUM_RISK_TOOLS = new Set([
  'phone_open_app',
  'phone_tap',
  'phone_click',
  'phone_long_press',
  'phone_swipe',
  'phone_input',
  'phone_key',
  'phone_calendar_add',
  'phone_set_alarm',
  'phone_navigate',
  'phone_dial_draft',
  'sandbox_apply_html',
  'sandbox_repair_patch',
]);

const REDLINE_SENSITIVE_TOOLS = new Set([
  'phone_tap',
  'phone_click',
  'phone_long_press',
  'phone_input',
  'phone_key',
  'phone_sms_read_digest',
  'phone_sms_draft',
  'phone_sms_send',
  'phone_open_app',
  'connector_call',
  'pc_click',
  'pc_type',
  'pc_press_key',
]);

const HARD_DENY_REASON =
  '触发安全底线红线：涉及支付密码/转账/验证码/不可逆删除操作，必须由主人亲自完成。';

export function normalizeAuthPreset(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_AUTH_PRESETS.has(s) ? s : 'smart';
}

function collectArgText(args) {
  if (!args || typeof args !== 'object') return String(args || '');
  const parts = [];
  const visit = (val, depth = 0) => {
    if (depth > 3 || val == null) return;
    if (typeof val === 'string' || typeof val === 'number') {
      parts.push(String(val));
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val.slice(0, 12)) visit(item, depth + 1);
      return;
    }
    if (typeof val === 'object') {
      for (const [k, v] of Object.entries(val)) {
        if (k === 'password' || k === 'passcode' || k === 'otp') {
          parts.push(k);
        }
        visit(v, depth + 1);
      }
    }
  };
  visit(args, 0);
  return parts.join(' ');
}

function isPasswordFieldArgs(args = {}) {
  if (!args || typeof args !== 'object') return false;
  if (args.isPassword === true || args.password === true) return true;
  const fieldSignals = [
    args.inputType,
    args.fieldType,
    args.type,
    args.resourceId,
    args.viewId,
    args.hint,
    args.contentDescription,
    args.desc,
    args.target,
    args.label,
    args.text,
  ]
    .filter(Boolean)
    .join(' ');
  return /(?:password|passcode|pwd|支付密码|登录密码|输入密码|交易密码|pin码)/i.test(fieldSignals);
}

function matchesHardRedline(text) {
  if (!text) return false;
  for (const rx of HARD_REDLINE_PATTERNS) {
    if (rx.test(text)) return true;
  }
  return false;
}

function extractTapTargetLabel(args = {}) {
  return String(
    args.text ||
      args.label ||
      args.target ||
      args.nodeText ||
      args.contentDescription ||
      args.desc ||
      args.name ||
      ''
  ).trim();
}

function summarizeArgsBriefly(toolName, args = {}) {
  if (!args || typeof args !== 'object') return '';
  if (toolName === 'phone_sms_draft' || toolName === 'phone_sms_send') {
    const num = String(args.number || args.to || '未知号码').slice(0, 32);
    const body = String(args.body || args.text || args.message || '').slice(0, 80);
    return `收件人：${num}${body ? `；内容：「${body}」` : ''}`;
  }
  if (toolName === 'phone_tap' || toolName === 'phone_click' || toolName === 'phone_long_press') {
    const label = extractTapTargetLabel(args);
    const coord =
      typeof args.x === 'number' && typeof args.y === 'number' ? `(${Math.round(args.x)}, ${Math.round(args.y)})` : '';
    return `目标：${label || coord || '屏幕控件'}`;
  }
  if (toolName === 'phone_input') {
    const target = extractTapTargetLabel(args);
    const val = String(args.value || args.input || args.content || args.text || '').slice(0, 60);
    return `${target ? `输入框：${target}；` : ''}输入内容：「${val}」`;
  }
  if (toolName === 'phone_open_app') {
    return `应用：${String(args.appName || args.name || args.packageName || '目标应用').slice(0, 60)}`;
  }
  if (toolName === 'connector_call') {
    const conn = String(args.connector || args.service || args.name || '外部连接器');
    const act = String(args.action || args.method || args.operation || '调用');
    return `连接器：${conn} · 动作：${act}`;
  }
  if (toolName === 'phone_calendar_add') {
    return `日程：「${String(args.title || '').slice(0, 48)}」 (${String(args.startIso || '')})`;
  }
  if (toolName === 'phone_set_alarm') {
    if (args.timerSeconds) return `倒计时 ${args.timerSeconds} 秒（${args.label || '提醒'}）`;
    return `闹钟 ${args.hour ?? '--'}:${String(args.minute ?? 0).padStart(2, '0')}（${args.label || '闹钟'}）`;
  }
  try {
    return JSON.stringify(args).slice(0, 120);
  } catch {
    return '';
  }
}

/**
 * Evaluates tool risk and returns `{ decision: 'allow' | 'ask' | 'deny', risk: 'low' | 'medium' | 'high', reason, promptTitle?, promptDetail? }`.
 */
export function evaluateToolRisk(toolName, args = {}, profile = {}) {
  const name = String(toolName || '').trim();
  const safeArgs = args && typeof args === 'object' ? args : {};
  const preset = normalizeAuthPreset(profile?.authPreset ?? profile?.permissions?.authPreset);
  const argText = collectArgText(safeArgs);

  // 1. MONOTONIC HARD REDLINES — NEVER overridable by any preset (including 'autonomous')
  if (REDLINE_SENSITIVE_TOOLS.has(name)) {
    if (isPasswordFieldArgs(safeArgs) || matchesHardRedline(argText)) {
      return {
        decision: 'deny',
        risk: 'high',
        reason: HARD_DENY_REASON,
      };
    }
  }

  // 2. Always-allow low-risk read-only & scheduling/workspace tools
  if (LOW_RISK_TOOLS.has(name) || name.startsWith('schedule_')) {
    return {
      decision: 'allow',
      risk: 'low',
      reason: '只读或低风险辅助工具，直接放行。',
    };
  }

  // 3. High-risk actions (ask in 'smart' and 'conservative'; allow in 'autonomous')
  let highRiskTitle = '';
  let highRiskReason = '';

  if (name === 'phone_sms_draft' || name === 'phone_sms_send' || name === 'send_email' || name === 'phone_call') {
    highRiskTitle = name === 'phone_sms_draft' ? '确认准备发送短信' : '确认对外发送/外呼';
    highRiskReason = '涉及对外发送消息、邮件或通信操作，需要主人确认。';
  } else if (name === 'connector_call') {
    const actionText = `${safeArgs.action || ''} ${safeArgs.method || ''} ${safeArgs.operation || ''} ${safeArgs.endpoint || ''}`;
    if (HIGH_RISK_CONNECTOR_ACTION_PATTERN.test(actionText)) {
      highRiskTitle = `确认外部连接器操作`;
      highRiskReason = '该连接器调用会对外发送、写入或删除外部服务数据，需要主人确认。';
    } else {
      return {
        decision: 'allow',
        risk: 'low',
        reason: '只读外部连接器查询，直接放行。',
      };
    }
  } else if (name === 'phone_tap' || name === 'phone_click' || name === 'phone_long_press') {
    const targetLabel = extractTapTargetLabel(safeArgs);
    if (HIGH_RISK_TAP_PATTERN.test(targetLabel) || HIGH_RISK_TAP_PATTERN.test(argText)) {
      highRiskTitle = `确认点击「${targetLabel || '敏感按钮'}」`;
      highRiskReason = '该按钮可能触发发送消息、提交订单、拨打电话或删除内容，需要主人确认。';
    }
  }

  if (highRiskTitle) {
    if (preset === 'autonomous') {
      return {
        decision: 'allow',
        risk: 'high',
        reason: '当前处于自主授权模式（autonomous），放行非红线高风险操作。',
      };
    }
    return {
      decision: 'ask',
      risk: 'high',
      reason: highRiskReason,
      promptTitle: highRiskTitle,
      promptDetail: summarizeArgsBriefly(name, safeArgs) || highRiskReason,
    };
  }

  // 4. Medium-risk actions (ask ONLY in 'conservative' mode; allow in 'smart' and 'autonomous')
  if (MEDIUM_RISK_TOOLS.has(name)) {
    if (preset === 'conservative') {
      return {
        decision: 'ask',
        risk: 'medium',
        reason: '当前处于保守授权模式（conservative），中风险操作前需要主人确认。',
        promptTitle: `确认执行 ${name}`,
        promptDetail: summarizeArgsBriefly(name, safeArgs) || `即将执行 ${name}`,
      };
    }
    return {
      decision: 'allow',
      risk: 'medium',
      reason: `当前授权策略（${preset}）允许执行中风险操作。`,
    };
  }

  // 5. Fallback heuristic for any future tools
  if (/^(?:get|list|read|search|query|fetch|check|inspect)_/i.test(name)) {
    return {
      decision: 'allow',
      risk: 'low',
      reason: '只读查询工具，直接放行。',
    };
  }

  if (preset === 'conservative') {
    return {
      decision: 'ask',
      risk: 'medium',
      reason: '保守模式下执行未知或写入类工具需要主人确认。',
      promptTitle: `确认执行 ${name}`,
      promptDetail: summarizeArgsBriefly(name, safeArgs) || `即将执行 ${name}`,
    };
  }

  return {
    decision: 'allow',
    risk: 'medium',
    reason: `当前授权策略（${preset}）允许执行该工具。`,
  };
}
