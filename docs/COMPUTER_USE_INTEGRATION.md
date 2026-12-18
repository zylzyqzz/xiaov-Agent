# Moss Windows Computer-Use Integration (`Opensky` + `Freefall`)

## 1. Upstream Repositories Inspected

| Repo | Local Vendor Path | Key Patterns Absorbed |
|---|---|---|
| [`saadkamal/opensky`](https://github.com/saadkamal/opensky) | `vendor/opensky/` *(shallow partial clone excluding large `docs/demo/` & `docs/wallpapers/` media)* | Sanitized PowerShell helper (`shell: false`, minimal clean env stripping API keys, JSON over stdin, UTF-8 stdout), allowlisted Windows app launcher with realpath verification (`app/windows-apps.js`, `app/headless/open.js`), per-monitor DPI awareness v2 (`SetThreadDpiAwarenessContext(-4)`), active-window verification & UIA password-field exclusion (`app/controls/windows.js`), `AbortController`-based action cancellation (`app/controls/guard.js`). |
| [`walidboulanouar/freefall`](https://github.com/walidboulanouar/freefall) | `vendor/freefall/` *(full shallow clone `--depth 1`)* | Multi-layer safety gate (`src/freefall/safety/gate.py`), Windows destructive command blocklist + `cmd.exe` caret-escape (`^`) and Unix shell obfuscation normalization, multilingual payment/credential/delete risk heuristics (`src/freefall/decide/local.py`), safe vs. confirm shortcut classification (`Alt+F4`, `Ctrl+W`, `Shift+Delete`, `Win+R/L`, `Ctrl+Enter`), strict URL validation (`src/freefall/open_links.py`), Win32 `SendInput` Unicode typing with event tagging (`src/freefall/act/windows.py`), `KillSwitch` emergency stop (`src/freefall/safety/killswitch.py`), and MCP tool design (`src/freefall/mcp/__init__.py`). |

---

## 2. Moss Module: `server/tools/computerUse.mjs`

Pure Node.js ES Module using Windows PowerShell + .NET Win32 P/Invoke & UIAutomation — **zero native C++ addons or compilation steps required**.

### Exported Tools (`COMPUTER_USE_TOOL_DEFS`)

| Tool Name | Mode | Description |
|---|---|---|
| `pc_list_windows` | Read-only | Enumerates visible, non-cloaked (`DWMWA_CLOAKED`), non-tool Windows desktop windows with `hwnd`, `pid`, `processName`, UTF-8 `title`, `isForeground`, `isMinimized`, and physical pixel `bounds`. |
| `pc_open_target` | Controlled launch | Opens allowlisted safe apps (`notepad`, `calc`, `explorer`, `mspaint`, `snippingtool`, `edge`, `chrome`, `vscode`, `desktop`, `downloads`, `documents`, plus Chinese aliases) via realpath-checked executables (`shell: false`), or strictly validated `https://` URLs. Explicitly blocks shells (`cmd`, `powershell`, `regedit`, `diskpart`, etc.) and non-HTTPS schemes (`file://`, `javascript:`). Supports `dryRun: true`. |
| `pc_focus_and_type` | Guarded input | Focuses a matching window (`AttachThreadInput` + `SetForegroundWindow`), verifies focus & checks UIAutomation `FocusedElement.Current.IsPassword`, then types Unicode text via Win32 `SendInput` (`KEYEVENTF_UNICODE`, tagged `0x4D4F5353`) and/or sends allowlisted shortcuts. Supports `dryRun: true` and `confirmed: true`. |
| `pc_capture_screen` | Read-only capture | Enables per-monitor DPI awareness v2 (`SetProcessDpiAwarenessContext(-4)`) and saves a full-resolution PNG screenshot to `server/data/last-screen.png`. |
| `pc_emergency_stop` | Kill switch (always available) | Immediately aborts all active `AbortController`s, kills running PowerShell helper child processes, and latches `emergencyStopped = true` to block subsequent mutating actions until explicitly reset via `resetEmergencyStop()`. |

### Multi-Layer Safety Architecture (`executeComputerUseTool`)

1. **Permission Gate**: All desktop tools (except `pc_emergency_stop`) require `permissions.computerControl === true` (accepts either `profile.permissions` or full `profile`).
2. **Emergency Stop Latch**: Once `pc_emergency_stop` fires, mutating tools (`pc_open_target`, `pc_focus_and_type`) refuse with `code: 'EMERGENCY_STOPPED'`.
3. **Hard-Deny Blocklist (`verdict: 'deny'`)**: Always rejected (even with `confirmed: true`):
   - Destructive Windows commands (`del`, `rd`/`rmdir`, `diskpart`, `format <drive>:`, `shutdown`, `taskkill`, `bcdedit`, `reg delete`, `sc delete`, `vssadmin delete`, `Remove-Item`, `Clear-Disk`, `Invoke-Expression`/`iex`, `powershell -EncodedCommand`, `Set-MpPreference -Disable...`), including `cmd.exe` caret-obfuscated variants like `d^el`.
   - Destructive Unix/remote-pipe commands (`rm -rf`, `sudo`, `mkfs`, `dd if=`, `curl ... | sh/pwsh/python`, `DROP TABLE`).
   - Typing into forbidden high-risk system/terminal windows (`cmd.exe`, `PowerShell`, `Registry Editor`, `Disk Management`, `Credential Manager`).
4. **Confirmation Guard (`verdict: 'confirm'`)**: Requires `confirmed: true` in live mode (previewed safely when `dryRun: true`):
   - Payment / transfer / purchase keywords (`pay`, `checkout`, `transfer`, `支付`, `付款`, `转账`, `下单`, etc.).
   - Credentials / secrets (`password`, `private key`, `seed phrase`, `密码`, `私钥`, `助记词`).
   - Risky shortcuts (`Alt+F4`, `Ctrl+W`, `Ctrl+Q`, `Shift+Delete`, `Win+R`, `Win+L`, `Ctrl+Enter`, `Alt+S`, `Enter`) and multiline text containing line breaks.
5. **Runtime UIA Password Guard**: Live `pc_focus_and_type` checks `AutomationElement.FocusedElement.Current.IsPassword` right before `SendInput` and aborts if focus is inside a password field.

---

## 3. Wiring into Moss Harness (`server/harness/toolRegistry.mjs`)

```js
import { COMPUTER_USE_TOOL_DEFS, executeComputerUseTool } from '../tools/computerUse.mjs';

// 1. Append to TOOL_DEFINITIONS:
export const TOOL_DEFINITIONS = [
  ...EXISTING_TOOL_DEFINITIONS,
  ...COMPUTER_USE_TOOL_DEFS,
];

// 2. Dispatch in executeTool(name, args, profile):
if (name.startsWith('pc_')) {
  return executeComputerUseTool(name, args, profile.permissions);
}
```

Ensure `profile.permissions.computerControl` defaults to `false` (opt-in) in `server/harness/store.mjs`.

---

## 4. Live Windows Verification Results

Verified on Windows host (`Node.js v26.13.1`):

- `node --check server/tools/computerUse.mjs` -> **Exit 0 (PASS)**
- **Permission gate (`computerControl: false`)**: Rejected cleanly with `code: "PERMISSION_DENIED"`.
- **`pc_list_windows`**: Returned 4 live visible desktop windows (`Weixin` / `微信`, `T3 Code (Beta)`, `quark`, `WXWork`) with UTF-8 titles and physical DPI bounds (`actionBadge: "已读取 4 个桌面窗口"`).
- **`pc_focus_and_type` (`dryRun: true`)**: Matched live foreground window `Weixin` (`hwnd=13373470`), cleared safety gate (`ALLOW_SAFE`), returned exact `plannedActions` with `injected: false`.
- **Safety blocklist & confirmation guard**:
  - Blocked `cmd /c del /f /s /q C:\temp`, caret-obfuscated `d^el important.txt`, and `rm -rf /` (`verdict: "deny"`).
  - Flagged `确认支付 888 元给对方` (`CONFIRM_PAYMENT`) and `Alt+F4` (`CONFIRM_RISKY_SHORTCUT`) with `requiresConfirmation: true`.
  - Blocked `pc_open_target` on `powershell` (`DENY_UNSAFE_APP`) and `file:///C:/Windows/win.ini` (`DENY_SCHEME`), while passing `notepad` and `https://github.com/saadkamal/opensky` in `dryRun`.
- **`pc_capture_screen`**: Captured `3840×2160` full-DPI PNG (`2,054,644 bytes`) to `server/data/last-screen.png`.
- **`pc_emergency_stop`**: Succeeded regardless of permission flag and locked subsequent `pc_open_target` calls with `code: "EMERGENCY_STOPPED"`.
