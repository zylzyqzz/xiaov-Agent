# Moss 后端智能体化架构（Agent Harness + 开源生态融合指南）

## 一、为什么不能把逻辑全写在前端？
前端（手机 App）只应该负责**两件事**：
1. 丝滑播放角色**真实动画视频**（待机、倾听、说话、傲娇等状态无缝切流）；
2. 收音/播音与极简交互界面。

所有**智力、记忆、主动性、工具执行和 API 密钥**，全部放在**后端 Agent Harness**（`server/`）：

```text
[手机 App 前端]
   │ 语音 / 极简文字
   ▼
[Moss Agent Harness 后端 (server/)]
   ├── 1. 大脑推理与工具循环 (DeepSeek `deepseek-chat` 原生 Function Calling)
   │      ├── 长期记忆: server/data/MEMORY.md (借鉴 OpenClaw)
   │      ├── 任务状态: server/data/tasks.json & reminders.json
   │      ├── 内置工具: 查时间 / 建改查待办 / 设主动提醒 / 记长期记忆 / 联网查天气与网页
   │      └── 标准扩展口: MCP Server / OpenClaw Gateway 桥接
   ├── 2. 主动心跳引擎 (Heartbeat Loop + SSE 实时推送)
   │      └── 定时扫描到期提醒与项目状态 → 主动唤醒 DeepSeek 生成开场白 → 推送到手机开口说话
   └── 3. 语音合成层 (阿里云百炼 `qwen3-tts-flash`)
          └── 年轻活泼少年音色（Moon 月白 / Ethan 晨煦 / Vivian 十三 / Momo 茉兔）
```

## 二、如何直接“借鉴 · 模仿 · 融合” GitHub 成熟开源项目（不重造轮子）

1. **融合 `openclaw/openclaw`（MIT，最火的开源个人 Agent Harness）**
   - OpenClaw 已经做完了最苦最累的脏活：7×24 守护进程、Cron 主动心跳、Markdown 记忆、Browser Playwright 浏览器操控、文件与终端操作、以及上百个社区 Skills。
   - **最佳融合姿势**：保留 Moss 自己的**痞帅动画肉身 + 千问3语音嘴 + 手机极简舞台 App**，后端把 `server/harness/agentLoop.mjs` 的执行器通过 `OPENCLAW_GATEWAY_URL` 直接桥接到 OpenClaw Gateway——相当于给冷冰冰的 OpenClaw 套上了顶级动画灵魂！
2. **融合 MCP（Model Context Protocol）生态**
   - 接入 `@modelcontextprotocol/sdk`，任何开源 MCP Server（日历、飞书、钉钉、Notion、Playwright 浏览器、甚至公司 ERP 接口）只需写进配置 JSON，DeepSeek 就能自动发现并调用，零重复开发。
3. **融合 `Open-LLM-VTuber` 的实时打断语音链路**
   - 后续升级全双工语音时，可借鉴它的前端 Silero VAD 静音切分 + 实时音频流打断机制，进一步压低通话延迟。
