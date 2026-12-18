/**
 * DSH-Inspired On-Demand Skills Registry for Moss V4.0.
 *
 * Keeps the base system prompt lean by exposing only compact one-line skill summaries;
 * full multi-step SOP instructions are loaded lazily when the model calls `load_skill`.
 */

const BUILTIN_SKILLS = [
  {
    name: 'phone_operator',
    aliases: ['android_operator', 'phone_control', '手机操控', '代操作手机'],
    title: '手机自动操控 SOP（无障碍 + 视觉兜底）',
    category: 'device',
    tags: ['Android', '无障碍', '自动化', '安全护栏'],
    estimatedSteps: '3-8 步',
    summary: '操控主人安卓手机完成打开 App、读界面树、点击输入滑动、截图兜底与支付/发送前强制停步确认。',
    toolsRecommended: [
      'phone_open_app',
      'phone_ui_dump',
      'phone_tap',
      'phone_input',
      'phone_swipe',
      'phone_key',
      'phone_screenshot',
      'ask_user_question',
    ],
    checklist: [
      '优先 phone_open_app 打开目标应用，再 phone_ui_dump 读取结构化节点树',
      '优先按 text / viewId 点击，仅当 WebView/Canvas/游戏界面无节点时再调用 phone_screenshot 视觉坐标兜底',
      '每次 tap / input / swipe 后必须重新 phone_ui_dump 验证界面是否真正跳转',
      '遇到支付、转账、下单、发消息、删数据等不可逆高危按钮，必须立即停止并请求主人确认！',
    ],
    instructions: `# 技能手册：手机自动操控 (phone_operator)

## 1. 标准执行闭环（Observe -> Decide -> Act -> Verify）
1. **启动应用**：调用 \`phone_open_app\`（传 \`appName\` 如“美团”“微信”“高德地图”，或已知 \`packageName\`）。若目标页面已在前台，可直接跳过。
2. **结构化观察（首选）**：立即调用 \`phone_ui_dump\` 获取当前页面可见文本、按钮、输入框及其坐标边界（bounds）。
   - **严禁盲点坐标**：必须先看到当前屏幕真实节点，再决定点击目标。
3. **精准交互**：
   - 点击按钮/条目：调用 \`phone_tap\`，优先提供 \`text\` 或 \`viewId\`，同时附带中心坐标 \`(x, y)\` 作为兜底。
   - 输入文字：先确保输入框已聚焦（必要时先 \`phone_tap\` 输入框），再调用 \`phone_input\`（\`clearFirst: true\` 视情况清空旧内容，需要搜索时可设 \`submit: true\`）。
   - 列表滚动：内容未在首屏时调用 \`phone_swipe\`（\`direction: "up"\` 向下翻页浏览更多内容，避免单次幅度过大跳过目标）。
   - 系统按键：返回上一页用 \`phone_key({ key: "back" })\`，回桌面用 \`home\`。
4. **视觉兜底（按需）**：
   - 仅当 \`phone_ui_dump\` 返回节点极少、出现广告弹窗遮挡、或处于自绘 Canvas/小程序/图片按钮页面时，调用 \`phone_screenshot\` 获取截屏再定位坐标。
5. **动作后验证**：
   - 每完成一步操作，必须再次 \`phone_ui_dump\` 确认是否进入预期页面；若弹窗挡路（如“跳过广告”“暂不更新”“同意”），先安全关闭弹窗再继续；同一操作连续失败 2 次即停下来向主人汇报现状并询问。

## 2. 铁律安全护栏（绝对不可逾越）
遇到以下任意不可逆或高风险动作时，**绝对禁止自动点击最终确认按钮**，必须停在确认页前，用口语或 \`ask_user_question\` 请主人亲自确认或接管：
- 💸 **资金与交易**：立即支付、确认付款、转账、发红包、提交订单、开通免密/续费。
- 📨 **对外发送**：微信/短信/邮件/评论的最终「发送」「发布」按钮（可帮填好草稿，由主人亲自点发）。
- 🔐 **隐私与破坏性操作**：输入密码/验证码、授权敏感权限、删除聊天记录/照片/账号、卸载应用。`,
  },
  {
    name: 'deep_research',
    aliases: ['research', '深度调研', '竞品分析', '多源研究'],
    title: '多源深度调研与对比报告',
    category: 'research',
    tags: ['多角度搜索', '正文精读', '交叉核验', '交付报告'],
    estimatedSteps: '4-6 步',
    summary: '多角度联网搜索 + 精读权威原文交叉核验 + 弹出结构化对比卡片 + 生成可下载深度研究报告。',
    toolsRecommended: [
      'web_search_and_open',
      'fetch_and_read_url',
      'render_interactive_card',
      'create_deliverable',
      'dsh_deep_delegate',
    ],
    checklist: [
      '把复杂问题拆成 2~3 个互补搜索角度，严禁只靠单次浅搜下结论',
      '对核心结论至少调用 fetch_and_read_url 精读 1~2 篇一手权威原文核对数据与时间',
      '呈现清晰结论 + 对比表格 + 信息来源，按需生成 Word/HTML/Excel 可下载交付物',
    ],
    instructions: `# 技能手册：多源深度调研 (deep_research)

## 1. 拆解与多路检索
1. 先将用户课题拆解为 **2~3 个精确搜索维度**（例如：核心事实/最新动态、关键参数/价格对比、行业评测/风险争议）。
2. 分别调用 \`web_search_and_open\`（保持 \`openBrowser: false\`，避免弹广告页）。
3. 挑出 1~3 篇权威一手来源（官网公告、权威媒体、GitHub/论文、财报），调用 \`fetch_and_read_url\` 精读正文，核对具体数字、发布日期和限定条件。

## 2. 交叉核验与结构化综合
- 明确区分**已核实事实**、**各方观点分歧**与**待确认空白**；标注具体时间节点（避免把旧新闻当今日进展）。
- 若涉及多个方案/产品对比，必须提炼 4~6 个关键维度（核心定位、优劣势、价格/成本、适用人群）。

## 3. 视觉呈现与交付物产出
- 口语播报先给「30 秒核心结论」（1 句总判断 + 3 条干货）。
- 若用户需要对比或留存：
  1. 用 \`render_interactive_card\` 或 \`render_life_card(briefing)\` 展示可视化对比卡片；
  2. 若用户要“写报告/导出文档/发给团队”，调用 \`create_deliverable\` 输出 \`word\`、\`html\` 或 \`excel\` 文件并附下载卡。
- 若课题极度庞大且需要深度代码/多步推理，且 DSH 节点在线，可考虑调用 \`dsh_deep_delegate\` 协同完成。`,
  },
  {
    name: 'travel_planner',
    aliases: ['travel', 'itinerary', '旅行规划', '行程规划', '出差攻略'],
    title: '智能旅行与出差全案规划',
    category: 'lifestyle',
    tags: ['行程表', '实时天气', '预算表', 'Excel/Word导出'],
    estimatedSteps: '3-5 步',
    summary: '结合目的地实时天气、地理动线、每日分段行程与费用预算，输出交互卡片与可下载行程/预算表。',
    toolsRecommended: [
      'get_live_weather',
      'web_search_and_open',
      'render_life_card',
      'create_deliverable',
      'ask_user_question',
    ],
    checklist: [
      '若出行天数、人数、预算或偏好完全缺失，先用 ask_user_question 一次性问清关键选项',
      '必查目的地实时天气与未来预报，融入穿衣/雨具与室内外备选方案',
      '按地理顺路排程（上午/下午/晚上），控制每日通勤时长不过载',
      '输出清晰的预算拆解，并主动提供 Excel 预算行程表或 Word 攻略文档下载',
    ],
    instructions: `# 技能手册：智能旅行与出差规划 (travel_planner)

## 1. 信息澄清（不反复追问）
- 如果用户仅说“想去日本玩”而没给天数/预算/偏好，可先通过 \`ask_user_question\` 一次给出简洁选项，或先基于主流 3~4 天舒适节奏输出首版方案并在结尾询问是否微调。

## 2. 实时情报采集
1. 调用 \`get_live_weather\` 查询目的地近期天气与穿衣/雨具建议。
2. 如涉及最新开放时间、门票预约、交通接驳或季节限定活动，调用 \`web_search_and_open\` 核实最新信息。

## 3. 行程编排原则
- **地理动线顺路**：每天聚焦 1~2 个相邻片区，绝不让用户跨城折返跑。
- **节奏张弛有度**：每天安排 2~3 个核心亮点 + 1 个雨天/累了时的室内 Plan B + 地道餐食推荐。
- **预算明细**：拆解「大交通 / 住宿 / 餐饮 / 门票与市内交通 / 机动备用金」五项，给出人均与总计区间。

## 4. 交付方式
- 弹出 \`render_life_card(briefing)\` 展示清晰行程卡；
- 当行程 >= 2 天或用户希望留存/分享同行人时，调用 \`create_deliverable\` 生成 \`excel\`（每日时间-地点-交通-预算清单）或 \`word\`（完整图文排版攻略）。`,
  },
  {
    name: 'expense_analyst',
    aliases: ['finance', 'ledger_analysis', '账单分析', '财务复盘', '省钱建议'],
    title: '个人账单洞察与省钱复盘顾问',
    category: 'finance',
    tags: ['账本统计', '分类占比', '异常消费', '导出表格'],
    estimatedSteps: '2-4 步',
    summary: '拉取云端账本数据，计算分类占比与高频小额支出，给出可执行省钱建议并支持导出 Excel 账单。',
    toolsRecommended: [
      'query_ledger_report',
      'create_deliverable',
      'schedule_create',
    ],
    checklist: [
      '调用 query_ledger_report 获取指定月份（或本月）真实账本数据，严禁凭空编造数字',
      '重点识别 Top 3 支出分类、隐形高频小额消费（如奶茶/咖啡/打车）及收支净额',
      '给出 2~3 条具体可落地、带目标金额的温和节流建议',
      '若用户需要归档或报销，调用 create_deliverable 导出 Excel / CSV 明细表',
    ],
    instructions: `# 技能手册：个人账单洞察与省钱复盘 (expense_analyst)

## 1. 获取真实数据
1. 调用 \`query_ledger_report\`（传入目标 \`month\` 如 \`YYYY-MM\`，默认当月），自动获取本月总支出、总收入、净额、分类占比 Top 5 和近期明细，并弹出液态玻璃账单分析卡。
2. 如用户要对比上月，可连续调用上月 \`query_ledger_report\` 做环比变化分析。

## 2. 深度诊断框架
- **结构拆解**：指出占比最高的前 2~3 个分类及其百分比。
- **习惯洞察**：识别是否存在“拿铁因子”（高频小额餐饮/外卖/咖啡）或单笔大额异常支出。
- **收支健康度**：若记录了收入，计算储蓄率（净结余 / 收入）；若暂无收入记录，温和提示可随时补记一笔。

## 3. 行动建议与延伸服务
- 提出 2~3 条具体、不令人焦虑的调整建议（例如：“把每周 5 杯外送咖啡减到 3 杯，每月可轻松省下约 240 元”）。
- 主动提示两项高价值延伸：
  - 需要报销或归档时，用 \`create_deliverable(format: "excel")\` 一键导出表格；
  - 需要每月定期复盘时，用 \`schedule_create\` 设置每月 1 号自动播报 \`expense_report\`。`,
  },
  {
    name: 'report_writer',
    aliases: ['deliverable', 'document_writer', '写报告', '生成文档', '导出表格'],
    title: '专业交付物与文档/表格制作',
    category: 'productivity',
    tags: ['Word', 'Excel', 'CSV', 'HTML报告', 'Markdown'],
    estimatedSteps: '2-4 步',
    summary: '根据场景选择 Word/Excel/CSV/HTML/Markdown 格式，通过 create_deliverable 生成排版精良的可下载交付文件。',
    toolsRecommended: [
      'create_deliverable',
      'web_search_and_open',
      'query_ledger_report',
    ],
    checklist: [
      '根据用途精准选型：清单/预算/数据表用 excel 或 csv；方案/周报/总结/攻略用 word；汇报展示用 html；技术文档用 markdown',
      '表格类必须提供结构清晰的 headers + rows；文档类必须包含标题、摘要、分级小节与行动项',
      '生成后用简短口语总结核心亮点，并提示主人点击卡片中的下载按钮即可保存或分享',
    ],
    instructions: `# 技能手册：专业交付物制作 (report_writer)

## 1. 格式选型指南
- **\`excel\`（.xls） / \`csv\`**：预算表、行程清单、竞品参数矩阵、报销/账单明细、打卡计划表。务必传入完整的 \`headers\`（字符串数组）和 \`rows\`（二维数组）。
- **\`word\`（.doc）**：工作周报、项目方案、调研报告、旅行攻略、会议纪要、求职简历大纲。在 \`content\` 中使用标准 Markdown 标题（\`##\`、\`###\`）、列表、粗体和要点，引擎会自动排版为精美中文 Word 文档；若附带数据表也可同时传 \`headers\` + \`rows\`。
- **\`html\`**：可视化汇报页、互动简报、高颜值展示文档。
- **\`markdown\`（.md）**：开发文档、README、知识库笔记。

## 2. 内容质量标准（金字塔原则）
1. **结论先行**：文档开头必须有「核心摘要 / 执行结论（Executive Summary）」，3~5 句话讲清重点。
2. **结构分明**：合理拆分为 3~5 个一级章节，避免大段无分段纯文字堆砌。
3. **数据与落地项**：每份报告结尾给出「下一步行动清单（Next Steps）」，标明优先级或时间节点。
4. 调用 \`create_deliverable\` 时填写凝练的 \`summary\`，卡片预览区将直接展示摘要与下载按钮。`,
  },
  {
    name: 'smart_scheduler',
    aliases: ['scheduler', 'cron', '定时任务', '日程提醒', '周期播报'],
    title: '自然语言定时计划与 Cron 规则编排',
    category: 'automation',
    tags: ['一次性提醒', '每日播报', '每周循环', 'Cron表达式'],
    estimatedSteps: '1-3 步',
    summary: '将“每天8点半报天气”“每周一三五提醒开会”“10分钟后叫我”精准转化为 schedule_create 规则（默认 UTC+8）。',
    toolsRecommended: [
      'get_current_time',
      'schedule_create',
      'schedule_list',
      'schedule_delete',
    ],
    checklist: [
      '涉及相对时间（明天/下周五/2小时后）时，先调用 get_current_time 确认当前准确日期与星期',
      '精准映射 6 种 timingKind：after / at / every / daily / weekly / cron',
      '精准匹配 5 种 actionKind：reminder / weather_brief / news_brief / expense_report / agent_prompt',
      '创建完成后用中文自然复述确认下一次触发时间，确保符合主人预期',
    ],
    instructions: `# 技能手册：自然语言定时任务编排 (smart_scheduler)

## 1. 定时规则映射表（默认北京时间 UTC+8，\`tzOffsetMinutes: 480\`）
| 主人自然表达 | \`timingKind\` | 关键参数示例 |
|---|---|---|
| “10分钟后叫我”“30秒后提醒我关火” | \`after\` | \`{ afterMinutes: 10 }\` 或 \`{ afterSeconds: 30 }\` |
| “明天下午3点提醒我开会”“5月1日9点叫我” | \`at\` | 先 \`get_current_time\` 算准确日期，传 \`{ runAtIso: "2026-05-01T09:00:00+08:00" }\` |
| “每隔2小时提醒我喝水” | \`every\` | \`{ intervalMinutes: 120 }\`（最小 5 分钟） |
| “每天早上8点半播报上海天气” | \`daily\` | \`{ timeOfDay: "08:30" }\` |
| “每周一三五早上9点提醒周会” | \`weekly\` | \`{ weekdays: [1, 3, 5], timeOfDay: "09:00" }\`（ISO 1=周一..7=周日） |
| “每月1号9点汇总账单”“工作日每小时整点” | \`cron\` | \`{ cronExpr: "0 9 1 * *" }\`（5段 Vixie Cron：分 时 日 月 周） |

## 2. 执行动作映射表 (\`actionKind\`)
- \`reminder\`：纯语音/通知提醒（\`payload: { message }\`）
- \`weather_brief\`：自动联网查实时天气并播报（\`payload: { city }\`）
- \`news_brief\`：自动联网精搜最新资讯并汇总（\`payload: { query }\`）
- \`expense_report\`：自动汇总云端账本支出分类（\`payload: { month? }\`）
- \`agent_prompt\`：通用定时简报/任务提示（\`payload: { prompt }\`）

## 3. 确认与管理
- 修改或取消前先调用 \`schedule_list\` 核对 ID，再调用 \`schedule_delete\`。
- 创建成功后，清楚告知主人规则内容和 **\`nextRunLabel\`（下一次触发时间）**。`,
  },
];

const SKILL_BY_NAME = new Map();
for (const skill of BUILTIN_SKILLS) {
  SKILL_BY_NAME.set(skill.name.toLowerCase(), skill);
  for (const alias of skill.aliases || []) {
    SKILL_BY_NAME.set(String(alias).toLowerCase(), skill);
  }
}

/**
 * Returns the compact metadata list of all built-in skills (for UI / API / catalog).
 */
export function listSkillCatalog() {
  return BUILTIN_SKILLS.map((s) => ({
    name: s.name,
    title: s.title,
    category: s.category,
    tags: s.tags,
    estimatedSteps: s.estimatedSteps,
    summary: s.summary,
    toolsRecommended: s.toolsRecommended,
  }));
}

/**
 * Returns a compact prompt section injected into the system prompt so the model knows
 * which on-demand SOP skills exist without paying the token cost of full instructions upfront.
 */
export function getSkillPromptCatalog() {
  const lines = BUILTIN_SKILLS.map((s) => `- **${s.name}**（${s.title}）：${s.summary}`);
  return [
    '【按需技能手册目录（On-Demand Skills）】',
    '遇到复杂多步任务时，请先调用 `load_skill(skillName)` 按需加载对应 SOP 手册再执行，避免遗漏关键步骤或触发安全风险：',
    ...lines,
  ].join('\n');
}

/**
 * Loads the full actionable instructions for a skill on demand.
 */
export function loadSkillBody(skillName) {
  const raw = String(skillName || '').trim().toLowerCase();
  if (!raw) {
    return {
      ok: false,
      error: '请提供要加载的技能名 skillName',
      availableSkills: BUILTIN_SKILLS.map((s) => s.name),
    };
  }

  let skill = SKILL_BY_NAME.get(raw);
  if (!skill) {
    // Fuzzy fallback match by substring in name/title/aliases
    skill = BUILTIN_SKILLS.find(
      (s) =>
        s.name.includes(raw) ||
        raw.includes(s.name) ||
        s.title.toLowerCase().includes(raw) ||
        (s.aliases || []).some((a) => a.toLowerCase().includes(raw) || raw.includes(a.toLowerCase()))
    );
  }

  if (!skill) {
    return {
      ok: false,
      error: `未找到名为 "${skillName}" 的内置技能`,
      availableSkills: BUILTIN_SKILLS.map((s) => s.name),
    };
  }

  return {
    ok: true,
    skill: {
      name: skill.name,
      title: skill.title,
      category: skill.category,
      summary: skill.summary,
      checklist: skill.checklist,
      toolsRecommended: skill.toolsRecommended,
      instructions: skill.instructions,
    },
  };
}
