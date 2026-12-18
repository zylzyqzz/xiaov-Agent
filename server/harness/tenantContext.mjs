import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

const BASE_DATA_DIR = path.resolve(import.meta.dirname, '..', 'data');
const USERS_DIR = path.join(BASE_DATA_DIR, 'users');
fs.mkdirSync(BASE_DATA_DIR, { recursive: true });
fs.mkdirSync(USERS_DIR, { recursive: true });

const tenantStorage = new AsyncLocalStorage();

/**
 * Sanitizes a user/device archive ID.
 * - `'default'` (or missing) maps to legacy `server/data/` so existing saves remain intact.
 * - Any valid `[a-zA-Z0-9_-]{4,48}` maps to isolated `server/data/users/<id>/`.
 */
export function sanitizeTenantId(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s === 'default') return 'default';
  if (!/^[a-z0-9][a-z0-9_-]{3,47}$/.test(s)) return 'default';
  return s;
}

export function extractTenantIdFromRequest(req, url) {
  const headerId = req?.headers?.['x-moss-device-id'];
  const queryId = url?.searchParams?.get('deviceId');
  return sanitizeTenantId(headerId || queryId || 'default');
}

export function getCurrentTenantId() {
  return tenantStorage.getStore() || 'default';
}

export function runWithTenant(tenantId, fn) {
  const safeId = sanitizeTenantId(tenantId);
  return tenantStorage.run(safeId, fn);
}

export function resolveTenantDir(tenantId = getCurrentTenantId()) {
  const safeId = sanitizeTenantId(tenantId);
  if (safeId === 'default') {
    fs.mkdirSync(BASE_DATA_DIR, { recursive: true });
    return BASE_DATA_DIR;
  }
  const dir = path.join(USERS_DIR, safeId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function tenantFilePath(filename, tenantId = getCurrentTenantId()) {
  return path.join(resolveTenantDir(tenantId), filename);
}
