import fs from 'node:fs';
import { tenantFilePath } from './tenantContext.mjs';
import {
  createSchedule,
  deleteSchedule,
  listSchedules,
} from './scheduleEngine.mjs';
import {
  callConnectorTool,
  listConnectors,
  loadConnectorTools,
} from './mcpConnectorHub.mjs';
import { loadSkillBody } from './skillsCatalog.mjs';
import { createDeliverable } from '../tools/deliverablesEngine.mjs';
import { getDshStatus, runViaDsh } from './dshBridge.mjs';

// ============================================================
// 1. V4.0 Client-Side Android Phone Control Tools (7 Tools)
// ============================================================

export const PHONE_CONTROL_CLIENT_TOOL_NAMES = new Set([
  'phone_open_app',
  'phone_ui_dump',
  'phone_screenshot',
  'phone_tap',
  'phone_swipe',
  'phone_input',
  'phone_key',
]);

export const PHONE_CONTROL_CLIENT_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'phone_open_app',
      description:
        '在主人安卓手机上打开指定 App（按应用中文/英文名称、包名 packageName 或深链 intentUri 启动）。操控手机前优先调用此工具。',
      parameters: {
        type: 'object',
        properties: {
          appName: {
            type: 'string',
            description: '应用名称，例如：微信、美团、高德地图、淘宝、抖音、小红书、设置',
          },
          packageName: {
            type: 'string',
            description: '可选，Android 应用包名，例如 com.tencent.mm',
          },
          intentUri: {
            type: 'string',
            description: '可选，直达页面深链 URI（如 alipays://、amapuri:// 等）',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_ui_dump',
      description:
        '通过安卓无障碍服务读取当前手机屏幕的结构化 UI 节点树（含文本、控件 ID、可点击状态与坐标 bounds）。点击/输入前务必先调用以观察界面。',
      parameters: {
        type: 'object',
        properties: {
          includeInvisible: {
            type: 'boolean',
            description: '是否包含屏幕外/不可见节点，默认 false',
          },
          maxNodes: {
            type: 'number',
            description: '返回最大节点数量（20-200，默认 100）',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_screenshot',
      description:
        '截取当前手机屏幕画面作为视觉兜底（仅在 phone_ui_dump 无法识别 WebView/图片按钮/自绘界面时按需调用，节省流量与延迟）。',
      parameters: {
        type: 'object',
        properties: {
          reason: {
            type: 'string',
            description: '截屏原因简述，例如：界面为小程序 Canvas，无障碍树为空',
          },
          maxWidth: {
            type: 'number',
            description: '可选，压缩后最大宽度像素（默认 720）',
          },
          quality: {
            type: 'number',
            description: '可选，JPEG 质量 30-90（默认 65）',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_tap',
      description:
        '在手机屏幕上点击指定控件或坐标（优先传 text 或 viewId，同时提供 x/y 像素坐标作为精准兜底）。严禁自动点击付款/转账/发送/注销确认按钮！',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number', description: '点击目标屏幕 X 像素坐标' },
          y: { type: 'number', description: '点击目标屏幕 Y 像素坐标' },
          text: { type: 'string', description: '目标按钮/文本内容（用于精准匹配与安全审计）' },
          viewId: { type: 'string', description: '可选，控件 resource-id' },
          description: { type: 'string', description: '本次点击意图的简短中文说明' },
          longPress: { type: 'boolean', description: '是否长按，默认 false' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_swipe',
      description: '在手机屏幕上执行滑动/滚动手势（支持指定起止坐标或直接传 direction: up/down/left/right）。',
      parameters: {
        type: 'object',
        properties: {
          direction: {
            type: 'string',
            enum: ['up', 'down', 'left', 'right'],
            description: '快捷滑动方向：up（上滑翻看下方内容）、down（下滑刷新/看上方）、left、right',
          },
          startX: { type: 'number', description: '可选，起点 X 坐标' },
          startY: { type: 'number', description: '可选，起点 Y 坐标' },
          endX: { type: 'number', description: '可选，终点 X 坐标' },
          endY: { type: 'number', description: '可选，终点 Y 坐标' },
          durationMs: { type: 'number', description: '滑动持续时间毫秒（150-1200，默认 360）' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_input',
      description: '向当前已聚焦（或指定 viewId）的手机输入框输入文字。绝对禁止向密码框/支付密码/验证码框自动填值！',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '要输入的文本内容' },
          clearFirst: { type: 'boolean', description: '输入前是否清空原有内容，默认 false' },
          submit: { type: 'boolean', description: '输入完成后是否触发回车/搜索动作，默认 false' },
          viewId: { type: 'string', description: '可选，目标输入框 resource-id' },
          hint: { type: 'string', description: '可选，目标输入框提示词（用于匹配与安全校验）' },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_key',
      description: '向安卓手机发送系统全局按键事件（返回、回到桌面、多任务、回车确认、下拉通知栏等）。',
      parameters: {
        type: 'object',
        properties: {
          key: {
            type: 'string',
            enum: ['back', 'home', 'recents', 'enter', 'notifications', 'volume_up', 'volume_down'],
            description: '系统按键名：back / home / recents / enter / notifications / volume_up / volume_down',
          },
        },
        required: ['key'],
      },
    },
  },
];

// ============================================================
// 1.5. V4.1 Client-Side Phone Data & System Control Tools (6 Tools)
// ============================================================

export const V41_PHONE_DATA_CLIENT_TOOL_NAMES = new Set([
  'phone_contacts_search',
  'phone_call_log_read',
  'phone_get_location',
  'phone_clipboard_read',
  'phone_clipboard_write',
  'phone_system_control',
]);

export const V41_PHONE_DATA_CLIENT_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'phone_contacts_search',
      description: '按姓名或号码模糊搜索手机通讯录联系人（发短信/打电话前优先查号码）。',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: '可选，联系人姓名、拼音关键词或手机号片段；留空则返回常用/前若干位联系人',
          },
          limit: {
            type: 'number',
            description: '可选，最多返回联系人条数（1-30，默认 10）',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_call_log_read',
      description: '读取手机最近 N 条通话记录摘要（联系人、号码、来电/去电/未接、时长、时间）。',
      parameters: {
        type: 'object',
        properties: {
          limit: {
            type: 'number',
            description: '可选，读取最近通话记录条数（1-30，默认 10）',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_get_location',
      description:
        '获取手机当前精准城市、区县与经纬度（查本地天气、搜附近餐厅、导航前直接调用，无需追问用户在哪个城市）。',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_clipboard_read',
      description:
        '读取手机剪贴板最新复制的文字（用于总结刚复制的文章/链接/文案；验证码密码底层硬拦截）。',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_clipboard_write',
      description: '把整理好的文案/回复/地址一键写入手机剪贴板，方便主人直接粘贴。',
      parameters: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: '要写入手机剪贴板的文本内容',
          },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_system_control',
      description: '像 Siri/车载语音一样快捷控制手机手电筒、音量、静音与屏幕亮度。',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [
              'flashlight_on',
              'flashlight_off',
              'volume_up',
              'volume_down',
              'volume_set',
              'mute',
              'unmute',
              'brightness_set',
            ],
            description:
              '控制动作：flashlight_on（开手电筒）、flashlight_off（关手电筒）、volume_up（调大音量）、volume_down（调小音量）、volume_set（设置音量百分比）、mute（静音）、unmute（取消静音）、brightness_set（设置屏幕亮度百分比）',
          },
          value: {
            type: 'number',
            description: '可选，用于 volume_set 或 brightness_set 的目标百分比数值（0-100）',
          },
        },
        required: ['action'],
      },
    },
  },
];

// ============================================================
// 2. V4.0 Server-Side Tools (12 Tools)
// ============================================================

export const V4_SERVER_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'schedule_create',
      description:
        '创建持久化云端定时任务或循环播报（支持 6 种定时规则：after 相对延时、at 精确时间点、every 间隔循环、daily 每日定时、weekly 每周几定时、cron 五段表达式；支持提醒/天气简报/新闻简报/账单汇总/通用任务）。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '定时计划标题，例如：早安上海天气播报、周会提醒' },
          timingKind: {
            type: 'string',
            enum: ['after', 'at', 'every', 'daily', 'weekly', 'cron'],
            description: '定时类型：after / at / every / daily / weekly / cron',
          },
          afterMinutes: { type: 'number', description: 'timingKind=after 时：多少分钟后触发' },
          afterSeconds: { type: 'number', description: 'timingKind=after 时：多少秒后触发' },
          runAtIso: {
            type: 'string',
            description: 'timingKind=at 时：触发时间（ISO8601 或 YYYY-MM-DD HH:mm，默认按北京时间 UTC+8 解析）',
          },
          intervalMinutes: { type: 'number', description: 'timingKind=every 时：循环间隔分钟数（>= 5）' },
          timeOfDay: { type: 'string', description: 'timingKind=daily 或 weekly 时：HH:mm，例如 08:30' },
          weekdays: {
            type: 'array',
            items: { type: 'number' },
            description: 'timingKind=weekly 时：ISO 星期数组（1=周一 .. 7=周日），例如 [1,3,5]',
          },
          cronExpr: { type: 'string', description: 'timingKind=cron 时：5 段 Vixie Cron，例如 "30 8 * * 1-5"' },
          tzOffsetMinutes: { type: 'number', description: '可选，时区偏移分钟数，默认 480（UTC+8 北京时间）' },
          actionKind: {
            type: 'string',
            enum: ['reminder', 'weather_brief', 'news_brief', 'expense_report', 'agent_prompt'],
            description: '到点执行动作：reminder(语音提醒) / weather_brief(天气播报) / news_brief(新闻简报) / expense_report(账单汇总) / agent_prompt(通用任务)',
          },
          message: { type: 'string', description: 'actionKind=reminder 时的具体提醒话术' },
          city: { type: 'string', description: 'actionKind=weather_brief 时的城市名' },
          query: { type: 'string', description: 'actionKind=news_brief 时的资讯主题关键词' },
          month: { type: 'string', description: 'actionKind=expense_report 时可选月份 YYYY-MM' },
          prompt: { type: 'string', description: 'actionKind=agent_prompt 时的具体任务描述' },
        },
        required: ['timingKind', 'actionKind'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'schedule_list',
      description: '查看主人当前所有的持久化云端定时计划、下一次触发时间与最近执行摘要。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'schedule_delete',
      description: '删除一条云端定时计划（可按 id 删除，也可按标题关键词匹配删除）。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '定时计划 ID' },
          title: { type: 'string', description: '可选，按标题关键词匹配要删除的计划' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'load_skill',
      description:
        '按需加载指定内置技能的完整 SOP 操作手册（phone_operator / deep_research / travel_planner / expense_analyst / report_writer / smart_scheduler）。执行复杂多步任务前优先调用。',
      parameters: {
        type: 'object',
        properties: {
          skillName: {
            type: 'string',
            description: '技能名称，如 phone_operator、deep_research、travel_planner、expense_analyst、report_writer、smart_scheduler',
          },
        },
        required: ['skillName'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'connector_list',
      description: '列出主人已配置或可用的外部应用与 MCP 连接器卡片（飞书、钉钉、企微、Notion、自定义 MCP、DSH 深度引擎；密钥自动脱敏）。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'connector_load_tools',
      description: '按需加载指定连接器（尤其是自定义 Streamable HTTP MCP 服务）的可用工具列表与参数定义。',
      parameters: {
        type: 'object',
        properties: {
          connectorId: { type: 'string', description: '连接器 ID，例如 feishu_bot、notion_api、custom_mcp' },
          forceRefresh: { type: 'boolean', description: '是否强制重新从远端 MCP 拉取最新工具列表，默认 false' },
        },
        required: ['connectorId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'connector_call',
      description: '调用已开启的外部应用或 MCP 连接器工具（如发飞书/钉钉/企微消息、搜索/写入 Notion、调用自定义 MCP 工具）。',
      parameters: {
        type: 'object',
        properties: {
          connectorId: { type: 'string', description: '目标连接器 ID' },
          toolName: { type: 'string', description: '要调用的工具名称（可通过 connector_load_tools 查看）' },
          arguments: {
            type: 'object',
            description: '传给该外部工具的参数对象',
          },
        },
        required: ['connectorId', 'toolName'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_deliverable',
      description:
        '生成真实可下载、可分享的云端交付文档（支持 word/.doc、excel/.xls、csv/.csv、markdown/.md、html 交互报告），并自动弹出液态玻璃预览与下载卡片！',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '文档/表格标题，例如：东京4日旅行预算表、2026 AI 行业调研报告' },
          format: {
            type: 'string',
            enum: ['word', 'excel', 'csv', 'markdown', 'html'],
            description: '输出格式：word(.doc) / excel(.xls) / csv(.csv) / markdown(.md) / html(交互式报告)',
          },
          summary: { type: 'string', description: '核心摘要（1-3 句话，展示在文档顶部与下载卡片上）' },
          content: {
            type: 'string',
            description: '正文内容（支持 Markdown 标题、列表、粗体、表格；word/markdown/html 格式推荐提供）',
          },
          headers: {
            type: 'array',
            items: { type: 'string' },
            description: '表格列标题数组（excel/csv 格式必填，word/html 也可附带数据表）',
          },
          rows: {
            type: 'array',
            items: { type: 'array', items: { type: 'string' } },
            description: '表格二维行数据数组，与 headers 对应',
          },
        },
        required: ['title', 'format'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_chat_history',
      description: '在主人的持久化历史会话日志中全文检索过去的对话内容、决策或工具结果（用于回忆较早之前的上下文）。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索关键词或短语' },
          limit: { type: 'number', description: '返回结果数量上限（1-20，默认 8）' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_spill',
      description: '分段读取此前因内容过长而自动落盘的工具输出文件（通过 spillId 按 offset/limit 翻页查阅完整细节）。',
      parameters: {
        type: 'object',
        properties: {
          spillId: { type: 'string', description: '落盘文件 ID，例如 spill_m9abc123_ef45' },
          offset: { type: 'number', description: '起始字符偏移量，默认 0' },
          limit: { type: 'number', description: '本次读取字符数（100-12000，默认 3000）' },
        },
        required: ['spillId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ask_user_question',
      description:
        '当需求存在关键歧义、需要主人拍板选项或执行前需征询偏好时，在手机端弹出结构化单选/多选确认卡片，让主人一键点选而不是打长字。',
      parameters: {
        type: 'object',
        properties: {
          question: { type: 'string', description: '简洁清晰的问题正文' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string', description: '选项标识' },
                label: { type: 'string', description: '选项标题（简洁 2-12 字）' },
                description: { type: 'string', description: '可选，选项补充说明' },
              },
              required: ['label'],
            },
            description: '2~5 个供主人一键点选的清晰选项',
          },
          multiSelect: { type: 'boolean', description: '是否允许多选，默认 false（单选）' },
          allowCustomInput: { type: 'boolean', description: '是否允许主人自定义补充输入，默认 true' },
          context: { type: 'string', description: '可选，一句话说明为什么需要确认' },
        },
        required: ['question', 'options'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'dsh_deep_delegate',
      description:
        '将重度编码、多步骤深度调研或复杂工作流委派给已配对的本地/云端 DSH（DeepSeek Harness）深度引擎执行；若 DSH 尚未运行或未配对，将优雅返回回退提示。',
      parameters: {
        type: 'object',
        properties: {
          task: { type: 'string', description: '完整的任务目标、约束条件与期望产出' },
          context: { type: 'string', description: '可选，补充上下文摘要' },
          timeoutMs: { type: 'number', description: '可选，超时毫秒数（10000-120000，默认 45000）' },
        },
        required: ['task'],
      },
    },
  },
];

export const V4_SERVER_TOOL_NAMES = new Set(V4_SERVER_TOOL_DEFS.map((t) => t.function.name));

export function isV4ServerTool(name) {
  return V4_SERVER_TOOL_NAMES.has(String(name || '').trim());
}

// ============================================================
// Safe Dynamic Loader for Session / Spill Helpers (Avoids Cycles)
// ============================================================

let sessionStorePromise = null;

async function loadSessionStoreSafe() {
  if (!sessionStorePromise) {
    sessionStorePromise = import('./sessionStore.mjs').catch(() => null);
  }
  return sessionStorePromise;
}

function fallbackSearchChatHistory(query, limit = 8) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const file = tenantFilePath('chat-history.json');
  try {
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const turns = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.turns) ? parsed.turns : [];
    const hits = [];
    for (const turn of turns) {
      const text = String(turn?.content || turn?.text || '').trim();
      if (!text) continue;
      if (text.toLowerCase().includes(q)) {
        hits.push({
          type: turn.role || 'message',
          timestamp: Number(turn.at || turn.timestamp || 0),
          snippet: text.slice(0, 220),
        });
      }
    }
    return hits.slice(-limit).reverse();
  } catch {
    return [];
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildQuestionCardHtml({ question, options, multiSelect, context }) {
  const itemsHtml = options
    .map(
      (opt, idx) => `
      <div style="padding:11px 13px;border-radius:14px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);display:flex;gap:10px;align-items:flex-start;">
        <div style="flex:0 0 24px;height:24px;border-radius:8px;background:linear-gradient(135deg,#22d3ee,#818cf8);color:#06101a;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;">${idx + 1}</div>
        <div>
          <div style="font-size:13.5px;font-weight:700;color:#f8fafc;">${escapeHtml(opt.label)}</div>
          ${opt.description ? `<div style="font-size:12px;color:#94a3b8;margin-top:2px;">${escapeHtml(opt.description)}</div>` : ''}
        </div>
      </div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>请主人确认</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 14px;
      background: radial-gradient(circle at 85% 10%, rgba(34,211,238,0.18), transparent 46%), #070a12;
      color: #f4f7ff;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    }
    .glass {
      max-width: 500px; margin: 0 auto; padding: 16px; border-radius: 20px;
      background: linear-gradient(145deg, rgba(24,33,54,0.88), rgba(11,15,27,0.9));
      border: 1px solid rgba(255,255,255,0.12);
    }
  </style>
</head>
<body>
  <div class="glass">
    <div style="display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;color:#22d3ee;background:rgba(34,211,238,0.12);border:1px solid rgba(34,211,238,0.3);padding:3px 10px;border-radius:999px;margin-bottom:10px;">
      ${multiSelect ? '可多选确认' : '请单选确认'}
    </div>
    <div style="font-size:16px;font-weight:800;line-height:1.45;margin-bottom:6px;">${escapeHtml(question)}</div>
    ${context ? `<div style="font-size:12.5px;color:#94a3b8;margin-bottom:12px;">${escapeHtml(context)}</div>` : ''}
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:10px;">${itemsHtml}</div>
    <div style="margin-top:12px;font-size:11.5px;color:#94a3b8;text-align:center;">直接说编号或点击选项回复我即可</div>
  </div>
</body>
</html>`;
}

// ============================================================
// 3. Server Tool Executor
// ============================================================

export async function executeV4ServerTool(name, args = {}, profile = {}) {
  const perms = profile?.permissions || {};

  switch (name) {
    case 'schedule_create': {
      if (perms.proactiveReminders === false) {
        return {
          ok: false,
          code: 'PERMISSION_DENIED',
          error: '未开启「主动提醒」授权，请在设置中开启后再创建定时计划。',
        };
      }
      try {
        const schedule = createSchedule({
          title: args.title,
          timingKind: args.timingKind,
          afterMinutes: args.afterMinutes,
          afterSeconds: args.afterSeconds,
          runAtIso: args.runAtIso,
          intervalMinutes: args.intervalMinutes,
          timeOfDay: args.timeOfDay,
          weekdays: args.weekdays,
          cronExpr: args.cronExpr,
          tzOffsetMinutes: args.tzOffsetMinutes,
          actionKind: args.actionKind,
          message: args.message,
          city: args.city,
          query: args.query,
          month: args.month,
          prompt: args.prompt,
        });
        return {
          ok: true,
          schedule,
          actionBadge: `已设定时 · ${schedule.title.slice(0, 12)}`,
        };
      } catch (err) {
        return { ok: false, error: err?.message || '创建定时计划失败' };
      }
    }

    case 'schedule_list': {
      const schedules = listSchedules();
      return {
        ok: true,
        count: schedules.length,
        schedules,
        actionBadge: schedules.length > 0 ? `共有 ${schedules.length} 条定时计划` : '暂无定时计划',
      };
    }

    case 'schedule_delete': {
      const all = listSchedules();
      let target = args.id ? all.find((s) => String(s.id) === String(args.id).trim()) : null;
      if (!target && args.title) {
        const kw = String(args.title).trim().toLowerCase();
        target = all.find((s) => String(s.title || '').toLowerCase().includes(kw));
      }
      if (!target) {
        return { ok: false, error: '未找到要删除的定时计划，请先调用 schedule_list 核对 ID。' };
      }
      const res = deleteSchedule(target.id);
      return {
        ok: res.deleted,
        deleted: res.schedule,
        remainingCount: listSchedules().length,
        actionBadge: `已取消定时 · ${target.title.slice(0, 12)}`,
      };
    }

    case 'load_skill': {
      const loaded = loadSkillBody(args.skillName);
      if (!loaded.ok) return loaded;
      return {
        ...loaded,
        actionBadge: `已加载技能：${loaded.skill.title.slice(0, 12)}`,
      };
    }

    case 'connector_list': {
      const connectors = listConnectors({ maskSecrets: true }).map((c) => ({
        id: c.id,
        name: c.name,
        subtitle: c.subtitle,
        kind: c.kind,
        category: c.category,
        enabled: c.enabled,
        configured: c.configured,
        status: c.status,
        toolCount: c.toolCount,
        cachedToolNames: (c.cachedTools || []).map((t) => t.name),
      }));
      const enabledCount = connectors.filter((c) => c.enabled && c.configured).length;
      return {
        ok: true,
        connectors,
        actionBadge: enabledCount > 0 ? `已就绪 ${enabledCount} 个外部连接器` : '连接器中心（未配置）',
      };
    }

    case 'connector_load_tools': {
      const connectorId = String(args.connectorId || '').trim();
      if (!connectorId) return { ok: false, error: '缺少 connectorId' };
      const res = await loadConnectorTools(connectorId, { forceRefresh: Boolean(args.forceRefresh) });
      return {
        ...res,
        ...(res.ok ? { actionBadge: `已加载 ${res.tools?.length || 0} 个外部工具` } : {}),
      };
    }

    case 'connector_call': {
      const connectorId = String(args.connectorId || '').trim();
      const toolName = String(args.toolName || '').trim();
      const toolArgs = args.arguments && typeof args.arguments === 'object' ? args.arguments : {};
      const res = await callConnectorTool(connectorId, toolName, toolArgs);
      return {
        ...res,
        connectorId,
        toolName,
        ...(res.ok ? { actionBadge: `外部协同 · ${connectorId}:${toolName}`.slice(0, 28) } : {}),
      };
    }

    case 'create_deliverable': {
      try {
        return createDeliverable({
          title: args.title,
          format: args.format,
          content: args.content,
          headers: args.headers,
          rows: args.rows,
          summary: args.summary,
        });
      } catch (err) {
        return { ok: false, error: `生成交付文件失败：${err?.message || String(err)}` };
      }
    }

    case 'search_chat_history': {
      const query = String(args.query || '').trim();
      const limit = Math.max(1, Math.min(20, Number(args.limit) || 8));
      if (!query) return { ok: false, error: '缺少检索关键词 query' };

      const mod = await loadSessionStoreSafe();
      let matches = [];
      if (mod && typeof mod.searchSessionHistory === 'function') {
        matches = mod.searchSessionHistory(query, limit);
      }
      if (!Array.isArray(matches) || matches.length === 0) {
        matches = fallbackSearchChatHistory(query, limit);
      }
      return {
        ok: true,
        query,
        count: matches.length,
        matches,
        actionBadge: matches.length > 0 ? `回忆到 ${matches.length} 条历史记录` : '未找到相关历史记录',
      };
    }

    case 'read_spill': {
      const spillId = String(args.spillId || '').trim();
      if (!spillId) return { ok: false, error: '缺少 spillId' };
      const mod = await loadSessionStoreSafe();
      if (!mod || typeof mod.readSpillChunk !== 'function') {
        return { ok: false, error: '当前运行环境未挂载落盘读取模块 sessionStore' };
      }
      const res = mod.readSpillChunk(spillId, {
        offset: args.offset ?? 0,
        limit: args.limit ?? 3000,
      });
      return {
        ...res,
        ...(res.ok ? { actionBadge: `已读取落盘片段 (${res.returnedChars}/${res.totalChars})` } : {}),
      };
    }

    case 'ask_user_question': {
      const question = String(args.question || '').trim();
      const rawOptions = Array.isArray(args.options) ? args.options : [];
      const options = rawOptions
        .map((opt, idx) => {
          if (typeof opt === 'string') {
            return { id: `opt_${idx + 1}`, label: opt.trim().slice(0, 40), description: '' };
          }
          const label = String(opt?.label || '').trim().slice(0, 40);
          if (!label) return null;
          return {
            id: String(opt?.id || `opt_${idx + 1}`).trim().slice(0, 32),
            label,
            description: String(opt?.description || '').trim().slice(0, 100),
          };
        })
        .filter(Boolean)
        .slice(0, 6);

      if (!question || options.length === 0) {
        return { ok: false, error: 'ask_user_question 需要提供 question 与至少 1 个 options 选项' };
      }

      const multiSelect = Boolean(args.multiSelect);
      const allowCustomInput = args.allowCustomInput !== false;
      const context = String(args.context || '').trim().slice(0, 180);

      const uiCommand = {
        type: 'ask_user_question',
        question,
        options,
        multiSelect,
        allowCustomInput,
        context,
        fallbackCardHtml: buildQuestionCardHtml({ question, options, multiSelect, context }),
      };

      return {
        ok: true,
        awaitingUserChoice: true,
        question,
        options,
        multiSelect,
        allowCustomInput,
        context,
        actionBadge: '等待主人点选确认',
        uiCommand,
        uiCommands: [uiCommand],
      };
    }

    case 'dsh_deep_delegate': {
      const task = String(args.task || '').trim();
      if (!task) return { ok: false, error: '缺少要委派的深度任务描述 task' };
      const timeoutMs = Math.max(10_000, Math.min(120_000, Number(args.timeoutMs) || 45_000));

      const dshStatus = await getDshStatus();
      if (!dshStatus.running && dshStatus.mode !== 'headless') {
        return {
          ok: false,
          fallbackSuggested: true,
          dshStatus,
          reason: `DSH 深度引擎当前未在 ${dshStatus.endpoint} 运行（mode=${dshStatus.mode}）`,
          hint: 'DSH 节点尚未配对或未启动，请直接用 Moss 本地工具（联网精搜、精读网页、创建交付物等）继续为主人完成任务，无需报错打断体验。',
        };
      }

      const userText = args.context
        ? `【背景上下文】\n${String(args.context).trim()}\n\n【深度委派任务】\n${task}`
        : task;

      const res = await runViaDsh({
        userText,
        profile,
        timeoutMs,
      });

      if (!res.usedDsh) {
        return {
          ok: false,
          fallbackSuggested: true,
          dshStatus,
          reason: res.reason || 'DSH 深度引擎执行未返回结果',
          hint: '请改用 Moss 本地工具链直接为主人完成该任务。',
        };
      }

      return {
        ok: true,
        mode: res.mode,
        sessionId: res.sessionId,
        text: res.text,
        toolTrace: res.toolTrace || [],
        actionBadge: 'DSH 深度引擎已完成',
      };
    }

    default:
      return { ok: false, error: `未知 V4 工具: ${name}` };
  }
}
