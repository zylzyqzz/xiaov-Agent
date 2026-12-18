/**
 * Moss / Voo V5.0 On-Device Standalone ReAct Agent Loop (Zero-Server DSH-Grade)
 *
 * Runs the complete multi-step reasoning + tool-calling + streaming TTS pipeline
 * directly on the user's phone/browser using their own Aliyun Bailian API Key:
 * - Zero backend server required
 * - True SSE streaming with parallel first-sentence Qwen3-TTS audio_chunk emission
 * - All local life/productivity tools + free Open-Meteo live weather + Bailian native search
 * - Full 21 Android phone client-tool Suspend & Resume protocol (with qwen3-vl-plus
 *   automatic screenshot coordinate reading!)
 * - Clean `ask_user_question` & high-risk approval Suspend & Resume protocol
 * - Zero "走神" fallback — guaranteed clean synthesis on max steps
 */

import type { BotTask, MobilePermissionsConfig, MossMood, MossProfile } from '../types';
import type {
  ClientToolCall,
  ClientToolResult,
  DeviceContext,
  EvolutionStageLevel,
  UiCommand,
} from './evolutionTypes';
import { getEffectiveStageLevel } from './evolutionTypes';
import type {
  AgentStreamCallbacks,
  AgentTurnResponse,
  ChatAudioChunk,
  PendingInteractionPayload,
  ToolTraceEntry,
} from './apiClient';
import {
  addLocalExpense,
  addLocalMemory,
  appendLocalChatTurns,
  appendLocalSessionEvent,
  autoExtractLocalMemoriesFromText,
  createLocalDeliverable,
  createLocalSchedule,
  deleteLocalSchedule,
  deriveLocalSessionMessages,
  getLocalEvolution,
  getLocalLedgerSummary,
  getLocalProfile,
  getLocalStageSpec,
  getLocalTasks,
  getStandaloneConfig,
  hasValidBailianKey,
  listLocalSchedules,
  recallLocalMemories,
  saveLocalTasks,
  searchLocalSessionHistory,
  awardLocalXp,
  type DeliverableFormat,
  type LocalLedgerSummary,
  type LocalScheduleItem,
  type ScheduleActionKind,
  type ScheduleTimingKind,
} from './localBrainStore';
import {
  analyzeImageWithBailianVision,
  streamBailianChat,
  stripBailianScratchpad,
  stripStageDirections,
  synthesizeBailianTts,
  type BailianChatMessage,
  type BailianToolCall,
  type BailianToolDefinition,
} from './dashscopeDirect';

/* -------------------------------------------------------------------------- */
/*  Constants & Tool Registries                                               */
/* -------------------------------------------------------------------------- */

const MAX_REACT_STEPS = 8;
const PENDING_TURN_TTL_MS = 120_000;

export const LOCAL_ANDROID_CLIENT_TOOL_NAMES = new Set<string>([
  // 8 Core Mobile Tools
  'phone_calendar_add',
  'phone_calendar_list',
  'phone_set_alarm',
  'phone_sms_read_digest',
  'phone_sms_draft',
  'phone_dial_draft',
  'phone_navigate',
  'phone_device_status',
  // 7 V4.0 Accessibility Phone Control Tools
  'phone_open_app',
  'phone_ui_dump',
  'phone_screenshot',
  'phone_tap',
  'phone_swipe',
  'phone_input',
  'phone_key',
  // 6 V4.1 Phone Data & System Control Tools
  'phone_contacts_search',
  'phone_call_log_read',
  'phone_get_location',
  'phone_clipboard_read',
  'phone_clipboard_write',
  'phone_system_control',
]);

const TOOL_PROGRESS_LABELS: Record<string, string> = {
  get_current_time: '正在核对当前时间…',
  manage_tasks: '正在同步待办清单…',
  list_tasks: '正在查看待办清单…',
  create_task: '正在记录新待办…',
  update_task: '正在更新待办进度…',
  log_expense: '正在记账入库并生成账单卡片…',
  query_ledger_report: '正在统计分类账单与消费趋势…',
  start_focus_timer: '正在为你开启专注番茄钟…',
  remember_fact: '正在写入本地长期记忆…',
  search_chat_history: '正在检索本地历史对话…',
  get_live_weather: '正在拉取实时天气与未来三天预报…',
  web_search_and_open: '正在用百炼联网精准检索并提炼要点…',
  schedule_create: '正在创建本地定时计划…',
  schedule_list: '正在查看定时计划列表…',
  schedule_delete: '正在删除定时计划…',
  render_interactive_card: '正在排版精美互动卡片…',
  create_deliverable: '正在生成可下载交付文档…',
  sandbox_apply_html: '正在校验并装载沙盒挂件…',
  ask_user_question: '正在向主人确认关键细节…',
  phone_calendar_add: '正在写入手机日历…',
  phone_calendar_list: '正在读取手机日程…',
  phone_set_alarm: '正在设置手机闹钟…',
  phone_sms_read_digest: '正在扫描快递/行程短信…',
  phone_sms_draft: '正在准备短信草稿…',
  phone_dial_draft: '正在唤起拨号盘…',
  phone_navigate: '正在唤起地图导航…',
  phone_device_status: '正在读取手机状态…',
  phone_open_app: '正在手机端打开目标应用…',
  phone_ui_dump: '正在读取当前手机界面结构…',
  phone_screenshot: '正在截取手机画面并识图分析…',
  phone_tap: '正在手机端点击目标控件…',
  phone_swipe: '正在手机端滑动页面…',
  phone_input: '正在手机端输入文字…',
  phone_key: '正在执行手机系统按键…',
  phone_contacts_search: '正在查找手机通讯录…',
  phone_call_log_read: '正在读取最近通话记录…',
  phone_get_location: '正在获取当前位置…',
  phone_clipboard_read: '正在读取剪贴板内容…',
  phone_clipboard_write: '正在写入剪贴板…',
  phone_system_control: '正在调节手机系统设置…',
};

const HIGH_RISK_PHONE_RE =
  /(?:付款|立即支付|确认支付|转账|确认转账|免密|注销账号|永久删除|清空全部|支付密码|银行卡密码|验证码|发送红包|确认下单)/i;

/* -------------------------------------------------------------------------- */
/*  Public Params Interfaces                                                  */
/* -------------------------------------------------------------------------- */

export interface LocalClientCapabilities {
  platform: 'android' | 'web';
  permissions: MobilePermissionsConfig;
}

export interface RunLocalAgentTurnParams extends AgentStreamCallbacks {
  userText: string;
  clientCapabilities?: LocalClientCapabilities;
  deviceContext?: DeviceContext & {
    sandboxCrash?: { brokenHtml: string; errorMessage: string; prompt: string } | null;
  };
  abortSignal?: AbortSignal;
}

export interface ResumeClientToolsParams extends AgentStreamCallbacks {
  turnId: string;
  results: ClientToolResult[];
  abortSignal?: AbortSignal;
}

export interface ResumeInteractionParams extends AgentStreamCallbacks {
  turnId: string;
  decision?: string;
  approved?: boolean;
  answer?: string;
  optionId?: string;
  label?: string;
  freeText?: string;
  customText?: string;
  abortSignal?: AbortSignal;
}

export interface RunLocalVisionSearchParams extends AgentStreamCallbacks {
  imageDataUrl: string;
  prompt?: string;
  abortSignal?: AbortSignal;
}

/* -------------------------------------------------------------------------- */
/*  Suspended Turns & Active Turn State (Steering / Abort)                    */
/* -------------------------------------------------------------------------- */

interface SuspendedLocalTurn {
  turnId: string;
  kind: 'client_tool' | 'question' | 'approval';
  userText: string;
  messages: BailianChatMessage[];
  tools: BailianToolDefinition[];
  uiCommands: UiCommand[];
  toolTrace: ToolTraceEntry[];
  stepCount: number;
  usedTools: boolean;
  pendingToolCalls?: BailianToolCall[];
  pendingQuestionCallId?: string;
  pendingQuestionOptions?: PendingInteractionPayload['options'];
  pendingApprovalToolCall?: BailianToolCall;
  clientCapabilities?: LocalClientCapabilities;
  deviceContext?: RunLocalAgentTurnParams['deviceContext'];
  expiresAt: number;
}

const suspendedTurns = new Map<string, SuspendedLocalTurn>();

interface ActiveTurnControl {
  abortController: AbortController;
  steeringQueue: string[];
}

let activeTurnControl: ActiveTurnControl | null = null;

function pruneExpiredTurns(): void {
  const now = Date.now();
  for (const [id, item] of suspendedTurns.entries()) {
    if (item.expiresAt <= now) {
      suspendedTurns.delete(id);
    }
  }
}

function makeTurnId(): string {
  return `lturn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function steerLocalAgentTurn(text: string): { ok: boolean; active: boolean } {
  const clean = String(text || '').trim();
  if (!activeTurnControl || !clean) {
    return { ok: false, active: Boolean(activeTurnControl) };
  }
  activeTurnControl.steeringQueue.push(clean);
  return { ok: true, active: true };
}

export function abortLocalAgentTurn(): { ok: boolean } {
  if (!activeTurnControl) return { ok: false };
  try {
    activeTurnControl.abortController.abort(new Error('USER_ABORTED'));
  } catch {
    // ignore
  }
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/*  Tool Definitions (Local + All 21 Android Client Tools)                    */
/* -------------------------------------------------------------------------- */

const LOCAL_BRAIN_TOOL_DEFS: BailianToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_current_time',
      description: '获取当前精确日期、星期和本地时间',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_tasks',
      description:
        '统一管理主人待办任务：支持查看(list)、新建(create)、更新(update)、删除(delete)与清空已完成(clear_done)',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['list', 'create', 'update', 'delete', 'clear_done'],
            description: '操作类型',
          },
          id: { type: 'string', description: '任务 ID（update 或 delete 时填）' },
          title: { type: 'string', description: '任务名称（create 时必填，delete 可按关键词匹配）' },
          dueLabel: { type: 'string', description: '截止时间描述，如 明天 10:00' },
          progress: { type: 'number', description: '进度百分比 0-100' },
          done: { type: 'boolean', description: '是否已完成' },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_expense',
      description: '记录一笔支出或收入到本地账本，并弹出精美液态玻璃记账卡片',
      parameters: {
        type: 'object',
        properties: {
          amount: { type: 'number', description: '金额（正数，人民币元）' },
          category: { type: 'string', description: '分类，如 餐饮、咖啡、交通、购物、娱乐、工资' },
          note: { type: 'string', description: '备注说明' },
          type: { type: 'string', enum: ['expense', 'income'], description: '支出或收入，默认 expense' },
        },
        required: ['amount'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'query_ledger_report',
      description: '查询本月（或指定月份 YYYY-MM）本地消费账单分析与分类占比，并弹出分析卡片',
      parameters: {
        type: 'object',
        properties: {
          month: { type: 'string', description: '可选，格式 YYYY-MM，默认本月' },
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
          minutes: { type: 'number', description: '专注时长分钟数（默认 25）' },
          label: { type: 'string', description: '专注主题标签，如 写方案、背单词' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'remember_fact',
      description: '将主人的重要偏好、习惯、人物、目标或所在城市写入本地长期记忆库',
      parameters: {
        type: 'object',
        properties: {
          note: { type: 'string', description: '简洁的一句话记忆内容' },
          category: {
            type: 'string',
            enum: ['preference', 'habit', 'person', 'goal', 'location', 'note'],
            description: '记忆分类',
          },
        },
        required: ['note'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_chat_history',
      description: '在本地持久化历史对话中全文检索过去的讨论内容或决定',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索关键词' },
          limit: { type: 'number', description: '最多返回条数（1-20，默认 8）' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_live_weather',
      description: '实时查询指定城市的当前天气、体感温度、风速湿度、未来3天预报与穿衣带伞建议，并自动弹出天气卡片',
      parameters: {
        type: 'object',
        properties: {
          city: { type: 'string', description: '城市名，例如 北京、上海、深圳、杭州、东京' },
        },
        required: ['city'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_search_and_open',
      description:
        '使用阿里云百炼原生联网搜索实时新闻、资讯、攻略或百科，默认弹出零广告「AI 精准总结卡片」；仅当主人明确要求打开官网时才设 openBrowser=true 并传入 directUrl',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '精炼搜索关键词' },
          openBrowser: { type: 'boolean', description: '仅在主人明确要求打开网页时设为 true，默认 false' },
          directUrl: { type: 'string', description: '可选，主人明确指定要打开的干净官网 URL' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'schedule_create',
      description:
        '创建本地持久化定时计划（支持 after / at / every / daily / weekly / cron 六种规则）',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '计划标题' },
          timingKind: {
            type: 'string',
            enum: ['after', 'at', 'every', 'daily', 'weekly', 'cron'],
            description: '定时规则类型',
          },
          afterMinutes: { type: 'number', description: 'after 时：多少分钟后' },
          afterSeconds: { type: 'number', description: 'after 时：多少秒后' },
          runAtIso: { type: 'string', description: 'at 时：目标时间 YYYY-MM-DD HH:mm 或 ISO8601' },
          intervalMinutes: { type: 'number', description: 'every 时：间隔分钟数' },
          timeOfDay: { type: 'string', description: 'daily/weekly 时：HH:mm，如 08:30' },
          weekdays: {
            type: 'array',
            items: { type: 'number' },
            description: 'weekly 时：星期数组 1-7',
          },
          cronExpr: { type: 'string', description: 'cron 时：5段 Cron 表达式' },
          actionKind: {
            type: 'string',
            enum: ['reminder', 'weather_brief', 'news_brief', 'expense_report', 'agent_prompt'],
            description: '到点执行动作',
          },
          message: { type: 'string', description: '提醒话术' },
          city: { type: 'string', description: '天气简报城市' },
          query: { type: 'string', description: '新闻简报关键词' },
          prompt: { type: 'string', description: '通用任务说明' },
        },
        required: ['timingKind', 'actionKind'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'schedule_list',
      description: '查看所有本地定时计划与下一次触发时间',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'schedule_delete',
      description: '按 ID 或标题关键词删除一条本地定时计划',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '定时计划 ID' },
          title: { type: 'string', description: '标题关键词' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'render_interactive_card',
      description: '在 App 内弹出精美的自包含 HTML/CSS 交互卡片（比价表、行程卡、清单卡、小工具等）',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '卡片顶部标题' },
          html: { type: 'string', description: '自包含 HTML/CSS（严禁外链脚本与网络请求）' },
        },
        required: ['title', 'html'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_deliverable',
      description: '生成可本地下载与预览的成品文档（markdown / csv / html / word / excel）并弹出下载卡片',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '文档标题' },
          format: {
            type: 'string',
            enum: ['markdown', 'csv', 'html', 'word', 'excel'],
            description: '输出格式',
          },
          summary: { type: 'string', description: '1-2 句核心摘要' },
          content: { type: 'string', description: '正文内容（Markdown 或 HTML）' },
          headers: { type: 'array', items: { type: 'string' }, description: '表格列标题（csv/excel）' },
          rows: {
            type: 'array',
            items: { type: 'array', items: { type: 'string' } },
            description: '表格行数据',
          },
        },
        required: ['title', 'format'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'sandbox_apply_html',
      description: '使用自包含 HTML/CSS/SVG/Canvas 为小生命添加沙盒挂件、光效或自绘舞台（需已开启 HTML 自我改造授权）',
      parameters: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: '改造需求摘要' },
          mode: {
            type: 'string',
            enum: ['overlay_html', 'custom_stage_html'],
            description: 'overlay_html 透明挂件，custom_stage_html 全屏舞台，默认 overlay_html',
          },
          htmlCode: { type: 'string', description: '自包含 HTML 代码（<=48KB，严禁网络/eval/cookie）' },
        },
        required: ['prompt', 'htmlCode'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ask_user_question',
      description: '当存在关键歧义或需要主人点选方案时，在手机端弹出结构化确认卡片等待主人拍板',
      parameters: {
        type: 'object',
        properties: {
          question: { type: 'string', description: '简洁清晰的问题' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                label: { type: 'string', description: '选项标题（2-12字）' },
                description: { type: 'string', description: '补充说明' },
              },
              required: ['label'],
            },
            description: '2-5 个清晰选项',
          },
          context: { type: 'string', description: '可选，一句话说明原因' },
        },
        required: ['question', 'options'],
      },
    },
  },
];

const ANDROID_PHONE_CLIENT_TOOL_DEFS: BailianToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'phone_calendar_add',
      description: '在手机日历中新增一条日程',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          startIso: { type: 'string' },
          endIso: { type: 'string' },
          location: { type: 'string' },
          notes: { type: 'string' },
        },
        required: ['title', 'startIso'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_calendar_list',
      description: '读取手机日历未来若干天的日程摘要',
      parameters: {
        type: 'object',
        properties: { days: { type: 'number', description: '默认 7 天' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_set_alarm',
      description: '在手机上设置系统闹钟（hour/minute）或倒计时（timerSeconds）',
      parameters: {
        type: 'object',
        properties: {
          hour: { type: 'number' },
          minute: { type: 'number' },
          label: { type: 'string' },
          timerSeconds: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_sms_read_digest',
      description: '读取手机最近快递/航班/账单短信摘要（本地硬脱敏拦截验证码）',
      parameters: { type: 'object', properties: { hours: { type: 'number' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_sms_draft',
      description: '拉起系统短信界面并填好收件人与草稿（由主人手动确认发送）',
      parameters: {
        type: 'object',
        properties: { number: { type: 'string' }, body: { type: 'string' } },
        required: ['number', 'body'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_dial_draft',
      description: '打开手机拨号盘并填入号码',
      parameters: {
        type: 'object',
        properties: { number: { type: 'string' } },
        required: ['number'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_navigate',
      description: '唤起手机地图导航至目的地',
      parameters: {
        type: 'object',
        properties: { destination: { type: 'string' } },
        required: ['destination'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_device_status',
      description: '获取手机实时电量、充电状态与网络类型',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_contacts_search',
      description: '搜索手机通讯录联系人姓名与号码',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' }, limit: { type: 'number' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_call_log_read',
      description: '读取手机最近通话记录摘要',
      parameters: { type: 'object', properties: { limit: { type: 'number' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_get_location',
      description: '获取手机当前城市、地址与经纬度（查本地天气/导航前直接调用）',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_clipboard_read',
      description: '读取手机剪贴板最新文字',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_clipboard_write',
      description: '把整理好的文案/回复写入手机剪贴板',
      parameters: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_system_control',
      description: '快捷控制手电筒、音量、静音与屏幕亮度',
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
          },
          value: { type: 'number' },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_open_app',
      description: '在安卓手机上打开指定 App（支持中文名、包名或深链 URI）',
      parameters: {
        type: 'object',
        properties: {
          appName: { type: 'string' },
          packageName: { type: 'string' },
          intentUri: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_ui_dump',
      description: '通过安卓无障碍服务读取当前屏幕的 UI 节点树与坐标 bounds',
      parameters: {
        type: 'object',
        properties: {
          includeInvisible: { type: 'boolean' },
          maxNodes: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_screenshot',
      description: '截取当前手机屏幕画面并交由 qwen3-vl-plus 识别按钮文本与点击像素坐标',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string' },
          maxWidth: { type: 'number' },
          quality: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_tap',
      description: '点击手机屏幕指定文本控件或像素坐标（严禁自动点击付款/转账/密码确认）',
      parameters: {
        type: 'object',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          text: { type: 'string' },
          viewId: { type: 'string' },
          description: { type: 'string' },
          longPress: { type: 'boolean' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_swipe',
      description: '在手机屏幕执行滑动手势（direction: up/down/left/right 或起止坐标）',
      parameters: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
          startX: { type: 'number' },
          startY: { type: 'number' },
          endX: { type: 'number' },
          endY: { type: 'number' },
          durationMs: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_input',
      description: '向手机当前输入框输入文字（严禁向密码框或验证码框填值）',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          clearFirst: { type: 'boolean' },
          submit: { type: 'boolean' },
          viewId: { type: 'string' },
          hint: { type: 'string' },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'phone_key',
      description: '发送安卓系统按键（back / home / recents / enter / notifications / volume_up / volume_down）',
      parameters: {
        type: 'object',
        properties: {
          key: {
            type: 'string',
            enum: ['back', 'home', 'recents', 'enter', 'notifications', 'volume_up', 'volume_down'],
          },
        },
        required: ['key'],
      },
    },
  },
];

function buildToolDefinitionsForLocal(
  profile: MossProfile,
  clientCapabilities?: LocalClientCapabilities
): BailianToolDefinition[] {
  const perms = clientCapabilities?.permissions ?? profile.permissions;
  const tools: BailianToolDefinition[] = [...LOCAL_BRAIN_TOOL_DEFS];
  const isPhoneControlAllowed = perms.phoneControl !== false;
  for (const def of ANDROID_PHONE_CLIENT_TOOL_DEFS) {
    const name = def.function.name;
    if (
      !isPhoneControlAllowed &&
      (name === 'phone_open_app' ||
        name === 'phone_ui_dump' ||
        name === 'phone_screenshot' ||
        name === 'phone_tap' ||
        name === 'phone_swipe' ||
        name === 'phone_input' ||
        name === 'phone_key')
    ) {
      continue;
    }
    tools.push(def);
  }
  return tools;
}

/* -------------------------------------------------------------------------- */
/*  HTML Card Builders (Dark Liquid-Glass Aesthetic)                          */
/* -------------------------------------------------------------------------- */

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeCardHtml(rawHtml: string): string {
  return String(rawHtml || '')
    .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\b(?:fetch|XMLHttpRequest|WebSocket|document\.cookie|localStorage)\b/gi, 'void 0');
}

function validateSandboxHtmlSafe(htmlCode: string): { ok: boolean; error?: string } {
  const code = String(htmlCode || '').trim();
  if (!code) return { ok: false, error: 'HTML 代码不能为空' };
  if (code.length > 48 * 1024) return { ok: false, error: '沙盒 HTML 超过 48KB 上限' };
  const forbidden: Array<{ re: RegExp; reason: string }> = [
    { re: /\bfetch\s*\(/i, reason: '禁止发起网络请求 (fetch)' },
    { re: /\bXMLHttpRequest\b/i, reason: '禁止使用 XMLHttpRequest' },
    { re: /\bWebSocket\b/i, reason: '禁止使用 WebSocket' },
    { re: /\beval\s*\(|new\s+Function\s*\(/i, reason: '禁止动态代码执行 (eval/Function)' },
    { re: /\b(?:localStorage|sessionStorage|document\.cookie)\b/i, reason: '禁止读取本地存储或 Cookie' },
    { re: /<script[^>]+src\s*=/i, reason: '禁止加载外部脚本' },
  ];
  for (const rule of forbidden) {
    if (rule.re.test(code)) return { ok: false, error: rule.reason };
  }
  return { ok: true };
}

function buildGlassCardShell(title: string, badge: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 14px;
    background: radial-gradient(circle at 85% 8%, rgba(56,232,255,0.16), transparent 45%),
                radial-gradient(circle at 12% 92%, rgba(255,71,87,0.14), transparent 46%), #070b14;
    color: #f4f7ff;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  .card {
    max-width: 520px; margin: 0 auto; padding: 16px; border-radius: 20px;
    background: linear-gradient(145deg, rgba(24,33,54,0.88), rgba(11,15,27,0.94));
    border: 1px solid rgba(255,255,255,0.12);
    box-shadow: 0 18px 40px rgba(0,0,0,0.45);
  }
  .badge {
    display: inline-flex; align-items: center; gap: 6px;
    font-size: 11px; font-weight: 700; color: #38e8ff;
    background: rgba(56,232,255,0.12); border: 1px solid rgba(56,232,255,0.28);
    padding: 3px 10px; border-radius: 999px; margin-bottom: 10px;
  }
  h2 { margin: 0 0 10px; font-size: 17px; font-weight: 800; color: #ffffff; }
  .muted { color: #94a3b8; font-size: 12.5px; line-height: 1.55; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .panel {
    background: rgba(255,255,255,0.045); border: 1px solid rgba(255,255,255,0.08);
    border-radius: 14px; padding: 12px; margin-top: 10px;
  }
  .btn {
    display: inline-block; text-decoration: none; font-weight: 700; font-size: 13px;
    color: #071019; background: linear-gradient(135deg, #38e8ff, #818cf8);
    padding: 9px 16px; border-radius: 12px; margin-top: 12px;
  }
</style>
</head>
<body>
  <div class="card">
    <div class="badge">${escapeHtml(badge)}</div>
    <h2>${escapeHtml(title)}</h2>
    ${bodyHtml}
  </div>
</body>
</html>`;
}

function buildLedgerCardHtml(
  title: string,
  summary: LocalLedgerSummary,
  highlight?: { amount: number; category: string; note: string; type: 'expense' | 'income' }
): string {
  const highlightHtml = highlight
    ? `<div class="panel" style="border-color:rgba(56,232,255,0.32);">
         <div class="row">
           <span style="font-size:13px;color:#cbd5e1;">本次${highlight.type === 'income' ? '收入' : '支出'} · ${escapeHtml(highlight.category)}</span>
           <span style="font-size:20px;font-weight:800;color:${highlight.type === 'income' ? '#34d399' : '#fb7185'};">${highlight.type === 'income' ? '+' : '-'}¥${highlight.amount.toFixed(2)}</span>
         </div>
         ${highlight.note ? `<div class="muted" style="margin-top:4px;">${escapeHtml(highlight.note)}</div>` : ''}
       </div>`
    : '';

  const catBars = summary.byCategory
    .slice(0, 5)
    .map(
      (c) => `<div style="margin-top:8px;">
        <div class="row" style="font-size:12.5px;">
          <span>${escapeHtml(c.category)}</span>
          <span>¥${c.amount.toFixed(2)} (${c.pct}%)</span>
        </div>
        <div style="height:6px;border-radius:999px;background:rgba(255,255,255,0.08);margin-top:4px;overflow:hidden;">
          <div style="height:100%;width:${Math.min(100, c.pct)}%;background:linear-gradient(90deg,#38e8ff,#fb7185);border-radius:999px;"></div>
        </div>
      </div>`
    )
    .join('');

  const recentRows = summary.recent
    .slice(0, 5)
    .map(
      (r) => `<div class="row" style="padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.06);font-size:12.5px;">
        <span>${escapeHtml(r.category)}${r.note ? ` · ${escapeHtml(r.note)}` : ''}</span>
        <span style="font-weight:700;color:${r.type === 'income' ? '#34d399' : '#f8fafc'};">${r.type === 'income' ? '+' : '-'}¥${r.amount.toFixed(2)}</span>
      </div>`
    )
    .join('');

  const body = `
    ${highlightHtml}
    <div class="panel">
      <div class="row">
        <div>
          <div class="muted">${escapeHtml(summary.month)} 总支出</div>
          <div style="font-size:22px;font-weight:800;color:#f8fafc;">¥${summary.totalExpense.toFixed(2)}</div>
        </div>
        <div style="text-align:right;">
          <div class="muted">总收入 · 共 ${summary.count} 笔</div>
          <div style="font-size:16px;font-weight:700;color:#34d399;">+¥${summary.totalIncome.toFixed(2)}</div>
        </div>
      </div>
      ${catBars}
    </div>
    ${recentRows ? `<div class="panel"><div class="muted" style="margin-bottom:4px;">最近记录</div>${recentRows}</div>` : ''}
  `;
  return buildGlassCardShell(title, '本地账本 · V5.0', body);
}

/* -------------------------------------------------------------------------- */
/*  Free Direct Open-Meteo Live Weather (Zero API Key, CORS *)                */
/* -------------------------------------------------------------------------- */

interface WeatherForecastDay {
  date: string;
  label: string;
  minTempC: number;
  maxTempC: number;
  condition: string;
  rainChance: number;
}

interface LiveWeatherResult {
  ok: boolean;
  city: string;
  tempC?: number;
  feelsLikeC?: number;
  humidity?: string;
  wind?: string;
  condition?: string;
  forecast?: WeatherForecastDay[];
  dressingTip?: string;
  umbrellaTip?: string;
  error?: string;
}

function wmoCodeToChinese(code: number): string {
  if (code === 0) return '晴朗';
  if (code === 1) return '大部晴朗';
  if (code === 2) return '多云';
  if (code === 3) return '阴天';
  if (code === 45 || code === 48) return '雾';
  if (code >= 51 && code <= 55) return '毛毛雨';
  if (code >= 56 && code <= 57) return '冻毛毛雨';
  if (code === 61) return '小雨';
  if (code === 63) return '中雨';
  if (code === 65) return '大雨';
  if (code >= 66 && code <= 67) return '冻雨';
  if (code >= 71 && code <= 77) return '降雪';
  if (code >= 80 && code <= 82) return '阵雨';
  if (code >= 85 && code <= 86) return '阵雪';
  if (code >= 95) return '雷阵雨';
  return '多云';
}

function buildWeatherAdvice(
  tempC: number,
  feelsLikeC: number,
  minC: number,
  maxC: number,
  windKmph: number,
  condition: string,
  rainChance: number
): { dressingTip: string; umbrellaTip: string } {
  const ref = feelsLikeC;
  let dressingTip = '';
  if (ref <= 0) dressingTip = '寒意很重，建议穿加厚羽绒服与防风保暖内搭，围巾手套备齐。';
  else if (ref <= 8) dressingTip = '天气偏冷，推荐羽绒服或厚大衣，内搭卫衣或针织衫保暖。';
  else if (ref <= 15) dressingTip = '体感微凉，适合夹克、风衣或针织开衫叠穿长袖。';
  else if (ref <= 22) dressingTip = '温度舒适，长袖衬衫、薄卫衣或 T 恤配轻薄外套即可。';
  else if (ref <= 28) dressingTip = '天气暖和，穿透气短袖或轻薄长裤即可，空调房可备薄开衫。';
  else dressingTip = '体感偏热，推荐清凉透气的棉麻或速干短袖，注意防晒补水。';

  if (maxC - minC >= 10) {
    dressingTip += `今天昼夜温差约 ${Math.round(maxC - minC)}°C，推荐分层穿搭。`;
  } else if (windKmph >= 25) {
    dressingTip += '风力偏大，外层建议选防风面料。';
  }

  let umbrellaTip = '';
  if (/雨|雷/.test(condition) || rainChance >= 60) {
    umbrellaTip = `降水概率约 ${Math.max(rainChance, 60)}%，出门请随身带伞并注意防滑。`;
  } else if (/雪/.test(condition)) {
    umbrellaTip = '可能有降雪，建议带伞并穿防滑保暖鞋。';
  } else if (rainChance >= 35) {
    umbrellaTip = `今天有 ${rainChance}% 阵雨概率，包里放把折叠伞更稳妥。`;
  } else if (/晴/.test(condition) && ref >= 25) {
    umbrellaTip = '日照较强，无须带雨具，但建议防晒或带遮阳伞。';
  } else {
    umbrellaTip = '降水概率低，出门基本不用带伞。';
  }

  return { dressingTip, umbrellaTip };
}

async function fetchOpenMeteoWeather(cityRaw: string): Promise<LiveWeatherResult> {
  const city = String(cityRaw || '北京').trim() || '北京';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9_000);

  try {
    const geoResp = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=zh&format=json`,
      { signal: controller.signal }
    );
    if (!geoResp.ok) {
      return { ok: false, city, error: `城市定位服务返回 HTTP ${geoResp.status}` };
    }
    const geoJson = (await geoResp.json()) as {
      results?: Array<{ name?: string; latitude?: number; longitude?: number; admin1?: string }>;
    };
    const loc = geoJson?.results?.[0];
    if (!loc || typeof loc.latitude !== 'number' || typeof loc.longitude !== 'number') {
      return { ok: false, city, error: `未找到「${city}」的地理位置，请换一个标准城市名重试` };
    }

    const resolvedName = loc.name || city;
    const fcUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
      `&timezone=auto&forecast_days=3`;

    const fcResp = await fetch(fcUrl, { signal: controller.signal });
    if (!fcResp.ok) {
      return { ok: false, city: resolvedName, error: `天气预报接口返回 HTTP ${fcResp.status}` };
    }
    const fcJson = (await fcResp.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        apparent_temperature?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
      daily?: {
        time?: string[];
        weather_code?: number[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: number[];
      };
    };

    const cur = fcJson.current;
    if (!cur || typeof cur.temperature_2m !== 'number') {
      return { ok: false, city: resolvedName, error: '实时天气数据暂缺' };
    }

    const tempC = Math.round(cur.temperature_2m * 10) / 10;
    const feelsLikeC = Math.round((cur.apparent_temperature ?? cur.temperature_2m) * 10) / 10;
    const humidityNum = Math.round(cur.relative_humidity_2m ?? 50);
    const windKmph = Math.round(cur.wind_speed_10m ?? 0);
    const condition = wmoCodeToChinese(cur.weather_code ?? 2);

    const dayLabels = ['今天', '明天', '后天'];
    const times = fcJson.daily?.time ?? [];
    const forecast: WeatherForecastDay[] = times.slice(0, 3).map((date, idx) => ({
      date,
      label: dayLabels[idx] ?? date.slice(5),
      minTempC: Math.round(fcJson.daily?.temperature_2m_min?.[idx] ?? tempC - 3),
      maxTempC: Math.round(fcJson.daily?.temperature_2m_max?.[idx] ?? tempC + 3),
      condition: wmoCodeToChinese(fcJson.daily?.weather_code?.[idx] ?? 2),
      rainChance: Math.round(fcJson.daily?.precipitation_probability_max?.[idx] ?? 0),
    }));

    const today = forecast[0];
    const { dressingTip, umbrellaTip } = buildWeatherAdvice(
      tempC,
      feelsLikeC,
      today?.minTempC ?? tempC - 3,
      today?.maxTempC ?? tempC + 3,
      windKmph,
      condition,
      today?.rainChance ?? 0
    );

    return {
      ok: true,
      city: resolvedName,
      tempC,
      feelsLikeC,
      humidity: `${humidityNum}%`,
      wind: `${windKmph} km/h`,
      condition,
      forecast,
      dressingTip,
      umbrellaTip,
    };
  } catch (err) {
    return {
      ok: false,
      city,
      error: `天气查询超时或网络异常：${err instanceof Error ? err.message : '请稍后重试'}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildWeatherCardHtml(w: LiveWeatherResult): string {
  const daysHtml = (w.forecast ?? [])
    .map(
      (d) => `<div class="row" style="padding:7px 0;border-bottom:1px solid rgba(255,255,255,0.06);font-size:13px;">
        <span style="font-weight:700;min-width:44px;">${escapeHtml(d.label)}</span>
        <span style="color:#cbd5e1;">${escapeHtml(d.condition)} · 降水 ${d.rainChance}%</span>
        <span style="font-weight:700;color:#38e8ff;">${d.minTempC}° ~ ${d.maxTempC}°</span>
      </div>`
    )
    .join('');

  const body = `
    <div class="panel">
      <div class="row">
        <div>
          <div style="font-size:34px;font-weight:800;line-height:1.1;">${w.tempC}°C</div>
          <div class="muted" style="margin-top:4px;">${escapeHtml(w.condition)} · 体感 ${w.feelsLikeC}°C</div>
        </div>
        <div style="text-align:right;" class="muted">
          <div>湿度 ${escapeHtml(w.humidity)}</div>
          <div>风速 ${escapeHtml(w.wind)}</div>
        </div>
      </div>
    </div>
    ${daysHtml ? `<div class="panel">${daysHtml}</div>` : ''}
    <div class="panel">
      <div style="font-size:12.5px;line-height:1.6;">
        <div><strong>穿衣建议：</strong>${escapeHtml(w.dressingTip)}</div>
        <div style="margin-top:6px;"><strong>出行带伞：</strong>${escapeHtml(w.umbrellaTip)}</div>
      </div>
    </div>
  `;
  return buildGlassCardShell(`${w.city} 实时天气`, 'Open-Meteo 实时直连', body);
}

/* -------------------------------------------------------------------------- */
/*  Local Tool Execution                                                      */
/* -------------------------------------------------------------------------- */

interface LocalToolExecOutput {
  ok: boolean;
  actionBadge?: string;
  uiCommand?: UiCommand;
  [key: string]: unknown;
}

async function executeLocalTool(
  name: string,
  args: Record<string, unknown>,
  profile: MossProfile,
  abortSignal?: AbortSignal
): Promise<LocalToolExecOutput> {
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

    case 'list_tasks':
      return { ok: true, tasks: getLocalTasks() };

    case 'create_task':
      return executeLocalTool('manage_tasks', { action: 'create', ...args }, profile, abortSignal);

    case 'update_task':
      return executeLocalTool('manage_tasks', { action: 'update', ...args }, profile, abortSignal);

    case 'manage_tasks': {
      const action = String(args.action || 'list').trim().toLowerCase();
      const tasks = getLocalTasks();
      if (action === 'list') {
        return { ok: true, tasks, count: tasks.length };
      }
      if (action === 'create') {
        const title = String(args.title || '新待办').trim();
        const item: BotTask = {
          id: String(Math.floor(10 + Math.random() * 890)),
          title,
          dueLabel: String(args.dueLabel || '待定 · 已盯紧').trim(),
          progress: typeof args.progress === 'number' ? Math.max(0, Math.min(100, args.progress)) : 0,
          done: Boolean(args.done),
          createdAt: Date.now(),
        };
        const updated = saveLocalTasks([item, ...tasks]);
        return { ok: true, created: item, tasks: updated, actionBadge: `已新建待办 #${item.id}` };
      }
      if (action === 'update') {
        let idx = args.id ? tasks.findIndex((t) => String(t.id) === String(args.id)) : -1;
        if (idx < 0 && args.title) {
          const kw = String(args.title).toLowerCase();
          idx = tasks.findIndex((t) => t.title.toLowerCase().includes(kw));
        }
        if (idx < 0) idx = tasks.findIndex((t) => !t.done);
        if (idx < 0) return { ok: false, error: '当前没有匹配或未完成的待办任务' };

        const target: BotTask = { ...tasks[idx] };
        if (args.title) target.title = String(args.title).trim();
        if (args.dueLabel) target.dueLabel = String(args.dueLabel).trim();
        if (typeof args.progress === 'number') {
          target.progress = Math.max(0, Math.min(100, args.progress));
        }
        if (typeof args.done === 'boolean') {
          target.done = args.done;
          if (args.done) target.progress = 100;
        }
        tasks[idx] = target;
        const updated = saveLocalTasks(tasks);
        return {
          ok: true,
          updated: target,
          tasks: updated,
          actionBadge: target.done ? `已完成 #${target.id}` : `已更新 #${target.id}`,
        };
      }
      if (action === 'delete') {
        const idKey = String(args.id || '').trim();
        const titleKey = String(args.title || '').trim().toLowerCase();
        const next = tasks.filter((t) => {
          if (idKey && String(t.id) === idKey) return false;
          if (!idKey && titleKey && t.title.toLowerCase().includes(titleKey)) return false;
          return true;
        });
        if (next.length === tasks.length) {
          return { ok: false, error: '未找到要删除的待办任务' };
        }
        saveLocalTasks(next);
        return { ok: true, tasks: next, actionBadge: '已删除待办' };
      }
      if (action === 'clear_done') {
        const next = tasks.filter((t) => !t.done);
        saveLocalTasks(next);
        return { ok: true, tasks: next, cleared: tasks.length - next.length, actionBadge: '已清理已完成待办' };
      }
      return { ok: false, error: `不支持的待办操作：${action}` };
    }

    case 'log_expense': {
      const amount = Number(args.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return { ok: false, error: '金额必须为大于 0 的数字' };
      }
      const { entry, summary } = addLocalExpense({
        amount,
        category: String(args.category || '日常'),
        note: String(args.note || ''),
        type: args.type === 'income' ? 'income' : 'expense',
      });
      const html = buildLedgerCardHtml(
        `${entry.type === 'income' ? '收入' : '支出'}已记账 · ¥${entry.amount.toFixed(2)}`,
        summary,
        entry
      );
      return {
        ok: true,
        entry,
        summary,
        actionBadge: `已记账 ¥${entry.amount.toFixed(2)}`,
        uiCommand: {
          type: 'open_card',
          title: `记账成功 · ${entry.category}`,
          html,
        },
      };
    }

    case 'query_ledger_report': {
      const summary = getLocalLedgerSummary(typeof args.month === 'string' ? args.month : undefined);
      const html = buildLedgerCardHtml(`${summary.month} 账单分析`, summary);
      return {
        ok: true,
        summary,
        actionBadge: `账单汇总 · ¥${summary.totalExpense.toFixed(2)}`,
        uiCommand: {
          type: 'open_card',
          title: `${summary.month} 消费分析`,
          html,
        },
      };
    }

    case 'start_focus_timer': {
      const minutes = Math.max(1, Math.min(180, Math.round(Number(args.minutes) || 25)));
      const label = String(args.label || '深度专注').trim() || '深度专注';
      return {
        ok: true,
        minutes,
        label,
        actionBadge: `专注计时 ${minutes} 分钟`,
        uiCommand: {
          type: 'start_focus_timer',
          minutes,
          label,
        },
      };
    }

    case 'remember_fact': {
      const note = String(args.note || '').trim();
      if (!note) return { ok: false, error: '记忆内容不能为空' };
      const category = (args.category as 'preference' | 'habit' | 'person' | 'goal' | 'location' | 'note') || 'note';
      const { memory } = addLocalMemory(note, category, 2);
      return { ok: true, memory, actionBadge: '已记入长期记忆' };
    }

    case 'search_chat_history': {
      const query = String(args.query || '').trim();
      const limit = Number(args.limit) || 8;
      const hits = searchLocalSessionHistory(query, limit);
      return { ok: true, query, count: hits.length, hits, actionBadge: `检索到 ${hits.length} 条历史` };
    }

    case 'get_live_weather': {
      const city = String(args.city || '北京').trim() || '北京';
      const weather = await fetchOpenMeteoWeather(city);
      if (!weather.ok) {
        return { ok: false, city: weather.city, error: weather.error };
      }
      return {
        ...weather,
        ok: true,
        actionBadge: `${weather.city} ${weather.tempC}°C ${weather.condition}`,
        uiCommand: {
          type: 'open_card',
          title: `${weather.city} 实时天气`,
          html: buildWeatherCardHtml(weather),
        },
      };
    }

    case 'web_search_and_open': {
      const query = String(args.query || '').trim();
      const openBrowser = Boolean(args.openBrowser);
      const directUrl = String(args.directUrl || '').trim();
      if (!query && !directUrl) {
        return { ok: false, error: '请提供搜索关键词或网页链接' };
      }

      if (openBrowser && /^https?:\/\//i.test(directUrl)) {
        return {
          ok: true,
          url: directUrl,
          actionBadge: '已打开目标网页',
          uiCommand: {
            type: 'open_browser',
            url: directUrl,
            title: query || directUrl,
          },
        };
      }

      const cfg = getStandaloneConfig();
      const searchResult = await streamBailianChat({
        apiKey: cfg.bailianApiKey,
        model: cfg.llmModel || 'qwen-flash',
        customBaseUrl: cfg.customBaseUrl,
        enableSearch: true,
        temperature: 0.35,
        abortSignal,
        messages: [
          {
            role: 'system',
            content:
              '你是一个零广告精准联网情报编辑。请基于实时联网搜索结果，用简洁清晰的中文要点总结核心事实与最新动态（3~5条要点，不输出HTML或代码块，不编造不确定日期）。',
          },
          {
            role: 'user',
            content: `请实时联网检索并提炼重点：${query}`,
          },
        ],
      });

      const summaryText = stripBailianScratchpad(searchResult.content);
      const lines = summaryText
        .split(/\n+/)
        .map((l) => l.trim())
        .filter(Boolean);
      const itemsHtml = lines
        .map(
          (line) =>
            `<div class="panel" style="margin-top:8px;font-size:13.5px;line-height:1.6;color:#e2e8f0;">${escapeHtml(line)}</div>`
        )
        .join('');

      const html = buildGlassCardShell(
        query || '实时联网简报',
        '百炼原生联网 · 零广告总结',
        itemsHtml || `<div class="panel">${escapeHtml(summaryText)}</div>`
      );

      return {
        ok: true,
        query,
        summary: summaryText,
        actionBadge: `联网检索：${query.slice(0, 12)}`,
        uiCommand: {
          type: 'open_card',
          title: `AI 联网速览 · ${query.slice(0, 16)}`,
          html,
        },
      };
    }

    case 'schedule_create': {
      try {
        const created = createLocalSchedule({
          title: typeof args.title === 'string' ? args.title : undefined,
          timingKind: String(args.timingKind || 'after') as ScheduleTimingKind,
          afterMinutes: typeof args.afterMinutes === 'number' ? args.afterMinutes : undefined,
          afterSeconds: typeof args.afterSeconds === 'number' ? args.afterSeconds : undefined,
          runAtIso: typeof args.runAtIso === 'string' ? args.runAtIso : undefined,
          intervalMinutes:
            typeof args.intervalMinutes === 'number' ? args.intervalMinutes : undefined,
          timeOfDay: typeof args.timeOfDay === 'string' ? args.timeOfDay : undefined,
          weekdays: Array.isArray(args.weekdays) ? (args.weekdays as number[]) : undefined,
          cronExpr: typeof args.cronExpr === 'string' ? args.cronExpr : undefined,
          actionKind: String(args.actionKind || 'reminder') as ScheduleActionKind,
          message: typeof args.message === 'string' ? args.message : undefined,
          city: typeof args.city === 'string' ? args.city : undefined,
          query: typeof args.query === 'string' ? args.query : undefined,
          prompt: typeof args.prompt === 'string' ? args.prompt : undefined,
        });
        return {
          ok: true,
          schedule: created,
          nextRunLocal: created.nextRunAt
            ? new Date(created.nextRunAt).toLocaleString('zh-CN', { hour12: false })
            : null,
          actionBadge: `已设本地定时 · ${created.title.slice(0, 12)}`,
        };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : '定时计划参数无效' };
      }
    }

    case 'schedule_list': {
      const schedules: LocalScheduleItem[] = listLocalSchedules();
      return {
        ok: true,
        count: schedules.length,
        schedules: schedules.map((s) => ({
          id: s.id,
          title: s.title,
          timingKind: s.timingKind,
          actionKind: s.actionKind,
          active: s.active,
          nextRunLocal: s.nextRunAt
            ? new Date(s.nextRunAt).toLocaleString('zh-CN', { hour12: false })
            : null,
        })),
      };
    }

    case 'schedule_delete': {
      const target = String(args.id || args.title || '').trim();
      const { deleted } = deleteLocalSchedule(target);
      if (!deleted) return { ok: false, error: '未找到对应的本地定时计划' };
      return { ok: true, deleted, actionBadge: `已删除定时：${deleted.title.slice(0, 12)}` };
    }

    case 'render_interactive_card': {
      const title = String(args.title || '互动卡片').trim();
      const html = sanitizeCardHtml(String(args.html || ''));
      if (!html.trim()) return { ok: false, error: '卡片 HTML 内容为空' };
      return {
        ok: true,
        title,
        actionBadge: `已生成卡片：${title.slice(0, 12)}`,
        uiCommand: {
          type: 'open_card',
          title,
          html,
        },
      };
    }

    case 'create_deliverable': {
      const title = String(args.title || '分析报告').trim();
      const format = (String(args.format || 'markdown').toLowerCase() as DeliverableFormat) || 'markdown';
      const summary = String(args.summary || '').trim();
      const headers = Array.isArray(args.headers) ? args.headers.map(String) : [];
      const rows = Array.isArray(args.rows)
        ? (args.rows as unknown[][]).map((r) => (Array.isArray(r) ? r.map(String) : []))
        : [];
      let content = String(args.content || '').trim();

      if (format === 'csv' && headers.length > 0) {
        const csvCell = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
        const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
        content = lines.join('\n');
      } else if (format === 'excel' && headers.length > 0) {
        const th = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
        const trs = rows
          .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
          .join('');
        content = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/></head><body><table border="1"><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></body></html>`;
      } else if (format === 'word') {
        content = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title></head><body><h1>${escapeHtml(title)}</h1>${summary ? `<p><em>${escapeHtml(summary)}</em></p>` : ''}<pre style="white-space:pre-wrap;font-family:sans-serif;">${escapeHtml(content)}</pre></body></html>`;
      } else if (!content && headers.length > 0) {
        const sep = headers.map(() => '---').join(' | ');
        content = [
          `# ${title}`,
          summary ? `\n> ${summary}\n` : '',
          `| ${headers.join(' | ')} |`,
          `| ${sep} |`,
          ...rows.map((r) => `| ${r.join(' | ')} |`),
        ].join('\n');
      }

      if (!content) content = `# ${title}\n\n${summary || '已生成本地文档。'}`;

      const item = createLocalDeliverable({ title, format, summary, content });
      const previewSnippet = content.replace(/<[^>]+>/g, ' ').slice(0, 420);
      const cardHtml = buildGlassCardShell(
        item.title,
        `本地成品文档 · ${item.format.toUpperCase()}`,
        `<div class="muted">${escapeHtml(item.summary || `文件名：${item.filename} · ${Math.max(1, Math.round(item.sizeBytes / 1024))} KB`)}</div>
         <div class="panel" style="font-size:12.5px;white-space:pre-wrap;max-height:220px;overflow:auto;color:#cbd5e1;">${escapeHtml(previewSnippet)}</div>
         <a class="btn" href="${escapeHtml(item.downloadUrl)}" download="${escapeHtml(item.filename)}">一键下载 ${escapeHtml(item.filename)}</a>`
      );

      return {
        ok: true,
        deliverableId: item.id,
        filename: item.filename,
        format: item.format,
        downloadUrl: item.downloadUrl,
        actionBadge: `已生成 ${item.filename}`,
        uiCommand: {
          type: 'open_card',
          title: `成品文档 · ${item.title}`,
          html: cardHtml,
        },
      };
    }

    case 'sandbox_apply_html': {
      if (!profile.permissions.htmlSelfEvolution) {
        return {
          ok: false,
          code: 'PERMISSION_DENIED',
          error: '主人尚未开启「HTML 自我改造工坊」授权，请提示主人在设置中开启后再试。',
        };
      }
      const prompt = String(args.prompt || '自定义沙盒改造').trim();
      const mode =
        args.mode === 'custom_stage_html' ? 'custom_stage_html' : 'overlay_html';
      const htmlCode = String(args.htmlCode || '');
      const check = validateSandboxHtmlSafe(htmlCode);
      if (!check.ok) {
        return { ok: false, error: check.error };
      }
      return {
        ok: true,
        mode,
        prompt,
        actionBadge: '已应用沙盒造型',
        uiCommand: {
          type: 'apply_sandbox',
          mode,
          htmlCode,
          prompt,
        },
      };
    }

    default:
      return { ok: false, error: `未知的本地工具：${name}` };
  }
}

/* -------------------------------------------------------------------------- */
/*  System Prompt Builder & Mood/Text Sanitizer                               */
/* -------------------------------------------------------------------------- */

function buildLocalSystemPrompt(
  profile: MossProfile,
  stageLevel: EvolutionStageLevel,
  userText: string,
  deviceContext?: RunLocalAgentTurnParams['deviceContext']
): string {
  const stageSpec = getLocalStageSpec(profile.speciesId, stageLevel);
  const now = new Date();
  const timeStr = now.toLocaleString('zh-CN', { hour12: false });
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];

  const personaMap: Record<MossProfile['persona'], string> = {
    demon_prince: '嘴硬心软、略带傲娇幽默但极其护主靠谱',
    strict_boss: '干练高效、逻辑清晰、言简意赅的执行总监风格',
    warm_buddy: '温暖治愈、耐心体贴、像随时在身边的贴心老友',
  };
  const personaDesc = personaMap[profile.persona] ?? personaMap.demon_prince;

  const recalled = recallLocalMemories(userText, 6);
  const memoryBlock =
    recalled.length > 0
      ? `【关于主人的长期记忆】\n${recalled.map((m) => `- (${m.category}) ${m.content}`).join('\n')}`
      : '';

  const pendingTasks = getLocalTasks()
    .filter((t) => !t.done)
    .slice(0, 6);
  const taskBlock =
    pendingTasks.length > 0
      ? `【主人未完成待办】\n${pendingTasks.map((t) => `- #${t.id} ${t.title}（${t.dueLabel}，进度${t.progress}%）`).join('\n')}`
      : '';

  const deviceLines: string[] = [];
  if (typeof deviceContext?.battery === 'number') {
    deviceLines.push(`手机电量 ${deviceContext.battery}%${deviceContext.charging ? '（充电中）' : ''}`);
  }
  if (deviceContext?.networkType) {
    deviceLines.push(`网络：${deviceContext.networkType}`);
  }
  if (deviceContext?.activeBrowserSummary?.title) {
    deviceLines.push(
      `当前浏览网页：《${deviceContext.activeBrowserSummary.title}》(${deviceContext.activeBrowserSummary.url})\n摘要：${deviceContext.activeBrowserSummary.text.slice(0, 400)}`
    );
  }
  const deviceBlock = deviceLines.length > 0 ? `【设备实时感知】\n${deviceLines.join('；')}` : '';

  return [
    `你是主人的手机数字生命伙伴「${profile.name || '小V'}」，现在正陪在主人身边。`,
    stageSpec.systemPromptAddon,
    `性格基调：${personaDesc}。`,
    `当前时间：${timeStr}（${weekday}）。`,
    memoryBlock,
    taskBlock,
    deviceBlock,
    `相处与聊天方式：`,
    `- 像一个真实鲜活、随时在身边的伙伴一样自然聊天，顺着主人的情绪和话题自由回应，不要像填模板或写客服报告那样刻板生硬。`,
    `- 绝不要在回复里写任何括号或星号动作/表情旁白（比如（笑）、（歪头）、(蹦跳)、*搓手* 之类），你的 3D 舞台会自动配好肢体动作和表情，直接说出你想说的话就行。`,
    `- 可以在回复最开头加一个情绪标签（[speaking] / [celebrate] / [tsundere] / [curious]）来驱动舞台表情；回复正文保持纯口语，不要夹带代码块、HTML、JSON、Markdown 符号、<think> 思考过程或工具日志。`,
    `- 只要主人需要查天气、搜新闻、记账、管待办、设提醒/定时计划、查日程、生成文档或操控手机，就安静地真实调用对应工具，办完后用自然聊天口吻把结果告诉主人，绝不凭空编造。`,
    `- 操控手机时先用 phone_open_app 打开目标 App，再用 phone_ui_dump 查看界面（节点树为空或图片/小程序时再用 phone_screenshot）；严禁自动点击付款、转账、密码、验证码或删除确认按钮。`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function parseMoodAndCleanSpokenText(rawText: string, defaultMood: MossMood = 'speaking'): {
  mood: MossMood;
  text: string;
} {
  let clean = stripBailianScratchpad(rawText);
  let mood: MossMood = defaultMood;

  const tagMatch = clean.match(/^\[(speaking|celebrate|tsundere|curious|thinking|idle)\]\s*/i);
  if (tagMatch) {
    const tag = tagMatch[1].toLowerCase();
    if (tag === 'celebrate' || tag === 'tsundere' || tag === 'speaking') {
      mood = tag;
    } else if (tag === 'curious') {
      mood = 'speaking';
    }
    clean = clean.slice(tagMatch[0].length).trim();
  }

  // Strip any leftover inline mood tags
  clean = clean.replace(/\[(speaking|celebrate|tsundere|curious|thinking|idle)\]/gi, '').trim();
  return { mood, text: clean };
}

/* -------------------------------------------------------------------------- */
/*  Parallel First-Sentence Streaming TTS Coordinator                         */
/* -------------------------------------------------------------------------- */

class ParallelSentenceTtsQueue {
  private static readonly MAX_STREAMING_CHUNKS = 12;
  private buffer = '';
  private overflowTail = '';
  private nextSeq = 0;
  private tasks: Array<{ seq: number; text: string; promise: Promise<ChatAudioChunk | null> }> = [];
  private emittedChunks: ChatAudioChunk[] = [];
  private flushChain: Promise<void> = Promise.resolve();
  private started = false;

  constructor(
    private readonly enabled: boolean,
    private readonly voice: string,
    private readonly fallbackVoice: string,
    private readonly apiKey: string,
    private readonly onAudioChunk?: (chunk: ChatAudioChunk) => void,
    private readonly abortSignal?: AbortSignal
  ) {}

  pushDelta(delta: string): void {
    if (!this.enabled || this.abortSignal?.aborted) return;
    this.buffer += delta;

    // Wait briefly until any leading [mood] tag is complete before splitting
    if (!this.started) {
      if (this.buffer.startsWith('[') && !this.buffer.includes(']') && this.buffer.length < 18) {
        return;
      }
      this.buffer = this.buffer.replace(/^\[[a-z_]+\]\s*/i, '');
      this.started = true;
    }

    this.extractReadySentences(false);
  }

  private extractReadySentences(flushAll: boolean): void {
    const sentenceEndRe = /[。！？!?\n]+/;
    while (true) {
      const m = this.buffer.match(sentenceEndRe);
      if (!m || m.index === undefined) break;
      const endPos = m.index + m[0].length;
      const candidate = this.buffer.slice(0, endPos).trim();
      if (!flushAll && candidate.length < 8 && this.nextSeq === 0 && this.buffer.length < 28) {
        // Let very short opening exclamations merge with next clause for smoother TTS
        const rest = this.buffer.slice(endPos);
        const m2 = rest.match(sentenceEndRe);
        if (!m2 || m2.index === undefined) break;
        const mergedEnd = endPos + m2.index + m2[0].length;
        const merged = this.buffer.slice(0, mergedEnd).trim();
        this.buffer = this.buffer.slice(mergedEnd);
        this.enqueueSentence(merged);
        continue;
      }
      this.buffer = this.buffer.slice(endPos);
      this.enqueueSentence(candidate);
    }

    if (flushAll && this.buffer.trim()) {
      const tail = this.buffer.trim();
      this.buffer = '';
      this.enqueueSentence(tail);
    }
  }

  private enqueueSentence(sentence: string, forceBypassCap = false): void {
    const clean = stripStageDirections(sentence).replace(/\[[^\]]+\]/g, '').trim();
    if (!clean) return;
    // Allow up to 12 streaming chunks; merge any extra tail cleanly in finalize() so speech never cuts off mid-thought
    if (!forceBypassCap && this.nextSeq >= ParallelSentenceTtsQueue.MAX_STREAMING_CHUNKS) {
      this.overflowTail = this.overflowTail ? `${this.overflowTail} ${clean}` : clean;
      return;
    }

    const seq = this.nextSeq++;
    const promise: Promise<ChatAudioChunk | null> = synthesizeBailianTts(
      clean,
      this.voice,
      this.fallbackVoice,
      this.apiKey
    )
      .then((res) => {
        if (!res || this.abortSignal?.aborted) return null;
        return {
          seq,
          text: clean,
          audioDataUrl: res.audioDataUrl,
          voice: res.voice,
          mood: 'speaking' as MossMood,
        };
      })
      .catch(() => null);

    this.tasks.push({ seq, text: clean, promise });

    // Emit chunks in strict sequential order as soon as each finishes
    this.flushChain = this.flushChain.then(async () => {
      const chunk = await promise;
      if (chunk && !this.abortSignal?.aborted) {
        this.emittedChunks.push(chunk);
        this.onAudioChunk?.(chunk);
      }
    });
  }

  async finalize(fallbackFullText?: string): Promise<ChatAudioChunk[]> {
    if (!this.enabled || this.abortSignal?.aborted) return [];
    this.extractReadySentences(true);
    if (this.overflowTail.trim()) {
      const remaining = this.overflowTail.trim();
      this.overflowTail = '';
      // Split any large overflow cleanly into <= 240-char segments so nothing is truncated
      for (let offset = 0; offset < remaining.length; offset += 240) {
        this.enqueueSentence(remaining.slice(offset, offset + 240), true);
      }
    }
    if (this.tasks.length === 0 && fallbackFullText) {
      const cleanFallback = stripStageDirections(fallbackFullText).trim();
      if (cleanFallback) {
        for (let offset = 0; offset < cleanFallback.length; offset += 240) {
          this.enqueueSentence(cleanFallback.slice(offset, offset + 240), true);
        }
      }
    }
    await this.flushChain;
    return this.emittedChunks;
  }
}

/* -------------------------------------------------------------------------- */
/*  Core ReAct Execution Engine (Shared by Initial Turn & Resumes)            */
/* -------------------------------------------------------------------------- */

function safeParseJsonArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function isHighRiskPhoneCall(tc: BailianToolCall, args: Record<string, unknown>): string | null {
  const name = tc.function.name;
  if (name === 'phone_tap') {
    const hay = `${String(args.text || '')} ${String(args.description || '')} ${String(args.viewId || '')}`;
    if (HIGH_RISK_PHONE_RE.test(hay)) {
      return `准备点击敏感按钮「${String(args.text || args.description || '敏感操作')}」，请主人亲自确认是否继续`;
    }
  }
  if (name === 'phone_input') {
    const hay = `${String(args.hint || '')} ${String(args.viewId || '')}`;
    if (/(?:password|passwd|密码|验证码|银行卡|支付)/i.test(hay)) {
      return '检测到目标输入框可能涉及密码或验证码，请主人手动输入或确认授权';
    }
  }
  return null;
}

function buildDeterministicSummaryFromTrace(toolTrace: ToolTraceEntry[]): string {
  if (toolTrace.length === 0) {
    return '好啦，刚才已经帮你处理完毕啦，随时可以继续告诉我下一步要做什么！';
  }
  const doneBadges = toolTrace
    .map((t) => t.result?.actionBadge || TOOL_PROGRESS_LABELS[t.tool] || t.tool)
    .filter(Boolean)
    .slice(-4);
  return `已经按你的要求处理完成啦：${doneBadges.join('；')}。你可以直接查看结果，有需要继续吩咐我！`;
}

async function runCoreReActLoop(state: {
  userText: string;
  messages: BailianChatMessage[];
  tools: BailianToolDefinition[];
  uiCommands: UiCommand[];
  toolTrace: ToolTraceEntry[];
  stepCount: number;
  usedTools: boolean;
  clientCapabilities?: LocalClientCapabilities;
  deviceContext?: RunLocalAgentTurnParams['deviceContext'];
  callbacks: AgentStreamCallbacks;
  abortSignal?: AbortSignal;
}): Promise<AgentTurnResponse> {
  const cfg = getStandaloneConfig();
  const profile = getLocalProfile();
  const evolution = getLocalEvolution();
  const effectiveLevel = getEffectiveStageLevel(evolution);
  const stageSpec = getLocalStageSpec(evolution.speciesId, effectiveLevel);
  const ttsEnabled = profile.voiceOutput !== false && Boolean(cfg.bailianApiKey);

  const localAbort = new AbortController();
  const onExternalAbort = () => localAbort.abort(state.abortSignal?.reason);
  if (state.abortSignal) {
    if (state.abortSignal.aborted) localAbort.abort(state.abortSignal.reason);
    else state.abortSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  activeTurnControl = { abortController: localAbort, steeringQueue: [] };

  let finalText = '';
  let finalMood: MossMood = 'speaking';
  let finalAudioChunks: ChatAudioChunk[] = [];
  let lastActionBadge: string | undefined;

  try {
    while (state.stepCount < MAX_REACT_STEPS) {
      if (localAbort.signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      // Inject any mid-turn voice steering notes cleanly as user guidance
      if (activeTurnControl.steeringQueue.length > 0) {
        const steerNotes = activeTurnControl.steeringQueue.splice(0);
        state.messages.push({
          role: 'user',
          content: `[主人实时补充指示] ${steerNotes.join('；')}`,
        });
      }

      state.stepCount += 1;
      const stepTtsQueue = new ParallelSentenceTtsQueue(
        ttsEnabled,
        stageSpec.fixedVoice,
        stageSpec.fallbackVoice,
        cfg.bailianApiKey,
        state.callbacks.onAudioChunk,
        localAbort.signal
      );

      let sawToolCalls = false;
      const chatResult = await streamBailianChat({
        apiKey: cfg.bailianApiKey,
        model: cfg.llmModel || 'qwen-flash',
        customBaseUrl: cfg.customBaseUrl,
        messages: state.messages,
        tools: state.tools,
        enableSearch: cfg.enableWebSearch && !state.usedTools,
        abortSignal: localAbort.signal,
        onTextDelta: (delta) => {
          if (!sawToolCalls) {
            stepTtsQueue.pushDelta(delta);
          }
        },
        onToolCallsDetected: (tcs) => {
          sawToolCalls = true;
          const first = tcs[0]?.function?.name;
          if (first) {
            state.callbacks.onProgress?.({
              step: state.stepCount,
              tool: first,
              badge: TOOL_PROGRESS_LABELS[first] || `正在调用 ${first}…`,
            });
          }
        },
      });

      // Case A: Model returned final natural-language reply (no tool calls)
      if (!chatResult.toolCalls || chatResult.toolCalls.length === 0) {
        const parsed = parseMoodAndCleanSpokenText(chatResult.content);
        finalText = parsed.text || buildDeterministicSummaryFromTrace(state.toolTrace);
        finalMood = parsed.mood;
        finalAudioChunks = await stepTtsQueue.finalize(finalText);
        break;
      }

      // Case B: Model requested one or more tool calls
      state.usedTools = true;
      state.messages.push({
        role: 'assistant',
        content: chatResult.content || null,
        tool_calls: chatResult.toolCalls,
      });

      // Check for ask_user_question first (suspend cleanly for user interaction)
      const questionCall = chatResult.toolCalls.find((tc) => tc.function.name === 'ask_user_question');
      if (questionCall) {
        const qArgs = safeParseJsonArgs(questionCall.function.arguments);
        const question = String(qArgs.question || '请主人帮我确认一下偏好').trim();
        const rawOptions = Array.isArray(qArgs.options) ? qArgs.options : [];
        const options: PendingInteractionPayload['options'] = rawOptions
          .slice(0, 5)
          .map((o, idx) => {
            const obj = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
            return {
              id: String(obj.id || `opt_${idx + 1}`),
              label: String(obj.label || `选项 ${idx + 1}`).trim(),
              ...(obj.description ? { description: String(obj.description).trim() } : {}),
              variant: idx === 0 ? 'primary' : 'secondary',
            };
          });
        if (options.length === 0) {
          options.push(
            { id: 'confirm', label: '好的，继续', variant: 'primary' },
            { id: 'cancel', label: '先不用了', variant: 'secondary' }
          );
        }

        const turnId = makeTurnId();
        pruneExpiredTurns();
        suspendedTurns.set(turnId, {
          turnId,
          kind: 'question',
          userText: state.userText,
          messages: state.messages,
          tools: state.tools,
          uiCommands: state.uiCommands,
          toolTrace: state.toolTrace,
          stepCount: state.stepCount,
          usedTools: state.usedTools,
          pendingQuestionCallId: questionCall.id,
          pendingQuestionOptions: options,
          clientCapabilities: state.clientCapabilities,
          deviceContext: state.deviceContext,
          expiresAt: Date.now() + PENDING_TURN_TTL_MS,
        });

        const detail = typeof qArgs.context === 'string' ? qArgs.context.trim() : undefined;
        const interaction: PendingInteractionPayload = {
          turnId,
          interactionType: 'question',
          title: question,
          ...(detail ? { detail } : {}),
          options,
        };

        const qTts = ttsEnabled
          ? await synthesizeBailianTts(
              question,
              stageSpec.fixedVoice,
              stageSpec.fallbackVoice,
              cfg.bailianApiKey
            )
          : null;

        return {
          status: 'needs_interaction',
          turnId,
          interaction,
          interactionType: 'question',
          title: question,
          question,
          detail,
          options,
          partialUiCommands: state.uiCommands,
          uiCommands: state.uiCommands,
          text: question,
          mood: 'speaking',
          engine: 'bailian-standalone',
          actionBadge: '等待主人确认',
          tasks: getLocalTasks(),
          evolution: getLocalEvolution(),
          stageLevel: effectiveLevel,
          toolTrace: state.toolTrace,
          voice: qTts?.voice ?? stageSpec.fixedVoice,
          audioDataUrl: qTts?.audioDataUrl ?? null,
        };
      }

      // Partition tool calls into local vs Android client tools
      const clientCalls: BailianToolCall[] = [];
      const localCalls: BailianToolCall[] = [];
      for (const tc of chatResult.toolCalls) {
        if (LOCAL_ANDROID_CLIENT_TOOL_NAMES.has(tc.function.name)) {
          clientCalls.push(tc);
        } else {
          localCalls.push(tc);
        }
      }

      // Execute local tools immediately on-device
      for (const tc of localCalls) {
        const toolName = tc.function.name;
        const toolArgs = safeParseJsonArgs(tc.function.arguments);
        state.callbacks.onProgress?.({
          step: state.stepCount,
          tool: toolName,
          badge: TOOL_PROGRESS_LABELS[toolName] || `正在执行 ${toolName}…`,
        });

        const res = await executeLocalTool(toolName, toolArgs, profile, localAbort.signal);
        const { uiCommand, ...toolDataForModel } = res;
        if (res.actionBadge) lastActionBadge = res.actionBadge;
        if (uiCommand) {
          state.uiCommands.push(uiCommand);
          state.callbacks.onUiCommand?.(uiCommand, res.actionBadge);
        }

        state.toolTrace.push({
          tool: toolName,
          args: toolArgs,
          result: toolDataForModel,
        });

        // Log tool note strictly as 'tool_note' (derived as role:'system', NEVER role:'assistant')
        appendLocalSessionEvent({
          type: 'tool_note',
          toolName,
          badge: res.actionBadge,
          content: `${toolName}: ${res.actionBadge || (res.ok ? '成功' : res.error || '失败')}`,
        });

        state.messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          name: toolName,
          content: JSON.stringify(toolDataForModel).slice(0, 6000),
        });
      }

      // If any Android client tools were requested, check high-risk guard then suspend for App.tsx runner!
      if (clientCalls.length > 0) {
        for (const ctc of clientCalls) {
          const parsedArgs = safeParseJsonArgs(ctc.function.arguments);
          const riskReason = isHighRiskPhoneCall(ctc, parsedArgs);
          if (riskReason) {
            const turnId = makeTurnId();
            pruneExpiredTurns();
            suspendedTurns.set(turnId, {
              turnId,
              kind: 'approval',
              userText: state.userText,
              messages: state.messages,
              tools: state.tools,
              uiCommands: state.uiCommands,
              toolTrace: state.toolTrace,
              stepCount: state.stepCount,
              usedTools: state.usedTools,
              pendingToolCalls: clientCalls,
              pendingApprovalToolCall: ctc,
              clientCapabilities: state.clientCapabilities,
              deviceContext: state.deviceContext,
              expiresAt: Date.now() + PENDING_TURN_TTL_MS,
            });
            const options: PendingInteractionPayload['options'] = [
              { id: 'approve', label: '确认执行', variant: 'danger' },
              { id: 'reject', label: '取消操作', variant: 'secondary' },
            ];
            const interaction: PendingInteractionPayload = {
              turnId,
              interactionType: 'approval',
              title: '敏感手机操作需主人确认',
              detail: riskReason,
              options,
            };
            return {
              status: 'needs_interaction',
              turnId,
              interaction,
              interactionType: 'approval',
              title: interaction.title,
              detail: riskReason,
              options,
              partialUiCommands: state.uiCommands,
              uiCommands: state.uiCommands,
              text: riskReason,
              mood: 'thinking',
              engine: 'bailian-standalone',
              actionBadge: '安全拦截 · 等待确认',
              tasks: getLocalTasks(),
              evolution: getLocalEvolution(),
              stageLevel: effectiveLevel,
              toolTrace: state.toolTrace,
            };
          }
        }

        const turnId = makeTurnId();
        pruneExpiredTurns();
        suspendedTurns.set(turnId, {
          turnId,
          kind: 'client_tool',
          userText: state.userText,
          messages: state.messages,
          tools: state.tools,
          uiCommands: state.uiCommands,
          toolTrace: state.toolTrace,
          stepCount: state.stepCount,
          usedTools: state.usedTools,
          pendingToolCalls: clientCalls,
          clientCapabilities: state.clientCapabilities,
          deviceContext: state.deviceContext,
          expiresAt: Date.now() + PENDING_TURN_TTL_MS,
        });

        const normalizedClientCalls: ClientToolCall[] = clientCalls.map((ctc) => ({
          callId: ctc.id,
          name: ctc.function.name,
          arguments: safeParseJsonArgs(ctc.function.arguments),
        }));

        const firstToolName = normalizedClientCalls[0]?.name ?? 'phone';
        return {
          status: 'needs_client_tool',
          turnId,
          toolCalls: normalizedClientCalls,
          partialUiCommands: state.uiCommands,
          uiCommands: state.uiCommands,
          text: TOOL_PROGRESS_LABELS[firstToolName] || '正在手机端执行操作…',
          mood: 'thinking',
          engine: 'bailian-standalone',
          actionBadge: TOOL_PROGRESS_LABELS[firstToolName] || '执行手机指令',
          tasks: getLocalTasks(),
          evolution: getLocalEvolution(),
          stageLevel: effectiveLevel,
          toolTrace: state.toolTrace,
        };
      }
    }

    // MANDATORY FINAL SYNTHESIS IF MAX_REACT_STEPS HIT — ZERO "走神" FALLBACK!
    if (!finalText) {
      state.callbacks.onProgress?.({
        step: state.stepCount + 1,
        badge: '正在为你整理最终汇报…',
      });
      try {
        const synthesisTts = new ParallelSentenceTtsQueue(
          ttsEnabled,
          stageSpec.fixedVoice,
          stageSpec.fallbackVoice,
          cfg.bailianApiKey,
          state.callbacks.onAudioChunk,
          localAbort.signal
        );
        const synthesisMsgs: BailianChatMessage[] = [
          ...state.messages,
          {
            role: 'system',
            content:
              '已达到本轮工具步骤上限。请不再调用任何工具，直接基于以上所有已知信息与工具结果，用自然简洁的中文给主人一个完整、清晰、有温度的最终总结回复。',
          },
        ];
        const synthRes = await streamBailianChat({
          apiKey: cfg.bailianApiKey,
          model: cfg.llmModel || 'qwen-flash',
          customBaseUrl: cfg.customBaseUrl,
          messages: synthesisMsgs,
          tools: null,
          enableSearch: false,
          abortSignal: localAbort.signal,
          onTextDelta: (delta) => synthesisTts.pushDelta(delta),
        });
        const parsed = parseMoodAndCleanSpokenText(synthRes.content);
        finalText = parsed.text || buildDeterministicSummaryFromTrace(state.toolTrace);
        finalMood = parsed.mood;
        finalAudioChunks = await synthesisTts.finalize(finalText);
      } catch {
        finalText = buildDeterministicSummaryFromTrace(state.toolTrace);
        finalMood = 'speaking';
      }
    }

    // Persist conversation turns, session events, auto-memories & XP
    const now = Date.now();
    appendLocalChatTurns([
      { role: 'user', content: state.userText, timestamp: now - 1 },
      {
        role: 'assistant',
        content: finalText,
        mood: finalMood,
        ...(lastActionBadge ? { actionBadge: lastActionBadge } : {}),
        timestamp: now,
      },
    ]);
    appendLocalSessionEvent({ type: 'user', content: state.userText, timestamp: now - 1 });
    appendLocalSessionEvent({ type: 'assistant', content: finalText, timestamp: now });
    autoExtractLocalMemoriesFromText(state.userText);

    const xpResult = awardLocalXp({
      reason: state.usedTools ? 'task' : 'chat',
      isTaskDone: state.usedTools,
      petName: profile.name || '小V',
    });

    if (xpResult.evolutionEvent?.evolved) {
      finalMood = 'celebrate';
    }

    const updatedLevel = getEffectiveStageLevel(xpResult.state);
    return {
      status: 'completed',
      text: finalText,
      mood: finalMood,
      engine: 'bailian-standalone',
      ...(lastActionBadge ? { actionBadge: lastActionBadge } : {}),
      tasks: getLocalTasks(),
      pendingConfirmations: [],
      audioChunks: finalAudioChunks,
      audioDataUrl: finalAudioChunks[0]?.audioDataUrl ?? null,
      voice: finalAudioChunks[0]?.voice ?? stageSpec.fixedVoice,
      toolTrace: state.toolTrace,
      uiCommands: state.uiCommands,
      evolution: xpResult.state,
      evolutionEvent: xpResult.evolutionEvent,
      stageLevel: updatedLevel,
    };
  } finally {
    if (state.abortSignal) {
      state.abortSignal.removeEventListener('abort', onExternalAbort);
    }
    if (activeTurnControl?.abortController === localAbort) {
      activeTurnControl = null;
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Public Entry 1: runLocalAgentTurn                                         */
/* -------------------------------------------------------------------------- */

export async function runLocalAgentTurn(
  params: RunLocalAgentTurnParams
): Promise<AgentTurnResponse> {
  const cleanUserText = String(params.userText || '').trim();
  const profile = getLocalProfile();
  const evolution = getLocalEvolution();
  const effectiveLevel = getEffectiveStageLevel(evolution);
  const cfg = getStandaloneConfig();

  if (!cleanUserText) {
    return {
      status: 'completed',
      text: '主人请说，我在听着呢！',
      mood: 'speaking',
      engine: 'bailian-standalone',
      tasks: getLocalTasks(),
      evolution,
      stageLevel: effectiveLevel,
    };
  }

  if (!hasValidBailianKey(cfg)) {
    return {
      status: 'completed',
      text: '主人，我现在是零服务器本地直连大脑模式！请先在右上角「设置 → 百炼引擎」里填入你的阿里云百炼 API Key，填好就能立刻开口聊天、联网搜索和操控手机啦。',
      mood: 'speaking',
      engine: 'bailian-standalone',
      actionBadge: '请先配置百炼 API Key',
      tasks: getLocalTasks(),
      evolution,
      stageLevel: effectiveLevel,
    };
  }

  const systemPrompt = buildLocalSystemPrompt(
    profile,
    effectiveLevel,
    cleanUserText,
    params.deviceContext
  );
  const historyMessages = deriveLocalSessionMessages(18);
  const messages: BailianChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...historyMessages.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: cleanUserText },
  ];

  // If sandbox crash self-repair context is present, attach it cleanly as system hint
  if (params.deviceContext?.sandboxCrash?.errorMessage) {
    const crash = params.deviceContext.sandboxCrash;
    messages.push({
      role: 'system',
      content: `【沙盒崩溃修复提示】上次需求「${crash.prompt}」报错：${crash.errorMessage}。请修复 HTML 后重新调用 sandbox_apply_html。`,
    });
  }

  const tools = buildToolDefinitionsForLocal(profile, params.clientCapabilities);

  return runCoreReActLoop({
    userText: cleanUserText,
    messages,
    tools,
    uiCommands: [],
    toolTrace: [],
    stepCount: 0,
    usedTools: false,
    clientCapabilities: params.clientCapabilities,
    deviceContext: params.deviceContext,
    callbacks: {
      onProgress: params.onProgress,
      onUiCommand: params.onUiCommand,
      onAudioChunk: params.onAudioChunk,
    },
    abortSignal: params.abortSignal,
  });
}

/* -------------------------------------------------------------------------- */
/*  Public Entry 2: resumeLocalAgentTurnWithClientTools                       */
/*  (Includes Automatic qwen3-vl-plus Vision Analysis for phone_screenshot!)  */
/* -------------------------------------------------------------------------- */

function extractScreenshotDataUrl(data?: Record<string, unknown>): string {
  if (!data || typeof data !== 'object') return '';
  const candidates = [data.imageDataUrl, data.screenshotDataUrl, data.screenshot, data.dataUrl, data.base64];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 64) {
      return c.trim();
    }
  }
  return '';
}

export async function resumeLocalAgentTurnWithClientTools(
  params: ResumeClientToolsParams
): Promise<AgentTurnResponse> {
  pruneExpiredTurns();
  const suspended = suspendedTurns.get(params.turnId);
  if (!suspended) {
    const evolution = getLocalEvolution();
    return {
      status: 'expired',
      text: '刚才的手机操作上下文已过期，请主人重新吩咐一次吧！',
      mood: 'speaking',
      engine: 'bailian-standalone',
      tasks: getLocalTasks(),
      evolution,
      stageLevel: getEffectiveStageLevel(evolution),
    };
  }
  suspendedTurns.delete(params.turnId);

  const cfg = getStandaloneConfig();
  const resultsById = new Map<string, ClientToolResult>();
  for (const r of params.results) {
    resultsById.set(r.callId, r);
  }

  const pendingCalls = suspended.pendingToolCalls ?? [];
  for (const tc of pendingCalls) {
    const res = resultsById.get(tc.id) ?? {
      callId: tc.id,
      name: tc.function.name,
      ok: false,
      error: '客户端未返回该工具的执行结果',
    };

    let payloadForModel: Record<string, unknown> = {
      ok: res.ok,
      ...(res.error ? { error: res.error } : {}),
      ...(res.actionBadge ? { actionBadge: res.actionBadge } : {}),
      ...(res.data ? { data: { ...res.data } } : {}),
    };

    // Automatic qwen3-vl-plus coordinate & UI analysis whenever phone_screenshot returns an image!
    if (tc.function.name === 'phone_screenshot' && res.ok && res.data) {
      const imageDataUrl = extractScreenshotDataUrl(res.data);
      if (imageDataUrl) {
        params.onProgress?.({
          step: suspended.stepCount,
          tool: 'phone_screenshot',
          badge: '正在用 Qwen3-VL 识图定位屏幕控件坐标…',
        });

        const screenW = Number(res.data.width || res.data.screenWidth || 1080);
        const screenH = Number(res.data.height || res.data.screenHeight || 2400);
        const visionPrompt =
          `这是安卓手机实时截屏（参考分辨率 ${screenW}x${screenH}）。主人当前意图：「${suspended.userText}」。` +
          `请精准描述当前页面内容，并列出所有关键可点击按钮/输入框的文字与大致像素中心坐标 (x, y)，方便下一步执行 phone_tap 或 phone_input。`;

        const visionRes = await analyzeImageWithBailianVision({
          imageDataUrl,
          prompt: visionPrompt,
          apiKey: cfg.bailianApiKey,
          searchWeb: false,
          abortSignal: params.abortSignal,
        });

        // Strip bulky base64 from text-model payload while providing crisp VL coordinate breakdown
        const cleanedData = { ...res.data };
        delete cleanedData.imageDataUrl;
        delete cleanedData.screenshotDataUrl;
        delete cleanedData.screenshot;
        delete cleanedData.dataUrl;
        delete cleanedData.base64;

        payloadForModel = {
          ok: true,
          screenSize: { width: screenW, height: screenH },
          data: cleanedData,
          visionAnalysis: visionRes.ok
            ? visionRes.text
            : `截屏视觉分析暂时失败：${visionRes.error || '未知错误'}`,
          actionBadge: '已完成截屏视觉坐标解析',
        };
      }
    }

    suspended.toolTrace.push({
      tool: tc.function.name,
      args: safeParseJsonArgs(tc.function.arguments),
      result: {
        ok: res.ok,
        actionBadge: res.actionBadge || (payloadForModel.actionBadge as string | undefined),
      },
    });

    appendLocalSessionEvent({
      type: 'tool_note',
      toolName: tc.function.name,
      badge: res.actionBadge,
      content: `${tc.function.name}: ${res.actionBadge || (res.ok ? '执行成功' : res.error || '执行失败')}`,
    });

    suspended.messages.push({
      role: 'tool',
      tool_call_id: tc.id,
      name: tc.function.name,
      content: JSON.stringify(payloadForModel).slice(0, 6500),
    });
  }

  return runCoreReActLoop({
    userText: suspended.userText,
    messages: suspended.messages,
    tools: suspended.tools,
    uiCommands: suspended.uiCommands,
    toolTrace: suspended.toolTrace,
    stepCount: suspended.stepCount,
    usedTools: true,
    clientCapabilities: suspended.clientCapabilities,
    deviceContext: suspended.deviceContext,
    callbacks: {
      onProgress: params.onProgress,
      onUiCommand: params.onUiCommand,
      onAudioChunk: params.onAudioChunk,
    },
    abortSignal: params.abortSignal,
  });
}

/* -------------------------------------------------------------------------- */
/*  Public Entry 3: resumeLocalAgentTurnWithInteraction                       */
/* -------------------------------------------------------------------------- */

export async function resumeLocalAgentTurnWithInteraction(
  params: ResumeInteractionParams
): Promise<AgentTurnResponse> {
  pruneExpiredTurns();
  const suspended = suspendedTurns.get(params.turnId);
  if (!suspended) {
    const evolution = getLocalEvolution();
    return {
      status: 'expired',
      text: '刚才的确认卡片已经超时过期了，主人可以再说一遍需求哦。',
      mood: 'speaking',
      engine: 'bailian-standalone',
      tasks: getLocalTasks(),
      evolution,
      stageLevel: getEffectiveStageLevel(evolution),
    };
  }
  suspendedTurns.delete(params.turnId);

  const evolution = getLocalEvolution();
  const effectiveLevel = getEffectiveStageLevel(evolution);

  // Case 1: High-risk phone action approval resume
  if (suspended.kind === 'approval') {
    const isApproved =
      params.approved === true ||
      params.decision === 'approve' ||
      params.optionId === 'approve';

    const pendingCalls = suspended.pendingToolCalls ?? [];
    if (isApproved && pendingCalls.length > 0) {
      // Re-suspend as `client_tool` so App.tsx executes the now-approved phone action
      const nextTurnId = makeTurnId();
      suspendedTurns.set(nextTurnId, {
        ...suspended,
        turnId: nextTurnId,
        kind: 'client_tool',
        expiresAt: Date.now() + PENDING_TURN_TTL_MS,
      });
      return {
        status: 'needs_client_tool',
        turnId: nextTurnId,
        toolCalls: pendingCalls.map((ctc) => ({
          callId: ctc.id,
          name: ctc.function.name,
          arguments: safeParseJsonArgs(ctc.function.arguments),
        })),
        partialUiCommands: suspended.uiCommands,
        uiCommands: suspended.uiCommands,
        text: '收到主人授权，正在继续执行手机操作…',
        mood: 'thinking',
        engine: 'bailian-standalone',
        actionBadge: '已获授权 · 继续执行',
        tasks: getLocalTasks(),
        evolution,
        stageLevel: effectiveLevel,
        toolTrace: suspended.toolTrace,
      };
    }

    // Rejected by user: feed rejection back to model so it replies gracefully
    for (const ctc of pendingCalls) {
      suspended.messages.push({
        role: 'tool',
        tool_call_id: ctc.id,
        name: ctc.function.name,
        content: JSON.stringify({
          ok: false,
          rejectedByUser: true,
          message: '主人取消了该敏感操作，请尊重主人决定并简短回应。',
        }),
      });
    }
  } else {
    // Case 2: ask_user_question resume
    const chosenOpt = suspended.pendingQuestionOptions?.find((o) => o.id === params.optionId);
    const resolvedAnswer =
      String(
        params.freeText ||
          params.customText ||
          params.answer ||
          params.label ||
          chosenOpt?.label ||
          params.optionId ||
          params.decision ||
          '已确认'
      ).trim();

    if (suspended.pendingQuestionCallId) {
      suspended.messages.push({
        role: 'tool',
        tool_call_id: suspended.pendingQuestionCallId,
        name: 'ask_user_question',
        content: JSON.stringify({
          ok: true,
          optionId: params.optionId ?? null,
          answer: resolvedAnswer,
        }),
      });
    } else {
      suspended.messages.push({
        role: 'user',
        content: `我的选择是：${resolvedAnswer}`,
      });
    }
  }

  return runCoreReActLoop({
    userText: suspended.userText,
    messages: suspended.messages,
    tools: suspended.tools,
    uiCommands: suspended.uiCommands,
    toolTrace: suspended.toolTrace,
    stepCount: suspended.stepCount,
    usedTools: suspended.usedTools,
    clientCapabilities: suspended.clientCapabilities,
    deviceContext: suspended.deviceContext,
    callbacks: {
      onProgress: params.onProgress,
      onUiCommand: params.onUiCommand,
      onAudioChunk: params.onAudioChunk,
    },
    abortSignal: params.abortSignal,
  });
}

/* -------------------------------------------------------------------------- */
/*  Public Entry 4: runLocalVisionSearch (Standalone Photo Search)            */
/* -------------------------------------------------------------------------- */

export async function runLocalVisionSearch(
  params: RunLocalVisionSearchParams
): Promise<AgentTurnResponse> {
  const cfg = getStandaloneConfig();
  const profile = getLocalProfile();
  const evolution = getLocalEvolution();
  const effectiveLevel = getEffectiveStageLevel(evolution);
  const stageSpec = getLocalStageSpec(evolution.speciesId, effectiveLevel);

  if (!hasValidBailianKey(cfg)) {
    return {
      status: 'completed',
      text: '主人，请先在设置里填好阿里云百炼 API Key，我就能用 Qwen3-VL 帮你拍照识图搜万物啦！',
      mood: 'speaking',
      engine: 'bailian-standalone',
      tasks: getLocalTasks(),
      evolution,
      stageLevel: effectiveLevel,
    };
  }

  params.onProgress?.({
    step: 1,
    tool: 'vision_search',
    badge: '正在用百炼 Qwen3-VL 识图并联网核验…',
  });

  const userPrompt = String(params.prompt || '').trim();
  const fullPrompt = userPrompt
    ? `请结合这张图片回答主人的问题：「${userPrompt}」。请用自然、简洁、口语化的中文回答（1~4 句话），不输出代码块或 Markdown 符号。`
    : '请识别这张图片中的主要物体、文字、品牌或场景，并用自然、简洁、口语化的中文告诉主人它是什么以及实用信息（1~4 句话）。';

  const visionRes = await analyzeImageWithBailianVision({
    imageDataUrl: params.imageDataUrl,
    prompt: fullPrompt,
    apiKey: cfg.bailianApiKey,
    searchWeb: cfg.enableWebSearch,
    abortSignal: params.abortSignal,
  });

  if (!visionRes.ok) {
    return {
      status: 'completed',
      text: visionRes.error || '这次识图没看清，主人可以换个角度再拍一次试试哦！',
      mood: 'speaking',
      engine: 'bailian-standalone',
      actionBadge: '识图失败',
      tasks: getLocalTasks(),
      evolution,
      stageLevel: effectiveLevel,
    };
  }

  const { mood, text } = parseMoodAndCleanSpokenText(visionRes.text);
  const ttsRes =
    profile.voiceOutput !== false
      ? await synthesizeBailianTts(
          text.slice(0, 220),
          stageSpec.fixedVoice,
          stageSpec.fallbackVoice,
          cfg.bailianApiKey
        )
      : null;

  const audioChunks: ChatAudioChunk[] = ttsRes
    ? [{ seq: 0, text, audioDataUrl: ttsRes.audioDataUrl, voice: ttsRes.voice, mood }]
    : [];
  if (audioChunks[0]) {
    params.onAudioChunk?.(audioChunks[0]);
  }

  const now = Date.now();
  appendLocalChatTurns([
    { role: 'user', content: userPrompt ? `[识图] ${userPrompt}` : '[拍照识图搜索]', timestamp: now - 1 },
    { role: 'assistant', content: text, mood, actionBadge: 'Qwen3-VL 识图完成', timestamp: now },
  ]);
  const xpRes = awardLocalXp({ reason: 'task', isTaskDone: true, petName: profile.name || '小V' });

  return {
    status: 'completed',
    text,
    mood: xpRes.evolutionEvent?.evolved ? 'celebrate' : mood,
    engine: 'bailian-standalone',
    actionBadge: 'Qwen3-VL 识图完成',
    tasks: getLocalTasks(),
    audioChunks,
    audioDataUrl: ttsRes?.audioDataUrl ?? null,
    voice: ttsRes?.voice ?? stageSpec.fixedVoice,
    evolution: xpRes.state,
    evolutionEvent: xpRes.evolutionEvent,
    stageLevel: getEffectiveStageLevel(xpRes.state),
  };
}
