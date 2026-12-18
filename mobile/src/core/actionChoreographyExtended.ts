/**
 * Moss Extended 42-Action Continuous Articulated 3D Choreography Pack
 *
 * Expands the core 42-action library to 84 rich, expressive, human-like actions
 * across Daily Life, Playful Talent & Dance, Warm Social, Exaggerated Emotions,
 * and Advanced Work/Speaking/Listening.
 *
 * Strictly obeys the exact Three.js joint coordinate conventions of
 * `actionChoreography.ts` (facing +Z):
 * - rootY: + up, - crouch
 * - rootX: + character-left (viewer-right), - character-right (viewer-left)
 * - rootZ: + forward toward camera, - step back
 * - spinePitch / headPitch: + lean/nod forward, - arch/look up
 * - spineYaw / headYaw / rootYaw: + turn toward +X, - turn toward -X
 * - lShoulderZ: negative abducts outward/up (-2.4 overhead), positive adducts across chest
 * - rShoulderZ: positive abducts outward/up (+2.4 overhead), negative adducts across chest
 * - lShoulderX / rShoulderX: negative raises arm forward/up toward +Z, positive swings back
 * - lElbowX / rElbowX: negative flexes forearm forward/up (-0.35 relaxed, -1.45 tight)
 * - lHipX / rHipX: negative lifts thigh forward, positive extends back
 * - lKneeX / rKneeX: positive bends knee backward
 */

import type {
  ActionCategory,
  ActionMeta,
  ArticulatedPose,
  ExpressionPreset,
} from './actionChoreography';

export type ExtendedActionId =
  // Daily Life & Leisure (10)
  | 'sip_coffee'
  | 'eat_snack'
  | 'stretch_neck'
  | 'warm_hands'
  | 'umbrella_rain'
  | 'shield_sun'
  | 'check_phone'
  | 'write_notebook'
  | 'brush_dust'
  | 'deep_breath_zen'
  // Playful Talent & Dance (12)
  | 'moonwalk_slide'
  | 'hiphop_groove'
  | 'air_guitar'
  | 'dj_scratch'
  | 'kungfu_stance'
  | 'boxing_shadow'
  | 'magic_conjure'
  | 'finger_gun_wink'
  | 'dab_pose'
  | 'ballet_twirl'
  | 'drum_roll'
  | 'superhero_landing'
  // Warm Social Interactions (+5)
  | 'heart_hands'
  | 'high_five'
  | 'thumbs_up'
  | 'handshake_offer'
  | 'kiss_blow'
  // Exaggerated Emotions & Reactions (+7)
  | 'laugh_hold_belly'
  | 'startled_jump'
  | 'dizzy_wobble'
  | 'pout_stomp'
  | 'dramatic_faint'
  | 'proud_flex'
  | 'eye_roll_sigh'
  // Advanced Work / Speak / Listen (+8)
  | 'whiteboard_draw'
  | 'debug_scratch_head'
  | 'deploy_launch'
  | 'chart_rising'
  | 'applaud_clap'
  | 'debate_counter'
  | 'story_dramatic'
  | 'pat_head_shy';

export interface ExtendedActionMeta extends Omit<ActionMeta, 'id' | 'category' | 'defaultExpression'> {
  id: ExtendedActionId;
  category: ActionCategory;
  defaultExpression: ExpressionPreset;
}

export const EXTENDED_ACTION_CATALOG: ExtendedActionMeta[] = [
  // Daily Life & Leisure (10)
  { id: 'sip_coffee', label: '喝咖啡奶茶', category: 'daily', durationSec: 3.8, loop: false, defaultExpression: 'happy' },
  { id: 'eat_snack', label: '偷吃零食', category: 'daily', durationSec: 3.4, loop: false, defaultExpression: 'smirk' },
  { id: 'stretch_neck', label: '扭脖子放松', category: 'daily', durationSec: 3.6, loop: false, defaultExpression: 'sleepy' },
  { id: 'warm_hands', label: '呵气搓手', category: 'daily', durationSec: 3.2, loop: true, defaultExpression: 'curious' },
  { id: 'umbrella_rain', label: '打伞躲雨', category: 'daily', durationSec: 3.8, loop: true, defaultExpression: 'curious' },
  { id: 'shield_sun', label: '抬手遮阳', category: 'daily', durationSec: 3.3, loop: false, defaultExpression: 'cool' },
  { id: 'check_phone', label: '掏手机刷消息', category: 'daily', durationSec: 3.6, loop: true, defaultExpression: 'focused' },
  { id: 'write_notebook', label: '凌空记笔记', category: 'daily', durationSec: 3.8, loop: true, defaultExpression: 'focused' },
  { id: 'brush_dust', label: '拍拍身上灰', category: 'daily', durationSec: 2.9, loop: false, defaultExpression: 'cool' },
  { id: 'deep_breath_zen', label: '深呼吸平复', category: 'daily', durationSec: 4.4, loop: false, defaultExpression: 'poetic' },

  // Playful Talent & Dance (12)
  { id: 'moonwalk_slide', label: '丝滑太空步', category: 'playful', durationSec: 3.8, loop: true, defaultExpression: 'cool' },
  { id: 'hiphop_groove', label: '街舞律动', category: 'playful', durationSec: 3.6, loop: true, defaultExpression: 'cool' },
  { id: 'air_guitar', label: '激情空气吉他', category: 'playful', durationSec: 3.8, loop: true, defaultExpression: 'proud' },
  { id: 'dj_scratch', label: '酷炫打碟', category: 'playful', durationSec: 3.6, loop: true, defaultExpression: 'cool' },
  { id: 'kungfu_stance', label: '帅气功夫起手', category: 'playful', durationSec: 3.4, loop: false, defaultExpression: 'focused' },
  { id: 'boxing_shadow', label: '热血拳击热身', category: 'playful', durationSec: 3.4, loop: true, defaultExpression: 'focused' },
  { id: 'magic_conjure', label: '中二施法召唤', category: 'playful', durationSec: 3.6, loop: false, defaultExpression: 'proud' },
  { id: 'finger_gun_wink', label: '眨眼手指枪', category: 'playful', durationSec: 2.6, loop: false, defaultExpression: 'smirk' },
  { id: 'dab_pose', label: '炫酷Dab定格', category: 'playful', durationSec: 2.6, loop: false, defaultExpression: 'cool' },
  { id: 'ballet_twirl', label: '优雅旋转', category: 'playful', durationSec: 3.2, loop: false, defaultExpression: 'poetic' },
  { id: 'drum_roll', label: '紧张敲鼓点', category: 'playful', durationSec: 3.0, loop: true, defaultExpression: 'happy' },
  { id: 'superhero_landing', label: '超英砸地起势', category: 'playful', durationSec: 3.4, loop: false, defaultExpression: 'cool' },

  // Warm Social Interactions (+5)
  { id: 'heart_hands', label: '双手比心', category: 'social', durationSec: 3.2, loop: false, defaultExpression: 'happy' },
  { id: 'high_five', label: '高举击掌', category: 'social', durationSec: 2.5, loop: false, defaultExpression: 'happy' },
  { id: 'thumbs_up', label: '大大点赞', category: 'social', durationSec: 2.6, loop: false, defaultExpression: 'proud' },
  { id: 'handshake_offer', label: '礼貌握手', category: 'social', durationSec: 2.9, loop: false, defaultExpression: 'happy' },
  { id: 'kiss_blow', label: '傲娇飞吻', category: 'social', durationSec: 2.9, loop: false, defaultExpression: 'blush' },

  // Exaggerated Emotions & Reactions (+7)
  { id: 'laugh_hold_belly', label: '捂肚大笑', category: 'emotion', durationSec: 3.4, loop: true, defaultExpression: 'happy' },
  { id: 'startled_jump', label: '吓一跳弹起', category: 'emotion', durationSec: 2.2, loop: false, defaultExpression: 'surprised' },
  { id: 'dizzy_wobble', label: '转晕摇晃', category: 'emotion', durationSec: 3.8, loop: true, defaultExpression: 'surprised' },
  { id: 'pout_stomp', label: '气鼓鼓跺脚', category: 'emotion', durationSec: 2.8, loop: false, defaultExpression: 'tsundere' },
  { id: 'dramatic_faint', label: '夸张假晕', category: 'emotion', durationSec: 3.6, loop: false, defaultExpression: 'sleepy' },
  { id: 'proud_flex', label: '得意秀肌肉', category: 'emotion', durationSec: 3.0, loop: false, defaultExpression: 'proud' },
  { id: 'eye_roll_sigh', label: '无奈翻白眼', category: 'emotion', durationSec: 2.9, loop: false, defaultExpression: 'tsundere' },

  // Advanced Work / Speak / Listen (+8)
  { id: 'whiteboard_draw', label: '白板画架构', category: 'work', durationSec: 4.0, loop: true, defaultExpression: 'focused' },
  { id: 'debug_scratch_head', label: '修Bug抓头', category: 'work', durationSec: 3.5, loop: true, defaultExpression: 'curious' },
  { id: 'deploy_launch', label: '倒计时发布', category: 'work', durationSec: 3.4, loop: false, defaultExpression: 'proud' },
  { id: 'chart_rising', label: '数据行情飙升', category: 'work', durationSec: 3.2, loop: false, defaultExpression: 'happy' },
  { id: 'applaud_clap', label: '热烈鼓掌', category: 'listen', durationSec: 3.0, loop: true, defaultExpression: 'happy' },
  { id: 'debate_counter', label: '振振有词反驳', category: 'speak', durationSec: 3.4, loop: true, defaultExpression: 'proud' },
  { id: 'story_dramatic', label: '绘声绘色讲故事', category: 'speak', durationSec: 4.2, loop: true, defaultExpression: 'poetic' },
  { id: 'pat_head_shy', label: '被摸头害羞', category: 'listen', durationSec: 3.2, loop: false, defaultExpression: 'blush' },
];

const EXTENDED_ID_SET: ReadonlySet<string> = new Set(EXTENDED_ACTION_CATALOG.map((m) => m.id));

export function isExtendedActionId(id: string): id is ExtendedActionId {
  return EXTENDED_ID_SET.has(id);
}

export const EXTENDED_ACTION_ALIASES: Record<string, ExtendedActionId> = {
  coffee: 'sip_coffee',
  tea: 'sip_coffee',
  drink: 'sip_coffee',
  snack: 'eat_snack',
  eat: 'eat_snack',
  neck: 'stretch_neck',
  cold: 'warm_hands',
  rain: 'umbrella_rain',
  umbrella: 'umbrella_rain',
  sun: 'shield_sun',
  sunny: 'shield_sun',
  phone: 'check_phone',
  note: 'write_notebook',
  notebook: 'write_notebook',
  dust: 'brush_dust',
  zen: 'deep_breath_zen',
  meditate: 'deep_breath_zen',
  moonwalk: 'moonwalk_slide',
  hiphop: 'hiphop_groove',
  dance: 'hiphop_groove',
  guitar: 'air_guitar',
  rock: 'air_guitar',
  dj: 'dj_scratch',
  scratch: 'dj_scratch',
  kungfu: 'kungfu_stance',
  martial: 'kungfu_stance',
  boxing: 'boxing_shadow',
  box: 'boxing_shadow',
  magic: 'magic_conjure',
  spell: 'magic_conjure',
  fingergun: 'finger_gun_wink',
  wink: 'finger_gun_wink',
  dab: 'dab_pose',
  ballet: 'ballet_twirl',
  twirl: 'ballet_twirl',
  drum: 'drum_roll',
  drumroll: 'drum_roll',
  superhero: 'superhero_landing',
  hero: 'superhero_landing',
  heart: 'heart_hands',
  love: 'heart_hands',
  highfive: 'high_five',
  thumbsup: 'thumbs_up',
  like: 'thumbs_up',
  handshake: 'handshake_offer',
  kiss: 'kiss_blow',
  laugh: 'laugh_hold_belly',
  lol: 'laugh_hold_belly',
  startled: 'startled_jump',
  scared: 'startled_jump',
  dizzy: 'dizzy_wobble',
  pout: 'pout_stomp',
  stomp: 'pout_stomp',
  faint: 'dramatic_faint',
  flex: 'proud_flex',
  muscle: 'proud_flex',
  eyeroll: 'eye_roll_sigh',
  sigh: 'eye_roll_sigh',
  whiteboard: 'whiteboard_draw',
  architect: 'whiteboard_draw',
  debug: 'debug_scratch_head',
  bug: 'debug_scratch_head',
  deploy: 'deploy_launch',
  launch: 'deploy_launch',
  ship: 'deploy_launch',
  chart: 'chart_rising',
  stonks: 'chart_rising',
  clap: 'applaud_clap',
  applaud: 'applaud_clap',
  debate: 'debate_counter',
  objection: 'debate_counter',
  story: 'story_dramatic',
  pat: 'pat_head_shy',
  headpat: 'pat_head_shy',
};

// ---------------------------------------------------------------------------
// Local Math & Organic Motion Helpers (Zero Runtime Dependency Cycle)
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

function bell(phase: number, inEnd = 0.18, outStart = 0.82): number {
  return smoothstep(0, inEnd, phase) * (1 - smoothstep(outStart, 1, phase));
}

function pulse(phase: number, start: number, peak: number, end: number): number {
  if (phase <= start || phase >= end) return 0;
  if (phase <= peak) return smoothstep(start, peak, phase);
  return 1 - smoothstep(peak, end, phase);
}

function easeInOutCubic(x: number): number {
  const u = clamp(x, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

function easeOutBack(x: number, overshoot = 1.4): number {
  const u = clamp(x, 0, 1) - 1;
  return 1 + (overshoot + 1) * u * u * u + overshoot * u * u;
}

function groundAnkle(hipX: number, kneeX: number, airWeight = 0, extra = 0): number {
  return -(hipX + kneeX) * (1 - clamp(airWeight, 0, 1)) + extra;
}

function applySoftBreathBase(p: ArticulatedPose, t: number, scale = 0.4): void {
  const breath = Math.sin(t * 2.15);
  const sway = Math.sin(t * 0.95) * scale;
  p.rootX += sway * 0.032;
  p.pelvisRoll += -sway * 0.04;
  p.spineRoll += sway * 0.036;
  p.spinePitch += breath * 0.014 * scale;
  p.breathScale = 1 + breath * 0.016 * scale;
  p.headRoll += -sway * 0.025;
}

// ---------------------------------------------------------------------------
// 42 Handcrafted Extended Action Pose Evaluators
// ---------------------------------------------------------------------------

export function evaluateExtendedActionPose(
  id: ExtendedActionId,
  t: number,
  phase01: number,
  _intensity: number,
  basePose: ArticulatedPose
): ArticulatedPose {
  const phase = clamp(phase01, 0, 1);
  const p: ArticulatedPose = { ...basePose };

  switch (id) {
    // =========================================================================
    // CATEGORY A: DAILY LIFE & LEISURE (10)
    // =========================================================================

    case 'sip_coffee': {
      // Right hand lifts warm cup/milk-tea to lips -> cozy tilt sip -> satisfied exhale nod
      applySoftBreathBase(p, t, 0.35);
      const hold = bell(phase, 0.14, 0.88);
      const sip = pulse(phase, 0.24, 0.46, 0.68);
      const aaaah = pulse(phase, 0.64, 0.78, 0.94);

      p.rootX += 0.03 * hold;
      p.rootYaw = -0.10 * hold;
      p.spinePitch = lerp(0.02, -0.06, sip) + 0.04 * aaaah;
      p.spineRoll = 0.05 * hold;
      p.breathScale = 1 + 0.032 * sip + 0.042 * aaaah;

      p.headPitch = -0.14 * sip + 0.08 * aaaah;
      p.headRoll = -0.10 * sip + 0.08 * aaaah;
      p.headYaw = 0.08 * hold;

      // Right arm cradles warm mug smoothly up toward mouth
      p.rShoulderX = lerp(0.08, -0.82, hold) - 0.46 * sip;
      p.rShoulderY = lerp(-0.14, -0.34, hold);
      p.rShoulderZ = lerp(0.20, -0.06, hold) - 0.14 * sip;
      p.rElbowX = lerp(-0.44, -1.04, hold) - 0.36 * sip;
      p.rElbowZ = lerp(-0.04, -0.34, hold);
      p.rHandPitch = -0.22 * hold - 0.38 * sip;
      p.rHandRoll = -0.18 * hold;

      // Left arm casually tucked near pocket or lightly cradling elbow
      p.lShoulderX = lerp(0.08, -0.18, hold);
      p.lShoulderZ = lerp(-0.20, -0.12, hold);
      p.lElbowX = lerp(-0.44, -0.62, hold);

      p.lKneeX = 0.06 + 0.05 * hold;
      p.rKneeX = 0.04;
      p.lHipX = -0.04;
      p.rHipX = -0.02;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = 0.42 * aaaah;
      p.blushAmount = 0.22 * aaaah;
      p.eyeLookY = -0.25 * sip + 0.12 * aaaah;
      p.browTilt = -0.2 * sip;
      p.expression = aaaah > 0.25 ? 'happy' : 'smirk';
      break;
    }

    case 'eat_snack': {
      // Quick sneaky glance left-right -> grab snack from bag -> pop to mouth -> happy munching!
      const lookL = pulse(phase, 0.02, 0.11, 0.22);
      const lookR = pulse(phase, 0.16, 0.25, 0.34);
      const grab = pulse(phase, 0.28, 0.40, 0.52);
      const pop = pulse(phase, 0.42, 0.56, 0.70);
      const chew = bell(clamp((phase - 0.54) / 0.42, 0, 1), 0.15, 0.85);
      const munch = Math.sin(t * 14.5) * chew;

      p.rootYaw = (lookL - lookR) * 0.26;
      p.rootX = (lookL - lookR) * 0.035 + Math.sin(t * 3.8) * 0.025 * chew;
      p.spinePitch = 0.08 * grab - 0.05 * pop + 0.04 * chew;
      p.spineYaw = (lookL - lookR) * 0.18;

      p.headYaw = (lookL - lookR) * 0.44;
      p.headPitch = 0.10 * grab - 0.12 * pop + munch * 0.07;
      p.headRoll = (lookR - lookL) * 0.10 + Math.sin(t * 5.0) * 0.10 * chew;

      // Left arm holds imaginary crispy snack bag at waist
      const bagHold = bell(phase, 0.16, 0.90);
      p.lShoulderX = lerp(0.08, -0.68, bagHold);
      p.lShoulderZ = lerp(-0.20, 0.18, bagHold);
      p.lElbowX = lerp(-0.44, -1.16, bagHold);
      p.lElbowZ = lerp(0.04, 0.36, bagHold);

      // Right hand dips into bag then pops bite cleanly into mouth
      p.rShoulderX = lerp(0.08, -0.78, grab) + lerp(0, -1.32, pop);
      p.rShoulderZ = lerp(0.20, -0.28, grab) + lerp(0, -0.14, pop);
      p.rElbowX = lerp(-0.44, -1.08, grab) + lerp(0, -0.36, pop);
      p.rElbowZ = -0.26 * (grab + pop);
      p.rHandPitch = -0.32 * pop;

      p.lKneeX = 0.08 + Math.abs(munch) * 0.05;
      p.rKneeX = 0.08 + Math.abs(munch) * 0.05;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.eyeLookX = clamp((lookL - lookR) * 0.85, -1, 1);
      p.blushAmount = 0.36 * chew;
      p.sparkleWeight = 0.35 * chew;
      p.expression = chew > 0.3 ? 'happy' : 'smirk';
      break;
    }

    case 'stretch_neck': {
      // Luxurious neck tilt left -> slow roll across -> tilt right -> shoulder roll sigh
      const env = bell(phase, 0.12, 0.88);
      const tiltL = pulse(phase, 0.08, 0.30, 0.54);
      const tiltR = pulse(phase, 0.46, 0.70, 0.92);
      const rollPhase = Math.sin(phase * Math.PI * 2);

      p.rootX = (tiltR - tiltL) * 0.032;
      p.spinePitch = -0.05 * env + Math.abs(rollPhase) * 0.04;
      p.spineRoll = (tiltL - tiltR) * 0.08;
      p.breathScale = 1 + 0.042 * Math.sin(phase * Math.PI);

      p.headRoll = (tiltL - tiltR) * 0.42;
      p.headPitch = 0.08 * Math.sin(phase * Math.PI * 2) - 0.06 * env;
      p.headYaw = (tiltR - tiltL) * 0.22;

      // Right hand gently massages back/side of neck during left stretch, then swaps!
      p.rShoulderX = lerp(0.08, -1.24, tiltL) + 0.14 * tiltR;
      p.rShoulderZ = lerp(0.20, 0.58, tiltL) + 0.12 * tiltR;
      p.rElbowX = lerp(-0.44, -1.46, tiltL);
      p.rHandPitch = -0.22 * tiltL;

      p.lShoulderX = lerp(0.08, -1.16, tiltR) + 0.14 * tiltL;
      p.lShoulderZ = lerp(-0.20, -0.58, tiltR) - 0.12 * tiltL;
      p.lElbowX = lerp(-0.44, -1.42, tiltR);
      p.lHandPitch = -0.22 * tiltR;

      p.lKneeX = 0.06;
      p.rKneeX = 0.06;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.eyeLookY = -0.28 * env;
      p.browTilt = -0.28 * env;
      p.expression = 'sleepy';
      break;
    }

    case 'warm_hands': {
      // Cozy chilly winter: hunch slightly, blow warm breath into cupped hands, briskly rub palms!
      const cyc = (t * 0.85) % 1;
      const blow = pulse(cyc, 0.05, 0.24, 0.46);
      const rub = bell(clamp((cyc - 0.42) / 0.52, 0, 1), 0.18, 0.82);
      const rubOsc = Math.sin(t * 17.5) * rub;
      const shiver = Math.sin(t * 11.2) * 0.015;

      p.rootY = -0.024 + Math.abs(Math.sin(t * 4.4)) * 0.018;
      p.rootX = Math.sin(t * 2.2) * 0.032 + shiver;
      p.spinePitch = 0.13 + 0.04 * blow;
      p.breathScale = 1 + 0.055 * blow;

      p.headPitch = 0.18 + 0.08 * blow;
      p.headRoll = Math.sin(t * 2.4) * 0.08;

      // Both hands tucked snugly in front of mouth/chest rubbing rapidly in counter-phase
      p.lShoulderX = -1.04 - 0.16 * blow + rubOsc * 0.09;
      p.lShoulderY = 0.42;
      p.lShoulderZ = 0.24;
      p.lElbowX = -1.32 - 0.10 * blow - rubOsc * 0.12;
      p.lElbowZ = 0.46;
      p.lHandPitch = 0.18 + rubOsc * 0.22;

      p.rShoulderX = -1.04 - 0.16 * blow - rubOsc * 0.09;
      p.rShoulderY = -0.42;
      p.rShoulderZ = -0.24;
      p.rElbowX = -1.32 - 0.10 * blow + rubOsc * 0.12;
      p.rElbowZ = -0.46;
      p.rHandPitch = 0.18 - rubOsc * 0.22;

      p.lKneeX = 0.14 + Math.max(0, Math.sin(t * 4.4)) * 0.06;
      p.rKneeX = 0.14 + Math.max(0, -Math.sin(t * 4.4)) * 0.06;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.blushAmount = 0.34;
      p.scarfWindBoost = 0.32;
      p.eyeLookY = -0.22 * blow;
      p.browTilt = -0.22;
      p.expression = 'curious';
      break;
    }

    case 'umbrella_rain': {
      // Right hand holds upright umbrella steady; left palm extends outward feeling raindrops!
      applySoftBreathBase(p, t, 0.45);
      const skyCheck = Math.sin(t * 1.45);
      const rainTest = Math.sin(t * 3.2) * 0.08;

      p.rootYaw = 0.16;
      p.spinePitch = 0.06;
      p.spineRoll = -0.05;

      p.headPitch = -0.14 + skyCheck * 0.06;
      p.headYaw = 0.22 + skyCheck * 0.12;
      p.headRoll = -0.08;

      // Right arm gripping vertical umbrella shaft firmly above shoulder
      p.rShoulderX = -1.06;
      p.rShoulderY = -0.18;
      p.rShoulderZ = 0.34;
      p.rElbowX = -1.32;
      p.rElbowZ = -0.10;
      p.rHandPitch = 0.22;

      // Left arm extended gracefully out past canopy palm-up catching drops
      p.lShoulderX = -0.68 + rainTest;
      p.lShoulderZ = -0.78 - rainTest * 0.5;
      p.lElbowX = -0.42;
      p.lHandPitch = -0.36 + rainTest * 1.2;
      p.lHandRoll = 0.42;

      p.lKneeX = 0.08;
      p.rKneeX = 0.05;
      p.lHipX = -0.05;
      p.rHipX = -0.03;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.scarfWindBoost = 0.52;
      p.eyeLookX = 0.32;
      p.eyeLookY = 0.48;
      p.browTilt = -0.12;
      p.expression = 'curious';
      break;
    }

    case 'shield_sun': {
      // Crisp visor hand across forehead shielding bright sun, scanning horizon smoothly
      const env = bell(phase, 0.16, 0.84);
      const scan = Math.sin(clamp((phase - 0.16) / 0.68, 0, 1) * Math.PI * 1.6) * env;

      p.rootYaw = scan * 0.26;
      p.spinePitch = -0.06 * env;
      p.spineYaw = scan * 0.16;

      p.headPitch = -0.08 * env;
      p.headYaw = scan * 0.34;
      p.headRoll = -0.08 * env;

      // Right forearm forms crisp sun-visor above brow
      p.rShoulderX = lerp(0.08, -1.44, env);
      p.rShoulderY = lerp(-0.14, -0.28, env);
      p.rShoulderZ = lerp(0.20, 0.48, env);
      p.rElbowX = lerp(-0.44, -1.46, env);
      p.rElbowZ = lerp(-0.04, -0.32, env);
      p.rHandPitch = -0.34 * env;

      // Left arm casual akimbo
      p.lShoulderX = lerp(0.08, 0.10, env);
      p.lShoulderZ = lerp(-0.20, -0.56, env);
      p.lElbowX = lerp(-0.44, -0.96, env);

      p.lKneeX = 0.06;
      p.rKneeX = 0.10 * env;
      p.rHipX = -0.06 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.scarfWindBoost = 0.38 * env;
      p.sparkleWeight = 0.26 * env;
      p.eyeLookX = clamp(scan * 0.72, -1, 1);
      p.eyeLookY = 0.18 * env;
      p.browTilt = 0.34 * env;
      p.expression = 'cool';
      break;
    }

    case 'check_phone': {
      // Relaxed streetwear scroll: left hand cradles smartphone, right thumb swipes up, amused chuckle!
      applySoftBreathBase(p, t, 0.35);
      const swipeCycle = (t * 1.25) % 1;
      const swipe = pulse(swipeCycle, 0.18, 0.38, 0.62);
      const chuckle = pulse((t * 0.42) % 1, 0.55, 0.70, 0.88);

      p.rootYaw = 0.12;
      p.spinePitch = 0.12 + chuckle * 0.04;
      p.spineYaw = 0.08;

      p.headPitch = 0.32 + chuckle * 0.06;
      p.headYaw = 0.14;
      p.headRoll = -0.08 + Math.sin(t * 1.9) * 0.04;

      // Left hand holds imaginary smartphone vertically at chest level
      p.lShoulderX = -0.80;
      p.lShoulderY = 0.34;
      p.lShoulderZ = 0.16;
      p.lElbowX = -1.22;
      p.lElbowZ = 0.38;
      p.lHandPitch = -0.28;

      // Right hand hovers & swipes smoothly upward across screen
      p.rShoulderX = -0.76 - swipe * 0.10;
      p.rShoulderY = -0.26;
      p.rShoulderZ = -0.14;
      p.rElbowX = -1.14 - swipe * 0.16;
      p.rElbowZ = -0.26;
      p.rHandPitch = -0.18 - swipe * 0.36;

      p.lKneeX = 0.04;
      p.rKneeX = 0.12;
      p.rHipX = -0.07;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.eyeLookX = 0.18;
      p.eyeLookY = -0.72;
      p.browTilt = chuckle > 0.2 ? -0.15 : 0.14;
      p.expression = chuckle > 0.3 ? 'smirk' : 'focused';
      break;
    }

    case 'write_notebook': {
      // Left hand holds floating notebook open; right hand scribbles crisp notes, glancing up occasionally
      applySoftBreathBase(p, t, 0.3);
      const scribbleX = Math.sin(t * 12.5) * 0.07;
      const scribbleY = Math.cos(t * 9.2) * 0.06;
      const lookUp = pulse((t * 0.35) % 1, 0.68, 0.80, 0.94);

      p.rootYaw = 0.14;
      p.spinePitch = 0.10 * (1 - lookUp * 0.5);
      p.spineYaw = 0.10;

      p.headPitch = lerp(0.28, -0.04, lookUp);
      p.headYaw = lerp(0.16, -0.04, lookUp);
      p.headRoll = -0.08 + lookUp * 0.12;

      // Left arm steady supporting notebook
      p.lShoulderX = -0.74;
      p.lShoulderY = 0.38;
      p.lShoulderZ = 0.20;
      p.lElbowX = -1.16;
      p.lElbowZ = 0.44;
      p.lHandPitch = -0.24;

      // Right arm writing swiftly across page
      p.rShoulderX = -0.80 + scribbleY;
      p.rShoulderY = -0.28 + scribbleX;
      p.rShoulderZ = -0.12 + scribbleX * 0.8;
      p.rElbowX = -1.12 - scribbleY * 1.2;
      p.rElbowZ = -0.26;
      p.rHandPitch = 0.18 + scribbleY * 2.2;
      p.rHandRoll = scribbleX * 2.4;

      p.lKneeX = 0.06;
      p.rKneeX = 0.08;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.holoLaptopWeight = 0.22;
      p.eyeLookY = lerp(-0.62, 0.08, lookUp);
      p.eyeLookX = lerp(0.15, 0, lookUp);
      p.expression = 'focused';
      break;
    }

    case 'brush_dust': {
      // Confident hero dust-off: right hand brushes left shoulder twice -> left hand brushes right shoulder twice -> smug chin lift
      const brushL = bell(clamp((phase - 0.06) / 0.40, 0, 1), 0.18, 0.82);
      const brushR = bell(clamp((phase - 0.44) / 0.40, 0, 1), 0.18, 0.82);
      const finish = pulse(phase, 0.78, 0.90, 1.0);
      const flickL = Math.sin(clamp((phase - 0.10) / 0.34, 0, 1) * Math.PI * 4) * brushL;
      const flickR = Math.sin(clamp((phase - 0.48) / 0.34, 0, 1) * Math.PI * 4) * brushR;

      p.rootYaw = -0.16 * brushL + 0.16 * brushR - 0.14 * finish;
      p.spinePitch = 0.04 * (brushL + brushR) - 0.09 * finish;
      p.spineYaw = -0.12 * brushL + 0.12 * brushR;

      p.headYaw = 0.24 * brushL - 0.24 * brushR + 0.12 * finish;
      p.headPitch = 0.16 * (brushL + brushR) - 0.10 * finish;
      p.headRoll = -0.08 * finish;

      // Right hand reaches across to brush left shoulder
      p.rShoulderX = lerp(0.08, -1.06 + flickL * 0.14, brushL);
      p.rShoulderZ = lerp(0.20, -0.44, brushL) + 0.28 * finish;
      p.rElbowX = lerp(-0.44, -1.26 - flickL * 0.18, brushL);
      p.rElbowZ = -0.34 * brushL;
      p.rHandPitch = flickL * 0.38;

      // Left hand reaches across to brush right shoulder
      p.lShoulderX = lerp(0.08, -1.06 + flickR * 0.14, brushR);
      p.lShoulderZ = lerp(-0.20, 0.44, brushR) - 0.28 * finish;
      p.lElbowX = lerp(-0.44, -1.26 - flickR * 0.18, brushR);
      p.lElbowZ = 0.34 * brushR;
      p.lHandPitch = flickR * 0.38;

      p.lKneeX = 0.06;
      p.rKneeX = 0.06;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.scarfWindBoost = clamp(0.25 * (brushL + brushR) + 0.55 * finish, 0, 1);
      p.sparkleWeight = 0.65 * finish;
      p.browTilt = 0.28 * finish;
      p.expression = 'cool';
      break;
    }

    case 'deep_breath_zen': {
      // Mindful tai-chi breath: slow float upward on inhale (0..0.48) -> serene float hold -> grounding exhale palms down (0.56..1.0)
      const inhale = smoothstep(0.04, 0.46, phase) * (1 - smoothstep(0.56, 0.96, phase));
      const riseCurve = Math.sin(clamp(phase, 0, 1) * Math.PI);
      const exhalePress = pulse(phase, 0.54, 0.76, 0.96);

      p.rootY = 0.036 * inhale - 0.042 * exhalePress;
      p.spinePitch = -0.07 * inhale + 0.05 * exhalePress;
      p.breathScale = 1 + 0.075 * inhale - 0.025 * exhalePress;

      p.headPitch = -0.10 * inhale + 0.08 * exhalePress;
      p.headRoll = Math.sin(phase * Math.PI * 2) * 0.04;

      // Both arms float up gracefully palm-up on inhale, then press serenely downward on exhale
      p.lShoulderX = lerp(0.08, -1.08, inhale) + lerp(0, -0.42, exhalePress);
      p.lShoulderZ = lerp(-0.20, -0.52, riseCurve);
      p.lElbowX = lerp(-0.44, -0.68, inhale) - 0.24 * exhalePress;
      p.lHandPitch = -0.32 * inhale + 0.42 * exhalePress;

      p.rShoulderX = lerp(0.08, -1.08, inhale) + lerp(0, -0.42, exhalePress);
      p.rShoulderZ = lerp(0.20, 0.52, riseCurve);
      p.rElbowX = lerp(-0.44, -0.68, inhale) - 0.24 * exhalePress;
      p.rHandPitch = -0.32 * inhale + 0.42 * exhalePress;

      p.lKneeX = 0.04 + 0.22 * exhalePress;
      p.rKneeX = 0.04 + 0.22 * exhalePress;
      p.lHipX = -p.lKneeX * 0.52;
      p.rHipX = -p.rKneeX * 0.52;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, 0, 0.14 * inhale);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, 0, 0.14 * inhale);

      p.sparkleWeight = 0.45 * inhale;
      p.eyeLookY = 0.16 * inhale - 0.24 * exhalePress;
      p.browTilt = -0.22 * riseCurve;
      p.expression = 'poetic';
      break;
    }

    // =========================================================================
    // CATEGORY B: PLAYFUL TALENT & DANCE (12)
    // =========================================================================

    case 'moonwalk_slide': {
      // Iconic side-angled MJ moonwalk glide with alternating heel-pop & smooth hip/head slide!
      const cyc = t * 4.4;
      const step = Math.sin(cyc);
      const lPop = Math.max(0, step);
      const rPop = Math.max(0, -step);
      const headSlide = Math.sin(cyc * 2);

      p.rootYaw = -0.54;
      p.rootX = Math.sin(cyc * 0.5) * 0.065;
      p.rootZ = headSlide * 0.032;
      p.rootY = -0.025 + Math.abs(step) * 0.024;
      p.pelvisRoll = step * 0.085;

      p.spinePitch = 0.08 - headSlide * 0.035;
      p.spineYaw = 0.24;
      p.spineRoll = -step * 0.065;

      p.headYaw = 0.34;
      p.headPitch = -0.04 + headSlide * 0.07;
      p.headRoll = -0.10;

      // Right hand smoothly near hat/brow brim; left arm swings sleekly with stride
      p.rShoulderX = -1.26;
      p.rShoulderZ = 0.52;
      p.rElbowX = -1.36;
      p.rHandPitch = -0.22;

      p.lShoulderX = 0.16 - step * 0.34;
      p.lShoulderZ = -0.34 - Math.abs(step) * 0.12;
      p.lElbowX = -0.58 - lPop * 0.22;
      p.lHandRoll = step * 0.26;

      // Signature alternating heel-pop vs flat back-slide leg mechanics!
      p.lHipX = -0.26 * lPop + 0.28 * rPop;
      p.lKneeX = 0.54 * lPop + 0.06 * rPop;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, 0, 0.36 * lPop);

      p.rHipX = -0.26 * rPop + 0.28 * lPop;
      p.rKneeX = 0.54 * rPop + 0.06 * lPop;
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, 0, 0.36 * rPop);

      p.sunglassesWeight = 0.55;
      p.scarfWindBoost = 0.58;
      p.sparkleWeight = 0.35;
      p.eyeLookX = -0.25;
      p.browTilt = 0.28;
      p.expression = 'cool';
      break;
    }

    case 'hiphop_groove': {
      // Street dance down-rock bounce with crisp chest/shoulder pops & alternating arm flow
      const beat = t * 5.8;
      const bounce = Math.abs(Math.sin(beat));
      const downHit = 1 - bounce;
      const side = Math.sin(beat * 0.5);
      const pop = Math.sin(beat);

      p.rootY = -0.085 * downHit + 0.025 * bounce;
      p.rootX = side * 0.095;
      p.rootYaw = side * 0.24;
      p.pelvisRoll = -side * 0.11;

      p.spinePitch = 0.12 * downHit + 0.04;
      p.spineRoll = side * 0.14;
      p.spineYaw = -side * 0.18;

      p.headPitch = 0.12 * downHit - 0.04;
      p.headRoll = -side * 0.14;
      p.headYaw = side * 0.14;

      // Crisp alternating cross-open arm groove
      p.lShoulderZ = -0.58 - Math.max(0, side) * 0.52 + Math.max(0, -side) * 0.42;
      p.lShoulderX = -0.56 - pop * 0.26;
      p.lElbowX = -0.96 - downHit * 0.28;
      p.lHandRoll = side * 0.35;

      p.rShoulderZ = 0.58 + Math.max(0, -side) * 0.52 - Math.max(0, side) * 0.42;
      p.rShoulderX = -0.56 + pop * 0.26;
      p.rElbowX = -0.96 - downHit * 0.28;
      p.rHandRoll = -side * 0.35;

      p.lHipZ = -0.12;
      p.rHipZ = 0.12;
      p.lKneeX = 0.34 * downHit + Math.max(0, side) * 0.16;
      p.rKneeX = 0.34 * downHit + Math.max(0, -side) * 0.16;
      p.lHipX = -p.lKneeX * 0.54;
      p.rHipX = -p.rKneeX * 0.54;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.scarfWindBoost = 0.62;
      p.sparkleWeight = 0.32 + downHit * 0.25;
      p.browTilt = 0.24;
      p.expression = 'cool';
      break;
    }

    case 'air_guitar': {
      // High-energy rock-star power stance, fretboard shredding, rapid right-hand strumming & headbang!
      const riff = t * 7.2;
      const strum = Math.sin(riff * 2.2);
      const headbang = Math.sin(riff);
      const sway = Math.sin(t * 2.4);

      p.rootY = -0.065 + Math.abs(headbang) * 0.032;
      p.rootX = sway * 0.075;
      p.rootYaw = 0.34 + sway * 0.12;
      p.pelvisRoll = -0.08 + sway * 0.06;

      p.spinePitch = -0.09 + headbang * 0.08;
      p.spineYaw = -0.16;
      p.spineRoll = 0.10 + sway * 0.08;

      p.headPitch = -0.06 + headbang * 0.22;
      p.headYaw = -0.22;
      p.headRoll = 0.12 + sway * 0.08;

      // Left arm extended holding imaginary guitar neck & sliding frets
      p.lShoulderX = -0.84 + Math.sin(t * 4.5) * 0.10;
      p.lShoulderZ = -0.62;
      p.lElbowX = -0.86;
      p.lHandRoll = 0.52;

      // Right arm aggressively strumming power chords across waist
      p.rShoulderX = -0.58 + strum * 0.16;
      p.rShoulderZ = -0.14;
      p.rElbowX = -1.04 + strum * 0.34;
      p.rHandPitch = strum * 0.48;

      // Wide rock-n-roll stance
      p.lHipZ = -0.19;
      p.rHipZ = 0.19;
      p.lKneeX = 0.28 + Math.max(0, -sway) * 0.14;
      p.rKneeX = 0.28 + Math.max(0, sway) * 0.14;
      p.lHipX = -p.lKneeX * 0.52;
      p.rHipX = -p.rKneeX * 0.52;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.emberWeight = 0.55;
      p.sparkleWeight = 0.62;
      p.scarfWindBoost = 0.82;
      p.browTilt = 0.36;
      p.expression = 'proud';
      break;
    }

    case 'dj_scratch': {
      // Left hand holds headphones to left ear; right hand drops syncopated vinyl scratch bursts!
      const beat = t * 5.6;
      const nod = Math.sin(beat);
      const scratchBurst = Math.sin(t * 16.5) * (Math.sin(t * 2.8) > -0.2 ? 1 : 0.25);

      p.rootY = -0.04 + Math.abs(nod) * 0.025;
      p.rootX = Math.sin(beat * 0.5) * 0.048;
      p.rootYaw = -0.16;
      p.spinePitch = 0.14 + Math.max(0, nod) * 0.05;
      p.spineRoll = 0.09;

      p.headPitch = 0.12 + nod * 0.14;
      p.headRoll = 0.18;
      p.headYaw = 0.14;

      // Left hand cupping imaginary DJ headset onto left ear
      p.lShoulderX = -1.14;
      p.lShoulderZ = -0.84;
      p.lElbowX = -1.48;
      p.lElbowZ = 0.24;

      // Right hand hovering over turntable deck scratching rapidly
      p.rShoulderX = -0.84 + scratchBurst * 0.12;
      p.rShoulderY = -0.22 + scratchBurst * 0.24;
      p.rShoulderZ = 0.16;
      p.rElbowX = -0.92 - scratchBurst * 0.18;
      p.rHandPitch = 0.22;
      p.rHandRoll = scratchBurst * 0.44;

      p.lHipZ = -0.12;
      p.rHipZ = 0.12;
      p.lKneeX = 0.20 + Math.max(0, nod) * 0.10;
      p.rKneeX = 0.20 + Math.max(0, nod) * 0.10;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sunglassesWeight = 0.65;
      p.holoLaptopWeight = 0.38;
      p.sparkleWeight = 0.45;
      p.scarfWindBoost = 0.48;
      p.browTilt = 0.26;
      p.expression = 'cool';
      break;
    }

    case 'kungfu_stance': {
      // Martial arts gather (0..0.24) -> explosive low bow-stance guard strike (0.24..0.82) -> crisp recovery
      const gather = pulse(phase, 0.02, 0.14, 0.28);
      const strikeU = clamp((phase - 0.18) / 0.20, 0, 1);
      const strike = easeOutBack(strikeU, 1.15) * (1 - smoothstep(0.80, 1.0, phase));
      const hold = clamp(strike, 0, 1.12);

      p.rootY = -0.04 * gather - 0.135 * hold;
      p.rootZ = 0.08 * hold;
      p.rootYaw = -0.44 * hold;
      p.spinePitch = 0.08 * hold;
      p.spineYaw = 0.22 * hold;

      p.headYaw = 0.24 * hold;
      p.headPitch = -0.04 * hold;
      p.headRoll = -0.06 * hold;

      // Right palm thrusts sharp forward; left hand guards high near solar plexus
      p.rShoulderX = lerp(0.08, -1.24, hold) + 0.25 * gather;
      p.rShoulderZ = lerp(0.20, 0.18, hold);
      p.rElbowX = lerp(-0.44, -0.26, hold) - 0.85 * gather;
      p.rHandPitch = -0.48 * hold;

      p.lShoulderX = lerp(0.08, -0.96, hold);
      p.lShoulderZ = lerp(-0.20, 0.26, hold);
      p.lElbowX = lerp(-0.44, -1.26, hold);
      p.lElbowZ = 0.34 * hold;
      p.lHandPitch = -0.35 * hold;

      // Wide grounded martial arts bow stance
      p.lHipZ = -0.20 * hold;
      p.rHipZ = 0.20 * hold;
      p.rHipX = -0.46 * hold;
      p.rKneeX = 0.64 * hold;
      p.lHipX = 0.18 * hold;
      p.lKneeX = 0.32 * hold;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.emberWeight = 0.42 * hold;
      p.scarfWindBoost = 0.72 * hold;
      p.browTilt = 0.48 * hold;
      p.expression = 'focused';
      break;
    }

    case 'boxing_shadow': {
      // Rhythmic bob-and-weave footwork + crisp 1-2 jab-cross shadowboxing!
      const cyc = (t * 0.92) % 1;
      const jab = pulse(cyc, 0.10, 0.20, 0.34);
      const cross = pulse(cyc, 0.34, 0.46, 0.62);
      const weave = Math.sin(cyc * TAU);
      const bounce = Math.abs(Math.sin(t * 7.2));

      p.rootY = -0.055 + bounce * 0.032 - Math.max(0, -weave) * 0.04;
      p.rootX = weave * 0.075;
      p.rootYaw = -0.36 + cross * 0.32 - jab * 0.12;
      p.spinePitch = 0.14;
      p.spineYaw = cross * 0.38 - jab * 0.22;
      p.spineRoll = weave * 0.10;

      p.headYaw = 0.28 - cross * 0.22;
      p.headPitch = 0.08;
      p.headRoll = -weave * 0.08;

      // High boxing guard snapping out into crisp jab (left) & cross (right)
      p.lShoulderX = lerp(-1.04, -1.48, jab);
      p.lShoulderZ = lerp(0.14, -0.08, jab);
      p.lElbowX = lerp(-1.42, -0.18, jab);
      p.lHandRoll = jab * 0.55;

      p.rShoulderX = lerp(-1.04, -1.50, cross);
      p.rShoulderZ = lerp(-0.14, 0.08, cross);
      p.rElbowX = lerp(-1.42, -0.16, cross);
      p.rHandRoll = -cross * 0.55;

      p.lHipZ = -0.14;
      p.rHipZ = 0.14;
      p.lHipX = -0.22;
      p.lKneeX = 0.36 + bounce * 0.08;
      p.rHipX = 0.08;
      p.rKneeX = 0.28 + bounce * 0.08;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.scarfWindBoost = 0.55 + (jab + cross) * 0.35;
      p.browTilt = 0.44;
      p.expression = 'focused';
      break;
    }

    case 'magic_conjure': {
      // Chunibyo mage! Left hand dramatic half-face veil + right hand draws arcane circle -> explosive cast thrust!
      const castEnv = bell(phase, 0.12, 0.90);
      const circle = bell(clamp((phase - 0.12) / 0.48, 0, 1), 0.16, 0.84);
      const burst = pulse(phase, 0.58, 0.72, 0.92);
      const orbAngle = clamp((phase - 0.12) / 0.48, 0, 1) * TAU * 1.5;

      p.rootY = 0.03 * burst - 0.03 * circle;
      p.rootYaw = -0.28 * castEnv + 0.18 * burst;
      p.spinePitch = -0.10 * castEnv + 0.16 * burst;
      p.spineYaw = 0.16 * burst;
      p.breathScale = 1 + 0.05 * burst;

      p.headPitch = -0.12 * circle - 0.06 * burst;
      p.headYaw = 0.22 * castEnv - 0.14 * burst;
      p.headRoll = -0.14 * castEnv;

      // Iconic anime chunibyo half-face hand pose on left arm
      p.lShoulderX = lerp(0.08, -1.36, castEnv);
      p.lShoulderZ = lerp(-0.20, -0.34, castEnv);
      p.lElbowX = lerp(-0.44, -1.44, castEnv);
      p.lElbowZ = 0.28 * castEnv;

      // Right arm sweeps glowing rune circle then blasts forward!
      p.rShoulderX = lerp(0.08, -1.16 + Math.sin(orbAngle) * 0.28, circle) + lerp(0, -1.44, burst);
      p.rShoulderZ = lerp(0.20, 0.76 + Math.cos(orbAngle) * 0.34, circle) + lerp(0, 0.24, burst);
      p.rElbowX = lerp(-0.44, -0.62, circle) + lerp(0, -0.16, burst);
      p.rHandPitch = -0.45 * burst;

      p.lHipZ = -0.12 * castEnv;
      p.rHipZ = 0.12 * castEnv;
      p.lKneeX = 0.18 * castEnv;
      p.rKneeX = 0.12 * castEnv;
      p.lHipX = -0.10 * castEnv;
      p.rHipX = -0.06 * castEnv;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.emberWeight = clamp(0.65 * circle + 1.0 * burst, 0, 1);
      p.sparkleWeight = clamp(0.55 * circle + 1.0 * burst, 0, 1);
      p.scarfWindBoost = clamp(0.5 * circle + 0.95 * burst, 0, 1);
      p.browTilt = 0.38 * castEnv;
      p.expression = 'proud';
      break;
    }

    case 'finger_gun_wink': {
      // Smooth 3/4 swagger + crisp finger-gun aimed at viewer with double "pew-pew!" recoil!
      const env = bell(phase, 0.15, 0.84);
      const pew1 = pulse(phase, 0.30, 0.38, 0.48);
      const pew2 = pulse(phase, 0.52, 0.60, 0.72);
      const recoil = pew1 + pew2;

      p.rootX = 0.04 * env;
      p.rootYaw = 0.26 * env;
      p.pelvisRoll = -0.07 * env;
      p.spinePitch = -0.05 * env;
      p.spineRoll = 0.06 * env;

      p.headYaw = -0.22 * env;
      p.headRoll = -0.16 * env - 0.05 * recoil;
      p.headPitch = -0.05 * env - 0.08 * recoil;

      // Right arm shoots straight forward aiming finger-gun + snappy recoil kick
      p.rShoulderX = lerp(0.08, -1.28 - 0.16 * recoil, env);
      p.rShoulderZ = lerp(0.20, 0.22, env);
      p.rElbowX = lerp(-0.44, -0.22 - 0.18 * recoil, env);
      p.rHandPitch = -0.44 * recoil;

      // Left hand cool on hip
      p.lShoulderZ = lerp(-0.20, -0.64, env);
      p.lShoulderX = lerp(0.08, 0.12, env);
      p.lElbowX = lerp(-0.44, -1.04, env);

      p.lKneeX = 0.04;
      p.rKneeX = 0.14 * env;
      p.rHipX = -0.08 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = clamp(0.28 * env + 0.72 * recoil, 0, 1);
      p.scarfWindBoost = 0.35 * env;
      p.eyeLookX = 0.22 * env;
      p.browTilt = 0.32 * env;
      p.expression = 'smirk';
      break;
    }

    case 'dab_pose': {
      // Snappy wind-up (0..0.16) -> crisp iconic Dab freeze (0.16..0.78) -> cool release
      const wind = pulse(phase, 0.0, 0.08, 0.16);
      const snapIn = easeOutBack(clamp((phase - 0.12) / 0.16, 0, 1), 1.35);
      const dab = clamp(snapIn, 0, 1.15) * (1 - smoothstep(0.76, 0.98, phase));

      p.rootY = -0.04 * wind - 0.07 * dab;
      p.rootYaw = 0.16 * wind - 0.26 * dab;
      p.spinePitch = 0.14 * dab;
      p.spineRoll = 0.14 * dab;

      // Head tucks stylishly into bent left elbow crease
      p.headPitch = 0.34 * dab;
      p.headYaw = 0.44 * dab;
      p.headRoll = 0.16 * dab;

      // Left arm bends sharply across face; right arm extends high diagonally skyward!
      p.lShoulderX = lerp(0.08, -1.24, dab);
      p.lShoulderZ = lerp(-0.20, 0.36, dab);
      p.lElbowX = lerp(-0.44, -1.42, dab);
      p.lElbowZ = 0.36 * dab;

      p.rShoulderZ = lerp(0.20, 2.02, dab);
      p.rShoulderX = lerp(0.08, -0.32, dab);
      p.rElbowX = lerp(-0.44, -0.10, dab);
      p.rHandPitch = -0.18 * dab;

      p.lHipZ = -0.12 * dab;
      p.rHipZ = 0.12 * dab;
      p.lKneeX = 0.24 * dab + 0.16 * wind;
      p.rKneeX = 0.24 * dab + 0.16 * wind;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sunglassesWeight = clamp(0.85 * dab, 0, 1);
      p.sparkleWeight = clamp(0.85 * dab, 0, 1);
      p.scarfWindBoost = clamp(0.78 * dab, 0, 1);
      p.expression = 'cool';
      break;
    }

    case 'ballet_twirl': {
      // Delicate plié prep -> en-pointe 360° passé pirouette with curved overhead arms -> graceful curtsy finish!
      const plie = pulse(phase, 0.0, 0.08, 0.18);
      const spinU = clamp((phase - 0.14) / 0.66, 0, 1);
      const spinEased = easeInOutCubic(spinU);
      const spinEnv = bell(spinU, 0.16, 0.84);
      const finish = pulse(phase, 0.78, 0.90, 1.0);

      p.rootYaw = spinEased * TAU;
      p.rootY = -0.065 * plie + 0.085 * spinEnv - 0.045 * finish;
      p.spinePitch = -0.06 * spinEnv + 0.12 * finish;
      p.spineRoll = 0.06 * finish;

      p.headPitch = -0.08 * spinEnv + 0.06 * finish;
      p.headRoll = 0.14 * finish;

      // Arms gracefully curved in 5th position overhead during twirl -> open flourish on landing
      p.lShoulderZ = lerp(-0.20, -2.16, spinEnv) - 1.12 * finish;
      p.lShoulderX = lerp(0.08, -0.34, spinEnv);
      p.lElbowX = lerp(-0.44, -0.74, spinEnv) - 0.12 * finish;

      p.rShoulderZ = lerp(0.20, 2.16, spinEnv) + 1.12 * finish;
      p.rShoulderX = lerp(0.08, -0.34, spinEnv);
      p.rElbowX = lerp(-0.44, -0.74, spinEnv) - 0.12 * finish;

      // En-pointe left standing leg + delicate right passé bend!
      p.lKneeX = 0.36 * plie + 0.02 * spinEnv + 0.24 * finish;
      p.lHipX = -0.18 * plie - 0.12 * finish;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, 0, 0.28 * spinEnv);

      p.rHipX = -0.18 * plie - 0.56 * spinEnv + 0.18 * finish;
      p.rHipZ = 0.26 * spinEnv;
      p.rKneeX = 0.36 * plie + 1.02 * spinEnv + 0.28 * finish;
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, spinEnv, 0.42 * spinEnv);

      p.sparkleWeight = clamp(0.35 + 0.65 * spinEnv + 0.45 * finish, 0, 1);
      p.scarfWindBoost = clamp(0.25 + 0.72 * spinEnv, 0, 1);
      p.expression = 'poetic';
      break;
    }

    case 'drum_roll': {
      // Suspenseful rapid snare drum roll escalating into joyful cymbal-crash flourish!
      const cyc = (t * 0.65) % 1;
      const rolling = cyc < 0.78 ? 1 : 0;
      const crash = pulse(cyc, 0.74, 0.86, 0.98);
      const speed = 22.0;
      const strike = Math.sin(t * speed) * rolling;

      p.rootY = -0.028 * rolling + 0.055 * crash;
      p.spinePitch = 0.14 * rolling - 0.10 * crash;
      p.spineRoll = Math.sin(t * 6.5) * 0.05 * rolling;

      p.headPitch = 0.16 * rolling - 0.14 * crash;
      p.headRoll = Math.sin(t * 7.2) * 0.07 * rolling;

      // Rapid alternating stick strikes -> dramatic double overhead crash!
      p.lShoulderX = lerp(-0.84 + strike * 0.08, -1.24, crash);
      p.lShoulderZ = lerp(-0.24, -1.68, crash);
      p.lElbowX = lerp(-1.08 - strike * 0.26, -0.34, crash);
      p.lHandPitch = strike * 0.45 * rolling - 0.35 * crash;

      p.rShoulderX = lerp(-0.84 - strike * 0.08, -1.24, crash);
      p.rShoulderZ = lerp(0.24, 1.68, crash);
      p.rElbowX = lerp(-1.08 + strike * 0.26, -0.34, crash);
      p.rHandPitch = -strike * 0.45 * rolling - 0.35 * crash;

      p.lKneeX = 0.14 * rolling + 0.08 * Math.abs(Math.sin(t * 8));
      p.rKneeX = 0.14 * rolling + 0.08 * Math.abs(Math.cos(t * 8));
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = clamp(0.2 + 0.8 * crash, 0, 1);
      p.scarfWindBoost = clamp(0.3 + 0.55 * crash, 0, 1);
      p.expression = 'happy';
      break;
    }

    case 'superhero_landing': {
      // Aerial drop (0..0.18) -> badass 3-point impact kneel (0.18..0.64) -> slow heroic head-up rise (0.64..1.0)!
      const drop = pulse(phase, 0.0, 0.08, 0.18);
      const kneel = smoothstep(0.12, 0.22, phase) * (1 - smoothstep(0.60, 0.90, phase));
      const impact = pulse(phase, 0.16, 0.24, 0.38);
      const headReveal = smoothstep(0.38, 0.62, phase) * (1 - smoothstep(0.84, 1.0, phase));

      p.rootY = 0.36 * drop - 0.26 * kneel - 0.04 * impact;
      p.rootZ = 0.08 * kneel;
      p.rootYaw = -0.26 * kneel;
      p.spinePitch = 0.52 * kneel - 0.08 * drop;
      p.spineYaw = 0.20 * kneel;

      // Head stays dramatically bowed on impact, then lifts smoothly to stare down the camera!
      p.headPitch = 0.22 * kneel - 0.44 * headReveal;
      p.headYaw = 0.24 * kneel;
      p.headRoll = -0.08 * headReveal;

      // Right fist plants firmly toward ground; left arm sweeps back heroically!
      p.rShoulderX = lerp(0.08, -1.24, kneel) - 0.6 * drop;
      p.rShoulderZ = lerp(0.20, 0.12, kneel) + 0.8 * drop;
      p.rElbowX = lerp(-0.44, -0.18, kneel);

      p.lShoulderX = lerp(0.08, 0.72, kneel) - 0.5 * drop;
      p.lShoulderZ = lerp(-0.20, -0.78, kneel) - 0.7 * drop;
      p.lElbowX = lerp(-0.44, -0.32, kneel);

      // Iconic asymmetric three-point superhero kneel legs
      p.lHipX = -1.04 * kneel - 0.35 * drop;
      p.lHipZ = -0.16 * kneel;
      p.lKneeX = 1.24 * kneel + 0.55 * drop;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, drop);

      p.rHipX = 0.30 * kneel + 0.15 * drop;
      p.rHipZ = 0.12 * kneel;
      p.rKneeX = 1.12 * kneel + 0.35 * drop;
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, drop);

      p.shieldWeight = clamp(0.68 * impact + 0.24 * kneel, 0, 1);
      p.emberWeight = clamp(0.55 * impact, 0, 1);
      p.sparkleWeight = clamp(0.65 * impact + 0.35 * headReveal, 0, 1);
      p.scarfWindBoost = clamp(0.95 * (drop + impact) + 0.45 * kneel, 0, 1);
      p.browTilt = 0.42 * headReveal;
      p.expression = 'cool';
      break;
    }

    // =========================================================================
    // CATEGORY C: WARM SOCIAL INTERACTIONS (+5)
    // =========================================================================

    case 'heart_hands': {
      // Big adorable overhead/chest-framing heart hands with joyful sway & sparkles!
      const env = bell(phase, 0.18, 0.82);
      const sway = Math.sin(t * 3.2) * env;
      const pulseBeat = Math.abs(Math.sin(t * 5.2)) * 0.03 * env;

      p.rootY = pulseBeat;
      p.rootX = sway * 0.045;
      p.spinePitch = -0.05 * env;
      p.spineRoll = sway * 0.07;

      p.headRoll = 0.16 * env + sway * 0.08;
      p.headPitch = -0.04 * env;

      // Both arms arc gracefully up & curve inward meeting above head/chest as a big heart!
      p.lShoulderZ = lerp(-0.20, -1.92, env);
      p.lShoulderX = lerp(0.08, -0.44, env);
      p.lElbowX = lerp(-0.44, -1.36, env);
      p.lElbowZ = lerp(0.04, 0.52, env);
      p.lHandPitch = 0.32 * env;

      p.rShoulderZ = lerp(0.20, 1.92, env);
      p.rShoulderX = lerp(0.08, -0.44, env);
      p.rElbowX = lerp(-0.44, -1.36, env);
      p.rElbowZ = lerp(-0.04, -0.52, env);
      p.rHandPitch = 0.32 * env;

      p.lKneeX = 0.06 + Math.max(0, sway) * 0.08;
      p.rKneeX = 0.06 + Math.max(0, -sway) * 0.08;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.blushAmount = 0.58 * env;
      p.sparkleWeight = 0.92 * env;
      p.expression = 'happy';
      break;
    }

    case 'high_five': {
      // Energetic little jump + high right-hand slap forward toward viewer!
      const crouch = pulse(phase, 0.0, 0.10, 0.22);
      const leap = pulse(phase, 0.16, 0.44, 0.72);
      const slap = pulse(phase, 0.34, 0.44, 0.58);

      p.rootY = -0.055 * crouch + 0.14 * leap;
      p.rootZ = 0.09 * slap;
      p.rootYaw = -0.18 * leap;
      p.spinePitch = 0.12 * crouch - 0.10 * leap;
      p.spineYaw = 0.16 * slap;

      p.headPitch = -0.12 * leap;
      p.headRoll = -0.10 * leap;

      // Right arm shoots high up-forward with crisp palm slap at peak
      p.rShoulderZ = lerp(0.20, 1.92, leap);
      p.rShoulderX = lerp(0.08, -0.96 - 0.22 * slap, leap);
      p.rElbowX = lerp(-0.44, -0.22, leap);
      p.rHandPitch = -0.46 * leap - 0.24 * slap;

      // Left arm swings out naturally for athletic counterbalance
      p.lShoulderZ = lerp(-0.20, -0.68, leap);
      p.lShoulderX = lerp(0.08, 0.26, leap);
      p.lElbowX = lerp(-0.44, -0.52, leap);

      p.lKneeX = 0.32 * crouch + 0.22 * leap;
      p.rKneeX = 0.32 * crouch + 0.16 * leap;
      p.lHipX = -0.18 * crouch - 0.16 * leap;
      p.rHipX = -0.18 * crouch + 0.10 * leap;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, leap * 0.7);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, leap * 0.7);

      p.sparkleWeight = clamp(0.3 * leap + 0.85 * slap, 0, 1);
      p.scarfWindBoost = clamp(0.65 * leap, 0, 1);
      p.expression = 'happy';
      break;
    }

    case 'thumbs_up': {
      // Confident approval! Right arm pops forward with big thumbs-up + affirming double nod!
      const env = bell(phase, 0.16, 0.84);
      const pop = easeOutBack(clamp((phase - 0.10) / 0.22, 0, 1), 1.35) * (1 - smoothstep(0.78, 1.0, phase));
      const nod = Math.sin(clamp((phase - 0.28) / 0.44, 0, 1) * Math.PI * 2) * 0.12 * env;

      p.rootX = 0.035 * env;
      p.rootYaw = 0.20 * env;
      p.spinePitch = -0.05 * env;
      p.spineRoll = 0.05 * env;

      p.headPitch = -0.04 * env + nod;
      p.headYaw = -0.16 * env;
      p.headRoll = -0.08 * env;

      // Right arm snaps cleanly forward giving big thumbs-up
      p.rShoulderX = lerp(0.08, -1.16, clamp(pop, 0, 1.15));
      p.rShoulderZ = lerp(0.20, 0.28, env);
      p.rElbowX = lerp(-0.44, -0.48, env);
      p.rHandPitch = -0.34 * env;
      p.rHandRoll = -0.26 * env;

      // Left hand confidently on hip
      p.lShoulderZ = lerp(-0.20, -0.62, env);
      p.lShoulderX = lerp(0.08, 0.10, env);
      p.lElbowX = lerp(-0.44, -1.02, env);

      p.lKneeX = 0.05;
      p.rKneeX = 0.10 * env;
      p.rHipX = -0.06 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = 0.68 * env;
      p.browTilt = 0.24 * env;
      p.expression = 'proud';
      break;
    }

    case 'handshake_offer': {
      // Warm courteous step forward, right hand extended at handshake height with polite pump!
      const env = bell(phase, 0.16, 0.84);
      const pump = Math.sin(clamp((phase - 0.30) / 0.46, 0, 1) * Math.PI * 3) * bell(phase, 0.28, 0.78);

      p.rootZ = 0.075 * env;
      p.rootYaw = -0.12 * env;
      p.spinePitch = 0.11 * env;
      p.spineYaw = 0.10 * env;

      p.headPitch = 0.04 * env + pump * 0.05;
      p.headRoll = -0.06 * env;

      // Right arm reaches warmly forward & pumps gently twice
      p.rShoulderX = lerp(0.08, -0.92 + pump * 0.10, env);
      p.rShoulderZ = lerp(0.20, 0.10, env);
      p.rElbowX = lerp(-0.44, -0.42 - pump * 0.14, env);
      p.rHandPitch = -0.14 * env + pump * 0.18;

      // Left arm poised neatly by side
      p.lShoulderX = lerp(0.08, 0.12, env);
      p.lShoulderZ = lerp(-0.20, -0.16, env);
      p.lElbowX = lerp(-0.44, -0.36, env);

      p.rHipX = -0.14 * env;
      p.rKneeX = 0.18 * env;
      p.lHipX = 0.08 * env;
      p.lKneeX = 0.06 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = 0.35 * env;
      p.expression = 'happy';
      break;
    }

    case 'kiss_blow': {
      // Playful tsundere blown kiss: right hand rises to lips -> graceful outward sweep + cute leg pop!
      const env = bell(phase, 0.14, 0.88);
      const toLips = pulse(phase, 0.08, 0.28, 0.48);
      const blowOut = bell(clamp((phase - 0.36) / 0.50, 0, 1), 0.22, 0.78);

      p.rootX = -0.03 * env;
      p.rootYaw = -0.16 * env;
      p.spinePitch = -0.05 * toLips + 0.08 * blowOut;
      p.spineRoll = -0.07 * env;

      p.headRoll = 0.16 * env;
      p.headPitch = -0.04 * toLips + 0.04 * blowOut;
      p.headYaw = 0.12 * env;

      // Right hand touches lips then gracefully sweeps open forward sending kiss!
      p.rShoulderX = lerp(0.08, -1.26, toLips) + lerp(0, -1.14, blowOut);
      p.rShoulderZ = lerp(0.20, -0.12, toLips) + lerp(0, 0.36, blowOut);
      p.rElbowX = lerp(-0.44, -1.46, toLips) + lerp(0, -0.26, blowOut);
      p.rHandPitch = -0.20 * toLips - 0.44 * blowOut;

      // Left hand gracefully posed on hip
      p.lShoulderZ = lerp(-0.20, -0.58, env);
      p.lElbowX = lerp(-0.44, -0.96, env);

      // Cute anime pop of left heel backward
      p.lHipX = 0.22 * blowOut;
      p.lKneeX = 0.56 * blowOut;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, blowOut * 0.75, 0.28 * blowOut);
      p.rKneeX = 0.08 * env;
      p.rHipX = -0.04 * env;
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.blushAmount = clamp(0.84 * env, 0, 1);
      p.sparkleWeight = clamp(0.95 * blowOut, 0, 1);
      p.scarfWindBoost = 0.38 * blowOut;
      p.expression = 'blush';
      break;
    }

    // =========================================================================
    // CATEGORY D: EXAGGERATED EMOTIONS & REACTIONS (+7)
    // =========================================================================

    case 'laugh_hold_belly': {
      // Uncontrollable joyful belly laugh: clutching stomach, shaking shoulders, wiping a laugh tear!
      const shake = Math.sin(t * 14.2);
      const wave = Math.sin(t * 4.8);

      p.rootY = -0.048 + Math.abs(shake) * 0.022;
      p.rootX = wave * 0.042;
      p.spinePitch = 0.24 + shake * 0.085;
      p.spineRoll = wave * 0.09;
      p.breathScale = 1 + shake * 0.048;

      p.headPitch = -0.06 + Math.sin(t * 14.2 - 0.5) * 0.12;
      p.headRoll = wave * 0.14;

      // Left arm hugs stomach snugly; right arm waves loosely / slaps thigh laughing
      p.lShoulderX = -0.68 + shake * 0.06;
      p.lShoulderZ = 0.36;
      p.lElbowX = -1.28;
      p.lElbowZ = 0.46;

      p.rShoulderX = -0.64 - shake * 0.12;
      p.rShoulderZ = 0.38 + Math.abs(wave) * 0.22;
      p.rElbowX = -0.92 + shake * 0.18;
      p.rHandPitch = shake * 0.32;

      p.lHipZ = -0.08;
      p.rHipZ = 0.08;
      p.lKneeX = 0.26 + Math.abs(shake) * 0.08;
      p.rKneeX = 0.26 + Math.abs(shake) * 0.08;
      p.lHipX = -p.lKneeX * 0.52;
      p.rHipX = -p.rKneeX * 0.52;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.blushAmount = 0.42;
      p.sparkleWeight = 0.45;
      p.browTilt = -0.25;
      p.expression = 'happy';
      break;
    }

    case 'startled_jump': {
      // Instant comical startled spring-back hop -> landing relief hand-on-chest exhale!
      const hop = pulse(phase, 0.03, 0.18, 0.42);
      const land = pulse(phase, 0.38, 0.50, 0.66);
      const relief = pulse(phase, 0.56, 0.76, 0.96);

      p.rootY = 0.26 * hop - 0.065 * land;
      p.rootZ = -0.10 * hop - 0.04 * relief;
      p.spinePitch = -0.16 * hop + 0.14 * land + 0.06 * relief;
      p.breathScale = 1 + 0.06 * hop + 0.04 * relief;

      p.headPitch = -0.14 * hop + 0.10 * land;
      p.headRoll = 0.10 * hop - 0.06 * relief;

      // Both arms shoot defensively up & wide during startled hop, then right hand pats chest in relief
      p.lShoulderZ = lerp(-0.20, -1.24, hop);
      p.lShoulderX = lerp(0.08, -0.88, hop);
      p.lElbowX = lerp(-0.44, -1.22, hop);

      p.rShoulderZ = lerp(0.20, 1.24, hop) - 0.38 * relief;
      p.rShoulderX = lerp(0.08, -0.88, hop) - 0.88 * relief;
      p.rElbowX = lerp(-0.44, -1.22, hop) - 0.92 * relief;
      p.rElbowZ = -0.34 * relief;

      p.lHipX = -0.44 * hop - 0.20 * land;
      p.rHipX = -0.38 * hop - 0.20 * land;
      p.lKneeX = 0.72 * hop + 0.38 * land;
      p.rKneeX = 0.64 * hop + 0.38 * land;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, hop);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, hop);

      p.scarfWindBoost = clamp(0.88 * hop, 0, 1);
      p.browTilt = -0.68 * hop - 0.25 * relief;
      p.eyeLookY = 0.25 * hop;
      p.expression = hop > 0.2 ? 'surprised' : 'blush';
      break;
    }

    case 'dizzy_wobble': {
      // Cartoon spiraling off-balance wobble with flailing arms & roving dizzy eyes!
      const orbit = t * 2.9;
      const sx = Math.sin(orbit);
      const cz = Math.cos(orbit);

      p.rootX = sx * 0.095;
      p.rootZ = cz * 0.055;
      p.rootY = -0.025 + Math.sin(orbit * 2) * 0.02;
      p.rootYaw = Math.sin(orbit * 0.7) * 0.24;
      p.pelvisRoll = -sx * 0.14;

      p.spinePitch = 0.06 + cz * 0.14;
      p.spineRoll = sx * 0.18;

      p.headPitch = 0.08 + Math.cos(orbit - 0.5) * 0.16;
      p.headRoll = Math.sin(orbit - 0.5) * 0.26;
      p.headYaw = Math.sin(orbit * 0.85) * 0.22;

      // Arms windmill loosely trying to recover balance
      p.lShoulderZ = -1.04 + Math.sin(t * 4.6) * 0.36;
      p.lShoulderX = -0.34 + Math.cos(t * 4.6) * 0.32;
      p.lElbowX = -0.46 - Math.abs(sx) * 0.24;

      p.rShoulderZ = 1.04 + Math.cos(t * 4.6) * 0.36;
      p.rShoulderX = -0.34 - Math.sin(t * 4.6) * 0.32;
      p.rElbowX = -0.46 - Math.abs(cz) * 0.24;

      p.lHipZ = -0.09;
      p.rHipZ = 0.09;
      p.lKneeX = 0.16 + Math.max(0, sx) * 0.18;
      p.rKneeX = 0.16 + Math.max(0, -sx) * 0.18;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.eyeLookX = clamp(Math.sin(t * 6.5) * 0.85, -1, 1);
      p.eyeLookY = clamp(Math.cos(t * 6.5) * 0.75, -1, 1);
      p.zzzWeight = 0.36;
      p.browTilt = -0.42;
      p.expression = 'surprised';
      break;
    }

    case 'pout_stomp': {
      // Adorable tsundere tantrum: arms stiffly akimbo, right foot stomp -> left foot stomp -> huffy turn away!
      const env = bell(phase, 0.12, 0.88);
      const rLift = pulse(phase, 0.14, 0.24, 0.34);
      const rHit = pulse(phase, 0.30, 0.36, 0.44);
      const lLift = pulse(phase, 0.44, 0.54, 0.64);
      const lHit = pulse(phase, 0.60, 0.66, 0.74);
      const huff = smoothstep(0.62, 0.76, phase) * (1 - smoothstep(0.86, 1.0, phase));

      p.rootY = -0.045 * (rHit + lHit) + 0.02 * (rLift + lLift);
      p.rootYaw = -0.24 * huff;
      p.spinePitch = 0.08 * (rHit + lHit) - 0.05 * huff;
      p.spineRoll = 0.08 * rLift - 0.08 * lLift;

      p.headYaw = -0.34 * env - 0.14 * huff;
      p.headPitch = 0.08 * (rHit + lHit) - 0.06 * huff;
      p.headRoll = 0.12 * env;

      // Stiff puffy akimbo fists on hips
      p.lShoulderZ = lerp(-0.20, -0.68, env);
      p.lShoulderX = lerp(0.08, 0.12, env);
      p.lElbowX = lerp(-0.44, -1.08, env);

      p.rShoulderZ = lerp(0.20, 0.68, env);
      p.rShoulderX = lerp(0.08, 0.12, env);
      p.rElbowX = lerp(-0.44, -1.08, env);

      // Sharp alternating right & left foot stomps!
      p.rHipX = -0.48 * rLift - 0.10 * rHit;
      p.rKneeX = 0.74 * rLift + 0.22 * rHit;
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, rLift);

      p.lHipX = -0.48 * lLift - 0.10 * lHit;
      p.lKneeX = 0.74 * lLift + 0.22 * lHit;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, lLift);

      p.blushAmount = 0.52 * env;
      p.browTilt = 0.72 * env;
      p.eyeLookX = 0.55 * env;
      p.expression = 'tsundere';
      break;
    }

    case 'dramatic_faint': {
      // Theatrical anime swoon: back of hand to forehead -> tragic slow slump -> sneaky peek at camera -> spring up!
      const swoon = pulse(phase, 0.06, 0.26, 0.52);
      const slump = smoothstep(0.22, 0.44, phase) * (1 - smoothstep(0.76, 0.96, phase));
      const peek = pulse(phase, 0.58, 0.70, 0.82);

      p.rootY = -0.22 * slump;
      p.rootX = -0.05 * slump;
      p.rootYaw = -0.22 * slump;
      p.spinePitch = -0.24 * swoon + 0.18 * slump;
      p.spineRoll = -0.22 * slump;

      p.headPitch = -0.26 * swoon + 0.22 * slump - 0.18 * peek;
      p.headRoll = -0.30 * slump;
      p.headYaw = 0.26 * peek;

      // Back of right hand dramatically pressed against forehead!
      const dram = Math.max(swoon, slump);
      p.rShoulderX = lerp(0.08, -1.48, dram);
      p.rShoulderZ = lerp(0.20, 0.42, dram);
      p.rElbowX = lerp(-0.44, -1.38, dram);
      p.rHandPitch = -0.48 * dram;

      // Left arm flung tragically limp outward
      p.lShoulderZ = lerp(-0.20, -1.36, dram);
      p.lShoulderX = lerp(0.08, -0.14, dram);
      p.lElbowX = lerp(-0.44, -0.26, dram);

      p.lHipX = -0.42 * slump;
      p.lKneeX = 0.82 * slump;
      p.rHipX = -0.34 * slump;
      p.rKneeX = 0.76 * slump;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.zzzWeight = 0.48 * slump * (1 - peek);
      p.eyeLookX = 0.45 * peek;
      p.eyeLookY = -0.45 * (1 - peek) + 0.22 * peek;
      p.browTilt = -0.45 * dram;
      p.expression = peek > 0.35 ? 'smirk' : 'sleepy';
      break;
    }

    case 'proud_flex': {
      // Classic confident double-bicep flex with chest puff & admiring glance at bicep!
      const env = bell(phase, 0.16, 0.82);
      const flexPop = easeOutBack(clamp((phase - 0.12) / 0.22, 0, 1), 1.3) * (1 - smoothstep(0.78, 1.0, phase));
      const pump = Math.sin(clamp((phase - 0.26) / 0.48, 0, 1) * Math.PI * 3) * 0.08 * env;
      const admire = pulse(phase, 0.36, 0.56, 0.76);

      p.rootY = 0.02 * env;
      p.spinePitch = -0.11 * env;
      p.breathScale = 1 + 0.072 * env;

      p.headYaw = -0.34 * admire;
      p.headPitch = -0.06 * env + 0.08 * admire;
      p.headRoll = 0.10 * admire;

      // Iconic double bicep flex!
      const f = clamp(flexPop, 0, 1.12);
      p.lShoulderZ = lerp(-0.20, -1.54 - pump, f);
      p.lShoulderX = lerp(0.08, -0.18, f);
      p.lElbowX = lerp(-0.44, -1.44 - pump * 0.8, f);
      p.lElbowZ = 0.28 * f;

      p.rShoulderZ = lerp(0.20, 1.54 + pump, f);
      p.rShoulderX = lerp(0.08, -0.18, f);
      p.rElbowX = lerp(-0.44, -1.44 - pump * 0.8, f);
      p.rElbowZ = -0.28 * f;

      p.lHipZ = -0.13 * env;
      p.rHipZ = 0.13 * env;
      p.lKneeX = 0.08 * env;
      p.rKneeX = 0.08 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = 0.82 * env;
      p.scarfWindBoost = 0.42 * env;
      p.eyeLookX = -0.52 * admire;
      p.browTilt = 0.34 * env;
      p.expression = 'proud';
      break;
    }

    case 'eye_roll_sigh': {
      // Deadpan "oh come on": inhale shoulder lift -> dramatic upper-arc eye roll -> heavy exasperated drop sigh!
      const lift = pulse(phase, 0.06, 0.26, 0.46);
      const drop = bell(clamp((phase - 0.34) / 0.56, 0, 1), 0.22, 0.78);
      const rollU = clamp((phase - 0.14) / 0.52, 0, 1);
      const rolling = bell(rollU, 0.12, 0.88);

      p.rootY = 0.02 * lift - 0.036 * drop;
      p.rootX = -0.03 * drop;
      p.spinePitch = -0.04 * lift + 0.12 * drop;
      p.spineRoll = -0.06 * drop;
      p.breathScale = 1 + 0.045 * lift - 0.045 * drop;

      p.headPitch = -0.10 * lift + 0.12 * drop;
      p.headRoll = 0.16 * rolling - 0.12 * drop;
      p.headYaw = -0.14 * drop;

      // Shoulders rise with inhale then melt helplessly down
      p.lShoulderZ = lerp(-0.20, -0.44, lift) + 0.08 * drop;
      p.lShoulderX = 0.10 + 0.08 * drop;
      p.lElbowX = lerp(-0.44, -0.66, lift) + 0.22 * drop;

      p.rShoulderZ = lerp(0.20, 0.44, lift) - 0.08 * drop;
      p.rShoulderX = 0.10 + 0.08 * drop;
      p.rElbowX = lerp(-0.44, -0.66, lift) + 0.22 * drop;

      p.lKneeX = 0.10 * drop;
      p.rKneeX = 0.10 * drop;
      p.lHipX = -0.05 * drop;
      p.rHipX = -0.05 * drop;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      // Signature dramatic top-arc eye roll!
      p.eyeLookX = clamp(Math.cos(rollU * Math.PI) * 0.85 * rolling, -1, 1);
      p.eyeLookY = clamp(Math.sin(rollU * Math.PI) * 0.92 * rolling - 0.25 * drop, -1, 1);
      p.browTilt = -0.38 * drop;
      p.expression = 'tsundere';
      break;
    }

    // =========================================================================
    // CATEGORY E: ADVANCED WORK / SPEAK / LISTEN (+8)
    // =========================================================================

    case 'whiteboard_draw': {
      // System architect sketching boxes, arrows & flowcharts in mid-air holographic space!
      applySoftBreathBase(p, t, 0.3);
      const drawX = Math.sin(t * 2.8);
      const drawY = Math.sin(t * 5.6) * 0.5 + Math.cos(t * 2.1) * 0.5;
      const strokeSnap = Math.sin(t * 8.4) * 0.06;

      p.rootYaw = 0.24;
      p.rootX = drawX * 0.04;
      p.spineYaw = 0.16 + drawX * 0.08;
      p.spinePitch = 0.04;

      p.headYaw = 0.18 + drawX * 0.16;
      p.headPitch = -0.08 - drawY * 0.12;
      p.headRoll = -0.06;

      // Right arm drawing crisp architectural boxes & arrows up in front
      p.rShoulderX = -1.24 - drawY * 0.28 + strokeSnap;
      p.rShoulderZ = 0.42 + drawX * 0.34;
      p.rElbowX = -0.52 - Math.abs(drawY) * 0.22;
      p.rHandPitch = -0.22 + strokeSnap * 2.2;

      // Left arm poised on hip or holding virtual marker cap
      p.lShoulderZ = -0.54;
      p.lShoulderX = 0.08;
      p.lElbowX = -0.96;

      p.lKneeX = 0.06;
      p.rKneeX = 0.08;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.holoLaptopWeight = 0.56;
      p.sparkleWeight = 0.32;
      p.eyeLookX = clamp(drawX * 0.48, -1, 1);
      p.eyeLookY = clamp(0.18 + drawY * 0.35, -1, 1);
      p.expression = 'focused';
      break;
    }

    case 'debug_scratch_head': {
      // Classic developer bug hunt: squinting at holographic stack trace while scratching back of head!
      applySoftBreathBase(p, t, 0.35);
      const scratch = Math.sin(t * 11.5);
      const scan = Math.sin(t * 2.2);

      p.rootYaw = -0.12;
      p.spinePitch = 0.10;
      p.spineRoll = 0.06;

      p.headPitch = 0.08;
      p.headRoll = -0.18;
      p.headYaw = scan * 0.16;

      // Right hand reaches up behind/beside head scratching rhythmically
      p.rShoulderX = -1.32 + scratch * 0.05;
      p.rShoulderZ = 0.66;
      p.rElbowX = -1.48 - scratch * 0.10;
      p.rElbowZ = -0.18;
      p.rHandPitch = scratch * 0.26;

      // Left hand hovering over holo terminal/logs
      p.lShoulderX = -0.78;
      p.lShoulderZ = -0.14;
      p.lElbowX = -0.96;
      p.lHandPitch = Math.sin(t * 4.5) * 0.14;

      p.lKneeX = 0.08;
      p.rKneeX = 0.12;
      p.rHipX = -0.07;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.holoLaptopWeight = 0.68;
      p.eyeLookX = clamp(scan * 0.65, -1, 1);
      p.eyeLookY = -0.24;
      p.browTilt = -0.46;
      p.expression = 'curious';
      break;
    }

    case 'deploy_launch': {
      // Dramatic 3-2-1 countdown hover -> BIG BUTTON SMASH (0.46) -> triumphant rocket launch cheer!
      const countdown = bell(clamp(phase / 0.44, 0, 1), 0.16, 0.88);
      const tick = Math.sin(clamp(phase / 0.44, 0, 1) * Math.PI * 6) * 0.06 * countdown;
      const smash = pulse(phase, 0.40, 0.48, 0.60);
      const launch = pulse(phase, 0.56, 0.74, 0.96);

      p.rootY = -0.095 * smash + 0.15 * launch;
      p.rootZ = 0.08 * smash;
      p.spinePitch = 0.12 * countdown + 0.26 * smash - 0.14 * launch;
      p.breathScale = 1 + 0.06 * launch;

      p.headPitch = 0.14 * countdown + 0.18 * smash - 0.22 * launch;

      // Right hand hovers counting down -> smashes launch switch -> shoots skyward!
      p.rShoulderX = lerp(0.08, -1.12 + tick, countdown) - 0.84 * smash - 0.42 * launch;
      p.rShoulderZ = lerp(0.20, 0.42, countdown) + 2.15 * launch;
      p.rElbowX = lerp(-0.44, -0.92 - tick * 2, countdown) + 0.18 * smash + 0.22 * launch;
      p.rHandPitch = 0.35 * smash;

      // Left arm braces on console then shoots skyward with right!
      p.lShoulderX = lerp(0.08, -0.78, countdown) - 0.42 * launch;
      p.lShoulderZ = lerp(-0.20, -0.26, countdown) - 2.15 * launch;
      p.lElbowX = lerp(-0.44, -0.88, countdown) + 0.22 * launch;

      p.lKneeX = 0.14 * countdown + 0.42 * smash + 0.14 * launch;
      p.rKneeX = 0.14 * countdown + 0.42 * smash + 0.14 * launch;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, launch * 0.5);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, launch * 0.5);

      p.holoLaptopWeight = clamp(0.65 * countdown + 0.4 * smash, 0, 1);
      p.emberWeight = clamp(0.8 * launch + 0.45 * smash, 0, 1);
      p.sparkleWeight = clamp(0.95 * launch + 0.55 * smash, 0, 1);
      p.scarfWindBoost = clamp(0.85 * launch + 0.4 * smash, 0, 1);
      p.eyeLookY = 0.45 * launch - 0.32 * smash;
      p.expression = launch > 0.25 ? 'happy' : 'proud';
      break;
    }

    case 'chart_rising': {
      // Stonks / KPI rocket! Right hand traces rising zigzag chart from bottom-left to sky-high right + joyous peak hop!
      const riseU = clamp((phase - 0.08) / 0.72, 0, 1);
      const env = bell(phase, 0.12, 0.88);
      const zig = Math.sin(riseU * Math.PI * 5) * 0.10 * bell(riseU, 0.12, 0.88);
      const peak = pulse(phase, 0.68, 0.80, 0.94);

      p.rootY = 0.08 * peak;
      p.rootX = lerp(-0.04, 0.06, riseU) * env;
      p.rootYaw = lerp(0.18, -0.20, riseU) * env;
      p.spinePitch = lerp(0.08, -0.14, riseU) * env;
      p.spineRoll = lerp(-0.06, 0.09, riseU) * env;

      // Eyes & head eagerly track the soaring chart line straight up!
      p.headPitch = lerp(0.14, -0.26, riseU) * env;
      p.headYaw = lerp(0.24, -0.22, riseU) * env;

      p.rShoulderZ = lerp(0.20, lerp(-0.24, 2.08, riseU) + zig, env);
      p.rShoulderX = lerp(0.08, lerp(-0.56, -1.24, riseU) - zig, env);
      p.rElbowX = lerp(-0.44, lerp(-0.92, -0.20, riseU), env);

      p.lShoulderZ = lerp(-0.20, -0.52, env);
      p.lShoulderX = lerp(0.08, -0.42, env);
      p.lElbowX = lerp(-0.44, -0.82, env);

      p.lKneeX = 0.12 * (1 - riseU) * env + 0.12 * peak;
      p.rKneeX = 0.12 * (1 - riseU) * env + 0.12 * peak;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX, peak * 0.4);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX, peak * 0.4);

      p.holoLaptopWeight = 0.45 * env;
      p.sparkleWeight = clamp(0.25 * riseU + 0.85 * peak, 0, 1);
      p.scarfWindBoost = 0.48 * peak;
      p.eyeLookX = lerp(0.35, -0.35, riseU) * env;
      p.eyeLookY = lerp(-0.25, 0.72, riseU) * env;
      p.expression = 'happy';
      break;
    }

    case 'applaud_clap': {
      // Genuine enthusiastic applause! Crisp rhythmic hand claps in front of chest + happy nod bounce!
      const clapBeat = t * 7.6;
      const open = Math.pow(Math.abs(Math.sin(clapBeat)), 0.72); // 0 = hands slap together, 1 = open
      const hit = 1 - open;
      const sway = Math.sin(t * 2.5);

      p.rootY = hit * 0.026;
      p.rootX = sway * 0.036;
      p.spinePitch = 0.05 + hit * 0.025;
      p.spineRoll = sway * 0.06;

      p.headPitch = -0.02 + hit * 0.07;
      p.headRoll = -sway * 0.08;

      // Both hands snap together cleanly at center chest on beat!
      p.lShoulderX = -0.84;
      p.lShoulderY = 0.36;
      p.lShoulderZ = lerp(0.28, -0.14, open);
      p.lElbowX = -1.08;
      p.lElbowZ = lerp(0.46, 0.18, open);
      p.lHandPitch = -0.18;

      p.rShoulderX = -0.84;
      p.rShoulderY = -0.36;
      p.rShoulderZ = lerp(-0.28, 0.14, open);
      p.rElbowX = -1.08;
      p.rElbowZ = lerp(-0.46, -0.18, open);
      p.rHandPitch = -0.18;

      p.lKneeX = 0.08 + open * 0.06;
      p.rKneeX = 0.08 + open * 0.06;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = clamp(0.32 + hit * 0.35, 0, 1);
      p.expression = 'happy';
      break;
    }

    case 'debate_counter': {
      // Charismatic "Objection!" debater: assertive forward lean + crisp alternating point & logical palm sweep!
      const cyc = (t * 0.85) % 1;
      const thrust = pulse(cyc, 0.08, 0.24, 0.48);
      const sweep = pulse(cyc, 0.46, 0.66, 0.90);

      p.rootZ = 0.085;
      p.rootYaw = -0.18 * thrust + 0.16 * sweep;
      p.spinePitch = 0.14 + 0.06 * thrust;
      p.spineYaw = 0.18 * thrust - 0.16 * sweep;

      p.headPitch = -0.04 + 0.06 * thrust;
      p.headYaw = -0.06 * thrust + 0.10 * sweep;
      p.headRoll = -0.08 * thrust + 0.08 * sweep;

      // Right arm shoots sharp Objection!-style point forward
      p.rShoulderX = lerp(-0.52, -1.38, thrust);
      p.rShoulderZ = lerp(0.36, 0.14, thrust);
      p.rElbowX = lerp(-0.88, -0.18, thrust);
      p.rHandPitch = -0.28 * thrust;

      // Left arm sweeps open palm articulating counter-argument
      p.lShoulderX = lerp(-0.48, -0.96, sweep);
      p.lShoulderZ = lerp(-0.32, -0.92, sweep);
      p.lElbowX = lerp(-0.84, -0.34, sweep);
      p.lHandPitch = -0.32 * sweep;

      p.lHipX = -0.14;
      p.lKneeX = 0.22;
      p.rHipX = 0.08;
      p.rKneeX = 0.10;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.scarfWindBoost = clamp(0.42 + thrust * 0.35, 0, 1);
      p.sparkleWeight = 0.45 * thrust;
      p.browTilt = 0.42;
      p.expression = 'proud';
      break;
    }

    case 'story_dramatic': {
      // Animated storyteller! Alternates sweeping "it was THIS big!" wide reveal -> cozy lean-in suspense!
      const cyc = (t * 0.52) % 1;
      const grand = pulse(cyc, 0.04, 0.28, 0.52);
      const suspense = pulse(cyc, 0.50, 0.72, 0.96);
      const sway = Math.sin(t * 2.1);

      p.rootZ = -0.03 * grand + 0.10 * suspense;
      p.rootX = sway * 0.048;
      p.rootYaw = sway * 0.18;
      p.spinePitch = -0.10 * grand + 0.18 * suspense;
      p.spineRoll = sway * 0.08;

      p.headPitch = -0.12 * grand + 0.08 * suspense;
      p.headRoll = -sway * 0.12;
      p.headYaw = sway * 0.18;

      // Wide dramatic painting-the-sky arcs -> close conspiratorial cupped hands!
      p.lShoulderZ = lerp(-0.42, -1.46, grand) + lerp(0, 0.16, suspense);
      p.lShoulderX = lerp(-0.56, -0.94, grand) + lerp(0, -0.34, suspense);
      p.lElbowX = lerp(-0.78, -0.32, grand) - 0.36 * suspense;
      p.lHandPitch = -0.32 * grand;

      p.rShoulderZ = lerp(0.42, 1.46, grand) - lerp(0, 0.16, suspense);
      p.rShoulderX = lerp(-0.56, -0.94, grand) + lerp(0, -0.34, suspense);
      p.rElbowX = lerp(-0.78, -0.32, grand) - 0.36 * suspense;
      p.rHandPitch = -0.32 * grand;

      p.lKneeX = 0.06 + 0.14 * suspense;
      p.rKneeX = 0.06 + 0.14 * suspense;
      p.lHipX = -p.lKneeX * 0.5;
      p.rHipX = -p.rKneeX * 0.5;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.sparkleWeight = clamp(0.48 * grand + 0.18 * suspense, 0, 1);
      p.scarfWindBoost = 0.38 * grand;
      p.eyeLookX = clamp(sway * 0.42, -1, 1);
      p.eyeLookY = 0.24 * grand - 0.10 * suspense;
      p.browTilt = -0.22 * suspense + 0.14 * grand;
      p.expression = suspense > 0.35 ? 'whisper' : 'poetic';
      break;
    }

    case 'pat_head_shy': {
      // Sweet tsundere reaction to getting head-patted: soft involuntary dip into pat, shy sway & rosy blush!
      const env = bell(phase, 0.16, 0.84);
      const patBob = Math.sin(t * 5.6) * 0.035 * env;
      const sway = Math.sin(t * 2.4) * env;

      p.rootY = -0.042 * env + patBob * 0.35;
      p.rootX = sway * 0.036;
      p.rootYaw = -0.14 * env + sway * 0.06;
      p.spinePitch = 0.10 * env;
      p.spineRoll = sway * 0.07;

      p.headPitch = 0.14 * env + patBob * 1.4;
      p.headRoll = 0.20 * env + sway * 0.08;
      p.headYaw = 0.16 * env;

      // Both hands lift shyly near scarf/cheeks in happy flustered fidget
      p.lShoulderZ = lerp(-0.20, 0.16, env);
      p.lShoulderX = lerp(0.08, -0.92 + Math.sin(t * 7.2) * 0.05, env);
      p.lElbowX = lerp(-0.44, -1.28, env);
      p.lElbowZ = 0.32 * env;

      p.rShoulderZ = lerp(0.20, -0.16, env);
      p.rShoulderX = lerp(0.08, -0.92 - Math.sin(t * 7.2) * 0.05, env);
      p.rElbowX = lerp(-0.44, -1.28, env);
      p.rElbowZ = -0.32 * env;

      // Cute slight inward knees
      p.lHipZ = 0.025 * env;
      p.rHipZ = -0.025 * env;
      p.lKneeX = 0.15 * env;
      p.rKneeX = 0.15 * env;
      p.lHipX = -0.08 * env;
      p.rHipX = -0.08 * env;
      p.lAnkleX = groundAnkle(p.lHipX, p.lKneeX);
      p.rAnkleX = groundAnkle(p.rHipX, p.rKneeX);

      p.blushAmount = clamp(0.95 * env, 0, 1);
      p.sparkleWeight = 0.48 * env;
      p.eyeLookX = -0.38 * env;
      p.eyeLookY = 0.28 * env;
      p.browTilt = -0.35 * env;
      p.expression = 'blush';
      break;
    }
  }

  return p;
}
