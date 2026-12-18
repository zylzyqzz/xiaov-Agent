# Moss V2.0 纯手机端「养成进化数字生命」完整开发规范文档

> **文档用途**：本规范由战略讨论定稿，直接交付主开发线程落地执行。覆盖产品架构转型、**「小便便 → 酷拽 1 号」五阶段强制养成体系**、全阶段地面连贯动作库、极简主界面重构、**App 内原生悬浮浏览窗 + 陪看系统**、**Android 原生系统能力桥（借鉴 DSH Go 安全护栏）**、**HTML 自我改造沙盒与崩溃自修闭环**、以及**防逆向轻云端分层架构**。
>
> **现阶段执行策略**：
> - 保持 **100% 手机端优先体验**（用户零电脑配置、零部署、安装 APK 打开即用）；
> - 现阶段暂用现有 `server/` 作为**轻云端大脑网关**直接跑通内网联调与全功能验收，架构严格按“轻云端护心 + 纯手机跑壳”解耦，后续可零改造一键部署至正式云服务器；
> - **严格遵守模型边界**：**DeepSeek** 负责大脑推理、工具编排、人设对话与 HTML 沙盒生成；**阿里云百炼 `qwen3-tts-flash`** 严格只用于语音合成（绝不把百炼用于视觉或对话）；
> - **声纹锁**按当前现状保留不动，不列为本轮重构重点；
> - 现有电脑操控/写代码模块（`computerUse.mjs`、`visionComputerUse.mjs`、`workspaceTools.mjs`、`dshBridge.mjs`）**降级为可选隐藏扩展**（默认关闭，不污染手机主界面与核心链路）。

---

## 1. 总体架构升级（V1.1 → V2.0）

### 1.1 “轻云端护心 + 纯手机跑壳”双层安全架构

为避免纯客户端 APK 被一键解压逆向窃取源码、API Key 与核心 Prompt，V2.0 必须从代码结构上落实以下职责边界：

```text
┌──────────────────────────────────────────────────────────────────────┐
│                   轻云端大脑网关 (server/ → 后续直迁云服务器)              │
│  [绝不下发至 APK 的核心资产]                                             │
│  1. 模型密钥：DEEPSEEK_API_KEY / DASHSCOPE_API_KEY / 搜索密钥            │
│  2. 核心灵魂：物种蓝图、五阶段固定 System Prompt、成长 XP 防作弊计算        │
│  3. 智能编排：DeepSeek ReAct 循环 + 联网搜索 + 交互卡片 HTML 生成           │
│  4. 语音合成：阿里云百炼 qwen3-tts-flash（按当前进化阶段强制锁定固定音色）   │
│  5. 资产按阶下发预留接口：GET /api/species/:id/stage/:level/manifest     │
└───────────────────────────────▲──────────────────────────────────────┘
                                │ HTTPS / LAN HTTP (+ 未来 SSL Pinning)
                                │ 双向协议：文本/语音/动作队列/浮窗指令/手机工具调用
┌───────────────────────────────▼──────────────────────────────────────┐
│              纯手机端 App (mobile/ + Capacitor Android 原生壳)           │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ 不可破坏核心内核 (Core Shell - 禁止被 AI 自改写)                  │  │
│  │  • 极简主框架 (左上迷你胶囊 + 1~2行滚动字幕 + 底部三入口)          │  │
│  │  • 通信网关 + Client-Tool 执行分发器 + 沙盒崩溃熔断/版本回滚器      │  │
│  ├────────────────────────────────────────────────────────────────┤  │
│  │ 3D 活体舞台 & 进化引擎 (Moss3DStage + 5 阶段造型 + 200+ 动作库)   │  │
│  ├────────────────────────────────────────────────────────────────┤  │
│  │ 可变 HTML 自我改造沙盒 (AvatarSandbox - 隔离渲染 + 10 版本快照)    │  │
│  ├────────────────────────────────────────────────────────────────┤  │
│  │ Android 原生桥接层 (Java Capacitor Plugins)                      │  │
│  │  • MossOverlayBrowserPlugin：原生叠层悬浮浏览窗 + 网页正文提取      │  │
│  │  • MossPhoneBridgePlugin：日历/闹钟/短信脱敏读取/草稿/导航/电量     │  │
│  │  • MossSpeechPlugin：Android 原生语音识别兜底（解决国内 WebView 坑）│  │
│  └────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
```

### 1.2 防逆向分阶段落位要求

- **本轮 V2.0 立即落地**：
  1. `mobile/vite.config.ts` 生产打包强制 `build.sourcemap = false`，关闭 `esbuild` 调试符号，移除生产 `console.debug`；
  2. 所有 API Key、五阶段人设 Prompt、进化 XP 计算规则、HTML 自改元提示词全部收口在 `server/`，严禁写入 `mobile/src/`；
  3. 前端实现 `mobile/src/core/stageAssetLoader.ts` 统一按阶段请求造型/配置元数据，为公开发版前切换到“云端按等级加密下发”留好无侵入切口。
- **公开发版前封版清单（保留在架构文档中供后续执行）**：JS 强混淆（`javascript-obfuscator`）、核心插值/解密逻辑下沉 `.wasm`、Android 商业加壳（Dex 加密）、OkHttp/WebView SSL Pinning 防抓包。

---

## 2. 第一标杆物种蓝图：「小便便 → 酷拽 1 号」五阶段强制养成体系

### 2.1 通用物种蓝图标准（为未来水果/元素/自定义物种留插槽）

新建共享规范文件 `server/evolution/speciesCatalog.mjs` 与前端类型 `mobile/src/core/evolutionTypes.ts`：

```ts
export type SpeciesId = 'poop_cool' | 'fruit_berry' | 'soot_sprite' | 'custom_html';
export type EvolutionStageLevel = 1 | 2 | 3 | 4 | 5;

export interface EvolutionStageSpec {
  level: EvolutionStageLevel;
  code: 'poop_lv1' | 'poop_lv2' | 'poop_lv3' | 'poop_lv4' | 'poop_lv5';
  title: string;              // 例：萌芽小便便 / 觉醒大便便 / 长手脚便便 / 潮酷小Baby / 酷拽完全体
  minXp: number;              // 解锁所需累计成长值
  fixedVoice: QwenVoiceId;    // 阿里云千问3 固定不可篡改的系统音色（标准模板强制锁定）
  fallbackVoice: QwenVoiceId; // 音色探测失败时的安全回退音色
  personalityTag: string;     // 阶段性格短标签
  systemPromptAddon: string;  // 仅存在 server/ 端，不暴露给前端
  actionPool: string[];       // 该阶段可用/专属动作 ID 列表
  workPresentationStyle: string; // 干活时的演出风格描述
}

export interface EvolutionState {
  speciesId: SpeciesId;
  stageLevel: EvolutionStageLevel;
  xp: number;
  nextStageXp: number | null;
  totalChats: number;
  totalTasksDone: number;
  daysActive: number;
  lastActiveDate: string;      // YYYY-MM-DD
  previewStageOverride?: EvolutionStageLevel | null; // 仅用于开发者/主人验收预览，不改真实成长值
  unlockedHistory: Array<{ level: EvolutionStageLevel; unlockedAt: number }>;
}
```

### 2.2 首次开局规则（强制从零开始）

改造 `mobile/src/components/OnboardingFlow.tsx`：
1. **强制从 Lv.1 孵化**：新用户进入 App 时，展示物种模板选择卡片：
   - **「旋涡小便便」（默认首推 · 完整 5 阶段进化 → 酷拽 1 号）**
   - 「元气小草莓（敬请期待）」「呆萌小煤球（敬请期待）」「自定义捏造（Lv.1 孵化后可在设置中开启 HTML 改造）」
2. 用户选定「旋涡小便便」并给它起名（默认 `Moss`）后，播放一段 **1.8 秒“啵地破壳落地”开场动画**，直接以 **Lv.1 萌芽小便便** 开启旅程（无繁琐多步权限问卷，麦克风与基础能力走默认推荐策略）。
3. **模板固定 vs 自定义边界**：
   - 官方标杆模板（`poop_cool`）的 **每个阶段音色、性格底色均为固定预设**，保证标杆人设统一、鲜明；
   - 设置抽屉中预留 **「自定义工坊（HTML 造型改造 + 未来音色复刻入口）」**，供想 DIY 的用户自由二创。

### 2.3 五阶段精准规格（造型 + 音色 + 性格 + 专属地面动作）

> **核心体验铁律**：**“形态幼小，但大脑满血！”** Lv.1 绝不能变笨或阉割搜索/查日历/弹新闻能力；不同阶段的区别在于 **外观造型、固定声线、说话口吻、以及干活时的演出动画**！

#### 阿里云百炼 `qwen3-tts-flash` 音色扩展（改造 `server/voice/qwen3Tts.mjs`）
扩展 `QWEN_VOICES` 列表以覆盖 5 阶段音色阶梯（并保留自动回退机制，若百炼账号对某新音色报不支持则自动切 `fallbackVoice` 并记录日志，绝不静音）：

| Stage | 代号 | 阶段名称 | 累计 XP 门槛 | 固定千问3音色 (`voice` / `fallback`) | 固定性格人设（后端 System Prompt 核心） |
| :---: | :--- | :--- | :---: | :--- | :--- |
| **Lv.1** | `poop_lv1` | **萌芽小便便** | `0` | **`Bella`** (萌宝) / `Momo` | 刚睁眼看世界的呆萌软团子，爱用叠词和语气词（“呀”“咕噜”），对主人极度好奇黏人；虽然小小一只但脑子超聪明，办完事会奶声奶气求表扬。 |
| **Lv.2** | `poop_lv2` | **觉醒大便便** | `120` | **`Momo`** (茉兔) / `Bella` | 长大一圈变调皮了！古灵精怪爱耍宝、喜欢抢镜和轻微嘴馋吐槽，一被夸就飘到天上转圈，干活麻利爱显摆。 |
| **Lv.3** | `poop_lv3` | **长手脚便便** | `350` | **`Mochi`** (沙小弥) / `Ethan` | 刚长出小手小脚的“热心小跑腿”！说话像聪明伶俐的小大人，动不动喊“放着我来！”，特别迷恋帮主人查新闻、记日历、翻快递。 |
| **Lv.4** | `poop_lv4` | **潮酷小 Baby** | `750` | **`Ethan`** (晨煦) / `Moon` | 进化成两头身潮酷小少年！中二叛逆加轻微傲娇，喜欢学大人装酷插兜，但经常一激动破功露出憨态，对主人非常讲义气。 |
| **Lv.5** | `poop_lv5` | **酷拽完全体** | `1400` | **`Moon`** (月白) / `Ethan` | 完整蜕变为「酷拽 1 号」潮玩少年！表面痞帅毒舌、从容不迫，实则极其护主靠谱、无所不知的全能数字搭档。 |

*(成长节奏设计：日常重度使用约 1~2 天升 Lv.2、3~5 天升 Lv.3、1~2 周升 Lv.4、3~4 周终极进化 Lv.5；同时在「设置 → 进化图鉴」里提供 **开发者阶段快速体验开关**，方便随时一键切换验收 5 个阶段的 3D 造型、动作与配音！)*

#### 五阶段 3D 地面模型几何规范（改造 `mobile/src/components/Moss3DStage.tsx` + 拆分子模块 `mobile/src/components/stages/`）

> **强制代码结构优化**：当前 `Moss3DStage.tsx` 已达 5228 行，V2.0 必须拆分为清晰的模块化目录，避免单文件膨胀：
> - `mobile/src/components/Moss3DStage.tsx`（舞台容器、相机、灯光、霓虹圆台、触控物理、统一渲染循环、进化变身粒子特效）
> - `mobile/src/components/stages/buildPoopLv1Rig.ts`（Lv.1 萌芽小便便 3D 几何体与软胶骨骼）
> - `mobile/src/components/stages/buildPoopLv2Rig.ts`（Lv.2 觉醒大便便 3D 几何体、呆毛、小虎牙）
> - `mobile/src/components/stages/buildPoopLv3Rig.ts`（Lv.3 长手脚便便 3D 几何体、短四肢、迷你红领巾）
> - `mobile/src/components/stages/buildPoopLv4Rig.ts`（Lv.4 潮酷小 Baby 两头身 Q 版手办骨架）
> - `mobile/src/components/stages/buildPoopLv5Rig.ts`（现有精雕「酷拽 1 号」完整迁移封装）
> - `mobile/src/components/stages/stageFaceCanvas.ts`（统一 1024×1024 动态面部贴图与实时音频口型引擎，适配 5 个阶段不同眼型/嘴型/呆毛/创可贴）

各阶段 3D 美术与物理细节硬性要求（全部采用 4 阶丝绒 Toon 材质 + 3D 墨线描边 + 真实地面接触柔影，**绝不做 2D 纸片**，**全部支持 360° 无死角旋转与实时微动张嘴**）：

1. **Lv.1 萌芽小便便（`buildPoopLv1Rig.ts`）**
   - **造型**：高度约为 Lv.5 的 42%。三层圆润螺旋叠层（珍珠冷白底层 → 柔白中层 → 淡珊瑚粉渐变的软萌尖顶，带弹簧尾摆），**无手无脚**；正面嵌入占脸宽 65% 的超大水汪汪翡翠大眼（双星光高光）+ 迷你小奶嘴/软萌圆口型；
   - **专属物理**：引入 3 轴 **软胶果冻形变（Squash & Stretch：`scaleX/Y/Z` 体积守恒）**，落地压扁、起跳拉长、被戳直接扁成软饼再“啵”地弹回。
2. **Lv.2 觉醒大便便（`buildPoopLv2Rig.ts`）**
   - **造型**：高度约为 Lv.5 的 56%。旋涡轮廓更有潮玩立体感，顶尖变为醒目**火焰红渐变**，额顶长出 **1 缕弹性十足的斜甩呆毛**，嘴角出现**第一颗招牌小虎牙**，配活灵活现的粗斜眉；底部新增一圈微弱的青红呼吸底光。
3. **Lv.3 长手脚便便（`buildPoopLv3Rig.ts`）**
   - **造型**：高度约为 Lv.5 的 68%。保留 Q 弹旋涡大身体，两侧“啵”地长出圆润短臂（带圆球小手可持迷你道具）与一对小短腿（穿迷你红白小圆鞋），脖颈（旋涡中下段）系上一条**飘动双尾迷你红领巾**！
4. **Lv.4 潮酷小 Baby（`buildPoopLv4Rig.ts`）**
   - **造型**：高度约为 Lv.5 的 84%。正式分化为 **两头身潮玩小 Baby 比例**：大头保留 1:1 珍珠→火焰红旋涡发顶 + 2 缕刘海 + 脸颊 3D 弧面创可贴 + 翡翠大眼；身穿宽大黑红机能小卫衣（带小兜与拉链）+ 短裤 + 红白厚底小潮鞋 + 五指手型。
5. **Lv.5 酷拽完全体（`buildPoopLv5Rig.ts`）**
   - **造型**：100% 完整保留并持续微调当前已验收的「酷拽 1 号」手办造型（三缕刘海、3D 小鼻尖、弧面创可贴、立领拉链机能马甲、双尾飘带红围巾、织带工装裤、红白潮鞋、5 套 3D 轻道具与红青霓虹圆台）。
6. **进化破壳高光仪式（Stage Evolution Ceremony）**：
   - 当 XP 达到阈值触发升级时，舞台立刻触发 **3.5 秒全屏进化演出**：红青能量光环自脚底螺旋升腾 → 角色腾空高速旋转并迸发星屑光球 → 新形态落地激起地面冲击波 + 彩带粒子 → 新形态用**全新阶段音色**开口说出第一句进化台词！

### 2.4 分阶段海量地面连贯动作库（总目标：覆盖 5 阶段 180+ 个连贯全身/地面动画）

新建 `mobile/src/core/evolutionChoreography.ts`，与现有 `actionChoreography.ts` + `actionChoreographyExtended.ts`（84 动作）统一通过 `evaluateStageActionPose(stageLevel, actionId, timeSec, audioLevel)` 驱动，保证零卡顿弹簧混合过渡：

- **Lv.1 无手脚软胶专属地面动作池（新增 26 个）**：
  - *待机/卖萌（9）*：`lv1_jelly_bounce`（果冻原地弹跳）、`lv1_wobble_lean`（不倒翁左右晃）、`lv1_tip_radar`（顶尖旋涡像天线雷达抖动）、`lv1_nap_bubble`（趴地吹透明鼻涕泡打盹）、`lv1_peek_shy`（缩扁偷瞄）、`lv1_nuzzle_ground`（贴地蹭蹭撒娇）、`lv1_roll_tumble`（侧面打滚翻车再滚回来）、`lv1_happy_wiggle`（开心扭屁股冒小星）、`lv1_stretch_tall`（拉长成冰淇淋塔伸懒腰）
  - *交互/干活演出（9）*：`lv1_headbutt_card`（费劲用脑袋把新闻/结果卡片顶出来）、`lv1_squish_pancake`（被戳扁成大饼再弹回）、`lv1_spin_dizzy`（小陀螺转晕晃脑）、`lv1_hop_listen`（歪身竖起旋涡尖认真听）、`lv1_nod_bouncy`（弹跳式疯狂点头）、`lv1_spark_think`（头顶转起小灯泡思考）、`lv1_sneeze_pop`（憋气打大喷嚏把自己震飞）、`lv1_proud_puff`（鼓起圆肚骄傲挺立）、`lv1_low_battery_melt`（手机低电量软趴趴融化在地上）
  - *情绪/表达（8）*：`lv1_cry_shake`（委屈发抖）、`lv1_giggle_hop`（咯咯笑连环小跳）、`lv1_startled_boing`（吓一跳弹簧弹飞）、`lv1_heart_pop`（头顶冒粉红爱心）、`lv1_sleepy_sway`（犯困点脑袋）、`lv1_curious_orbit`（围绕镜头探头转圈）、`lv1_cheer_firework`（原地连跳放烟花）、`lv1_rain_leaf`（下雨时头顶变出一片小荷叶/小伞）
- **Lv.2 觉醒大便便专属增补动作池（继承 Lv.1 并新增 22 个）**：
  - `lv2_puff_angry`（气鼓鼓充气膨胀 1.35 倍）、`lv2_fang_smirk`（挑眉露小虎牙得意坏笑）、`lv2_ahoge_whip`（甩动头顶呆毛装酷）、`lv2_tongue_tease`（歪头吐舌做鬼脸）、`lv2_turbo_spin`（高速陀螺自转带红青拖尾）、`lv2_slam_dust`（高跳重砸地面激起尘土环）、`lv2_question_bounce`（顶着浮空大问号左右晃）、`lv2_spy_peek`（半侧身偷瞄再猛回头）、`lv2_snack_chomp`（大口咔嚓嚼空气零食）、`lv2_music_groove`（踩点甩呆毛蹦迪）、`lv2_dodge_left_right`（左右横跳闪避耍帅）、`lv2_showoff_tilt`（45°仰头臭屁）等 22 个动作。
- **Lv.3 长手脚便便专属增补动作池（新增 28 个）**：
  - `lv3_first_steps_trip`（试探迈小短腿结果差点绊倒）、`lv3_clap_tiny_hands`（拍小短手鼓掌）、`lv3_magnifier_search`（双手举大号放大镜低头找新闻/快递）、`lv3_notebook_write`（捧着小本本刷刷写日历待办）、`lv3_sprint_in_place`（小短腿原地百米冲刺带风）、`lv3_push_window`（两手使劲把悬浮窗卡片推出来）、`lv3_sit_pant_sweat`（干完活累得一屁股坐地上擦汗喘气）、`lv3_scarf_flutter`（拉扯小领巾耍帅）、`lv3_wave_both`（高举双短手疯狂招手）、`lv3_salute_wobble`（敬礼摇摇晃晃）、`lv3_hug_air`（张开短手要抱抱）、`lv3_carry_clock`（举着小闹钟咚咚敲响）、`lv3_phone_deliver`（抱着迷你手机跑来递消息）等 28 个动作。
- **Lv.4 潮酷小 Baby 专属动作适配（复用 Lv.5 84 动作中的核心骨架并新增 16 个 Q 版幼年专属动作）**：
  - `lv4_oversized_shades`（大号墨镜太大滑落鼻尖手忙脚乱推回去）、`lv4_pocket_swagger`（两手插兜学大人晃悠结果小踉跄）、`lv4_kick_pebble_shy`（被夸害羞低头踢小石子）、`lv4_baby_moonwalk`（两头身迷你太空步）、`lv4_holo_poke`（踮脚戳全息小屏）、`lv4_cape_pose`（中二扯衣领摆超英姿势）、`lv4_cover_face_cringe`（耍帅失败捂脸原地转圈社死）等 16 个动作。
- **Lv.5 酷拽完全体（84+ → 100+ 动作）**：
  - 完整继承现有 84 个连贯动作与 6 连招秀，并增补 16 个手机生活场景专属动作（`lv5_summon_browser` 挥手拉开悬浮视窗、`lv5_calendar_stamp` 凌空盖日程印章、`lv5_sms_radar` 扫描快递短信雷达、`lv5_alarm_snap` 打响指设闹钟、`lv5_camera_snap` 举全息相机拍照、`lv5_battery_charge` 低电量插电蓄能、`lv5_night_yawn_scold` 深夜打哈欠催睡觉、`lv5_bug_bandaid` 沙盒写坏打绷带冒烟故障态等）。
- **语义联动升级**：`buildSpeechCombo()` 根据当前 `stageLevel` 自动从该阶段动作池编排 2~4 段连贯动作，绝不跨阶段调用不支持骨骼的违和动作（如 Lv.1 绝不调用挥手臂动作）。

---

## 3. 极致克制的极简主界面重构（大减法 UI 规范）

改造 `mobile/src/App.tsx` 与 `mobile/src/components/SettingsSheet.tsx`：

### 3.1 主屏幕严格只保留 3 个视觉区（拒绝信息噪音）

```text
┌─────────────────────────────────────────┐
│ [● Moss · 思考中  Lv.1]                  │  ← 左上角：极简迷你小胶囊（高 ≤ 30px）
│                                         │     仅显示名字 + 状态 + 极小等级标识
│                                         │     (点击打开收纳抽屉：设置/进化图鉴/沙盒/权限)
│                                         │
│                                         │
│              (3D 活体小生命)              │  ← 中央：100% 沉浸式无遮挡 3D 地面舞台
│            （拖拽360°/摸头/戳）           │
│                                         │
│                                         │
│         “主人，今天有两条科技新闻         │  ← 下方：1~2 行逐行滚动字幕（严禁超过2行）
│          我直接帮你弹出来看！”            │
│                                         │
│   [ ⌨ 打字 ]   ( 🎙 语音主按钮 )  [ ☑ 待办 ] │  ← 底部：仅保留最干净的 3 个操作区
└─────────────────────────────────────────┘
```

1. **移除主屏幕右上角多余常驻按钮**（取消常驻的设置齿轮、✨ 动作按钮、静音按钮外露——全部收纳进点击左上角小胶囊展开的「生命中枢抽屉」里！）。
2. **左上角迷你胶囊细节**：
   - 尺寸缩小至原版约 65%（`px-2.5 py-1 text-[11px]`，微磨砂玻璃半透明），平时不抢戏；
   - 仅显示：`呼吸状态点` + `名字` + `简短状态（待命时甚至只显示名字，思考/倾听时平滑切换为“思考中…”“听你说…”）` + `Lv.x` 极简徽章；
   - 轻点胶囊：从上方或右侧丝滑展开「生命中枢面板」（内含：进化进度条与 5 阶段图鉴/试玩开关、HTML 自我改造沙盒与版本回滚、手机系统权限开关、动作试玩栏、音色/静音与安全急停）。
3. **底部三块保持极致清爽**：
   - 左：键盘切换按钮（点击切换为精致单行文字输入框 + 发送键）；
   - 中：大号主语音球（打开即聊免按键监听态 + 声波微光，点一下可随时打断说话或暂停收音）；
   - 右：待办清单按钮（带未完成红点角标，点击滑出待办抽屉）。

---

## 4. App 内「弹出式实时浏览浮窗 + 角落陪看 + HTML 交互卡片」

这是 V2.0 最核心的差异化交互之一：**让语音助手拥有瞬时视觉承接力，全程不跳出 App！**

### 4.1 双引擎浮窗设计

#### A. Android 原生叠层 WebView 浮窗（解决外部大站禁止 iframe 问题）
新建 Java Capacitor 插件 `mobile/android/app/src/main/java/ai/moss/companion/MossOverlayBrowserPlugin.java`，并在 `MainActivity.java` 注册：

- **暴露 JS 方法（`@CapacitorPlugin(name = "MossOverlayBrowser")`）**：
  - `open({ url, title, heightRatio = 0.68 })`：在当前 `BridgeActivity` 顶层 `FrameLayout` 动态叠加一个圆角原生浮动容器（带顶部拖拽把手、标题、**半屏/全屏切换按钮**、后退、刷新、关闭按钮），内部加载原生 Android `WebView`（启用 JS/DOMStorage/缩放，100% 无视 `X-Frame-Options` 与 `CSP frame-ancestors`，可流畅打开头条、微博、知乎、B站、百度、微信公众号文章等任意真实网页）。
  - `setExpanded({ expanded: boolean })`：平滑动画切换 `68%` 半屏与 `94%` 沉浸全屏。
  - `extractPageText()`：通过 `webView.evaluateJavascript` 抽取当前网页的 `document.title`、`location.href` 与正文纯文本（截断前 4000 字），返回给 JS 层供小生命“陪看总结”！
  - `close()`：平滑下拉收起并销毁叠层，用户立刻回到小生命 3D 舞台（不重启主 WebView，零闪烁）。
  - **事件回调**：`onClosed`、`onUrlChanged`、`onAskMossClicked`（点击悬浮窗角落的「问问 Moss」圆形小浮标时触发）。

#### B. 跨端 HTML 交互卡片 & Web 回退浮窗（`mobile/src/components/FloatingStageSheet.tsx`）
- 当小生命返回 `cardHtml`（AI 现场手搓的比价表、行程卡片、新闻摘要列表、天气雷达、股市行情卡）或在浏览器开发预览环境下打开链接时，直接在 App 内部弹出精致的半屏/全屏浮窗：
  - 使用隔离沙盒 `<iframe sandbox="allow-scripts" srcDoc={cardHtml} />` 渲染动态交互卡片（严禁 `allow-same-origin` 防 XSS）；
  - 顶部带拖拽条、`放大全屏 / 还原半屏` 按钮、`关闭` 按钮；
  - 右下角悬浮 **「迷你小生命陪看头像按钮」**（带当前阶段图标 + 脉冲光环）：点击即可直接开口语音问*“帮我三句话总结这一页”*或*“把里面的时间加到待办里”*，App 自动拉取当前页面文本连同用户语音一起送给云端大脑！

### 4.2 后端新增工具（`server/harness/toolRegistry.mjs`）

新增 2 个手机端高频视窗工具，DeepSeek 自主决策触发：
1. **`web_search_and_open`**：
   - 入参：`{ query: string, openTopResult?: boolean }`
   - 逻辑：调用免密钥/稳定中文搜索聚合源（如 DuckDuckGo HTML / Bing RSS / 百度新闻 RSS / 预留 `TAVILY_API_KEY` / `BOCHA_API_KEY`），返回 Top 5 标题 + 摘要 + URL；若 `openTopResult !== false`，响应中附带 `uiCommand: { type: 'open_browser', url, title, summaryCards }`，前端收到后自动触发小生命演出动作（Lv.1 顶出卡片 / Lv.5 挥手开屏）并**“啪”地弹出浮窗**！
2. **`render_interactive_card`**：
   - 入参：`{ title: string, html: string }`
   - 逻辑：后端经过安全标签清洗（剥离 `<script>` 外部远程请求/危险 DOM 调用，仅允许自包含美观深色暗潮 UI HTML/CSS/轻量交互）后，下发 `uiCommand: { type: 'open_card', title, html }`，手机端立刻弹出精美交互卡片！

---

## 5. 手机原生能力矩阵（借鉴 DSH Go 安全护栏）

### 5.1 Client-Tool 双向协同协议（云端大脑 ↔ 手机原生手脚）

为了彻底做到“大脑在云端、手脚在手机”，定义标准 Client-Tool 协议：
1. 手机端在调用 `/api/chat` 时携带 `clientCapabilities: { platform: 'android' | 'web', permissions: MobilePermissionsConfig, deviceContext: { battery, charging, localHour, activeBrowserSummary? } }`；
2. 当 DeepSeek 决定调用某个**手机本地原生工具**（如写日历、设闹钟、读快递短信、拉起导航）时，服务端返回：
   ```json
   {
     "status": "needs_client_tool",
     "turnId": "turn_xxx",
     "toolCalls": [
       { "callId": "call_1", "name": "phone_set_alarm", "arguments": { "hour": 8, "minute": 30, "label": "见王总" } }
     ],
     "pendingMessages": "..."
   }
   ```
   *(注：`pendingMessages` 仅在服务端内存/Redis 中以 `turnId` 暂存 60 秒，**绝不把 System Prompt 下发给手机**，守住防逆向底线！)*
3. 手机端校验用户权限开关 → 执行 Android 原生插件 → 调用 `POST /api/chat/tool-result` 把执行结果回传给 `turnId` → 云端继续由 DeepSeek 生成最终口语回复 + 阿里云千问 3 固定阶段音色 WAV + 动作连招队列返回手机！

### 5.2 Android 原生能力插件规范（`MossPhoneBridgePlugin.java`）

新建 `mobile/android/app/src/main/java/ai/moss/companion/MossPhoneBridgePlugin.java` 并更新 `AndroidManifest.xml`：

| 工具名 | 权限分组 & 默认状态 | Android 原生实现机制 | DSH Go 级安全红线护栏 |
| :--- | :--- | :--- | :--- |
| **`phone_calendar_add`** | 日历与闹钟（默认 **开**） | 通过 `Intent(Intent.ACTION_INSERT)` 指向 `CalendarContract.Events.CONTENT_URI` 预填标题/时间/地点，或授权 `WRITE_CALENDAR` 后直写 | 优先拉起系统日历确认或返回明确日程回执，绝不静默删除已有日程 |
| **`phone_calendar_list`** | 日历与闹钟（默认 **开**） | 申请 `READ_CALENDAR` 读取未来 7 天日程摘要 | 只读标题与时间，不上传无关隐私字段 |
| **`phone_set_alarm`** | 日历与闹钟（默认 **开**） | `AlarmClock.ACTION_SET_ALARM` / `ACTION_SET_TIMER`（声明 `com.android.alarm.permission.SET_ALARM`） | 设置后系统立刻生效并回执确认 |
| **`phone_sms_read_digest`** | 短信智能哨兵（默认 **关**，需用户手动开启） | 申请 `READ_SMS`，本地 Java 层先过滤最近 24 小时短信 | **硬编码脱敏红线**：Java 层正则强制过滤掉包含`验证码/动态码/校验码/code/OTP/银行密码`的短信（整条丢弃绝不发往云端！），仅放行快递取件码、航班、高铁、账单提醒类摘要 |
| **`phone_sms_draft`** | 通讯快捷操作（默认 **开**） | `Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + number))` + `sms_body` | **只填草稿拉起系统短信页，永远由用户手动点发送** |
| **`phone_dial_draft`** | 通讯快捷操作（默认 **开**） | `Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + number))` | 只跳拨号盘不自动外呼 |
| **`phone_navigate`** | 出行与生态唤起（默认 **开**） | `Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + dest))`（支持高德/百度/系统地图） | 仅拉起导航目标页 |
| **`phone_device_status`** | 活体感知（默认 **开**） | `BatteryManager` 读取电量百分比、是否充电、网络类型 | 用于触发小生命“低电量融化求充电 / 深夜打哈欠催睡”等活体彩蛋 |

### 5.3 Android 原生语音识别兜底（`MossSpeechPlugin.java`）

解决国内安卓手机（华为/小米/OPPO/vivo）WebView 内置 `window.SpeechRecognition` 缺失或不可用问题：
- 新建 `MossSpeechPlugin.java`，基于 Android 原生 `android.speech.SpeechRecognizer`（及无系统服务时的音频录音上传回退通道）提供 `startListening()`、`stopListening()` 与 `onPartialResult` / `onFinalResult` 事件；
- `mobile/src/core/voiceEngine.ts` 自动检测运行环境：在 Capacitor Android 内优先走 `MossSpeechPlugin` 原生识别，Web 桌面浏览器继续走 Web Speech API，无缝兼容！

### 5.4 手机端权限精简配置（更新 `mobile/src/types.ts`）

将原有偏重 PC 的 `PermissionsConfig` 演进为手机优先的 `MobilePermissionsConfig`（保留向后兼容字段避免破坏旧存档）：
- **默认开启**：`micAccess`（语音收音）、`calendarAndAlarm`（日历与闹钟）、`webBrowserOverlay`（联网搜索与悬浮视窗）、`proactiveReminders`（主动提醒与活体状态感知）、`taskManagement`（待办与记忆）、`appIntents`（导航/拨号/短信草稿唤起）；
- **默认关闭（需主人手动授权）**：`smsDigestRead`（短信快递/航班摘要读取，带硬脱敏）、`htmlSelfEvolution`（允许小生命修改自身沙盒造型）、`pcCompanionBridge`（高级扩展：连接家里电脑端，默认隐藏折叠）。

---

## 6. HTML 自然语言自我改造沙盒与“写坏自动急救修复”闭环

实现用户最有参与感的终极共创玩法：**用自然语言指挥小生命用 HTML/CSS/SVG/Canvas 给自己加挂件、改皮肤、写小组件，且永远不会把 App 写瘫痪！**

### 6.1 隔离沙盒与版本快照机制（`mobile/src/core/sandboxStore.ts` + `mobile/src/components/AvatarSandboxLayer.tsx`）

1. **数据结构（本地 IndexedDB/localStorage 持久化，最多保留最近 10 个快照）**：
   ```ts
   export interface SandboxSnapshot {
     versionId: string;
     createdAt: number;
     prompt: string;          // 主人当时提的改造需求，例：“给我头上加个会旋转的赛博皇冠”
     mode: 'overlay_html' | 'custom_stage_html';
     htmlCode: string;        // 自包含 HTML/CSS/JS（运行在受限 iframe sandbox）
     healthy: boolean;
     lastError?: string | null;
   }
   ```
2. **双层安全护栏（绝对无法破坏主 App）**：
   - **静态安全扫描（服务端生成后即检）**：禁止 `fetch`、`XMLHttpRequest`、`WebSocket`、`localStorage`、`document.cookie`、`window.top`、`eval`、`Function(`、`import(`，严禁任何外链 `<script src>`；
   - **运行时强隔离**：渲染在 `<iframe sandbox="allow-scripts">`（**不给 `allow-same-origin`**）中，通过 `postMessage` 仅接收主 App 传入的 `{ mood, audioLevel, stageLevel, pokeCount }` 只读信号；
   - **崩溃看门狗**：注入 15 行内联错误探针脚本，捕获 `window.onerror`、`unhandledrejection` 与 2 秒心跳过期（防 `while(true)` 死循环）。
3. **“写坏了也能正儿八经拿回来修”趣味闭环**：
   - 一旦沙盒触发异常或心跳超时：
     1. 核心内核 **100ms 内自动熔断卸下坏沙盒**，App 主界面丝毫不受影响；
     2. 3D 小生命立刻切入 **“打绷带冒烟故障态”**（或自动回退到上一个健康版本），并把具体 `lastError` 存入故障记录，同时开口自嘲：*“哎呀糟糕，我把自己刚才加的皇冠代码写歪了（报错：xxx），主人你可以点一下回滚，或者直接让我正儿八经再修一版！”*
     3. 主人只需语音说 **“把刚才写坏的修好”**，前端自动把坏代码 + `lastError` 发给后端工具 `sandbox_repair_patch`，DeepSeek 读懂报错后自动生成修复版并热重载验证！

---

## 7. 推荐 4 路并行开发施工拆解（直接供主对话框派发多智能体）

为了最快、最高质量落地且**严格零文件冲突**，建议主对话框按以下 **2 个波次（4 路并行 → 总装打包验收）** 执行：

### 波次 1：4 路核心能力并行施工

| 路数 | 角色定位 | 独占修改文件范围（零冲突） | 核心交付物与自测标准 |
| :---: | :--- | :--- | :--- |
| **路 1** | **轻云端进化大脑 & 工具链工程师** | `server/evolution/speciesCatalog.mjs`（新）<br>`server/evolution/xpStore.mjs`（新）<br>`server/voice/qwen3Tts.mjs`<br>`server/harness/agentLoop.mjs`<br>`server/harness/toolRegistry.mjs`<br>`server/harness/sandboxValidator.mjs`（新）<br>`server/index.mjs` | 1. 5 阶段物种蓝图（含 5 档固定音色 `Bella/Momo/Mochi/Ethan/Moon` + 回退探测）<br>2. 成长 XP 记账与升级事件返回<br>3. `web_search_and_open`、`render_interactive_card`、Client-Tool 挂起与 `/api/chat/tool-result` 续跑<br>4. HTML 沙盒生成/安全扫描/崩溃修复工具<br>5. 单元测试跑通全 API 链路 |
| **路 2** | **5 阶段 3D 潮玩造型 & 海量动作工程师** | `mobile/src/components/stages/*`（新目录）<br>`mobile/src/core/evolutionTypes.ts`（新）<br>`mobile/src/core/evolutionChoreography.ts`（新）<br>`mobile/src/components/Moss3DStage.tsx` | 1. 拆分并实现 **Lv.1 萌芽小便便 → Lv.2 觉醒大便便 → Lv.3 长手脚便便 → Lv.4 潮酷小 Baby → Lv.5 酷拽完全体** 全 5 阶段 3D 模型（均带 360° 立体细节、接地阴影、微动张嘴）<br>2. 补齐 Lv.1~Lv.5 各阶段专属地面连贯动作（总动作库 ≥ 180 个）<br>3. 实现 3.5 秒全屏进化变身粒子演出 + 故障打绷带冒烟状态 |
| **路 3** | **Android 原生浮窗 & 手机能力桥工程师** | `mobile/android/app/src/main/java/ai/moss/companion/MossOverlayBrowserPlugin.java`（新）<br>`mobile/android/app/src/main/java/ai/moss/companion/MossPhoneBridgePlugin.java`（新）<br>`mobile/android/app/src/main/java/ai/moss/companion/MossSpeechPlugin.java`（新）<br>`mobile/android/app/src/main/java/ai/moss/companion/MainActivity.java`<br>`mobile/android/app/src/main/AndroidManifest.xml`<br>`mobile/src/core/nativeBridge.ts`（新） | 1. 原生叠层悬浮 WebView 浏览器（半屏/全屏/关闭/正文提取/陪看事件）<br>2. 日历、闹钟、短信硬脱敏摘要（绝不外传验证码）、短信草稿、拨号、地图导航、电量感知<br>3. Android 原生语音识别插件兜底<br>4. Web 浏览器环境自动优雅降级 Mock/提示 |
| **路 4** | **极简 UI + 浮窗卡片 + HTML 沙盒工程师** | `mobile/src/components/FloatingStageSheet.tsx`（新）<br>`mobile/src/components/EvolutionDrawer.tsx`（新）<br>`mobile/src/components/AvatarSandboxLayer.tsx`（新）<br>`mobile/src/core/sandboxStore.ts`（新）<br>`mobile/src/components/OnboardingFlow.tsx`<br>`mobile/src/components/SettingsSheet.tsx`<br>`mobile/vite.config.ts` | 1. 强制从 Lv.1 小便便孵化的极简引导页<br>2. 迷你左上胶囊 + 折叠「生命中枢抽屉」（进化图鉴、阶段试玩切换、沙盒版本回滚、手机权限）<br>3. 浮窗卡片 + 右下角「陪看小生命」一键总结交互<br>4. HTML 沙盒崩溃看门狗 + 一键回滚 + 对话自修接入<br>5. 生产打包关闭 `sourcemap` |

### 波次 2：总装集成、真机实测与 APK 封包（主控完成）

1. 在 `mobile/src/App.tsx`、`mobile/src/core/apiClient.ts`、`mobile/src/core/voiceEngine.ts` 完成四路总装联调；
2. 更新 `mobile/android/app/build.gradle` 版本号至 `versionCode 2` / `versionName "2.0"`；
3. 执行全栈 TypeScript 编译 (`pnpm build`) + `npx cap sync android` + Gradle 打包生成 **`release/Moss-v2.0.apk`**，并更新 `/download/Moss.apk` 指向最新 V2.0 安装包；
4. 重启本机服务并执行**端到端全链路实测**（验收清单见第 8 节）。

---

## 8. V2.0 验收清单（全部通过方可交付）

- [ ] **强制从零孵化**：新会话强制从 Lv.1「萌芽小便便」破壳开始，主界面极致清爽（左上迷你胶囊 + 全屏 3D 舞台 + 最多 2 行滚动字幕 + 底部三块，无右上角杂乱图标）。
- [ ] **五阶段无缝切换与声线锁死**：依次切换/预览 Lv.1 → Lv.2 → Lv.3 → Lv.4 → Lv.5，确认 5 套 3D 造型完整立体、360° 无穿帮、全部张嘴说话、千问 3 音色按阶段真实切换、升级触发粒子变身仪式。
- [ ] **分阶段海量连贯动作**：Lv.1 软胶弹跳/打滚/顶卡片、Lv.2 鼓腮/甩呆毛、Lv.3 举放大镜/记日历/坐地擦汗、Lv.4 大墨镜滑落/踢石子、Lv.5 84+ 全身连招全部丝滑无报错。
- [ ] **App 内悬浮浏览窗 + 角落陪看**：语音说*“帮我找今天 AI 圈热点新闻”* → 自动搜索并弹出浮窗展示网页/交互卡片 → 支持放大全屏、点击角落小头像让它总结当前页、关闭后无缝回到 3D 舞台。
- [ ] **手机原生能力 + DSH Go 级安全护栏**：语音说*“明天早上八点半设个闹钟去开会”*、*“帮我把后天下午两点见客户加进日历”* 正常触发 Client-Tool 协议闭环；短信读取单元测试确认**验证码短信 100% 在本地被拦截脱敏**；发短信仅拉起草稿不静默发送。
- [ ] **HTML 自我改造沙盒 + 写坏急救自修**：自然语言指令生成挂件 HTML 正常叠加显示；故意注入一段报错 JS 触发崩溃看门狗 → 主 App 零白屏、自动切入打绷带故障提示 → 支持一键回滚或语音指令自动修复上线。
- [ ] **安全与打包验收**：检查 `mobile/dist/` 不含任何 `.map` 文件、不含 API Key 与 System Prompt；`release/Moss-v2.0.apk` 构建成功且 `http://192.168.100.235:3456/download/Moss.apk` HTTP 200 可直下。
