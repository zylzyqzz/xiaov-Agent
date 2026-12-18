import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Moss Workspace Files & Local Code Execution Tools
 *
 * Pure Node.js ES Module (zero external npm dependencies, zero DashScope calls).
 *
 * Security model:
 * - Granular permissions:
 *     - `permissions.fileRead`  (default ON)  -> `file_list_and_search`, `file_read_text`
 *     - `permissions.fileWrite` (default OFF) -> `file_write_text`
 *     - `permissions.codeExec`  (default OFF) -> `code_run_command`
 * - Strict path confinement to allowed roots with symlink/realpath escape prevention.
 * - Hard secret-file guard blocking `.env`, `*.pem`, `*.key`, `id_rsa`, `credentials`, etc.
 * - Freefall-style destructive command blocklist + Opensky-style sanitized child env + 15s cap.
 */

export const PROJECT_ROOT = path.resolve(import.meta.dirname, '..', '..');

const HOME_DIR = os.homedir();
const DESKTOP_DIR = path.join(HOME_DIR, 'Desktop');
const DOCUMENTS_DIR = path.join(HOME_DIR, 'Documents');
const DOWNLOADS_DIR = path.join(HOME_DIR, 'Downloads');

export const ALLOWED_READ_ROOTS = Object.freeze({
  workspace: PROJECT_ROOT,
  desktop: DESKTOP_DIR,
  documents: DOCUMENTS_DIR,
  downloads: DOWNLOADS_DIR,
});

export const ALLOWED_WRITE_ROOTS = Object.freeze({
  workspace: PROJECT_ROOT,
  desktop: DESKTOP_DIR,
  documents: DOCUMENTS_DIR,
});

const MAX_READ_BYTES = 12 * 1024; // 12 KB max returned slice
const MAX_READ_SOURCE_BYTES = 2 * 1024 * 1024; // 2 MB cap before line slicing
const MAX_WRITE_BYTES = 256 * 1024; // 256 KB max single write
const MAX_SEARCH_FILE_BYTES = 512 * 1024; // 512 KB cap per file during text search
const MAX_SCAN_ENTRIES = 2500;
const MAX_CMD_TIMEOUT_MS = 15_000;
const MAX_CMD_OUTPUT_BYTES = 12 * 1024;

const COMSPEC_EXE =
  process.platform === 'win32'
    ? process.env.ComSpec ||
      path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe')
    : '/bin/sh';

const TASKKILL_EXE = path.win32.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'taskkill.exe'
);

// ---------------------------------------------------------------------------
// Path Confinement, Blocked Directories & Secret / Executable Guards
// ---------------------------------------------------------------------------

const SKIPPED_DIR_NAMES = new Set([
  '.git',
  'node_modules',
  '$recycle.bin',
  'system volume information',
]);

const BLOCKED_PATH_SEGMENTS = new Set([
  '.git',
  'node_modules',
  '.ssh',
  '.aws',
  '.gnupg',
  '.kube',
  '.azure',
  '$recycle.bin',
  'system volume information',
]);

const SYSTEM_DIR_PREFIXES = (
  process.platform === 'win32'
    ? [
        process.env.SystemRoot || 'C:\\Windows',
        process.env.ProgramFiles || 'C:\\Program Files',
        process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
        process.env.ProgramData || 'C:\\ProgramData',
        'C:\\Recovery',
        'C:\\$Recycle.Bin',
        'C:\\System Volume Information',
        path.join(HOME_DIR, 'AppData'),
      ]
    : ['/etc', '/sys', '/proc', '/dev', '/boot', '/bin', '/sbin', '/usr/bin', '/usr/sbin', '/root']
)
  .filter(Boolean)
  .map((p) => path.resolve(p));

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.ico',
  '.tif',
  '.tiff',
  '.mp3',
  '.wav',
  '.ogg',
  '.flac',
  '.m4a',
  '.mp4',
  '.mov',
  '.avi',
  '.mkv',
  '.webm',
  '.pdf',
  '.zip',
  '.gz',
  '.tar',
  '.7z',
  '.rar',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.bin',
  '.wasm',
  '.class',
  '.pyc',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.sqlite',
  '.db',
]);

const SECRET_EXTENSIONS = new Set([
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.jks',
  '.keystore',
  '.kdbx',
  '.ppk',
]);

const SECRET_EXACT_BASENAMES = new Set([
  '.env',
  'id_rsa',
  'id_ed25519',
  'id_dsa',
  'id_ecdsa',
  'authorized_keys',
  '.npmrc',
  '.pypirc',
  '.netrc',
  '.git-credentials',
  '.htpasswd',
]);

const SECRET_NAME_RE =
  /(?:^|[._-])(?:credentials?|secrets?|passwd|shadow|private[_-]?key|service[_-]?account|api[_-]?keys?|access[_-]?tokens?)(?:[._-]|$)/i;

const EXECUTABLE_WRITE_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.ps1',
  '.psm1',
  '.psd1',
  '.com',
  '.msi',
  '.msp',
  '.scr',
  '.vbs',
  '.vbe',
  '.wsf',
  '.wsh',
  '.hta',
  '.dll',
  '.sys',
  '.reg',
  '.lnk',
  '.sh',
  '.jar',
]);

function normalizeForCompare(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isWithinDirectory(candidatePath, rootPath) {
  const rel = path.relative(normalizeForCompare(rootPath), normalizeForCompare(candidatePath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function safeRealpath(targetPath) {
  try {
    return fs.realpathSync.native(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function resolveExistingAncestorRealpath(targetPath) {
  let curr = path.resolve(targetPath);
  while (true) {
    if (fs.existsSync(curr)) {
      return {
        ancestor: curr,
        realAncestor: safeRealpath(curr),
        remainder: path.relative(curr, path.resolve(targetPath)),
      };
    }
    const parent = path.dirname(curr);
    if (parent === curr) {
      return { ancestor: curr, realAncestor: curr, remainder: '' };
    }
    curr = parent;
  }
}

function hasBlockedSegment(targetPath) {
  const segments = path
    .resolve(targetPath)
    .split(/[\\/]+/)
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  for (const seg of segments) {
    if (BLOCKED_PATH_SEGMENTS.has(seg)) {
      return seg;
    }
  }
  return null;
}

function isSystemDirectoryPath(targetPath) {
  for (const sysDir of SYSTEM_DIR_PREFIXES) {
    if (isWithinDirectory(targetPath, sysDir)) {
      return true;
    }
  }
  return false;
}

/**
 * Check whether a path targets a secret / credential file that must never be read or written.
 */
export function isSecretFilePath(filePath) {
  const raw = String(filePath || '').trim();
  if (!raw) return false;
  const resolved = path.resolve(raw);
  const base = path.basename(resolved).toLowerCase();
  const ext = path.extname(base).toLowerCase();

  if (base === '.env' || base.startsWith('.env.')) return true;
  if (SECRET_EXACT_BASENAMES.has(base)) return true;
  if (base.startsWith('id_rsa') || base.startsWith('id_ed25519') || base.startsWith('id_ecdsa')) {
    return true;
  }
  if (SECRET_EXTENSIONS.has(ext)) return true;
  if (SECRET_NAME_RE.test(base)) return true;

  const segments = resolved
    .split(/[\\/]+/)
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  if (segments.some((s) => s === '.ssh' || s === '.aws' || s === '.gnupg' || s === '.kube')) {
    return true;
  }

  return false;
}

function resolveCandidatePath(inputPath, rootKey, allowedRoots) {
  const normalizedRootKey = String(rootKey || 'workspace').trim().toLowerCase();
  const baseRoot = allowedRoots[normalizedRootKey] || allowedRoots.workspace || PROJECT_ROOT;
  const raw = typeof inputPath === 'string' ? inputPath.trim() : '';

  if (!raw) {
    return path.resolve(baseRoot);
  }

  if (raw.includes('\0')) {
    return null;
  }

  if (raw === '~' || raw.startsWith('~/') || raw.startsWith('~\\')) {
    return path.resolve(HOME_DIR, raw.slice(2));
  }

  if (path.isAbsolute(raw)) {
    return path.resolve(raw);
  }

  // Friendly root aliases when caller passes "desktop/notes.md" or "Desktop"
  const aliasMatch = raw.match(/^(workspace|project|desktop|documents|downloads)(?:[\\/](.*))?$/i);
  if (aliasMatch) {
    const alias = aliasMatch[1].toLowerCase() === 'project' ? 'workspace' : aliasMatch[1].toLowerCase();
    if (allowedRoots[alias]) {
      const rest = aliasMatch[2] || '';
      const candidateFromProject = path.resolve(PROJECT_ROOT, raw);
      if (alias === 'workspace' || !fs.existsSync(candidateFromProject)) {
        return path.resolve(allowedRoots[alias], rest);
      }
    }
  }

  return path.resolve(baseRoot, raw);
}

function validateAllowedPath(inputPath, rootKey, allowedRoots, { checkWrite = false } = {}) {
  const resolved = resolveCandidatePath(inputPath, rootKey, allowedRoots);
  if (!resolved) {
    return {
      ok: false,
      blocked: true,
      code: 'INVALID_PATH',
      error: '路径包含非法空字符。',
      actionBadge: '非法路径已拦截',
    };
  }

  if (isSystemDirectoryPath(resolved)) {
    return {
      ok: false,
      blocked: true,
      code: 'SYSTEM_DIR_DENIED',
      error: `安全拦截：禁止访问系统目录 (${resolved})。`,
      actionBadge: '系统目录已拦截',
    };
  }

  const blockedSeg = hasBlockedSegment(resolved);
  if (blockedSeg) {
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_DIRECTORY',
      error: `安全拦截：禁止访问受保护目录 (${blockedSeg})。`,
      actionBadge: `已拦截 ${blockedSeg}`,
    };
  }

  const entries = Object.entries(allowedRoots);
  let matchedRoot = null;
  for (const [key, rootPath] of entries) {
    if (isWithinDirectory(resolved, rootPath)) {
      matchedRoot = { key, rootPath };
      break;
    }
  }

  if (!matchedRoot) {
    const allowedList = entries.map(([k, p]) => `${k}(${p})`).join(', ');
    return {
      ok: false,
      blocked: true,
      code: 'PATH_OUTSIDE_ALLOWED_ROOTS',
      error: `安全拦截：目标路径不在允许的${checkWrite ? '写入' : '访问'}目录范围内 (${allowedList})。`,
      actionBadge: '越界路径已拦截',
    };
  }

  // Symlink / junction escape check against real filesystem path
  const realRoot = safeRealpath(matchedRoot.rootPath);
  const { realAncestor, remainder } = resolveExistingAncestorRealpath(resolved);
  const effectiveReal = remainder ? path.resolve(realAncestor, remainder) : realAncestor;

  if (isSystemDirectoryPath(effectiveReal) || !isWithinDirectory(effectiveReal, realRoot)) {
    return {
      ok: false,
      blocked: true,
      code: 'SYMLINK_ESCAPE_DENIED',
      error: '安全拦截：检测到符号链接指向允许目录之外。',
      actionBadge: '符号链接越界已拦截',
    };
  }

  const relativePath = path.relative(matchedRoot.rootPath, resolved).replace(/\\/g, '/') || '.';

  return {
    ok: true,
    resolvedPath: resolved,
    realPath: effectiveReal,
    rootKey: matchedRoot.key,
    rootPath: matchedRoot.rootPath,
    relativePath,
  };
}

function isLikelyBinaryBuffer(buf) {
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Freefall-Style Destructive Command Safety Gate
// ---------------------------------------------------------------------------

const INVISIBLE_RE = /[\u00ad\u034f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

function normalizeCommandForSafety(command) {
  let out = String(command || '').replace(INVISIBLE_RE, '');
  out = out.replace(/\$\{IFS\}|\$IFS/g, ' ');
  out = out.replace(/\\\r?\n/g, '');
  out = out.replace(/\\(?=[A-Za-z0-9])/g, '');
  const noCaret = out.replace(/(?<!["'/])\^/g, '');
  return { raw: out, noCaret };
}

const DESTRUCTIVE_COMMAND_PATTERNS = [
  {
    code: 'DENY_UNIX_DESTRUCTIVE',
    label: '破坏性 Unix/Shell 删除或提权指令 (rm -rf / sudo / mkfs / dd)',
    re: /(?:^|[\s;&|(`'"])(?:rm\s+(?:-[a-z]*[rf][a-z]*|--(?:recursive|force)\b)|sudo\b|su\s+-|mkfs(?:\.\w+)?\b|dd\s+if=|:\(\)\s*\{|shred\b|wipefs\b|diskutil\s+erase|csrutil\s+disable|chmod\s+(?:-R\s+)?777\s+\/|chown\s+-R\s+[^\s]+\s+\/)/i,
  },
  {
    code: 'DENY_WINDOWS_DESTRUCTIVE',
    label: '破坏性 Windows 删除/格式化/关机/注册表指令',
    re: /(?:^|[;&|('"\r\n]|\b(?:cmd|powershell|pwsh)(?:\.exe)?\s+(?:[/-][\w:]+\s+)*|\b(?:start-process|saps|start)\s+['"]?)\s*@?(?:[a-z]:[^\s;&|"'<>]*[\\/])?(?:(?:del|erase|rd|rmdir|deltree|diskpart|shutdown|taskkill|bcdedit|cipher\s+\/w|remove-item|ri|clear-disk|initialize-disk|format-volume|remove-partition|remove-volume|stop-computer|restart-computer|stop-process|invoke-expression|iex|takeown)(?:\.exe)?(?=[\s/;"'(]|$)|\[scriptblock\]::create\s*\(|format(?:\.com|\.exe)?(?=\s+(?:[a-z]:|\/)|$)|sc(?:\.exe)?\s+delete\b|reg(?:\.exe)?\s+(?:delete|import|restore|add)\b|vssadmin(?:\.exe)?\s+delete\b|wmic(?:\.exe)?\s+shadowcopy\b[^\r\n]*\bdelete\b|net(?:\.exe)?\s+(?:user|localgroup)\b)/i,
  },
  {
    code: 'DENY_REMOTE_SCRIPT_PIPE',
    label: '远端下载并管道执行脚本 (curl/wget/iwr | shell)',
    re: /\b(?:curl|wget|invoke-webrequest|iwr|irm|invoke-restmethod)\b[^\r\n]*?(?:\||>\()\s*(?:[\w./-]*\/)?(?:(?:ba|z|da|k|a)?sh|fish|pwsh|powershell|iex|invoke-expression|python[0-9.]*|node(?:js)?|perl)\b/i,
  },
  {
    code: 'DENY_POWERSHELL_ENCODED',
    label: 'PowerShell 编码载荷 (-EncodedCommand)',
    re: /\b(?:powershell|pwsh)(?:\.exe)?\b[^\r\n]*\s[-/–—]e(?:c|n(?:c(?:o(?:d(?:ed?\w*)?)?)?)?)?(?=\s|$)/i,
  },
  {
    code: 'DENY_DEFENDER_OR_FIREWALL_TAMPER',
    label: '篡改系统安全防护或防火墙',
    re: /\b(?:(?:set|add)-mppreference\b[^\r\n]*\s[-–—](?:d\w*|exclusion\w*)|netsh\b[^\r\n]*\badvfirewall\b[^\r\n]*\boff\b)/i,
  },
  {
    code: 'DENY_SQL_DESTRUCTIVE',
    label: '高危数据库删表/删库指令',
    re: /\b(?:drop\s+(?:table|database|schema)|truncate\s+table)\b/i,
  },
  {
    code: 'DENY_GIT_DESTRUCTIVE',
    label: '破坏性 Git 强制覆盖/清理指令',
    re: /\bgit\s+(?:push\b[^\r\n]*(?:--force\b|-f\b)|reset\s+--hard\b|clean\s+-[a-z]*f)/i,
  },
  {
    code: 'DENY_SECRET_FILE_ACCESS',
    label: '通过命令行读取敏感密钥文件 (.env / .pem / .key / id_rsa)',
    re: /(?:^|[\s"'\\/])(?:\.env(?:\.[a-z0-9._-]+)?|id_rsa(?:\.\w+)?|id_ed25519(?:\.\w+)?|[^\s"'\\/]+\.(?:pem|key|p12|pfx|kdbx))(?:[\s"'`;&|]|$)/i,
  },
];

/**
 * Assess whether a shell command is safe to run in `code_run_command`.
 */
export function assessCommandSafety(command) {
  const text = String(command || '').trim();
  if (!text) {
    return { ok: false, code: 'EMPTY_COMMAND', reason: '命令不能为空。' };
  }
  if (text.length > 1000) {
    return { ok: false, code: 'COMMAND_TOO_LONG', reason: '单条命令长度超过 1000 字符安全上限。' };
  }
  if (/[\r\n\0]/.test(text)) {
    return {
      ok: false,
      code: 'MULTILINE_COMMAND_DENIED',
      reason: '安全拦截：禁止执行包含换行符或空字符的多行命令。',
    };
  }

  const { raw, noCaret } = normalizeCommandForSafety(text);
  for (const rule of DESTRUCTIVE_COMMAND_PATTERNS) {
    if (rule.re.test(raw) || rule.re.test(noCaret)) {
      return {
        ok: false,
        code: rule.code,
        reason: `安全拦截（高危命令）：命中 ${rule.label}。`,
      };
    }
  }

  return { ok: true };
}

function buildSanitizedChildEnv() {
  const secretKeyRe = /(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|COOKIE|PRIVATE)/i;
  const clean = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (secretKeyRe.test(k)) continue;
    clean[k] = v;
  }
  clean.NO_COLOR = '1';
  clean.FORCE_COLOR = '0';
  clean.CI = clean.CI || 'true';
  return clean;
}

// ---------------------------------------------------------------------------
// Tool Definitions (OpenAI / DeepSeek Function-Calling Schema)
// ---------------------------------------------------------------------------

export const WORKSPACE_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'file_list_and_search',
      description:
        '列出项目工作区、桌面、文档或下载目录中的文件/文件夹，或按文件名/文本内容搜索（自动跳过 .git、node_modules 与系统目录，受 fileRead 权限控制）。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '相对路径（默认工作区根目录）或允许目录下的绝对路径，例如 "server/tools"、"docs" 或 "desktop"',
          },
          root: {
            type: 'string',
            enum: ['workspace', 'desktop', 'documents', 'downloads'],
            description: '基准根目录，默认 workspace（Moss 项目目录）',
          },
          mode: {
            type: 'string',
            enum: ['list', 'search_files', 'search_text'],
            description: '模式：list 列出目录、search_files 按文件名搜索、search_text 搜索文本内容',
          },
          nameQuery: {
            type: 'string',
            description: '文件名关键词过滤（不区分大小写）',
          },
          contentQuery: {
            type: 'string',
            description: '文本内容搜索关键词（不区分大小写，自动跳过敏感与二进制文件）',
          },
          maxDepth: {
            type: 'number',
            description: '递归深度（1~6，list 默认 2，搜索默认 4）',
          },
          limit: {
            type: 'number',
            description: '最多返回条数（1~100，默认 50）',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'file_read_text',
      description:
        '安全读取允许目录内的文本、代码或 Markdown 文件（支持行号范围，单次最多返回 12KB；严格拒绝读取 .env、*.pem、*.key、id_rsa、credentials 等敏感文件）。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '文件路径（相对 workspace 或允许根目录的绝对路径，例如 "README.md"、"server/index.mjs"）',
          },
          root: {
            type: 'string',
            enum: ['workspace', 'desktop', 'documents', 'downloads'],
            description: '相对路径基准根目录，默认 workspace',
          },
          startLine: {
            type: 'number',
            description: '起始行号（从 1 开始，默认 1）',
          },
          endLine: {
            type: 'number',
            description: '结束行号（包含该行，留空则读至 12KB 上限或文件末尾）',
          },
          maxBytes: {
            type: 'number',
            description: '最多返回字节数（默认且上限为 12288 即 12KB）',
          },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'file_write_text',
      description:
        '在允许的工作区、桌面或文档目录中安全创建或更新文本、代码或 Markdown 文件（受 fileWrite 权限控制，默认关闭；严禁写入 .env/敏感文件，写入可执行脚本 .exe/.bat/.ps1 需 confirmed: true）。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '目标文件路径（相对 workspace/desktop/documents 或允许目录内绝对路径）',
          },
          content: {
            type: 'string',
            description: '要写入的 UTF-8 文本内容（单次上限 256KB）',
          },
          root: {
            type: 'string',
            enum: ['workspace', 'desktop', 'documents'],
            description: '基准根目录，默认 workspace',
          },
          mode: {
            type: 'string',
            enum: ['overwrite', 'append', 'create_only'],
            description: '写入模式：overwrite（默认覆盖）、append（追加）或 create_only（仅新建）',
          },
          confirmed: {
            type: 'boolean',
            description: '当写入可执行/脚本后缀文件（如 .bat/.ps1）时，需主人明确确认后传 true',
          },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'code_run_command',
      description:
        '在项目工作区内执行简短的本地开发/代码命令（如 git status、node -v、pnpm build、python --version），最长 15 秒超时并强制拦截破坏性命令（受 codeExec 权限控制，默认关闭）。',
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            description: '要执行的单行本地开发命令',
          },
          cwd: {
            type: 'string',
            description: '工作区内的子目录（可选，默认为项目根目录）',
          },
          timeoutMs: {
            type: 'number',
            description: '超时毫秒数（1000~15000，默认 15000）',
          },
        },
        required: ['command'],
      },
    },
  },
];

// ---------------------------------------------------------------------------
// Tool Handlers
// ---------------------------------------------------------------------------

async function handleFileListAndSearch(args = {}) {
  const pathCheck = validateAllowedPath(args.path, args.root, ALLOWED_READ_ROOTS);
  if (!pathCheck.ok) return pathCheck;

  const targetPath = pathCheck.resolvedPath;
  if (!fs.existsSync(targetPath)) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      error: `路径不存在: ${pathCheck.relativePath}`,
      actionBadge: '路径不存在',
    };
  }

  const stat = fs.statSync(targetPath);
  const nameQuery = typeof args.nameQuery === 'string' ? args.nameQuery.trim().toLowerCase() : '';
  const contentQuery =
    typeof args.contentQuery === 'string' ? args.contentQuery.trim().toLowerCase() : '';

  let mode = typeof args.mode === 'string' ? args.mode.trim().toLowerCase() : '';
  if (!mode) {
    if (contentQuery) mode = 'search_text';
    else if (nameQuery) mode = 'search_files';
    else mode = 'list';
  }

  const defaultDepth = mode === 'list' ? 2 : 4;
  const maxDepth = Math.max(1, Math.min(6, Math.floor(Number(args.maxDepth) || defaultDepth)));
  const limit = Math.max(1, Math.min(100, Math.floor(Number(args.limit) || 50)));

  if (mode === 'search_text' && !contentQuery) {
    return {
      ok: false,
      code: 'MISSING_QUERY',
      error: 'search_text 模式需要提供 contentQuery 搜索关键词。',
      actionBadge: '缺少搜索关键词',
    };
  }

  const entries = [];
  const matches = [];
  let scanned = 0;
  let truncated = false;

  const visitFile = (fullPath, relFromRoot) => {
    const base = path.basename(fullPath);
    const lowerBase = base.toLowerCase();
    const ext = path.extname(lowerBase);

    if (mode === 'list' || mode === 'search_files') {
      if (nameQuery && !lowerBase.includes(nameQuery) && !relFromRoot.toLowerCase().includes(nameQuery)) {
        return;
      }
      let size = 0;
      try {
        size = fs.statSync(fullPath).size;
      } catch {}
      entries.push({
        type: 'file',
        name: base,
        relativePath: relFromRoot,
        size,
        secret: isSecretFilePath(fullPath),
      });
      if (entries.length >= limit) truncated = true;
      return;
    }

    // mode === 'search_text': strictly skip secret files, binary files, and oversized files
    if (isSecretFilePath(fullPath)) return;
    if (BINARY_EXTENSIONS.has(ext)) return;
    if (nameQuery && !lowerBase.includes(nameQuery) && !relFromRoot.toLowerCase().includes(nameQuery)) {
      return;
    }

    let fileStat;
    try {
      fileStat = fs.statSync(fullPath);
    } catch {
      return;
    }
    if (!fileStat.isFile() || fileStat.size > MAX_SEARCH_FILE_BYTES) return;

    let buf;
    try {
      buf = fs.readFileSync(fullPath);
    } catch {
      return;
    }
    if (isLikelyBinaryBuffer(buf)) return;

    const lines = buf.toString('utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(contentQuery)) {
        matches.push({
          relativePath: relFromRoot,
          line: i + 1,
          snippet: lines[i].trim().slice(0, 180),
        });
        if (matches.length >= limit) {
          truncated = true;
          return;
        }
      }
    }
  };

  if (stat.isFile()) {
    visitFile(targetPath, pathCheck.relativePath);
  } else if (stat.isDirectory()) {
    const queue = [{ dir: targetPath, depth: 0 }];
    const realRoot = safeRealpath(pathCheck.rootPath);

    while (queue.length > 0 && !truncated) {
      const { dir, depth } = queue.shift();
      let dirents;
      try {
        dirents = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }

      dirents.sort((a, b) => a.name.localeCompare(b.name));

      for (const dirent of dirents) {
        if (truncated || scanned >= MAX_SCAN_ENTRIES) {
          truncated = true;
          break;
        }
        scanned++;

        const lowerName = dirent.name.toLowerCase();
        if (SKIPPED_DIR_NAMES.has(lowerName) || BLOCKED_PATH_SEGMENTS.has(lowerName)) {
          continue;
        }

        const full = path.join(dir, dirent.name);
        if (dirent.isSymbolicLink()) {
          const real = safeRealpath(full);
          if (!isWithinDirectory(real, realRoot) || isSystemDirectoryPath(real)) {
            continue;
          }
        }

        const relFromRoot = path.relative(pathCheck.rootPath, full).replace(/\\/g, '/');

        if (dirent.isDirectory()) {
          if (mode === 'list' || mode === 'search_files') {
            if (!nameQuery || lowerName.includes(nameQuery) || relFromRoot.toLowerCase().includes(nameQuery)) {
              entries.push({
                type: 'dir',
                name: dirent.name,
                relativePath: relFromRoot,
              });
              if (entries.length >= limit) {
                truncated = true;
                break;
              }
            }
          }
          if (depth + 1 < maxDepth) {
            queue.push({ dir: full, depth: depth + 1 });
          }
        } else if (dirent.isFile()) {
          visitFile(full, relFromRoot);
          if (truncated) break;
        }
      }
    }
  }

  if (mode === 'search_text') {
    return {
      ok: true,
      mode,
      root: pathCheck.rootKey,
      basePath: pathCheck.relativePath,
      query: contentQuery,
      count: matches.length,
      truncated,
      matches,
      actionBadge: `文本搜索命中 ${matches.length} 处`,
    };
  }

  return {
    ok: true,
    mode,
    root: pathCheck.rootKey,
    basePath: pathCheck.relativePath,
    count: entries.length,
    truncated,
    entries,
    actionBadge:
      mode === 'search_files'
        ? `找到 ${entries.length} 个匹配文件`
        : `列出 ${entries.length} 项 (${pathCheck.relativePath})`,
  };
}

async function handleFileReadText(args = {}) {
  const rawPath = typeof args.path === 'string' ? args.path.trim() : '';
  if (!rawPath) {
    return {
      ok: false,
      code: 'MISSING_PATH',
      error: '缺少要读取的文件路径 path。',
      actionBadge: '缺少文件路径',
    };
  }

  const pathCheck = validateAllowedPath(rawPath, args.root, ALLOWED_READ_ROOTS);
  if (!pathCheck.ok) return pathCheck;

  // Strictly block secret files before touching filesystem contents
  if (isSecretFilePath(pathCheck.resolvedPath) || isSecretFilePath(pathCheck.realPath)) {
    return {
      ok: false,
      blocked: true,
      code: 'SECRET_FILE_DENIED',
      error: `安全拦截：禁止读取敏感凭据/密钥文件 (${path.basename(pathCheck.resolvedPath)})。`,
      actionBadge: '敏感文件已拦截',
    };
  }

  if (!fs.existsSync(pathCheck.resolvedPath)) {
    return {
      ok: false,
      code: 'FILE_NOT_FOUND',
      error: `文件不存在: ${pathCheck.relativePath}`,
      actionBadge: '文件不存在',
    };
  }

  const stat = fs.statSync(pathCheck.resolvedPath);
  if (!stat.isFile()) {
    return {
      ok: false,
      code: 'NOT_A_FILE',
      error: `目标不是普通文件: ${pathCheck.relativePath}`,
      actionBadge: '目标非文件',
    };
  }

  const ext = path.extname(pathCheck.resolvedPath).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      code: 'BINARY_FILE_DENIED',
      error: `不支持以文本方式读取二进制文件 (${ext})。`,
      actionBadge: '跳过二进制文件',
    };
  }

  // Read bounded bytes safely so huge files cannot exhaust memory
  let sourceBuf;
  let sourceTruncated = false;
  if (stat.size <= MAX_READ_SOURCE_BYTES) {
    sourceBuf = fs.readFileSync(pathCheck.resolvedPath);
  } else {
    const fd = fs.openSync(pathCheck.resolvedPath, 'r');
    try {
      const sliceBuf = Buffer.alloc(MAX_READ_SOURCE_BYTES);
      const bytesRead = fs.readSync(fd, sliceBuf, 0, MAX_READ_SOURCE_BYTES, 0);
      sourceBuf = sliceBuf.subarray(0, bytesRead);
      sourceTruncated = true;
    } finally {
      fs.closeSync(fd);
    }
  }

  if (isLikelyBinaryBuffer(sourceBuf)) {
    return {
      ok: false,
      code: 'BINARY_FILE_DENIED',
      error: `检测到二进制内容，拒绝按纯文本读取 (${pathCheck.relativePath})。`,
      actionBadge: '跳过二进制文件',
    };
  }

  const allLines = sourceBuf.toString('utf8').split(/\r?\n/);
  const totalLines = allLines.length;
  const startLine = Math.max(1, Math.min(totalLines, Math.floor(Number(args.startLine) || 1)));
  const requestedEnd =
    args.endLine !== undefined && args.endLine !== null && args.endLine !== ''
      ? Math.max(startLine, Math.min(totalLines, Math.floor(Number(args.endLine))))
      : totalLines;
  const maxBytes = Math.max(
    256,
    Math.min(MAX_READ_BYTES, Math.floor(Number(args.maxBytes) || MAX_READ_BYTES))
  );

  let selected = allLines.slice(startLine - 1, requestedEnd).join('\n');
  let truncated = sourceTruncated || requestedEnd < totalLines;
  let actualEndLine = requestedEnd;

  const selectedBuf = Buffer.from(selected, 'utf8');
  if (selectedBuf.length > maxBytes) {
    // Slice cleanly on UTF-8 boundary without splitting multi-byte chars
    let sliced = selectedBuf.subarray(0, maxBytes).toString('utf8');
    if (sliced.endsWith('\uFFFD')) {
      sliced = sliced.slice(0, -1);
    }
    selected = sliced;
    truncated = true;
    actualEndLine = startLine + selected.split('\n').length - 1;
  }

  return {
    ok: true,
    root: pathCheck.rootKey,
    path: pathCheck.resolvedPath,
    relativePath: pathCheck.relativePath,
    startLine,
    endLine: actualEndLine,
    totalLines,
    totalBytes: stat.size,
    returnedBytes: Buffer.byteLength(selected, 'utf8'),
    truncated,
    content: selected,
    actionBadge: `已读取 ${path.basename(pathCheck.resolvedPath)} (L${startLine}-L${actualEndLine})`,
  };
}

async function handleFileWriteText(args = {}) {
  const rawPath = typeof args.path === 'string' ? args.path.trim() : '';
  if (!rawPath) {
    return {
      ok: false,
      code: 'MISSING_PATH',
      error: '缺少要写入的文件路径 path。',
      actionBadge: '缺少文件路径',
    };
  }
  if (typeof args.content !== 'string') {
    return {
      ok: false,
      code: 'INVALID_CONTENT',
      error: '写入内容 content 必须为字符串。',
      actionBadge: '内容格式错误',
    };
  }
  if (args.content.includes('\0')) {
    return {
      ok: false,
      blocked: true,
      code: 'BINARY_CONTENT_DENIED',
      error: '安全拦截：禁止写入包含空字节的二进制内容。',
      actionBadge: '二进制写入已拦截',
    };
  }

  const byteLen = Buffer.byteLength(args.content, 'utf8');
  if (byteLen > MAX_WRITE_BYTES) {
    return {
      ok: false,
      blocked: true,
      code: 'CONTENT_TOO_LARGE',
      error: `安全拦截：单次写入内容超过 ${MAX_WRITE_BYTES} 字节 (256KB) 上限。`,
      actionBadge: '写入内容过大',
    };
  }

  const pathCheck = validateAllowedPath(rawPath, args.root, ALLOWED_WRITE_ROOTS, {
    checkWrite: true,
  });
  if (!pathCheck.ok) return pathCheck;

  // Hard deny secret files (even with confirmed: true)
  if (isSecretFilePath(pathCheck.resolvedPath) || isSecretFilePath(pathCheck.realPath)) {
    return {
      ok: false,
      blocked: true,
      code: 'SECRET_FILE_DENIED',
      error: `安全拦截：严禁写入或修改敏感凭据/环境文件 (${path.basename(pathCheck.resolvedPath)})。`,
      actionBadge: '敏感文件写入已拦截',
    };
  }

  const ext = path.extname(pathCheck.resolvedPath).toLowerCase();
  const confirmed = Boolean(args.confirmed);
  if (EXECUTABLE_WRITE_EXTENSIONS.has(ext) && !confirmed) {
    return {
      ok: false,
      blocked: true,
      requiresConfirmation: true,
      code: 'EXECUTABLE_WRITE_DENIED',
      error: `安全拦截：写入可执行或脚本文件 (${ext}) 需要主人明确确认 (confirmed: true)。`,
      actionBadge: '可执行文件写入需确认',
    };
  }

  const mode = String(args.mode || 'overwrite').trim().toLowerCase();
  if (!['overwrite', 'append', 'create_only'].includes(mode)) {
    return {
      ok: false,
      code: 'INVALID_MODE',
      error: `不支持的写入模式: ${mode}`,
      actionBadge: '写入模式无效',
    };
  }

  const existed = fs.existsSync(pathCheck.resolvedPath);
  if (existed) {
    const st = fs.statSync(pathCheck.resolvedPath);
    if (!st.isFile()) {
      return {
        ok: false,
        code: 'TARGET_IS_DIRECTORY',
        error: `目标路径是目录而非文件: ${pathCheck.relativePath}`,
        actionBadge: '目标为目录',
      };
    }
    if (mode === 'create_only') {
      return {
        ok: false,
        code: 'FILE_ALREADY_EXISTS',
        error: `文件已存在且模式为 create_only: ${pathCheck.relativePath}`,
        actionBadge: '文件已存在',
      };
    }
  }

  fs.mkdirSync(path.dirname(pathCheck.resolvedPath), { recursive: true });
  if (mode === 'append') {
    fs.appendFileSync(pathCheck.resolvedPath, args.content, 'utf8');
  } else {
    fs.writeFileSync(pathCheck.resolvedPath, args.content, 'utf8');
  }

  const linesWritten = args.content === '' ? 0 : args.content.split(/\r?\n/).length;
  return {
    ok: true,
    root: pathCheck.rootKey,
    path: pathCheck.resolvedPath,
    relativePath: pathCheck.relativePath,
    mode,
    created: !existed,
    bytesWritten: byteLen,
    linesWritten,
    actionBadge: `${existed ? (mode === 'append' ? '已追加' : '已更新') : '已新建'} ${path.basename(pathCheck.resolvedPath)}`,
  };
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      const killer = spawn(TASKKILL_EXE, ['/pid', String(child.pid), '/T', '/F'], {
        shell: false,
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.unref();
    } else {
      child.kill('SIGKILL');
    }
  } catch {}
}

async function handleCodeRunCommand(args = {}) {
  const command = typeof args.command === 'string' ? args.command.trim() : '';
  const safety = assessCommandSafety(command);
  if (!safety.ok) {
    return {
      ok: false,
      blocked: true,
      code: safety.code,
      error: safety.reason,
      actionBadge: '高危命令已拦截',
    };
  }

  // Confine working directory strictly inside PROJECT_ROOT
  const cwdCheck = validateAllowedPath(args.cwd || '', 'workspace', {
    workspace: PROJECT_ROOT,
  });
  if (!cwdCheck.ok) return cwdCheck;

  if (!fs.existsSync(cwdCheck.resolvedPath) || !fs.statSync(cwdCheck.resolvedPath).isDirectory()) {
    return {
      ok: false,
      code: 'INVALID_CWD',
      error: `工作目录不存在或不是文件夹: ${cwdCheck.relativePath}`,
      actionBadge: '工作目录无效',
    };
  }

  const timeoutMs = Math.max(
    1000,
    Math.min(MAX_CMD_TIMEOUT_MS, Math.floor(Number(args.timeoutMs) || MAX_CMD_TIMEOUT_MS))
  );

  const startedAt = Date.now();
  const env = buildSanitizedChildEnv();

  const spawnArgs =
    process.platform === 'win32' ? ['/d', '/s', '/c', `"${command}"`] : ['-c', command];

  return new Promise((resolve) => {
    const child = spawn(COMSPEC_EXE, spawnArgs, {
      cwd: cwdCheck.resolvedPath,
      env,
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      const remaining = MAX_CMD_OUTPUT_BYTES - stdoutBytes;
      if (remaining > 0) {
        const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
        stdoutChunks.push(slice);
        stdoutBytes += slice.length;
        if (buf.length > remaining) truncated = true;
      } else {
        truncated = true;
      }
    });

    child.stderr?.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      const remaining = MAX_CMD_OUTPUT_BYTES - stderrBytes;
      if (remaining > 0) {
        const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
        stderrChunks.push(slice);
        stderrBytes += slice.length;
        if (buf.length > remaining) truncated = true;
      } else {
        truncated = true;
      }
    });

    child.on('error', (err) => {
      finish({
        ok: false,
        code: 'SPAWN_ERROR',
        command,
        cwd: cwdCheck.relativePath,
        durationMs: Date.now() - startedAt,
        error: `命令启动失败: ${err.message}`,
        actionBadge: '命令执行失败',
      });
    });

    child.on('close', (exitCode) => {
      const stdout = Buffer.concat(stdoutChunks).toString('utf8').trimEnd();
      const stderr = Buffer.concat(stderrChunks).toString('utf8').trimEnd();
      const durationMs = Date.now() - startedAt;

      if (timedOut) {
        finish({
          ok: false,
          timedOut: true,
          code: 'COMMAND_TIMEOUT',
          command,
          cwd: cwdCheck.relativePath,
          durationMs,
          stdout,
          stderr,
          truncated,
          error: `命令执行超过 ${Math.round(timeoutMs / 1000)} 秒超时，已自动终止。`,
          actionBadge: '命令执行超时',
        });
        return;
      }

      const shortCmd = command.split(/\s+/)[0] || 'cmd';
      finish({
        ok: exitCode === 0,
        exitCode: typeof exitCode === 'number' ? exitCode : -1,
        timedOut: false,
        command,
        cwd: cwdCheck.relativePath,
        durationMs,
        stdout,
        stderr,
        truncated,
        actionBadge:
          exitCode === 0 ? `已执行 ${shortCmd} (${durationMs}ms)` : `${shortCmd} 退出码 ${exitCode}`,
      });
    });
  });
}

// ---------------------------------------------------------------------------
// Unified Workspace Tool Executor with Granular Permission Gates
// ---------------------------------------------------------------------------

/**
 * Execute a Moss Workspace Files & Code tool with granular permission checks.
 *
 * Defaults:
 * - `permissions.fileRead`:  default ON  (denied only when explicitly `false`)
 * - `permissions.fileWrite`: default OFF (allowed only when explicitly `true`)
 * - `permissions.codeExec`:  default OFF (allowed only when explicitly `true`)
 *
 * @param {string} name - Tool name from WORKSPACE_TOOL_DEFS
 * @param {object} [args={}] - Tool arguments
 * @param {object} [permissions={}] - Either `profile.permissions` or full `profile` object
 */
export async function executeWorkspaceTool(name, args = {}, permissions = {}) {
  const perms =
    permissions?.permissions && typeof permissions.permissions === 'object'
      ? permissions.permissions
      : permissions || {};

  const canRead = perms.fileRead !== false;
  const canWrite = Boolean(perms.fileWrite);
  const canExec = Boolean(perms.codeExec);

  try {
    switch (name) {
      case 'file_list_and_search':
      case 'file_read_text': {
        if (!canRead) {
          return {
            ok: false,
            denied: true,
            code: 'PERMISSION_DENIED',
            error: '未获得「文件读取与搜索 (fileRead)」授权，请主人在设置中开启后再使用。',
            actionBadge: '文件读取未授权',
          };
        }
        return name === 'file_list_and_search'
          ? await handleFileListAndSearch(args)
          : await handleFileReadText(args);
      }

      case 'file_write_text': {
        if (!canWrite) {
          return {
            ok: false,
            denied: true,
            code: 'PERMISSION_DENIED',
            error: '未获得「文件写入 (fileWrite)」授权，请主人在设置中开启后再使用。',
            actionBadge: '文件写入未授权',
          };
        }
        return await handleFileWriteText(args);
      }

      case 'code_run_command': {
        if (!canExec) {
          return {
            ok: false,
            denied: true,
            code: 'PERMISSION_DENIED',
            error: '未获得「本地命令执行 (codeExec)」授权，请主人在设置中开启后再使用。',
            actionBadge: '命令执行未授权',
          };
        }
        return await handleCodeRunCommand(args);
      }

      default:
        return {
          ok: false,
          code: 'UNKNOWN_TOOL',
          error: `未知的工作区工具: ${name}`,
          actionBadge: '未知工具',
        };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'EXECUTION_ERROR',
      error: err?.message || String(err),
      actionBadge: '工作区工具执行异常',
    };
  }
}
