#!/usr/bin/env node
/**
 * Moss Remote Tunnel Launcher (5G / Public HTTPS -> Home PC)
 *
 * Zero-dependency Node.js ES Module that:
 * 1. Reads `server/.env` for `PORT` and `MOSS_ACCESS_TOKEN`.
 *    If `MOSS_ACCESS_TOKEN` is missing, generates a strong random URL-safe token (`moss_...`)
 *    and persists it to `server/.env` so remote access is always token-protected.
 * 2. Ensures the local Moss server (`http://127.0.0.1:${PORT}/api/health`) is running;
 *    spawns `node server/index.mjs` if not already up.
 * 3. Finds `cloudflared` in PATH or `server/bin/cloudflared.exe`; if missing, automatically
 *    downloads the official `cloudflared-windows-amd64.exe` from GitHub Releases.
 * 4. Launches `cloudflared tunnel --url http://127.0.0.1:${PORT} --no-autoupdate`,
 *    extracts the live `https://*.trycloudflare.com` URL, persists `server/data/remote-tunnel.json`,
 *    and prints a connection banner for the mobile APK.
 * 5. Cleanly terminates all spawned child processes on SIGINT / SIGTERM.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const SCRIPTS_DIR = import.meta.dirname;
const SERVER_DIR = path.resolve(SCRIPTS_DIR, '..');
const PROJECT_ROOT = path.resolve(SERVER_DIR, '..');
const ENV_FILE = path.join(SERVER_DIR, '.env');
const BIN_DIR = path.join(SERVER_DIR, 'bin');
const DATA_DIR = path.join(SERVER_DIR, 'data');
const TUNNEL_META_FILE = path.join(DATA_DIR, 'remote-tunnel.json');
const SERVER_ENTRY = path.join(SERVER_DIR, 'index.mjs');

const CLOUDFLARED_BIN_NAME = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
const LOCAL_CLOUDFLARED_PATH = path.join(BIN_DIR, CLOUDFLARED_BIN_NAME);
const CLOUDFLARED_WIN_DOWNLOAD_URL =
  'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';

const DEFAULT_PORT = 3456;
const FALLBACK_LAN_IP = '192.168.100.235';

const ANSI_ESCAPE_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const TRY_CLOUDFLARE_URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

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
    console.warn(`[remote-tunnel] Warning: failed to read ${filePath}: ${err?.message || err}`);
  }
  return out;
}

/** Generate a strong URL-safe access token (`moss_` + 24 random base64url chars). */
function generateAccessToken() {
  const randomPart = crypto.randomBytes(18).toString('base64url');
  return `moss_${randomPart}`;
}

/** Ensure `MOSS_ACCESS_TOKEN` exists in `server/.env` and return `{ token, created }`. */
function ensureAccessToken(fileEnv) {
  const existing = (fileEnv.MOSS_ACCESS_TOKEN || '').trim();
  if (existing) {
    return { token: existing, created: false };
  }

  const token = generateAccessToken();
  fs.mkdirSync(SERVER_DIR, { recursive: true });

  if (fs.existsSync(ENV_FILE)) {
    const raw = fs.readFileSync(ENV_FILE, 'utf8');
    const hasEmptyKey = /^\s*MOSS_ACCESS_TOKEN\s*=\s*$/m.test(raw);
    if (hasEmptyKey) {
      const updated = raw.replace(
        /^\s*MOSS_ACCESS_TOKEN\s*=\s*$/m,
        `MOSS_ACCESS_TOKEN=${token}`,
      );
      fs.writeFileSync(ENV_FILE, updated, 'utf8');
    } else {
      const prefix = raw.length > 0 && !raw.endsWith('\n') ? '\n' : '';
      fs.appendFileSync(ENV_FILE, `${prefix}\n# Auto-generated remote access token for 5G tunnel\nMOSS_ACCESS_TOKEN=${token}\n`, 'utf8');
    }
  } else {
    fs.writeFileSync(ENV_FILE, `MOSS_ACCESS_TOKEN=${token}\n`, 'utf8');
  }

  console.log(`[remote-tunnel] Auto-generated MOSS_ACCESS_TOKEN and saved to ${ENV_FILE}`);
  return { token, created: true };
}

/** Detect the host PC's primary non-internal IPv4 LAN address. */
function detectLanIp() {
  try {
    const interfaces = os.networkInterfaces();
    const candidates = [];
    for (const addrs of Object.values(interfaces)) {
      if (!Array.isArray(addrs)) continue;
      for (const info of addrs) {
        if (info && info.family === 'IPv4' && !info.internal) {
          candidates.push(info.address);
        }
      }
    }
    const preferred =
      candidates.find((ip) => ip.startsWith('192.168.')) ||
      candidates.find((ip) => ip.startsWith('10.')) ||
      candidates.find((ip) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) ||
      candidates[0];
    return preferred || FALLBACK_LAN_IP;
  } catch {
    return FALLBACK_LAN_IP;
  }
}

/** Probe whether the local Moss HTTP server is already healthy. */
async function checkMossHealth(port, token, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    return res.ok || res.status === 401;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Ensure local Moss server is up; spawn `node server/index.mjs` if needed. */
async function ensureLocalMossServer({ port, token, tokenCreated }) {
  const alreadyUp = await checkMossHealth(port, token);
  if (alreadyUp) {
    console.log(`[remote-tunnel] Local Moss server is already running at http://127.0.0.1:${port}`);
    if (tokenCreated) {
      console.warn(
        '[remote-tunnel] Note: MOSS_ACCESS_TOKEN was just generated while an existing Moss server was already running.\n' +
          '                Restart the existing Moss server if you want it to enforce the new token immediately.',
      );
    }
    return null;
  }

  console.log(`[remote-tunnel] Starting local Moss server (node server/index.mjs) on port ${port}...`);
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      MOSS_ACCESS_TOKEN: token,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: false,
  });

  child.stdout.on('data', (chunk) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim()) console.log(`[moss-server] ${line}`);
    }
  });
  child.stderr.on('data', (chunk) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim()) console.error(`[moss-server] ${line}`);
    }
  });

  // Wait up to 15 seconds for /api/health to become responsive
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Local Moss server exited prematurely with code ${child.exitCode}`);
    }
    if (await checkMossHealth(port, token, 1000)) {
      console.log(`[remote-tunnel] Local Moss server is ready at http://127.0.0.1:${port}`);
      return child;
    }
    await sleep(400);
  }

  throw new Error(`Timed out waiting for local Moss server on http://127.0.0.1:${port}/api/health`);
}

/** Locate `cloudflared` on PATH. */
function findCloudflaredOnPath() {
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(cmd, [CLOUDFLARED_BIN_NAME], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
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

/** Ensure `cloudflared` binary exists locally; download official Windows binary if missing. */
async function ensureCloudflaredBinary() {
  const onPath = findCloudflaredOnPath();
  if (onPath) {
    console.log(`[remote-tunnel] Found cloudflared on PATH: ${onPath}`);
    return onPath;
  }

  if (fs.existsSync(LOCAL_CLOUDFLARED_PATH)) {
    const stat = fs.statSync(LOCAL_CLOUDFLARED_PATH);
    if (stat.size > 1_000_000) {
      console.log(`[remote-tunnel] Using local cloudflared: ${LOCAL_CLOUDFLARED_PATH}`);
      return LOCAL_CLOUDFLARED_PATH;
    }
  }

  if (process.platform !== 'win32') {
    throw new Error(
      `cloudflared not found on PATH or at ${LOCAL_CLOUDFLARED_PATH}. Please install cloudflared first.`,
    );
  }

  fs.mkdirSync(BIN_DIR, { recursive: true });
  const tmpPath = `${LOCAL_CLOUDFLARED_PATH}.download.tmp`;

  console.log('[remote-tunnel] cloudflared not found. Downloading official Windows binary...');
  console.log(`[remote-tunnel] Source: ${CLOUDFLARED_WIN_DOWNLOAD_URL}`);

  const res = await fetch(CLOUDFLARED_WIN_DOWNLOAD_URL, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download cloudflared (HTTP ${res.status})`);
  }

  const totalBytes = Number(res.headers.get('content-length') || 0);
  let downloadedBytes = 0;
  let lastLoggedPct = -10;

  const nodeStream = Readable.fromWeb(res.body);
  nodeStream.on('data', (chunk) => {
    downloadedBytes += chunk.length;
    if (totalBytes > 0) {
      const pct = Math.floor((downloadedBytes / totalBytes) * 100);
      if (pct >= lastLoggedPct + 10 || pct === 100) {
        lastLoggedPct = pct;
        const mb = (downloadedBytes / (1024 * 1024)).toFixed(1);
        const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
        console.log(`[remote-tunnel] Downloading cloudflared... ${pct}% (${mb} / ${totalMb} MB)`);
      }
    }
  });

  try {
    const writer = fs.createWriteStream(tmpPath);
    await pipeline(nodeStream, writer);
    if (fs.existsSync(LOCAL_CLOUDFLARED_PATH)) {
      fs.unlinkSync(LOCAL_CLOUDFLARED_PATH);
    }
    fs.renameSync(tmpPath, LOCAL_CLOUDFLARED_PATH);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup error
    }
    throw new Error(
      `Failed to save cloudflared binary: ${err?.message || err}\n` +
        `Manual fallback: download ${CLOUDFLARED_WIN_DOWNLOAD_URL} to ${LOCAL_CLOUDFLARED_PATH}`,
    );
  }

  console.log(`[remote-tunnel] cloudflared downloaded to ${LOCAL_CLOUDFLARED_PATH}`);
  return LOCAL_CLOUDFLARED_PATH;
}

/** Atomically write `server/data/remote-tunnel.json`. */
function writeTunnelMetadata({ url, token, startedAt, lanUrl }) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const payload = {
    url,
    token,
    startedAt,
    lanUrl,
  };
  const tmpPath = `${TUNNEL_META_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, TUNNEL_META_FILE);
  return payload;
}

function printConnectionBanner({ publicUrl, token, lanUrl, providerLabel = 'HTTPS 远程穿透' }) {
  const apkUrl = `${publicUrl}/download/Moss.apk`;
  const border = '========================================================================';
  console.log('');
  console.log(border);
  console.log(`  MOSS 远程 5G 穿透通道已就绪 (${providerLabel})`);
  console.log(border);
  console.log(`  远程公网 HTTPS 地址 : ${publicUrl}`);
  console.log(`  远程安全令牌 Token  : ${token}`);
  console.log(`  局域网直连地址 LAN  : ${lanUrl}`);
  console.log(`  手机 APK 下载地址   : ${apkUrl}`);
  console.log(border);
  console.log('  手机 App 配置方法:');
  console.log('    1. 打开 Moss App -> 右上角设置 -> 远程连接家里电脑');
  console.log('    2. 填入上方「远程公网 HTTPS 地址」与「远程安全令牌 Token」并点击「保存并测试连接」');
  console.log('    3. 保持本窗口打开即可在 5G/外网随时安全操控家中电脑 (按 Ctrl+C 停止)');
  console.log(border);
  console.log('');
}

async function main() {
  const fileEnv = parseDotEnvFile(ENV_FILE);
  const port = Number(process.env.PORT || fileEnv.PORT || DEFAULT_PORT) || DEFAULT_PORT;
  const { token, created: tokenCreated } = ensureAccessToken(fileEnv);
  process.env.MOSS_ACCESS_TOKEN = token;

  const lanIp = detectLanIp();
  const lanUrl = `http://${lanIp}:${port}`;

  const childProcesses = [];
  let shuttingDown = false;

  function shutdown(exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\n[remote-tunnel] Shutting down tunnel and child processes...');
    for (const proc of childProcesses) {
      if (proc && proc.exitCode === null) {
        try {
          proc.kill('SIGTERM');
        } catch {
          try {
            proc.kill();
          } catch {
            // Ignore kill error
          }
        }
      }
    }
    setTimeout(() => process.exit(exitCode), 300).unref();
  }

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  const mossServerChild = await ensureLocalMossServer({ port, token, tokenCreated });
  if (mossServerChild) {
    childProcesses.push(mossServerChild);
    mossServerChild.on('exit', (code) => {
      if (!shuttingDown) {
        console.error(`[remote-tunnel] Local Moss server exited unexpectedly (code=${code}).`);
      }
    });
  }

  const targetLocalUrl = `http://127.0.0.1:${port}`;
  const preferCloudflared = process.argv.includes('--cloudflared');
  const PUBLIC_TUNNEL_URL_RE =
    /https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:lhr\.life|trycloudflare\.com)/i;

  let activeUrl = null;

  function onTunnelUrlFound(rawUrl, providerLabel) {
    const publicUrl = rawUrl.replace(/\/+$/, '');
    if (publicUrl === activeUrl) return;
    activeUrl = publicUrl;
    const startedAt = new Date().toISOString();
    try {
      writeTunnelMetadata({ url: publicUrl, token, startedAt, lanUrl });
      console.log(`[remote-tunnel] Saved tunnel info to ${TUNNEL_META_FILE}`);
    } catch (err) {
      console.error(`[remote-tunnel] Failed to write ${TUNNEL_META_FILE}: ${err?.message || err}`);
    }
    printConnectionBanner({ publicUrl, token, lanUrl, providerLabel });
  }

  function startCloudflaredTunnel(cloudflaredBin) {
    console.log(`[remote-tunnel] Launching Cloudflare Tunnel -> ${targetLocalUrl} ...`);
    const tunnelChild = spawn(
      cloudflaredBin,
      ['tunnel', '--url', targetLocalUrl, '--protocol', 'http2', '--no-autoupdate'],
      {
        cwd: PROJECT_ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: false,
      },
    );
    childProcesses.push(tunnelChild);

    let lineBuffers = { stdout: '', stderr: '' };
    function handleStream(streamName, chunk) {
      const text = chunk.toString('utf8');
      lineBuffers[streamName] += text;
      const lines = lineBuffers[streamName].split(/\r?\n/);
      lineBuffers[streamName] = lines.pop() ?? '';
      for (const line of lines) {
        const clean = line.replace(ANSI_ESCAPE_RE, '');
        const match = TRY_CLOUDFLARE_URL_RE.exec(clean);
        if (match) onTunnelUrlFound(match[0], 'Cloudflare Quick Tunnel');
        if (clean.trim() && /trycloudflare\.com|ERR|WRN/i.test(clean)) {
          process.stderr.write(`[cloudflared] ${clean}\n`);
        }
      }
    }

    tunnelChild.stdout.on('data', (c) => handleStream('stdout', c));
    tunnelChild.stderr.on('data', (c) => handleStream('stderr', c));
    tunnelChild.on('error', (err) => {
      console.error(`[remote-tunnel] Failed to start cloudflared: ${err?.message || err}`);
      shutdown(1);
    });
    tunnelChild.on('exit', (code, signal) => {
      if (!shuttingDown) {
        console.error(
          `[remote-tunnel] cloudflared exited (code=${code ?? 'null'}, signal=${signal ?? 'none'})`,
        );
        shutdown(code ?? 1);
      }
    });
  }

  async function startSshTunnelWithFallback() {
    console.log(`[remote-tunnel] Launching Instant HTTPS Tunnel (localhost.run) -> ${targetLocalUrl} ...`);
    const sshChild = spawn(
      'ssh',
      [
        '-T',
        '-o', 'StrictHostKeyChecking=no',
        '-o', `UserKnownHostsFile=${process.platform === 'win32' ? 'NUL' : '/dev/null'}`,
        '-o', 'ServerAliveInterval=30',
        '-o', 'ServerAliveCountMax=3',
        '-o', 'ConnectTimeout=8',
        '-o', 'ExitOnForwardFailure=yes',
        '-R', `80:127.0.0.1:${port}`,
        'nokey@localhost.run',
      ],
      {
        cwd: PROJECT_ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: false,
      },
    );
    childProcesses.push(sshChild);

    let fellBack = false;
    async function triggerFallback(reason) {
      if (fellBack || activeUrl || shuttingDown) return;
      fellBack = true;
      console.warn(`[remote-tunnel] localhost.run unavailable (${reason}), switching to Cloudflare Tunnel...`);
      try {
        if (sshChild.exitCode === null) sshChild.kill();
      } catch {}
      try {
        const cfBin = await ensureCloudflaredBinary();
        startCloudflaredTunnel(cfBin);
      } catch (err) {
        console.error(`[remote-tunnel] Backup tunnel failed: ${err?.message || err}`);
        shutdown(1);
      }
    }

    const fallbackTimer = setTimeout(() => {
      if (!activeUrl && !shuttingDown) triggerFallback('timeout 10s');
    }, 10_000);
    fallbackTimer.unref();

    let lineBuffers = { stdout: '', stderr: '' };
    function handleStream(streamName, chunk) {
      const text = chunk.toString('utf8');
      lineBuffers[streamName] += text;
      const lines = lineBuffers[streamName].split(/\r?\n/);
      lineBuffers[streamName] = lines.pop() ?? '';
      for (const line of lines) {
        const clean = line.replace(ANSI_ESCAPE_RE, '');
        const match = PUBLIC_TUNNEL_URL_RE.exec(clean);
        if (match) {
          clearTimeout(fallbackTimer);
          onTunnelUrlFound(match[0], 'localhost.run HTTPS 极速穿透');
        }
      }
      const tailMatch = PUBLIC_TUNNEL_URL_RE.exec(lineBuffers[streamName].replace(ANSI_ESCAPE_RE, ''));
      if (tailMatch) {
        clearTimeout(fallbackTimer);
        onTunnelUrlFound(tailMatch[0], 'localhost.run HTTPS 极速穿透');
      }
    }

    sshChild.stdout.on('data', (c) => handleStream('stdout', c));
    sshChild.stderr.on('data', (c) => handleStream('stderr', c));
    sshChild.on('error', (err) => triggerFallback(err?.message || 'ssh error'));
    sshChild.on('exit', (code) => {
      clearTimeout(fallbackTimer);
      if (fellBack || shuttingDown) return;
      if (!activeUrl) {
        triggerFallback(`exit code ${code ?? 'null'}`);
      } else {
        console.error(`[remote-tunnel] SSH tunnel disconnected (code=${code ?? 'null'}).`);
        shutdown(code ?? 1);
      }
    });
  }

  if (preferCloudflared) {
    const cfBin = await ensureCloudflaredBinary();
    startCloudflaredTunnel(cfBin);
  } else {
    await startSshTunnelWithFallback();
  }
}

main().catch((err) => {
  console.error(`[remote-tunnel] Fatal error: ${err?.message || err}`);
  process.exit(1);
});
