import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const SERVER_DIR = path.resolve(import.meta.dirname, '..');
const PROJECT_ROOT = path.resolve(SERVER_DIR, '..');
const ENV_FILE = path.join(SERVER_DIR, '.env');
const VENDOR_DIR = path.join(PROJECT_ROOT, 'vendor', 'deepseek-harness');
const VENDOR_PKG = path.join(VENDOR_DIR, 'package.json');
const VENDOR_CLI_SRC = path.join(VENDOR_DIR, 'apps', 'cli', 'src', 'bin.ts');
const VENDOR_CLI_LIB = path.join(VENDOR_DIR, 'apps', 'cli', 'lib', 'bin.js');

const DEFAULT_DSH_HOST = '127.0.0.1';
const DEFAULT_DSH_PORT = 3080;
const DEFAULT_DSH_ENDPOINT = `http://${DEFAULT_DSH_HOST}:${DEFAULT_DSH_PORT}`;
const DEFAULT_DSH_ANTHROPIC_BASE_URL = 'https://api.deepseek.com/anthropic';
const PROBE_TIMEOUT_MS = 900;
const DEFAULT_TURN_TIMEOUT_MS = 45_000;

/**
 * In-memory bridge state:
 * - Caches the signed v2 API Cookie exchanged via GET /connect?token=<launchToken>
 * - Tracks Moss's active DSH session id per persona/profile so multi-turn chats reuse one Session
 */
const bridgeState = {
  cookie: null,
  cookieEndpoint: null,
  cookieTokenHash: null,
  sessionsByKey: new Map(),
};

/** Parse a dotenv file cleanly without mutating process.env. */
function parseDotEnvFile(filePath) {
  const result = {};
  if (!fs.existsSync(filePath)) return result;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      result[key] = val;
    }
  } catch {
    // Ignore unreadable .env and rely on process.env
  }
  return result;
}

/** Read a config variable from process.env first, falling back to server/.env. */
function readConfigVar(key, fallback = '') {
  const fromProc = process.env[key];
  if (typeof fromProc === 'string' && fromProc.trim() !== '') return fromProc.trim();
  const fromFile = parseDotEnvFile(ENV_FILE)[key];
  if (typeof fromFile === 'string' && fromFile.trim() !== '') return fromFile.trim();
  return fallback;
}

function normalizeEndpoint(raw) {
  const value = String(raw || DEFAULT_DSH_ENDPOINT).trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(value);
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return DEFAULT_DSH_ENDPOINT;
  }
}

function resolveDshHome() {
  const explicit = readConfigVar('DSH_HOME', '');
  if (explicit) return path.resolve(explicit);
  return path.join(os.homedir(), '.dsh');
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/** Detect an installed `dsh` executable on PATH (cross-platform). */
function findDshOnPath() {
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(cmd, ['dsh'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
    });
    const first = out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

function inspectInstallation() {
  const vendorPkg = readJsonSafe(VENDOR_PKG);
  const vendorCheckout = Boolean(vendorPkg);
  const vendorBuilt =
    fs.existsSync(VENDOR_CLI_LIB) &&
    fs.existsSync(path.join(VENDOR_DIR, 'node_modules'));

  const localNpmPkg = readJsonSafe(
    path.join(PROJECT_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
  );
  const cliOnPath = findDshOnPath();
  const dshHome = resolveDshHome();
  const dshHomeExists = fs.existsSync(dshHome);

  let version = null;
  if (localNpmPkg?.version) version = localNpmPkg.version;
  else if (vendorPkg?.version) version = vendorPkg.version;
  else if (cliOnPath) {
    try {
      const v = execFileSync(cliOnPath, ['--version'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 2000,
      }).trim();
      if (v) version = v;
    } catch {
      // Ignore version probe errors
    }
  }

  const installed = Boolean(cliOnPath || localNpmPkg || vendorCheckout);
  const cliRunnable = Boolean(cliOnPath || localNpmPkg || vendorBuilt);

  return {
    installed,
    cliRunnable,
    version,
    cliBin: cliOnPath || (vendorBuilt ? VENDOR_CLI_LIB : null),
    sourceRepo: vendorCheckout ? VENDOR_DIR : null,
    sourceBuilt: vendorBuilt,
    dshHome,
    dshHomeExists,
  };
}

/**
 * Probe a running `dsh web` HTTP server via its anonymous `/connect` route.
 * On a real DSH web host (`@deepseek-ai/dsh-host-authentication-token`),
 * `GET /connect` without a token returns HTTP 401 with body:
 *   "dsh web authentication required; reopen the URL printed by dsh web."
 */
async function probeDshWebEndpoint(endpoint, timeoutMs = PROBE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${endpoint}/connect`, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
    });
    const text = await resp.text().catch(() => '');
    const isDshSignature =
      text.includes('dsh web') ||
      resp.headers.get('location') === './api/remote.mux' ||
      (resp.status === 401 && resp.headers.get('cache-control') === 'no-store');
    return {
      reachable: true,
      isDshWeb: isDshSignature,
      httpStatus: resp.status,
    };
  } catch (err) {
    return {
      reachable: false,
      isDshWeb: false,
      error: err?.name === 'AbortError' ? 'timeout' : err?.message || 'unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Extract `name=value` pair from a Set-Cookie header. */
function extractCookiePair(setCookieHeader) {
  if (!setCookieHeader) return null;
  const firstPart = String(setCookieHeader).split(';', 1)[0]?.trim();
  return firstPart && firstPart.includes('=') ? firstPart : null;
}

/**
 * Resolve a valid Cookie header for `dsh web` HTTP RPC (`/api/<namespace>/<method>`).
 * Supports either:
 * 1. Explicit `DSH_COOKIE` (e.g. copied signed `dsh-auth-...=...` cookie)
 * 2. Launch token `DSH_TOKEN` (from `dsh web: http://127.0.0.1:3080/?token=...`)
 *    exchanged once via `GET /connect?token=<token>&interactions=none`
 */
async function resolveDshAuthCookie(endpoint, timeoutMs = 4000) {
  const explicitCookie = readConfigVar('DSH_COOKIE', '');
  if (explicitCookie) return { ok: true, cookie: explicitCookie, source: 'env-cookie' };

  const launchToken = readConfigVar('DSH_TOKEN', '');
  if (!launchToken) {
    return {
      ok: false,
      reason: 'DSH_TOKEN (or DSH_COOKIE) not configured; pass the launch token printed by `dsh web`',
    };
  }

  const tokenHash = crypto.createHash('sha256').update(launchToken).digest('hex');
  if (
    bridgeState.cookie &&
    bridgeState.cookieEndpoint === endpoint &&
    bridgeState.cookieTokenHash === tokenHash
  ) {
    return { ok: true, cookie: bridgeState.cookie, source: 'cached-connect-cookie' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const connectUrl = `${endpoint}/connect?token=${encodeURIComponent(launchToken)}&interactions=none`;
    const resp = await fetch(connectUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
    });
    if (resp.status !== 302 && resp.status !== 303 && !resp.ok) {
      return {
        ok: false,
        reason: `dsh /connect rejected token with HTTP ${resp.status}`,
      };
    }
    const setCookie = resp.headers.get('set-cookie');
    const pair = extractCookiePair(setCookie);
    if (!pair) {
      return { ok: false, reason: 'dsh /connect did not return a signed session cookie' };
    }
    bridgeState.cookie = pair;
    bridgeState.cookieEndpoint = endpoint;
    bridgeState.cookieTokenHash = tokenHash;
    return { ok: true, cookie: pair, source: 'connect-exchange' };
  } catch (err) {
    return {
      ok: false,
      reason: `dsh /connect failed: ${err?.message || String(err)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Invoke a unary Typert Remote method over DSH's Connection HTTP RPC bridge:
 *   POST <endpoint>/api/<namespace>/<method>
 *   Body: { type: "client-request", rpcId, method: "<namespace>/<method>", payload: { args } }
 */
async function callDshRpc(endpoint, cookie, method, args, timeoutMs = DEFAULT_TURN_TIMEOUT_MS) {
  const rpcId = `moss-${crypto.randomUUID()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${endpoint}/api/${method}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: new URL(endpoint).origin,
      },
      body: JSON.stringify({
        type: 'client-request',
        rpcId,
        method,
        payload: { args },
      }),
      signal: controller.signal,
    });

    if (resp.status === 401 || resp.status === 403) {
      // Invalidate stale cached cookie so next turn can re-exchange if token rotated
      bridgeState.cookie = null;
      return { ok: false, code: `http/${resp.status}`, message: `DSH RPC unauthorized (${resp.status})` };
    }
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        code: `http/${resp.status}`,
        message: `DSH RPC ${method} HTTP ${resp.status}: ${errText.slice(0, 180)}`,
      };
    }

    const envelope = await resp.json();
    const result = envelope?.result;
    if (!result || result.ok !== true) {
      return {
        ok: false,
        code: result?.error?.code || 'dsh/rpc-error',
        message: result?.error?.message || `DSH RPC ${method} returned failure`,
      };
    }
    return { ok: true, value: result.value };
  } catch (err) {
    return {
      ok: false,
      code: err?.name === 'AbortError' ? 'dsh/timeout' : 'dsh/transport',
      message: err?.message || String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractTextFromAssistantBlocks(blocks) {
  if (!Array.isArray(blocks)) return '';
  return blocks
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('')
    .trim();
}

function extractToolTraceFromEvents(records, afterSeq = -1) {
  if (!Array.isArray(records)) return [];
  const callsById = new Map();
  const trace = [];
  for (const rec of records) {
    const ev = rec?.event;
    if (!ev || typeof ev.seq !== 'number' || ev.seq <= afterSeq) continue;
    if (ev.type === 'tool/call' && ev.data) {
      let parsedArgs = {};
      try {
        parsedArgs = ev.data.arguments ? JSON.parse(ev.data.arguments) : {};
      } catch {
        parsedArgs = { raw: ev.data.arguments };
      }
      const entry = {
        callId: ev.data.callId,
        tool: ev.data.name,
        args: parsedArgs,
        result: null,
      };
      callsById.set(ev.data.callId, entry);
      trace.push(entry);
    } else if (ev.type === 'tool/result' && ev.data?.message) {
      const msg = ev.data.message;
      const text = extractTextFromAssistantBlocks(msg.content);
      const existing = callsById.get(msg.toolCallId);
      const outcome = {
        status: msg.isError ? 'error' : 'completed',
        output: text,
        ...(ev.data.error ? { error: ev.data.error } : {}),
      };
      if (existing) existing.result = outcome;
      else trace.push({ callId: msg.toolCallId, tool: 'unknown', args: {}, result: outcome });
    }
  }
  return trace;
}

/** Build a compact prompt that preserves Moss's persona and recent turns for DSH. */
function buildDshPromptText({ userText, systemPrompt, history, isFreshSession }) {
  const cleanUser = String(userText || '').trim();
  if (!isFreshSession || !systemPrompt) return cleanUser;

  const sections = [];
  sections.push(`【Moss 运行上下文与角色约束】\n${String(systemPrompt).trim()}`);
  if (Array.isArray(history) && history.length > 0) {
    const recent = history
      .slice(-6)
      .map((m) => `${m.role === 'assistant' ? 'Moss' : '主人'}：${String(m.content || '').trim()}`)
      .filter(Boolean)
      .join('\n');
    if (recent) sections.push(`【最近对话摘要】\n${recent}`);
  }
  sections.push(`【本轮主人消息】\n${cleanUser}`);
  return sections.join('\n\n');
}

/**
 * Execute one agent turn through a running `dsh web` server via Typert HTTP RPC.
 */
async function runViaDshWebRpc({
  endpoint,
  userText,
  systemPrompt,
  history,
  profile,
  sessionId: explicitSessionId,
  timeoutMs = DEFAULT_TURN_TIMEOUT_MS,
}) {
  const auth = await resolveDshAuthCookie(endpoint);
  if (!auth.ok) {
    return { usedDsh: false, reason: auth.reason };
  }

  const profileKey = `${profile?.name || 'Moss'}:${profile?.persona || 'default'}`;
  let sessionId = explicitSessionId || bridgeState.sessionsByKey.get(profileKey) || null;
  let isFreshSession = !sessionId;

  if (!sessionId) {
    const preset = readConfigVar('DSH_AGENT_PRESET', '');
    const createReq = {
      cwd: PROJECT_ROOT,
      ...(preset ? { agentPreset: preset } : {}),
    };
    const created = await callDshRpc(endpoint, auth.cookie, 'session/create', { request: createReq }, 10_000);
    if (!created.ok || !created.value?.sessionId) {
      return { usedDsh: false, reason: `dsh session/create failed: ${created.message}` };
    }
    sessionId = created.value.sessionId;
    bridgeState.sessionsByKey.set(profileKey, sessionId);
    isFreshSession = true;
  }

  // Read current cursor before prompting so wait() only collects this turn's assistant output
  const stateRes = await callDshRpc(endpoint, auth.cookie, 'session/state', { request: { sessionId } }, 5000);
  const beforeSeq = stateRes.ok && typeof stateRes.value?.cursor === 'number' ? stateRes.value.cursor : 0;

  const promptText = buildDshPromptText({ userText, systemPrompt, history, isFreshSession });
  const promptReq = {
    requestId: `moss-req-${crypto.randomUUID()}`,
    sessionId,
    mode: 'queue',
    content: [{ type: 'text', text: promptText }],
  };

  const prompted = await callDshRpc(endpoint, auth.cookie, 'session/prompt', { request: promptReq }, 10_000);
  if (!prompted.ok) {
    // If cached session is no longer valid on host, clear it so next turn starts cleanly
    if (prompted.code === 'session/not-found') bridgeState.sessionsByKey.delete(profileKey);
    return { usedDsh: false, reason: `dsh session/prompt failed: ${prompted.message}` };
  }

  const waitReq = {
    sessionId,
    timeoutMs,
    afterSeq: beforeSeq,
    maxMessages: 16,
  };
  const waited = await callDshRpc(
    endpoint,
    auth.cookie,
    'session/wait',
    { request: waitReq },
    timeoutMs + 5000,
  );
  if (!waited.ok) {
    return { usedDsh: false, reason: `dsh session/wait failed: ${waited.message}` };
  }

  const waitValue = waited.value;
  if (waitValue?.reason === 'timeout') {
    return { usedDsh: false, reason: `dsh session/wait timed out after ${timeoutMs}ms` };
  }

  // `output.records` are assistant messages newest-first
  const records = Array.isArray(waitValue?.output?.records) ? waitValue.output.records : [];
  let finalText = '';
  for (const rec of records) {
    const content = rec?.event?.data?.message?.content;
    const text = extractTextFromAssistantBlocks(content);
    if (text) {
      finalText = text;
      break;
    }
  }

  // Collect tool trace from recent durable events (best-effort)
  let toolTrace = [];
  const eventsRes = await callDshRpc(
    endpoint,
    auth.cookie,
    'session/events',
    {
      request: {
        address: { kind: 'session', sessionId },
        maxMessages: 24,
      },
    },
    5000,
  );
  if (eventsRes.ok && Array.isArray(eventsRes.value?.records)) {
    toolTrace = extractToolTraceFromEvents(eventsRes.value.records, beforeSeq);
  }

  if (!finalText) {
    return {
      usedDsh: false,
      reason: `dsh turn finished (${waitValue?.reason || 'unknown'}) without assistant text`,
    };
  }

  return {
    usedDsh: true,
    text: finalText,
    toolTrace,
    sessionId,
    mode: 'web-rpc',
  };
}

/**
 * Build a sanitized child-process environment for launching DSH CLI:
 * - Loads DEEPSEEK_API_KEY from process.env or server/.env
 * - Forces DEEPSEEK_BASE_URL to DeepSeek's Anthropic Messages endpoint
 *   (`https://api.deepseek.com/anthropic`) because Moss's `server/.env` sets
 *   `DEEPSEEK_BASE_URL=https://api.deepseek.com/v1` (OpenAI Chat Completions),
 *   whereas DSH's `dsh-llm-deepseek` speaks the Anthropic Messages protocol!
 */
function buildDshProcessEnv() {
  const fileEnv = parseDotEnvFile(ENV_FILE);
  const env = { ...process.env };
  const apiKey = env.DEEPSEEK_API_KEY || fileEnv.DEEPSEEK_API_KEY || '';
  if (apiKey) env.DEEPSEEK_API_KEY = apiKey;

  const explicitDshBase =
    env.DSH_DEEPSEEK_BASE_URL || fileEnv.DSH_DEEPSEEK_BASE_URL || DEFAULT_DSH_ANTHROPIC_BASE_URL;
  env.DEEPSEEK_BASE_URL = explicitDshBase;
  return env;
}

/**
 * Optional one-shot execution via `dsh --profile headless --json --approval-policy never -`
 * Only invoked when explicitly enabled via `DSH_MODE=headless` (cold process startup is slower).
 */
async function runViaDshHeadless({
  install,
  userText,
  systemPrompt,
  history,
  timeoutMs = DEFAULT_TURN_TIMEOUT_MS,
}) {
  if (!install.cliRunnable || !install.cliBin) {
    return { usedDsh: false, reason: 'dsh CLI binary not installed or vendor checkout not built' };
  }

  const isJsEntry = install.cliBin.endsWith('.js');
  const cmd = isJsEntry ? process.execPath : install.cliBin;
  const args = [
    ...(isJsEntry ? [install.cliBin] : []),
    '--profile',
    'headless',
    '--json',
    '--approval-policy',
    'never',
    '-',
  ];

  const promptText = buildDshPromptText({
    userText,
    systemPrompt,
    history,
    isFreshSession: true,
  });

  return new Promise((resolve) => {
    let stdoutBuf = '';
    let stderrBuf = '';
    let settled = false;
    const child = spawn(cmd, args, {
      cwd: PROJECT_ROOT,
      env: buildDshProcessEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // Ignore kill error
      }
      finish({ usedDsh: false, reason: `dsh headless timed out after ${timeoutMs}ms` });
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      finish({ usedDsh: false, reason: `dsh headless spawn failed: ${err.message}` });
    });
    child.on('close', (code) => {
      const toolTrace = [];
      const callsById = new Map();
      let sessionId = null;
      let finalEvent = null;
      let errorEvent = null;
      let lastText = '';

      for (const rawLine of stdoutBuf.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        try {
          const ev = JSON.parse(line);
          if (ev.type === 'session' && ev.sessionId) sessionId = ev.sessionId;
          else if (ev.type === 'text' && typeof ev.text === 'string') lastText = ev.text;
          else if (ev.type === 'tool_call') {
            const entry = { callId: ev.callId, tool: ev.tool, args: ev.input ?? {}, result: null };
            callsById.set(ev.callId, entry);
            toolTrace.push(entry);
          } else if (ev.type === 'tool_result') {
            const existing = callsById.get(ev.callId);
            const outcome = {
              status: ev.status,
              output: ev.result,
              ...(ev.error ? { error: ev.error } : {}),
            };
            if (existing) existing.result = outcome;
            else toolTrace.push({ callId: ev.callId, tool: 'unknown', args: {}, result: outcome });
          } else if (ev.type === 'final') {
            finalEvent = ev;
          } else if (ev.type === 'error') {
            errorEvent = ev;
          }
        } catch {
          // Ignore non-JSON lines
        }
      }

      const text = (finalEvent?.text || lastText || '').trim();
      const completed = code === 0 && (!finalEvent?.reason || finalEvent.reason.kind === 'completed');
      if (completed && text) {
        return finish({
          usedDsh: true,
          text,
          toolTrace,
          sessionId,
          mode: 'headless',
        });
      }

      const reason =
        errorEvent?.message ||
        stderrBuf.trim().split(/\r?\n/).pop() ||
        `dsh headless exited with code ${code}`;
      finish({ usedDsh: false, reason });
    });

    try {
      child.stdin.write(promptText);
      child.stdin.end();
    } catch (err) {
      finish({ usedDsh: false, reason: `dsh headless stdin error: ${err.message}` });
    }
  });
}

/**
 * Inspect DeepSeek Harness (`dsh`) installation and runtime availability.
 *
 * @returns {Promise<{
 *   installed: boolean,
 *   running: boolean,
 *   endpoint: string,
 *   version: string | null,
 *   mode: 'web-rpc' | 'web-unauthenticated' | 'headless' | 'fallback',
 *   authenticated: boolean,
 *   sourceRepo: string | null,
 *   sourceBuilt: boolean,
 *   cliBin: string | null,
 *   dshHome: string,
 * }>}
 */
export async function getDshStatus() {
  const endpoint = normalizeEndpoint(
    readConfigVar('DSH_ENDPOINT', readConfigVar('DSH_WEB_URL', DEFAULT_DSH_ENDPOINT)),
  );
  const install = inspectInstallation();
  const probe = await probeDshWebEndpoint(endpoint);
  const hasAuthCredential = Boolean(
    bridgeState.cookie || readConfigVar('DSH_COOKIE', '') || readConfigVar('DSH_TOKEN', ''),
  );
  const requestedMode = readConfigVar('DSH_MODE', 'auto').toLowerCase();

  let mode = 'fallback';
  if (probe.reachable && probe.isDshWeb) {
    mode = hasAuthCredential ? 'web-rpc' : 'web-unauthenticated';
  } else if (requestedMode === 'headless' && install.cliRunnable) {
    mode = 'headless';
  }

  return {
    installed: install.installed,
    running: Boolean(probe.reachable && probe.isDshWeb),
    endpoint,
    version: install.version,
    mode,
    authenticated: Boolean(probe.reachable && probe.isDshWeb && hasAuthCredential),
    sourceRepo: install.sourceRepo,
    sourceBuilt: install.sourceBuilt,
    cliBin: install.cliBin,
    dshHome: install.dshHome,
  };
}

/**
 * Route an agent turn through DeepSeek Harness (`dsh`) when available.
 * Always resolves cleanly without throwing so `agentLoop.mjs` can gracefully
 * fall back to Moss's direct DeepSeek tool-calling loop.
 *
 * @param {{
 *   userText: string,
 *   systemPrompt?: string,
 *   history?: Array<{ role: string, content: string }>,
 *   profile?: { name?: string, persona?: string },
 *   sessionId?: string,
 *   timeoutMs?: number,
 * }} params
 * @returns {Promise<
 *   | { usedDsh: true, text: string, toolTrace: Array<object>, sessionId: string | null, mode: string }
 *   | { usedDsh: false, reason: string }
 * >}
 */
export async function runViaDsh({
  userText,
  systemPrompt = '',
  history = [],
  profile = {},
  sessionId,
  timeoutMs = DEFAULT_TURN_TIMEOUT_MS,
} = {}) {
  const disabled = readConfigVar('DSH_BRIDGE_DISABLED', '').toLowerCase();
  if (disabled === '1' || disabled === 'true') {
    return { usedDsh: false, reason: 'dsh bridge disabled via DSH_BRIDGE_DISABLED' };
  }

  const endpoint = normalizeEndpoint(
    readConfigVar('DSH_ENDPOINT', readConfigVar('DSH_WEB_URL', DEFAULT_DSH_ENDPOINT)),
  );
  const requestedMode = readConfigVar('DSH_MODE', 'auto').toLowerCase();

  // 1. Primary path: Live `dsh web` HTTP RPC server
  if (requestedMode !== 'headless') {
    const probe = await probeDshWebEndpoint(endpoint);
    if (probe.reachable && probe.isDshWeb) {
      return runViaDshWebRpc({
        endpoint,
        userText,
        systemPrompt,
        history,
        profile,
        sessionId,
        timeoutMs,
      });
    }
    if (requestedMode === 'web') {
      return {
        usedDsh: false,
        reason: `dsh web not running at ${endpoint} (${probe.error || 'unexpected response'})`,
      };
    }
  }

  // 2. Opt-in secondary path: one-shot `dsh --profile headless --json -`
  if (requestedMode === 'headless') {
    const install = inspectInstallation();
    return runViaDshHeadless({
      install,
      userText,
      systemPrompt,
      history,
      timeoutMs,
    });
  }

  return {
    usedDsh: false,
    reason: `dsh web not reachable at ${endpoint}; falling back to direct DeepSeek loop`,
  };
}

/**
 * Return exact launch commands and environment configuration to start
 * DeepSeek Harness (`dsh`) using Moss's `server/.env`.
 *
 * NOTE: By default secrets are NOT echoed into the returned object; pass
 * `{ includeSecrets: true }` only when spawning a local child process directly.
 */
export function getDshLaunchConfig({ includeSecrets = false } = {}) {
  const fileEnv = parseDotEnvFile(ENV_FILE);
  const install = inspectInstallation();
  const host = readConfigVar('DSH_HOST', DEFAULT_DSH_HOST);
  const port = Number(readConfigVar('DSH_PORT', String(DEFAULT_DSH_PORT))) || DEFAULT_DSH_PORT;
  const endpoint = normalizeEndpoint(
    readConfigVar('DSH_ENDPOINT', `http://${host}:${port}`),
  );
  const dshBaseUrl = readConfigVar('DSH_DEEPSEEK_BASE_URL', DEFAULT_DSH_ANTHROPIC_BASE_URL);
  const apiKey = process.env.DEEPSEEK_API_KEY || fileEnv.DEEPSEEK_API_KEY || '';
  const hasApiKey = Boolean(apiKey);

  const useVendorBuilt = install.sourceBuilt;
  const command = useVendorBuilt ? 'pnpm' : 'npx';
  const args = useVendorBuilt
    ? ['--dir', VENDOR_DIR, 'dsh', 'web', '--no-open', '--host', host, '--port', String(port)]
    : ['-y', '@deepseek-ai/dsh', 'web', '--no-open', '--host', host, '--port', String(port)];

  const powershellLoadEnv =
    `Get-Content "${ENV_FILE}" | Where-Object { $_ -match '^DEEPSEEK_API_KEY=' } | ` +
    `ForEach-Object { $k,$v = $_ -split '=',2; [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), 'Process') }; ` +
    `$env:DEEPSEEK_BASE_URL = '${dshBaseUrl}'`;

  const posixLoadEnv =
    `DEEPSEEK_API_KEY="$(grep -E '^DEEPSEEK_API_KEY=' "${ENV_FILE}" | head -n1 | cut -d= -f2-)" ` +
    `DEEPSEEK_BASE_URL="${dshBaseUrl}"`;

  return {
    command,
    args,
    cwd: PROJECT_ROOT,
    envFile: ENV_FILE,
    endpoint,
    dshBaseUrl,
    hasApiKey,
    version: install.version,
    sourceCheckout: install.sourceRepo,
    sourceBuilt: install.sourceBuilt,
    cliSourceEntry: fs.existsSync(VENDOR_CLI_SRC) ? VENDOR_CLI_SRC : null,
    env: {
      DEEPSEEK_API_KEY: includeSecrets ? apiKey : hasApiKey ? '<loaded from server/.env>' : '<missing>',
      DEEPSEEK_BASE_URL: dshBaseUrl,
      DSH_HOME: install.dshHome,
    },
    shellCommands: {
      powershellNpx: `${powershellLoadEnv}; npx -y @deepseek-ai/dsh web --no-open --host ${host} --port ${port}`,
      powershellSourceBuildAndRun:
        `pnpm --dir "${VENDOR_DIR}" install; pnpm --dir "${VENDOR_DIR}" run build; ` +
        `${powershellLoadEnv}; pnpm --dir "${VENDOR_DIR}" dsh web --no-open --host ${host} --port ${port}`,
      powershellHeadlessTest:
        `${powershellLoadEnv}; npx -y @deepseek-ai/dsh headless --json --approval-policy never "Say hello from DSH"`,
      posixNpx: `${posixLoadEnv} npx -y @deepseek-ai/dsh web --no-open --host ${host} --port ${port}`,
    },
    notes: [
      'DSH uses DeepSeek Anthropic Messages API (https://api.deepseek.com/anthropic), NOT the OpenAI /v1 endpoint in server/.env.',
      'After `dsh web` prints `dsh web: http://127.0.0.1:3080/?token=<TOKEN>`, set DSH_TOKEN=<TOKEN> in server/.env (or process env) so Moss can exchange it via GET /connect.',
      'Set DSH_MODE=headless to allow one-shot CLI turns without running `dsh web` (slower cold start).',
    ],
  };
}
