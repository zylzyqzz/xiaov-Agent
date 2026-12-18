/**
 * Moss 84-Action Articulated 3D Choreography, Combo Sequencing & Semantic Intent Engine
 *
 * Pure, self-contained procedural animation library designed for spring-damped
 * continuous blending in Moss3DStage.tsx. Every action follows Disney/Pixar
 * 12 principles (anticipation, asymmetric timing, overlapping follow-through,
 * contrapposto weight shift, and expressive gaze/face harmony).
 *
 * Coordinate conventions (matching Moss3DStage Three.js rig, facing +Z):
 * - rootY: + up, - crouch
 * - rootX: + character-left (viewer-right), - character-right (viewer-left)
 * - rootZ: + forward toward camera, - step back
 * - spinePitch / headPitch: + lean/nod forward, - arch/look up
 * - spineYaw / headYaw / rootYaw: + turn toward +X, - turn toward -X
 * - lShoulderZ: negative abducts arm outward/up (-2.4 overhead), positive adducts across chest (+0.6)
 * - rShoulderZ: positive abducts arm outward/up (+2.4 overhead), negative adducts across chest (-0.6)
 * - lShoulderX / rShoulderX: negative raises arm forward/up toward +Z, positive swings arm back
 * - lElbowX / rElbowX: negative flexes forearm forward/up (-0.35 relaxed, -1.35 tight)
 * - lHipX / rHipX: negative lifts thigh forward, positive extends back
 * - lKneeX / rKneeX: positive bends knee backward
 */

import {
  EXTENDED_ACTION_ALIASES,
  EXTENDED_ACTION_CATALOG,
  evaluateExtendedActionPose,
  isExtendedActionId,
  type ExtendedActionId,
} from './actionChoreographyExtended';

export type { ExtendedActionId };

export type ActionCategory =
  | 'idle'
  | 'social'
  | 'listen'
  | 'speak'
  | 'work'
  | 'emotion'
  | 'daily'
  | 'playful';

export type ExpressionPreset =
  | 'smirk'
  | 'happy'
  | 'curious'
  | 'focused'
  | 'tsundere'
  | 'blush'
  | 'cool'
  | 'sleepy'
  | 'surprised'
  | 'proud'
  | 'whisper'
  | 'poetic';

export type MossActionId =
  // Idle / Living (8)
  | 'idle_breathe'
  | 'stretch_yawn'
  | 'check_watch'
  | 'heel_bounce'
  | 'juggle_ember'
  | 'look_around'
  | 'adjust_scarf'
  | 'impatient_tap'
  // Social & Greeting (7)
  | 'wave'
  | 'salute'
  | 'bow'
  | 'fist_bump'
  | 'peace_sign'
  | 'hands_on_hips'
  | 'beckon_come'
  // Listening & Thinking (6)
  | 'cup_ear'
  | 'lean_in'
  | 'nod_agree'
  | 'head_tilt_curious'
  | 'chin_stroke'
  | 'eureka_snap'
  // Speaking & Storytelling (7)
  | 'talk_gesture'
  | 'recite_poetry'
  | 'point_emphasize'
  | 'count_points'
  | 'shrug'
  | 'whisper_lean'
  | 'mic_drop'
  // Work, Coding & PC Control (7)
  | 'type_code'
  | 'swipe_windows'
  | 'inspect_files'
  | 'run_terminal'
  | 'check_list'
  | 'security_scan'
  | 'emergency_freeze'
  // Emotions & Tsundere Personality (7)
  | 'tsundere_hmph'
  | 'shy_blush'
  | 'cool_shades'
  | 'victory_jump'
  | 'spin_celebrate'
  | 'facepalm'
  | 'sleepy_doze'
  // Extended 42-Action Pack (Daily, Playful, Warm Social, Exaggerated Emotion, Advanced Work/Speak/Listen)
  | ExtendedActionId;

export interface ActionMeta {
  id: MossActionId;
  label: string;
  category: ActionCategory;
  durationSec: number;
  loop: boolean;
  defaultExpression: ExpressionPreset;
}

export interface ArticulatedPose {
  // Root / Pelvis / Weight Shift
  rootY: number;
  rootX: number;
  rootZ: number;
  rootYaw: number;
  pelvisRoll: number;
  pelvisPitch: number;
  // Spine & Chest
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  breathScale: number;
  // Neck & Head
  headPitch: number;
  headYaw: number;
  headRoll: number;
  // Left & Right Arms (Shoulder + Elbow + Hand)
  lShoulderX: number;
  lShoulderY: number;
  lShoulderZ: number;
  lElbowX: number;
  lElbowZ: number;
  lHandPitch: number;
  lHandRoll: number;
  rShoulderX: number;
  rShoulderY: number;
  rShoulderZ: number;
  rElbowX: number;
  rElbowZ: number;
  rHandPitch: number;
  rHandRoll: number;
  // Left & Right Legs (Hip + Knee + Ankle)
  lHipX: number;
  lHipZ: number;
  lKneeX: number;
  lAnkleX: number;
  rHipX: number;
  rHipZ: number;
  rKneeX: number;
  rAnkleX: number;
  // Props & FX Weights (0..1)
  sunglassesWeight: number;
  emberWeight: number;
  holoLaptopWeight: number;
  magnifierWeight: number;
  sparkleWeight: number;
  zzzWeight: number;
  shieldWeight: number;
  scarfWindBoost: number;
  // Face Expression Override
  expression: ExpressionPreset;
  eyeLookX: number;
  eyeLookY: number;
  blushAmount: number;
  browTilt: number;
}

export interface ContextIntentInput {
  text?: string;
  userText?: string;
  mood?: string;
  toolTrace?: Array<{
    tool: string;
    ok?: boolean;
    result?: { ok?: boolean; code?: string };
  }>;
}

// ---------------------------------------------------------------------------
// 84-Action Catalog (42 Core + 42 Extended Pack)
// ---------------------------------------------------------------------------

const CORE_ACTION_CATALOG: ActionMeta[] = [
  // Idle / Living (8)
  { id: 'idle_breathe', label: '自然待机', category: 'idle', durationSec: 4.2, loop: true, defaultExpression: 'smirk' },
  { id: 'stretch_yawn', label: '伸懒腰', category: 'idle', durationSec: 3.6, loop: false, defaultExpression: 'sleepy' },
  { id: 'check_watch', label: '看表计时', category: 'idle', durationSec: 2.9, loop: false, defaultExpression: 'focused' },
  { id: 'heel_bounce', label: '踮脚轻晃', category: 'idle', durationSec: 3.4, loop: true, defaultExpression: 'happy' },
  { id: 'juggle_ember', label: '玩弄火苗', category: 'idle', durationSec: 3.8, loop: true, defaultExpression: 'smirk' },
  { id: 'look_around', label: '东张西望', category: 'idle', durationSec: 3.6, loop: false, defaultExpression: 'curious' },
  { id: 'adjust_scarf', label: '整理围巾', category: 'idle', durationSec: 2.8, loop: false, defaultExpression: 'cool' },
  { id: 'impatient_tap', label: '轻点脚尖', category: 'idle', durationSec: 3.2, loop: true, defaultExpression: 'tsundere' },

  // Social & Greeting (7)
  { id: 'wave', label: '元气挥手', category: 'social', durationSec: 2.8, loop: false, defaultExpression: 'happy' },
  { id: 'salute', label: '帅气敬礼', category: 'social', durationSec: 2.6, loop: false, defaultExpression: 'proud' },
  { id: 'bow', label: '礼貌鞠躬', category: 'social', durationSec: 3.0, loop: false, defaultExpression: 'happy' },
  { id: 'fist_bump', label: '隔空碰拳', category: 'social', durationSec: 2.5, loop: false, defaultExpression: 'cool' },
  { id: 'peace_sign', label: '俏皮比耶', category: 'social', durationSec: 2.8, loop: false, defaultExpression: 'happy' },
  { id: 'hands_on_hips', label: '叉腰得意', category: 'social', durationSec: 3.4, loop: true, defaultExpression: 'proud' },
  { id: 'beckon_come', label: '招手过来', category: 'social', durationSec: 2.7, loop: false, defaultExpression: 'smirk' },

  // Listening & Thinking (6)
  { id: 'cup_ear', label: '侧耳倾听', category: 'listen', durationSec: 3.2, loop: true, defaultExpression: 'curious' },
  { id: 'lean_in', label: '前倾专注', category: 'listen', durationSec: 3.4, loop: true, defaultExpression: 'focused' },
  { id: 'nod_agree', label: '点头赞同', category: 'listen', durationSec: 2.4, loop: false, defaultExpression: 'happy' },
  { id: 'head_tilt_curious', label: '歪头好奇', category: 'listen', durationSec: 2.9, loop: false, defaultExpression: 'curious' },
  { id: 'chin_stroke', label: '托腮思考', category: 'listen', durationSec: 3.8, loop: true, defaultExpression: 'focused' },
  { id: 'eureka_snap', label: '灵光一闪', category: 'listen', durationSec: 2.6, loop: false, defaultExpression: 'surprised' },

  // Speaking & Storytelling (7)
  { id: 'talk_gesture', label: '畅聊手势', category: 'speak', durationSec: 3.6, loop: true, defaultExpression: 'smirk' },
  { id: 'recite_poetry', label: '吟诗作赋', category: 'speak', durationSec: 4.6, loop: true, defaultExpression: 'poetic' },
  { id: 'point_emphasize', label: '划重点', category: 'speak', durationSec: 2.7, loop: false, defaultExpression: 'proud' },
  { id: 'count_points', label: '掰指细数', category: 'speak', durationSec: 3.8, loop: true, defaultExpression: 'focused' },
  { id: 'shrug', label: '无奈摊手', category: 'speak', durationSec: 2.6, loop: false, defaultExpression: 'smirk' },
  { id: 'whisper_lean', label: '贴耳悄悄话', category: 'speak', durationSec: 3.3, loop: true, defaultExpression: 'whisper' },
  { id: 'mic_drop', label: '霸气甩麦', category: 'speak', durationSec: 3.1, loop: false, defaultExpression: 'cool' },

  // Work, Coding & PC Control (7)
  { id: 'type_code', label: '全息敲代码', category: 'work', durationSec: 4.0, loop: true, defaultExpression: 'focused' },
  { id: 'swipe_windows', label: '凌空划窗', category: 'work', durationSec: 3.4, loop: true, defaultExpression: 'cool' },
  { id: 'inspect_files', label: '放大镜排查', category: 'work', durationSec: 3.8, loop: true, defaultExpression: 'curious' },
  { id: 'run_terminal', label: '终端指令', category: 'work', durationSec: 3.6, loop: true, defaultExpression: 'focused' },
  { id: 'check_list', label: '核对清单', category: 'work', durationSec: 3.4, loop: true, defaultExpression: 'happy' },
  { id: 'security_scan', label: '安全巡检', category: 'work', durationSec: 3.6, loop: true, defaultExpression: 'cool' },
  { id: 'emergency_freeze', label: '紧急制动', category: 'work', durationSec: 2.8, loop: false, defaultExpression: 'surprised' },

  // Emotions & Tsundere Personality (7)
  { id: 'tsundere_hmph', label: '傲娇抱臂', category: 'emotion', durationSec: 3.6, loop: true, defaultExpression: 'tsundere' },
  { id: 'shy_blush', label: '害羞脸红', category: 'emotion', durationSec: 3.2, loop: false, defaultExpression: 'blush' },
  { id: 'cool_shades', label: '戴墨镜装酷', category: 'emotion', durationSec: 3.4, loop: true, defaultExpression: 'cool' },
  { id: 'victory_jump', label: '欢呼起跳', category: 'emotion', durationSec: 2.4, loop: false, defaultExpression: 'happy' },
  { id: 'spin_celebrate', label: '炫酷转圈', category: 'emotion', durationSec: 2.5, loop: false, defaultExpression: 'proud' },
  { id: 'facepalm', label: '扶额无语', category: 'emotion', durationSec: 2.9, loop: false, defaultExpression: 'tsundere' },
  { id: 'sleepy_doze', label: '打盹犯困', category: 'emotion', durationSec: 4.8, loop: true, defaultExpression: 'sleepy' },
];

export const ACTION_CATALOG: ActionMeta[] = [
  ...CORE_ACTION_CATALOG,
  ...EXTENDED_ACTION_CATALOG,
];

export const ACTION_META_MAP: Record<MossActionId, ActionMeta> = ACTION_CATALOG.reduce(
  (acc, meta) => {
    acc[meta.id] = meta;
    return acc;
  },
  {} as Record<MossActionId, ActionMeta>
);

export const IDLE_ACTION_IDS: readonly MossActionId[] = [
  'idle_breathe',
  'adjust_scarf',
  'look_around',
  'heel_bounce',
  'juggle_ember',
  'check_watch',
  'stretch_yawn',
  'impatient_tap',
];

export function getActionMeta(id: MossActionId): ActionMeta {
  return ACTION_META_MAP[id];
}

export function getActionsByCategory(category: ActionCategory): ActionMeta[] {
  return ACTION_CATALOG.filter((a) => a.category === category);
}

// ---------------------------------------------------------------------------
// Legacy & Natural Alias Normalization
// ---------------------------------------------------------------------------

const LEGACY_ACTION_ALIASES: Record<string, MossActionId> = {
  // Mandatory legacy MossActionOverride names
  spin: 'spin_celebrate',
  working: 'type_code',
  flame: 'juggle_ember',
  sunglasses: 'cool_shades',
  cool: 'cool_shades',
  jump: 'victory_jump',
  sleepy: 'sleepy_doze',
  wave: 'wave',
  // Helpful semantic aliases
  idle: 'idle_breathe',
  breathe: 'idle_breathe',
  stretch: 'stretch_yawn',
  yawn: 'stretch_yawn',
  watch: 'check_watch',
  bounce: 'heel_bounce',
  ember: 'juggle_ember',
  scarf: 'adjust_scarf',
  tap: 'impatient_tap',
  greet: 'wave',
  hello: 'wave',
  hi: 'wave',
  fist: 'fist_bump',
  peace: 'peace_sign',
  v_sign: 'peace_sign',
  hips: 'hands_on_hips',
  beckon: 'beckon_come',
  listen: 'lean_in',
  listening: 'lean_in',
  nod: 'nod_agree',
  curious: 'head_tilt_curious',
  think: 'chin_stroke',
  thinking: 'chin_stroke',
  eureka: 'eureka_snap',
  idea: 'eureka_snap',
  speak: 'talk_gesture',
  speaking: 'talk_gesture',
  talk: 'talk_gesture',
  poetry: 'recite_poetry',
  poem: 'recite_poetry',
  point: 'point_emphasize',
  count: 'count_points',
  whisper: 'whisper_lean',
  micdrop: 'mic_drop',
  code: 'type_code',
  coding: 'type_code',
  swipe: 'swipe_windows',
  inspect: 'inspect_files',
  magnifier: 'inspect_files',
  terminal: 'run_terminal',
  checklist: 'check_list',
  scan: 'security_scan',
  shield: 'security_scan',
  freeze: 'emergency_freeze',
  stop: 'emergency_freeze',
  tsundere: 'tsundere_hmph',
  hmph: 'tsundere_hmph',
  shy: 'shy_blush',
  blush: 'shy_blush',
  shades: 'cool_shades',
  celebrate: 'victory_jump',
  victory: 'victory_jump',
  doze: 'sleepy_doze',
  sleep: 'sleepy_doze',
  ...EXTENDED_ACTION_ALIASES,
};

export function normalizeActionId(raw?: string | null): MossActionId | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!key) return null;
  if (key in ACTION_META_MAP) {
    return key as MossActionId;
  }
  return LEGACY_ACTION_ALIASES[key] ?? null;
}

// ---------------------------------------------------------------------------
// Math & Easing Primitives (12-Principles Organic Motion)
// ---------------------------------------------------------------------------

const TAU = Math.PI * 2;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

/** Smooth bell envelope: eases in [0..inEnd], holds 1, eases out [outStart..1]. */
function bell(phase: number, inEnd = 0.18, outStart = 0.82): number {
  return smoothstep(0, inEnd, phase) * (1 - smoothstep(outStart, 1, phase));
}

/** Localized smooth pulse peaking at 1 at `peak` inside [start..end]. */
function pulse(phase: number, start: number, peak: number, end: number): number {
  if (phase <= start || phase >= end) return 0;
  if (phase <= peak) return smoothstep(start, peak, phase);
  return 1 - smoothstep(peak, end, phase);
}

/** Smooth S-curve cubic ease-in-out. */
function easeInOutCubic(x: number): number {
  const u = clamp(x, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

/** Overshoot ease-out for snappy cartoon/Pixar follow-through. */
function easeOutBack(x: number, overshoot = 1.45): number {
  const u = clamp(x, 0, 1) - 1;
  return 1 + (overshoot + 1) * u * u * u + overshoot * u * u;
}

/** Keeps planted sneakers level on ground unless lifted/tapping. */
function groundAnkle(hipX: number, kneeX: number, airWeight = 0, extra = 0): number {
  return -(hipX + kneeX) * (1 - clamp(airWeight, 0, 1)) + extra;
}

// ---------------------------------------------------------------------------
// Neutral Base Pose & Blending
// ---------------------------------------------------------------------------

export function createNeutralPose(): ArticulatedPose {
  return {
    rootY: 0,
    rootX: 0,
    rootZ: 0,
    rootYaw: 0,
    pelvisRoll: 0,
    pelvisPitch: 0,

    spinePitch: 0.02,
    spineYaw: 0,
    spineRoll: 0,
    breathScale: 1,

    headPitch: 0,
    headYaw: 0,
    headRoll: 0,

    // Confident relaxed hands resting near cargo-shorts pockets (Moss signature!)
    lShoulderX: 0.08,
    lShoulderY: 0.14,
    lShoulderZ: -0.20,
    lElbowX: -0.44,
    lElbowZ: 0.04,
    lHandPitch: 0.04,
    lHandRoll: 0.06,

    rShoulderX: 0.08,
    rShoulderY: -0.14,
    rShoulderZ: 0.20,
    rElbowX: -0.44,
    rElbowZ: -0.04,
    rHandPitch: 0.04,
    rHandRoll: -0.06,

    lHipX: -0.03,
    lHipZ: -0.045,
    lKneeX: 0.05,
    lAnkleX: -0.02,

    rHipX: -0.03,
    rHipZ: 0.045,
    rKneeX: 0.05,
    rAnkleX: -0.02,

    sunglassesWeight: 0,
    emberWeight: 0,
    holoLaptopWeight: 0,
    magnifierWeight: 0,
    sparkleWeight: 0,
    zzzWeight: 0,
    shieldWeight: 0,
    scarfWindBoost: 0,

    expression: 'smirk',
    eyeLookX: 0,
    eyeLookY: 0,
    blushAmount: 0,
    browTilt: 0,
  };
}

/** Smoothly interpolates two ArticulatedPoses (alpha in 0..1). */
export function blendPoses(a: ArticulatedPose, b: ArticulatedPose, alpha: number): ArticulatedPose {
  const k = clamp(alpha, 0, 1);
  return {
    rootY: lerp(a.rootY, b.rootY, k),
    rootX: lerp(a.rootX, b.rootX, k),
    rootZ: lerp(a.rootZ, b.rootZ, k),
    rootYaw: lerp(a.rootYaw, b.rootYaw, k),
    pelvisRoll: lerp(a.pelvisRoll, b.pelvisRoll, k),
    pelvisPitch: lerp(a.pelvisPitch, b.pelvisPitch, k),

    spinePitch: lerp(a.spinePitch, b.spinePitch, k),
    spineYaw: lerp(a.spineYaw, b.spineYaw, k),
    spineRoll: lerp(a.spineRoll, b.spineRoll, k),
    breathScale: lerp(a.breathScale, b.breathScale, k),

    headPitch: lerp(a.headPitch, b.headPitch, k),
    headYaw: lerp(a.headYaw, b.headYaw, k),
    headRoll: lerp(a.headRoll, b.headRoll, k),

    lShoulderX: lerp(a.lShoulderX, b.lShoulderX, k),
    lShoulderY: lerp(a.lShoulderY, b.lShoulderY, k),
    lShoulderZ: lerp(a.lShoulderZ, b.lShoulderZ, k),
    lElbowX: lerp(a.lElbowX, b.lElbowX, k),
    lElbowZ: lerp(a.lElbowZ, b.lElbowZ, k),
    lHandPitch: lerp(a.lHandPitch, b.lHandPitch, k),
    lHandRoll: lerp(a.lHandRoll, b.lHandRoll, k),

    rShoulderX: lerp(a.rShoulderX, b.rShoulderX, k),
    rShoulderY: lerp(a.rShoulderY, b.rShoulderY, k),
    rShoulderZ: lerp(a.rShoulderZ, b.rShoulderZ, k),
    rElbowX: lerp(a.rElbowX, b.rElbowX, k),
    rElbowZ: lerp(a.rElbowZ, b.rElbowZ, k),
    rHandPitch: lerp(a.rHandPitch, b.rHandPitch, k),
    rHandRoll: lerp(a.rHandRoll, b.rHandRoll, k),

    lHipX: lerp(a.lHipX, b.lHipX, k),
    lHipZ: lerp(a.lHipZ, b.lHipZ, k),
    lKneeX: lerp(a.lKneeX, b.lKneeX, k),
    lAnkleX: lerp(a.lAnkleX, b.lAnkleX, k),

    rHipX: lerp(a.rHipX, b.rHipX, k),
    rHipZ: lerp(a.rHipZ, b.rHipZ, k),
    rKneeX: lerp(a.rKneeX, b.rKneeX, k),
    rAnkleX: lerp(a.rAnkleX, b.rAnkleX, k),

    sunglassesWeight: clamp(lerp(a.sunglassesWeight, b.sunglassesWeight, k), 0, 1),
    emberWeight: clamp(lerp(a.emberWeight, b.emberWeight, k), 0, 1),
    holoLaptopWeight: clamp(lerp(a.holoLaptopWeight, b.holoLaptopWeight, k), 0, 1),
    magnifierWeight: clamp(lerp(a.magnifierWeight, b.magnifierWeight, k), 0, 1),
    sparkleWeight: clamp(lerp(a.sparkleWeight, b.sparkleWeight, k), 0, 1),
    zzzWeight: clamp(lerp(a.zzzWeight, b.zzzWeight, k), 0, 1),
    shieldWeight: clamp(lerp(a.shieldWeight, b.shieldWeight, k), 0, 1),
    scarfWindBoost: clamp(lerp(a.scarfWindBoost, b.scarfWindBoost, k), 0, 1),

    expression: k >= 0.45 ? b.expression : a.expression,
    eyeLookX: clamp(lerp(a.eyeLookX, b.eyeLookX, k), -1, 1),
    eyeLookY: clamp(lerp(a.eyeLookY, b.eyeLookY, k), -1, 1),
    blushAmount: clamp(lerp(a.blushAmount, b.blushAmount, k), 0, 1),
    browTilt: clamp(lerp(a.browTilt, b.browTilt, k), -1, 1),
  };
}

/** Helper to apply natural contrapposto weight shift + breath foundation onto any pose. */
function applyOrganicLivingBase(p: ArticulatedPose, t: number, scale = 1): void {
  const breath = Math.sin(t * 2.2);
  const breathDelay = Math.sin(t * 2.2 - 0.38);
  const sway = (Math.sin(t * 0.92) * 0.68 + Math.sin(t * 0.43 + 1.15) * 0.32) * scale;

  p.rootX += sway * 0.048;
  p.pelvisRoll += -sway * 0.062;
  p.spineRoll += sway * 0.055;
  p.spineYaw += -sway * 0.065;
  p.spinePitch += breath * 0.018 * scale;
  p.breathScale = 1 + breath * 0.018 * scale;

  p.headRoll += -sway * 0.032 + Math.sin(t * 1.35 + 0.5) * 0.022 * scale;
  p.headYaw += Math.sin(t * 0.62) * 0.045 * scale;

  // Subtle asymmetric shoulder breath follow-through
  p.lShoulderZ += breathDelay * 0.026 * scale;
  p.rShoulderZ -= breathDelay * 0.026 * scale;
  p.lShoulderX += Math.sin(t * 1.12) * 0.03 * scale;
  p.rShoulderX -= Math.sin(t * 1.12 + 0.45) * 0.03 * scale;

  // Subtle knee relaxation on unloaded leg
  const wRatio = clamp(p.rootX / 0.06, -1, 1);
  const lRelax = Math.max(0, wRatio);
  const rRelax = Math.max(0, -wRatio);
  p.lKneeX += lRelax * 0.12 * scale;
  p.rKneeX += rRelax * 0.12 * scale;
  p.lHipX -= lRelax * 0.06 * scale;
  p.rHipX -= rRelax * 0.06 * scale;
  p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
  p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);
}

// ---------------------------------------------------------------------------
// 42 Handcrafted Continuous Articulated Action Evaluators
// ---------------------------------------------------------------------------

export function evaluateActionPose(
  actionId: MossActionId,
  t: number,
  phase01: number,
  intensity = 1
): ArticulatedPose {
  const phase = clamp(phase01, 0, 1);
  let p = createNeutralPose();
  p.expression = ACTION_META_MAP[actionId].defaultExpression;

  if (isExtendedActionId(actionId)) {
    p = evaluateExtendedActionPose(actionId, t, phase, intensity, p);
  } else switch (actionId) {
    // =========================================================================
    // CATEGORY 1: IDLE / LIVING (8)
    // =========================================================================

    case 'idle_breathe': {
      // Relaxed streetwear contrapposto with subtle rhythmic shoulder groove & warm glance
      applyOrganicLivingBase(p, t, 1.0);
      const microLook = Math.sin(t * 0.58) * 0.22 + Math.sin(t * 1.31 + 0.9) * 0.09;
      p.rootYaw = Math.sin(t * 0.48) * 0.09;
      p.headYaw += microLook * 0.32;
      p.headPitch = Math.sin(t * 1.1 + 0.4) * 0.035;
      p.lElbowX = -0.44 + Math.sin(t * 1.55) * 0.045;
      p.rElbowX = -0.42 + Math.cos(t * 1.48 + 0.4) * 0.045;
      p.eyeLookX = clamp(microLook, -0.5, 0.5);
      p.eyeLookY = Math.sin(t * 0.77) * 0.1;
      p.expression = 'smirk';
      break;
    }

    case 'stretch_yawn': {
      // Anticipation crouch (0..0.14) -> luxurious high overhead arm stretch + back arch (0.14..0.68) -> cozy shake-out (0.68..1.0)
      const crouch = pulse(phase, 0, 0.08, 0.18);
      const stretch = bell(clamp((phase - 0.12) / 0.62, 0, 1), 0.24, 0.72);
      const shake = pulse(phase, 0.72, 0.85, 0.98);
      const wiggle = Math.sin(t * 13.5) * shake;

      p.rootY = -0.045 * crouch + 0.042 * stretch;
      p.rootX = Math.sin(phase * Math.PI) * 0.03;
      p.pelvisPitch = -0.08 * stretch + 0.06 * crouch;
      p.spinePitch = 0.08 * crouch - 0.22 * stretch;
      p.spineRoll = Math.sin(t * 2.2) * 0.08 * stretch;
      p.breathScale = 1 + 0.055 * stretch;

      p.headPitch = 0.12 * crouch - 0.24 * stretch + 0.08 * shake;
      p.headRoll = 0.14 * stretch + wiggle * 0.06;

      // Asymmetric overhead stretch (left slightly higher than right!)
      p.lShoulderZ = lerp(-0.20, -2.42 + Math.sin(t * 2.4) * 0.08, stretch) + wiggle * 0.12;
      p.lShoulderX = lerp(0.08, -0.32, stretch);
      p.lElbowX = lerp(-0.44, -0.18, stretch);
      p.lHandPitch = -0.25 * stretch;

      p.rShoulderZ = lerp(0.20, 2.24 - Math.sin(t * 2.4 + 0.5) * 0.08, stretch) - wiggle * 0.12;
      p.rShoulderX = lerp(0.08, -0.24, stretch);
      p.rElbowX = lerp(-0.44, -0.28, stretch);
      p.rHandPitch = -0.22 * stretch;

      // Subtle tiptoe lift on peak stretch
      p.lKneeX = 0.24 * crouch;
      p.rKneeX = 0.24 * crouch;
      p.lHipX = -0.12 * crouch;
      p.rHipX = -0.12 * crouch;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, 0, 0.16 * stretch);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, 0, 0.14 * stretch);

      p.zzzWeight = 0.28 * stretch;
      p.scarfWindBoost = 0.25 * stretch;
      p.expression = stretch > 0.45 ? 'sleepy' : 'happy';
      p.eyeLookY = 0.35 * stretch;
      p.browTilt = -0.35 * stretch;
      break;
    }

    case 'check_watch': {
      // Lifts left forearm horizontally across torso, tilts head down reading holo-watch, slight knowing nod
      applyOrganicLivingBase(p, t, 0.35);
      const env = bell(phase, 0.18, 0.80);
      const readNod = pulse(phase, 0.45, 0.56, 0.72) * 0.12;
      const tapFinger = Math.sin(t * 7.5) * 0.05 * env;

      p.rootYaw = lerp(0, 0.16, env);
      p.spinePitch = lerp(0.02, 0.11, env);
      p.spineYaw = lerp(0, 0.14, env);
      p.headPitch = lerp(0, 0.34 + readNod, env);
      p.headYaw = lerp(0, 0.26, env);
      p.headRoll = lerp(0, -0.12, env);

      // Left arm up in horizontal watch-checking pose
      p.lShoulderX = lerp(0.08, -0.82, env);
      p.lShoulderY = lerp(0.14, 0.42, env);
      p.lShoulderZ = lerp(-0.20, 0.28, env);
      p.lElbowX = lerp(-0.44, -1.22, env);
      p.lElbowZ = lerp(0.04, 0.48, env);
      p.lHandRoll = lerp(0.06, -0.55, env);

      // Right hand casually rests on hip or hovers slightly to tap watch face
      p.rShoulderX = lerp(0.08, -0.38 + tapFinger, env);
      p.rShoulderZ = lerp(0.20, -0.08, env);
      p.rElbowX = lerp(-0.44, -0.88, env);
      p.rHandPitch = tapFinger * 1.4;

      p.eyeLookX = 0.38 * env;
      p.eyeLookY = -0.62 * env;
      p.browTilt = 0.18 * env;
      p.expression = 'focused';
      break;
    }

    case 'heel_bounce': {
      // Cheerful rhythmic musical bounce on balls of feet with playful arm swing
      const beat = t * 5.2;
      const hop = Math.abs(Math.sin(beat));
      const side = Math.sin(beat * 0.5);
      const armLag = Math.sin(beat * 0.5 - 0.35);

      p.rootY = hop * 0.068 - 0.015;
      p.rootX = side * 0.062;
      p.rootYaw = side * 0.14;
      p.pelvisRoll = -side * 0.08;

      p.spinePitch = 0.03 + (1 - hop) * 0.04;
      p.spineRoll = side * 0.09;
      p.spineYaw = -side * 0.12;
      p.breathScale = 1 + hop * 0.025;

      p.headPitch = -hop * 0.05 + Math.sin(beat) * 0.04;
      p.headRoll = -side * 0.11;
      p.headYaw = side * 0.1;

      p.lShoulderZ = -0.32 - hop * 0.14 + armLag * 0.12;
      p.lShoulderX = -0.12 + armLag * 0.24;
      p.lElbowX = -0.62 - hop * 0.12;
      p.lHandRoll = armLag * 0.22;

      p.rShoulderZ = 0.32 + hop * 0.14 + armLag * 0.12;
      p.rShoulderX = -0.12 - armLag * 0.24;
      p.rElbowX = -0.62 - hop * 0.12;
      p.rHandRoll = -armLag * 0.22;

      const kneeBounce = (1 - hop) * 0.22;
      p.lKneeX = kneeBounce + Math.max(0, side) * 0.08;
      p.rKneeX = kneeBounce + Math.max(0, -side) * 0.08;
      p.lHipX = -p.lKneeX * 0.52;
      p.rHipX = -p.rKneeX * 0.52;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, 0, hop * 0.22);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, 0, hop * 0.22);

      p.scarfWindBoost = 0.32 + hop * 0.2;
      p.sparkleWeight = 0.22;
      p.eyeLookX = side * 0.25;
      p.eyeLookY = 0.12;
      p.expression = 'happy';
      break;
    }

    case 'juggle_ember': {
      // Playfully tossing glowing cyan-crimson ember left-right while eyes track the arc!
      const cyc = t * 3.1;
      const toss = Math.sin(cyc); // -1 left hand high -> +1 right hand high
      const arc = Math.abs(Math.cos(cyc));
      const lThrow = Math.max(0, -toss);
      const rThrow = Math.max(0, toss);

      p.rootX = toss * 0.045;
      p.rootY = arc * 0.028;
      p.rootYaw = -toss * 0.14;
      p.pelvisRoll = -toss * 0.055;
      p.spinePitch = 0.05;
      p.spineYaw = toss * 0.14;
      p.spineRoll = toss * 0.05;

      // Eyes & head smoothly track the floating ember arc
      p.headYaw = -toss * 0.26;
      p.headPitch = -0.06 - arc * 0.14;
      p.headRoll = toss * 0.1;

      p.lShoulderZ = -0.68 - lThrow * 0.38;
      p.lShoulderX = -0.74 - lThrow * 0.34;
      p.lElbowX = -0.66 - lThrow * 0.22;
      p.lHandPitch = -0.25 - lThrow * 0.35;
      p.lHandRoll = 0.25 + toss * 0.2;

      p.rShoulderZ = 0.68 + rThrow * 0.38;
      p.rShoulderX = -0.74 - rThrow * 0.34;
      p.rElbowX = -0.66 - rThrow * 0.22;
      p.rHandPitch = -0.25 - rThrow * 0.35;
      p.rHandRoll = -0.25 + toss * 0.2;

      p.lKneeX = 0.08 + rThrow * 0.08;
      p.rKneeX = 0.08 + lThrow * 0.08;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.emberWeight = 1.0;
      p.sparkleWeight = 0.35 + arc * 0.3;
      p.scarfWindBoost = 0.35;
      p.eyeLookX = clamp(-toss * 0.72, -1, 1);
      p.eyeLookY = clamp(0.15 + arc * 0.45, -1, 1);
      p.browTilt = 0.22;
      p.expression = 'smirk';
      break;
    }

    case 'look_around': {
      // Curious scan left -> brief pause -> curious scan right -> return to user!
      applyOrganicLivingBase(p, t, 0.45);
      const lookLeft = pulse(phase, 0.05, 0.26, 0.48);
      const lookRight = pulse(phase, 0.44, 0.68, 0.94);
      const dir = lookLeft - lookRight; // + left, - right
      const scanAmt = Math.max(lookLeft, lookRight);

      p.rootYaw = dir * 0.34;
      p.rootX = dir * 0.04;
      p.spineYaw = dir * 0.22;
      p.spinePitch = 0.05 * scanAmt;
      p.headYaw = dir * 0.46;
      p.headPitch = -0.05 * lookLeft + 0.06 * lookRight;
      p.headRoll = -dir * 0.14;

      // One hand lifts slightly like shading eyes / balancing curiosity
      p.rShoulderX = lerp(0.08, -0.58, lookRight);
      p.rShoulderZ = lerp(0.20, 0.48, lookRight);
      p.rElbowX = lerp(-0.44, -0.92, lookRight);

      p.lShoulderX = lerp(0.08, -0.42, lookLeft);
      p.lShoulderZ = lerp(-0.20, -0.38, lookLeft);
      p.lElbowX = lerp(-0.44, -0.78, lookLeft);

      p.eyeLookX = clamp(dir * 0.85, -1, 1);
      p.eyeLookY = 0.12 * lookLeft - 0.08 * lookRight;
      p.browTilt = -0.15 * scanAmt;
      p.expression = 'curious';
      break;
    }

    case 'adjust_scarf': {
      // Cool anime-hero scarf collar tug & heroic chin tilt with breeze flourish
      applyOrganicLivingBase(p, t, 0.35);
      const env = bell(phase, 0.18, 0.80);
      const tug = Math.sin(clamp((phase - 0.22) / 0.52, 0, 1) * Math.PI * 2) * 0.12 * env;

      p.rootYaw = lerp(0, -0.22, env);
      p.spinePitch = lerp(0.02, -0.06, env);
      p.spineYaw = lerp(0, -0.12, env);
      p.headPitch = lerp(0, -0.08, env);
      p.headYaw = lerp(0, 0.20, env);
      p.headRoll = lerp(0, -0.10, env);

      // Right hand reaches cleanly to crimson scarf collar and adjusts it
      p.rShoulderX = lerp(0.08, -1.16 + tug, env);
      p.rShoulderY = lerp(-0.14, -0.34, env);
      p.rShoulderZ = lerp(0.20, -0.22, env);
      p.rElbowX = lerp(-0.44, -1.32 - tug * 0.6, env);
      p.rElbowZ = lerp(-0.04, -0.35, env);
      p.rHandPitch = lerp(0.04, 0.3, env);

      // Left hand cool in pocket/hip
      p.lShoulderZ = lerp(-0.20, -0.44, env);
      p.lShoulderX = lerp(0.08, 0.12, env);
      p.lElbowX = lerp(-0.44, -0.78, env);

      p.scarfWindBoost = 0.82 * env;
      p.eyeLookX = -0.28 * env;
      p.browTilt = 0.25 * env;
      p.expression = 'cool';
      break;
    }

    case 'impatient_tap': {
      // Hands half-cocked on waist, quick rhythmic right-toe tap, mildly impatient smirk
      const tap = Math.pow(Math.max(0, Math.sin(t * 9.6)), 1.6);
      const sigh = Math.sin(t * 1.9);

      p.rootX = -0.068;
      p.rootYaw = -0.18;
      p.pelvisRoll = 0.085;
      p.spineRoll = -0.09;
      p.spinePitch = 0.03 + sigh * 0.025;
      p.breathScale = 1 + sigh * 0.028;

      p.headPitch = 0.05 + sigh * 0.03;
      p.headYaw = 0.14 + Math.sin(t * 1.1) * 0.08;
      p.headRoll = -0.11;

      // Left hand on hip, right arm loosely folded
      p.lShoulderZ = -0.58;
      p.lShoulderX = 0.06;
      p.lElbowX = -1.04;
      p.lElbowZ = 0.34;

      p.rShoulderZ = -0.34;
      p.rShoulderX = -0.68;
      p.rElbowX = -1.06;
      p.rElbowZ = -0.36;

      // Weight on left leg; right foot taps briskly!
      p.lKneeX = 0.06;
      p.lHipX = -0.03;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);

      p.rHipX = -0.12;
      p.rHipZ = 0.09;
      p.rKneeX = 0.16;
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, 0, -0.34 * tap);

      p.eyeLookX = 0.28 + Math.sin(t * 1.1) * 0.22;
      p.eyeLookY = 0.18;
      p.browTilt = 0.42;
      p.expression = 'tsundere';
      break;
    }

    // =========================================================================
    // CATEGORY 2: SOCIAL & GREETING (7)
    // =========================================================================

    case 'wave': {
      // Energetic warm right-hand overhead wave with torso tilt & wrist follow-through
      const env = bell(phase, 0.16, 0.82);
      const wag = Math.sin(t * 12.2);
      const wristLag = Math.sin(t * 12.2 - 0.55);

      p.rootX = lerp(0, -0.045, env);
      p.rootY = Math.abs(wag) * 0.024 * env;
      p.rootYaw = lerp(0, -0.10, env);
      p.pelvisRoll = lerp(0, 0.05, env);

      p.spineRoll = lerp(0, -0.12 + wag * 0.03, env);
      p.spinePitch = lerp(0.02, -0.03, env);
      p.headRoll = lerp(0, 0.14 + wag * 0.04, env);
      p.headPitch = lerp(0, -0.05, env);

      // Left arm balanced outward cheerfully
      p.lShoulderZ = lerp(-0.20, -0.44, env);
      p.lShoulderX = lerp(0.08, 0.04, env);
      p.lElbowX = lerp(-0.44, -0.58, env);

      // Right arm raised high & waving briskly
      p.rShoulderZ = lerp(0.20, 2.28 + wag * 0.34, env);
      p.rShoulderX = lerp(0.08, -0.26, env);
      p.rElbowX = lerp(-0.44, -0.38 + wag * 0.08, env);
      p.rHandRoll = wristLag * 0.42 * env;

      p.lKneeX = 0.06;
      p.rKneeX = 0.10 * env;
      p.lHipX = -0.03;
      p.rHipX = -0.06 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = 0.42 * env;
      p.scarfWindBoost = 0.35 * env;
      p.eyeLookY = 0.06;
      p.expression = 'happy';
      break;
    }

    case 'salute': {
      // Crisp heroic two-finger brow salute with chest puffed & proud chin lift
      const snapIn = easeOutBack(clamp(phase / 0.24, 0, 1), 1.35);
      const release = 1 - smoothstep(0.76, 1.0, phase);
      const env = clamp(snapIn, 0, 1.15) * release;
      const hold = bell(phase, 0.22, 0.78);

      p.rootY = 0.032 * hold;
      p.rootYaw = -0.08 * hold;
      p.spinePitch = lerp(0.02, -0.09, hold);
      p.breathScale = 1 + 0.04 * hold;

      p.headPitch = lerp(0, -0.08, hold);
      p.headYaw = lerp(0, 0.08, hold);
      p.headRoll = lerp(0, -0.06, hold);

      // Right hand snaps crisply to brow temple!
      p.rShoulderZ = lerp(0.20, 1.48, clamp(env, 0, 1));
      p.rShoulderX = lerp(0.08, -1.05, clamp(env, 0, 1));
      p.rShoulderY = lerp(-0.14, -0.35, clamp(env, 0, 1));
      p.rElbowX = lerp(-0.44, -1.48, clamp(env, 0, 1));
      p.rElbowZ = lerp(-0.04, -0.32, clamp(env, 0, 1));
      p.rHandPitch = lerp(0.04, -0.25, hold);

      // Left arm straight & crisp at side
      p.lShoulderZ = lerp(-0.20, -0.14, hold);
      p.lShoulderX = lerp(0.08, 0.04, hold);
      p.lElbowX = lerp(-0.44, -0.18, hold);

      // Feet snap neatly together
      p.lHipZ = lerp(-0.045, -0.02, hold);
      p.rHipZ = lerp(0.045, 0.02, hold);
      p.lKneeX = 0.03;
      p.rKneeX = 0.03;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = 0.45 * hold;
      p.scarfWindBoost = 0.42 * hold;
      p.browTilt = 0.25 * hold;
      p.expression = 'proud';
      break;
    }

    case 'bow': {
      // Sincere graceful bow: gentle inhale prep -> deep respectful bow -> warm smile rise
      const prep = pulse(phase, 0, 0.12, 0.24);
      const dip = bell(clamp((phase - 0.14) / 0.74, 0, 1), 0.28, 0.68);

      p.rootY = 0.015 * prep - 0.055 * dip;
      p.rootZ = 0.06 * dip;
      p.pelvisPitch = 0.18 * dip;
      p.spinePitch = -0.05 * prep + 0.56 * dip;
      p.headPitch = -0.04 * prep + 0.34 * dip;

      // Arms neatly angled along sides / slight respectful sweep
      p.lShoulderZ = lerp(-0.20, -0.12, dip);
      p.lShoulderX = lerp(0.08, 0.24, dip);
      p.lElbowX = lerp(-0.44, -0.22, dip);

      p.rShoulderZ = lerp(0.20, -0.26, dip);
      p.rShoulderX = lerp(0.08, -0.62, dip);
      p.rElbowX = lerp(-0.44, -0.96, dip);

      p.lKneeX = 0.14 * dip;
      p.rKneeX = 0.14 * dip;
      p.lHipX = -0.18 * dip;
      p.rHipX = -0.18 * dip;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.eyeLookY = -0.35 * dip;
      p.expression = 'happy';
      break;
    }

    case 'fist_bump': {
      // Anticipation wind-up -> confident forward fist-bump toward camera -> tiny impact recoil!
      const windUp = pulse(phase, 0, 0.14, 0.26);
      const extend = bell(clamp((phase - 0.18) / 0.68, 0, 1), 0.18, 0.72);
      const impactRecoil = pulse(phase, 0.42, 0.49, 0.62);

      p.rootZ = -0.03 * windUp + 0.11 * extend - 0.025 * impactRecoil;
      p.rootYaw = 0.14 * windUp - 0.24 * extend;
      p.rootY = -0.03 * windUp + 0.02 * impactRecoil;

      p.spinePitch = 0.14 * extend - 0.04 * impactRecoil;
      p.spineYaw = 0.18 * windUp - 0.28 * extend;
      p.headPitch = -0.04 * extend;
      p.headYaw = 0.22 * extend;
      p.headRoll = -0.08 * extend;

      // Right fist winds back then punches smoothly forward to viewer!
      p.rShoulderX = lerp(0.08, -1.46 + impactRecoil * 0.18, extend) + windUp * 0.35;
      p.rShoulderZ = lerp(0.20, 0.18, extend);
      p.rShoulderY = lerp(-0.14, 0.16, extend);
      p.rElbowX = lerp(-0.44, -0.14 - impactRecoil * 0.24, extend) - windUp * 0.68;
      p.rHandPitch = -0.12 * extend;

      // Left arm counter-balances behind hip
      p.lShoulderZ = lerp(-0.20, -0.52, extend);
      p.lShoulderX = lerp(0.08, 0.28, extend);
      p.lElbowX = lerp(-0.44, -0.72, extend);

      // Athletic forward step with left leg
      p.lHipX = -0.22 * extend;
      p.lKneeX = 0.24 * extend;
      p.rHipX = 0.16 * extend;
      p.rKneeX = 0.10 * extend;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = 0.9 * impactRecoil + 0.25 * extend;
      p.scarfWindBoost = 0.55 * extend;
      p.browTilt = 0.22 * extend;
      p.expression = 'cool';
      break;
    }

    case 'peace_sign': {
      // Cheeky Pop-Mart idol hip-pop + right hand V-sign beside cheek + playful tilt
      const pop = easeOutBack(clamp(phase / 0.26, 0, 1), 1.3);
      const env = clamp(pop, 0, 1.1) * (1 - smoothstep(0.78, 1.0, phase));
      const hold = bell(phase, 0.20, 0.80);
      const sway = Math.sin(t * 3.8) * 0.04 * hold;

      p.rootX = -0.08 * hold;
      p.rootY = 0.025 * hold;
      p.rootYaw = 0.22 * hold;
      p.pelvisRoll = 0.11 * hold;

      p.spineRoll = -0.13 * hold + sway;
      p.spinePitch = -0.04 * hold;
      p.spineYaw = -0.16 * hold;

      p.headRoll = 0.22 * hold + sway;
      p.headYaw = -0.14 * hold;
      p.headPitch = -0.06 * hold;

      // Right hand snaps up beside face in cheeky V-sign angle
      p.rShoulderZ = lerp(0.20, 1.24, clamp(env, 0, 1));
      p.rShoulderX = lerp(0.08, -1.28, clamp(env, 0, 1));
      p.rShoulderY = lerp(-0.14, 0.25, hold);
      p.rElbowX = lerp(-0.44, -1.42, clamp(env, 0, 1));
      p.rHandRoll = -0.35 * hold + Math.sin(t * 7.2) * 0.08 * hold;

      // Left hand pops sassily onto hip
      p.lShoulderZ = lerp(-0.20, -0.66, hold);
      p.lShoulderX = lerp(0.08, 0.06, hold);
      p.lElbowX = lerp(-0.44, -1.08, hold);
      p.lElbowZ = lerp(0.04, 0.36, hold);

      // Cute relaxed front knee pop
      p.rHipX = -0.18 * hold;
      p.rKneeX = 0.26 * hold;
      p.lKneeX = 0.05;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, 0, 0.12 * hold);

      p.sparkleWeight = 0.65 * hold;
      p.blushAmount = 0.28 * hold;
      p.eyeLookX = -0.18 * hold;
      p.expression = 'happy';
      break;
    }

    case 'hands_on_hips': {
      // Super-confident anime-hero stance: both hands planted on hips, proud chest lift & slow sway
      const breath = Math.sin(t * 2.4);
      const sway = Math.sin(t * 1.15);

      p.rootX = sway * 0.032;
      p.rootY = 0.018 + breath * 0.01;
      p.rootYaw = sway * 0.12;
      p.pelvisRoll = -sway * 0.045;

      p.spinePitch = -0.11 + breath * 0.02;
      p.spineRoll = sway * 0.04;
      p.breathScale = 1.03 + breath * 0.022;

      p.headPitch = -0.10;
      p.headYaw = -sway * 0.12;
      p.headRoll = -0.07 + sway * 0.05;

      // Both elbows flared proudly outward, hands firmly on hips
      p.lShoulderZ = -0.74;
      p.lShoulderX = 0.06;
      p.lShoulderY = 0.12;
      p.lElbowX = -1.12;
      p.lElbowZ = 0.42;

      p.rShoulderZ = 0.74;
      p.rShoulderX = 0.06;
      p.rShoulderY = -0.12;
      p.rElbowX = -1.12;
      p.rElbowZ = -0.42;

      // Wide grounded heroic stance
      p.lHipZ = -0.11;
      p.rHipZ = 0.11;
      p.lKneeX = 0.05;
      p.rKneeX = 0.05;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.scarfWindBoost = 0.42;
      p.browTilt = 0.35;
      p.expression = 'proud';
      break;
    }

    case 'beckon_come': {
      // Playful "come here" hand wave-in with sly grin and inviting slight lean
      const env = bell(phase, 0.16, 0.84);
      const curl = Math.sin(t * 8.4);

      p.rootZ = 0.055 * env;
      p.rootYaw = -0.16 * env;
      p.spinePitch = 0.10 * env;
      p.spineYaw = -0.10 * env;
      p.headPitch = -0.04 * env;
      p.headYaw = 0.16 * env;
      p.headRoll = -0.10 * env;

      // Right forearm raised toward user, hand curling inward twice/thrice
      p.rShoulderX = lerp(0.08, -1.12, env);
      p.rShoulderZ = lerp(0.20, 0.36, env);
      p.rElbowX = lerp(-0.44, -0.78 - Math.max(0, curl) * 0.32, env);
      p.rHandPitch = lerp(0.04, -0.25 + curl * 0.48, env);

      // Left hand relaxed on hip
      p.lShoulderZ = lerp(-0.20, -0.46, env);
      p.lElbowX = lerp(-0.44, -0.82, env);

      p.eyeLookX = -0.16 * env;
      p.browTilt = 0.25 * env;
      p.expression = 'smirk';
      break;
    }

    // =========================================================================
    // CATEGORY 3: LISTENING & THINKING (6)
    // =========================================================================

    case 'cup_ear': {
      // Turns side slightly & cups right hand behind ear, leaning attentively toward user
      const breathe = Math.sin(t * 2.5);
      p.rootZ = 0.06;
      p.rootX = -0.04;
      p.rootYaw = -0.28;
      p.pelvisRoll = 0.04;

      p.spinePitch = 0.13 + breathe * 0.02;
      p.spineYaw = -0.14;
      p.spineRoll = 0.08;

      p.headYaw = 0.18;
      p.headRoll = 0.18 + Math.sin(t * 2.1) * 0.04;
      p.headPitch = 0.06;

      // Right hand cupped cleanly beside right ear
      p.rShoulderZ = 1.15;
      p.rShoulderX = -1.08;
      p.rElbowX = -1.48;
      p.rElbowZ = -0.22;
      p.rHandPitch = 0.28;

      // Left hand balanced slightly out
      p.lShoulderZ = -0.34;
      p.lShoulderX = -0.14;
      p.lElbowX = -0.56;

      p.lKneeX = 0.10;
      p.rKneeX = 0.06;
      p.lHipX = -0.07;
      p.rHipX = -0.03;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.eyeLookX = 0.24;
      p.browTilt = -0.18;
      p.expression = 'curious';
      break;
    }

    case 'lean_in': {
      // Attentive forward lean, micro-nods synced to listening cadence, subtle cool shades peek
      const listenWave = Math.sin(t * 3.8);
      p.rootZ = 0.09;
      p.rootY = -0.02;
      p.spinePitch = 0.17 + Math.sin(t * 2.2) * 0.02;
      p.spineRoll = Math.sin(t * 1.4) * 0.04;

      p.headPitch = 0.04 + listenWave * 0.055;
      p.headRoll = 0.11 + Math.sin(t * 1.6) * 0.03;
      p.headYaw = Math.sin(t * 1.1) * 0.06;

      // Hands slightly forward & ready
      p.lShoulderZ = -0.32;
      p.lShoulderX = -0.38;
      p.lElbowX = -0.78;

      p.rShoulderZ = 0.36;
      p.rShoulderX = -0.44 + listenWave * 0.04;
      p.rElbowX = -0.82;

      p.lKneeX = 0.12;
      p.rKneeX = 0.10;
      p.lHipX = -0.08;
      p.rHipX = -0.06;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.eyeLookY = 0.14;
      p.browTilt = -0.08;
      p.expression = 'focused';
      break;
    }

    case 'nod_agree': {
      // Warm double-nod ("got it / totally agree!") with relaxed open chest & reassuring gesture
      const env = bell(phase, 0.12, 0.86);
      const nod1 = pulse(phase, 0.12, 0.28, 0.46);
      const nod2 = pulse(phase, 0.46, 0.62, 0.82);
      const nodSum = nod1 + nod2 * 0.82;

      p.rootY = -0.022 * nodSum;
      p.spinePitch = 0.05 * env + 0.10 * nodSum;
      p.headPitch = -0.06 * env + 0.32 * nodSum;
      p.headRoll = 0.06 * env;

      // Right hand gently lifts in reassuring open-palm beat
      p.rShoulderX = lerp(0.08, -0.62 - nodSum * 0.14, env);
      p.rShoulderZ = lerp(0.20, 0.42, env);
      p.rElbowX = lerp(-0.44, -0.84, env);
      p.rHandPitch = -0.18 * nodSum;

      p.lShoulderZ = lerp(-0.20, -0.32, env);
      p.lElbowX = lerp(-0.44, -0.62, env);

      p.lKneeX = 0.08 * nodSum;
      p.rKneeX = 0.08 * nodSum;
      p.lHipX = -0.04 * nodSum;
      p.rHipX = -0.04 * nodSum;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.expression = 'happy';
      break;
    }

    case 'head_tilt_curious': {
      // Adorable 22-degree head tilt with lifted brow, questioning shoulder shrug & sideways eyes
      const env = bell(phase, 0.20, 0.78);
      const microBob = Math.sin(t * 2.8) * 0.025 * env;

      p.rootX = 0.045 * env;
      p.pelvisRoll = -0.06 * env;
      p.spineRoll = 0.08 * env;
      p.spinePitch = 0.06 * env;

      p.headRoll = 0.32 * env + microBob;
      p.headYaw = -0.12 * env;
      p.headPitch = -0.05 * env;

      // Left arm slightly open in cute "hmm?" gesture
      p.lShoulderZ = lerp(-0.20, -0.52, env);
      p.lShoulderX = lerp(0.08, -0.48, env);
      p.lElbowX = lerp(-0.44, -0.92, env);
      p.lHandRoll = 0.32 * env;

      p.rShoulderZ = lerp(0.20, 0.28, env);
      p.rElbowX = lerp(-0.44, -0.62, env);

      p.eyeLookX = 0.34 * env;
      p.eyeLookY = 0.22 * env;
      p.browTilt = -0.38 * env;
      p.expression = 'curious';
      break;
    }

    case 'chin_stroke': {
      // Deep thinker: left arm folded under right elbow, right fingers stroking chin, eyes glancing up-left
      const ponder = Math.sin(t * 1.9);
      const stroke = Math.sin(t * 4.4);

      p.rootX = -0.035 + ponder * 0.018;
      p.rootYaw = 0.16;
      p.pelvisRoll = 0.04;
      p.spinePitch = 0.07;
      p.spineYaw = -0.10;
      p.spineRoll = -0.05;

      p.headPitch = 0.08 + ponder * 0.04;
      p.headYaw = -0.14 + ponder * 0.09;
      p.headRoll = -0.13;

      // Left forearm supports right elbow across torso
      p.lShoulderZ = 0.46;
      p.lShoulderX = -0.78;
      p.lElbowX = -1.06;
      p.lElbowZ = 0.32;

      // Right hand raised to chin with gentle stroking micro-motion
      p.rShoulderZ = -0.16;
      p.rShoulderX = -1.24 + stroke * 0.035;
      p.rShoulderY = -0.22;
      p.rElbowX = -1.46 - stroke * 0.05;
      p.rElbowZ = -0.28;
      p.rHandPitch = 0.24 + stroke * 0.08;

      p.eyeLookX = clamp(-0.48 + ponder * 0.22, -1, 1);
      p.eyeLookY = 0.42;
      p.browTilt = 0.18;
      p.expression = 'focused';
      break;
    }

    case 'eureka_snap': {
      // Slight thinking dip (0..0.18) -> explosive upward bounce + right index finger snaps skyward + sparkles!
      const dip = pulse(phase, 0, 0.10, 0.20);
      const snap = easeOutBack(clamp((phase - 0.18) / 0.22, 0, 1), 1.65);
      const release = 1 - smoothstep(0.78, 1.0, phase);
      const burst = clamp(snap, 0, 1.15) * release;
      const bounce = pulse(phase, 0.18, 0.30, 0.52);

      p.rootY = -0.055 * dip + 0.13 * bounce + 0.03 * burst;
      p.rootYaw = -0.12 * burst;
      p.spinePitch = 0.10 * dip - 0.12 * burst;
      p.spineRoll = -0.08 * burst;
      p.breathScale = 1 + 0.05 * burst;

      p.headPitch = 0.14 * dip - 0.16 * burst;
      p.headRoll = 0.10 * burst;

      // Right arm shoots straight up pointing to sky ("Aha!!")
      p.rShoulderZ = lerp(0.20, 2.38, clamp(burst, 0, 1));
      p.rShoulderX = lerp(0.08, -0.45, clamp(burst, 0, 1));
      p.rElbowX = lerp(-0.44, -0.16, clamp(burst, 0, 1));
      p.rHandPitch = -0.18 * burst;

      // Left arm opens enthusiastically
      p.lShoulderZ = lerp(-0.20, -0.68, clamp(burst, 0, 1));
      p.lShoulderX = lerp(0.08, -0.24, clamp(burst, 0, 1));
      p.lElbowX = lerp(-0.44, -0.62, clamp(burst, 0, 1));

      p.lKneeX = 0.26 * dip;
      p.rKneeX = 0.26 * dip;
      p.lHipX = -0.14 * dip;
      p.rHipX = -0.14 * dip;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, bounce * 0.6);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, bounce * 0.6);

      p.sparkleWeight = clamp(burst * 1.15, 0, 1);
      p.scarfWindBoost = 0.62 * burst;
      p.eyeLookY = 0.38 * burst;
      p.browTilt = -0.25 * burst;
      p.expression = 'surprised';
      break;
    }

    // =========================================================================
    // CATEGORY 4: SPEAKING & STORYTELLING (7)
    // =========================================================================

    case 'talk_gesture': {
      // Lively asymmetric conversational hand beats, torso cadence & organic speech energy
      const phrase = Math.sin(t * 2.1);
      const beatR = Math.sin(t * 4.2);
      const beatL = Math.sin(t * 3.1 + 1.15);

      p.rootX = phrase * 0.036;
      p.rootYaw = phrase * 0.14;
      p.pelvisRoll = -phrase * 0.04;

      p.spinePitch = 0.06 + Math.abs(beatR) * 0.03;
      p.spineYaw = -phrase * 0.12 + beatR * 0.05;
      p.spineRoll = phrase * 0.05;

      p.headPitch = 0.02 + beatR * 0.06;
      p.headYaw = phrase * 0.14;
      p.headRoll = beatL * 0.08;

      // Dominant right hand sweeps & emphasizes naturally; left hand complements asynchronously
      p.rShoulderZ = 0.56 + beatR * 0.24;
      p.rShoulderX = -0.62 - Math.max(0, beatR) * 0.28;
      p.rElbowX = -0.78 - beatL * 0.16;
      p.rHandPitch = -beatR * 0.28;
      p.rHandRoll = -beatR * 0.26;

      p.lShoulderZ = -0.46 + beatL * 0.18;
      p.lShoulderX = -0.48 - Math.max(0, -beatL) * 0.22;
      p.lElbowX = -0.72 + beatR * 0.14;
      p.lHandRoll = beatL * 0.22;

      p.emberWeight = 0.35 + Math.max(0, phrase) * 0.25;
      p.scarfWindBoost = 0.32;
      p.eyeLookX = phrase * 0.22;
      p.expression = 'smirk';
      break;
    }

    case 'recite_poetry': {
      // Noble Tang-dynasty scholar flourish: left hand poised behind back, right arm sweeping poetic arcs!
      const cadence = t * 1.65;
      const sweep = Math.sin(cadence);
      const swell = Math.sin(cadence * 2.0 - 0.4);

      p.rootX = sweep * 0.045;
      p.rootY = Math.max(0, swell) * 0.024;
      p.rootYaw = -0.22 + sweep * 0.18;
      p.pelvisRoll = -sweep * 0.05;

      p.spinePitch = -0.06 + swell * 0.05;
      p.spineYaw = 0.16 - sweep * 0.14;
      p.spineRoll = sweep * 0.07;
      p.breathScale = 1.02 + Math.sin(cadence) * 0.028;

      // Rhythmic poetic head sway & dreamy skyward gaze
      p.headPitch = -0.14 + swell * 0.08;
      p.headYaw = 0.18 * sweep;
      p.headRoll = -0.12 * sweep + 0.05;

      // Left hand gracefully tucked behind lower back (classic Chinese scholar poise!)
      p.lShoulderZ = -0.14;
      p.lShoulderX = 0.42;
      p.lShoulderY = -0.48;
      p.lElbowX = -0.88;
      p.lElbowZ = 0.52;

      // Right arm flows through wide noble sleeves-sweeping arc
      p.rShoulderZ = 0.92 + sweep * 0.52;
      p.rShoulderX = -0.86 - Math.max(0, swell) * 0.36;
      p.rShoulderY = 0.18 * sweep;
      p.rElbowX = -0.52 + sweep * 0.22;
      p.rHandPitch = -0.26 - swell * 0.24;
      p.rHandRoll = sweep * 0.38;

      // Stately staggered stance
      p.lHipX = 0.08;
      p.rHipX = -0.12;
      p.lKneeX = 0.06;
      p.rKneeX = 0.10;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.emberWeight = 0.55;
      p.sparkleWeight = 0.45 + Math.max(0, swell) * 0.25;
      p.scarfWindBoost = 0.68;
      p.eyeLookX = sweep * 0.32;
      p.eyeLookY = 0.34;
      p.browTilt = -0.12;
      p.expression = 'poetic';
      break;
    }

    case 'point_emphasize': {
      // Decisive step forward + right arm snaps forward pointing cleanly with crisp emphasis!
      const prep = pulse(phase, 0, 0.12, 0.22);
      const jab = easeOutBack(clamp((phase - 0.16) / 0.20, 0, 1), 1.35);
      const release = 1 - smoothstep(0.76, 1.0, phase);
      const env = clamp(jab, 0, 1.1) * release;
      const pulseBeat = Math.sin(t * 8.0) * 0.06 * bell(phase, 0.3, 0.72);

      p.rootZ = 0.08 * env - 0.02 * prep;
      p.rootYaw = -0.24 * env;
      p.spinePitch = 0.12 * env;
      p.spineYaw = -0.18 * env;

      p.headYaw = 0.24 * env;
      p.headPitch = -0.04 * env + pulseBeat;
      p.headRoll = -0.07 * env;

      // Right arm points sharply forward toward user/board
      p.rShoulderX = lerp(0.08, -1.42 + pulseBeat, clamp(env, 0, 1));
      p.rShoulderZ = lerp(0.20, 0.32, clamp(env, 0, 1));
      p.rElbowX = lerp(-0.44, -0.16, clamp(env, 0, 1));
      p.rHandPitch = -0.12 * env + pulseBeat * 1.4;

      // Left hand firmly on hip
      p.lShoulderZ = lerp(-0.20, -0.62, clamp(env, 0, 1));
      p.lElbowX = lerp(-0.44, -1.04, clamp(env, 0, 1));
      p.lElbowZ = lerp(0.04, 0.34, clamp(env, 0, 1));

      p.rHipX = -0.14 * env;
      p.rKneeX = 0.14 * env;
      p.lHipX = 0.08 * env;
      p.lKneeX = 0.06 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = 0.42 * env;
      p.scarfWindBoost = 0.44 * env;
      p.browTilt = 0.36 * env;
      p.expression = 'proud';
      break;
    }

    case 'count_points': {
      // Rhythmic "1, 2, 3" finger-counting beats: left palm holds base while right hand taps 3 distinct beats
      const stepPhase = (t * 0.95) % 1;
      const beatIdx = Math.floor(stepPhase * 3); // 0, 1, 2
      const sub = (stepPhase * 3) % 1;
      const tap = pulse(sub, 0.06, 0.24, 0.62);
      const spread = (beatIdx - 1) * 0.16; // shifts slightly per point: 1 -> 2 -> 3

      p.rootX = spread * 0.14;
      p.rootYaw = spread * 0.55;
      p.spinePitch = 0.07 + tap * 0.04;
      p.spineYaw = spread * 0.35;

      p.headPitch = 0.08 + tap * 0.07;
      p.headYaw = spread * 0.52;
      p.headRoll = -spread * 0.35;

      // Left hand held open forward-left as counting base
      p.lShoulderZ = -0.18;
      p.lShoulderX = -0.82;
      p.lElbowX = -0.96;
      p.lElbowZ = 0.36;
      p.lHandRoll = 0.45;

      // Right hand taps distinct points across left hand
      p.rShoulderZ = -0.12 + spread * 0.65;
      p.rShoulderX = -0.96 - tap * 0.16;
      p.rElbowX = -1.04 + tap * 0.22;
      p.rElbowZ = -0.28 + spread * 0.3;
      p.rHandPitch = -0.25 * tap;

      p.eyeLookX = clamp(spread * 1.4, -0.6, 0.6);
      p.eyeLookY = -0.22 + tap * 0.18;
      p.expression = 'focused';
      break;
    }

    case 'shrug': {
      // Classic expressive "welp, what can ya do?" shoulder lift, palms flipped wide, wry head tilt
      const env = bell(phase, 0.18, 0.78);
      const lift = Math.sin(clamp((phase - 0.08) / 0.80, 0, 1) * Math.PI);

      p.rootY = -0.025 * env;
      p.spinePitch = -0.04 * env;
      p.spineRoll = 0.06 * env;

      p.headRoll = -0.22 * env;
      p.headPitch = 0.06 * env;
      p.headYaw = 0.10 * env;

      // Both arms flare out to sides with bent elbows and upturned palms
      p.lShoulderZ = lerp(-0.20, -0.92 - lift * 0.14, env);
      p.lShoulderX = lerp(0.08, -0.34, env);
      p.lElbowX = lerp(-0.44, -1.08, env);
      p.lElbowZ = lerp(0.04, -0.42, env);
      p.lHandRoll = lerp(0.06, 0.72, env);

      p.rShoulderZ = lerp(0.20, 0.96 + lift * 0.14, env);
      p.rShoulderX = lerp(0.08, -0.38, env);
      p.rElbowX = lerp(-0.44, -1.04, env);
      p.rElbowZ = lerp(-0.04, 0.42, env);
      p.rHandRoll = lerp(-0.06, -0.72, env);

      p.eyeLookX = -0.25 * env;
      p.eyeLookY = 0.28 * env;
      p.browTilt = -0.45 * env;
      p.expression = 'smirk';
      break;
    }

    case 'whisper_lean': {
      // Cheeky secret-sharing: leans close to camera, right hand cupped near mouth, shifty eyes!
      const dart = Math.sin(t * 2.3) * 0.72 + Math.sin(t * 5.1) * 0.22;

      p.rootZ = 0.13;
      p.rootY = -0.035;
      p.rootYaw = 0.16;
      p.spinePitch = 0.22;
      p.spineYaw = 0.10;
      p.spineRoll = -0.07;

      p.headPitch = -0.08;
      p.headYaw = -0.14 + Math.sin(t * 1.8) * 0.08;
      p.headRoll = 0.10;

      // Right hand cupped cheekily beside mouth
      p.rShoulderZ = -0.12;
      p.rShoulderX = -1.26;
      p.rShoulderY = -0.24;
      p.rElbowX = -1.48;
      p.rElbowZ = -0.32;
      p.rHandRoll = -0.48;

      // Left arm tucked sneakily near ribs
      p.lShoulderZ = -0.28;
      p.lShoulderX = -0.22;
      p.lElbowX = -0.84;

      p.lKneeX = 0.18;
      p.rKneeX = 0.14;
      p.lHipX = -0.14;
      p.rHipX = -0.10;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.eyeLookX = clamp(dart, -0.9, 0.9);
      p.eyeLookY = 0.08;
      p.browTilt = 0.30;
      p.expression = 'whisper';
      break;
    }

    case 'mic_drop': {
      // Holds invisible mic out (0..0.42) -> releases fingers & drops arm smoothly (0.42..0.68) -> leans back cool with sunglasses!
      const holdMic = bell(clamp(phase / 0.56, 0, 1), 0.25, 0.74);
      const dropPhase = smoothstep(0.42, 0.62, phase);
      const swagger = smoothstep(0.46, 0.72, phase) * (1 - smoothstep(0.86, 1.0, phase));

      p.rootX = -0.05 * swagger;
      p.rootYaw = -0.24 * swagger + 0.12 * holdMic;
      p.pelvisRoll = 0.07 * swagger;
      p.spinePitch = 0.04 * holdMic - 0.14 * swagger;
      p.spineYaw = -0.14 * swagger;

      p.headPitch = -0.12 * swagger;
      p.headYaw = 0.20 * swagger;
      p.headRoll = -0.12 * swagger;

      // Right arm extends out holding mic, then opens palm & casually drops
      const armOut = smoothstep(0.06, 0.24, phase) * (1 - smoothstep(0.76, 0.96, phase));
      p.rShoulderZ = lerp(0.20, 0.88 - dropPhase * 0.24, armOut);
      p.rShoulderX = lerp(0.08, -1.18 + dropPhase * 0.52, armOut);
      p.rElbowX = lerp(-0.44, -0.28 - dropPhase * 0.18, armOut);
      p.rHandPitch = -0.15 * holdMic + 0.55 * dropPhase * armOut;

      // Left hand cool on hip during swagger
      p.lShoulderZ = lerp(-0.20, -0.62, swagger);
      p.lElbowX = lerp(-0.44, -1.04, swagger);

      p.sunglassesWeight = smoothstep(0.38, 0.64, phase) * (1 - smoothstep(0.88, 1.0, phase));
      p.sparkleWeight = pulse(phase, 0.44, 0.58, 0.82) * 0.85;
      p.scarfWindBoost = 0.65 * swagger;
      p.browTilt = 0.42 * swagger;
      p.expression = 'cool';
      break;
    }

    // =========================================================================
    // CATEGORY 5: WORK, CODING & PC CONTROL (7)
    // =========================================================================

    case 'type_code': {
      // 3/4 holographic coder stance, brisk asymmetric left/right typing bounce & scanning eyes!
      const typeL = Math.sin(t * 13.4);
      const typeR = Math.sin(t * 13.4 + 2.55); // asymmetric human rhythm!
      const lineScan = Math.sin(t * 2.4);
      const enterHit = Math.pow(Math.max(0, Math.sin(t * 3.1)), 6);

      p.rootYaw = 0.34;
      p.rootX = -0.025 + lineScan * 0.015;
      p.spinePitch = 0.12 + enterHit * 0.04;
      p.spineYaw = -0.14;
      p.spineRoll = lineScan * 0.03;

      p.headPitch = 0.14 + Math.sin(t * 3.6) * 0.035;
      p.headYaw = -0.12 + lineScan * 0.16;
      p.headRoll = -0.07 + lineScan * 0.04;

      // Both hands hovering over floating holographic keyboard with lively typing cadence
      p.lShoulderZ = 0.22;
      p.lShoulderX = -0.98 + typeL * 0.11;
      p.lElbowX = -0.82 - typeL * 0.14;
      p.lHandPitch = typeL * 0.24;
      p.lHandRoll = Math.cos(t * 9.2) * 0.12;

      p.rShoulderZ = -0.22;
      p.rShoulderX = -0.98 + typeR * 0.11 + enterHit * 0.14;
      p.rElbowX = -0.82 - typeR * 0.14 - enterHit * 0.16;
      p.rHandPitch = typeR * 0.24 + enterHit * 0.32;
      p.rHandRoll = Math.sin(t * 9.8) * 0.12;

      p.lKneeX = 0.09;
      p.rKneeX = 0.11;
      p.lHipX = -0.06;
      p.rHipX = -0.07;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.holoLaptopWeight = 1.0;
      p.scarfWindBoost = 0.32;
      p.eyeLookX = clamp(lineScan * 0.58, -0.75, 0.75);
      p.eyeLookY = -0.28;
      p.browTilt = 0.22;
      p.expression = 'focused';
      break;
    }

    case 'swipe_windows': {
      // Minority-Report style holographic window swiping: wide sweeping right arm + tracking head!
      const cyc = (t * 0.65) % 1;
      const sweep = Math.sin(cyc * TAU); // smooth wide left <-> right toss
      const flick = Math.cos(cyc * TAU);

      p.rootYaw = 0.16 + sweep * 0.24;
      p.rootX = sweep * 0.055;
      p.pelvisRoll = -sweep * 0.05;

      p.spinePitch = 0.07;
      p.spineYaw = sweep * 0.26;
      p.spineRoll = sweep * 0.06;

      p.headYaw = sweep * 0.36;
      p.headPitch = 0.04;
      p.headRoll = -sweep * 0.08;

      // Right arm sweeps wide across holographic UI space
      p.rShoulderZ = 0.62 + sweep * 0.76;
      p.rShoulderX = -1.04 - Math.abs(flick) * 0.18;
      p.rShoulderY = sweep * 0.32;
      p.rElbowX = -0.52 + sweep * 0.22;
      p.rHandRoll = -sweep * 0.45;

      // Left arm anchors/pinches a secondary holo window
      p.lShoulderZ = -0.34 - Math.max(0, -sweep) * 0.35;
      p.lShoulderX = -0.84;
      p.lElbowX = -0.86;
      p.lHandPitch = flick * 0.18;

      p.holoLaptopWeight = 0.92;
      p.sparkleWeight = 0.35;
      p.scarfWindBoost = 0.48 + Math.abs(flick) * 0.25;
      p.eyeLookX = clamp(sweep * 0.78, -0.9, 0.9);
      p.browTilt = 0.26;
      p.expression = 'cool';
      break;
    }

    case 'inspect_files': {
      // Curious detective stance: leaning forward, holding glowing magnifier up with right hand, scanning left-right
      const scan = Math.sin(t * 1.9);
      const bob = Math.sin(t * 3.8);

      p.rootZ = 0.10;
      p.rootY = -0.04;
      p.rootX = scan * 0.045;
      p.rootYaw = scan * 0.16;

      p.spinePitch = 0.22 + bob * 0.025;
      p.spineYaw = scan * 0.14;
      p.headPitch = -0.04 + Math.sin(t * 2.4) * 0.04;
      p.headYaw = scan * 0.28;
      p.headRoll = -0.14 + scan * 0.08;

      // Right hand raises glowing magnifier cleanly in front of eye/face level
      p.rShoulderZ = 0.28 + scan * 0.18;
      p.rShoulderX = -1.28 + bob * 0.05;
      p.rShoulderY = -0.22;
      p.rElbowX = -1.08;
      p.rElbowZ = -0.18;
      p.rHandPitch = -0.15;

      // Left hand tucked behind/near hip for detective balance
      p.lShoulderZ = -0.36;
      p.lShoulderX = 0.24;
      p.lElbowX = -0.78;

      p.lKneeX = 0.18;
      p.rKneeX = 0.16;
      p.lHipX = -0.14;
      p.rHipX = -0.12;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.magnifierWeight = 1.0;
      p.holoLaptopWeight = 0.45;
      p.eyeLookX = clamp(scan * 0.65, -0.8, 0.8);
      p.eyeLookY = -0.08;
      p.browTilt = -0.12;
      p.expression = 'curious';
      break;
    }

    case 'run_terminal': {
      // Hacker-commander terminal bursts: crisp rapid burst -> dramatic Enter-key strike -> watch output scroll!
      const cyc = (t * 0.58) % 1;
      const burst = cyc < 0.55 ? 1 : 0;
      const strike = pulse(cyc, 0.54, 0.62, 0.72);
      const watch = smoothstep(0.68, 0.82, cyc) * (1 - smoothstep(0.94, 1.0, cyc));
      const rapidL = Math.sin(t * 16.0) * burst;
      const rapidR = Math.sin(t * 16.0 + 2.2) * burst;

      p.rootYaw = 0.26;
      p.spinePitch = 0.11 + strike * 0.07 - watch * 0.06;
      p.spineYaw = -0.12;

      p.headPitch = 0.12 + strike * 0.08 - watch * 0.08;
      p.headYaw = -0.10 + Math.sin(t * 2.8) * 0.09;

      p.lShoulderZ = 0.24;
      p.lShoulderX = -0.96 + rapidL * 0.12;
      p.lElbowX = -0.84 - rapidL * 0.15;

      p.rShoulderZ = -0.20;
      p.rShoulderX = -0.96 + rapidR * 0.12 - strike * 0.28 + watch * 0.16;
      p.rElbowX = -0.84 - rapidR * 0.15 + strike * 0.34;
      p.rHandPitch = strike * 0.42;

      p.holoLaptopWeight = 1.0;
      p.sparkleWeight = strike * 0.55;
      p.scarfWindBoost = 0.36 + strike * 0.28;
      p.eyeLookX = Math.sin(t * 3.2) * 0.35;
      p.eyeLookY = -0.22 + watch * 0.16;
      p.browTilt = 0.32;
      p.expression = 'focused';
      break;
    }

    case 'check_list': {
      // Left forearm holds floating checklist tablet while right hand ticks items off with crisp checkmarks!
      const cyc = (t * 0.72) % 1;
      const tickMotion = pulse(cyc, 0.18, 0.34, 0.52);
      const approveNod = pulse(cyc, 0.52, 0.68, 0.86);

      p.rootYaw = 0.14;
      p.spinePitch = 0.08 + approveNod * 0.04;
      p.spineYaw = 0.08;

      p.headPitch = 0.18 + approveNod * 0.14;
      p.headYaw = 0.16;
      p.headRoll = -0.06;

      // Left arm cradles holographic checklist board
      p.lShoulderZ = 0.12;
      p.lShoulderX = -0.86;
      p.lElbowX = -1.04;
      p.lElbowZ = 0.36;
      p.lHandRoll = 0.38;

      // Right hand draws brisk checkmarks in air!
      p.rShoulderZ = -0.14 + tickMotion * 0.28;
      p.rShoulderX = -0.94 - tickMotion * 0.22;
      p.rElbowX = -0.92 + tickMotion * 0.24;
      p.rHandPitch = -0.24 * tickMotion;

      p.holoLaptopWeight = 0.78;
      p.sparkleWeight = 0.35 * approveNod;
      p.eyeLookX = 0.25;
      p.eyeLookY = -0.35;
      p.expression = 'happy';
      break;
    }

    case 'security_scan': {
      // Vigilant guardian stance: cyan-red holo shield glowing in front, crisp radar head & torso sweep
      const sweep = Math.sin(t * 1.8);

      p.rootZ = -0.05;
      p.rootY = -0.03;
      p.rootYaw = -0.22 + sweep * 0.26;
      p.spinePitch = 0.08;
      p.spineYaw = sweep * 0.18;

      p.headYaw = sweep * 0.36;
      p.headPitch = 0.02;
      p.headRoll = -sweep * 0.05;

      // Left arm braces glowing holographic security shield forward
      p.lShoulderZ = 0.18;
      p.lShoulderX = -1.16;
      p.lElbowX = -0.98;
      p.lElbowZ = 0.45;

      // Right hand touches earpiece / shades visor in tactical scan gesture
      p.rShoulderZ = 0.92;
      p.rShoulderX = -1.12;
      p.rElbowX = -1.38;

      // Wide tactical stance
      p.lHipX = -0.16;
      p.lHipZ = -0.12;
      p.lKneeX = 0.20;
      p.rHipX = 0.14;
      p.rHipZ = 0.12;
      p.rKneeX = 0.14;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.shieldWeight = 1.0;
      p.sunglassesWeight = 0.85;
      p.scarfWindBoost = 0.52;
      p.eyeLookX = clamp(sweep * 0.8, -0.9, 0.9);
      p.browTilt = 0.55;
      p.expression = 'cool';
      break;
    }

    case 'emergency_freeze': {
      // Instant protective halt: steps back firmly, raises open palm forward ("STOP!"), shield flares bright!
      const snap = easeOutBack(clamp(phase / 0.16, 0, 1), 1.25);
      const env = clamp(snap, 0, 1.08) * (1 - smoothstep(0.84, 1.0, phase));
      const tense = Math.sin(t * 24) * 0.008 * env;

      p.rootZ = -0.09 * env;
      p.rootY = -0.05 * env;
      p.rootYaw = -0.26 * env;
      p.spinePitch = -0.08 * env;
      p.spineYaw = -0.16 * env;

      p.headYaw = 0.24 * env;
      p.headPitch = -0.04 * env;

      // Right arm thrusts straight forward with upright halt palm!
      p.rShoulderZ = lerp(0.20, 0.18, clamp(env, 0, 1));
      p.rShoulderX = lerp(0.08, -1.52 + tense, clamp(env, 0, 1));
      p.rElbowX = lerp(-0.44, -0.10, clamp(env, 0, 1));
      p.rHandPitch = -0.78 * clamp(env, 0, 1);

      // Left arm braces protectively across chest
      p.lShoulderZ = lerp(-0.20, 0.26, clamp(env, 0, 1));
      p.lShoulderX = lerp(0.08, -0.98, clamp(env, 0, 1));
      p.lElbowX = lerp(-0.44, -1.16, clamp(env, 0, 1));

      p.lHipX = -0.24 * env;
      p.lKneeX = 0.28 * env;
      p.rHipX = 0.20 * env;
      p.rKneeX = 0.18 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.shieldWeight = clamp(env * 1.1, 0, 1);
      p.scarfWindBoost = 0.85 * env;
      p.browTilt = 0.72 * env;
      p.expression = 'surprised';
      break;
    }

    // =========================================================================
    // CATEGORY 6: EMOTIONS & TSUNDERE PERSONALITY (7)
    // =========================================================================

    case 'tsundere_hmph': {
      // Iconic Moss tsundere: hips cocked, body turned 28° away, arms tightly folded, side-eye blush & foot tap!
      const tap = Math.pow(Math.max(0, Math.sin(t * 9.2)), 1.5);
      const huff = Math.sin(t * 2.6);

      p.rootX = -0.078;
      p.rootYaw = -0.48; // ~28° turned away!
      p.pelvisRoll = 0.095;

      p.spinePitch = -0.04 + huff * 0.02;
      p.spineYaw = -0.16;
      p.spineRoll = -0.08;
      p.breathScale = 1.02 + huff * 0.025;

      // Head stubbornly angled away yet peeking back with side-eye!
      p.headYaw = -0.24;
      p.headPitch = -0.09;
      p.headRoll = -0.10;

      // Tightly crossed arms across chest
      p.lShoulderZ = 0.58;
      p.lShoulderX = -0.86;
      p.lElbowX = -1.04;
      p.lElbowZ = 0.34;

      p.rShoulderZ = -0.58;
      p.rShoulderX = -0.96;
      p.rElbowX = -1.04;
      p.rElbowZ = -0.34;

      // Impatient right-foot tap
      p.lKneeX = 0.06;
      p.lHipX = -0.03;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);

      p.rHipX = -0.10;
      p.rHipZ = 0.09;
      p.rKneeX = 0.14;
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, 0, -0.30 * tap);

      p.eyeLookX = 0.78; // sneaking side-glance back at user!
      p.eyeLookY = 0.06;
      p.blushAmount = 0.62;
      p.browTilt = 0.58;
      p.expression = 'tsundere';
      break;
    }

    case 'shy_blush': {
      // Adorable flustered reaction: fidgeting hands near scarf/collar, cute shoulder hunch, ducked glancing eyes!
      const env = bell(phase, 0.18, 0.84);
      const fidget = Math.sin(t * 6.8) * env;
      const sway = Math.sin(t * 2.2) * env;

      p.rootX = sway * 0.04;
      p.rootY = -0.028 * env;
      p.rootYaw = -0.22 * env + sway * 0.08;
      p.spinePitch = 0.12 * env;
      p.spineRoll = sway * 0.06;

      p.headPitch = 0.20 * env;
      p.headYaw = 0.28 * env;
      p.headRoll = -0.18 * env;

      // Both hands tucked shyly up near chest/scarf fidgeting softly
      p.lShoulderZ = lerp(-0.20, 0.22, env);
      p.lShoulderX = lerp(0.08, -0.96 + fidget * 0.06, env);
      p.lElbowX = lerp(-0.44, -1.26 - fidget * 0.08, env);
      p.lElbowZ = lerp(0.04, 0.32, env);

      p.rShoulderZ = lerp(0.20, -0.22, env);
      p.rShoulderX = lerp(0.08, -0.96 - fidget * 0.06, env);
      p.rElbowX = lerp(-0.44, -1.26 + fidget * 0.08, env);
      p.rElbowZ = lerp(-0.04, -0.32, env);

      // Cute pigeon-toed knees slightly inward
      p.lHipZ = 0.02 * env;
      p.rHipZ = -0.02 * env;
      p.lKneeX = 0.14 * env;
      p.rKneeX = 0.14 * env;
      p.lHipX = -0.08 * env;
      p.rHipX = -0.08 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.blushAmount = 0.96 * env;
      p.eyeLookX = -0.62 * env;
      p.eyeLookY = 0.22 * env;
      p.browTilt = -0.42 * env;
      p.expression = 'blush';
      break;
    }

    case 'cool_shades': {
      // Smooth 3/4 fashion stance, shades slide down bridge of nose, left fingers nudge shades rim!
      const groove = Math.sin(t * 2.1);
      const nudge = pulse((t * 0.45) % 1, 0.20, 0.36, 0.56);

      p.rootX = 0.045;
      p.rootYaw = 0.28;
      p.pelvisRoll = -0.06;

      p.spinePitch = -0.08;
      p.spineYaw = -0.10;
      p.spineRoll = 0.05;

      p.headPitch = -0.09 + groove * 0.025;
      p.headYaw = -0.22;
      p.headRoll = -0.11;

      // Left hand smoothly lifts to nudge the rim of sleek sunglasses
      p.lShoulderZ = -0.82 - nudge * 0.08;
      p.lShoulderX = -1.36 - nudge * 0.08;
      p.lElbowX = -0.96 - nudge * 0.18;
      p.lElbowZ = 0.22;

      // Right arm cool and loose near pocket
      p.rShoulderZ = 0.38;
      p.rShoulderX = 0.08;
      p.rElbowX = -0.52;

      p.lKneeX = 0.04;
      p.rKneeX = 0.14;
      p.rHipX = -0.09;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sunglassesWeight = 1.0;
      p.sparkleWeight = 0.35 + nudge * 0.5;
      p.scarfWindBoost = 0.55;
      p.eyeLookX = 0.24;
      p.browTilt = 0.34;
      p.expression = 'cool';
      break;
    }

    case 'victory_jump': {
      // True 12-Principles Jump: Anticipation crouch (0..0.18) -> Explosive parabolic fist-pump (0.18..0.72) -> Cushioned landing & proud recover (0.72..1.0)!
      let y = 0;
      let air = 0;
      let crouch = 0;
      let land = 0;
      let legScissor = 0;

      if (phase < 0.18) {
        const u = phase / 0.18;
        crouch = Math.sin(u * Math.PI);
        y = -0.085 * crouch;
      } else if (phase < 0.72) {
        const u = (phase - 0.18) / 0.54;
        air = 4 * u * (1 - u); // parabolic arc 0 -> 1 -> 0
        y = air * 0.44;
        legScissor = Math.sin(u * Math.PI) * 0.42;
      } else {
        const u = (phase - 0.72) / 0.28;
        land = Math.sin(u * Math.PI);
        y = -0.068 * land;
      }

      const pump = Math.sin(t * 14) * 0.14 * air;

      p.rootY = y;
      p.rootYaw = Math.sin(phase * Math.PI) * 0.14;
      p.spinePitch = 0.22 * crouch - 0.14 * air + 0.18 * land;
      p.breathScale = 1 - 0.07 * crouch + 0.06 * air - 0.06 * land;

      p.headPitch = 0.12 * crouch - 0.20 * air + 0.08 * land;
      p.headRoll = 0.10 * air;

      // Arms swing back on crouch -> shoot high skyward on mid-air fist pump!
      p.lShoulderZ = lerp(-0.20, -2.46 + pump, air) - 0.32 * crouch;
      p.lShoulderX = lerp(0.08, -0.26, air) + 0.44 * crouch;
      p.lElbowX = lerp(-0.44, -0.34, air) - 0.24 * crouch;

      p.rShoulderZ = lerp(0.20, 2.46 - pump, air) + 0.32 * crouch;
      p.rShoulderX = lerp(0.08, -0.26, air) + 0.44 * crouch;
      p.rElbowX = lerp(-0.44, -0.34, air) - 0.24 * crouch;

      // Legs bend deeply on crouch/land & scissor joyfully in mid-air!
      p.lKneeX = 0.48 * crouch + 0.42 * air + 0.42 * land;
      p.rKneeX = 0.48 * crouch + 0.28 * air + 0.42 * land;
      p.lHipX = -0.28 * crouch - legScissor - 0.24 * land;
      p.rHipX = -0.28 * crouch + legScissor * 0.65 - 0.24 * land;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, air, 0.32 * air);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, air, 0.32 * air);

      p.sparkleWeight = clamp(air * 1.15 + land * 0.4, 0, 1);
      p.scarfWindBoost = clamp(0.4 + air * 0.6, 0, 1);
      p.eyeLookY = 0.22 * air;
      p.expression = 'happy';
      break;
    }

    case 'spin_celebrate': {
      // Anticipation counter-twist (0..0.14) -> Silky 360° pirouette with arms wide & scarf whipping (0.14..0.82) -> Crisp hero pose (0.82..1.0)!
      const windUp = pulse(phase, 0, 0.08, 0.16);
      const spinU = clamp((phase - 0.12) / 0.72, 0, 1);
      const spinEased = easeInOutCubic(spinU);
      const spinning = bell(spinU, 0.16, 0.84);
      const hero = pulse(phase, 0.78, 0.90, 1.0);

      p.rootYaw = -0.24 * windUp + spinEased * TAU;
      p.rootY = -0.04 * windUp + 0.11 * Math.sin(spinU * Math.PI);
      p.spinePitch = 0.08 * windUp - 0.09 * hero;
      p.spineRoll = -0.10 * spinning;

      p.headPitch = -0.08 * spinning - 0.06 * hero;
      p.headRoll = 0.10 * hero;

      // Arms flare gracefully wide during spin, then crisp proud finish!
      p.lShoulderZ = lerp(-0.20, -1.42, spinning) - 0.42 * hero;
      p.lShoulderX = lerp(0.08, -0.18, spinning);
      p.lElbowX = lerp(-0.44, -0.32, spinning) - 0.55 * hero;

      p.rShoulderZ = lerp(0.20, 1.42, spinning) + 0.96 * hero;
      p.rShoulderX = lerp(0.08, -0.18, spinning) - 0.52 * hero;
      p.rElbowX = lerp(-0.44, -0.32, spinning);

      p.lKneeX = 0.24 * windUp + 0.18 * spinning;
      p.rKneeX = 0.24 * windUp + 0.26 * spinning;
      p.lHipX = -0.14 * windUp - 0.14 * spinning;
      p.rHipX = -0.14 * windUp + 0.12 * spinning;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, spinning * 0.5);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, spinning * 0.5);

      p.sparkleWeight = clamp(0.4 + spinning * 0.6 + hero * 0.5, 0, 1);
      p.scarfWindBoost = clamp(0.3 + spinning * 0.7, 0, 1);
      p.expression = 'proud';
      break;
    }

    case 'facepalm': {
      // Right hand rises smoothly to forehead, head shakes slowly side-to-side, shoulders sigh down
      const env = bell(phase, 0.18, 0.80);
      const shake = Math.sin(clamp((phase - 0.24) / 0.52, 0, 1) * Math.PI * 3.0) * bell(phase, 0.24, 0.76);

      p.rootY = -0.032 * env;
      p.spinePitch = 0.16 * env;
      p.spineRoll = 0.05 * env;
      p.breathScale = 1 - 0.035 * env;

      p.headPitch = 0.24 * env;
      p.headYaw = shake * 0.24;
      p.headRoll = -0.10 * env + shake * 0.06;

      // Right hand pressed gently against forehead
      p.rShoulderZ = lerp(0.20, 0.36, env);
      p.rShoulderX = lerp(0.08, -1.44, env);
      p.rShoulderY = lerp(-0.14, -0.32, env);
      p.rElbowX = lerp(-0.44, -1.42, env);
      p.rElbowZ = lerp(-0.04, -0.24, env);
      p.rHandPitch = 0.26 * env;

      // Left arm droops slightly in exasperated sigh
      p.lShoulderZ = lerp(-0.20, -0.14, env);
      p.lShoulderX = lerp(0.08, 0.16, env);
      p.lElbowX = lerp(-0.44, -0.22, env);

      p.lKneeX = 0.10 * env;
      p.rKneeX = 0.10 * env;
      p.lHipX = -0.05 * env;
      p.rHipX = -0.05 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.eyeLookY = -0.45 * env;
      p.browTilt = -0.52 * env;
      p.expression = 'tsundere';
      break;
    }

    case 'sleepy_doze': {
      // Slow cozy breathing, heavy head slowly nodding forward then jerking awake slightly, soft Zzz!
      const slowBreath = Math.sin(t * 1.32);
      const dozeCycle = (t * 0.34) % 1;
      // Slow heavy droop (0..0.78) -> tiny startled wake-up lift (0.78..1.0)!
      const droop = dozeCycle < 0.78
        ? easeInOutCubic(dozeCycle / 0.78)
        : 1 - easeOutBack((dozeCycle - 0.78) / 0.22, 1.1);

      p.rootY = -0.032 - droop * 0.025;
      p.rootX = Math.sin(t * 0.65) * 0.035;
      p.spinePitch = 0.14 + droop * 0.11 + slowBreath * 0.02;
      p.spineRoll = Math.sin(t * 0.65) * 0.055;
      p.breathScale = 1 + slowBreath * 0.032;

      p.headPitch = 0.16 + droop * 0.24;
      p.headRoll = 0.12 * Math.sin(t * 0.72) + droop * 0.09;
      p.headYaw = Math.sin(t * 0.5) * 0.08;

      // Soft heavy droopy arms
      p.lShoulderZ = -0.12;
      p.lShoulderX = 0.16 + droop * 0.06;
      p.lElbowX = -0.16;

      p.rShoulderZ = 0.12;
      p.rShoulderX = 0.16 + droop * 0.06;
      p.rElbowX = -0.16;

      p.lKneeX = 0.12 + droop * 0.06;
      p.rKneeX = 0.12 + droop * 0.06;
      p.lHipX = -0.06 - droop * 0.04;
      p.rHipX = -0.06 - droop * 0.04;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.zzzWeight = clamp(0.65 + droop * 0.35, 0, 1);
      p.eyeLookY = -0.55;
      p.browTilt = -0.35;
      p.expression = 'sleepy';
      break;
    }
  }

  // Guarantee normalized prop/FX/face bounds across all 84 actions
  p.sunglassesWeight = clamp(p.sunglassesWeight, 0, 1);
  p.emberWeight = clamp(p.emberWeight, 0, 1);
  p.holoLaptopWeight = clamp(p.holoLaptopWeight, 0, 1);
  p.magnifierWeight = clamp(p.magnifierWeight, 0, 1);
  p.sparkleWeight = clamp(p.sparkleWeight, 0, 1);
  p.zzzWeight = clamp(p.zzzWeight, 0, 1);
  p.shieldWeight = clamp(p.shieldWeight, 0, 1);
  p.scarfWindBoost = clamp(p.scarfWindBoost, 0, 1);
  p.eyeLookX = clamp(p.eyeLookX, -1, 1);
  p.eyeLookY = clamp(p.eyeLookY, -1, 1);
  p.blushAmount = clamp(p.blushAmount, 0, 1);
  p.browTilt = clamp(p.browTilt, -1, 1);

  // Blend cleanly by intensity if caller wants subtle (<1) performance
  if (intensity !== 1) {
    const clampedIntensity = clamp(intensity, 0, 1.35);
    if (clampedIntensity < 1) {
      return blendPoses(createNeutralPose(), p, clampedIntensity);
    }
  }

  return p;
}

// ---------------------------------------------------------------------------
// 95%+ Scene Coverage Semantic & Tool Intent Engine
// ---------------------------------------------------------------------------

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pickPair(
  candidates: readonly MossActionId[],
  seed: string,
  pinPrimary = false
): { action: MossActionId; secondary?: MossActionId } {
  if (candidates.length === 0) return { action: 'talk_gesture' };
  if (candidates.length === 1) return { action: candidates[0] };
  if (pinPrimary) {
    const secIdx = 1 + (stableHash(seed) % (candidates.length - 1));
    return {
      action: candidates[0],
      secondary: candidates[secIdx],
    };
  }
  const idx = stableHash(seed) % candidates.length;
  const secIdx = (idx + 1) % candidates.length;
  return {
    action: candidates[idx],
    secondary: candidates[secIdx],
  };
}

interface SemanticRule {
  pattern: RegExp;
  candidates: readonly MossActionId[];
  /** Check assistant reply text, user text, or both */
  scope?: 'both' | 'reply' | 'user';
  /** Keep candidates[0] as the guaranteed primary action and pick secondary from candidates[1..]. */
  pinPrimary?: boolean;
}

const SEMANTIC_RULES: readonly SemanticRule[] = [
  // 1. Emergency / freeze / halt
  {
    pattern: /急停|紧急制动|立刻停|马上停|停止一切|强制停止|危险警报|emergency|freeze|abort/i,
    candidates: ['emergency_freeze', 'security_scan'],
  },
  // 2. Permission denied / security / risk / auth
  {
    pattern: /权限|授权|拦截|拒绝|未开启|没开|安全|风控|校验|审计|密码|禁止|blocked|denied|security/i,
    candidates: ['security_scan', 'hands_on_hips', 'shrug'],
  },
  // 3. Weather: rain / umbrella
  {
    pattern: /下雨|暴雨|雷雨|阴雨|打伞|雨伞|带伞|淋雨|rain|umbrella|storm/i,
    candidates: ['umbrella_rain', 'look_around'],
    pinPrimary: true,
  },
  // 4. Weather: sunny / hot / sun
  {
    pattern: /好晒|大太阳|烈日|防晒|遮阳|刺眼|太热|高温|sunny|sunshine|sunburn/i,
    candidates: ['shield_sun', 'cool_shades'],
    pinPrimary: true,
  },
  // 5. Weather: cold / freezing / winter
  {
    pattern: /好冷|真冷|冻死|降温|下雪|冬天|暖暖手|搓手|寒风|freezing|chilly|cold/i,
    candidates: ['warm_hands', 'adjust_scarf'],
    pinPrimary: true,
  },
  // 6. Coffee / milk tea / drinks
  {
    pattern: /咖啡|奶茶|喝茶|喝水|拿铁|美式|干杯|来一杯|提神|下午茶|coffee|latte|milk\s*tea|boba/i,
    candidates: ['sip_coffee', 'thumbs_up'],
    pinPrimary: true,
  },
  // 7. Snacks / hungry / eating
  {
    pattern: /零食|薯片|好吃|饿了|好饿|干饭|宵夜|小吃|偷吃|美食|吃货|snack|hungry|yummy|food/i,
    candidates: ['eat_snack', 'laugh_hold_belly'],
    pinPrimary: true,
  },
  // 8. Music / dance / hiphop / moonwalk / dj / guitar / ballet
  {
    pattern: /太空步|迈克尔|moonwalk/i,
    candidates: ['moonwalk_slide', 'hiphop_groove'],
    pinPrimary: true,
  },
  {
    pattern: /吉他|摇滚|乐队|弹唱|guitar|rock\s*and\s*roll/i,
    candidates: ['air_guitar', 'hiphop_groove'],
    pinPrimary: true,
  },
  {
    pattern: /打碟|电音|蹦迪|DJ|remix|edm/i,
    candidates: ['dj_scratch', 'hiphop_groove'],
    pinPrimary: true,
  },
  {
    pattern: /芭蕾|优雅转圈|华尔兹|ballet|twirl|pirouette/i,
    candidates: ['ballet_twirl', 'spin_celebrate'],
    pinPrimary: true,
  },
  {
    pattern: /跳舞|街舞|尬舞|来一段|整活|才艺|唱歌|音乐|律动|hiphop|dance|music|groove/i,
    candidates: ['hiphop_groove', 'moonwalk_slide', 'air_guitar', 'dj_scratch', 'dab_pose'],
  },
  // 9. Martial arts / boxing / gym / flexing
  {
    pattern: /功夫|武术|咏春|太极|出招|切磋|武侠|kungfu|martial/i,
    candidates: ['kungfu_stance', 'superhero_landing'],
    pinPrimary: true,
  },
  {
    pattern: /拳击|打拳|热身|搏击|健身|锻炼|撸铁|肌肉|力量|boxing|workout|gym|flex/i,
    candidates: ['boxing_shadow', 'proud_flex'],
  },
  // 10. Magic / chunibyo / superhero / dab / drum roll
  {
    pattern: /魔法|施法|召唤|咒语|中二|封印|奥义|觉醒|magic|spell|conjure/i,
    candidates: ['magic_conjure', 'juggle_ember'],
    pinPrimary: true,
  },
  {
    pattern: /超英|超级英雄|钢铁侠|砸地|登场|落地|superhero|hero\s*landing/i,
    candidates: ['superhero_landing', 'dab_pose'],
    pinPrimary: true,
  },
  {
    pattern: /dab|炫酷定格|帅气定格/i,
    candidates: ['dab_pose', 'finger_gun_wink'],
    pinPrimary: true,
  },
  {
    pattern: /鼓点|揭晓|开奖|紧张|激动时刻|drum\s*roll|suspense/i,
    candidates: ['drum_roll', 'eureka_snap'],
    pinPrimary: true,
  },
  // 11. Deploy / release / launch / ship
  {
    pattern: /发布|上线|部署完成|发版|发射|倒计时|冲刺上线|deploy|launch|release|ship\s*it/i,
    candidates: ['deploy_launch', 'victory_jump'],
    pinPrimary: true,
  },
  // 12. Stocks / charts / KPI / rising metrics / revenue
  {
    pattern: /股票|行情|飙升|暴涨|涨停|收益|营收|指标|KPI|增长|数据报表|曲线|大涨|stonks|chart|profit|growth/i,
    candidates: ['chart_rising', 'thumbs_up'],
    pinPrimary: true,
  },
  // 13. Architecture / whiteboard / design / flowchart
  {
    pattern: /架构|白板|画图|设计方案|流程图|系统设计|拓扑|框架设计|whiteboard|architecture|diagram/i,
    candidates: ['whiteboard_draw', 'count_points'],
    pinPrimary: true,
  },
  // 14. Debugging / fixing bugs / tricky errors
  {
    pattern: /修bug|改bug|排错|报错|崩溃|异常|栈追踪|死循环|bug|debug|stack\s*trace|exception/i,
    candidates: ['debug_scratch_head', 'inspect_files', 'type_code'],
    pinPrimary: true,
  },
  // 15. Poetry / literature / storytelling
  {
    pattern: /古诗|诗词|吟诗|作诗|将进酒|静夜思|背诵|朗诵|赋诗|李白|杜甫|苏轼|poem|poetry|recite/i,
    candidates: ['recite_poetry', 'story_dramatic'],
    pinPrimary: true,
  },
  {
    pattern: /讲个故事|说个故事|童话|传说|绘声绘色|从前有|故事|剧情|story|tale|once\s*upon/i,
    candidates: ['story_dramatic', 'talk_gesture'],
    pinPrimary: true,
  },
  // 16. Debate / counter-argument / objection
  {
    pattern: /反驳|辩论|异议|不对吧|其实不是|恰恰相反|据理力争|有理有据|debate|objection|actually|counter/i,
    candidates: ['debate_counter', 'point_emphasize'],
    pinPrimary: true,
  },
  // 17. Headpat / affectionate praise / heart / kiss
  {
    pattern: /摸头|摸摸头|揉头|顺毛|headpat|pat\s*head/i,
    candidates: ['pat_head_shy', 'shy_blush'],
    pinPrimary: true,
  },
  {
    pattern: /比心|爱你|喜欢你|么么|亲亲|飞吻|贴贴|心动|表白|love\s*you|heart|kiss/i,
    candidates: ['heart_hands', 'kiss_blow', 'shy_blush'],
    pinPrimary: true,
  },
  // 18. Applause / high-five / thumbs up / handshake
  {
    pattern: /鼓掌|掌声|恭喜|祝贺|太强了|牛啊|佩服|精彩|applause|clap|congrats|bravo/i,
    candidates: ['applaud_clap', 'thumbs_up', 'high_five'],
    pinPrimary: true,
  },
  {
    pattern: /击掌|give\s*me\s*five|high\s*five/i,
    candidates: ['high_five', 'fist_bump'],
    pinPrimary: true,
  },
  {
    pattern: /点赞|赞一个|不错|靠谱|很棒|真行|好样的|thumbs\s*up|awesome|nice\s*job/i,
    candidates: ['thumbs_up', 'finger_gun_wink'],
    pinPrimary: true,
  },
  {
    pattern: /握手|幸会|初次见面|多多关照|合作达成|一言为定|handshake|nice\s*to\s*meet/i,
    candidates: ['handshake_offer', 'bow'],
    pinPrimary: true,
  },
  // 19. Big laughter / hilarious
  {
    pattern: /哈哈|笑死|笑疯|爆笑|太搞笑|笑喷|绝了哈哈|hahaha|lmao|hilarious|rofl/i,
    candidates: ['laugh_hold_belly', 'applaud_clap'],
    pinPrimary: true,
  },
  // 20. Startled / shocked / scared
  {
    pattern: /吓一跳|吓死|卧槽|天哪|突然|惊呆|吓我|震惊|wtf|omg|shocked|startled|scared/i,
    candidates: ['startled_jump', 'eureka_snap'],
    pinPrimary: true,
  },
  // 21. Dizzy / overwhelmed / spinning
  {
    pattern: /头晕|转晕|晕了|迷糊|眼花|蒙圈|绕晕|dizzy|woozy|overwhelmed/i,
    candidates: ['dizzy_wobble', 'facepalm'],
    pinPrimary: true,
  },
  // 22. Pout / sulk / angry / dramatic faint / eye roll
  {
    pattern: /气死|生气|哼唧|跺脚|不理你|讨厌|气鼓鼓|坏蛋|pout|stomp|hmph/i,
    candidates: ['pout_stomp', 'tsundere_hmph'],
    pinPrimary: true,
  },
  {
    pattern: /晕倒|假晕|救命|累瘫|不行了|原地去世|倒地|faint|collapse|dramatic/i,
    candidates: ['dramatic_faint', 'sleepy_doze'],
    pinPrimary: true,
  },
  {
    pattern: /翻白眼|无语死了|服了|叹气|懒得说|真行啊你|eye\s*roll|sigh|speechless/i,
    candidates: ['eye_roll_sigh', 'facepalm'],
    pinPrimary: true,
  },
  // 23. Victory / task completed / celebration
  {
    pattern: /搞定|已完成|完成了|新建好|写好了|做好了|成功|妥了|完美|通关|赢了|太棒了|拿下|大功告成|done|finished|succeeded|victory/i,
    candidates: ['victory_jump', 'thumbs_up', 'mic_drop', 'spin_celebrate', 'dab_pose'],
  },
  // 24. Praise / flirting / cute / tsundere banter
  {
    pattern: /可爱|好帅|太帅|真棒|好厉害|厉害了|夸我|夸你|天才|聪明|傲娇|哼|才不是|笨蛋|cutie|handsome|tsundere/i,
    candidates: ['shy_blush', 'tsundere_hmph', 'proud_flex', 'cool_shades'],
  },
  // 25. Cool / swag / show-off / easy / piece of cake
  {
    pattern: /墨镜|拉风|酷毙|帅呆|无敌|小意思|拿捏|洒洒水|装酷|气场|全凭实力|轻轻松松|小菜一碟|mic\s*drop|swag|easy\s*peasy/i,
    candidates: ['cool_shades', 'brush_dust', 'finger_gun_wink', 'mic_drop'],
  },
  // 26. Zen / deep breath / calm down / relax / neck stretch
  {
    pattern: /深呼吸|冷静|放松一下|冥想|平复|别紧张|稳住|舒缓|禅|zen|breathe|calm\s*down|relax/i,
    candidates: ['deep_breath_zen', 'stretch_neck'],
  },
  {
    pattern: /脖子酸|肩颈|活动一下|久坐|僵硬|扭脖子|stretch\s*neck|stiff/i,
    candidates: ['stretch_neck', 'stretch_yawn'],
  },
  // 27. Sleep / tired / night / yawning
  {
    pattern: /晚安|好困|困了|睡觉|睡了|太累|好累|疲惫|休息一下|熬夜|打盹|哈欠|伸懒腰|good\s*night|sleepy|tired|yawn/i,
    candidates: ['sleepy_doze', 'stretch_yawn'],
  },
  // 28. Epiphany / insight / aha moment
  {
    pattern: /灵光一闪|想到了|好主意|原来如此|发现了|突然明白|悟了|有办法了|妙啊|绝妙|eureka|aha|got\s*an\s*idea/i,
    candidates: ['eureka_snap', 'point_emphasize'],
  },
  // 29. Secret / whisper / teasing
  {
    pattern: /悄悄|秘密|小声|别告诉|嘿嘿|逗你|八卦|偷笑|偷偷|whisper|secret|hehe/i,
    candidates: ['whisper_lean', 'finger_gun_wink', 'juggle_ember'],
  },
  // 30. Apologies / mistake / awkward / helpless
  {
    pattern: /不好意思|抱歉|对不起|没办法|哎呀|尴尬|糟了|翻车|失误|搞错了|无语|无奈|sorry|oops|facepalm|my\s*bad/i,
    candidates: ['facepalm', 'shrug', 'bow', 'eye_roll_sigh'],
  },
  // 31. Phone / messaging / notes
  {
    pattern: /手机|刷消息|发消息|回微信|看信息|群聊|通知|phone|texting|message/i,
    candidates: ['check_phone', 'swipe_windows'],
  },
  {
    pattern: /记笔记|记下来|笔记本|抄下来|记录一下|备忘|写下来|notebook|take\s*notes|write\s*down/i,
    candidates: ['write_notebook', 'check_list'],
  },
  // 32. Coding / terminal / files
  {
    pattern: /代码|写代码|编程|脚本|终端|命令行|运行|编译|调试|git|npm|python|typescript|文件|目录|源码|日志/i,
    candidates: ['type_code', 'run_terminal', 'inspect_files', 'whiteboard_draw'],
  },
  // 33. Desktop / windows / screen / switching apps
  {
    pattern: /窗口|桌面|截屏|屏幕|切换应用|打开软件|浏览器|微信|电脑操作|window|screen|desktop/i,
    candidates: ['swipe_windows', 'type_code'],
  },
  // 34. Todo / checklist / tasks / reminders / time
  {
    pattern: /待办|清单|任务列表|计划表|日程|提醒|闹钟|定时|几点|时间到|todo|checklist|reminder|schedule/i,
    candidates: ['check_list', 'check_watch', 'write_notebook'],
  },
  // 35. Structured explanation / listing / analysis
  {
    pattern: /第一|第二|首先|其次|最后|总结|一共|几点|步骤|方案|要点|分析一下|1\.|2\.|一、|二、/i,
    candidates: ['count_points', 'whiteboard_draw', 'point_emphasize'],
  },
  // 36. Emphasis / warning / key takeaway
  {
    pattern: /注意|划重点|重点|记住|一定|千万|关键|必须|别忘了|remember|important|key\s*point/i,
    candidates: ['point_emphasize', 'debate_counter', 'hands_on_hips'],
  },
  // 37. Greetings / morning / hello
  {
    pattern: /你好|您好|早安|早上好|午安|下午好|晚上好|嗨|哈喽|在吗|醒了|起床|我回来|hello|\bhi\b|\bhey\b|morning/i,
    candidates: ['wave', 'salute', 'finger_gun_wink', 'beckon_come'],
  },
  // 38. Thanks / gratitude / goodbye
  {
    pattern: /谢谢|感谢|多谢|辛苦了|拜拜|再见|告辞|回头见|下次见|thanks|thank\s*you|bye|goodbye/i,
    candidates: ['bow', 'heart_hands', 'wave', 'peace_sign'],
  },
  // 39. Agreement / encouragement / teamwork / fist bump
  {
    pattern: /好的|没问题|交给我|包在我身上|收到|遵命|冲呀|加油|碰拳|合作愉快|没毛病|roger|deal|fist\s*bump|let's\s*go/i,
    candidates: ['salute', 'fist_bump', 'thumbs_up', 'nod_agree'],
  },
  // 40. Inviting / come look / beckon
  {
    pattern: /过来|来看|快看|跟我来|试试看|走起|come\s*here|look\s*at\s*this/i,
    candidates: ['beckon_come', 'lean_in'],
  },
  // 41. Impatience / waiting / hurry
  {
    pattern: /快点|等好久|怎么还没|磨蹭|着急|催一下|好慢|hurry|waiting/i,
    candidates: ['impatient_tap', 'check_watch'],
  },
  // 42. Deep thinking / pondering
  {
    pattern: /让我想想|思考|琢磨|研究一下|考虑|评估|推理|思索|hmm|let\s*me\s*think|ponder/i,
    candidates: ['chin_stroke', 'debug_scratch_head', 'head_tilt_curious'],
  },
  // 43. Curiosity / questions / listening closely
  {
    pattern: /什么|为啥|为什么|怎么回事|真的吗|嗯？|听不清|再说一遍|啥意思|\?|？|what|why|really/i,
    candidates: ['head_tilt_curious', 'cup_ear', 'lean_in'],
  },
];

export function inferActionFromContext(
  input: ContextIntentInput
): { action: MossActionId; secondary?: MossActionId } {
  const replyText = (input.text ?? '').trim();
  const userText = (input.userText ?? '').trim();
  const combined = `${replyText} ${userText}`.trim();
  const mood = (input.mood ?? '').trim().toLowerCase();

  // --- Priority 1: Backend Tool Trace (exact PC / file / task / security grounding) ---
  if (input.toolTrace && input.toolTrace.length > 0) {
    const last = input.toolTrace[input.toolTrace.length - 1];
    const tool = (last.tool ?? '').trim().toLowerCase();
    const code = (last.result?.code ?? '').toUpperCase();
    const failed = last.ok === false || last.result?.ok === false;

    if (tool === 'pc_emergency_stop') {
      return { action: 'emergency_freeze', secondary: 'security_scan' };
    }
    if (
      code.includes('PERMISSION_DENIED') ||
      code.includes('DENIED') ||
      code.includes('BLOCKED') ||
      code.includes('UNAUTHORIZED')
    ) {
      return { action: 'security_scan', secondary: 'hands_on_hips' };
    }
    if (failed) {
      return { action: 'facepalm', secondary: 'shrug' };
    }

    switch (tool) {
      case 'file_read_text':
      case 'file_list_and_search':
        return { action: 'inspect_files', secondary: 'chin_stroke' };
      case 'file_write_text':
        if (/完成|写好|新建|搞定|保存|成功|done|created/i.test(replyText)) {
          return { action: 'victory_jump', secondary: 'type_code' };
        }
        return { action: 'type_code', secondary: 'check_list' };
      case 'code_run_command':
        return { action: 'run_terminal', secondary: 'type_code' };
      case 'pc_list_windows':
      case 'pc_inspect_ui_tree':
      case 'pc_capture_screen':
        return { action: 'swipe_windows', secondary: 'inspect_files' };
      case 'pc_open_target':
      case 'pc_focus_and_type':
      case 'pc_click_element':
        return { action: 'type_code', secondary: 'swipe_windows' };
      case 'create_task':
      case 'update_task':
      case 'list_tasks':
        return { action: 'check_list', secondary: 'salute' };
      case 'schedule_proactive_reminder':
        return { action: 'check_watch', secondary: 'nod_agree' };
      case 'web_fetch_info':
        if (/找到|查到|原来|发现|结果/i.test(replyText)) {
          return { action: 'eureka_snap', secondary: 'inspect_files' };
        }
        return { action: 'inspect_files', secondary: 'chin_stroke' };
      default:
        break;
    }
  }

  // --- Priority 2: Rich Multi-Scenario Conversational Semantic Intent ---
  if (combined.length > 0) {
    for (const rule of SEMANTIC_RULES) {
      const target =
        rule.scope === 'reply' ? replyText : rule.scope === 'user' ? userText : combined;
      if (target && rule.pattern.test(target)) {
        return pickPair(rule.candidates, `${combined}|${mood}`, rule.pinPrimary);
      }
    }
  }

  // --- Priority 3: Mood-Aligned Natural Fallback ---
  switch (mood) {
    case 'celebrate':
      return pickPair(['victory_jump', 'spin_celebrate', 'peace_sign'], combined || 'celebrate');
    case 'thinking':
      return pickPair(['chin_stroke', 'type_code', 'inspect_files'], combined || 'thinking');
    case 'listening':
      return pickPair(['lean_in', 'cup_ear', 'nod_agree'], combined || 'listening');
    case 'speaking':
      return pickPair(['talk_gesture', 'point_emphasize', 'count_points'], combined || 'speaking');
    case 'tsundere':
      return pickPair(['tsundere_hmph', 'impatient_tap', 'cool_shades'], combined || 'tsundere');
    default:
      return { action: 'idle_breathe', secondary: 'look_around' };
  }
}

// ---------------------------------------------------------------------------
// Seamless Idle-Life Sequence Picker
// ---------------------------------------------------------------------------

/**
 * Picks the next natural idle-life behavior so Moss feels genuinely alive
 * when hanging out on screen (never repeats the exact same flourish twice in a row,
 * gently returns to `idle_breathe` between livelier flourishes for organic pacing).
 */
export function pickNextIdleAction(prev?: MossActionId): MossActionId {
  // After an expressive idle flourish, rest briefly in calm breathing 45% of the time
  if (prev && prev !== 'idle_breathe' && Math.random() < 0.45) {
    return 'idle_breathe';
  }

  // Weighted pool of lively idle & daily-living flourishes (excluding previous action)
  const weightedPool: Array<{ id: MossActionId; weight: number }> = [
    { id: 'idle_breathe', weight: prev === 'idle_breathe' ? 0 : 2.2 },
    { id: 'look_around', weight: 1.6 },
    { id: 'adjust_scarf', weight: 1.4 },
    { id: 'heel_bounce', weight: 1.4 },
    { id: 'juggle_ember', weight: 1.6 },
    { id: 'check_watch', weight: 1.1 },
    { id: 'stretch_yawn', weight: 1.0 },
    { id: 'impatient_tap', weight: 0.8 },
    { id: 'sip_coffee', weight: 0.9 },
    { id: 'stretch_neck', weight: 0.85 },
    { id: 'check_phone', weight: 0.85 },
    { id: 'brush_dust', weight: 0.75 },
    { id: 'deep_breath_zen', weight: 0.75 },
  ];

  const eligible = weightedPool.filter((item) => item.id !== prev && item.weight > 0);
  const total = eligible.reduce((sum, item) => sum + item.weight, 0);
  if (total <= 0) return 'idle_breathe';

  let r = Math.random() * total;
  for (const item of eligible) {
    r -= item.weight;
    if (r <= 0) return item.id;
  }
  return eligible[eligible.length - 1].id;
}

// ---------------------------------------------------------------------------
// Multi-Beat Combo Sequencing & Random Showcase Choreographer
// ---------------------------------------------------------------------------

const COOL_FINISHERS: readonly MossActionId[] = [
  'mic_drop',
  'thumbs_up',
  'finger_gun_wink',
  'peace_sign',
  'hands_on_hips',
  'brush_dust',
  'dab_pose',
];

const WARM_FINISHERS: readonly MossActionId[] = [
  'thumbs_up',
  'heart_hands',
  'peace_sign',
  'applaud_clap',
  'wave',
];

const SOFT_FINISHERS: readonly MossActionId[] = [
  'shrug',
  'bow',
  'deep_breath_zen',
  'nod_agree',
];

const TSUNDERE_FINISHERS: readonly MossActionId[] = [
  'tsundere_hmph',
  'finger_gun_wink',
  'cool_shades',
  'hands_on_hips',
];

const MID_SPEECH_BRIDGES: readonly MossActionId[] = [
  'talk_gesture',
  'point_emphasize',
  'count_points',
  'debate_counter',
  'story_dramatic',
  'lean_in',
];

function pickDistinctFrom(
  pool: readonly MossActionId[],
  used: Set<MossActionId>,
  seed: string
): MossActionId | null {
  const candidates = pool.filter((id) => !used.has(id));
  if (candidates.length === 0) return null;
  return candidates[stableHash(seed) % candidates.length];
}

/**
 * Builds a fluid 2-to-4-action continuous choreography combo for a spoken reply,
 * scaling organically with reply length, tool usage, and conversational intent
 * so Moss flows through multi-beat expressive acting instead of holding one loop.
 */
export function buildSpeechCombo(input: ContextIntentInput): MossActionId[] {
  const replyText = (input.text ?? '').trim();
  const userText = (input.userText ?? '').trim();
  const combined = `${replyText} ${userText}`.trim();
  const mood = (input.mood ?? '').trim().toLowerCase();
  const seed = `${combined}|${mood}|${input.toolTrace?.length ?? 0}`;

  const { action: primary, secondary } = inferActionFromContext(input);
  const hasTools = Boolean(input.toolTrace && input.toolTrace.length > 0);
  const lastTool = hasTools ? input.toolTrace![input.toolTrace!.length - 1] : undefined;
  const toolFailed = Boolean(lastTool && (lastTool.ok === false || lastTool.result?.ok === false));

  // Decide target beat count (2..4) from reply length & richness
  const len = replyText.length;
  const isStructuredOrPoetic =
    /古诗|诗词|吟诗|故事|第一|第二|首先|其次|总结|步骤|架构|1\.|2\.|\n/.test(replyText);

  let targetCount = 2;
  if (len >= 95 || (len >= 55 && (isStructuredOrPoetic || hasTools))) {
    targetCount = 4;
  } else if (len >= 28 || hasTools || isStructuredOrPoetic) {
    targetCount = 3;
  }

  const combo: MossActionId[] = [];
  const used = new Set<MossActionId>();
  const pushUnique = (id?: MossActionId | null): void => {
    if (!id || used.has(id)) return;
    used.add(id);
    combo.push(id);
  };

  // Beat 1: Semantic / tool-grounded anchor move
  pushUnique(primary);

  // Beat 2: Secondary semantic partner or natural expressive continuation
  if (targetCount >= 3 && secondary) {
    pushUnique(secondary);
  }

  // Beat 3 (for 4-beat storytelling / long explanations): lively speaking/work bridge
  if (targetCount >= 4) {
    let bridgePool: readonly MossActionId[] = MID_SPEECH_BRIDGES;
    if (/古诗|诗词|吟诗|朗诵|故事/.test(combined)) {
      bridgePool = ['recite_poetry', 'story_dramatic', 'talk_gesture', 'deep_breath_zen'];
    } else if (hasTools && !toolFailed) {
      bridgePool = ['whiteboard_draw', 'count_points', 'point_emphasize', 'check_list'];
    } else if (/哈哈|笑|搞笑|开心|棒|赢/.test(combined)) {
      bridgePool = ['laugh_hold_belly', 'applaud_clap', 'heel_bounce', 'peace_sign'];
    }
    pushUnique(pickDistinctFrom(bridgePool, used, `${seed}|bridge`));
  }

  // Final Beat: Context-appropriate signature finisher!
  if (combo.length < targetCount) {
    let finisherPool: readonly MossActionId[] = COOL_FINISHERS;
    if (toolFailed || /抱歉|对不起|不好意思|翻车|失误|sorry|oops/i.test(combined)) {
      finisherPool = SOFT_FINISHERS;
    } else if (/晚安|好困|睡觉|休息|累|sleepy|tired/i.test(combined)) {
      finisherPool = ['stretch_yawn', 'deep_breath_zen', 'sleepy_doze'];
    } else if (mood === 'tsundere' || /傲娇|哼|才不是|气鼓鼓|笨蛋/i.test(combined)) {
      finisherPool = TSUNDERE_FINISHERS;
    } else if (/谢谢|喜欢|爱|比心|开心|恭喜|加油|感谢|早安|你好/i.test(combined)) {
      finisherPool = WARM_FINISHERS;
    } else if (targetCount === 2 && secondary && !used.has(secondary)) {
      // Short reply: prefer secondary if expressive, else cool finisher
      if (stableHash(seed) % 2 === 0) {
        pushUnique(secondary);
      }
    }

    while (combo.length < targetCount) {
      const next =
        pickDistinctFrom(finisherPool, used, `${seed}|fin|${combo.length}`) ??
        pickDistinctFrom(COOL_FINISHERS, used, `${seed}|cool|${combo.length}`) ??
        pickDistinctFrom(MID_SPEECH_BRIDGES, used, `${seed}|mid|${combo.length}`);
      if (!next) break;
      pushUnique(next);
    }
  }

  return combo;
}

/**
 * Curated, diverse, non-repeating showcase combo across categories for the
 * user's "🎲 随机连招秀" button — guarantees variety & finishes with flair!
 */
export function buildRandomShowcaseCombo(count = 6): MossActionId[] {
  const safeCount = clamp(Math.floor(Number.isFinite(count) ? count : 6), 1, ACTION_CATALOG.length);

  // Curated crowd-pleaser pools grouped by category so every showcase feels dynamic & varied
  const showcaseBuckets: ReadonlyArray<readonly MossActionId[]> = [
    // Playful & Dance showstoppers
    [
      'moonwalk_slide',
      'hiphop_groove',
      'air_guitar',
      'dj_scratch',
      'kungfu_stance',
      'boxing_shadow',
      'magic_conjure',
      'ballet_twirl',
      'drum_roll',
      'superhero_landing',
    ],
    // Warm & charismatic social moves
    ['heart_hands', 'high_five', 'kiss_blow', 'fist_bump', 'salute', 'peace_sign', 'thumbs_up', 'wave'],
    // Vivid comedy & emotion highlights
    [
      'laugh_hold_belly',
      'proud_flex',
      'cool_shades',
      'victory_jump',
      'spin_celebrate',
      'startled_jump',
      'pout_stomp',
      'dramatic_faint',
      'tsundere_hmph',
      'shy_blush',
    ],
    // Charming daily life moments
    [
      'sip_coffee',
      'eat_snack',
      'brush_dust',
      'umbrella_rain',
      'shield_sun',
      'deep_breath_zen',
      'juggle_ember',
      'adjust_scarf',
    ],
    // Expressive tech & stage flair
    [
      'deploy_launch',
      'chart_rising',
      'whiteboard_draw',
      'debate_counter',
      'story_dramatic',
      'recite_poetry',
      'applaud_clap',
      'eureka_snap',
    ],
  ];

  const showcaseFinishers: readonly MossActionId[] = [
    'dab_pose',
    'finger_gun_wink',
    'mic_drop',
    'superhero_landing',
    'spin_celebrate',
    'heart_hands',
    'thumbs_up',
    'cool_shades',
  ];

  // Shuffle bucket order using Fisher-Yates
  const bucketOrder = showcaseBuckets.map((b) => [...b]);
  for (let i = bucketOrder.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bucketOrder[i], bucketOrder[j]] = [bucketOrder[j], bucketOrder[i]];
  }

  const result: MossActionId[] = [];
  const used = new Set<MossActionId>();

  const bodySlots = safeCount > 1 ? safeCount - 1 : 1;
  let bucketCursor = 0;

  while (result.length < bodySlots) {
    const bucket = bucketOrder[bucketCursor % bucketOrder.length];
    const available = bucket.filter((id) => !used.has(id));
    if (available.length > 0) {
      const pick = available[Math.floor(Math.random() * available.length)];
      used.add(pick);
      result.push(pick);
    } else {
      // Fallback to any unused action across the full 84-action catalog
      const remaining = ACTION_CATALOG.filter((m) => !used.has(m.id));
      if (remaining.length === 0) break;
      const pick = remaining[Math.floor(Math.random() * remaining.length)].id;
      used.add(pick);
      result.push(pick);
    }
    bucketCursor += 1;
  }

  // Cap off multi-move showcase with an unmistakable showstopping finisher!
  if (safeCount > 1 && result.length < safeCount) {
    const availableFinishers = showcaseFinishers.filter((id) => !used.has(id));
    const finalPick =
      availableFinishers.length > 0
        ? availableFinishers[Math.floor(Math.random() * availableFinishers.length)]
        : ACTION_CATALOG.find((m) => !used.has(m.id))?.id;
    if (finalPick) {
      used.add(finalPick);
      result.push(finalPick);
    }
  }

  return result;
}
