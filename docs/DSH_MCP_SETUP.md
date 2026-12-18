# Moss Computer-Use MCP & DeepSeek Harness (`dsh`) Setup Guide

Moss exposes its Windows Computer-Use toolset (`server/tools/computerUse.mjs`) as a standard, zero-dependency **Model Context Protocol (MCP) JSON-RPC 2.0 stdio server** at:

```text
C:\Users\Administrator\.t3\projects\moss\server\mcp\computerUseMcp.mjs
```

This allows **DeepSeek Harness (`deepseek-harness` / `dsh`)**, **Claude Code**, **OpenClaw**, or any other MCP-compatible host to invoke Moss's desktop tools while enforcing Moss's live permission toggle (`permissions.computerControl`) and Freefall-style safety gate.

---

## 1. Exposed MCP Tools (`moss-computer-use`)

Server metadata returned on `initialize`:
- **Protocol Version:** `2024-11-05`
- **Server Info:** `{ "name": "moss-computer-use", "version": "1.0.0" }`
- **Transport:** stdio (newline-delimited JSON-RPC 2.0; also accepts `Content-Length` framing)

| Tool Name | Risk Tier | Description |
|---|---|---|
| `pc_list_windows` | Read-only | Enumerate visible Windows desktop windows (title, process, PID, bounds, foreground state) |
| `pc_open_target` | Allowlisted | Open allowlisted Windows apps (`notepad`, `calc`, `explorer`, `edge`, `chrome`, `vscode`, `desktop`, `downloads`, `documents`) or strict `https://` URLs (supports `dryRun`) |
| `pc_focus_and_type` | Guarded | Focus a window and type Unicode text or safe shortcuts with Freefall-style safety gate, UIA password-field block, `dryRun`, and `confirmed` high-risk gate |
| `pc_capture_screen` | Read-only | Capture primary or all-monitor screenshot to `server/data/last-screen.png` |
| `pc_emergency_stop` | Always allowed | Immediately trigger kill switch, abort active desktop operations, and lock further writes |

### Live Authorization Gate

On every `tools/call`, `computerUseMcp.mjs` reads `getProfile().permissions` from `server/harness/store.mjs` (`server/data/profile.json`):
- When `permissions.computerControl` is `false` (default), desktop tools return `isError: true` with `code: "PERMISSION_DENIED"`.
- `pc_emergency_stop` is **always allowed** regardless of toggle state.
- For local CLI/MCP testing without editing `profile.json`, set `MOSS_MCP_ALLOW_PC=true` in the MCP server `env`.

---

## 2. Launching DeepSeek Harness (`dsh`) with Auto-Token Capture

Use the bundled launcher script instead of manually copying `?token=...` into `server/.env`:

```powershell
node server\scripts\launch-dsh.mjs
```

What `server/scripts/launch-dsh.mjs` does automatically:
1. Reads `DEEPSEEK_API_KEY` from `server/.env`.
2. Overrides `DEEPSEEK_BASE_URL=https://api.deepseek.com/anthropic` (DSH speaks DeepSeek's Anthropic Messages API, whereas Moss's direct loop uses `https://api.deepseek.com/v1`).
3. Spawns `dsh web --no-open --host 127.0.0.1 --port 3080` using a built `vendor/deepseek-harness/apps/cli/lib/bin.js` if present, or falling back to `npx -y @deepseek-ai/dsh`.
4. Watches stdout for `?token=<TOKEN>` and atomically writes `server/data/dsh-runtime.json`:
   ```json
   {
     "endpoint": "http://127.0.0.1:3080",
     "token": "<LAUNCH_TOKEN>",
     "pid": 12345,
     "startedAt": "2026-12-16T16:00:00.000Z"
   }
   ```
   so `server/harness/dshBridge.mjs` can pick up the endpoint and token automatically.

You can pass custom host/port or extra `dsh` flags (such as a `--patch` MCP overlay):

```powershell
node server\scripts\launch-dsh.mjs --port 3080 --patch path\to\moss-mcp.patch.yml
```

---

## 3. Registering `moss-computer-use` in DeepSeek Harness (`deepseek-harness`)

### Option A (Recommended for `dsh web` and `dsh sdk`): Managed Server Row

Shipped `web` and `sdk` profiles mount `@deepseek-ai/dsh-mcp-manager` as `mcp-manager`. Add a `@deepseek-ai/dsh-mcp-manager/server` row to `~/.dsh/profiles/web/cordis.patch.yml` (or pass it via `--patch moss-mcp.patch.yml` to `launch-dsh.mjs`):

```yaml
- insert:
    - id: mcp-server-moss-computer-use
      name: '@deepseek-ai/dsh-mcp-manager/server'
      config:
        serverName: moss-computer-use
        transport: stdio
        command: node
        args:
          - C:\Users\Administrator\.t3\projects\moss\server\mcp\computerUseMcp.mjs
        cwd: C:\Users\Administrator\.t3\projects\moss
        # Optional: uncomment only if you want DSH to bypass server/data/profile.json toggle during local testing
        # env:
        #   MOSS_MCP_ALLOW_PC: 'true'
```

In DSH model sessions, tools register under the `moss-computer-use` namespace (e.g. `mcp__moss-computer-use__pc_list_windows`, `mcp__moss-computer-use__pc_open_target`, `mcp__moss-computer-use__pc_focus_and_type`, `mcp__moss-computer-use__pc_capture_screen`, `mcp__moss-computer-use__pc_emergency_stop`).

### Option B (Works with `dsh headless` or standalone profiles): Direct `dsh-mcp-client` Row

```yaml
- insert:
    - id: mcp-moss-computer-use
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: moss-computer-use
        transport: stdio
        command: node
        args:
          - C:\Users\Administrator\.t3\projects\moss\server\mcp\computerUseMcp.mjs
        cwd: C:\Users\Administrator\.t3\projects\moss
```

---

## 4. Registering `moss-computer-use` in Claude Code

### Project `.mcp.json` (or `~/.claude.json` under `mcpServers`)

```json
{
  "mcpServers": {
    "moss-computer-use": {
      "command": "node",
      "args": [
        "C:\\Users\\Administrator\\.t3\\projects\\moss\\server\\mcp\\computerUseMcp.mjs"
      ],
      "env": {
        "MOSS_MCP_ALLOW_PC": "false"
      }
    }
  }
}
```

### Or via Claude Code CLI

```powershell
claude mcp add moss-computer-use -- node C:\Users\Administrator\.t3\projects\moss\server\mcp\computerUseMcp.mjs
```

> Set `MOSS_MCP_ALLOW_PC` to `"true"` only for local testing; leave unset or `"false"` in production so the Moss app's `permissions.computerControl` switch stays authoritative.

---

## 5. Registering `moss-computer-use` in OpenClaw

Add `moss-computer-use` under `mcpServers` in your OpenClaw configuration (`~/.openclaw/openclaw.json` or workspace MCP config):

```json
{
  "mcpServers": {
    "moss-computer-use": {
      "transport": "stdio",
      "command": "node",
      "args": [
        "C:\\Users\\Administrator\\.t3\\projects\\moss\\server\\mcp\\computerUseMcp.mjs"
      ],
      "cwd": "C:\\Users\\Administrator\\.t3\\projects\\moss",
      "env": {
        "MOSS_MCP_ALLOW_PC": "false"
      }
    }
  }
}
```

---

## 6. Local Verification (Live Stdio Smoke Test)

Verify syntax and pipe real JSON-RPC 2.0 `initialize`, `notifications/initialized`, `tools/list`, and `tools/call` (`pc_list_windows`) directly into the server from PowerShell:

```powershell
node --check server\mcp\computerUseMcp.mjs
node --check server\scripts\launch-dsh.mjs

$env:MOSS_MCP_ALLOW_PC = 'true'
@(
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"verify","version":"1.0.0"}}}'
  '{"jsonrpc":"2.0","method":"notifications/initialized"}'
  '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
  '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"pc_list_windows","arguments":{"limit":5}}}'
) -join "`n" | node server\mcp\computerUseMcp.mjs
```

Expected output: 3 newline-delimited JSON-RPC responses (`id: 1` with `serverInfo.name = "moss-computer-use"`, `id: 2` listing all 5 tools, and `id: 3` with `isError: false` and live desktop windows).
