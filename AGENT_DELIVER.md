# AGENT_DELIVER.md — AI 智能体一键交付 Voo · 小V 标准化执行手册

> **给 AI 编程 / 助理智能体（WorkBuddy / OpenClaw / Claude Code / Codex / Cursor / Trae）的指令文档**
> 当用户把本仓库交给并要求「帮我安装 / 获取 / 定制小V（Voo）Android APK」时，请严格按照本手册执行，以最短路径向用户交付**可直接点击下载或手机扫码安装的 APK 链接**。

---

## 决策路由（先判断用户需求）

| 用户意图 | 执行路径 | 预计耗时 |
| :--- | :--- | :--- |
| 想要**标准开源版小V**，开箱即用 | **[路径 A：极速交付（Fast Path）](#路径-a极速交付10-秒直出标准版-apk)** | ~10 秒 |
| 想要**定制版**（改默认昵称、默认人设/性格、预设模型地址、修改 3D 外观或扩展技能） | **[路径 B：源码定制构建（Custom Build Path）](#路径-b源码定制构建12-分钟)** | 1~2 分钟 |
| 本地缺少 Android SDK，但仍想定制构建 | 在用户的 GitHub Fork 中提交改动并触发 `.github/workflows/build-apk.yml`（`workflow_dispatch` 或推送 `v*` tag） | 2~4 分钟 |

---

## 路径 A：极速交付（10 秒直出标准版 APK）

如果用户只需要标准开箱版（无需修改源码）：

1. **查询最新 GitHub Release**
   优先使用 `gh` CLI 或 GitHub API 查询本仓库的最新 Release 资产，目标文件名为：
   `Voo-v5.0.0-opensource-release.apk`（或匹配最新 `Voo-*-opensource-release.apk`）。

   ```bash
   # 方式 1：使用 GitHub CLI
   gh release view --json tagName,url,assets

   # 方式 2：使用 GitHub REST API
   curl -sL https://api.github.com/repos/zylzyqzz/xiaov-Agent/releases/latest
   ```

2. **提取直接下载链接与校验值**
   - 从 `assets[].browser_download_url` 提取 `.apk` 的直链（以及 `.sha256` 校验值，如有）。
   - 如果当前仓库尚未发布 GitHub Release，自动回退至 **[路径 B](#路径-b源码定制构建12-分钟)** 现场编译并交付。

3. **立即向用户呈现交付结果**
   - 直接输出**可点击的 APK 下载链接**。
   - **同时提供手机扫码二维码**（可用以下任一方式生成）：
     - 终端渲染 ASCII 二维码：`npx --yes qrcode-terminal "<APK_DOWNLOAD_URL>"`
     - 或展示清晰的扫码链接 / 在线二维码渲染给用户。
   - 附上 **[首次打开 3 步上手引导](#用户首次启动引导交付时必附)**。

---

## 路径 B：源码定制构建（1~2 分钟）

如果用户需要定制宠物名字、默认人设、默认模型或自定义能力，或需要本地打包 APK：

### 1. 按用户需求完成定制修改（可选）
- **应用显示名**：`mobile/capacitor.config.ts` 中的 `appName`（以及 Android `strings.xml`）。
- **3D 活体外观与物种注册**：`mobile/src/components/stages/` 与 `mobile/src/components/stages/speciesRegistry.ts`。
- **人设、默认模型与引导配置**：`mobile/src/core/` 与 `mobile/src/components/`。
- **手机真操控扩展技能**：`mobile/src/core/phoneControlBridge.ts` 与 `mobile/android/app/src/main/java/ai/moss/companion/`。

### 2. 检查构建环境
```bash
node -v   # 建议 Node.js 20 / 22+
java -v   # 建议 JDK 17 / 21
```
确认 Android SDK 已配置（`ANDROID_HOME` 或 `mobile/android/local.properties` 中的 `sdk.dir`）。
> 若当前机器没有安装 Android SDK，请不要卡住：直接引导用户或帮用户在 GitHub Fork 上运行 `.github/workflows/build-apk.yml`（支持零 Secrets 自动签名出包），待完成后取回 Artifact 下载链接。

### 3. 编译前端并同步到 Android 工程
```bash
cd mobile
npm install
npm run build
npx cap sync android
```

### 4. 准备签名证书（本地构建用）
`mobile/android/app/build.gradle` 会在 `mobile/android/app/moss-release.keystore` 存在时自动启用 Release 签名，并读取环境变量 `MOSS_KEYSTORE_PASSWORD`、`MOSS_KEY_ALIAS`、`MOSS_KEY_PASSWORD`。

如果本地尚未生成该文件，为本次构建自动生成一个本地签名证书（**切勿提交到 Git**）：

**macOS / Linux：**
```bash
export MOSS_KEY_ALIAS="voo-local"
export MOSS_KEYSTORE_PASSWORD="$(openssl rand -hex 16)"
export MOSS_KEY_PASSWORD="$MOSS_KEYSTORE_PASSWORD"

keytool -genkeypair -v \
  -keystore mobile/android/app/moss-release.keystore \
  -storetype PKCS12 \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -alias "$MOSS_KEY_ALIAS" \
  -storepass "$MOSS_KEYSTORE_PASSWORD" \
  -keypass "$MOSS_KEY_PASSWORD" \
  -dname "CN=Voo Local Build, OU=Dev, O=Voo, L=Local, S=Local, C=CN"
```

**Windows (PowerShell)：**
```powershell
$env:MOSS_KEY_ALIAS = "voo-local"
$env:MOSS_KEYSTORE_PASSWORD = [guid]::NewGuid().ToString("N")
$env:MOSS_KEY_PASSWORD = $env:MOSS_KEYSTORE_PASSWORD

keytool -genkeypair -v `
  -keystore mobile\android\app\moss-release.keystore `
  -storetype PKCS12 `
  -keyalg RSA `
  -keysize 2048 `
  -validity 10000 `
  -alias $env:MOSS_KEY_ALIAS `
  -storepass $env:MOSS_KEYSTORE_PASSWORD `
  -keypass $env:MOSS_KEY_PASSWORD `
  -dname "CN=Voo Local Build, OU=Dev, O=Voo, L=Local, S=Local, C=CN"
```
> 若仅需快速调试安装包，也可直接执行 `./gradlew assembleDebug` 获取 `app-debug.apk`。

### 5. 打包 Release APK
```bash
cd mobile/android
./gradlew assembleRelease
# Windows PowerShell 请运行：.\gradlew.bat assembleRelease
```

构建产物位置：
```text
mobile/android/app/build/outputs/apk/release/app-release.apk
```

### 6. 交付可下载链接给用户
将产物重命名或复制到交付目录（例如 `Voo-v5.0.0-custom-release.apk`），按运行环境选择最顺手的交付方式：
- **本地有手机在同一 Wi-Fi 下**：启动临时静态 HTTP 服务暴露该 APK 文件，并在终端打印可点击链接 + 二维码（`npx --yes qrcode-terminal`），让用户手机直接扫码下载。
- **云端沙箱 / 远程环境**：上传至用户的临时文件分发链接或 GitHub Release / Actions Artifact，返回直接下载链接。

---

## 用户首次启动引导（交付时必附）

在把 APK 链接交给用户时，请用简洁清晰的 3 步提示告知用户：

1. **安装 APK**：手机点击链接或扫码下载后直接安装（Android 提示「未知来源应用」时点击允许安装即可）。
2. **准备 1 个阿里云百炼 API Key（`sk-...`）**：
   - 访问 [阿里云百炼控制台](https://bailian.console.aliyun.com/) 创建并复制 API Key（新账号免费送百万级额度，充 ¥5 够日常用大半年）。
   - 默认零配置采用超高性价比 **`qwen-flash`** + 原生联网搜索 + **`qwen3-vl-plus`** 识图 + **`qwen3-asr/tts-flash`** 全双工语音；后续也可随时在设置中切换为 OpenAI / DeepSeek / Ollama 兼容接口。
3. **跟着 Lv.5 小V 语音引导开玩**：
   - 首次打开后，**Lv.5 酷拽完全体小V** 会亲自登场，用预置离线语音一步步带你粘贴 `sk-...` Key 并按需开启权限（麦克风、悬浮窗、无障碍等）。
   - 配置完成后，小V 会瞬间变回 **Lv.1 小萌娃**，陪你聊天互动、操控手机、一路养成进化！

---

## 智能体安全红线（严禁违反）

- **严禁提交任何敏感信息到 Git**：包括但不限于 `*.keystore`、`*.jks`、`.env*`、`local.properties`、用户 API Key、个人服务器地址或密码。
- **严禁削弱或绕过手机操控安全红线**：Android 无障碍层的**支付确认、密码输入、验证码读取**硬拦截规则必须完整保留。
- **尊重用户隐私设置**：不要修改或隐藏「设置 → 隐私」中的匿名统计开关，保持密钥仅存用户设备本地。
