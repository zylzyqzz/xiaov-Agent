#!/usr/bin/env node
/**
 * Moss DeepSeek Harness (`dsh`) Launcher
 *
 * Zero-dependency Node.js ES Module that:
 * 1. Reads `server/.env` for `DEEPSEEK_API_KEY` (and optional `DSH_*` settings)
 * 2. Forces `DEEPSEEK_BASE_URL=https://api.deepseek.com/anthropic`
 *    (DSH speaks DeepSeek's Anthropic Messages API, not the OpenAI `/v1` URL in `server/.env`)
 * 3. Spawns `dsh web --no-open --host 127.0.0.1 --port 3080`
 *    - Prefers a built local checkout at `vendor/deepseek-harness/apps/cli/lib/bin.js`
 *    - Falls back to `npx -y @deepseek-ai/dsh`
 * 4. Watches child stdout/stderr for `?token=<TOKEN>` and automatically writes
 *    `server/data/dsh-runtime.json` (`{ endpoint, token, pid, startedAt }`)
 *    so `server/harness/dshBridge.mjs` can pick up the token seamlessly.
 *
 * Extra CLI flags (such as `--patch <file>`) are forwarded to `dsh web`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const SCRIPTS_DIR = import.meta.dirname;
const SERVER_DIR = path.resolve(SCRIPTS_DIR, '..');
const PROJECT_ROOT = path.resolve(SERVER_DIR, '..');
const ENV_FILE = path.join(SERVER_DIR, '.env');
const DATA_DIR = path.join(SERVER_DIR, 'data');
const RUNTIME_FILE = path.join(DATA_DIR, 'dsh-runtime.json');

const VENDOR_DIR = path.join(PROJECT_ROOT, 'vendor', 'deepseek-harness');
const VENDOR_CLI_LIB = path.join(VENDOR_DIR, 'apps', 'cli', 'lib', 'bin.js');

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 3080;
const DSH_ANTHROPIC_BASE_URL = 'https://api.deepseek.com/anthropic';

// Strip ANSI escape codes before scanning for the launch URL/token
const ANSI_ESCAPE_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const FULL_TOKEN_URL_RE = /(https?:\/\/[^\s"'<>?]+)\?[^\s"'<>]*\btoken=([A-Za-z0-9._~%-]+)/i;
const BARE_TOKEN_RE = /[?&]token=([A-Za-z0-9._~%-]+)/i;

/** Parse a dotenv file cleanly without mutating process.env. */
function parseDotEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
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
      out[key] = val;
    }
  } catch (err) {
    process.stderr.write(`[launch-dsh] Warning: failed to read ${filePath}: ${err?.message || err}\n`);
  }
  return out;
}

/** Parse optional --host / --port overrides and collect any extra args to forward. */
function parseCliArgs(argv) {
  let host = null;
  let port = null;
  const extraArgs = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--host' && i + 1 < argv.length) {
      host = argv[++i];
    } else if (arg.startsWith('--host=')) {
      host = arg.slice('--host='.length);
    } else if (arg === '--port' && i + 1 < argv.length) {
      port = argv[++i];
    } else if (arg.startsWith('--port=')) {
      port = arg.slice('--port='.length);
    } else {
      extraArgs.push(arg);
    }
  }

  return { host, port, extraArgs };
}

function isVendorDshBuilt() {
  return (
    fs.existsSync(VENDOR_CLI_LIB) &&
    fs.existsSync(path.join(VENDOR_DIR, 'node_modules'))
  );
}

function normalizeEndpoint(rawUrl, fallbackEndpoint) {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return fallbackEndpoint;
  }
}

function writeRuntimeMetadata({ endpoint, token, pid, startedAt }) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const payload = {
    endpoint,
    token,
    pid,
    startedAt,
  };
  const tmpPath = `${RUNTIME_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, RUNTIME_FILE);
  return payload;
}

function main() {
  const fileEnv = parseDotEnvFile(ENV_FILE);
  const cli = parseCliArgs(process.argv.slice(2));

  const host = (cli.host || process.env.DSH_HOST || fileEnv.DSH_HOST || DEFAULT_HOST).trim();
  const port = Number(cli.port || process.env.DSH_PORT || fileEnv.DSH_PORT || DEFAULT_PORT) || DEFAULT_PORT;
  const defaultEndpoint = `http://${host}:${port}`;

  const apiKey = (process.env.DEEPSEEK_API_KEY || fileEnv.DEEPSEEK_API_KEY || '').trim();
  if (!apiKey) {
    process.stderr.write(
      `[launch-dsh] Warning: DEEPSEEK_API_KEY not found in process.env or ${ENV_FILE}. DSH model calls may fail until configured.\n`,
    );
  }

  // Build child environment: inherit current env, inject DEEPSEEK_API_KEY, and force Anthropic base URL
  const childEnv = {
    ...process.env,
    ...(apiKey ? { DEEPSEEK_API_KEY: apiKey } : {}),
    DEEPSEEK_BASE_URL: DSH_ANTHROPIC_BASE_URL,
  };

  const dshWebArgs = [
    'web',
    '--no-open',
    '--host',
    host,
    '--port',
    String(port),
    ...cli.extraArgs,
  ];

  const useVendorBuilt = isVendorDshBuilt();
  const spawnCmd = useVendorBuilt ? process.execPath : 'npx';
  const spawnArgs = useVendorBuilt
    ? [VENDOR_CLI_LIB, ...dshWebArgs]
    : ['-y', '@deepseek-ai/dsh', ...dshWebArgs];

  // On Windows, `npx` resolves to `npx.cmd` which requires `shell: true` in modern Node.js.
  const useShell = !useVendorBuilt && process.platform === 'win32';

  process.stderr.write(
    `[launch-dsh] Starting DeepSeek Harness (${useVendorBuilt ? 'vendor/deepseek-harness built CLI' : 'npx -y @deepseek-ai/dsh'})\n` +
      `[launch-dsh] Target: ${defaultEndpoint} | DEEPSEEK_BASE_URL=${childEnv.DEEPSEEK_BASE_URL}\n` +
      `[launch-dsh] Runtime token file: ${RUNTIME_FILE}\n`,
  );

  const startedAt = new Date().toISOString();
  const child = spawn(spawnCmd, spawnArgs, {
    cwd: PROJECT_ROOT,
    env: childEnv,
    stdio: ['inherit', 'pipe', 'pipe'],
    shell: useShell,
    windowsHide: false,
  });

  let capturedToken = null;
  let lineBuffers = { stdout: '', stderr: '' };

  function inspectLine(rawLine) {
    const clean = rawLine.replace(ANSI_ESCAPE_RE, '');
    let matchedUrl = null;
    let matchedToken = null;

    const fullMatch = FULL_TOKEN_URL_RE.exec(clean);
    if (fullMatch) {
      matchedUrl = fullMatch[1];
      matchedToken = decodeURIComponent(fullMatch[2]);
    } else {
      const bareMatch = BARE_TOKEN_RE.exec(clean);
      if (bareMatch) {
        matchedToken = decodeURIComponent(bareMatch[1]);
      }
    }

    if (matchedToken && matchedToken !== capturedToken) {
      capturedToken = matchedToken;
      const endpoint = matchedUrl ? normalizeEndpoint(matchedUrl, defaultEndpoint) : defaultEndpoint;
      try {
        writeRuntimeMetadata({
          endpoint,
          token: capturedToken,
          pid: child.pid,
          startedAt,
        });
        process.stderr.write(
          `[launch-dsh] Captured DSH launch token -> wrote ${RUNTIME_FILE} (endpoint=${endpoint}, pid=${child.pid})\n`,
        );
      } catch (err) {
        process.stderr.write(
          `[launch-dsh] Error writing ${RUNTIME_FILE}: ${err?.message || err}\n`,
        );
      }
    }
  }

  function handleStream(streamName, chunk, targetStream) {
    const text = chunk.toString('utf8');
    targetStream.write(chunk);

    lineBuffers[streamName] += text;
    const lines = lineBuffers[streamName].split(/\r?\n/);
    lineBuffers[streamName] = lines.pop() ?? '';
    for (const line of lines) {
      inspectLine(line);
    }
    // Also inspect the in-progress buffer in case dsh prints without a trailing newline
    if (lineBuffers[streamName].includes('token=')) {
      inspectLine(lineBuffers[streamName]);
    }
  }

  child.stdout.on('data', (chunk) => handleStream('stdout', chunk, process.stdout));
  child.stderr.on('data', (chunk) => handleStream('stderr', chunk, process.stderr));

  child.on('error', (err) => {
    process.stderr.write(`[launch-dsh] Failed to launch dsh: ${err?.message || err}\n`);
    process.exit(1);
  });

  child.on('exit', (code, signal) => {
    if (lineBuffers.stdout) inspectLine(lineBuffers.stdout);
    if (lineBuffers.stderr) inspectLine(lineBuffers.stderr);
    if (signal) {
      process.stderr.write(`[launch-dsh] dsh terminated by signal ${signal}\n`);
      process.exit(1);
    }
    process.exit(code ?? 0);
  });

  // Forward termination signals cleanly to child process
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      if (child.exitCode === null) {
        try {
          child.kill(sig);
        } catch {
          // Ignore kill errors during shutdown
        }
      }
    });
  }
}

main();
