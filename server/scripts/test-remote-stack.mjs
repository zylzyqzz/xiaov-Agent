#!/usr/bin/env node
/**
 * Moss Remote Stack & Tunnel Verification Script
 *
 * Verifies:
 *  1. Pre-installed `server/bin/cloudflared.exe` exists, is non-trivial, and reports its version.
 *  2. Live local Moss server (`http://127.0.0.1:${PORT}`) responds 200 on:
 *       - GET  /api/health
 *       - GET  /api/remote-info
 *       - HEAD /download/Moss.apk
 *  3. `server/scripts/start-remote-tunnel.mjs` passes `node --check`.
 *  4. Remote Bearer / query token middleware (`checkRemoteAuth` + `isLocalOrLanRequest`)
 *     correctly enforces auth for public Cloudflare/proxied requests while keeping localhost
 *     frictionless (verified via an isolated ephemeral `server/index.mjs` instance).
 *
 * Security: NEVER prints any API keys or secret token values from `server/.env`.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const SCRIPTS_DIR = import.meta.dirname;
const SERVER_DIR = path.resolve(SCRIPTS_DIR, '..');
const PROJECT_ROOT = path.resolve(SERVER_DIR, '..');
const ENV_PATH = path.join(SERVER_DIR, '.env');
const SERVER_ENTRY = path.join(SERVER_DIR, 'index.mjs');
const TUNNEL_SCRIPT = path.join(SCRIPTS_DIR, 'start-remote-tunnel.mjs');
const CLOUDFLARED_PATH = path.join(
  SERVER_DIR,
  'bin',
  process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared',
);

const results = [];

function readPortFromEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return { port: 3456, hasEnv: false, hasAccessToken: false };
  let port = 3456;
  let hasAccessToken = false;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key === 'PORT' && Number(val) > 0) port = Number(val);
    if (key === 'MOSS_ACCESS_TOKEN' && val.length > 0) hasAccessToken = true;
  }
  return { port, hasEnv: true, hasAccessToken };
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runCheck(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    const ms = Date.now() - started;
    results.push({ name, ok: true, detail, ms });
    console.log(`[PASS] ${name} (${ms}ms)${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    const ms = Date.now() - started;
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, ok: false, detail: msg, ms });
    console.error(`[FAIL] ${name} (${ms}ms) — ${msg}`);
  }
}

async function waitForHealth(baseUrl, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.status === 200 || res.status === 401) return true;
    } catch {
      // retry
    }
    await sleep(200);
  }
  return false;
}

async function main() {
  console.log('=== Moss Remote Stack Verification ===');
  const envMeta = readPortFromEnvFile(ENV_PATH);
  const livePort = Number(process.env.PORT || envMeta.port || 3456);
  const liveBase = `http://127.0.0.1:${livePort}`;

  // 1. Verify cloudflared binary exists & reports version
  await runCheck('cloudflared binary present & executable', async () => {
    assert.ok(fs.existsSync(CLOUDFLARED_PATH), `Missing binary: ${CLOUDFLARED_PATH}`);
    const stat = fs.statSync(CLOUDFLARED_PATH);
    assert.ok(stat.size > 1_000_000, `Binary too small (${stat.size} bytes)`);
    const versionOut = execFileSync(CLOUDFLARED_PATH, ['--version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5000,
    }).trim();
    assert.match(versionOut, /cloudflared version/i, `Unexpected --version output: ${versionOut}`);
    const sizeMb = (stat.size / (1024 * 1024)).toFixed(1);
    return `${versionOut} (${sizeMb} MB)`;
  });

  // 2. Verify start-remote-tunnel.mjs syntax check
  await runCheck('start-remote-tunnel.mjs syntax (node --check)', async () => {
    assert.ok(fs.existsSync(TUNNEL_SCRIPT), `Missing script: ${TUNNEL_SCRIPT}`);
    execFileSync(process.execPath, ['--check', TUNNEL_SCRIPT], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5000,
    });
    return 'syntax OK';
  });

  // 3. Verify live server endpoints on 127.0.0.1:3456
  await runCheck(`Live GET ${liveBase}/api/health`, async () => {
    const res = await fetch(`${liveBase}/api/health`);
    assert.equal(res.status, 200, `Expected HTTP 200, got ${res.status}`);
    const data = await res.json();
    assert.equal(data.ok, true, 'Expected data.ok === true');
    return `HTTP 200 (brain=${data.brain || 'n/a'})`;
  });

  await runCheck(`Live GET ${liveBase}/api/remote-info`, async () => {
    const res = await fetch(`${liveBase}/api/remote-info`);
    assert.equal(res.status, 200, `Expected HTTP 200, got ${res.status}`);
    const data = await res.json();
    assert.equal(data.ok, true, 'Expected data.ok === true');
    assert.equal(Number(data.port), livePort, `Unexpected port: ${data.port}`);
    return `HTTP 200 (apkReady=${Boolean(data.apkReady)}, tokenConfigured=${Boolean(data.tokenConfigured)})`;
  });

  await runCheck(`Live HEAD ${liveBase}/download/Moss.apk`, async () => {
    const res = await fetch(`${liveBase}/download/Moss.apk`, { method: 'HEAD' });
    assert.equal(res.status, 200, `Expected HTTP 200, got ${res.status}`);
    const len = Number(res.headers.get('content-length') || 0);
    const ctype = res.headers.get('content-type') || '';
    assert.ok(len > 0, `Expected positive Content-Length, got ${len}`);
    assert.match(ctype, /android\.package-archive/i, `Unexpected Content-Type: ${ctype}`);
    return `HTTP 200 (${(len / (1024 * 1024)).toFixed(2)} MB)`;
  });

  // 4. Safe check of server/.env metadata (NEVER prints secrets)
  await runCheck('server/.env inspection (secret-safe)', async () => {
    return `envFilePresent=${envMeta.hasEnv}, port=${envMeta.port}, accessTokenConfigured=${envMeta.hasAccessToken}`;
  });

  // 5. End-to-end Remote Token Middleware verification via ephemeral server instance
  await runCheck('Remote token middleware enforcement (ephemeral server)', async () => {
    const testPort = await getFreePort();
    const testBase = `http://127.0.0.1:${testPort}`;
    const testToken = 'moss_ephemeral_test_token_verify_only';

    const child = spawn(process.execPath, [SERVER_ENTRY], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        PORT: String(testPort),
        MOSS_ACCESS_TOKEN: testToken,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    try {
      const ready = await waitForHealth(testBase, 10_000);
      assert.ok(ready, `Ephemeral test server failed to start on port ${testPort}`);

      // Case A: Localhost request without token -> allowed (200)
      const localNoToken = await fetch(`${testBase}/api/remote-info`);
      assert.equal(localNoToken.status, 200, 'Localhost without token should be allowed (200)');
      const localInfo = await localNoToken.json();
      assert.equal(localInfo.tokenConfigured, true, 'Ephemeral server should report tokenConfigured=true');

      // Case B: Public Cloudflare Tunnel request without token -> rejected (401)
      const publicNoToken = await fetch(`${testBase}/api/remote-info`, {
        headers: { 'cf-connecting-ip': '203.0.113.42' },
      });
      assert.equal(publicNoToken.status, 401, 'Public request without token must return 401');
      const errBody = await publicNoToken.json();
      assert.equal(errBody.code, 'REMOTE_AUTH_REQUIRED', `Unexpected error code: ${errBody.code}`);

      // Case C: Public proxied request with wrong Bearer token -> rejected (401)
      const publicBadBearer = await fetch(`${testBase}/api/health`, {
        headers: {
          'x-forwarded-for': '198.51.100.7',
          Authorization: 'Bearer wrong_token_value',
        },
      });
      assert.equal(publicBadBearer.status, 401, 'Public request with wrong Bearer token must return 401');

      // Case D: Localhost request with explicit wrong token -> rejected (401)
      const localBadToken = await fetch(`${testBase}/api/remote-info`, {
        headers: { Authorization: 'Bearer wrong_token_value' },
      });
      assert.equal(localBadToken.status, 401, 'Localhost with explicit wrong token must return 401');

      // Case E: Public Cloudflare Tunnel request with valid Bearer token -> allowed (200)
      const publicGoodBearer = await fetch(`${testBase}/api/remote-info`, {
        headers: {
          'cf-connecting-ip': '203.0.113.42',
          Authorization: `Bearer ${testToken}`,
        },
      });
      assert.equal(publicGoodBearer.status, 200, 'Public request with valid Bearer token must return 200');

      // Case F: Public Cloudflare Tunnel request with valid ?token= query param -> allowed (200)
      const publicGoodQuery = await fetch(
        `${testBase}/api/remote-info?token=${encodeURIComponent(testToken)}`,
        {
          headers: { 'cf-connecting-ip': '203.0.113.42' },
        },
      );
      assert.equal(publicGoodQuery.status, 200, 'Public request with valid query token must return 200');

      // Case G: Public APK download route remains reachable without API Bearer header -> 200
      const publicApkHead = await fetch(`${testBase}/download/Moss.apk`, {
        method: 'HEAD',
        headers: { 'cf-connecting-ip': '203.0.113.42' },
      });
      assert.equal(publicApkHead.status, 200, 'Public HEAD /download/Moss.apk should return 200');

      return '7/7 auth cases passed (local 200, public no-token 401, bad-token 401, valid Bearer/query 200, public APK 200)';
    } finally {
      if (child.exitCode === null) {
        try {
          child.kill('SIGTERM');
        } catch {
          try {
            child.kill();
          } catch {
            // ignore
          }
        }
      }
    }
  });

  const failed = results.filter((r) => !r.ok);
  console.log('--------------------------------------');
  console.log(`Summary: ${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[FATAL]', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
