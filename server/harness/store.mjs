import fs from 'node:fs';
import { tenantFilePath } from './tenantContext.mjs';

const DEFAULT_TASKS = [];

export const RECOMMENDED_DEFAULT_PERMISSIONS = {
  // Phone-first V2.0 defaults (enabled out of the box)
  micAccess: true,
  calendarAndAlarm: true,
  webBrowserOverlay: true,
  appIntents: true,
  proactiveReminders: true,
  taskManagement: true,
  webTools: true,

  // High-sensitivity / opt-in mobile & optional PC extensions (disabled by default)
  phoneControl: true,
  smsDigestRead: false,
  htmlSelfEvolution: false,
  pcCompanionBridge: false,
  pcReadScreen: false,
  computerControl: false,
  fileRead: false,
  fileWrite: false,
  codeExec: false,
  externalMcp: false,
};

export const VALID_UI_THEMES = ['cream', 'mint', 'blush', 'obsidian'];
export const VALID_CARD_OPEN_MODES = ['ask', 'app', 'overlay'];
export const VALID_AUTH_PRESETS = ['conservative', 'smart', 'autonomous'];
export const VALID_BARGE_IN_MODES = ['safe', 'sensitive', 'manual'];

function normalizeBargeInMode(value, fallback = 'safe') {
  const candidate = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return VALID_BARGE_IN_MODES.includes(candidate) ? candidate : fallback;
}

function normalizeAuthPreset(value, fallback = 'smart') {
  const candidate = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return VALID_AUTH_PRESETS.includes(candidate) ? candidate : fallback;
}

function normalizeUiTheme(value, fallback = 'cream') {
  const candidate = typeof value === 'string' ? value.trim() : '';
  return VALID_UI_THEMES.includes(candidate) ? candidate : fallback;
}

function normalizeCardOpenMode(value, fallback = 'ask') {
  const candidate = typeof value === 'string' ? value.trim() : '';
  return VALID_CARD_OPEN_MODES.includes(candidate) ? candidate : fallback;
}

const DEFAULT_PROFILE = {
  onboarded: false,
  name: '小V',
  speciesId: 'poop_cool',
  persona: 'demon_prince',
  voice: 'Bella',
  cyberTheme: 'obsidian',
  uiTheme: 'cream',
  alwaysOnVoice: true,
  voiceInputMode: 'auto',
  bargeInMode: 'safe',
  wakeWordEnabled: false,
  cardOpenMode: 'ask',
  authPreset: 'smart',
  voiceprint: {
    enabled: false,
    guestAllowed: false,
    threshold: 0.84,
    ownerVector: null,
    enrolledAt: null,
  },
  permissions: { ...RECOMMENDED_DEFAULT_PERMISSIONS },
};

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return structuredClone(fallback);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return structuredClone(fallback);
  }
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
}

export function getProfile() {
  const saved = readJson(tenantFilePath('profile.json'), DEFAULT_PROFILE);
  return {
    ...DEFAULT_PROFILE,
    ...saved,
    uiTheme: normalizeUiTheme(saved.uiTheme, DEFAULT_PROFILE.uiTheme),
    voiceInputMode: saved.voiceInputMode === 'ptt' ? 'ptt' : 'auto',
    bargeInMode: normalizeBargeInMode(saved.bargeInMode, DEFAULT_PROFILE.bargeInMode),
    wakeWordEnabled:
      typeof saved.wakeWordEnabled === 'boolean'
        ? saved.wakeWordEnabled
        : DEFAULT_PROFILE.wakeWordEnabled,
    cardOpenMode: normalizeCardOpenMode(saved.cardOpenMode, DEFAULT_PROFILE.cardOpenMode),
    authPreset: normalizeAuthPreset(saved.authPreset, DEFAULT_PROFILE.authPreset),
    permissions: { ...RECOMMENDED_DEFAULT_PERMISSIONS, ...(saved.permissions || {}) },
    voiceprint: { ...DEFAULT_PROFILE.voiceprint, ...(saved.voiceprint || {}) },
  };
}

export function saveProfile(patch = {}) {
  const curr = getProfile();
  const next = {
    ...curr,
    ...patch,
    uiTheme:
      patch.uiTheme !== undefined
        ? normalizeUiTheme(patch.uiTheme, curr.uiTheme || DEFAULT_PROFILE.uiTheme)
        : normalizeUiTheme(curr.uiTheme, DEFAULT_PROFILE.uiTheme),
    voiceInputMode:
      patch.voiceInputMode === 'ptt'
        ? 'ptt'
        : patch.voiceInputMode === 'auto'
          ? 'auto'
          : curr.voiceInputMode || 'auto',
    bargeInMode:
      patch.bargeInMode !== undefined
        ? normalizeBargeInMode(patch.bargeInMode, curr.bargeInMode || DEFAULT_PROFILE.bargeInMode)
        : normalizeBargeInMode(curr.bargeInMode, DEFAULT_PROFILE.bargeInMode),
    wakeWordEnabled:
      typeof patch.wakeWordEnabled === 'boolean'
        ? patch.wakeWordEnabled
        : typeof curr.wakeWordEnabled === 'boolean'
          ? curr.wakeWordEnabled
          : DEFAULT_PROFILE.wakeWordEnabled,
    cardOpenMode:
      patch.cardOpenMode !== undefined
        ? normalizeCardOpenMode(patch.cardOpenMode, curr.cardOpenMode || DEFAULT_PROFILE.cardOpenMode)
        : normalizeCardOpenMode(curr.cardOpenMode, DEFAULT_PROFILE.cardOpenMode),
    authPreset:
      patch.authPreset !== undefined
        ? normalizeAuthPreset(patch.authPreset, curr.authPreset || DEFAULT_PROFILE.authPreset)
        : normalizeAuthPreset(curr.authPreset, DEFAULT_PROFILE.authPreset),
    permissions: { ...curr.permissions, ...(patch.permissions || {}) },
    voiceprint: { ...curr.voiceprint, ...(patch.voiceprint || {}) },
  };
  writeJson(tenantFilePath('profile.json'), next);
  return next;
}

export function getTasks() {
  return readJson(tenantFilePath('tasks.json'), DEFAULT_TASKS);
}

export function saveTasks(tasks) {
  writeJson(tenantFilePath('tasks.json'), tasks);
  return tasks;
}

export function getReminders() {
  return readJson(tenantFilePath('reminders.json'), []);
}

export function saveReminders(reminders) {
  writeJson(tenantFilePath('reminders.json'), reminders);
  return reminders;
}

export function readMemory() {
  const memFile = tenantFilePath('MEMORY.md');
  try {
    if (!fs.existsSync(memFile)) {
      const init = '# Moss 长期记忆\n- 这是主人的随身数字生命档案。\n';
      fs.writeFileSync(memFile, init, 'utf8');
      return init;
    }
    return fs.readFileSync(memFile, 'utf8');
  } catch {
    return '';
  }
}

export function appendMemory(note) {
  const existing = readMemory();
  const stamp = new Date().toLocaleString('zh-CN', { hour12: false });
  const next = `${existing.trimEnd()}\n- [${stamp}] ${note.trim()}\n`;
  fs.writeFileSync(tenantFilePath('MEMORY.md'), next, 'utf8');
  return next;
}
