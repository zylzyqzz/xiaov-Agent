# Moss Local UIAutomation PC Control & Safety Confirmation (`visionComputerUse.mjs`)

## 1. Overview & Architecture

`server/tools/visionComputerUse.mjs` provides structured, vision-free Windows desktop inspection and background UI control built **100% locally** on Windows `.NET UIAutomation` (`System.Windows.Automation` via `UIAutomationClient`, `UIAutomationTypes`, and `WindowsBase`).

### Core Guarantees
- **Zero Paid Vision APIs & Zero DashScope Usage**: Alibaba DashScope is strictly reserved for Qwen3-TTS voice synthesis. Desktop understanding and clicking use local Windows UIA trees exclusively.
- **Zero Mouse Stealing by Default**: `pc_click_element` invokes background UIA patterns first (`InvokePattern` → `SelectionItemPattern` → `TogglePattern` → `ExpandCollapsePattern`) without moving the cursor or stealing foreground focus. Guarded cursor fallback only runs if a control exposes no UIA pattern and immediately restores the previous mouse cursor position.
- **Sanitized PowerShell Runtime**: Matches `server/tools/computerUse.mjs` security hygiene (`shell: false`, stripped environment removing API keys, constant PowerShell scripts, JSON over UTF-8 stdin/stdout, per-monitor DPI awareness v2 via `SetThreadDpiAwarenessContext(-4)`).
- **Bounded BFS Traversal**: Uses `TreeWalker.ControlViewWalker` with breadth-first traversal, node budget, depth limit, and elapsed-time cap so complex Electron/Chromium/WeChat windows return in ~120–200ms without hanging.

---

## 2. Exported API (`server/tools/visionComputerUse.mjs`)

### 2.1 OpenAI / DeepSeek Function-Calling Tools (`UIA_COMPUTER_USE_TOOL_DEFS`)

| Tool Name | Purpose | Key Parameters |
|---|---|---|
| `pc_inspect_ui_tree` | Inspects the foreground window (or a background window matching `windowTitle`) and returns up to **40** visible interactive UI controls (`Button`, `Edit`, `TabItem`, `MenuItem`, `Hyperlink`, `CheckBox`, `RadioButton`, `ComboBox`, `ListItem`, `TreeItem`, `SplitButton`, `Slider`, `DataItem`). | `windowTitle?: string`, `controlType?: string`, `maxControls?: number` (default/max `40`) |
| `pc_click_element` | Finds a matching UI control by `name` and/or `automationId`, previews exact match & bounds in `dryRun: true`, or triggers it via background UIA patterns in live mode with automatic high-risk confirmation enforcement. | `name?: string`, `automationId?: string`, `controlType?: string`, `windowTitle?: string`, `dryRun?: boolean`, `confirmed?: boolean`, `allowCursorFallback?: boolean` |

#### `pc_inspect_ui_tree` Control Record Shape
```json
{
  "name": "置顶",
  "controlType": "Button",
  "automationId": "",
  "isPassword": false,
  "isEnabled": true,
  "clickable": true,
  "bounds": { "x": 2623, "y": 214, "width": 66, "height": 48 },
  "patterns": ["Invoke"]
}
```
When a control reports `IsPassword === true`:
- Its value is **never** read from UIA (`value: "[REDACTED]"`, `name: "[REDACTED_PASSWORD_FIELD]"`).
- It is marked `isPassword: true`, `clickable: false`, `redacted: true`, `patterns: []`.
- `redactedPasswordCount` is incremented in the response, and `pc_click_element` hard-denies any attempt to click it (`DENY_PASSWORD_FIELD`).

---

### 2.2 Pending High-Risk Confirmation Queue

Designed to drive real-time mobile UI **「批准 / 拒绝」** confirmation cards whenever Moss attempts a high-risk click:

| Export | Signature | Behavior |
|---|---|---|
| `createPendingConfirmation` | `({ tool, args, reason, summary })` | Enqueues a deferred tool call and returns `{ id, tool, args, reason, summary, createdAt, status: 'pending' }`. |
| `listPendingConfirmations` | `({ includeResolved = false } = {})` | Returns all active `'pending'` confirmations by default (or full history when `includeResolved: true`). |
| `resolvePendingConfirmation` | `(id, approved, permissions)` | If `approved === true`, marks `'approved'` and executes the deferred tool with `confirmed: true` (returning `{ ok, id, approved, status, confirmation, executionResult }`). If `approved === false`, marks `'rejected'` cleanly without executing. Rejects duplicate resolutions (`CONFIRMATION_ALREADY_RESOLVED`). |

---

### 2.3 Unified Executor & Safety Classifier

- `executeUiaComputerUseTool(name, args, permissions)`:
  1. Enforces `permissions.computerControl === true` (accepts either `profile.permissions` or full `profile`); otherwise returns `{ ok: false, denied: true, code: 'PERMISSION_DENIED' }`.
  2. Checks `getComputerUseState().emergencyStopped` from `./computerUse.mjs`; blocks live `pc_click_element` with `{ ok: false, code: 'EMERGENCY_STOPPED' }` while emergency stop is latched.
  3. Dispatches `pc_inspect_ui_tree` and `pc_click_element`.
- `assessClickSafety({ name, automationId, windowTitle, isPassword })`:
  - Returns `{ verdict: 'allow' | 'confirm' | 'deny', code, category, reason, matchedKeyword? }`.

---

## 3. Multi-Layer Safety & Confirmation Pipeline

1. **Permission Gate**: Requires `permissions.computerControl === true`.
2. **Emergency Stop Latch**: Shares live state with `pc_emergency_stop` via `getComputerUseState()` from `server/tools/computerUse.mjs`.
3. **Hard-Deny Controls (`verdict: 'deny'`, never allowed even with `confirmed: true`)**:
   - Password inputs (`IsPassword === true` → `DENY_PASSWORD_FIELD`, enforced at both Node and C# UIA runtime).
   - System-critical windows (`Registry Editor` / `regedit`, `Disk Management`, `Credential Manager` / `UAC` → `DENY_FORBIDDEN_WINDOW`).
4. **Two-Phase High-Risk Confirmation Gate (`verdict: 'confirm'`)**:
   - **Pre-flight check** on requested `name`/`automationId` AND **live UIA probe check** on the resolved element's actual UI label (prevents bypassing via an innocent `automationId` attached to a destructive button).
   - Protected categories & keywords:
     - **Payment (`CONFIRM_PAYMENT`)**: `支付`, `付款`, `转账`, `确认下单`, `立即下单`, `提交订单`, `确认购买`, `结算`, `汇款`, `Pay`, `Payment`, `Checkout`, `Purchase`, `Transfer`, `Wire`
     - **Destructive (`CONFIRM_DESTRUCTIVE`)**: `删除`, `清空`, `卸载`, `格式化`, `永久删除`, `恢复出厂`, `注销账号`, `Delete`, `Remove`, `Erase`, `Wipe`, `Format`, `Uninstall`, `Destroy`
     - **Power (`CONFIRM_POWER`)**: `关机`, `重启`, `注销`, `Shutdown`, `Restart`, `Reboot`
     - **Send/Submit (`CONFIRM_SEND`)**: `发送`, `发布`, `群发`, `Send`, `Submit`, `Publish`
   - When triggered in live mode without `confirmed: true`, `pc_click_element` automatically calls `createPendingConfirmation(...)` and returns `{ ok: false, requiresConfirmation: true, confirmation, safety }`.

---

## 4. Wiring Reference (Server & Mobile)

```js
import {
  UIA_COMPUTER_USE_TOOL_DEFS,
  executeUiaComputerUseTool,
  listPendingConfirmations,
  resolvePendingConfirmation,
} from './tools/visionComputerUse.mjs';

// 1. Register tools alongside COMPUTER_USE_TOOL_DEFS:
const ALL_PC_TOOLS = [...COMPUTER_USE_TOOL_DEFS, ...UIA_COMPUTER_USE_TOOL_DEFS];

// 2. Dispatch UIA tools:
if (name === 'pc_inspect_ui_tree' || name === 'pc_click_element') {
  return executeUiaComputerUseTool(name, args, profile.permissions);
}

// 3. Expose mobile confirmation endpoints:
// GET  /api/confirmations          -> { items: listPendingConfirmations() }
// POST /api/confirmations/:id      -> await resolvePendingConfirmation(id, body.approved, profile.permissions)
```

---

## 5. Live Windows Verification Results

Verified directly on the Windows host (`Node.js` + Windows PowerShell 5.1 + `.NET UIAutomation`):

| Test Case | Result | Observed Evidence |
|---|---|---|
| `node --check server/tools/visionComputerUse.mjs` | **PASS** | Exit code `0` |
| Permission gate (`computerControl: false`) | **PASS** | Rejected with `code: "PERMISSION_DENIED"`, `denied: true` |
| Live `pc_inspect_ui_tree` (foreground window) | **PASS** | Inspected live foreground `Weixin` (`微信`, `hwnd=13373470`), returned `16` interactive controls (`置顶`, `最小化`, `最大化`, `关闭`, `微信`, `通讯录`, `收藏`, etc.) with `Invoke` patterns & physical DPI bounds in `195ms` |
| Live `pc_inspect_ui_tree` (background `windowTitle: "T3"`) | **PASS** | Inspected background `T3 Code (Beta)` (`isForeground: false`) without stealing focus/mouse; returned `10` controls (`Minimize`, `Restore`, `Close`, `切换主侧边栏` [`Toggle`], `T3 Code 首页` [`Hyperlink`/`Invoke`]) in `125ms` |
| Live `pc_click_element` (`dryRun: true`) | **PASS** | Matched live button `置顶` (`Button`, `bounds: {2623, 214, 66, 48}`), `plannedMethod: "uia_invoke"`, `clicked: false`, `safety.code: "ALLOW_SAFE"` in `121ms` |
| High-risk confirmation queuing (`name: "确认支付"`) | **PASS** | Blocked live click with `requiresConfirmation: true`, `code: "CONFIRM_PAYMENT"`, queued `status: "pending"` record visible in `listPendingConfirmations()`, cleanly resolved to `status: "rejected"` on reject, and bypassed safety gate with `confirmed: true` on approve |
| Keyword & password classifier matrix | **PASS** | Flagged `确认支付`, `确认下单`, `立即付款`, `转账给张三`, `删除文件`, `清空回收站`, `卸载程序`, `立即关机`, `发送`, `Pay Now`, `Delete Account`, `Remove Item`, `Send Email`; allowed `Display Settings`; hard-denied `isPassword: true` (`DENY_PASSWORD_FIELD`) |
| Emergency stop integration (`pc_emergency_stop`) | **PASS** | Blocked live `pc_click_element` with `code: "EMERGENCY_STOPPED"` until `resetEmergencyStop()` |
