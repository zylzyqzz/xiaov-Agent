import {
  appendMemory,
  getReminders,
  getTasks,
  readMemory,
  saveReminders,
  saveTasks,
} from './store.mjs';
import { sanitizeInteractiveCardHtml, validateSandboxHtml } from './sandboxValidator.mjs';
import { COMPUTER_USE_TOOL_DEFS, executeComputerUseTool } from '../tools/computerUse.mjs';
import { UIA_COMPUTER_USE_TOOL_DEFS, executeUiaComputerUseTool } from '../tools/visionComputerUse.mjs';
import { WORKSPACE_TOOL_DEFS, executeWorkspaceTool } from '../tools/workspaceTools.mjs';
import { fetchReadableWebpage, runSmartSearch } from '../tools/smartSearch.mjs';
import {
  addLedgerEntry,
  buildLedgerReportHtml,
  buildLifeCardHtml,
  buildSearchSummaryCardHtml,
  getLedgerSummary,
} from '../tools/lifeCards.mjs';
import { fetchLiveWeather } from '../tools/weather.mjs';
import { addMemoryFact, recallRelevantMemories } from './memoryEngine.mjs';
import {
  createWatch,
  deleteWatch,
  executeWatchCheck,
  listWatches,
} from './watchManager.mjs';
import {
  PHONE_CONTROL_CLIENT_TOOL_DEFS,
  PHONE_CONTROL_CLIENT_TOOL_NAMES,
  V41_PHONE_DATA_CLIENT_TOOL_DEFS,
  V41_PHONE_DATA_CLIENT_TOOL_NAMES,
  V4_SERVER_TOOL_DEFS,
  executeV4ServerTool,
  isV4ServerTool,
} from './v4ToolsPack.mjs';

/**
 * Client-side native Android/mobile tools executed on the phone via
 * the Client-Tool Suspend & Resume Protocol (Section 5.1) + V4.0/V4.1 Phone Control & Data.
 */
export const CLIENT_TOOL_NAMES = new Set([
  'phone_calendar_add',
  'phone_calendar_list',
  'phone_set_alarm',
  'phone_sms_read_digest',
  'phone_sms_draft',
  'phone_dial_draft',
  'phone_navigate',
  'phone_device_status',
  ...PHONE_CONTROL_CLIENT_TOOL_NAMES,
  ...V41_PHONE_DATA_CLIENT_TOOL_NAMES,
]);

export const CLIENT_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'phone_calendar_add',
      description: '在主人手机日历中新增一条日程（预填或写入标题、起止时间、地点与备注）',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '日程标题，例如：见王总开会' },
          startIso: { type: 'string', description: '开始时间 ISO8601 字符串，例如 2026-05-01T14:00:00+08:00' },
          endIso: { type: 'string', description: '可选，结束时间 ISO8601 字符串' },
          location: { type: 'string', description: '可选，地点' },
          notes: { type: 'string', description: '可选，备注' },
        },
        required: ['title', 'startIso'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_calendar_list',
      description: '读取主人手机日历未来若干天的日程摘要（仅标题与时间）',
      parameters: {
        type: 'object',
        properties: {
          days: { type: 'number', description: '向后查询的天数，默认 7 天' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_set_alarm',
      description: '在主人手机上设置系统闹钟或倒计时（支持定时闹钟 hour/minute 或倒计时 timerSeconds）',
      parameters: {
        type: 'object',
        properties: {
          hour: { type: 'number', description: '24小时制小时 0-23（设倒计时时可省略）' },
          minute: { type: 'number', description: '分钟 0-59（设倒计时时可省略）' },
          label: { type: 'string', description: '闹钟/倒计时标签，例如：见王总、泡面好了' },
          timerSeconds: { type: 'number', description: '可选，倒计时秒数（与 hour/minute 二选一）' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_sms_read_digest',
      description: '读取手机最近若干小时的快递取件码、航班、高铁、账单短信摘要（手机端本地硬脱敏，验证码绝不上传）',
      parameters: {
        type: 'object',
        properties: {
          hours: { type: 'number', description: '回溯小时数，默认 24' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_sms_draft',
      description: '拉起手机系统短信界面并填好收件人与短信草稿（仅草稿，永远由主人手动点发送）',
      parameters: {
        type: 'object',
        properties: {
          number: { type: 'string', description: '收件人手机号' },
          body: { type: 'string', description: '短信草稿正文' },
        },
        required: ['number', 'body'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_dial_draft',
      description: '跳转到手机拨号盘并填入号码（不自动外呼，由主人确认拨打）',
      parameters: {
        type: 'object',
        properties: {
          number: { type: 'string', description: '电话号码' },
        },
        required: ['number'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_navigate',
      description: '唤起手机地图导航至指定目的地（支持高德/百度/系统地图）',
      parameters: {
        type: 'object',
        properties: {
          destination: { type: 'string', description: '目的地名称或地址' },
        },
        required: ['destination'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_device_status',
      description: '获取手机实时电量、充电状态与网络类型',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
];

export const CORE_CLOUD_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'get_current_time',
      description: '获取当前精确日期、星期和时间',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_tasks',
      description: '查看主人当前的所有待办任务、进度和截止时间',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_task',
      description: '为主人创建一条新的待办任务',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '任务名称' },
          dueLabel: { type: 'string', description: '截止时间描述，例如 明天 10:00、本周五 23:59' },
        },
        required: ['title'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_task',
      description: '修改已有任务的截止时间、进度或标记完成',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '任务编号，如 59；若不确定可留空默认匹配第一条未完成任务' },
          dueLabel: { type: 'string', description: '新的截止时间' },
          progress: { type: 'number', description: '新的进度百分比 0-100' },
          done: { type: 'boolean', description: '是否标记为已完成' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_tasks',
      description: '统一管理主人待办任务：支持查看(list)、新建(create)、更新(update)、删除单条(delete)及清空已完成(clear_done)',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['list', 'create', 'update', 'delete', 'clear_done'],
            description: '操作类型：list / create / update / delete / clear_done',
          },
          id: { type: 'string', description: '任务编号（update 或 delete 时填写）' },
          title: { type: 'string', description: '任务名称（create 时必填，delete 也可按关键词匹配）' },
          dueLabel: { type: 'string', description: '截止时间描述，例如 明天 10:00' },
          progress: { type: 'number', description: '进度百分比 0-100' },
          done: { type: 'boolean', description: '是否标记已完成' },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'schedule_proactive_reminder',
      description: '安排一个定时主动提醒，到点后 Moss 会主动跳出来语音提醒主人',
      parameters: {
        type: 'object',
        properties: {
          message: { type: 'string', description: '到点要提醒的具体事项' },
          delaySeconds: {
            type: 'number',
            description: '多少秒后提醒，例如 60 表示 1 分钟后，600 表示 10 分钟后',
          },
        },
        required: ['message', 'delaySeconds'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_watch_jobs',
      description:
        '管理主人的后台持续盯盘与异步监控任务：支持新建持续监控(create，会立即完成首次基线巡检并返回当前最新动态)、查看列表(list)、删除监控(delete)和立即手动巡检(run_now)。适合持续追踪新闻热点、天气变化、网页更新或自定义动态，内容有新变化时自动发通知和语音提醒。',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['create', 'list', 'delete', 'run_now'],
            description: '操作类型：create / list / delete / run_now',
          },
          id: {
            type: 'string',
            description: '监控任务 ID（delete 或 run_now 时可选填）',
          },
          title: {
            type: 'string',
            description: '监控任务标题（create 时填写；delete 或 run_now 也可按关键词匹配）',
          },
          kind: {
            type: 'string',
            enum: ['news', 'weather', 'webpage', 'custom'],
            description: '监控类型：news(新闻热点) / weather(天气变化) / webpage(网页更新) / custom(自定义)，默认 news',
          },
          query: {
            type: 'string',
            description: '监控目标：搜索关键词、城市名或公开网页 http/https URL（create 时填写）',
          },
          intervalMinutes: {
            type: 'number',
            description: '巡检间隔分钟数（5-1440，默认 30）',
          },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'remember_fact',
      description: '将主人的重要偏好、习惯、人物关系、目标、所在城市或项目背景写入结构化长期记忆图谱与 MEMORY.md',
      parameters: {
        type: 'object',
        properties: {
          note: { type: 'string', description: '简洁的一句话记忆内容' },
          category: {
            type: 'string',
            enum: ['preference', 'habit', 'person', 'goal', 'location', 'note'],
            description: '记忆分类：preference(偏好)/habit(习惯)/person(人物)/goal(目标)/location(地点)/note(备注)',
          },
        },
        required: ['note'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_live_weather',
      description: '查询指定城市的实时天气、体感温度、湿度风力、未来3天预报与穿衣带伞建议，并自动弹出液态玻璃实时天气卡片',
      parameters: {
        type: 'object',
        properties: {
          city: { type: 'string', description: '城市名称，例如：北京、上海、深圳、杭州、东京' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fetch_and_read_url',
      description: '深度读取任意公开 http/https 网页的正文内容与标题，便于为 Summarize / 总结长文章或提取重点',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: '需要深度阅读的公开网页完整 URL（http:// 或 https://）' },
        },
        required: ['url'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'query_ledger_report',
      description: '查询本月（或指定月份）消费账单分析，计算总支出、分类占比与最近明细，并弹出液态玻璃消费分析卡片',
      parameters: {
        type: 'object',
        properties: {
          month: { type: 'string', description: '可选，月份格式 YYYY-MM，默认当前月份' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'start_focus_timer',
      description: '在手机 App 内开启沉浸式番茄钟/深度专注计时器（1-180 分钟）',
      parameters: {
        type: 'object',
        properties: {
          minutes: { type: 'number', description: '专注时长（分钟，1-180，默认 25）' },
          label: { type: 'string', description: '专注主题标签，例如：深度专注、写方案、背单词' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_fetch_info',
      description: '联网查询天气或公开网页摘要信息（例如查某个城市天气）',
      parameters: {
        type: 'object',
        properties: {
          queryType: { type: 'string', enum: ['weather', 'url'], description: '查询类型' },
          city: { type: 'string', description: '城市名（查天气时填，如 Beijing / Shanghai / 深圳）' },
          url: { type: 'string', description: '公开网页 URL（queryType 为 url 时填）' },
        },
        required: ['queryType'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_search_and_open',
      description:
        '高精度 AI 联网精准搜索新闻、实时资讯、百科或攻略。默认【严禁直接弹出充满广告的外部浏览器页面】，而是由 AI 在后台清洗并直接弹出零广告的「AI 精准总结小卡片」！仅当主人明确要求“帮我打开官网/打开这个网页/用浏览器打开”时，才将 openBrowser 设为 true 直接打开干净的官网或原文页。',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description:
              '精炼、聚焦核心关键词的搜索词（去掉口语），例如："2026 AI 行业最新热点新闻"、"DeepSeek 最新模型"',
          },
          openBrowser: {
            type: 'boolean',
            description: '仅当主人明确要求打开外部网页/官网时才设为 true；日常搜新闻/查信息请保持 false（默认 false，弹纯净 AI 总结卡片）',
          },
          directUrl: {
            type: 'string',
            description: '可选：当主人明确要求打开某官网（如 https://www.bilibili.com ）时直接传入干净官网地址',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'render_interactive_card',
      description: '在手机 App 内弹出精美的自包含 HTML/CSS 深色暗潮交互卡片（如比价表、行程卡、新闻摘要卡、清单卡、小工具）',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '卡片顶部标题' },
          html: {
            type: 'string',
            description: '自包含 HTML/CSS/轻量内联 JS（严禁外部脚本/网络请求/fetch/cookie）',
          },
        },
        required: ['title', 'html'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_expense',
      description: '一句话快速记账（记录支出或收入到云端账本）并自动在手机 App 内弹出深色液态玻璃记账卡片（含本笔明细、本月总支出与最近 5 笔）',
      parameters: {
        type: 'object',
        properties: {
          amount: { type: 'number', description: '金额（正数，单位人民币元），例如 32.5' },
          category: { type: 'string', description: '分类，例如：餐饮、咖啡、交通、购物、娱乐、医疗、工资' },
          note: { type: 'string', description: '备注说明，例如：冰美式和三明治' },
          type: {
            type: 'string',
            enum: ['expense', 'income'],
            description: '账目类型：expense 支出（默认）或 income 收入',
          },
        },
        required: ['amount'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'render_life_card',
      description: '渲染并弹出深色液态玻璃生活卡片：支持天气穿衣卡（weather）、记账总览卡（ledger）、每日简报/行程/热点总结卡（briefing）',
      parameters: {
        type: 'object',
        properties: {
          cardType: {
            type: 'string',
            enum: ['weather', 'ledger', 'briefing'],
            description: '卡片类型：weather（天气穿衣卡）、ledger（本月账单卡）、briefing（每日简报/行程/热点总结卡）',
          },
          title: { type: 'string', description: '卡片顶部标题，例如：上海天气与穿衣指南、今日重点简报' },
          data: {
            type: 'object',
            description:
              '结构化卡片数据。weather: { city, temp, feelsLike, condition, humidity, wind, outfitAdvice, travelTip }；ledger: { month }（自动聚合账本）；briefing: { title, subtitle, tag, items: [{ title, detail, time, tag }], actionAdvice }',
          },
        },
        required: ['cardType'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'sandbox_apply_html',
      description: '使用自包含 HTML/CSS/SVG/Canvas 为小生命添加沙盒挂件、光效、皮肤或自定义小组件（需主人开启 HTML 自我改造授权）',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: '主人的改造需求摘要' },
          mode: {
            type: 'string',
            enum: ['overlay_html', 'custom_stage_html'],
            description: 'overlay_html 为透明叠加在 3D 小生命上的挂件/特效，custom_stage_html 为全屏自绘舞台，默认 overlay_html',
          },
          htmlCode: {
            type: 'string',
            description: '完整自包含 HTML/CSS/SVG/Canvas 代码（≤48KB，严禁 fetch/XHR/WebSocket/eval/localStorage/cookie/外链资源）',
          },
        },
        required: ['prompt', 'htmlCode'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'sandbox_repair_patch',
      description: '当小生命的 HTML 沙盒运行崩溃或报错时，根据报错信息生成修复后的纯净沙盒代码并热重载',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: '原需求或修复说明' },
          brokenHtml: { type: 'string', description: '发生故障的旧 HTML 代码' },
          errorMessage: { type: 'string', description: '崩溃看门狗捕获到的错误信息' },
          fixedHtml: { type: 'string', description: '修复后的自包含 HTML 代码' },
          mode: {
            type: 'string',
            enum: ['overlay_html', 'custom_stage_html'],
            description: '沙盒模式，默认 overlay_html',
          },
        },
        required: ['prompt', 'errorMessage', 'fixedHtml'],
      },
    },
  },
];

// Full legacy export (kept for backwards compatibility)
export const TOOL_DEFINITIONS = [
  ...CORE_CLOUD_TOOL_DEFS,
  ...CLIENT_TOOL_DEFS,
  ...COMPUTER_USE_TOOL_DEFS,
  ...UIA_COMPUTER_USE_TOOL_DEFS,
  ...WORKSPACE_TOOL_DEFS,
];

/**
 * Returns the exact DeepSeek tool list for the current profile.
 * In V2.0 Phone-First mode, PC/Workspace tools are ONLY exposed when
 * `profile.permissions.pcCompanionBridge === true`, keeping prompts sleek & fast.
 */
export function getToolDefinitionsForProfile(profile = {}) {
  const perms = profile?.permissions || {};
  const tools = [
    ...CORE_CLOUD_TOOL_DEFS,
    ...CLIENT_TOOL_DEFS,
    ...V41_PHONE_DATA_CLIENT_TOOL_DEFS,
    ...V4_SERVER_TOOL_DEFS,
  ];
  if (perms.phoneControl !== false) {
    tools.push(...PHONE_CONTROL_CLIENT_TOOL_DEFS);
  }
  if (perms.pcCompanionBridge === true) {
    tools.push(
      ...COMPUTER_USE_TOOL_DEFS,
      ...UIA_COMPUTER_USE_TOOL_DEFS,
      ...WORKSPACE_TOOL_DEFS
    );
  }
  return tools;
}

export async function executeTool(name, args = {}, profile = {}) {
  const perms = profile.permissions || {};

  if (isV4ServerTool(name)) {
    return executeV4ServerTool(name, args, profile);
  }

  if (name === 'pc_inspect_ui_tree' || name === 'pc_click_element') {
    if (!perms.pcCompanionBridge) {
      return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「连接家里电脑扩展」授权。' };
    }
    return executeUiaComputerUseTool(name, args, perms);
  }
  if (name.startsWith('pc_')) {
    if (!perms.pcCompanionBridge) {
      return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「连接家里电脑扩展」授权。' };
    }
    return executeComputerUseTool(name, args, perms);
  }
  if (name.startsWith('file_') || name.startsWith('code_')) {
    if (!perms.pcCompanionBridge) {
      return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「连接家里电脑扩展」授权。' };
    }
    return executeWorkspaceTool(name, args, perms);
  }

  switch (name) {
    case 'get_current_time': {
      const now = new Date();
      return {
        ok: true,
        localTime: now.toLocaleString('zh-CN', { hour12: false }),
        iso: now.toISOString(),
        weekday: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()],
      };
    }

    case 'list_tasks': {
      return { ok: true, tasks: getTasks() };
    }

    case 'create_task': {
      if (!perms.taskManagement) {
        return { ok: false, code: 'PERMISSION_DENIED', error: '未获得「待办与日程管理」授权，请提示主人在设置中开启。' };
      }
      const tasks = getTasks();
      const item = {
        id: String(Math.floor(70 + Math.random() * 29)),
        title: String(args.title || '新待办').trim(),
        dueLabel: String(args.dueLabel || '待定 · 已盯紧'),
        progress: 0,
        done: false,
        createdAt: Date.now(),
      };
      saveTasks([item, ...tasks]);
      return { ok: true, created: item, actionBadge: `已新建任务 #${item.id}` };
    }

    case 'update_task': {
      if (!perms.taskManagement) {
        return { ok: false, code: 'PERMISSION_DENIED', error: '未获得「待办与日程管理」授权。' };
      }
      const tasks = getTasks();
      let idx = args.id ? tasks.findIndex((t) => String(t.id) === String(args.id)) : -1;
      if (idx < 0) idx = tasks.findIndex((t) => !t.done);
      if (idx < 0) return { ok: false, error: '当前没有未完成的待办任务' };

      const target = { ...tasks[idx] };
      if (args.dueLabel) target.dueLabel = String(args.dueLabel);
      if (typeof args.progress === 'number') target.progress = Math.max(0, Math.min(100, args.progress));
      if (typeof args.done === 'boolean') {
        target.done = args.done;
        if (args.done) target.progress = 100;
      }
      tasks[idx] = target;
      saveTasks(tasks);
      return {
        ok: true,
        updated: target,
        actionBadge: target.done ? `已完成 #${target.id}` : `已更新 #${target.id}`,
      };
    }

    case 'manage_tasks': {
      const action = String(args.action || 'list').trim().toLowerCase();
      if (action === 'list') {
        return { ok: true, tasks: getTasks() };
      }
      if (!perms.taskManagement) {
        return { ok: false, code: 'PERMISSION_DENIED', error: '未获得「待办与日程管理」授权，请提示主人在设置中开启。' };
      }
      const tasks = getTasks();
      if (action === 'create') {
        const item = {
          id: String(Math.floor(70 + Math.random() * 29)),
          title: String(args.title || '新待办').trim(),
          dueLabel: String(args.dueLabel || '待定 · 已盯紧'),
          progress: 0,
          done: false,
          createdAt: Date.now(),
        };
        saveTasks([item, ...tasks]);
        return { ok: true, action, created: item, tasks: [item, ...tasks], actionBadge: `已新建任务 #${item.id}` };
      }
      if (action === 'update') {
        let idx = args.id ? tasks.findIndex((t) => String(t.id) === String(args.id)) : -1;
        if (idx < 0 && args.title) {
          const kw = String(args.title).trim().toLowerCase();
          idx = tasks.findIndex((t) => String(t.title || '').toLowerCase().includes(kw));
        }
        if (idx < 0) idx = tasks.findIndex((t) => !t.done);
        if (idx < 0) return { ok: false, error: '未找到可更新的待办任务' };
        const target = { ...tasks[idx] };
        if (args.title && args.id) target.title = String(args.title).trim();
        if (args.dueLabel) target.dueLabel = String(args.dueLabel);
        if (typeof args.progress === 'number') target.progress = Math.max(0, Math.min(100, args.progress));
        if (typeof args.done === 'boolean') {
          target.done = args.done;
          if (args.done) target.progress = 100;
        }
        tasks[idx] = target;
        saveTasks(tasks);
        return {
          ok: true,
          action,
          updated: target,
          tasks,
          actionBadge: target.done ? `已完成 #${target.id}` : `已更新 #${target.id}`,
        };
      }
      if (action === 'delete') {
        let idx = args.id ? tasks.findIndex((t) => String(t.id) === String(args.id)) : -1;
        if (idx < 0 && args.title) {
          const kw = String(args.title).trim().toLowerCase();
          idx = tasks.findIndex((t) => String(t.title || '').toLowerCase().includes(kw));
        }
        if (idx < 0) return { ok: false, error: '未找到要删除的待办任务' };
        const [removed] = tasks.splice(idx, 1);
        saveTasks(tasks);
        return {
          ok: true,
          action,
          deleted: removed,
          tasks,
          actionBadge: `已删除任务 #${removed.id}`,
        };
      }
      if (action === 'clear_done') {
        const remaining = tasks.filter((t) => !t.done);
        const clearedCount = tasks.length - remaining.length;
        saveTasks(remaining);
        return {
          ok: true,
          action,
          clearedCount,
          tasks: remaining,
          actionBadge: clearedCount > 0 ? `已清理 ${clearedCount} 条已完成待办` : '暂无已完成待办可清理',
        };
      }
      return { ok: false, error: `不支持的任务操作：${action}` };
    }

    case 'schedule_proactive_reminder': {
      if (!perms.proactiveReminders) {
        return { ok: false, code: 'PERMISSION_DENIED', error: '未获得「主动提醒」授权。' };
      }
      const delay = Math.max(5, Math.min(86400, Number(args.delaySeconds) || 60));
      const rem = {
        id: `rem_${Date.now()}`,
        message: String(args.message || '时间到啦').trim(),
        fireAt: Date.now() + delay * 1000,
        fired: false,
      };
      const list = getReminders();
      saveReminders([...list, rem]);
      return {
        ok: true,
        reminder: rem,
        actionBadge: `${delay < 60 ? `${delay}秒` : `${Math.round(delay / 60)}分钟`}后主动喊你`,
      };
    }

    case 'manage_watch_jobs': {
      const action = String(args.action || 'list').trim().toLowerCase();
      if (action === 'list') {
        const watches = listWatches();
        return {
          ok: true,
          action,
          watches,
          actionBadge: watches.length > 0 ? `正在持续监控 ${watches.length} 项` : '暂无持续监控任务',
        };
      }

      if (action === 'create') {
        if (perms.webTools === false) {
          return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「联网查询」授权，无法开启持续监控。' };
        }
        const query = String(args.query || args.title || '').trim();
        const title = String(args.title || query).trim();
        if (!query) {
          return { ok: false, error: '请提供要持续监控的目标内容（关键词、城市名或网页链接）' };
        }
        const watch = createWatch({
          title,
          kind: args.kind,
          query,
          intervalMinutes: args.intervalMinutes,
        });

        let baseline = null;
        try {
          baseline = await executeWatchCheck(watch, { forceAlert: false, silentBaseline: true });
        } catch (err) {
          baseline = { watch, error: err?.message || '首次基线巡检暂未获取到结果' };
        }
        const finalWatch = baseline?.watch || watch;
        return {
          ok: true,
          action,
          watch: finalWatch,
          initialSummary: finalWatch.lastSummary || '',
          initialUrl: baseline?.url || null,
          baselineError: baseline?.error || null,
          watches: listWatches(),
          actionBadge: `已开启持续监控 · ${finalWatch.title.slice(0, 14)}`,
        };
      }

      if (action === 'delete') {
        const watches = listWatches();
        let target = args.id ? watches.find((w) => String(w.id) === String(args.id)) : null;
        if (!target && (args.title || args.query)) {
          const kw = String(args.title || args.query).trim().toLowerCase();
          target = watches.find(
            (w) =>
              String(w.title || '').toLowerCase().includes(kw) ||
              String(w.query || '').toLowerCase().includes(kw)
          );
        }
        if (!target) {
          return { ok: false, error: '未找到要删除的持续监控任务' };
        }
        const removed = deleteWatch(target.id);
        return {
          ok: true,
          action,
          deleted: removed.watch || target,
          watches: listWatches(),
          actionBadge: `已关闭监控 · ${target.title.slice(0, 14)}`,
        };
      }

      if (action === 'run_now') {
        if (perms.webTools === false) {
          return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「联网查询」授权，无法立即巡检。' };
        }
        const watches = listWatches();
        let target = args.id ? watches.find((w) => String(w.id) === String(args.id)) : null;
        if (!target && (args.title || args.query)) {
          const kw = String(args.title || args.query).trim().toLowerCase();
          target = watches.find(
            (w) =>
              String(w.title || '').toLowerCase().includes(kw) ||
              String(w.query || '').toLowerCase().includes(kw)
          );
        }
        if (!target) {
          target = watches.find((w) => w.active) || watches[0] || null;
        }
        if (!target) {
          return { ok: false, error: '当前没有可巡检的监控任务' };
        }
        const result = await executeWatchCheck(target, { forceAlert: true });
        return {
          ok: true,
          action,
          changed: result.changed,
          watch: result.watch,
          alert: result.alert,
          error: result.error || null,
          watches: listWatches(),
          actionBadge: `已完成巡检 · ${target.title.slice(0, 14)}`,
        };
      }

      return { ok: false, error: `不支持的监控操作：${action}` };
    }

    case 'remember_memory':
    case 'remember_fact': {
      const content = String(args.note || args.content || '').trim();
      if (!content) {
        return { ok: false, error: '记忆内容不能为空' };
      }
      const category = String(args.category || 'note').trim();
      const fact = addMemoryFact({ content, category, weight: 2 });
      appendMemory(content);
      return { ok: true, saved: content, memory: fact, actionBadge: '已写入长期记忆' };
    }

    case 'get_live_weather': {
      if (perms.webTools === false) {
        return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「联网查询」授权。' };
      }
      const city = String(args.city || '北京').trim() || '北京';
      const weather = await fetchLiveWeather(city);
      if (!weather.ok) {
        return { ok: false, city, error: weather.error || '实时天气查询失败' };
      }
      const title = `${weather.city}实时天气`;
      const html = buildLifeCardHtml('weather', {
        city: weather.city,
        temp: weather.tempC,
        feelsLike: weather.feelsLikeC,
        condition: weather.condition,
        humidity: weather.humidity,
        wind: weather.wind,
        low: weather.todayMinC,
        high: weather.todayMaxC,
        outfitAdvice: weather.dressingTip,
        travelTip: weather.umbrellaTip,
        forecast: weather.forecast,
      });
      const uiCommand = {
        type: 'show_card',
        title,
        html,
      };
      return {
        ok: true,
        ...weather,
        actionBadge: `${weather.city} ${weather.tempC ?? '--'}°C ${weather.condition}`,
        uiCommand,
        uiCommands: [uiCommand],
      };
    }

    case 'fetch_and_read_url': {
      if (perms.webTools === false) {
        return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「联网查询」授权。' };
      }
      const targetUrl = String(args.url || '').trim();
      if (!targetUrl) {
        return { ok: false, error: '缺少网页链接 url' };
      }
      const page = await fetchReadableWebpage(targetUrl);
      if (!page.ok) {
        return { ok: false, url: targetUrl, error: page.error || '读取网页失败' };
      }
      return {
        ...page,
        actionBadge: `已深度阅读：${String(page.title || page.source || '网页').slice(0, 12)}`,
      };
    }

    case 'query_ledger_report': {
      const summary = getLedgerSummary(args.month);
      const title = '消费账单分析';
      const html = buildLedgerReportHtml(summary);
      const uiCommand = {
        type: 'show_card',
        title,
        html,
      };
      return {
        ok: true,
        summary,
        actionBadge: `${summary.month} 支出 ¥${summary.monthExpense.toFixed(2)}`,
        uiCommand,
        uiCommands: [uiCommand],
      };
    }

    case 'start_focus_timer': {
      const rawMinutes = Number(args.minutes);
      const minutes = Number.isFinite(rawMinutes)
        ? Math.max(1, Math.min(180, Math.round(rawMinutes)))
        : 25;
      const label = String(args.label || '深度专注').trim().slice(0, 32) || '深度专注';
      const uiCommand = {
        type: 'start_focus_timer',
        minutes,
        label,
      };
      return {
        ok: true,
        minutes,
        label,
        actionBadge: `开启专注 ${minutes} 分钟 · ${label.slice(0, 8)}`,
        uiCommand,
        uiCommands: [uiCommand],
      };
    }

    case 'web_fetch_info': {
      if (!perms.webTools) {
        return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「联网查询」授权。' };
      }
      try {
        if (args.queryType === 'weather') {
          const city = encodeURIComponent(args.city || 'Beijing');
          const r = await fetch(`https://wttr.in/${city}?format=j1`, {
            signal: AbortSignal.timeout(7000),
          });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const j = await r.json();
          const cur = j?.current_condition?.[0];
          return {
            ok: true,
            city: args.city || 'Beijing',
            tempC: cur?.temp_C,
            feelsLikeC: cur?.FeelsLikeC,
            desc: cur?.lang_zh?.[0]?.value || cur?.weatherDesc?.[0]?.value,
            actionBadge: `已查 ${args.city || '实时'} 天气`,
          };
        }
        if (args.url && /^https?:\/\//i.test(args.url)) {
          const r = await fetch(args.url, { signal: AbortSignal.timeout(7000) });
          const text = (await r.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 800);
          return { ok: true, snippet: text, actionBadge: '已抓取网页信息' };
        }
        return { ok: false, error: '缺少有效参数' };
      } catch (e) {
        return { ok: false, error: `联网查询暂时失败: ${e.message}` };
      }
    }

    case 'web_search_and_open': {
      if (perms.webTools === false && perms.webBrowserOverlay === false) {
        return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「联网搜索与悬浮视窗」授权。' };
      }
      const query = String(args.query || '').trim();
      const directUrl = String(args.directUrl || '').trim();
      if (!query && !directUrl) {
        return { ok: false, error: '缺少搜索关键词 query' };
      }

      // Direct clean official site shortcut when user explicitly wants to open a homepage/website
      const OFFICIAL_HOMEPAGES = [
        [/哔哩哔哩|b站|bilibili/i, 'https://m.bilibili.com', '哔哩哔哩官网'],
        [/知乎|zhihu/i, 'https://www.zhihu.com', '知乎官网'],
        [/deepseek|深度求索/i, 'https://www.deepseek.com', 'DeepSeek 官网'],
        [/github/i, 'https://github.com', 'GitHub 官网'],
        [/小红书/i, 'https://www.xiaohongshu.com', '小红书官网'],
        [/抖音/i, 'https://www.douyin.com', '抖音官网'],
        [/微博/i, 'https://m.weibo.cn', '微博'],
        [/百度/i, 'https://www.baidu.com', '百度'],
      ];

      const explicitBrowser = args.openBrowser === true || args.openTopResult === true || Boolean(directUrl);
      if (explicitBrowser) {
        let targetUrl = /^https?:\/\//i.test(directUrl) ? directUrl : '';
        let targetTitle = query || '网页浏览';
        if (!targetUrl) {
          for (const [re, homeUrl, homeTitle] of OFFICIAL_HOMEPAGES) {
            if (re.test(query)) {
              targetUrl = homeUrl;
              targetTitle = homeTitle;
              break;
            }
          }
        }
        if (targetUrl) {
          const uiCommand = {
            type: 'open_browser',
            url: targetUrl,
            title: targetTitle,
            summaryCards: [],
          };
          return {
            ok: true,
            query,
            topUrl: targetUrl,
            topTitle: targetTitle,
            openedUrl: targetUrl,
            actionBadge: `已直达官网：${targetTitle.slice(0, 12)}`,
            uiCommand,
            uiCommands: [uiCommand],
          };
        }
      }

      const search = await runSmartSearch(query, { limit: 6 });
      const results = search.results || [];
      const topUrl =
        search.topUrl || `https://cn.bing.com/search?q=${encodeURIComponent(search.cleanedQuery || query)}`;
      const displayTitle = search.topTitle || search.cleanedQuery || query;

      // Best-effort quick clean text excerpt from top result for richer AI summary (never blocks > 2.6s)
      let deepExcerpt = '';
      if (!explicitBrowser && results[0]?.url && /^https?:\/\//i.test(results[0].url)) {
        try {
          const page = await Promise.race([
            fetchReadableWebpage(results[0].url),
            new Promise((resolve) => setTimeout(() => resolve({ ok: false }), 2600)),
          ]);
          if (page?.ok && page.text) {
            deepExcerpt = String(page.text).slice(0, 600);
          }
        } catch {
          // ignore excerpt timeout
        }
      }

      const uiCommand = explicitBrowser
        ? {
            type: 'open_browser',
            url: topUrl,
            title: displayTitle,
            summaryCards: results,
          }
        : {
            type: 'show_card',
            title: `AI 精搜 · ${(search.cleanedQuery || query).slice(0, 14)}`,
            html: buildSearchSummaryCardHtml(search.cleanedQuery || query, results, deepExcerpt),
          };

      return {
        ok: true,
        query: search.query,
        cleanedQuery: search.cleanedQuery,
        intent: search.intent,
        resultCount: results.length,
        results,
        deepExcerpt,
        topUrl,
        topTitle: displayTitle,
        openedUrl: explicitBrowser ? topUrl : null,
        fallbackUsed: results.length === 0,
        actionBadge: explicitBrowser
          ? `已打开网页：${(search.cleanedQuery || query).slice(0, 12)}`
          : `AI 精准直搜：${(search.cleanedQuery || query).slice(0, 12)}`,
        uiCommand,
        uiCommands: [uiCommand],
      };
    }

    case 'render_interactive_card': {
      if (perms.webBrowserOverlay === false) {
        return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「悬浮视窗与交互卡片」授权。' };
      }
      const title = String(args.title || 'Moss 交互卡片').trim();
      const rawHtml = String(args.html || '').trim();
      if (!rawHtml) {
        return { ok: false, error: '缺少卡片 HTML 内容' };
      }
      const safeHtml = sanitizeInteractiveCardHtml(rawHtml, title);
      return {
        ok: true,
        title,
        actionBadge: `已弹出卡片：${title.slice(0, 12)}`,
        uiCommand: {
          type: 'open_card',
          title,
          html: safeHtml,
        },
      };
    }

    case 'log_expense': {
      try {
        const { entry, summary } = addLedgerEntry({
          amount: args.amount,
          category: args.category,
          note: args.note,
          type: args.type,
        });
        const sign = entry.type === 'income' ? '+' : '-';
        const title = `${entry.type === 'income' ? '入账' : '记账'} ${sign}¥${entry.amount.toFixed(2)}`;
        const html = buildLifeCardHtml('ledger', { entry, summary });
        const uiCommand = {
          type: 'show_card',
          title,
          html,
        };
        return {
          ok: true,
          entry,
          summary,
          actionBadge: `已记账：${entry.category} ${sign}¥${entry.amount.toFixed(2)}`,
          uiCommand,
          uiCommands: [uiCommand],
        };
      } catch (e) {
        return { ok: false, error: `记账失败：${e.message}` };
      }
    }

    case 'render_life_card': {
      if (perms.webBrowserOverlay === false) {
        return { ok: false, code: 'PERMISSION_DENIED', error: '未开启「悬浮视窗与交互卡片」授权。' };
      }
      const rawType = String(args.cardType || 'briefing').trim().toLowerCase();
      const cardType = rawType === 'weather' || rawType === 'ledger' ? rawType : 'briefing';
      const cardData = args.data && typeof args.data === 'object' ? { ...args.data } : {};

      if (cardType === 'ledger' && !cardData.summary) {
        cardData.summary = getLedgerSummary(cardData.month);
      }
      if (cardType === 'briefing' && args.title && !cardData.title) {
        cardData.title = String(args.title).trim();
      }

      const defaultTitle =
        cardType === 'weather'
          ? `${cardData.city || '今日'}天气穿衣卡`
          : cardType === 'ledger'
            ? '本月账单总览'
            : cardData.title || '今日简报与行程';
      const title = String(args.title || defaultTitle).trim();
      const html = buildLifeCardHtml(cardType, cardData);
      const uiCommand = {
        type: 'show_card',
        title,
        html,
      };
      return {
        ok: true,
        cardType,
        title,
        actionBadge: `已生成卡片：${title.slice(0, 12)}`,
        uiCommand,
        uiCommands: [uiCommand],
      };
    }

    case 'sandbox_apply_html': {
      if (perms.htmlSelfEvolution !== true) {
        return {
          ok: false,
          code: 'PERMISSION_DENIED',
          error: '未开启「HTML 自我造型改造」授权，请提示主人在左上角生命中枢的权限设置里开启后再试。',
        };
      }
      const prompt = String(args.prompt || 'HTML 造型改造').trim();
      const mode = args.mode === 'custom_stage_html' ? 'custom_stage_html' : 'overlay_html';
      const validation = validateSandboxHtml(args.htmlCode);
      if (!validation.ok) {
        return {
          ok: false,
          blocked: true,
          violations: validation.violations,
          error: '生成的沙盒代码触发安全拦截，请移除危险 API 或外链后重新生成。',
        };
      }
      return {
        ok: true,
        mode,
        prompt,
        byteSize: validation.byteSize,
        actionBadge: '已上线沙盒新造型',
        uiCommand: {
          type: 'apply_sandbox',
          mode,
          htmlCode: validation.sanitizedHtml,
          prompt,
        },
      };
    }

    case 'sandbox_repair_patch': {
      if (perms.htmlSelfEvolution !== true) {
        return {
          ok: false,
          code: 'PERMISSION_DENIED',
          error: '未开启「HTML 自我造型改造」授权，无法热更新沙盒。',
        };
      }
      const prompt = String(args.prompt || '沙盒崩溃自修').trim();
      const mode = args.mode === 'custom_stage_html' ? 'custom_stage_html' : 'overlay_html';
      const errorMessage = String(args.errorMessage || '').trim();
      const validation = validateSandboxHtml(args.fixedHtml);
      if (!validation.ok) {
        return {
          ok: false,
          blocked: true,
          violations: validation.violations,
          error: '修复后的沙盒代码未通过安全校验，请移除危险调用后重试。',
        };
      }
      return {
        ok: true,
        repaired: true,
        mode,
        prompt,
        errorMessage,
        byteSize: validation.byteSize,
        actionBadge: '已完成沙盒急救自修',
        uiCommand: {
          type: 'apply_sandbox',
          mode,
          htmlCode: validation.sanitizedHtml,
          prompt,
          repaired: true,
        },
      };
    }

    default:
      return { ok: false, error: `未知工具: ${name}` };
  }
}

export function buildMemoryContext(userText = '') {
  const recalled = recallRelevantMemories(userText, 8);
  const legacy = readMemory().slice(-1200).trim();
  const blocks = [];
  if (recalled) {
    blocks.push(`结构化关联记忆（按当前话题召回）：\n${recalled}`);
  }
  if (legacy) {
    blocks.push(`历史档案（MEMORY.md）：\n${legacy}`);
  }
  return blocks.join('\n\n') || '暂无长期记忆。';
}
