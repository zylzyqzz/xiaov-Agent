import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { executeComputerUseTool, getComputerUseState } from './computerUse.mjs';

/**
 * Moss Windows Local UIAutomation (UIA) Vision-Free PC Control & Safety Confirmation Module
 *
 * 100% local Windows .NET UIAutomation (`System.Windows.Automation`:
 * `UIAutomationClient` + `UIAutomationTypes` + `WindowsBase`) — zero paid vision APIs,
 * zero Alibaba DashScope calls, and zero mouse stealing when UIA patterns are available.
 *
 * Conventions aligned with `server/tools/computerUse.mjs`:
 * - Sanitized PowerShell child helper (`shell: false`, minimal clean env stripping API keys,
 *   JSON over stdin, UTF-8 stdout, per-monitor DPI awareness v2).
 * - Multi-layer Freefall-style safety gate: hard-deny password fields & forbidden system
 *   windows, automatic high-risk confirmation queue for payment/delete/send/format/transfer/
 *   shutdown actions, and live emergency-stop & `permissions.computerControl` enforcement.
 */

const POWERSHELL_EXE = path.win32.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
);

const MAX_UI_CONTROLS = 40;
const MAX_CONFIRMATION_HISTORY = 100;

// ---------------------------------------------------------------------------
// Pending High-Risk Confirmation Queue (for Mobile UI 「批准 / 拒绝」 Cards)
// ---------------------------------------------------------------------------

/** @type {Map<string, object>} */
const confirmationStore = new Map();

function cloneArgs(args) {
  try {
    return JSON.parse(JSON.stringify(args || {}));
  } catch {
    return { ...(args || {}) };
  }
}

function pruneConfirmationStore() {
  if (confirmationStore.size <= MAX_CONFIRMATION_HISTORY) return;
  for (const [id, entry] of confirmationStore.entries()) {
    if (confirmationStore.size <= MAX_CONFIRMATION_HISTORY) break;
    if (entry.status !== 'pending') {
      confirmationStore.delete(id);
    }
  }
}

/**
 * Enqueue a high-risk operation for explicit user approval in the mobile UI.
 *
 * @param {object} input
 * @param {string} input.tool - Tool name to execute once approved
 * @param {object} [input.args={}] - Tool arguments (executed with `confirmed: true` upon approval)
 * @param {string} [input.reason=''] - Human-readable safety risk explanation
 * @param {string} [input.summary=''] - Concise summary shown on the mobile approval card
 */
export function createPendingConfirmation({ tool, args = {}, reason = '', summary = '' } = {}) {
  const id = `cfm_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const record = {
    id,
    tool: String(tool || '').trim(),
    args: cloneArgs(args),
    reason: String(reason || '高风险桌面操作需要主人确认。').trim(),
    summary: String(summary || `执行 ${tool || '桌面操作'}`).trim(),
    createdAt: new Date().toISOString(),
    status: 'pending',
  };
  confirmationStore.set(id, record);
  pruneConfirmationStore();
  return { ...record, args: cloneArgs(record.args) };
}

/**
 * List queued confirmations. By default returns only active `status === 'pending'` items
 * so the mobile UI renders live approval cards; pass `{ includeResolved: true }` for audit history.
 *
 * @param {object} [options]
 * @param {boolean} [options.includeResolved=false]
 */
export function listPendingConfirmations({ includeResolved = false } = {}) {
  const items = [];
  for (const entry of confirmationStore.values()) {
    if (includeResolved || entry.status === 'pending') {
      items.push({ ...entry, args: cloneArgs(entry.args) });
    }
  }
  return items;
}

/**
 * Resolve a queued high-risk confirmation (`approved: true` executes deferred tool with
 * `confirmed: true`; `approved: false` marks it rejected without executing).
 *
 * @param {string} id - Confirmation ID from `createPendingConfirmation`
 * @param {boolean} approved - Whether the user approved the action
 * @param {object} [permissions={}] - Either `profile.permissions` or full `profile`
 */
export async function resolvePendingConfirmation(id, approved, permissions = {}) {
  const key = String(id || '').trim();
  const entry = confirmationStore.get(key);
  if (!entry) {
    return {
      ok: false,
      code: 'CONFIRMATION_NOT_FOUND',
      error: `未找到待确认记录 (ID: ${key || '空'})。`,
      actionBadge: '确认记录不存在',
    };
  }

  if (entry.status !== 'pending') {
    return {
      ok: false,
      code: 'CONFIRMATION_ALREADY_RESOLVED',
      status: entry.status,
      confirmation: { ...entry, args: cloneArgs(entry.args) },
      error: `该确认请求已处理（当前状态：${entry.status}），不可重复执行。`,
      actionBadge: '确认请求已处理',
    };
  }

  const resolvedAt = new Date().toISOString();

  if (!approved) {
    entry.status = 'rejected';
    entry.resolvedAt = resolvedAt;
    return {
      ok: true,
      id: entry.id,
      approved: false,
      status: 'rejected',
      confirmation: { ...entry, args: cloneArgs(entry.args) },
      actionBadge: '主人已拒绝高风险操作',
    };
  }

  entry.status = 'approved';
  entry.resolvedAt = resolvedAt;

  const execArgs = { ...cloneArgs(entry.args), confirmed: true };
  let executionResult;
  if (entry.tool === 'pc_click_element' || entry.tool === 'pc_inspect_ui_tree') {
    executionResult = await executeUiaComputerUseTool(entry.tool, execArgs, permissions);
  } else {
    executionResult = await executeComputerUseTool(entry.tool, execArgs, permissions);
  }

  entry.executionResult = executionResult;

  return {
    ok: Boolean(executionResult?.ok),
    id: entry.id,
    approved: true,
    status: 'approved',
    confirmation: { ...entry, args: cloneArgs(entry.args) },
    executionResult,
    actionBadge: executionResult?.actionBadge || (executionResult?.ok ? '已批准并执行操作' : '已批准但执行失败'),
  };
}

// ---------------------------------------------------------------------------
// Freefall-Style UIA Safety Classifier
// ---------------------------------------------------------------------------

const INVISIBLE_RE = /[\u00ad\u034f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

function normalizeLabel(text) {
  return String(text || '').replace(INVISIBLE_RE, '').trim();
}

// Layer 1: Hard-deny system-critical windows (never allowed to auto-click even with confirmed: true)
const FORBIDDEN_CLICK_WINDOW_PATTERNS = [
  { label: '注册表编辑器 (Registry Editor)', re: /\b(?:regedit|registry editor)\b|注册表编辑器/i },
  { label: '磁盘管理 (Disk Management)', re: /\bdisk management\b|磁盘管理/i },
  { label: '凭据管理器 / UAC 安全提示', re: /\b(?:credential manager|user account control)\b|凭据管理器|用户帐户控制/i },
];

// Layer 2: High-risk element labels requiring explicit confirmation unless confirmed: true
const HIGH_RISK_CLICK_PATTERNS = [
  {
    category: 'payment',
    code: 'CONFIRM_PAYMENT',
    label: '支付/付款/转账/下单',
    re: /支付|付款|转账|轉帳|确认下单|立即下单|提交订单|确认购买|立即购买|结算|汇款|\b(?:pay(?:ment|s|ing)?|checkout|purchas(?:e|ing)|transfer(?:s|ring)?|wire|place\s+order|confirm\s+order)\b/i,
  },
  {
    category: 'destructive',
    code: 'CONFIRM_DESTRUCTIVE',
    label: '删除/清空/卸载/格式化',
    re: /删除|刪除|清空|卸载|卸載|格式化|永久删除|恢复出厂|销毁|注销账号|\b(?:delete|remove|erase|wipe|format|uninstall|destroy|factory\s+reset|empty\s+trash)\b/i,
  },
  {
    category: 'power',
    code: 'CONFIRM_POWER',
    label: '关机/重启/注销系统',
    re: /关机|關機|重启|重啟|注销|休眠|\b(?:shutdown|shut\s+down|power\s+off|restart|reboot|sign\s+out|log\s+off)\b/i,
  },
  {
    category: 'send',
    code: 'CONFIRM_SEND',
    label: '发送消息/邮件/对外提交',
    re: /发送|發送|立即发送|确认发送|发布|群发|\b(?:send|submit|publish|broadcast|post\s+now)\b/i,
  },
];

export function assessClickSafety({ name = '', automationId = '', windowTitle = '', isPassword = false } = {}) {
  if (isPassword) {
    return {
      verdict: 'deny',
      code: 'DENY_PASSWORD_FIELD',
      category: 'password',
      reason: '安全拦截：目标控件是密码输入框（IsPassword=true），禁止点击或读取内容。',
    };
  }

  const normWindow = normalizeLabel(windowTitle);
  if (normWindow) {
    for (const rule of FORBIDDEN_CLICK_WINDOW_PATTERNS) {
      if (rule.re.test(normWindow)) {
        return {
          verdict: 'deny',
          code: 'DENY_FORBIDDEN_WINDOW',
          category: 'forbidden_window',
          reason: `安全拦截：禁止对高危系统窗口「${rule.label}」执行自动点击操作。`,
        };
      }
    }
  }

  const combined = `${normalizeLabel(name)} ${normalizeLabel(automationId)}`.trim();
  for (const rule of HIGH_RISK_CLICK_PATTERNS) {
    const match = combined.match(rule.re);
    if (match) {
      return {
        verdict: 'confirm',
        code: rule.code,
        category: rule.category,
        matchedKeyword: match[0],
        reason: `高风险按钮需二次确认：检测到「${rule.label}」关键字（匹配「${match[0]}」）。`,
      };
    }
  }

  return {
    verdict: 'allow',
    code: 'ALLOW_SAFE',
    category: 'safe',
    reason: '已通过 UIA 安全门禁检查。',
  };
}

// ---------------------------------------------------------------------------
// Sanitized PowerShell Helper (identical security pattern to `computerUse.mjs`)
// ---------------------------------------------------------------------------

function buildCleanWindowsEnv() {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const psDir = path.win32.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0');
  return {
    SystemRoot: sysRoot,
    WINDIR: sysRoot,
    TEMP: process.env.TEMP || os.tmpdir(),
    TMP: process.env.TMP || os.tmpdir(),
    USERPROFILE: process.env.USERPROFILE || os.homedir(),
    APPDATA: process.env.APPDATA || '',
    LOCALAPPDATA: process.env.LOCALAPPDATA || '',
    ProgramData: process.env.ProgramData || 'C:\\ProgramData',
    ProgramFiles: process.env.ProgramFiles || 'C:\\Program Files',
    ComSpec: path.win32.join(sysRoot, 'System32', 'cmd.exe'),
    PATH: [path.win32.join(sysRoot, 'System32'), sysRoot, psDir].join(';'),
    PSModulePath: path.win32.join(psDir, 'Modules'),
  };
}

function runPowerShellJson(script, payload = {}, { timeoutMs = 15000 } = {}) {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('Windows UIAutomation 工具仅支持在 Windows 宿主机运行。'));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    let child = null;

    const cleanup = () => {
      clearTimeout(timer);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (child && child.exitCode === null) {
        try {
          child.kill();
        } catch {}
      }
      reject(err);
    };

    const succeed = (data) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(data);
    };

    const timer = setTimeout(() => {
      fail(new Error(`Windows UIAutomation 辅助进程执行超时 (${timeoutMs}ms)`));
    }, timeoutMs);

    try {
      child = spawn(
        POWERSHELL_EXE,
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
        {
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: buildCleanWindowsEnv(),
        }
      );

      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
      child.once('error', (err) => fail(err));
      child.once('close', (code) => {
        if (settled) return;
        const trimmed = stdout.trim();
        if (code !== 0) {
          return fail(new Error(stderr.trim() || trimmed || `PowerShell 退出码 ${code}`));
        }
        if (!trimmed) return succeed({});
        const lines = trimmed.split(/\r?\n/).filter(Boolean);
        for (let i = lines.length - 1; i >= 0; i--) {
          try {
            return succeed(JSON.parse(lines[i]));
          } catch {}
        }
        try {
          return succeed(JSON.parse(trimmed));
        } catch (parseErr) {
          return fail(new Error(`无法解析 UIAutomation 输出: ${parseErr.message}`));
        }
      });

      child.stdin.write(JSON.stringify(payload) + '\n', 'utf8');
      child.stdin.end();
    } catch (err) {
      fail(err);
    }
  });
}

// ---------------------------------------------------------------------------
// PowerShell + .NET UIAutomation Scripts (constant strings, data via stdin)
// ---------------------------------------------------------------------------

const PS_UIA_PREAMBLE = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$reqLine = [Console]::In.ReadLine()
$req = if ($reqLine) { ConvertFrom-Json -InputObject $reqLine } else { @{} }

$wpf = [IO.Path]::Combine([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory(), 'WPF')
$uiaRefs = @()
foreach ($lib in 'WindowsBase', 'UIAutomationTypes', 'UIAutomationClient') {
  $dll = [IO.Path]::Combine($wpf, $lib + '.dll')
  if (Test-Path $dll) {
    [void][Reflection.Assembly]::LoadFrom($dll)
    $uiaRefs += $dll
  }
}
`;

const PS_INSPECT_UI_TREE =
  PS_UIA_PREAMBLE +
  String.raw`
Add-Type -ReferencedAssemblies $uiaRefs -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows;
using System.Windows.Automation;

public sealed class MossWinRef {
  public long hwnd;
  public int pid;
  public string processName;
  public string title;
  public bool isForeground;
  public int x, y, width, height;
}

public sealed class MossUiControl {
  public string name;
  public string controlType;
  public string automationId;
  public bool isPassword;
  public bool isEnabled;
  public bool clickable;
  public bool redacted;
  public string value;
  public List<string> patterns;
  public int x, y, width, height;
}

public sealed class MossInspectResult {
  public bool ok;
  public string error;
  public MossWinRef window;
  public List<MossUiControl> controls;
  public int visitedNodes;
  public int redactedPasswordCount;
  public bool truncated;
  public long elapsedMs;
}

public static class MossUiaInspector {
  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [StructLayout(LayoutKind.Sequential)]
  struct RECT { public int Left, Top, Right, Bottom; }

  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextLengthW(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr hWnd, StringBuilder sb, int maxCount);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out int pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int pvAttr, int cbAttr);

  const int GWL_EXSTYLE = -20;
  const int WS_EX_TOOLWINDOW = 0x00000080;
  const int DWMWA_CLOAKED = 14;

  static readonly HashSet<string> InteractiveTypes = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "Button", "Edit", "TabItem", "MenuItem", "Hyperlink",
    "CheckBox", "RadioButton", "ComboBox", "ListItem", "TreeItem",
    "SplitButton", "Slider", "DataItem"
  };

  static MossWinRef BuildWinRef(IntPtr hwnd, IntPtr fg) {
    int len = GetWindowTextLengthW(hwnd);
    string title = "";
    if (len > 0) {
      var sb = new StringBuilder(len + 1);
      GetWindowTextW(hwnd, sb, sb.Capacity);
      title = sb.ToString().Trim();
    }
    int pid = 0;
    GetWindowThreadProcessId(hwnd, out pid);
    string procName = "unknown";
    try {
      using (var p = Process.GetProcessById(pid)) { procName = p.ProcessName; }
    } catch {}
    RECT r;
    GetWindowRect(hwnd, out r);
    return new MossWinRef {
      hwnd = hwnd.ToInt64(),
      pid = pid,
      processName = procName,
      title = title,
      isForeground = hwnd == fg,
      x = r.Left,
      y = r.Top,
      width = Math.Max(0, r.Right - r.Left),
      height = Math.Max(0, r.Bottom - r.Top)
    };
  }

  static MossWinRef ResolveTargetWindow(string windowTitle) {
    var fg = GetForegroundWindow();
    string needle = (windowTitle ?? "").Trim().ToLowerInvariant();
    var candidates = new List<MossWinRef>();

    EnumWindows((hwnd, lParam) => {
      if (!IsWindowVisible(hwnd)) return true;
      int exStyle = GetWindowLong(hwnd, GWL_EXSTYLE);
      if ((exStyle & WS_EX_TOOLWINDOW) != 0) return true;
      int cloaked = 0;
      try {
        if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0) return true;
      } catch {}
      int len = GetWindowTextLengthW(hwnd);
      if (len <= 0) return true;
      var info = BuildWinRef(hwnd, fg);
      if (string.IsNullOrEmpty(info.title)) return true;
      candidates.Add(info);
      return true;
    }, IntPtr.Zero);

    if (string.IsNullOrEmpty(needle)) {
      foreach (var w in candidates) {
        if (w.isForeground) return w;
      }
      if (fg != IntPtr.Zero && IsWindowVisible(fg)) {
        var fgRef = BuildWinRef(fg, fg);
        if (!string.IsNullOrEmpty(fgRef.title)) return fgRef;
      }
      return candidates.Count > 0 ? candidates[0] : null;
    }

    MossWinRef best = null;
    int bestScore = -1;
    foreach (var w in candidates) {
      string t = (w.title ?? "").ToLowerInvariant();
      string p = (w.processName ?? "").ToLowerInvariant();
      int score = -1;
      if (t == needle || p == needle) score = 100;
      else if (t.IndexOf(needle, StringComparison.Ordinal) >= 0) score = 70;
      else if (p.IndexOf(needle, StringComparison.Ordinal) >= 0) score = 60;
      if (score >= 0 && w.isForeground) score += 10;
      if (score > bestScore) {
        bestScore = score;
        best = w;
      }
    }
    return best;
  }

  static string NormalizeControlType(ControlType ct) {
    if (ct == null) return "Unknown";
    string prog = ct.ProgrammaticName ?? "";
    if (prog.StartsWith("ControlType.", StringComparison.Ordinal)) {
      return prog.Substring("ControlType.".Length);
    }
    return prog;
  }

  static List<string> DetectPatterns(AutomationElement el) {
    var list = new List<string>();
    try { if ((bool)el.GetCurrentPropertyValue(AutomationElement.IsInvokePatternAvailableProperty)) list.Add("Invoke"); } catch {}
    try { if ((bool)el.GetCurrentPropertyValue(AutomationElement.IsSelectionItemPatternAvailableProperty)) list.Add("SelectionItem"); } catch {}
    try { if ((bool)el.GetCurrentPropertyValue(AutomationElement.IsTogglePatternAvailableProperty)) list.Add("Toggle"); } catch {}
    try { if ((bool)el.GetCurrentPropertyValue(AutomationElement.IsExpandCollapsePatternAvailableProperty)) list.Add("ExpandCollapse"); } catch {}
    return list;
  }

  public static MossInspectResult Inspect(string windowTitle, int maxControls, string typeFilter) {
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch {}
    var sw = Stopwatch.StartNew();
    var res = new MossInspectResult {
      ok = false,
      controls = new List<MossUiControl>()
    };

    var win = ResolveTargetWindow(windowTitle);
    if (win == null) {
      res.error = string.IsNullOrWhiteSpace(windowTitle)
        ? "未找到可检查的当前前台可见窗口。"
        : "未找到标题或进程名包含「" + windowTitle + "」的可见窗口。";
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }
    res.window = win;

    AutomationElement root = null;
    try {
      root = AutomationElement.FromHandle(new IntPtr(win.hwnd));
    } catch (Exception ex) {
      res.error = "无法附加到目标窗口的 UIAutomation 树: " + ex.Message;
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    if (root == null) {
      res.error = "目标窗口未暴露 UIAutomation 根节点。";
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    string normalizedTypeFilter = (typeFilter ?? "").Trim().ToLowerInvariant();
    int limit = Math.Min(40, Math.Max(1, maxControls));
    const int MaxVisited = 1400;
    const int MaxDepth = 14;
    const long MaxElapsedMs = 5500;

    var walker = TreeWalker.ControlViewWalker;
    var queue = new Queue<KeyValuePair<AutomationElement, int>>();
    queue.Enqueue(new KeyValuePair<AutomationElement, int>(root, 0));

    while (queue.Count > 0 && res.controls.Count < limit) {
      if (res.visitedNodes >= MaxVisited || sw.ElapsedMilliseconds >= MaxElapsedMs) {
        res.truncated = true;
        break;
      }
      var item = queue.Dequeue();
      var el = item.Key;
      int depth = item.Value;
      res.visitedNodes++;

      try {
        string ct = NormalizeControlType(el.Current.ControlType);
        bool isPassword = false;
        try { isPassword = el.Current.IsPassword; } catch {}

        bool isInteractive = InteractiveTypes.Contains(ct);
        bool matchesType = string.IsNullOrEmpty(normalizedTypeFilter) || ct.ToLowerInvariant() == normalizedTypeFilter;

        if (depth > 0 && (isInteractive || isPassword) && matchesType) {
          Rect rect = Rect.Empty;
          try { rect = el.Current.BoundingRectangle; } catch {}
          bool hasValidBounds = !rect.IsEmpty &&
            !double.IsInfinity(rect.X) && !double.IsInfinity(rect.Y) &&
            !double.IsNaN(rect.X) && !double.IsNaN(rect.Y) &&
            rect.Width > 0 && rect.Height > 0;

          bool isOffscreen = false;
          try { isOffscreen = el.Current.IsOffscreen; } catch {}

          bool isEnabled = false;
          try { isEnabled = el.Current.IsEnabled; } catch {}

          string autoId = "";
          try { autoId = (el.Current.AutomationId ?? "").Trim(); } catch {}

          if (isPassword) {
            res.redactedPasswordCount++;
            if (hasValidBounds) {
              res.controls.Add(new MossUiControl {
                name = "[REDACTED_PASSWORD_FIELD]",
                controlType = ct,
                automationId = autoId,
                isPassword = true,
                isEnabled = isEnabled,
                clickable = false,
                redacted = true,
                value = "[REDACTED]",
                patterns = new List<string>(),
                x = (int)Math.Round(rect.X),
                y = (int)Math.Round(rect.Y),
                width = (int)Math.Round(rect.Width),
                height = (int)Math.Round(rect.Height)
              });
            }
          } else if (hasValidBounds && !isOffscreen) {
            string name = "";
            try { name = (el.Current.Name ?? "").Trim(); } catch {}
            if (name.Length > 160) name = name.Substring(0, 160);

            if (!string.IsNullOrEmpty(name) || !string.IsNullOrEmpty(autoId)) {
              var patterns = DetectPatterns(el);
              res.controls.Add(new MossUiControl {
                name = name,
                controlType = ct,
                automationId = autoId,
                isPassword = false,
                isEnabled = isEnabled,
                clickable = isEnabled,
                redacted = false,
                value = null,
                patterns = patterns,
                x = (int)Math.Round(rect.X),
                y = (int)Math.Round(rect.Y),
                width = (int)Math.Round(rect.Width),
                height = (int)Math.Round(rect.Height)
              });
            }
          }
        }

        if (depth < MaxDepth && res.controls.Count < limit) {
          AutomationElement child = null;
          try { child = walker.GetFirstChild(el); } catch {}
          int childCount = 0;
          while (child != null && childCount < 120) {
            queue.Enqueue(new KeyValuePair<AutomationElement, int>(child, depth + 1));
            childCount++;
            try { child = walker.GetNextSibling(child); } catch { break; }
          }
        }
      } catch (ElementNotAvailableException) {
        continue;
      } catch {
        continue;
      }
    }

    if (queue.Count > 0 && res.controls.Count >= limit) {
      res.truncated = true;
    }

    res.ok = true;
    res.elapsedMs = sw.ElapsedMilliseconds;
    return res;
  }
}
'@

$winTitle = if ($req.windowTitle) { [string]$req.windowTitle } else { '' }
$maxControls = if ($req.maxControls) { [int]$req.maxControls } else { 40 }
$typeFilter = if ($req.controlType) { [string]$req.controlType } else { '' }

$r = [MossUiaInspector]::Inspect($winTitle, $maxControls, $typeFilter)
$out = [PSCustomObject]@{
  ok = $r.ok
  error = $r.error
  window = if ($r.window) {
    [PSCustomObject]@{
      hwnd = $r.window.hwnd
      pid = $r.window.pid
      processName = $r.window.processName
      title = $r.window.title
      isForeground = $r.window.isForeground
      bounds = [PSCustomObject]@{ x = $r.window.x; y = $r.window.y; width = $r.window.width; height = $r.window.height }
    }
  } else { $null }
  count = $r.controls.Count
  controls = @($r.controls | ForEach-Object {
    [PSCustomObject]@{
      name = $_.name
      controlType = $_.controlType
      automationId = $_.automationId
      isPassword = $_.isPassword
      isEnabled = $_.isEnabled
      clickable = $_.clickable
      redacted = $_.redacted
      value = $_.value
      patterns = @($_.patterns)
      bounds = [PSCustomObject]@{ x = $_.x; y = $_.y; width = $_.width; height = $_.height }
    }
  })
  visitedNodes = $r.visitedNodes
  redactedPasswordCount = $r.redactedPasswordCount
  truncated = $r.truncated
  elapsedMs = $r.elapsedMs
}
[Console]::Out.WriteLine((ConvertTo-Json -InputObject $out -Depth 6 -Compress))
`;

const PS_CLICK_ELEMENT =
  PS_UIA_PREAMBLE +
  String.raw`
Add-Type -ReferencedAssemblies $uiaRefs -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Automation;

public sealed class MossClickWin {
  public long hwnd;
  public int pid;
  public string processName;
  public string title;
  public bool isForeground;
}

public sealed class MossMatchedEl {
  public string name;
  public string controlType;
  public string automationId;
  public bool isPassword;
  public bool isEnabled;
  public bool isOffscreen;
  public List<string> patterns;
  public int x, y, width, height;
  public int score;
}

public sealed class MossClickResult {
  public bool ok;
  public bool found;
  public bool clicked;
  public bool blocked;
  public bool stoleMouse;
  public string code;
  public string method;
  public string error;
  public MossClickWin window;
  public MossMatchedEl element;
  public int visitedNodes;
  public long elapsedMs;
}

public static class MossUiaClicker {
  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [StructLayout(LayoutKind.Sequential)]
  struct RECT { public int Left, Top, Right, Bottom; }

  [StructLayout(LayoutKind.Sequential)]
  struct POINT { public int X, Y; }

  [StructLayout(LayoutKind.Sequential)]
  struct INPUT {
    public uint type;
    public InputUnion u;
  }

  [StructLayout(LayoutKind.Explicit)]
  struct InputUnion {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
    [FieldOffset(0)] public HARDWAREINPUT hi;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct MOUSEINPUT {
    public int dx, dy;
    public uint mouseData, dwFlags, time;
    public UIntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct KEYBDINPUT {
    public ushort wVk, wScan;
    public uint dwFlags, time;
    public UIntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct HARDWAREINPUT {
    public uint uMsg;
    public ushort wParamL, wParamH;
  }

  const int GWL_EXSTYLE = -20;
  const int WS_EX_TOOLWINDOW = 0x00000080;
  const int DWMWA_CLOAKED = 14;
  const uint INPUT_MOUSE = 0;
  const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
  const uint MOUSEEVENTF_LEFTUP = 0x0004;
  const int SW_RESTORE = 9;
  const int SW_SHOW = 5;
  static readonly UIntPtr MOSS_TAG = new UIntPtr(0x4D4F5353);

  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextLengthW(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr hWnd, StringBuilder sb, int maxCount);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out int pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int pvAttr, int cbAttr);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT pt);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

  static MossClickWin BuildWin(IntPtr hwnd, IntPtr fg) {
    int len = GetWindowTextLengthW(hwnd);
    string title = "";
    if (len > 0) {
      var sb = new StringBuilder(len + 1);
      GetWindowTextW(hwnd, sb, sb.Capacity);
      title = sb.ToString().Trim();
    }
    int pid = 0;
    GetWindowThreadProcessId(hwnd, out pid);
    string procName = "unknown";
    try {
      using (var p = Process.GetProcessById(pid)) { procName = p.ProcessName; }
    } catch {}
    return new MossClickWin {
      hwnd = hwnd.ToInt64(),
      pid = pid,
      processName = procName,
      title = title,
      isForeground = hwnd == fg
    };
  }

  static MossClickWin ResolveTargetWindow(string windowTitle) {
    var fg = GetForegroundWindow();
    string needle = (windowTitle ?? "").Trim().ToLowerInvariant();
    var candidates = new List<MossClickWin>();

    EnumWindows((hwnd, lParam) => {
      if (!IsWindowVisible(hwnd)) return true;
      int exStyle = GetWindowLong(hwnd, GWL_EXSTYLE);
      if ((exStyle & WS_EX_TOOLWINDOW) != 0) return true;
      int cloaked = 0;
      try {
        if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0) return true;
      } catch {}
      int len = GetWindowTextLengthW(hwnd);
      if (len <= 0) return true;
      var info = BuildWin(hwnd, fg);
      if (string.IsNullOrEmpty(info.title)) return true;
      candidates.Add(info);
      return true;
    }, IntPtr.Zero);

    if (string.IsNullOrEmpty(needle)) {
      foreach (var w in candidates) {
        if (w.isForeground) return w;
      }
      if (fg != IntPtr.Zero && IsWindowVisible(fg)) {
        var fgRef = BuildWin(fg, fg);
        if (!string.IsNullOrEmpty(fgRef.title)) return fgRef;
      }
      return candidates.Count > 0 ? candidates[0] : null;
    }

    MossClickWin best = null;
    int bestScore = -1;
    foreach (var w in candidates) {
      string t = (w.title ?? "").ToLowerInvariant();
      string p = (w.processName ?? "").ToLowerInvariant();
      int score = -1;
      if (t == needle || p == needle) score = 100;
      else if (t.IndexOf(needle, StringComparison.Ordinal) >= 0) score = 70;
      else if (p.IndexOf(needle, StringComparison.Ordinal) >= 0) score = 60;
      if (score >= 0 && w.isForeground) score += 10;
      if (score > bestScore) {
        bestScore = score;
        best = w;
      }
    }
    return best;
  }

  static string NormalizeControlType(ControlType ct) {
    if (ct == null) return "Unknown";
    string prog = ct.ProgrammaticName ?? "";
    if (prog.StartsWith("ControlType.", StringComparison.Ordinal)) {
      return prog.Substring("ControlType.".Length);
    }
    return prog;
  }

  static List<string> DetectPatterns(AutomationElement el) {
    var list = new List<string>();
    try { if ((bool)el.GetCurrentPropertyValue(AutomationElement.IsInvokePatternAvailableProperty)) list.Add("Invoke"); } catch {}
    try { if ((bool)el.GetCurrentPropertyValue(AutomationElement.IsSelectionItemPatternAvailableProperty)) list.Add("SelectionItem"); } catch {}
    try { if ((bool)el.GetCurrentPropertyValue(AutomationElement.IsTogglePatternAvailableProperty)) list.Add("Toggle"); } catch {}
    try { if ((bool)el.GetCurrentPropertyValue(AutomationElement.IsExpandCollapsePatternAvailableProperty)) list.Add("ExpandCollapse"); } catch {}
    return list;
  }

  static bool GuardedClickAt(IntPtr hwnd, int x, int y) {
    if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
    else ShowWindow(hwnd, SW_SHOW);
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);
    Thread.Sleep(60);

    POINT prev;
    bool hadPrev = GetCursorPos(out prev);
    try {
      SetCursorPos(x, y);
      Thread.Sleep(25);
      var inputs = new INPUT[2];
      inputs[0] = new INPUT {
        type = INPUT_MOUSE,
        u = new InputUnion { mi = new MOUSEINPUT { dwFlags = MOUSEEVENTF_LEFTDOWN, dwExtraInfo = MOSS_TAG } }
      };
      inputs[1] = new INPUT {
        type = INPUT_MOUSE,
        u = new InputUnion { mi = new MOUSEINPUT { dwFlags = MOUSEEVENTF_LEFTUP, dwExtraInfo = MOSS_TAG } }
      };
      uint sent = SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
      return sent == 2;
    } finally {
      if (hadPrev) {
        Thread.Sleep(20);
        SetCursorPos(prev.X, prev.Y);
      }
    }
  }

  public static MossClickResult FindAndClick(
    string windowTitle,
    string targetName,
    string targetAutoId,
    string targetControlType,
    bool dryRun,
    bool allowCursorFallback
  ) {
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch {}
    var sw = Stopwatch.StartNew();
    var res = new MossClickResult { ok = false, found = false, clicked = false, stoleMouse = false };

    var win = ResolveTargetWindow(windowTitle);
    if (win == null) {
      res.code = "WINDOW_NOT_FOUND";
      res.error = string.IsNullOrWhiteSpace(windowTitle)
        ? "未找到可用的前台可见窗口。"
        : "未找到标题或进程名包含「" + windowTitle + "」的可见窗口。";
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }
    res.window = win;

    AutomationElement root = null;
    try {
      root = AutomationElement.FromHandle(new IntPtr(win.hwnd));
    } catch (Exception ex) {
      res.code = "UIA_ATTACH_FAILED";
      res.error = "无法附加到目标窗口 UIAutomation 树: " + ex.Message;
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    string nameNeedle = (targetName ?? "").Trim().ToLowerInvariant();
    string idNeedle = (targetAutoId ?? "").Trim().ToLowerInvariant();
    string ctNeedle = (targetControlType ?? "").Trim().ToLowerInvariant();

    const int MaxVisited = 2200;
    const int MaxDepth = 15;
    const long MaxElapsedMs = 6000;

    var walker = TreeWalker.ControlViewWalker;
    var queue = new Queue<KeyValuePair<AutomationElement, int>>();
    queue.Enqueue(new KeyValuePair<AutomationElement, int>(root, 0));

    AutomationElement bestEl = null;
    MossMatchedEl bestInfo = null;

    while (queue.Count > 0) {
      if (res.visitedNodes >= MaxVisited || sw.ElapsedMilliseconds >= MaxElapsedMs) break;
      var item = queue.Dequeue();
      var el = item.Key;
      int depth = item.Value;
      res.visitedNodes++;

      try {
        if (depth > 0) {
          string ct = NormalizeControlType(el.Current.ControlType);
          bool ctOk = string.IsNullOrEmpty(ctNeedle) || ct.ToLowerInvariant() == ctNeedle;
          if (ctOk) {
            string elName = "";
            string elId = "";
            try { elName = (el.Current.Name ?? "").Trim(); } catch {}
            try { elId = (el.Current.AutomationId ?? "").Trim(); } catch {}

            int score = 0;
            bool matched = true;

            if (!string.IsNullOrEmpty(idNeedle)) {
              string lId = elId.ToLowerInvariant();
              if (lId == idNeedle) score += 120;
              else if (lId.IndexOf(idNeedle, StringComparison.Ordinal) >= 0) score += 50;
              else matched = false;
            }
            if (matched && !string.IsNullOrEmpty(nameNeedle)) {
              string lName = elName.ToLowerInvariant();
              if (lName == nameNeedle) score += 100;
              else if (lName.IndexOf(nameNeedle, StringComparison.Ordinal) >= 0) score += 50;
              else matched = false;
            }

            if (matched && score > 0) {
              bool isPassword = false;
              bool isEnabled = false;
              bool isOffscreen = false;
              Rect rect = Rect.Empty;
              try { isPassword = el.Current.IsPassword; } catch {}
              try { isEnabled = el.Current.IsEnabled; } catch {}
              try { isOffscreen = el.Current.IsOffscreen; } catch {}
              try { rect = el.Current.BoundingRectangle; } catch {}

              var patterns = isPassword ? new List<string>() : DetectPatterns(el);
              if (isEnabled) score += 15;
              if (!isOffscreen) score += 10;
              if (patterns.Contains("Invoke")) score += 12;
              else if (patterns.Count > 0) score += 6;

              bool validRect = !rect.IsEmpty && !double.IsInfinity(rect.X) && !double.IsInfinity(rect.Y) &&
                !double.IsNaN(rect.X) && !double.IsNaN(rect.Y) && rect.Width > 0 && rect.Height > 0;
              if (validRect) score += 5;

              if (bestInfo == null || score > bestInfo.score) {
                bestEl = el;
                bestInfo = new MossMatchedEl {
                  name = isPassword ? "[REDACTED_PASSWORD_FIELD]" : elName,
                  controlType = ct,
                  automationId = elId,
                  isPassword = isPassword,
                  isEnabled = isEnabled,
                  isOffscreen = isOffscreen,
                  patterns = patterns,
                  x = validRect ? (int)Math.Round(rect.X) : 0,
                  y = validRect ? (int)Math.Round(rect.Y) : 0,
                  width = validRect ? (int)Math.Round(rect.Width) : 0,
                  height = validRect ? (int)Math.Round(rect.Height) : 0,
                  score = score
                };
                // Fast-path exact enabled UIA match
                if (score >= 137) break;
              }
            }
          }
        }

        if (depth < MaxDepth) {
          AutomationElement child = null;
          try { child = walker.GetFirstChild(el); } catch {}
          int childCount = 0;
          while (child != null && childCount < 120) {
            queue.Enqueue(new KeyValuePair<AutomationElement, int>(child, depth + 1));
            childCount++;
            try { child = walker.GetNextSibling(child); } catch { break; }
          }
        }
      } catch (ElementNotAvailableException) {
        continue;
      } catch {
        continue;
      }
    }

    if (bestEl == null || bestInfo == null) {
      res.code = "ELEMENT_NOT_FOUND";
      res.error = "在窗口「" + win.title + "」中未找到匹配的交互控件。";
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    res.found = true;
    res.element = bestInfo;

    if (bestInfo.isPassword) {
      res.blocked = true;
      res.code = "DENY_PASSWORD_FIELD";
      res.error = "安全拦截：目标控件为密码输入框（IsPassword=true），已拒绝点击或交互。";
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    if (dryRun) {
      res.ok = true;
      res.code = "DRY_RUN_PREVIEW";
      res.method = bestInfo.patterns.Contains("Invoke") ? "uia_invoke"
        : bestInfo.patterns.Contains("SelectionItem") ? "uia_select"
        : bestInfo.patterns.Contains("Toggle") ? "uia_toggle"
        : bestInfo.patterns.Contains("ExpandCollapse") ? "uia_expand_collapse"
        : (allowCursorFallback ? "guarded_mouse_click" : "unsupported_pattern");
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    if (!bestInfo.isEnabled) {
      res.code = "ELEMENT_DISABLED";
      res.error = "目标控件「" + bestInfo.name + "」当前处于禁用状态，无法点击。";
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    // 1. Background UIA InvokePattern (zero mouse stealing!)
    object patObj;
    if (bestEl.TryGetCurrentPattern(InvokePattern.Pattern, out patObj)) {
      ((InvokePattern)patObj).Invoke();
      res.ok = true;
      res.clicked = true;
      res.stoleMouse = false;
      res.method = "uia_invoke";
      res.code = "CLICKED_UIA_INVOKE";
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    // 2. Background UIA SelectionItemPattern (TabItem / RadioButton / ListItem)
    if (bestEl.TryGetCurrentPattern(SelectionItemPattern.Pattern, out patObj)) {
      ((SelectionItemPattern)patObj).Select();
      res.ok = true;
      res.clicked = true;
      res.stoleMouse = false;
      res.method = "uia_select";
      res.code = "CLICKED_UIA_SELECT";
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    // 3. Background UIA TogglePattern (CheckBox / ToggleButton)
    if (bestEl.TryGetCurrentPattern(TogglePattern.Pattern, out patObj)) {
      ((TogglePattern)patObj).Toggle();
      res.ok = true;
      res.clicked = true;
      res.stoleMouse = false;
      res.method = "uia_toggle";
      res.code = "CLICKED_UIA_TOGGLE";
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    // 4. Background UIA ExpandCollapsePattern (ComboBox / Menu)
    if (bestEl.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out patObj)) {
      var ecp = (ExpandCollapsePattern)patObj;
      if (ecp.Current.ExpandCollapseState == ExpandCollapseState.Expanded) ecp.Collapse();
      else ecp.Expand();
      res.ok = true;
      res.clicked = true;
      res.stoleMouse = false;
      res.method = "uia_expand_collapse";
      res.code = "CLICKED_UIA_EXPAND_COLLAPSE";
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    // 5. Optional guarded click fallback (restores cursor position immediately)
    if (allowCursorFallback && !bestInfo.isOffscreen && bestInfo.width > 0 && bestInfo.height > 0) {
      int cx = bestInfo.x + (bestInfo.width / 2);
      int cy = bestInfo.y + (bestInfo.height / 2);
      bool okClick = GuardedClickAt(new IntPtr(win.hwnd), cx, cy);
      if (okClick) {
        res.ok = true;
        res.clicked = true;
        res.stoleMouse = false;
        res.method = "guarded_mouse_click";
        res.code = "CLICKED_GUARDED_MOUSE";
      } else {
        res.code = "GUARDED_CLICK_FAILED";
        res.error = "受保护点击失败（目标窗口可能处于提权/UIPI 保护状态）。";
      }
      res.elapsedMs = sw.ElapsedMilliseconds;
      return res;
    }

    res.code = "NO_UIA_PATTERN";
    res.error = "目标控件未暴露后台 UIA 触发模式，且无法执行安全点击。";
    res.elapsedMs = sw.ElapsedMilliseconds;
    return res;
  }
}
'@

$winTitle = if ($req.windowTitle) { [string]$req.windowTitle } else { '' }
$targetName = if ($req.name) { [string]$req.name } else { '' }
$targetAutoId = if ($req.automationId) { [string]$req.automationId } else { '' }
$targetCt = if ($req.controlType) { [string]$req.controlType } else { '' }
$dryRun = [bool]$req.dryRun
$allowFallback = if ($null -ne $req.allowCursorFallback) { [bool]$req.allowCursorFallback } else { $true }

$r = [MossUiaClicker]::FindAndClick($winTitle, $targetName, $targetAutoId, $targetCt, $dryRun, $allowFallback)
$out = [PSCustomObject]@{
  ok = $r.ok
  found = $r.found
  clicked = $r.clicked
  blocked = $r.blocked
  stoleMouse = $r.stoleMouse
  code = $r.code
  method = $r.method
  error = $r.error
  window = if ($r.window) {
    [PSCustomObject]@{
      hwnd = $r.window.hwnd
      pid = $r.window.pid
      processName = $r.window.processName
      title = $r.window.title
      isForeground = $r.window.isForeground
    }
  } else { $null }
  element = if ($r.element) {
    [PSCustomObject]@{
      name = $r.element.name
      controlType = $r.element.controlType
      automationId = $r.element.automationId
      isPassword = $r.element.isPassword
      isEnabled = $r.element.isEnabled
      isOffscreen = $r.element.isOffscreen
      patterns = @($r.element.patterns)
      bounds = [PSCustomObject]@{ x = $r.element.x; y = $r.element.y; width = $r.element.width; height = $r.element.height }
    }
  } else { $null }
  visitedNodes = $r.visitedNodes
  elapsedMs = $r.elapsedMs
}
[Console]::Out.WriteLine((ConvertTo-Json -InputObject $out -Depth 6 -Compress))
`;

// ---------------------------------------------------------------------------
// OpenAI / DeepSeek Function-Calling Tool Definitions
// ---------------------------------------------------------------------------

export const UIA_COMPUTER_USE_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'pc_inspect_ui_tree',
      description:
        '使用本地 Windows .NET UIAutomation 深度检查当前前台窗口（或匹配 windowTitle 的窗口）的交互控件树，最多返回 40 个可见交互控件（Button/Edit/TabItem/MenuItem 等及坐标 bounds），并严格脱敏且禁止点击密码输入框（IsPassword=true）。完全本地运行，不调用付费视觉 API，不抢占鼠标。',
      parameters: {
        type: 'object',
        properties: {
          windowTitle: {
            type: 'string',
            description: '可选：要检查的窗口标题或进程名关键字（如 微信、T3 Code、Edge）；留空则检查当前前台窗口',
          },
          controlType: {
            type: 'string',
            description: '可选：按控件类型过滤，如 Button、Edit、TabItem、MenuItem、CheckBox、ListItem',
          },
          maxControls: {
            type: 'number',
            description: '可选：最多返回多少个交互控件，默认 40，上限 40',
          },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_click_element',
      description:
        '使用本地 Windows .NET UIAutomation 按控件名称（name）或自动化标识（automationId）精准定位并点击目标窗口中的交互控件。优先调用后台 UIA InvokePattern/SelectionItemPattern/TogglePattern（不抢鼠标）；支持 dryRun 演练预览；若按钮含支付/付款/转账/删除/清空/卸载/关机/发送/确认下单等高风险词，会自动拦截并加入待确认队列，需主人批准（confirmed: true）后方可执行。',
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: '目标控件的可见名称（支持精确或子串匹配），如「设置」「保存」「搜索」',
          },
          automationId: {
            type: 'string',
            description: '可选：目标控件的 UIA AutomationId（可与 name 单独或联合使用）',
          },
          controlType: {
            type: 'string',
            description: '可选：限定控件类型，例如 Button、TabItem、MenuItem、CheckBox',
          },
          windowTitle: {
            type: 'string',
            description: '可选：目标窗口标题或进程名关键字；留空则使用当前前台窗口',
          },
          dryRun: {
            type: 'boolean',
            description: '可选：true 表示仅查找控件并预览精确匹配结果、坐标和安全判定，不执行真实点击',
          },
          confirmed: {
            type: 'boolean',
            description: '可选：仅在主人已通过手机端「批准」明确二次确认高风险按钮时设为 true',
          },
          allowCursorFallback: {
            type: 'boolean',
            description: '可选：当控件不支持后台 UIA Pattern 时是否允许使用自动归位鼠标的受保护点击，默认 true',
          },
        },
        required: [],
      },
    },
  },
];

// ---------------------------------------------------------------------------
// Tool Handlers
// ---------------------------------------------------------------------------

async function handleInspectUiTree(args = {}) {
  const windowTitle = typeof args.windowTitle === 'string' ? args.windowTitle.trim() : '';
  const controlType = typeof args.controlType === 'string' ? args.controlType.trim() : '';
  const maxControls = Number.isFinite(Number(args.maxControls))
    ? Math.min(MAX_UI_CONTROLS, Math.max(1, Math.floor(Number(args.maxControls))))
    : MAX_UI_CONTROLS;

  const data = await runPowerShellJson(PS_INSPECT_UI_TREE, {
    windowTitle,
    controlType,
    maxControls,
  });

  if (!data?.ok) {
    return {
      ok: false,
      code: 'UIA_INSPECT_FAILED',
      error: data?.error || 'UIAutomation 控件树检查失败。',
      actionBadge: 'UI 树读取失败',
    };
  }

  const controls = Array.isArray(data.controls) ? data.controls : [];
  // Defense-in-depth JS layer sanitization for any password field
  const sanitizedControls = controls.slice(0, MAX_UI_CONTROLS).map((c) => {
    if (c?.isPassword) {
      return {
        name: '[REDACTED_PASSWORD_FIELD]',
        controlType: c.controlType || 'Edit',
        automationId: c.automationId || '',
        isPassword: true,
        isEnabled: Boolean(c.isEnabled),
        clickable: false,
        redacted: true,
        value: '[REDACTED]',
        patterns: [],
        bounds: c.bounds || { x: 0, y: 0, width: 0, height: 0 },
      };
    }
    return {
      name: c?.name || '',
      controlType: c?.controlType || 'Unknown',
      automationId: c?.automationId || '',
      isPassword: false,
      isEnabled: Boolean(c?.isEnabled),
      clickable: Boolean(c?.clickable ?? c?.isEnabled),
      bounds: c?.bounds || { x: 0, y: 0, width: 0, height: 0 },
      patterns: Array.isArray(c?.patterns) ? c.patterns : [],
    };
  });

  return {
    ok: true,
    window: data.window || null,
    count: sanitizedControls.length,
    controls: sanitizedControls,
    visitedNodes: data.visitedNodes || 0,
    redactedPasswordCount: data.redactedPasswordCount || 0,
    truncated: Boolean(data.truncated),
    elapsedMs: data.elapsedMs || 0,
    actionBadge: data.window
      ? `已解析 ${data.window.processName} 界面（${sanitizedControls.length} 个控件）`
      : `已解析 ${sanitizedControls.length} 个 UI 控件`,
  };
}

async function handleClickElement(args = {}) {
  const name = typeof args.name === 'string' ? args.name.trim() : '';
  const automationId = typeof args.automationId === 'string' ? args.automationId.trim() : '';
  const controlType = typeof args.controlType === 'string' ? args.controlType.trim() : '';
  const windowTitle = typeof args.windowTitle === 'string' ? args.windowTitle.trim() : '';
  const dryRun = Boolean(args.dryRun);
  const confirmed = Boolean(args.confirmed);
  const allowCursorFallback = args.allowCursorFallback === undefined ? true : Boolean(args.allowCursorFallback);

  if (!name && !automationId) {
    return {
      ok: false,
      code: 'INVALID_ARGS',
      error: '缺少定位参数：请至少提供 name 或 automationId 之一。',
      actionBadge: '缺少控件定位参数',
    };
  }

  // Emergency stop check blocks live clicking (dryRun inspection remains allowed)
  const cuState = getComputerUseState();
  if (!dryRun && cuState.emergencyStopped) {
    return {
      ok: false,
      code: 'EMERGENCY_STOPPED',
      error: `电脑操控处于急停锁定状态（原因：${cuState.stopReason || '用户触发急停'}），已阻止点击操作。`,
      actionBadge: '急停锁定中',
    };
  }

  // Step 1: Pre-flight Freefall safety check on requested target BEFORE touching desktop
  const preSafety = assessClickSafety({ name, automationId, windowTitle });
  if (preSafety.verdict === 'deny') {
    return {
      ok: false,
      blocked: true,
      dryRun,
      code: preSafety.code,
      safety: preSafety,
      error: preSafety.reason,
      actionBadge: '高危点击已拦截',
    };
  }

  // High-risk requested button label in live mode without confirmation -> queue immediately!
  if (!dryRun && preSafety.verdict === 'confirm' && !confirmed) {
    const labelDesc = name || automationId;
    const summary = windowTitle
      ? `在窗口「${windowTitle}」中点击高风险按钮「${labelDesc}」`
      : `点击高风险按钮「${labelDesc}」`;
    const confirmation = createPendingConfirmation({
      tool: 'pc_click_element',
      args: { name, automationId, controlType, windowTitle, allowCursorFallback },
      reason: preSafety.reason,
      summary,
    });
    return {
      ok: false,
      requiresConfirmation: true,
      code: preSafety.code,
      safety: preSafety,
      confirmation,
      error: `${preSafety.reason} 已自动加入待确认队列（ID: ${confirmation.id}），请等待主人在手机端批准或拒绝。`,
      actionBadge: `等待主人确认「${labelDesc}」`,
    };
  }

  // Step 2: Dry-run mode — locate real UIA element & preview exact match, bounds, and safety verdict
  if (dryRun) {
    const probe = await runPowerShellJson(PS_CLICK_ELEMENT, {
      windowTitle,
      name,
      automationId,
      controlType,
      dryRun: true,
      allowCursorFallback,
    });

    const postSafety = probe?.element
      ? assessClickSafety({
          name: probe.element.name || name,
          automationId: probe.element.automationId || automationId,
          windowTitle: probe.window ? `${probe.window.processName} ${probe.window.title}` : windowTitle,
          isPassword: Boolean(probe.element.isPassword),
        })
      : preSafety;

    const effectiveSafety =
      postSafety.verdict === 'deny' || preSafety.verdict === 'deny'
        ? postSafety.verdict === 'deny'
          ? postSafety
          : preSafety
        : postSafety.verdict === 'confirm'
          ? postSafety
          : preSafety;

    if (effectiveSafety.verdict === 'deny' || probe?.blocked) {
      return {
        ok: false,
        dryRun: true,
        blocked: true,
        clicked: false,
        code: effectiveSafety.code || probe?.code || 'DENY_UNSAFE_CLICK',
        safety: effectiveSafety,
        window: probe?.window || null,
        matchedElement: probe?.element || null,
        error: effectiveSafety.reason || probe?.error,
        actionBadge: '演练拦截：禁止点击',
      };
    }

    return {
      ok: true,
      dryRun: true,
      clicked: false,
      found: Boolean(probe?.found),
      window: probe?.window || null,
      matchedElement: probe?.element || null,
      plannedMethod: probe?.method || null,
      requiresConfirmation: effectiveSafety.verdict === 'confirm',
      safety: effectiveSafety,
      visitedNodes: probe?.visitedNodes || 0,
      elapsedMs: probe?.elapsedMs || 0,
      actionBadge: probe?.found
        ? `演练匹配：${probe.element.controlType}「${probe.element.name || probe.element.automationId}」（未点击）`
        : '演练完成（未匹配到目标控件）',
    };
  }

  // Step 3: Live mode read-only preflight probe to catch obfuscated high-risk buttons
  // (e.g., caller passed innocent automationId whose real UI label is "确认支付" or "删除")
  const preflight = await runPowerShellJson(PS_CLICK_ELEMENT, {
    windowTitle,
    name,
    automationId,
    controlType,
    dryRun: true,
    allowCursorFallback,
  });

  if (!preflight?.found) {
    return {
      ok: false,
      found: false,
      clicked: false,
      code: preflight?.code || 'ELEMENT_NOT_FOUND',
      window: preflight?.window || null,
      error: preflight?.error || '未找到匹配的 UI 控件。',
      actionBadge: '未找到目标控件',
    };
  }

  const resolvedSafety = assessClickSafety({
    name: preflight.element?.name || name,
    automationId: preflight.element?.automationId || automationId,
    windowTitle: preflight.window ? `${preflight.window.processName} ${preflight.window.title}` : windowTitle,
    isPassword: Boolean(preflight.element?.isPassword),
  });

  if (resolvedSafety.verdict === 'deny' || preflight.blocked) {
    return {
      ok: false,
      blocked: true,
      clicked: false,
      code: resolvedSafety.code || preflight.code || 'DENY_UNSAFE_CLICK',
      safety: resolvedSafety,
      window: preflight.window || null,
      matchedElement: preflight.element || null,
      error: resolvedSafety.reason || preflight.error,
      actionBadge: '高危控件已拦截',
    };
  }

  if (resolvedSafety.verdict === 'confirm' && !confirmed) {
    const labelDesc = preflight.element?.name || name || automationId;
    const winLabel = preflight.window?.title || windowTitle;
    const confirmation = createPendingConfirmation({
      tool: 'pc_click_element',
      args: { name: preflight.element?.name || name, automationId, controlType, windowTitle: winLabel, allowCursorFallback },
      reason: resolvedSafety.reason,
      summary: winLabel ? `在窗口「${winLabel}」中点击高风险按钮「${labelDesc}」` : `点击高风险按钮「${labelDesc}」`,
    });
    return {
      ok: false,
      requiresConfirmation: true,
      code: resolvedSafety.code,
      safety: resolvedSafety,
      window: preflight.window || null,
      matchedElement: preflight.element || null,
      confirmation,
      error: `${resolvedSafety.reason} 已自动加入待确认队列（ID: ${confirmation.id}），请等待主人在手机端批准或拒绝。`,
      actionBadge: `等待主人确认「${labelDesc}」`,
    };
  }

  // Step 4: Live execution (background UIA pattern first, guarded click fallback)
  const exec = await runPowerShellJson(PS_CLICK_ELEMENT, {
    windowTitle,
    name,
    automationId,
    controlType,
    dryRun: false,
    allowCursorFallback,
  });

  if (!exec?.ok) {
    return {
      ok: false,
      found: Boolean(exec?.found),
      clicked: false,
      blocked: Boolean(exec?.blocked),
      code: exec?.code || 'CLICK_FAILED',
      window: exec?.window || null,
      matchedElement: exec?.element || null,
      error: exec?.error || 'UI 控件点击失败。',
      actionBadge: '控件点击失败',
    };
  }

  const label = exec.element?.name || exec.element?.automationId || name || automationId;
  return {
    ok: true,
    dryRun: false,
    found: true,
    clicked: true,
    stoleMouse: Boolean(exec.stoleMouse),
    method: exec.method,
    code: exec.code,
    window: exec.window || null,
    matchedElement: exec.element || null,
    safety: resolvedSafety,
    elapsedMs: exec.elapsedMs || 0,
    actionBadge: `已后台触发「${label}」(${exec.method})`,
  };
}

// ---------------------------------------------------------------------------
// Unified Tool Executor with Permission & Emergency-Stop Gates
// ---------------------------------------------------------------------------

/**
 * Execute a Moss Windows UIAutomation Computer-Use tool.
 *
 * @param {string} name - Tool name from `UIA_COMPUTER_USE_TOOL_DEFS`
 * @param {object} [args={}] - Tool call arguments
 * @param {object} [permissions={}] - Either `profile.permissions` or full `profile` object
 */
export async function executeUiaComputerUseTool(name, args = {}, permissions = {}) {
  const perms =
    permissions?.permissions && typeof permissions.permissions === 'object'
      ? permissions.permissions
      : permissions || {};

  // Split read-only UI tree inspection (`pcReadScreen`, default ON) vs. mutating UI click (`computerControl`, default OFF)
  if (name === 'pc_inspect_ui_tree') {
    if (!perms.pcReadScreen && !perms.computerControl) {
      return {
        ok: false,
        denied: true,
        code: 'PERMISSION_DENIED',
        error: '未获得「查看桌面窗口与截屏 (pcReadScreen)」授权，请主人在设置中开启后再读取窗口控件树。',
        actionBadge: 'UI 树只读未授权',
      };
    }
  } else if (!perms.computerControl) {
    return {
      ok: false,
      denied: true,
      code: 'PERMISSION_DENIED',
      error: '未获得「电脑操控 (computerControl)」授权，请主人在设置中开启后再执行 UIA 桌面点击操作。',
      actionBadge: '电脑操控未授权',
    };
  }

  // Enforce emergency stop latch from `computerUse.mjs`
  const state = getComputerUseState();
  if (state.emergencyStopped && name === 'pc_click_element' && !args?.dryRun) {
    return {
      ok: false,
      code: 'EMERGENCY_STOPPED',
      error: `电脑操控处于急停锁定状态（原因：${state.stopReason || '用户触发急停'}），请先解除急停再继续。`,
      actionBadge: '急停锁定中',
    };
  }

  try {
    switch (name) {
      case 'pc_inspect_ui_tree':
        return await handleInspectUiTree(args);
      case 'pc_click_element':
        return await handleClickElement(args);
      default:
        return {
          ok: false,
          code: 'UNKNOWN_TOOL',
          error: `未知的 UIA 电脑操控工具: ${name}`,
        };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'EXECUTION_ERROR',
      error: err?.message || String(err),
      actionBadge: 'UIA 桌面操控异常',
    };
  }
}
