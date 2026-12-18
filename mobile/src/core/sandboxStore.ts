import type { SandboxSnapshot } from './evolutionTypes';

const STORAGE_KEY = 'moss_avatar_sandbox_v2';
const MAX_SNAPSHOTS = 10;

export interface SandboxFaultRecord {
  snapshot: SandboxSnapshot;
  error: string;
}

interface SandboxStorePayload {
  snapshots: SandboxSnapshot[];
  activeId: string | null;
  lastFault: SandboxFaultRecord | null;
}

const EMPTY_STORE: SandboxStorePayload = {
  snapshots: [],
  activeId: null,
  lastFault: null,
};

function isValidSnapshot(value: unknown): value is SandboxSnapshot {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.versionId === 'string' &&
    typeof item.createdAt === 'number' &&
    typeof item.prompt === 'string' &&
    (item.mode === 'overlay_html' || item.mode === 'custom_stage_html') &&
    typeof item.htmlCode === 'string' &&
    typeof item.healthy === 'boolean'
  );
}

function readStore(): SandboxStorePayload {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { snapshots: [], activeId: null, lastFault: null };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { snapshots: [], activeId: null, lastFault: null };
    const parsed = JSON.parse(raw) as Partial<SandboxStorePayload> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { snapshots: [], activeId: null, lastFault: null };
    }
    const snapshots = Array.isArray(parsed.snapshots)
      ? parsed.snapshots.filter(isValidSnapshot).slice(0, MAX_SNAPSHOTS)
      : [];
    const activeId =
      typeof parsed.activeId === 'string' && snapshots.some((s) => s.versionId === parsed.activeId)
        ? parsed.activeId
        : null;
    const lastFault =
      parsed.lastFault &&
      typeof parsed.lastFault === 'object' &&
      isValidSnapshot(parsed.lastFault.snapshot) &&
      typeof parsed.lastFault.error === 'string'
        ? {
            snapshot: parsed.lastFault.snapshot,
            error: parsed.lastFault.error,
          }
        : null;
    return { snapshots, activeId, lastFault };
  } catch {
    return { ...EMPTY_STORE, snapshots: [] };
  }
}

function writeStore(payload: SandboxStorePayload): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const trimmed: SandboxStorePayload = {
      snapshots: payload.snapshots.slice(0, MAX_SNAPSHOTS),
      activeId: payload.activeId,
      lastFault: payload.lastFault,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota or private-mode errors safely.
  }
}

function createVersionId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `sbx_${ts}_${rand}`;
}

export function loadSandboxSnapshots(): SandboxSnapshot[] {
  return readStore().snapshots;
}

export function getActiveSandboxSnapshot(): SandboxSnapshot | null {
  const store = readStore();
  if (!store.activeId) return null;
  return store.snapshots.find((s) => s.versionId === store.activeId) ?? null;
}

export function saveSandboxSnapshot(input: {
  prompt: string;
  mode: 'overlay_html' | 'custom_stage_html';
  htmlCode: string;
}): SandboxSnapshot {
  const store = readStore();
  const snapshot: SandboxSnapshot = {
    versionId: createVersionId(),
    createdAt: Date.now(),
    prompt: input.prompt.trim() || '自定义沙盒改造',
    mode: input.mode,
    htmlCode: input.htmlCode,
    healthy: true,
    lastError: null,
  };
  const nextSnapshots = [snapshot, ...store.snapshots].slice(0, MAX_SNAPSHOTS);
  writeStore({
    snapshots: nextSnapshots,
    activeId: snapshot.versionId,
    lastFault: null,
  });
  return snapshot;
}

export function markSandboxUnhealthy(versionId: string, errorMsg: string): SandboxSnapshot | null {
  const store = readStore();
  const cleanError = (errorMsg || '沙盒运行异常').trim().slice(0, 400);
  let updated: SandboxSnapshot | null = null;

  const nextSnapshots = store.snapshots.map((item) => {
    if (item.versionId !== versionId) return item;
    updated = {
      ...item,
      healthy: false,
      lastError: cleanError,
    };
    return updated;
  });

  if (!updated) return null;

  writeStore({
    snapshots: nextSnapshots,
    activeId: store.activeId === versionId ? null : store.activeId,
    lastFault: {
      snapshot: updated,
      error: cleanError,
    },
  });
  return updated;
}

export function rollbackSandboxToHealthy(): SandboxSnapshot | null {
  const store = readStore();
  const healthy = store.snapshots.find((item) => item.healthy) ?? null;
  writeStore({
    snapshots: store.snapshots,
    activeId: healthy ? healthy.versionId : null,
    lastFault: store.lastFault,
  });
  return healthy;
}

export function selectSandboxVersion(versionId: string | null): SandboxSnapshot | null {
  const store = readStore();
  if (versionId === null) {
    writeStore({
      ...store,
      activeId: null,
    });
    return null;
  }
  const target = store.snapshots.find((item) => item.versionId === versionId) ?? null;
  if (!target) return null;
  writeStore({
    ...store,
    activeId: target.versionId,
  });
  return target;
}

export function clearSandbox(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage removal errors safely.
  }
}

export function getLastSandboxFault(): SandboxFaultRecord | null {
  return readStore().lastFault;
}
