# DeepSeek Harness (`dsh`) Integration for Moss

This document summarizes what Moss absorbed from the official **DeepSeek Harness** (`dsh`) repository vendored under `vendor/deepseek-harness/` and how `server/harness/dshBridge.mjs` connects Moss to a live `dsh` runtime with zero-breakage fallback.

## 1. Vendored Upstream Snapshot

- **Repository:** `https://github.com/deepseek-ai/deepseek-harness.git` (shallow clone in `vendor/deepseek-harness/`)
- **Commit / Release:** `d87fa15e` — `@deepseek-ai/dsh-root` **`0.3.0-rc.3`**
- **Published npm CLI:** `@deepseek-ai/dsh@0.3.0-rc.3` (requires Node.js `^24.22.3 || >=26.13.1`, pnpm `11.28.5`)

## 2. Key Architecture Absorbed from `deepseek-harness`

### Cordis Plugin Architecture & Profiles
- Built on `@deepseek-ai/cordis` (**everything-is-a-plugin**).
- `dsh` (`apps/cli/src/bin.ts`) boots named profiles under `$DSH_HOME/profiles/<name>` by composing ordered plugin-bundle patch layers (`cordis.patch.yml`) plus optional `--patch` overlays:
  - `dsh web` (`@deepseek-ai/dsh-web-app`): Local-first Web UI + HTTP/WS host on `http://127.0.0.1:3080`.
  - `dsh headless` (`@deepseek-ai/dsh-headless`): One-shot CLI task runner with `--json` NDJSON event projection (`session`, `status`, `thinking`, `text`, `tool_call`, `tool_result`, `final`, `error`).
  - `dsh sdk` (`@deepseek-ai/dsh-sdk-app` + `@deepseek-ai/dsh-sdk-jsonrpc-server`): Stdio newline-delimited JSON-RPC 2.0 runtime (`initialize`, `session/query`, `session/prompt`, `session/wait`, `shutdown`).

### HTTP / WebSocket API & Token Auth
- **Host listener (`@deepseek-ai/dsh-host-webserver` + `@deepseek-ai/dsh-client-connection`):** Defaults to `127.0.0.1:3080` (wildcard binds like `0.0.0.0` are intentionally rejected).
- **Launch token exchange (`@deepseek-ai/dsh-host-authentication-token`):**
  - On startup, `dsh web` prints `dsh web: http://127.0.0.1:3080/?token=<LAUNCH_TOKEN>`.
  - API clients exchange the token via anonymous `GET /connect?token=<LAUNCH_TOKEN>&interactions=none`, receiving a `302` with a signed v2 `Set-Cookie` (`dsh-auth-<hash>=...`).
  - Unauthenticated requests to `/connect` return `401` with `dsh web authentication required...`, which Moss uses for exact service detection.
- **Typert API Gateway (`@deepseek-ai/dsh-api-gateway` + `@deepseek-ai/dsh-api-session-controller`):**
  - Unary Remote calls use `POST /api/<namespace>/<method>` with `Content-Type: application/json`, `Cookie`, and matching `Origin`:
    ```json
    {
      "type": "client-request",
      "rpcId": "moss-<uuid>",
      "method": "session/prompt",
      "payload": { "args": { "request": { ... } } }
    }
    ```
  - Session lifecycle methods used by Moss: `session/create`, `session/state`, `session/prompt`, `session/wait`, and `session/events`.
  - Bidirectional streams (follow/control) ride WebSocket `/api/remote.mux`.

### MCP Support (`@deepseek-ai/dsh-mcp-manager`)
- Mounted by default in both `web` and `sdk` profiles.
- Supports `stdio` and `streamable-http` MCP servers configured in `cordis.patch.yml` (or registered dynamically by plugins), with `${credential:REF}` secret expansion and live reconciliation without restarting the host.

### `DEEPSEEK_API_KEY` & Endpoint Protocol Difference
- DSH's `@deepseek-ai/dsh-llm-deepseek-api-key` plugin (`provider: deepseek-official`) resolves `apiKeyEnv: DEEPSEEK_API_KEY` per request via `ctx.credentials` (checking managed `$DSH_HOME/.credentials.yaml`, launch environment, `<cwd>/.env`, and `$DSH_HOME/.env`).
- **Important:** Moss's `server/.env` sets `DEEPSEEK_BASE_URL=https://api.deepseek.com/v1` for OpenAI Chat Completions, whereas DSH's `llm-deepseek` uses DeepSeek's **Anthropic Messages API** at `https://api.deepseek.com/anthropic` (appending `/v1/messages`). Always override `DEEPSEEK_BASE_URL=https://api.deepseek.com/anthropic` when launching `dsh` with `server/.env` (handled automatically by `getDshLaunchConfig()` and `dshBridge.mjs`).

## 3. Bridge Module (`server/harness/dshBridge.mjs`)

`server/harness/dshBridge.mjs` is a zero-dependency Node.js ES Module exporting:

| Export | Purpose |
|---|---|
| `getDshStatus()` | Checks installation (`dsh` on `PATH`, local `@deepseek-ai/dsh`, or `vendor/deepseek-harness/`), probes `http://127.0.0.1:3080/connect`, and returns `{ installed, running, endpoint, version, mode, authenticated, ... }`. |
| `runViaDsh({ userText, systemPrompt, history, profile })` | Routes a turn through a running authenticated `dsh web` instance via Typert HTTP RPC (`session/create` → `session/prompt` → `session/wait` → `session/events`), or opt-in `dsh headless --json` when `DSH_MODE=headless`. Always resolves cleanly to `{ usedDsh: true, text, toolTrace, sessionId, mode }` or `{ usedDsh: false, reason }` so `agentLoop.mjs` falls back to direct DeepSeek tool-calling seamlessly. |
| `getDshLaunchConfig()` | Returns structured launch arguments, sanitized environment mapping, and ready-to-run PowerShell / POSIX commands that load `DEEPSEEK_API_KEY` from `server/.env` with `DEEPSEEK_BASE_URL=https://api.deepseek.com/anthropic`. |

## 4. How to Start and Connect `dsh`

### Option A: Quick Start via `npx` (recommended)
In Windows PowerShell from the Moss root (`C:\Users\Administrator\.t3\projects\moss`):

```powershell
Get-Content "server\.env" | Where-Object { $_ -match '^DEEPSEEK_API_KEY=' } | ForEach-Object { $k,$v = $_ -split '=',2; [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), 'Process') }
$env:DEEPSEEK_BASE_URL = 'https://api.deepseek.com/anthropic'
npx -y @deepseek-ai/dsh web --no-open --host 127.0.0.1 --port 3080
```

### Option B: Build & Run from Vendored Source (`vendor/deepseek-harness`)

```powershell
pnpm --dir vendor\deepseek-harness install
pnpm --dir vendor\deepseek-harness run build
Get-Content "server\.env" | Where-Object { $_ -match '^DEEPSEEK_API_KEY=' } | ForEach-Object { $k,$v = $_ -split '=',2; [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), 'Process') }
$env:DEEPSEEK_BASE_URL = 'https://api.deepseek.com/anthropic'
pnpm --dir vendor\deepseek-harness dsh web --no-open --host 127.0.0.1 --port 3080
```

### Connect Moss to the Running `dsh web` Instance
1. Copy the launch token printed on startup (`dsh web: http://127.0.0.1:3080/?token=<TOKEN>`).
2. Add to `server/.env` (or export in the Moss server environment):
   ```dotenv
   DSH_ENDPOINT=http://127.0.0.1:3080
   DSH_TOKEN=<TOKEN>
   # Optional: DSH_AGENT_PRESET=chat   (defaults to DSH profile default)
   # Optional: DSH_MODE=headless       (enables one-shot CLI fallback)
   # Optional: DSH_BRIDGE_DISABLED=1   (forces direct DeepSeek loop)
   ```
3. Once set, `getDshStatus()` reports `running: true, mode: "web-rpc"` and `runViaDsh()` exchanges the token once via `GET /connect` and routes Moss turns over DSH's HTTP RPC gateway. If `dsh` is stopped or unauthenticated, `runViaDsh()` returns `{ usedDsh: false, reason }` and Moss continues operating via its built-in DeepSeek loop.
