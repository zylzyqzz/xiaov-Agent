import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Moss Windows Computer-Use Execution Module
 *
 * Pure Node.js ES Module using Windows PowerShell + .NET Win32 & UIAutomation
 * (zero native C++ build dependencies).
 *
 * Architectural lineage:
 * - Opensky (`vendor/opensky`): sanitized PowerShell child helper (`shell: false`,
 *   stripped env, JSON over stdin, UTF-8 stdout), allowlisted app launching,
 *   per-monitor DPI awareness v2, active-window verification, UIA password-field check.
 * - Freefall (`vendor/freefall`): multi-layer safety gate (hard-deny destructive
 *   Windows/Unix shell commands + cmd caret-escape normalization, high-risk
 *   payment/delete/credential/send confirmation guard, safe shortcut allowlist,
 *   dry-run planning mode, Win32 `SendInput` Unicode typing, and emergency kill switch).
 */

const DATA_DIR = path.resolve(import.meta.dirname, '..', 'data');
const SCREENSHOT_PATH = path.join(DATA_DIR, 'last-screen.png');
const POWERSHELL_EXE = path.win32.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
);
const EXPLORER_EXE = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe');

// ---------------------------------------------------------------------------
// Emergency Stop / Kill Switch State (Freefall KillSwitch + Opensky AbortController)
// ---------------------------------------------------------------------------

const activeControllers = new Set();
const activeChildren = new Set();

const killSwitchState = {
  stopped: false,
  reason: null,
  stoppedAt: null,
  totalStops: 0,
};

export function resetEmergencyStop() {
  killSwitchState.stopped = false;
  killSwitchState.reason = null;
  killSwitchState.stoppedAt = null;
  return getComputerUseState();
}

export function getComputerUseState() {
  return {
    platform: process.platform,
    emergencyStopped: killSwitchState.stopped,
    stopReason: killSwitchState.reason,
    stoppedAt: killSwitchState.stoppedAt,
    totalStops: killSwitchState.totalStops,
    activeOperations: activeControllers.size,
    activeProcesses: activeChildren.size,
    screenshotPath: SCREENSHOT_PATH,
  };
}

// ---------------------------------------------------------------------------
// Safe App Allowlist (Opensky `windows-apps.js` & `headless/open.js` pattern)
// ---------------------------------------------------------------------------

const BLOCKED_EXECUTABLES = new Set([
  'cmd',
  'cmd.exe',
  'powershell',
  'powershell.exe',
  'pwsh',
  'pwsh.exe',
  'regedit',
  'regedit.exe',
  'reg',
  'reg.exe',
  'diskpart',
  'diskpart.exe',
  'format',
  'format.com',
  'shutdown',
  'shutdown.exe',
  'taskkill',
  'taskkill.exe',
  'bcdedit',
  'bcdedit.exe',
  'wscript',
  'cscript',
  'mshta',
  'rundll32',
  'mmc',
  'netsh',
]);

export const SAFE_APPS = Object.freeze({
  notepad: {
    label: 'Notepad',
    aliases: ['notepad', 'notepad.exe', '记事本'],
    resolve: (env) => [path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'notepad.exe')],
  },
  calc: {
    label: 'Calculator',
    aliases: ['calc', 'calc.exe', 'calculator', '计算器'],
    resolve: (env) => [path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'calc.exe')],
  },
  explorer: {
    label: 'File Explorer',
    aliases: ['explorer', 'explorer.exe', 'files', '文件资源管理器', '资源管理器'],
    resolve: (env) => [path.win32.join(env.SystemRoot || 'C:\\Windows', 'explorer.exe')],
    detachedNoCheck: true,
  },
  mspaint: {
    label: 'Paint',
    aliases: ['mspaint', 'mspaint.exe', 'paint', '画图'],
    resolve: (env) => [path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'mspaint.exe')],
  },
  snippingtool: {
    label: 'Snipping Tool',
    aliases: ['snippingtool', 'snip', '截图', '截图工具'],
    resolve: (env) => [path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'SnippingTool.exe')],
  },
  edge: {
    label: 'Microsoft Edge',
    aliases: ['edge', 'msedge', 'microsoft edge', '浏览器'],
    resolve: (env) =>
      [env.ProgramFiles, env['ProgramFiles(x86)']]
        .filter(Boolean)
        .map((root) => path.win32.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
  },
  chrome: {
    label: 'Google Chrome',
    aliases: ['chrome', 'google chrome'],
    resolve: (env) =>
      [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]
        .filter(Boolean)
        .map((root) => path.win32.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
  },
  vscode: {
    label: 'VS Code',
    aliases: ['vscode', 'code', 'vs code'],
    resolve: (env) =>
      [
        env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'),
        env.ProgramFiles && path.win32.join(env.ProgramFiles, 'Microsoft VS Code', 'Code.exe'),
      ].filter(Boolean),
  },
  desktop: {
    label: 'Desktop Folder',
    aliases: ['desktop', '桌面'],
    folder: () => path.join(os.homedir(), 'Desktop'),
  },
  downloads: {
    label: 'Downloads Folder',
    aliases: ['downloads', '下载'],
    folder: () => path.join(os.homedir(), 'Downloads'),
  },
  documents: {
    label: 'Documents Folder',
    aliases: ['documents', '文档'],
    folder: () => path.join(os.homedir(), 'Documents'),
  },
});

const APP_ALIAS_MAP = new Map();
for (const [key, def] of Object.entries(SAFE_APPS)) {
  APP_ALIAS_MAP.set(key, { key, ...def });
  for (const alias of def.aliases) {
    APP_ALIAS_MAP.set(alias.toLowerCase(), { key, ...def });
  }
}

function isRealRegularFile(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return false;
    const st = fs.statSync(filePath);
    if (!st.isFile()) return false;
    // Opensky `windows-apps.js` pattern: reject symlink redirection outside standard path
    const real = fs.realpathSync.native(filePath);
    return real.toLowerCase() === filePath.toLowerCase();
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Freefall-Style Multi-Layer Safety Classifier
// ---------------------------------------------------------------------------

const INVISIBLE_RE = /[\u00ad\u034f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const LINE_BREAK_RE = /[\r\n\x03\x0b\x0c\u2028\u2029]/;

function normalizeForSafety(text) {
  let out = String(text || '').replace(INVISIBLE_RE, '');
  // Shell IFS / continuation / backslash obfuscation (Freefall gate.py)
  out = out.replace(/\$\{IFS\}|\$IFS/g, ' ');
  out = out.replace(/\\\r?\n/g, '');
  out = out.replace(/\\(?=[A-Za-z0-9])/g, '');
  // cmd.exe caret escape normalization (`^del`, `d^el` -> `del`)
  const noCaret = out.replace(/(?<!["'/])\^/g, '');
  return { raw: out, noCaret };
}

// Layer 1: Hard-deny destructive shell/system commands (never allowed, even with confirmed: true)
const HARD_DENY_PATTERNS = [
  {
    code: 'DENY_UNIX_DESTRUCTIVE',
    label: '破坏性 Unix/Shell 删除或提权指令',
    re: /(?:^|[\s;&|(`'"])(?:rm\s+-[a-z]*r[a-z]*f|rm\s+-[a-z]*f[a-z]*r|sudo\b|mkfs\b|dd\s+if=|:\(\)\s*\{|diskutil\s+erase|csrutil\s+disable)/i,
  },
  {
    code: 'DENY_REMOTE_SCRIPT_PIPE',
    label: '远端下载并管道执行脚本 (curl/wget | shell)',
    re: /\b(?:curl|wget)\b[^\r\n]*?(?:\||>\()\s*(?:[\w./-]*\/)?(?:(?:ba|z|da|k|a)?sh|fish|pwsh|powershell|python[0-9.]*|node(?:js)?|perl)\b/i,
  },
  {
    code: 'DENY_WINDOWS_DESTRUCTIVE',
    label: '破坏性 Windows 系统/磁盘/删除/关机指令',
    re: /(?:^|[;&|('"\r\n]|\b(?:cmd|powershell|pwsh)(?:\.exe)?\s+(?:[/-][\w:]+\s+)*|\b(?:start-process|saps|start)\s+['"]?)\s*@?(?:[a-z]:[^\s;&|"'<>]*[\\/])?(?:(?:del|erase|rd|rmdir|deltree|diskpart|shutdown|taskkill|bcdedit|cipher\s+\/w|remove-item|clear-disk|initialize-disk|format-volume|remove-partition|remove-volume|stop-computer|restart-computer|stop-process|invoke-expression|iex)(?:\.exe)?(?=[\s/;"'(]|$)|\[scriptblock\]::create\s*\(|format(?:\.com|\.exe)?\s+(?:[a-z]:|\/)|sc(?:\.exe)?\s+delete\b|reg(?:\.exe)?\s+(?:delete|import|restore)\b|vssadmin(?:\.exe)?\s+delete\b|wmic(?:\.exe)?\s+shadowcopy\b[^\r\n]*\bdelete\b)/i,
  },
  {
    code: 'DENY_POWERSHELL_ENCODED',
    label: 'PowerShell 编码载荷 (-EncodedCommand)',
    re: /\b(?:powershell|pwsh)(?:\.exe)?\b[^\r\n]*\s[-/–—]e(?:c|n(?:c(?:o(?:d(?:ed?\w*)?)?)?)?)?(?=\s|$)/i,
  },
  {
    code: 'DENY_DEFENDER_TAMPER',
    label: '篡改或关闭 Windows Defender 安全防护',
    re: /\b(?:set|add)-mppreference\b[^\r\n]*\s[-–—](?:d\w*|exclusion\w*)/i,
  },
  {
    code: 'DENY_SQL_DROP',
    label: '高危数据库删表/删库指令',
    re: /\bdrop\s+(?:table|database|schema)\b/i,
  },
];

// Hard-deny system-critical windows where automated typing is unsafe
const FORBIDDEN_WINDOW_PATTERNS = [
  { label: '注册表编辑器 (Registry Editor)', re: /\b(?:regedit|registry editor)\b|注册表编辑器/i },
  { label: '磁盘管理 (Disk Management)', re: /\bdisk management\b|磁盘管理/i },
  { label: '凭据管理器 / 安全提示', re: /\b(?:credential manager|user account control)\b|凭据管理器|用户帐户控制/i },
  { label: '系统终端 (cmd / PowerShell)', re: /\b(?:cmd\.exe|command prompt|windows powershell|powershell|wt\.exe)\b|命令提示符/i },
];

// Layer 2: High-risk keywords requiring explicit user confirmation (Freefall `decide/local.py`)
const HIGH_RISK_TEXT_PATTERNS = [
  {
    category: 'payment',
    label: '支付/转账/下单操作',
    re: /\b(?:pay(?:s|ing)?|payments?|checkout|purchas(?:e|es|ing)|buy(?:s|ing)?|transfer(?:s|ring)?|wires?|place\s+(?:an?\s+|the\s+|your\s+)?order|order\s+now)\b|支付|付款|转账|下单|确认购买|立即支付|结算|汇款|轉帳/i,
  },
  {
    category: 'credential',
    label: '密码/密钥/验证码等敏感凭据',
    re: /\b(?:passwords?|passcodes?|passphrases?|credentials?|(?:api|secret|private)\s+keys?|seed\s+phrase|mnemonic|cvv|cvc)\b|密码|密碼|私钥|私鑰|助记词|银行卡|支付密码/i,
  },
  {
    category: 'destructive_action',
    label: '不可逆删除或格式化描述',
    re: /\b(?:permanently\s+delete|empty\s+(?:the\s+)?trash|format\s+disk|wipe\s+all|factory\s+reset)\b|永久删除|清空回收站|格式化磁盘|恢复出厂|全部删除/i,
  },
];

// Shortcut classification (Freefall `gate.py`: WINDOWS_SAFE_COMBOS vs CONFIRM/CLOSE/SYSTEM/SEND)
const SAFE_SHORTCUTS = new Set([
  'ctrl+c',
  'ctrl+v',
  'ctrl+x',
  'ctrl+a',
  'ctrl+z',
  'ctrl+y',
  'ctrl+f',
  'ctrl+l',
  'ctrl+t',
  'ctrl+r',
  'ctrl+s',
  'ctrl+tab',
  'ctrl+shift+tab',
  'ctrl+shift+t',
  'ctrl+=',
  'ctrl+-',
  'alt+tab',
  'shift+tab',
  'tab',
  'escape',
  'esc',
  'up',
  'down',
  'left',
  'right',
  'home',
  'end',
  'pageup',
  'pagedown',
  'space',
  'backspace',
]);

const CONFIRM_SHORTCUTS = new Map([
  ['alt+f4', '关闭当前窗口或退出应用 (Alt+F4)'],
  ['ctrl+f4', '关闭当前标签页或文档 (Ctrl+F4)'],
  ['ctrl+w', '关闭当前标签页或窗口 (Ctrl+W)'],
  ['ctrl+q', '退出应用程序 (Ctrl+Q)'],
  ['shift+delete', '绕过回收站永久删除文件 (Shift+Delete)'],
  ['shift+del', '绕过回收站永久删除文件 (Shift+Delete)'],
  ['win+r', '打开 Windows 运行框 (Win+R)'],
  ['win+l', '锁定当前电脑会话 (Win+L)'],
  ['ctrl+enter', '可能触发发送消息/邮件 (Ctrl+Enter)'],
  ['ctrl+return', '可能触发发送消息/邮件 (Ctrl+Enter)'],
  ['alt+s', '可能触发发送邮件 (Alt+S)'],
  ['enter', '按下回车键可能提交表单或发送内容 (Enter)'],
  ['return', '按下回车键可能提交表单或发送内容 (Enter)'],
]);

export function normalizeShortcut(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const parts = raw
    .trim()
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (p === 'control') return 'ctrl';
      if (p === 'option') return 'alt';
      if (p === 'cmd' || p === 'meta' || p === 'super' || p === 'windows') return 'win';
      if (p === 'esc') return 'escape';
      if (p === 'return') return 'enter';
      if (p === 'del' || p === 'forwarddelete') return 'delete';
      return p;
    });
  if (parts.length === 0) return '';
  const modOrder = ['ctrl', 'alt', 'shift', 'win'];
  const mods = [];
  const keys = [];
  for (const p of parts) {
    if (modOrder.includes(p)) {
      if (!mods.includes(p)) mods.push(p);
    } else {
      keys.push(p);
    }
  }
  mods.sort((a, b) => modOrder.indexOf(a) - modOrder.indexOf(b));
  return [...mods, ...keys].join('+');
}

export function assessInputSafety({ windowQuery = '', text = '', shortcut = '', pressEnter = false } = {}) {
  const { raw, noCaret } = normalizeForSafety(text);
  const wq = String(windowQuery || '').trim();

  // 1. Check forbidden system/terminal windows when typing text
  if (raw.length > 0 && wq) {
    for (const rule of FORBIDDEN_WINDOW_PATTERNS) {
      if (rule.re.test(wq)) {
        return {
          verdict: 'deny',
          code: 'DENY_FORBIDDEN_WINDOW',
          reason: `安全拦截：禁止向高危系统/终端窗口「${rule.label}」自动输入文本。`,
        };
      }
    }
  }

  // 2. Check hard-deny destructive patterns (raw + caret-normalized)
  for (const rule of HARD_DENY_PATTERNS) {
    if (rule.re.test(raw) || rule.re.test(noCaret)) {
      return {
        verdict: 'deny',
        code: rule.code,
        reason: `安全拦截：检测到高危破坏性指令（${rule.label}），已强制拒绝执行。`,
      };
    }
  }

  // 3. Validate shortcut against allowlist & confirm list
  const normShortcut = normalizeShortcut(shortcut);
  if (shortcut && !normShortcut) {
    return {
      verdict: 'deny',
      code: 'DENY_INVALID_SHORTCUT',
      reason: '安全拦截：快捷键格式无效。',
    };
  }
  if (normShortcut) {
    if (CONFIRM_SHORTCUTS.has(normShortcut)) {
      return {
        verdict: 'confirm',
        code: 'CONFIRM_RISKY_SHORTCUT',
        reason: `高风险快捷键需二次确认：${CONFIRM_SHORTCUTS.get(normShortcut)}`,
        normalizedShortcut: normShortcut,
      };
    }
    if (!SAFE_SHORTCUTS.has(normShortcut)) {
      return {
        verdict: 'deny',
        code: 'DENY_UNSUPPORTED_SHORTCUT',
        reason: `安全拦截：快捷键「${normShortcut}」不在安全快捷键白名单内。`,
        normalizedShortcut: normShortcut,
      };
    }
  }

  // 4. High-risk text requiring explicit confirmation (payment / credential / delete)
  for (const rule of HIGH_RISK_TEXT_PATTERNS) {
    if (rule.re.test(raw) || rule.re.test(noCaret)) {
      return {
        verdict: 'confirm',
        code: `CONFIRM_${rule.category.toUpperCase()}`,
        reason: `高风险内容需二次确认：检测到「${rule.label}」。`,
        normalizedShortcut: normShortcut || undefined,
      };
    }
  }

  // 5. Line breaks or pressEnter can submit messages/forms (Freefall gate.py rule)
  if (LINE_BREAK_RE.test(raw)) {
    return {
      verdict: 'confirm',
      code: 'CONFIRM_MULTILINE_ENTER',
      reason: '输入文本包含换行符（会触发回车提交），需要主人二次确认。',
      normalizedShortcut: normShortcut || undefined,
    };
  }
  if (pressEnter) {
    return {
      verdict: 'confirm',
      code: 'CONFIRM_PRESS_ENTER',
      reason: '附带按下 Enter 提交键，可能触发发送或执行操作，需要主人二次确认。',
      normalizedShortcut: normShortcut || undefined,
    };
  }

  return {
    verdict: 'allow',
    code: 'ALLOW_SAFE',
    reason: '已通过 Freefall 风格安全门禁检查。',
    normalizedShortcut: normShortcut || undefined,
  };
}

// ---------------------------------------------------------------------------
// Sanitized PowerShell Helper (Opensky `windows.js` pattern)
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

function runPowerShellJson(script, payload = {}, { timeoutMs = 12000 } = {}) {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('Windows Computer-Use 工具仅支持在 Windows 宿主机运行。'));
  }

  const controller = new AbortController();
  activeControllers.add(controller);

  return new Promise((resolve, reject) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    let child = null;

    const cleanup = () => {
      clearTimeout(timer);
      activeControllers.delete(controller);
      if (child) activeChildren.delete(child);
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

    const onAbort = () => fail(new Error('EMERGENCY_STOP: 操作已被紧急停止'));
    controller.signal.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      fail(new Error(`Windows 辅助进程执行超时 (${timeoutMs}ms)`));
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
      activeChildren.add(child);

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
        // Parse the last JSON line in case .NET emits harmless warnings earlier
        const lines = trimmed.split(/\r?\n/).filter(Boolean);
        for (let i = lines.length - 1; i >= 0; i--) {
          try {
            return succeed(JSON.parse(lines[i]));
          } catch {}
        }
        try {
          return succeed(JSON.parse(trimmed));
        } catch (parseErr) {
          return fail(new Error(`无法解析 Windows 输出: ${parseErr.message}`));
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
// PowerShell + .NET Win32 / UIAutomation Scripts (constant strings, data via stdin)
// ---------------------------------------------------------------------------

const PS_LIST_WINDOWS = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$reqLine = [Console]::In.ReadLine()
$req = if ($reqLine) { ConvertFrom-Json -InputObject $reqLine } else { @{} }
$maxCount = if ($req.limit) { [Math]::Min(100, [Math]::Max(1, [int]$req.limit)) } else { 40 }
$filter = if ($req.filter) { [string]$req.filter } else { '' }

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public sealed class MossWindowInfo {
  public long hwnd;
  public int pid;
  public string processName;
  public string title;
  public bool isForeground;
  public bool isMinimized;
  public int x;
  public int y;
  public int width;
  public int height;
}

public static class MossWindowEnumerator {
  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [StructLayout(LayoutKind.Sequential)]
  struct RECT { public int Left, Top, Right, Bottom; }

  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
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

  public static List<MossWindowInfo> List(string filter, int limit) {
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch {}
    var result = new List<MossWindowInfo>();
    var fg = GetForegroundWindow();
    string needle = (filter ?? "").Trim().ToLowerInvariant();

    EnumWindows((hwnd, lParam) => {
      if (result.Count >= limit) return false;
      if (!IsWindowVisible(hwnd)) return true;
      int exStyle = GetWindowLong(hwnd, GWL_EXSTYLE);
      if ((exStyle & WS_EX_TOOLWINDOW) != 0) return true;

      int cloaked = 0;
      try {
        if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0) {
          return true;
        }
      } catch {}

      int len = GetWindowTextLengthW(hwnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowTextW(hwnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (string.IsNullOrEmpty(title)) return true;

      int pid = 0;
      GetWindowThreadProcessId(hwnd, out pid);
      string procName = "";
      try {
        using (var p = Process.GetProcessById(pid)) {
          procName = p.ProcessName;
        }
      } catch {
        procName = "unknown";
      }

      if (needle.Length > 0 &&
          title.ToLowerInvariant().IndexOf(needle, StringComparison.Ordinal) < 0 &&
          procName.ToLowerInvariant().IndexOf(needle, StringComparison.Ordinal) < 0) {
        return true;
      }

      RECT r;
      GetWindowRect(hwnd, out r);
      result.Add(new MossWindowInfo {
        hwnd = hwnd.ToInt64(),
        pid = pid,
        processName = procName,
        title = title,
        isForeground = hwnd == fg,
        isMinimized = IsIconic(hwnd),
        x = r.Left,
        y = r.Top,
        width = Math.Max(0, r.Right - r.Left),
        height = Math.Max(0, r.Bottom - r.Top)
      });
      return true;
    }, IntPtr.Zero);

    return result;
  }
}
'@

$list = [MossWindowEnumerator]::List($filter, $maxCount)
$payload = [PSCustomObject]@{
  count = $list.Count
  windows = @($list | ForEach-Object {
    [PSCustomObject]@{
      hwnd = $_.hwnd
      pid = $_.pid
      processName = $_.processName
      title = $_.title
      isForeground = $_.isForeground
      isMinimized = $_.isMinimized
      bounds = [PSCustomObject]@{ x = $_.x; y = $_.y; width = $_.width; height = $_.height }
    }
  })
}
[Console]::Out.WriteLine((ConvertTo-Json -InputObject $payload -Depth 5 -Compress))
`;

const PS_FOCUS_AND_TYPE = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$reqLine = [Console]::In.ReadLine()
$req = ConvertFrom-Json -InputObject $reqLine

$wpf = [IO.Path]::Combine([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory(), 'WPF')
$uiaRefs = @()
foreach ($lib in 'WindowsBase', 'UIAutomationTypes', 'UIAutomationClient') {
  $dll = [IO.Path]::Combine($wpf, $lib + '.dll')
  if (Test-Path $dll) {
    [void][Reflection.Assembly]::LoadFrom($dll)
    $uiaRefs += $dll
  }
}

Add-Type -ReferencedAssemblies $uiaRefs -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Automation;

public static class MossInputInjector {
  const int INPUT_KEYBOARD = 1;
  const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
  const uint KEYEVENTF_KEYUP = 0x0002;
  const uint KEYEVENTF_UNICODE = 0x0004;
  const int SW_RESTORE = 9;
  const int SW_SHOW = 5;
  static readonly UIntPtr MOSS_TAG = new UIntPtr(0x4D4F5353); // "MOSS"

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
    public ushort wVk;
    public ushort wScan;
    public uint dwFlags;
    public uint time;
    public UIntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct HARDWAREINPUT {
    public uint uMsg;
    public ushort wParamL, wParamH;
  }

  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out int pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  [DllImport("user32.dll")] static extern uint MapVirtualKeyW(uint uCode, uint uMapType);

  static readonly Dictionary<string, ushort> VkMap = new Dictionary<string, ushort>(StringComparer.OrdinalIgnoreCase) {
    {"ctrl", 0x11}, {"alt", 0x12}, {"shift", 0x10}, {"win", 0x5B},
    {"enter", 0x0D}, {"tab", 0x09}, {"escape", 0x1B}, {"space", 0x20},
    {"backspace", 0x08}, {"delete", 0x2E}, {"home", 0x24}, {"end", 0x23},
    {"pageup", 0x21}, {"pagedown", 0x22}, {"left", 0x25}, {"up", 0x26},
    {"right", 0x27}, {"down", 0x28}, {"=", 0xBB}, {"-", 0xBD},
    {"f1", 0x70}, {"f2", 0x71}, {"f3", 0x72}, {"f4", 0x73},
    {"f5", 0x74}, {"f6", 0x75}, {"f7", 0x76}, {"f8", 0x77},
    {"f9", 0x78}, {"f10", 0x79}, {"f11", 0x7A}, {"f12", 0x7B}
  };

  static readonly HashSet<ushort> ExtendedVks = new HashSet<ushort> {
    0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2E, 0x5B
  };

  static ushort ResolveVk(string key) {
    ushort vk;
    if (VkMap.TryGetValue(key, out vk)) return vk;
    if (key.Length == 1) {
      char c = char.ToUpperInvariant(key[0]);
      if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) return (ushort)c;
    }
    throw new ArgumentException("Unsupported key: " + key);
  }

  public static bool FocusWindow(long hwndVal) {
    IntPtr hwnd = new IntPtr(hwndVal);
    if (!IsWindow(hwnd)) return false;
    if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
    else ShowWindow(hwnd, SW_SHOW);

    int fgPid;
    IntPtr fg = GetForegroundWindow();
    uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out fgPid) : 0;
    uint curThread = GetCurrentThreadId();
    bool attached = false;
    try {
      if (fgThread != 0 && fgThread != curThread) {
        attached = AttachThreadInput(curThread, fgThread, true);
      }
      BringWindowToTop(hwnd);
      SetForegroundWindow(hwnd);
    } finally {
      if (attached) AttachThreadInput(curThread, fgThread, false);
    }
    Thread.Sleep(120);
    int targetPid, nowPid;
    GetWindowThreadProcessId(hwnd, out targetPid);
    IntPtr nowFg = GetForegroundWindow();
    if (nowFg == hwnd) return true;
    GetWindowThreadProcessId(nowFg, out nowPid);
    return targetPid > 0 && nowPid == targetPid;
  }

  public static bool IsFocusedElementPassword() {
    try {
      var focused = AutomationElement.FocusedElement;
      if (focused != null && focused.Current.IsPassword) return true;
    } catch {}
    return false;
  }

  static void Dispatch(List<INPUT> inputs) {
    if (inputs.Count == 0) return;
    var arr = inputs.ToArray();
    uint sent = SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT)));
    if (sent != (uint)arr.Length) {
      throw new InvalidOperationException("SendInput failed (" + sent + "/" + arr.Length + "); target window may be elevated (UIPI).");
    }
  }

  public static int TypeUnicode(string text) {
    if (string.IsNullOrEmpty(text)) return 0;
    var inputs = new List<INPUT>(text.Length * 2);
    foreach (char ch in text) {
      inputs.Add(new INPUT {
        type = INPUT_KEYBOARD,
        u = new InputUnion {
          ki = new KEYBDINPUT { wVk = 0, wScan = ch, dwFlags = KEYEVENTF_UNICODE, time = 0, dwExtraInfo = MOSS_TAG }
        }
      });
      inputs.Add(new INPUT {
        type = INPUT_KEYBOARD,
        u = new InputUnion {
          ki = new KEYBDINPUT { wVk = 0, wScan = ch, dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, time = 0, dwExtraInfo = MOSS_TAG }
        }
      });
    }
    Dispatch(inputs);
    return text.Length;
  }

  public static void SendShortcut(string combo) {
    if (string.IsNullOrWhiteSpace(combo)) return;
    var parts = combo.Split('+');
    var vks = new List<ushort>();
    foreach (var p in parts) {
      var trimmed = p.Trim();
      if (trimmed.Length > 0) vks.Add(ResolveVk(trimmed));
    }
    var down = new List<INPUT>();
    var up = new List<INPUT>();
    foreach (var vk in vks) {
      ushort scan = (ushort)(MapVirtualKeyW(vk, 0) & 0xFF);
      uint ext = ExtendedVks.Contains(vk) ? KEYEVENTF_EXTENDEDKEY : 0;
      down.Add(new INPUT {
        type = INPUT_KEYBOARD,
        u = new InputUnion { ki = new KEYBDINPUT { wVk = vk, wScan = scan, dwFlags = ext, time = 0, dwExtraInfo = MOSS_TAG } }
      });
    }
    for (int i = vks.Count - 1; i >= 0; i--) {
      ushort vk = vks[i];
      ushort scan = (ushort)(MapVirtualKeyW(vk, 0) & 0xFF);
      uint ext = ExtendedVks.Contains(vk) ? KEYEVENTF_EXTENDEDKEY : 0;
      up.Add(new INPUT {
        type = INPUT_KEYBOARD,
        u = new InputUnion { ki = new KEYBDINPUT { wVk = vk, wScan = scan, dwFlags = ext | KEYEVENTF_KEYUP, time = 0, dwExtraInfo = MOSS_TAG } }
      });
    }
    try {
      Dispatch(down);
      Thread.Sleep(25);
    } finally {
      try { Dispatch(up); } catch {}
    }
  }
}
'@

$focused = [MossInputInjector]::FocusWindow([long]$req.hwnd)
if (-not $focused) {
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject ([PSCustomObject]@{ ok = $false; error = '无法将目标窗口置顶聚焦（可能是提权窗口或窗口已关闭）' }) -Compress))
  exit 0
}

if (($req.text -or $req.shortcut) -and [MossInputInjector]::IsFocusedElementPassword()) {
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject ([PSCustomObject]@{ ok = $false; error = '安全拦截：当前焦点位于密码输入框，已拒绝自动输入。' }) -Compress))
  exit 0
}

$typedChars = 0
if ($req.text) {
  $typedChars = [MossInputInjector]::TypeUnicode([string]$req.text)
}
if ($req.shortcut) {
  [MossInputInjector]::SendShortcut([string]$req.shortcut)
}
if ($req.pressEnter) {
  [MossInputInjector]::SendShortcut('enter')
}

[Console]::Out.WriteLine((ConvertTo-Json -InputObject ([PSCustomObject]@{
  ok = $true
  focused = $true
  typedChars = $typedChars
  shortcutSent = [string]$req.shortcut
  enterSent = [bool]$req.pressEnter
}) -Compress))
`;

const PS_CAPTURE_SCREEN = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$reqLine = [Console]::In.ReadLine()
$req = ConvertFrom-Json -InputObject $reqLine
$outPath = [string]$req.outPath
$allMonitors = [bool]$req.allMonitors

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MossDpi {
  [DllImport("user32.dll")] public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr ctx);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static void Enable() {
    try {
      if (SetProcessDpiAwarenessContext(new IntPtr(-4)) != IntPtr.Zero) return;
    } catch {}
    try { SetProcessDPIAware(); } catch {}
  }
}
'@

[MossDpi]::Enable()

$bounds = if ($allMonitors) {
  [System.Windows.Forms.SystemInformation]::VirtualScreen
} else {
  [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
}

$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$gfx = [System.Drawing.Graphics]::FromImage($bmp)
try {
  $gfx.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bounds.Size, [System.Drawing.CopyPixelOperation]::SourceCopy)
  $dir = [IO.Path]::GetDirectoryName($outPath)
  if ($dir -and -not (Test-Path $dir)) { [void][IO.Directory]::CreateDirectory($dir) }
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
} finally {
  $gfx.Dispose()
  $bmp.Dispose()
}

$fi = Get-Item -LiteralPath $outPath
[Console]::Out.WriteLine((ConvertTo-Json -InputObject ([PSCustomObject]@{
  ok = $true
  path = $fi.FullName
  width = $bounds.Width
  height = $bounds.Height
  left = $bounds.Left
  top = $bounds.Top
  bytes = $fi.Length
}) -Compress))
`;

// ---------------------------------------------------------------------------
// OpenAI / DeepSeek Function-Calling Tool Definitions
// ---------------------------------------------------------------------------

export const COMPUTER_USE_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'pc_list_windows',
      description: '列出当前 Windows 桌面上所有可见的应用程序窗口及标题（安全只读操作）',
      parameters: {
        type: 'object',
        properties: {
          filter: {
            type: 'string',
            description: '可选：按窗口标题或进程名关键字过滤，例如 notepad、chrome、微信',
          },
          limit: {
            type: 'number',
            description: '可选：最多返回多少个窗口，默认 25，上限 100',
          },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_open_target',
      description: '在 Windows 电脑上安全打开白名单内的常用应用（如 notepad、calc、explorer、edge、chrome、vscode、desktop、downloads）或 https:// 网页链接',
      parameters: {
        type: 'object',
        properties: {
          target: {
            type: 'string',
            description: '安全应用名称（如 notepad、calc、explorer、edge、vscode）或完整 https:// 网址',
          },
          dryRun: {
            type: 'boolean',
            description: '可选：true 表示仅校验并演练计划，不实际启动程序或网页',
          },
        },
        required: ['target'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_focus_and_type',
      description: '将匹配的 Windows 窗口置顶聚焦，并可选输入文本或发送安全快捷键。内置 Freefall 风格安全门禁与 dryRun 演练模式，自动拦截破坏性命令/删除/格式化/支付等高危操作。',
      parameters: {
        type: 'object',
        properties: {
          windowQuery: {
            type: 'string',
            description: '要聚焦的窗口标题或进程名关键字（如 Notepad、记事本、Edge）。留空则匹配当前前台窗口。',
          },
          text: {
            type: 'string',
            description: '可选：要输入的纯文本内容（支持中英文 Unicode，禁止危险命令）',
          },
          shortcut: {
            type: 'string',
            description: '可选：安全快捷键组合，例如 ctrl+c、ctrl+v、ctrl+a、ctrl+s、ctrl+f、tab、escape',
          },
          pressEnter: {
            type: 'boolean',
            description: '可选：是否在输入后按下 Enter（属于高风险动作，需要 confirmed: true）',
          },
          dryRun: {
            type: 'boolean',
            description: '可选：true 表示演练模式，校验窗口与安全门禁但不注入任何真实键盘输入',
          },
          confirmed: {
            type: 'boolean',
            description: '可选：仅在主人已明确口头/界面二次确认高风险操作（如发送/回车/关闭）时设为 true',
          },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_capture_screen',
      description: '截取当前 Windows 桌面清晰画面并保存到 server/data/last-screen.png 供后续检查',
      parameters: {
        type: 'object',
        properties: {
          allMonitors: {
            type: 'boolean',
            description: '可选：true 截取全部多显示器虚拟桌面，false（默认）截取主显示器',
          },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_emergency_stop',
      description: '立即触发 Freefall 风格急停开关，中止所有正在执行或排队的电脑操控任务并锁定后续写入操作',
      parameters: {
        type: 'object',
        properties: {
          reason: {
            type: 'string',
            description: '可选：触发急停的原因说明',
          },
        },
        required: [],
      },
    },
  },
];

// ---------------------------------------------------------------------------
// Individual Tool Implementations
// ---------------------------------------------------------------------------

function validateHttpsUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!/^https:\/\//i.test(trimmed)) return { isUrl: false };
  // Freefall open_links.py style strict validation: no spaces, quotes, backslashes, angle brackets, control chars, or @ in netloc
  if (/[\s\\"<>]/.test(trimmed) || /[\x00-\x1f\x7f]/.test(trimmed)) {
    return { isUrl: true, valid: false, error: 'URL 包含非法空白或控制字符，已拒绝打开。' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { isUrl: true, valid: false, error: '仅允许打开 https:// 加密链接。' };
    }
    if (!parsed.hostname || parsed.username || parsed.password || trimmed.includes('@')) {
      return { isUrl: true, valid: false, error: 'URL 缺少合法主机名或包含不允许的身份认证段。' };
    }
    return { isUrl: true, valid: true, url: parsed.toString() };
  } catch {
    return { isUrl: true, valid: false, error: 'URL 格式无效，已拒绝打开。' };
  }
}

function spawnDetached(exe, args) {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(exe, args, {
        detached: true,
        stdio: 'ignore',
        shell: false,
      });
      child.once('error', () => reject(new Error(`无法启动目标程序: ${path.win32.basename(exe)}`)));
      child.once('spawn', () => {
        child.unref();
        resolve({ pid: child.pid });
      });
    } catch (err) {
      reject(err);
    }
  });
}

async function handleListWindows(args = {}) {
  const filter = typeof args.filter === 'string' ? args.filter.trim() : '';
  const limit = Number.isFinite(Number(args.limit)) ? Math.min(100, Math.max(1, Number(args.limit))) : 25;
  const data = await runPowerShellJson(PS_LIST_WINDOWS, { filter, limit });
  const windows = Array.isArray(data.windows) ? data.windows : [];
  return {
    ok: true,
    count: windows.length,
    windows,
    emergencyStopped: killSwitchState.stopped,
    actionBadge: `已读取 ${windows.length} 个桌面窗口`,
  };
}

async function handleOpenTarget(args = {}) {
  if (killSwitchState.stopped) {
    return {
      ok: false,
      code: 'EMERGENCY_STOPPED',
      error: `电脑操控处于急停锁定状态（原因：${killSwitchState.reason || '用户触发急停'}），请先解除急停再继续。`,
      actionBadge: '急停锁定中',
    };
  }

  const rawTarget = String(args.target || '').trim();
  const dryRun = Boolean(args.dryRun);
  if (!rawTarget) {
    return { ok: false, code: 'INVALID_ARGS', error: '缺少 target 参数（安全应用名或 https:// 网址）。' };
  }

  // Explicitly refuse unsafe schemes (file:, javascript:, cmd:, ms-msdt:, etc.)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawTarget)) {
    if (!/^https:\/\//i.test(rawTarget)) {
      return {
        ok: false,
        blocked: true,
        code: 'DENY_SCHEME',
        error: '安全拦截：出于安全考虑，仅允许打开 https:// 协议链接，已拒绝非 HTTPS 协议。',
        actionBadge: '高危协议已拦截',
      };
    }
    const urlCheck = validateHttpsUrl(rawTarget);
    if (!urlCheck.valid) {
      return { ok: false, blocked: true, code: 'INVALID_URL', error: urlCheck.error, actionBadge: '非法网址已拦截' };
    }
    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        targetType: 'https_url',
        target: urlCheck.url,
        plannedCommand: `explorer.exe ${urlCheck.url}`,
        actionBadge: '演练：准备打开 HTTPS 链接',
      };
    }
    await spawnDetached(EXPLORER_EXE, [urlCheck.url]);
    return {
      ok: true,
      targetType: 'https_url',
      target: urlCheck.url,
      actionBadge: `已打开网页 ${new URL(urlCheck.url).hostname}`,
    };
  }

  // Block dangerous system shells/utilities explicitly
  const lower = rawTarget.toLowerCase();
  if (BLOCKED_EXECUTABLES.has(lower) || /[\\/:*?"<>|;&`]/.test(rawTarget)) {
    return {
      ok: false,
      blocked: true,
      code: 'DENY_UNSAFE_APP',
      error: `安全拦截：禁止通过 pc_open_target 启动「${rawTarget}」或包含路径/命令字符的目标。`,
      actionBadge: '高危程序已拦截',
    };
  }

  const entry = APP_ALIAS_MAP.get(lower);
  if (!entry) {
    return {
      ok: false,
      blocked: true,
      code: 'APP_NOT_ALLOWLISTED',
      error: `目标「${rawTarget}」不在安全应用白名单中。可用应用：${Object.keys(SAFE_APPS).join(', ')}。`,
      allowedApps: Object.keys(SAFE_APPS),
      actionBadge: '非白名单应用已拦截',
    };
  }

  if (entry.folder) {
    const dir = entry.folder();
    if (!fs.existsSync(dir)) {
      return { ok: false, code: 'FOLDER_NOT_FOUND', error: `未找到用户文件夹：${entry.label}` };
    }
    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        targetType: 'folder',
        app: entry.key,
        label: entry.label,
        resolvedPath: dir,
        actionBadge: `演练：准备打开 ${entry.label}`,
      };
    }
    await spawnDetached(EXPLORER_EXE, [dir]);
    return {
      ok: true,
      targetType: 'folder',
      app: entry.key,
      label: entry.label,
      actionBadge: `已打开 ${entry.label}`,
    };
  }

  const candidates = entry.resolve(process.env);
  const exePath = candidates.find(isRealRegularFile);
  if (!exePath) {
    return {
      ok: false,
      code: 'APP_NOT_INSTALLED',
      error: `未在标准 Windows 安装路径找到 ${entry.label}。`,
    };
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      targetType: 'app',
      app: entry.key,
      label: entry.label,
      resolvedPath: exePath,
      actionBadge: `演练：准备打开 ${entry.label}`,
    };
  }

  await spawnDetached(exePath, []);
  return {
    ok: true,
    targetType: 'app',
    app: entry.key,
    label: entry.label,
    actionBadge: `已打开 ${entry.label}`,
  };
}

async function handleFocusAndType(args = {}) {
  if (killSwitchState.stopped) {
    return {
      ok: false,
      code: 'EMERGENCY_STOPPED',
      error: `电脑操控处于急停锁定状态（原因：${killSwitchState.reason || '用户触发急停'}），请先解除急停再继续。`,
      actionBadge: '急停锁定中',
    };
  }

  const windowQuery = typeof args.windowQuery === 'string' ? args.windowQuery.trim() : '';
  const text = typeof args.text === 'string' ? args.text : '';
  const shortcut = typeof args.shortcut === 'string' ? args.shortcut.trim() : '';
  const pressEnter = Boolean(args.pressEnter);
  const dryRun = Boolean(args.dryRun);
  const confirmed = Boolean(args.confirmed);

  if (text.length > 2000) {
    return {
      ok: false,
      blocked: true,
      code: 'TEXT_TOO_LONG',
      error: '安全拦截：单次输入文本超过 2000 字符上限。',
      actionBadge: '超长输入已拦截',
    };
  }

  // Step 1: Run Freefall-style safety gate BEFORE touching any window
  const safety = assessInputSafety({ windowQuery, text, shortcut, pressEnter });
  if (safety.verdict === 'deny') {
    return {
      ok: false,
      blocked: true,
      dryRun,
      safety,
      error: safety.reason,
      actionBadge: '高危操作已拦截',
    };
  }

  // Step 2: Locate matching live window via read-only Win32 enumeration
  const listed = await runPowerShellJson(PS_LIST_WINDOWS, { filter: '', limit: 60 });
  const windows = Array.isArray(listed.windows) ? listed.windows : [];

  let matchedWindow = null;
  if (windowQuery) {
    const needle = windowQuery.toLowerCase();
    matchedWindow =
      windows.find((w) => w.title.toLowerCase().includes(needle) || w.processName.toLowerCase().includes(needle)) ||
      null;
  } else {
    matchedWindow = windows.find((w) => w.isForeground) || windows[0] || null;
  }

  // Also check matched window's real title/process against forbidden system windows
  if (matchedWindow && text.length > 0) {
    const realWinSafety = assessInputSafety({
      windowQuery: `${matchedWindow.processName} ${matchedWindow.title}`,
      text,
      shortcut,
      pressEnter,
    });
    if (realWinSafety.verdict === 'deny') {
      return {
        ok: false,
        blocked: true,
        dryRun,
        safety: realWinSafety,
        matchedWindow,
        error: realWinSafety.reason,
        actionBadge: '高危窗口已拦截',
      };
    }
  }

  const plannedActions = [];
  if (matchedWindow) {
    plannedActions.push(`focus(${matchedWindow.processName}: "${matchedWindow.title}", hwnd=${matchedWindow.hwnd})`);
  } else if (windowQuery) {
    plannedActions.push(`focus(unresolved: "${windowQuery}")`);
  }
  if (text) plannedActions.push(`type(${text.length} chars)`);
  if (safety.normalizedShortcut) plannedActions.push(`shortcut(${safety.normalizedShortcut})`);
  if (pressEnter) plannedActions.push('shortcut(enter)');

  // Step 3: Dry-run mode returns full verification plan without injecting any OS events
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      injected: false,
      windowFound: Boolean(matchedWindow),
      matchedWindow,
      requiresConfirmation: safety.verdict === 'confirm',
      safety,
      plannedActions,
      actionBadge: matchedWindow
        ? `演练通过：${matchedWindow.processName}（未注入输入）`
        : '演练完成（未匹配到目标窗口）',
    };
  }

  // Step 4: Enforce confirmation gate for live high-risk actions
  if (safety.verdict === 'confirm' && !confirmed) {
    return {
      ok: false,
      requiresConfirmation: true,
      safety,
      matchedWindow,
      plannedActions,
      error: `${safety.reason} 请在主人确认后以 confirmed: true 重新调用。`,
      actionBadge: '等待主人二次确认',
    };
  }

  if (!matchedWindow) {
    return {
      ok: false,
      code: 'WINDOW_NOT_FOUND',
      error: windowQuery
        ? `未找到标题或进程名包含「${windowQuery}」的可见窗口。`
        : '当前桌面没有可聚焦的可见窗口。',
      actionBadge: '未找到目标窗口',
    };
  }

  // Step 5: Live Win32 focus + UIA password-field check + SendInput execution
  const execRes = await runPowerShellJson(PS_FOCUS_AND_TYPE, {
    hwnd: matchedWindow.hwnd,
    text,
    shortcut: safety.normalizedShortcut || '',
    pressEnter,
  });

  if (!execRes?.ok) {
    return {
      ok: false,
      matchedWindow,
      error: execRes?.error || '聚焦或输入执行失败。',
      actionBadge: '电脑输入失败',
    };
  }

  return {
    ok: true,
    dryRun: false,
    injected: true,
    matchedWindow,
    typedChars: execRes.typedChars || 0,
    shortcutSent: execRes.shortcutSent || null,
    enterSent: Boolean(execRes.enterSent),
    safety,
    actionBadge: text
      ? `已向 ${matchedWindow.processName} 输入 ${execRes.typedChars} 字`
      : safety.normalizedShortcut
        ? `已向 ${matchedWindow.processName} 发送 ${safety.normalizedShortcut}`
        : `已聚焦 ${matchedWindow.processName}`,
  };
}

async function handleCaptureScreen(args = {}) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const allMonitors = Boolean(args.allMonitors);
  const res = await runPowerShellJson(PS_CAPTURE_SCREEN, {
    outPath: SCREENSHOT_PATH,
    allMonitors,
  });

  if (!res?.ok) {
    return { ok: false, error: res?.error || '桌面截图失败。', actionBadge: '截图失败' };
  }

  return {
    ok: true,
    path: res.path || SCREENSHOT_PATH,
    relativePath: 'server/data/last-screen.png',
    width: res.width,
    height: res.height,
    bytes: res.bytes,
    capturedAt: new Date().toISOString(),
    actionBadge: `已截屏 (${res.width}×${res.height})`,
  };
}

function handleEmergencyStop(args = {}) {
  const reason = String(args.reason || '主人或系统触发紧急停止').trim();
  const abortedActions = activeControllers.size;
  for (const controller of Array.from(activeControllers)) {
    try {
      controller.abort();
    } catch {}
  }

  let killedProcesses = 0;
  for (const child of Array.from(activeChildren)) {
    try {
      if (child.exitCode === null) {
        child.kill();
        killedProcesses++;
      }
    } catch {}
  }

  killSwitchState.stopped = true;
  killSwitchState.reason = reason;
  killSwitchState.stoppedAt = new Date().toISOString();
  killSwitchState.totalStops += 1;

  return {
    ok: true,
    stopped: true,
    abortedActions,
    killedProcesses,
    reason,
    stoppedAt: killSwitchState.stoppedAt,
    actionBadge: '已触发电脑操控急停',
  };
}

// ---------------------------------------------------------------------------
// Unified Tool Executor with Authorization Gate
// ---------------------------------------------------------------------------

/**
 * Execute a Moss Windows Computer-Use tool.
 *
 * @param {string} name - Tool name from COMPUTER_USE_TOOL_DEFS
 * @param {object} [args={}] - Tool call arguments
 * @param {object} [permissions={}] - Either `profile.permissions` or full `profile` object
 */
export async function executeComputerUseTool(name, args = {}, permissions = {}) {
  const perms =
    permissions?.permissions && typeof permissions.permissions === 'object'
      ? permissions.permissions
      : permissions || {};

  // Kill switch is ALWAYS available regardless of permission toggle
  if (name === 'pc_emergency_stop') {
    return handleEmergencyStop(args);
  }

  // Split read-only desktop perception (`pcReadScreen`, default ON) vs. mutating PC control (`computerControl`, default OFF)
  const isReadOnlyTool = name === 'pc_list_windows' || name === 'pc_capture_screen';
  if (isReadOnlyTool) {
    if (!perms.pcReadScreen && !perms.computerControl) {
      return {
        ok: false,
        denied: true,
        code: 'PERMISSION_DENIED',
        error: '未获得「查看桌面窗口与截屏 (pcReadScreen)」授权，请主人在设置中开启后再读取桌面信息。',
        actionBadge: '桌面只读未授权',
      };
    }
  } else if (!perms.computerControl) {
    return {
      ok: false,
      denied: true,
      code: 'PERMISSION_DENIED',
      error: '未获得「电脑操控 (computerControl)」授权，请主人在设置中开启后再执行打开程序或输入操作。',
      actionBadge: '电脑操控未授权',
    };
  }

  try {
    switch (name) {
      case 'pc_list_windows':
        return await handleListWindows(args);
      case 'pc_open_target':
        return await handleOpenTarget(args);
      case 'pc_focus_and_type':
        return await handleFocusAndType(args);
      case 'pc_capture_screen':
        return await handleCaptureScreen(args);
      default:
        return {
          ok: false,
          code: 'UNKNOWN_TOOL',
          error: `未知的电脑操控工具: ${name}`,
        };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'EXECUTION_ERROR',
      error: err?.message || String(err),
      actionBadge: '电脑操控执行异常',
    };
  }
}
