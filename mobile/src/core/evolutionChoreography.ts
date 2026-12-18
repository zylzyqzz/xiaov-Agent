/**
 * Moss V2.0 — 5-Stage Ground Choreography Engine (192 Distinct Continuous Actions!)
 *
 * Extends our existing 84 Lv.5 actions (`actionChoreography.ts` + `actionChoreographyExtended.ts`)
 * with 108 handcrafted stage-specific continuous actions:
 *   - Lv.1 萌芽小便便 (no limbs, 3-axis jelly Squash & Stretch): 26 actions
 *   - Lv.2 觉醒大便便 (springy ahoge + fang smirk + base halo):  22 actions
 *   - Lv.3 长手脚便便 (stubby chibi arms/legs + flowing scarf):   28 actions
 *   - Lv.4 潮酷小 Baby (2-head streetwear hoodie + chibi moves):  16 actions (+ core humanoid Lv.5 moves)
 *   - Lv.5 酷拽完全体 (16 new phone-life actions + 84 existing): 100 actions
 *   Grand total: 84 + 26 + 22 + 28 + 16 + 16 = 192 distinct continuous actions!
 */

import type { EvolutionStageLevel } from './evolutionTypes';
import {
  ACTION_CATALOG,
  ACTION_META_MAP,
  buildRandomShowcaseCombo,
  buildSpeechCombo,
  createNeutralPose,
  evaluateActionPose,
  normalizeActionId,
  pickNextIdleAction,
  type ArticulatedPose,
  type ContextIntentInput,
  type ExpressionPreset,
  type MossActionId,
} from './actionChoreography';

// ---------------------------------------------------------------------------
// Public Types & Catalog Definitions
// ---------------------------------------------------------------------------

export interface StagePose extends ArticulatedPose {
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  ahogeTilt: number;
  tipWiggle: number;
}

export interface StageActionMeta {
  id: string;
  label: string;
  category: string;
  durationSec: number;
  loop: boolean;
  defaultExpression: ExpressionPreset;
  minStage: EvolutionStageLevel;
  maxStage: EvolutionStageLevel;
}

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

/** Volume-preserving 3-axis jelly squash & stretch helper (scaleX * scaleY * scaleZ === 1). */
function setJellySquash(p: StagePose, sy: number, biasX = 0): void {
  const safeY = clamp(sy, 0.45, 1.55);
  const invRoot = 1 / Math.sqrt(safeY);
  p.scaleY = safeY;
  p.scaleX = invRoot * (1 + biasX);
  p.scaleZ = invRoot / Math.max(0.65, 1 + biasX);
}

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

// ---------------------------------------------------------------------------
// 108 New Stage-Specific Actions (26 Lv.1 + 22 Lv.2 + 28 Lv.3 + 16 Lv.4 + 16 Lv.5)
// ---------------------------------------------------------------------------

const LV1_ACTIONS: readonly StageActionMeta[] = [
  { id: 'lv1_jelly_bounce', label: '果冻弹跳', category: 'idle', durationSec: 3.4, loop: true, defaultExpression: 'happy', minStage: 1, maxStage: 2 },
  { id: 'lv1_wobble_lean', label: '不倒翁摇晃', category: 'idle', durationSec: 3.8, loop: true, defaultExpression: 'smirk', minStage: 1, maxStage: 2 },
  { id: 'lv1_tip_radar', label: '旋涡天线雷达', category: 'listen', durationSec: 3.0, loop: true, defaultExpression: 'curious', minStage: 1, maxStage: 2 },
  { id: 'lv1_nap_bubble', label: '趴地吹泡打盹', category: 'idle', durationSec: 4.4, loop: true, defaultExpression: 'sleepy', minStage: 1, maxStage: 2 },
  { id: 'lv1_peek_shy', label: '缩扁偷瞄', category: 'emotion', durationSec: 2.8, loop: false, defaultExpression: 'blush', minStage: 1, maxStage: 2 },
  { id: 'lv1_nuzzle_ground', label: '贴地蹭蹭撒娇', category: 'social', durationSec: 3.0, loop: false, defaultExpression: 'happy', minStage: 1, maxStage: 2 },
  { id: 'lv1_roll_tumble', label: '侧面打滚翻车', category: 'playful', durationSec: 2.9, loop: false, defaultExpression: 'surprised', minStage: 1, maxStage: 2 },
  { id: 'lv1_happy_wiggle', label: '开心扭屁股', category: 'social', durationSec: 2.8, loop: true, defaultExpression: 'happy', minStage: 1, maxStage: 2 },
  { id: 'lv1_stretch_tall', label: '拉长冰淇淋塔', category: 'idle', durationSec: 3.2, loop: false, defaultExpression: 'proud', minStage: 1, maxStage: 2 },
  { id: 'lv1_headbutt_card', label: '脑袋顶出卡片', category: 'work', durationSec: 2.6, loop: false, defaultExpression: 'focused', minStage: 1, maxStage: 2 },
  { id: 'lv1_squish_pancake', label: '戳扁变软饼', category: 'emotion', durationSec: 2.2, loop: false, defaultExpression: 'surprised', minStage: 1, maxStage: 2 },
  { id: 'lv1_spin_dizzy', label: '小陀螺转晕', category: 'playful', durationSec: 2.6, loop: false, defaultExpression: 'surprised', minStage: 1, maxStage: 2 },
  { id: 'lv1_hop_listen', label: '歪身竖尖倾听', category: 'listen', durationSec: 3.2, loop: true, defaultExpression: 'curious', minStage: 1, maxStage: 2 },
  { id: 'lv1_nod_bouncy', label: '弹跳疯狂点头', category: 'speak', durationSec: 2.4, loop: false, defaultExpression: 'happy', minStage: 1, maxStage: 2 },
  { id: 'lv1_spark_think', label: '冒火花思考', category: 'work', durationSec: 3.4, loop: true, defaultExpression: 'focused', minStage: 1, maxStage: 2 },
  { id: 'lv1_sneeze_pop', label: '憋气大喷嚏', category: 'daily', durationSec: 2.5, loop: false, defaultExpression: 'surprised', minStage: 1, maxStage: 2 },
  { id: 'lv1_proud_puff', label: '鼓圆肚骄傲', category: 'speak', durationSec: 2.8, loop: false, defaultExpression: 'proud', minStage: 1, maxStage: 2 },
  { id: 'lv1_low_battery_melt', label: '低电量融化', category: 'daily', durationSec: 4.5, loop: true, defaultExpression: 'sleepy', minStage: 1, maxStage: 2 },
  { id: 'lv1_cry_shake', label: '委屈抖抖', category: 'emotion', durationSec: 2.8, loop: false, defaultExpression: 'blush', minStage: 1, maxStage: 2 },
  { id: 'lv1_giggle_hop', label: '咯咯笑连跳', category: 'speak', durationSec: 2.8, loop: true, defaultExpression: 'happy', minStage: 1, maxStage: 2 },
  { id: 'lv1_startled_boing', label: '弹簧吓飞', category: 'emotion', durationSec: 2.2, loop: false, defaultExpression: 'surprised', minStage: 1, maxStage: 2 },
  { id: 'lv1_heart_pop', label: '头顶冒爱心', category: 'social', durationSec: 2.8, loop: false, defaultExpression: 'blush', minStage: 1, maxStage: 2 },
  { id: 'lv1_sleepy_sway', label: '犯困点脑袋', category: 'idle', durationSec: 4.2, loop: true, defaultExpression: 'sleepy', minStage: 1, maxStage: 2 },
  { id: 'lv1_curious_orbit', label: '探头绕圈圈', category: 'listen', durationSec: 3.4, loop: false, defaultExpression: 'curious', minStage: 1, maxStage: 2 },
  { id: 'lv1_cheer_firework', label: '连跳放烟花', category: 'playful', durationSec: 2.8, loop: false, defaultExpression: 'happy', minStage: 1, maxStage: 2 },
  { id: 'lv1_rain_leaf', label: '顶小荷叶躲雨', category: 'daily', durationSec: 3.6, loop: true, defaultExpression: 'happy', minStage: 1, maxStage: 2 },
];

const LV2_ACTIONS: readonly StageActionMeta[] = [
  { id: 'lv2_puff_angry', label: '气鼓鼓膨胀', category: 'emotion', durationSec: 2.8, loop: false, defaultExpression: 'tsundere', minStage: 2, maxStage: 2 },
  { id: 'lv2_fang_smirk', label: '露虎牙坏笑', category: 'speak', durationSec: 3.0, loop: true, defaultExpression: 'smirk', minStage: 2, maxStage: 2 },
  { id: 'lv2_ahoge_whip', label: '酷甩头顶呆毛', category: 'social', durationSec: 2.6, loop: false, defaultExpression: 'cool', minStage: 2, maxStage: 2 },
  { id: 'lv2_tongue_tease', label: '歪头吐舌搞怪', category: 'playful', durationSec: 2.6, loop: false, defaultExpression: 'whisper', minStage: 2, maxStage: 2 },
  { id: 'lv2_turbo_spin', label: '高速陀螺干活', category: 'work', durationSec: 2.6, loop: false, defaultExpression: 'focused', minStage: 2, maxStage: 2 },
  { id: 'lv2_slam_dust', label: '重砸地面震尘', category: 'playful', durationSec: 2.5, loop: false, defaultExpression: 'proud', minStage: 2, maxStage: 2 },
  { id: 'lv2_question_bounce', label: '问号好奇弹跳', category: 'listen', durationSec: 3.0, loop: true, defaultExpression: 'curious', minStage: 2, maxStage: 2 },
  { id: 'lv2_spy_peek', label: '侧身偷瞄回头', category: 'playful', durationSec: 3.0, loop: false, defaultExpression: 'whisper', minStage: 2, maxStage: 2 },
  { id: 'lv2_snack_chomp', label: '大口嚼空气零食', category: 'daily', durationSec: 3.2, loop: true, defaultExpression: 'happy', minStage: 2, maxStage: 2 },
  { id: 'lv2_music_groove', label: '甩呆毛踩点蹦迪', category: 'playful', durationSec: 3.4, loop: true, defaultExpression: 'happy', minStage: 2, maxStage: 2 },
  { id: 'lv2_dodge_left_right', label: '左右横跳闪避', category: 'playful', durationSec: 2.8, loop: false, defaultExpression: 'cool', minStage: 2, maxStage: 2 },
  { id: 'lv2_showoff_tilt', label: '45度仰头臭屁', category: 'speak', durationSec: 2.8, loop: false, defaultExpression: 'proud', minStage: 2, maxStage: 2 },
  { id: 'lv2_headbutt_launch', label: '冲刺头槌开窗', category: 'work', durationSec: 2.5, loop: false, defaultExpression: 'focused', minStage: 2, maxStage: 2 },
  { id: 'lv2_cheeky_wink', label: '调皮眨眼放电', category: 'social', durationSec: 2.6, loop: false, defaultExpression: 'whisper', minStage: 2, maxStage: 2 },
  { id: 'lv2_flame_spark', label: '火焰旋涡充能', category: 'work', durationSec: 3.2, loop: true, defaultExpression: 'cool', minStage: 2, maxStage: 2 },
  { id: 'lv2_dizzy_orbit', label: '转晕晃呆毛', category: 'emotion', durationSec: 2.6, loop: false, defaultExpression: 'surprised', minStage: 2, maxStage: 2 },
  { id: 'lv2_boast_swell', label: '得意膨胀显摆', category: 'speak', durationSec: 2.8, loop: false, defaultExpression: 'proud', minStage: 2, maxStage: 2 },
  { id: 'lv2_sleep_snore', label: '呼呼大睡摇晃', category: 'idle', durationSec: 4.4, loop: true, defaultExpression: 'sleepy', minStage: 2, maxStage: 2 },
  { id: 'lv2_greeting_hop', label: '元气迎宾连跳', category: 'social', durationSec: 2.6, loop: false, defaultExpression: 'happy', minStage: 2, maxStage: 2 },
  { id: 'lv2_weather_shiver', label: '怕冷发抖抱团', category: 'daily', durationSec: 3.0, loop: false, defaultExpression: 'surprised', minStage: 2, maxStage: 2 },
  { id: 'lv2_alarm_jolt', label: '闹钟响起惊跳', category: 'work', durationSec: 2.4, loop: false, defaultExpression: 'surprised', minStage: 2, maxStage: 2 },
  { id: 'lv2_victory_spiral', label: '螺旋升空欢呼', category: 'emotion', durationSec: 2.6, loop: false, defaultExpression: 'happy', minStage: 2, maxStage: 2 },
];

const LV3_ACTIONS: readonly StageActionMeta[] = [
  { id: 'lv3_first_steps_trip', label: '迈小短腿险绊倒', category: 'playful', durationSec: 3.0, loop: false, defaultExpression: 'surprised', minStage: 3, maxStage: 3 },
  { id: 'lv3_clap_tiny_hands', label: '拍小短手鼓掌', category: 'social', durationSec: 2.8, loop: true, defaultExpression: 'happy', minStage: 3, maxStage: 3 },
  { id: 'lv3_magnifier_search', label: '举放大镜找资讯', category: 'work', durationSec: 3.6, loop: true, defaultExpression: 'curious', minStage: 3, maxStage: 3 },
  { id: 'lv3_notebook_write', label: '捧小本本记日程', category: 'work', durationSec: 3.4, loop: true, defaultExpression: 'focused', minStage: 3, maxStage: 3 },
  { id: 'lv3_sprint_in_place', label: '小短腿百米冲刺', category: 'work', durationSec: 3.0, loop: true, defaultExpression: 'focused', minStage: 3, maxStage: 3 },
  { id: 'lv3_push_window', label: '两手推出悬浮窗', category: 'work', durationSec: 2.8, loop: false, defaultExpression: 'proud', minStage: 3, maxStage: 3 },
  { id: 'lv3_sit_pant_sweat', label: '坐地擦汗喘气', category: 'daily', durationSec: 3.4, loop: false, defaultExpression: 'sleepy', minStage: 3, maxStage: 3 },
  { id: 'lv3_scarf_flutter', label: '拉扯红领巾耍帅', category: 'idle', durationSec: 2.8, loop: false, defaultExpression: 'proud', minStage: 3, maxStage: 3 },
  { id: 'lv3_wave_both', label: '高举双短手招手', category: 'social', durationSec: 2.8, loop: false, defaultExpression: 'happy', minStage: 3, maxStage: 3 },
  { id: 'lv3_salute_wobble', label: '摇晃敬礼报到', category: 'social', durationSec: 2.6, loop: false, defaultExpression: 'proud', minStage: 3, maxStage: 3 },
  { id: 'lv3_hug_air', label: '张开短手要抱抱', category: 'social', durationSec: 2.8, loop: false, defaultExpression: 'happy', minStage: 3, maxStage: 3 },
  { id: 'lv3_carry_clock', label: '举小闹钟敲响', category: 'work', durationSec: 2.8, loop: false, defaultExpression: 'focused', minStage: 3, maxStage: 3 },
  { id: 'lv3_phone_deliver', label: '抱手机跑来递信', category: 'work', durationSec: 3.0, loop: false, defaultExpression: 'happy', minStage: 3, maxStage: 3 },
  { id: 'lv3_tiptoe_peek', label: '踮脚探头偷看', category: 'listen', durationSec: 3.0, loop: true, defaultExpression: 'curious', minStage: 3, maxStage: 3 },
  { id: 'lv3_happy_march', label: '元气原地踏步', category: 'idle', durationSec: 3.2, loop: true, defaultExpression: 'happy', minStage: 3, maxStage: 3 },
  { id: 'lv3_jump_cheer', label: '举手欢呼跳跃', category: 'emotion', durationSec: 2.5, loop: false, defaultExpression: 'happy', minStage: 3, maxStage: 3 },
  { id: 'lv3_shy_hide_face', label: '双短手捂脸害羞', category: 'emotion', durationSec: 2.8, loop: false, defaultExpression: 'blush', minStage: 3, maxStage: 3 },
  { id: 'lv3_pout_kick', label: '鼓腮踢脚小脾气', category: 'emotion', durationSec: 2.6, loop: false, defaultExpression: 'tsundere', minStage: 3, maxStage: 3 },
  { id: 'lv3_dance_waddle', label: '企鹅摇摆舞', category: 'playful', durationSec: 3.4, loop: true, defaultExpression: 'happy', minStage: 3, maxStage: 3 },
  { id: 'lv3_point_sky', label: '举手向天宣誓', category: 'speak', durationSec: 2.6, loop: false, defaultExpression: 'proud', minStage: 3, maxStage: 3 },
  { id: 'lv3_stretch_stubby', label: '伸小短臂懒腰', category: 'idle', durationSec: 3.2, loop: false, defaultExpression: 'sleepy', minStage: 3, maxStage: 3 },
  { id: 'lv3_bow_tumble', label: '鞠躬差点前翻', category: 'social', durationSec: 2.8, loop: false, defaultExpression: 'blush', minStage: 3, maxStage: 3 },
  { id: 'lv3_sleep_flop', label: '犯困坐地打盹', category: 'idle', durationSec: 4.4, loop: true, defaultExpression: 'sleepy', minStage: 3, maxStage: 3 },
  { id: 'lv3_snack_munch', label: '双手捧零食咔嚓', category: 'daily', durationSec: 3.2, loop: true, defaultExpression: 'happy', minStage: 3, maxStage: 3 },
  { id: 'lv3_rain_hop', label: '雨天踩水坑跳', category: 'daily', durationSec: 3.2, loop: true, defaultExpression: 'happy', minStage: 3, maxStage: 3 },
  { id: 'lv3_sparkle_spin', label: '红领巾旋风转圈', category: 'playful', durationSec: 2.5, loop: false, defaultExpression: 'proud', minStage: 3, maxStage: 3 },
  { id: 'lv3_alarm_ring', label: '叮铃铃提醒响起', category: 'work', durationSec: 2.6, loop: false, defaultExpression: 'surprised', minStage: 3, maxStage: 3 },
  { id: 'lv3_hero_stumble', label: '超人登场小踉跄', category: 'playful', durationSec: 2.8, loop: false, defaultExpression: 'proud', minStage: 3, maxStage: 3 },
];

const LV4_ACTIONS: readonly StageActionMeta[] = [
  { id: 'lv4_oversized_shades', label: '大墨镜滑落推回', category: 'playful', durationSec: 3.2, loop: false, defaultExpression: 'cool', minStage: 4, maxStage: 4 },
  { id: 'lv4_pocket_swagger', label: '插兜装酷小踉跄', category: 'idle', durationSec: 3.4, loop: true, defaultExpression: 'smirk', minStage: 4, maxStage: 4 },
  { id: 'lv4_kick_pebble_shy', label: '害羞低头踢石子', category: 'emotion', durationSec: 3.0, loop: false, defaultExpression: 'blush', minStage: 4, maxStage: 4 },
  { id: 'lv4_baby_moonwalk', label: '两头身迷你太空步', category: 'playful', durationSec: 3.4, loop: true, defaultExpression: 'cool', minStage: 4, maxStage: 4 },
  { id: 'lv4_holo_poke', label: '踮脚戳全息小屏', category: 'work', durationSec: 3.4, loop: true, defaultExpression: 'focused', minStage: 4, maxStage: 4 },
  { id: 'lv4_cape_pose', label: '扯衣领中二超英', category: 'playful', durationSec: 2.8, loop: false, defaultExpression: 'proud', minStage: 4, maxStage: 4 },
  { id: 'lv4_cover_face_cringe', label: '耍帅失败捂脸社死', category: 'emotion', durationSec: 3.0, loop: false, defaultExpression: 'blush', minStage: 4, maxStage: 4 },
  { id: 'lv4_hoodie_pull', label: '拽卫衣抽绳耍酷', category: 'idle', durationSec: 2.8, loop: false, defaultExpression: 'cool', minStage: 4, maxStage: 4 },
  { id: 'lv4_fist_pump_hop', label: '热血挥拳小跳', category: 'emotion', durationSec: 2.5, loop: false, defaultExpression: 'happy', minStage: 4, maxStage: 4 },
  { id: 'lv4_cool_lean_slip', label: '单手靠墙装酷滑倒', category: 'playful', durationSec: 3.0, loop: false, defaultExpression: 'tsundere', minStage: 4, maxStage: 4 },
  { id: 'lv4_peace_wink', label: '歪头比耶眨眼', category: 'social', durationSec: 2.6, loop: false, defaultExpression: 'whisper', minStage: 4, maxStage: 4 },
  { id: 'lv4_air_drums', label: '空气架子鼓狂敲', category: 'playful', durationSec: 3.2, loop: true, defaultExpression: 'happy', minStage: 4, maxStage: 4 },
  { id: 'lv4_calendar_tap', label: '凌空点选日程表', category: 'work', durationSec: 3.0, loop: false, defaultExpression: 'focused', minStage: 4, maxStage: 4 },
  { id: 'lv4_browser_fling', label: '帅气甩出悬浮页', category: 'work', durationSec: 2.7, loop: false, defaultExpression: 'cool', minStage: 4, maxStage: 4 },
  { id: 'lv4_sleepy_hood', label: '裹卫衣缩头犯困', category: 'idle', durationSec: 4.2, loop: true, defaultExpression: 'sleepy', minStage: 4, maxStage: 4 },
  { id: 'lv4_hero_pose', label: '潮酷少年招牌站姿', category: 'speak', durationSec: 2.8, loop: false, defaultExpression: 'proud', minStage: 4, maxStage: 4 },
];

const LV5_PHONE_ACTIONS: readonly StageActionMeta[] = [
  { id: 'lv5_summon_browser', label: '挥手拉开悬浮视窗', category: 'work', durationSec: 2.8, loop: false, defaultExpression: 'cool', minStage: 5, maxStage: 5 },
  { id: 'lv5_calendar_stamp', label: '凌空盖日程印章', category: 'work', durationSec: 2.8, loop: false, defaultExpression: 'focused', minStage: 5, maxStage: 5 },
  { id: 'lv5_sms_radar', label: '扫描快递短信雷达', category: 'work', durationSec: 3.4, loop: true, defaultExpression: 'focused', minStage: 5, maxStage: 5 },
  { id: 'lv5_alarm_snap', label: '打响指设闹钟', category: 'work', durationSec: 2.5, loop: false, defaultExpression: 'cool', minStage: 5, maxStage: 5 },
  { id: 'lv5_camera_snap', label: '举全息相机抓拍', category: 'daily', durationSec: 2.7, loop: false, defaultExpression: 'happy', minStage: 5, maxStage: 5 },
  { id: 'lv5_battery_charge', label: '低电量插电蓄能', category: 'daily', durationSec: 3.8, loop: true, defaultExpression: 'sleepy', minStage: 5, maxStage: 5 },
  { id: 'lv5_night_yawn_scold', label: '深夜打哈欠催睡', category: 'daily', durationSec: 3.4, loop: false, defaultExpression: 'tsundere', minStage: 5, maxStage: 5 },
  { id: 'lv5_bug_bandaid', label: '打绷带冒烟修Bug', category: 'work', durationSec: 3.2, loop: true, defaultExpression: 'surprised', minStage: 5, maxStage: 5 },
  { id: 'lv5_coffee_toast', label: '举冰美式敬一杯', category: 'daily', durationSec: 3.0, loop: false, defaultExpression: 'cool', minStage: 5, maxStage: 5 },
  { id: 'lv5_map_compass', label: '全息导航罗盘指路', category: 'work', durationSec: 3.0, loop: false, defaultExpression: 'focused', minStage: 5, maxStage: 5 },
  { id: 'lv5_phone_call_cool', label: '潇洒接听通讯', category: 'social', durationSec: 3.2, loop: true, defaultExpression: 'smirk', minStage: 5, maxStage: 5 },
  { id: 'lv5_headline_news', label: '展开今日热点头条', category: 'speak', durationSec: 3.2, loop: false, defaultExpression: 'proud', minStage: 5, maxStage: 5 },
  { id: 'lv5_sandbox_forge', label: '全息锻造自改代码', category: 'work', durationSec: 3.6, loop: true, defaultExpression: 'focused', minStage: 5, maxStage: 5 },
  { id: 'lv5_evolution_flex', label: '完全体气场全开', category: 'emotion', durationSec: 2.8, loop: false, defaultExpression: 'proud', minStage: 5, maxStage: 5 },
  { id: 'lv5_rain_shield', label: '展开霓虹避雨罩', category: 'daily', durationSec: 3.6, loop: true, defaultExpression: 'cool', minStage: 5, maxStage: 5 },
  { id: 'lv5_spotlight_bow', label: '聚光灯谢幕致敬', category: 'social', durationSec: 3.0, loop: false, defaultExpression: 'happy', minStage: 5, maxStage: 5 },
];

export const STAGE_EXTRA_CATALOG: readonly StageActionMeta[] = [
  ...LV1_ACTIONS,
  ...LV2_ACTIONS,
  ...LV3_ACTIONS,
  ...LV4_ACTIONS,
  ...LV5_PHONE_ACTIONS,
];

const STAGE_EXTRA_META_MAP: Record<string, StageActionMeta> = STAGE_EXTRA_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<string, StageActionMeta>
);

/** Grand total distinct choreography actions across all 5 stages (84 + 108 = 192 >= 180!). */
export const TOTAL_EVOLUTION_ACTION_COUNT: number =
  ACTION_CATALOG.length + STAGE_EXTRA_CATALOG.length;

/** Core Lv.5 humanoid moves that Lv.4 潮酷小 Baby also shares cleanly */
const LV4_SHARED_LV5_IDS: readonly MossActionId[] = [
  'idle_breathe',
  'wave',
  'salute',
  'fist_bump',
  'peace_sign',
  'hands_on_hips',
  'lean_in',
  'nod_agree',
  'head_tilt_curious',
  'chin_stroke',
  'eureka_snap',
  'talk_gesture',
  'point_emphasize',
  'count_points',
  'shrug',
  'type_code',
  'swipe_windows',
  'inspect_files',
  'tsundere_hmph',
  'shy_blush',
  'cool_shades',
  'victory_jump',
  'spin_celebrate',
  'sleepy_doze',
  'heart_hands',
  'thumbs_up',
  'finger_gun_wink',
  'hiphop_groove',
  'air_guitar',
  'dab_pose',
];

export function createNeutralStagePose(): StagePose {
  return {
    ...createNeutralPose(),
    scaleX: 1,
    scaleY: 1,
    scaleZ: 1,
    ahogeTilt: 0,
    tipWiggle: 0,
  };
}

/**
 * Returns the playable action catalog tailored to `stageLevel`.
 */
export function getStageActionCatalog(
  stageLevel: EvolutionStageLevel
): Array<{ id: string; label: string; category: string; durationSec: number; loop: boolean }> {
  if (stageLevel === 1) {
    return LV1_ACTIONS.map(({ id, label, category, durationSec, loop }) => ({
      id,
      label,
      category,
      durationSec,
      loop,
    }));
  }
  if (stageLevel === 2) {
    // Lv.2 gets all 22 Lv.2 exclusives + curated Lv.1 soft-jelly classics (never arm/leg moves!)
    const inherited = LV1_ACTIONS.slice(0, 12);
    return [...LV2_ACTIONS, ...inherited].map(({ id, label, category, durationSec, loop }) => ({
      id,
      label,
      category,
      durationSec,
      loop,
    }));
  }
  if (stageLevel === 3) {
    return LV3_ACTIONS.map(({ id, label, category, durationSec, loop }) => ({
      id,
      label,
      category,
      durationSec,
      loop,
    }));
  }
  if (stageLevel === 4) {
    const shared = LV4_SHARED_LV5_IDS.map((id) => ACTION_META_MAP[id]).filter(Boolean);
    return [
      ...LV4_ACTIONS.map(({ id, label, category, durationSec, loop }) => ({
        id,
        label,
        category,
        durationSec,
        loop,
      })),
      ...shared.map(({ id, label, category, durationSec, loop }) => ({
        id,
        label,
        category,
        durationSec,
        loop,
      })),
    ];
  }
  // Lv.5: 16 new phone-life actions + all 84 existing actions = 100 actions!
  return [
    ...LV5_PHONE_ACTIONS.map(({ id, label, category, durationSec, loop }) => ({
      id,
      label,
      category,
      durationSec,
      loop,
    })),
    ...ACTION_CATALOG.map(({ id, label, category, durationSec, loop }) => ({
      id,
      label,
      category,
      durationSec,
      loop,
    })),
  ];
}

export function getStageActionMeta(
  stageLevel: EvolutionStageLevel,
  actionId: string
): { id: string; label: string; category: string; durationSec: number; loop: boolean; defaultExpression: ExpressionPreset } {
  const resolved = resolveStageActionId(stageLevel, actionId);
  const extra = STAGE_EXTRA_META_MAP[resolved];
  if (extra) return extra;
  const lv5Meta = ACTION_META_MAP[resolved as MossActionId];
  if (lv5Meta) return lv5Meta;
  return LV1_ACTIONS[0];
}

/**
 * Safely maps any raw or legacy action ID onto a stage-compatible action ID.
 * Guarantees Lv.1/Lv.2 NEVER execute humanoid arm-waving actions!
 */
export function resolveStageActionId(
  stageLevel: EvolutionStageLevel,
  rawActionId?: string | null
): string {
  const fallbackIdle =
    stageLevel === 1
      ? 'lv1_jelly_bounce'
      : stageLevel === 2
        ? 'lv2_fang_smirk'
        : stageLevel === 3
          ? 'lv3_happy_march'
          : stageLevel === 4
            ? 'lv4_pocket_swagger'
            : 'idle_breathe';

  if (!rawActionId) return fallbackIdle;
  const key = rawActionId.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!key) return fallbackIdle;

  // Direct match in stage extra catalog if compatible with current stage
  const extra = STAGE_EXTRA_META_MAP[key];
  if (extra) {
    if (stageLevel >= extra.minStage && stageLevel <= extra.maxStage) return extra.id;
    // Allow Lv.2 to play any Lv.1 action cleanly!
    if (stageLevel === 2 && extra.minStage === 1) return extra.id;
    // Allow Lv.5 to play Lv.4 streetwear moves if explicitly requested
    if (stageLevel === 5 && extra.minStage === 4) return extra.id;
  }

  // Legacy/Lv.5 action translation per stage
  const normLv5 = normalizeActionId(key);
  if (stageLevel === 5 && normLv5) return normLv5;
  if (stageLevel === 4 && normLv5) return normLv5;

  // Translate legacy/semantic action IDs safely for Lv.1 / Lv.2 / Lv.3
  const semanticKey = normLv5 ?? key;
  if (stageLevel === 1) {
    if (/wave|greet|heart|kiss|hug|peace/.test(semanticKey)) return 'lv1_happy_wiggle';
    if (/spin|twirl/.test(semanticKey)) return 'lv1_spin_dizzy';
    if (/jump|victory|celebrate|cheer/.test(semanticKey)) return 'lv1_cheer_firework';
    if (/work|type|code|swipe|browser|search|terminal|inspect|card/.test(semanticKey)) return 'lv1_headbutt_card';
    if (/think|chin|spark/.test(semanticKey)) return 'lv1_spark_think';
    if (/listen|cup_ear|lean_in|curious/.test(semanticKey)) return 'lv1_hop_listen';
    if (/sleep|yawn|doze|tired|battery/.test(semanticKey)) return 'lv1_low_battery_melt';
    if (/shy|blush|pat/.test(semanticKey)) return 'lv1_peek_shy';
    if (/tsundere|pout|angry/.test(semanticKey)) return 'lv1_squish_pancake';
    if (/talk|speak|point|count|recite/.test(semanticKey)) return 'lv1_giggle_hop';
    if (/rain|umbrella/.test(semanticKey)) return 'lv1_rain_leaf';
    if (/startled|freeze/.test(semanticKey)) return 'lv1_startled_boing';
    return 'lv1_jelly_bounce';
  }

  if (stageLevel === 2) {
    if (/wave|greet|peace|salute/.test(semanticKey)) return 'lv2_greeting_hop';
    if (/spin|twirl|work|type|code|terminal/.test(semanticKey)) return 'lv2_turbo_spin';
    if (/browser|swipe|card|launch/.test(semanticKey)) return 'lv2_headbutt_launch';
    if (/jump|victory|celebrate/.test(semanticKey)) return 'lv2_victory_spiral';
    if (/cool|shades|proud|flex|dab/.test(semanticKey)) return 'lv2_ahoge_whip';
    if (/tsundere|pout|angry|facepalm/.test(semanticKey)) return 'lv2_puff_angry';
    if (/listen|curious|lean_in|inspect/.test(semanticKey)) return 'lv2_question_bounce';
    if (/sleep|yawn|doze|battery/.test(semanticKey)) return 'lv2_sleep_snore';
    if (/talk|speak|smirk|point/.test(semanticKey)) return 'lv2_fang_smirk';
    if (/snack|eat|coffee/.test(semanticKey)) return 'lv2_snack_chomp';
    if (/music|dance|groove|guitar|dj/.test(semanticKey)) return 'lv2_music_groove';
    if (/flame|ember/.test(semanticKey)) return 'lv2_flame_spark';
    if (/dizzy/.test(semanticKey)) return 'lv2_dizzy_orbit';
    if (/wink|whisper|shy|blush/.test(semanticKey)) return 'lv2_cheeky_wink';
    return 'lv2_fang_smirk';
  }

  if (stageLevel === 3) {
    if (/wave|greet/.test(semanticKey)) return 'lv3_wave_both';
    if (/salute/.test(semanticKey)) return 'lv3_salute_wobble';
    if (/clap|applaud/.test(semanticKey)) return 'lv3_clap_tiny_hands';
    if (/inspect|magnifier|search/.test(semanticKey)) return 'lv3_magnifier_search';
    if (/calendar|check_list|note|write|type|code/.test(semanticKey)) return 'lv3_notebook_write';
    if (/browser|swipe|window|push/.test(semanticKey)) return 'lv3_push_window';
    if (/alarm|clock|watch/.test(semanticKey)) return 'lv3_carry_clock';
    if (/scarf|adjust/.test(semanticKey)) return 'lv3_scarf_flutter';
    if (/jump|victory|celebrate/.test(semanticKey)) return 'lv3_jump_cheer';
    if (/spin|twirl/.test(semanticKey)) return 'lv3_sparkle_spin';
    if (/shy|blush|pat/.test(semanticKey)) return 'lv3_shy_hide_face';
    if (/tsundere|pout|angry/.test(semanticKey)) return 'lv3_pout_kick';
    if (/sleep|yawn|doze|battery|tired/.test(semanticKey)) return 'lv3_sleep_flop';
    if (/listen|curious|lean_in/.test(semanticKey)) return 'lv3_tiptoe_peek';
    if (/talk|speak|point/.test(semanticKey)) return 'lv3_point_sky';
    if (/hug|heart|kiss/.test(semanticKey)) return 'lv3_hug_air';
    if (/bow/.test(semanticKey)) return 'lv3_bow_tumble';
    if (/rain|umbrella/.test(semanticKey)) return 'lv3_rain_hop';
    if (/snack|eat|coffee/.test(semanticKey)) return 'lv3_snack_munch';
    if (/dance|music|groove/.test(semanticKey)) return 'lv3_dance_waddle';
    return 'lv3_happy_march';
  }

  return fallbackIdle;
}

// ---------------------------------------------------------------------------
// Handcrafted Continuous Pose Evaluators for All 108 New Stage Actions
// ---------------------------------------------------------------------------

function evaluateLv1Pose(id: string, t: number, phase: number, p: StagePose): void {
  const env = bell(phase, 0.16, 0.84);
  switch (id) {
    case 'lv1_jelly_bounce': {
      const cyc = t * 4.4;
      const s = Math.sin(cyc);
      const hop = Math.max(0, s);
      const land = Math.max(0, -s);
      p.rootY = hop * 0.24;
      setJellySquash(p, 1 + hop * 0.22 - land * 0.24);
      p.headRoll = Math.sin(cyc * 0.5) * 0.12;
      p.tipWiggle = Math.sin(cyc - 0.5) * 0.75;
      p.sparkleWeight = hop * 0.35;
      p.expression = 'happy';
      break;
    }
    case 'lv1_wobble_lean': {
      const w = Math.sin(t * 2.6);
      p.headRoll = w * 0.32;
      p.rootX = -w * 0.08;
      setJellySquash(p, 1 - Math.abs(w) * 0.09, w * 0.06);
      p.tipWiggle = -w * 0.85;
      p.eyeLookX = clamp(-w * 0.55, -1, 1);
      p.expression = 'smirk';
      break;
    }
    case 'lv1_tip_radar': {
      p.headPitch = -0.10 + Math.sin(t * 3.2) * 0.05;
      p.headYaw = Math.sin(t * 1.9) * 0.28;
      p.tipWiggle = Math.sin(t * 14.0) * 1.0;
      setJellySquash(p, 1.06 + Math.sin(t * 6.4) * 0.04);
      p.eyeLookY = 0.42;
      p.eyeLookX = Math.sin(t * 2.2) * 0.5;
      p.expression = 'curious';
      break;
    }
    case 'lv1_nap_bubble': {
      const br = Math.sin(t * 1.8);
      setJellySquash(p, 0.74 + br * 0.06);
      p.headPitch = 0.22 + br * 0.05;
      p.headRoll = 0.14;
      p.zzzWeight = 0.92;
      p.tipWiggle = br * 0.18;
      p.expression = 'sleepy';
      break;
    }
    case 'lv1_peek_shy': {
      setJellySquash(p, lerp(1, 0.66, env));
      p.headPitch = lerp(0, 0.16, env);
      p.headYaw = Math.sin(t * 3.0) * 0.24 * env;
      p.eyeLookY = 0.45 * env;
      p.blushAmount = 0.88 * env;
      p.tipWiggle = -0.45 * env;
      p.expression = 'blush';
      break;
    }
    case 'lv1_nuzzle_ground': {
      const rub = Math.sin(t * 6.8) * env;
      setJellySquash(p, lerp(1, 0.80, env), rub * 0.1);
      p.rootX = rub * 0.12;
      p.headRoll = rub * 0.26;
      p.headPitch = 0.18 * env;
      p.blushAmount = 0.68 * env;
      p.tipWiggle = rub * 0.65;
      p.expression = 'happy';
      break;
    }
    case 'lv1_roll_tumble': {
      const roll = Math.sin(phase * Math.PI * 2) * 0.95;
      const bounce = Math.abs(Math.sin(phase * Math.PI * 2)) * 0.14;
      p.rootX = Math.sin(phase * Math.PI) * 0.24;
      p.rootY = bounce;
      p.headRoll = roll;
      setJellySquash(p, 0.88 + bounce * 0.9);
      p.tipWiggle = roll;
      p.expression = phase > 0.65 ? 'happy' : 'surprised';
      break;
    }
    case 'lv1_happy_wiggle': {
      const wig = Math.sin(t * 10.5);
      p.rootYaw = wig * 0.26;
      p.headRoll = -wig * 0.18;
      p.rootY = Math.abs(wig) * 0.08;
      setJellySquash(p, 1.0 + Math.abs(wig) * 0.12, wig * 0.07);
      p.tipWiggle = wig * 0.9;
      p.sparkleWeight = 0.52;
      p.expression = 'happy';
      break;
    }
    case 'lv1_stretch_tall': {
      const tall = bell(phase, 0.24, 0.72);
      setJellySquash(p, lerp(1, 1.42, tall));
      p.headPitch = -0.14 * tall;
      p.tipWiggle = Math.sin(t * 5.0) * 0.35 * tall;
      p.sparkleWeight = 0.35 * tall;
      p.expression = 'proud';
      break;
    }
    case 'lv1_headbutt_card': {
      const windup = pulse(phase, 0.0, 0.22, 0.36);
      const strike = pulse(phase, 0.32, 0.52, 0.82);
      p.rootZ = -0.12 * windup + 0.22 * strike;
      p.rootY = 0.22 * strike;
      p.headPitch = 0.25 * windup - 0.38 * strike;
      setJellySquash(p, 1 - 0.25 * windup + 0.28 * strike);
      p.sparkleWeight = 0.78 * strike;
      p.holoLaptopWeight = 0.55 * strike;
      p.tipWiggle = (strike - windup) * 0.95;
      p.expression = strike > 0.3 ? 'proud' : 'focused';
      break;
    }
    case 'lv1_squish_pancake': {
      const flat = pulse(phase, 0.02, 0.26, 0.56);
      const rebound = pulse(phase, 0.52, 0.72, 0.95);
      setJellySquash(p, 1 - 0.46 * flat + 0.28 * rebound);
      p.rootY = 0.20 * rebound;
      p.tipWiggle = (rebound - flat) * 0.9;
      p.blushAmount = 0.65 * env;
      p.expression = flat > 0.3 ? 'surprised' : 'blush';
      break;
    }
    case 'lv1_spin_dizzy': {
      if (phase < 0.62) {
        p.rootYaw = (phase / 0.62) * TAU * 2;
        setJellySquash(p, 1.12);
      } else {
        const wob = (phase - 0.62) / 0.38;
        p.headRoll = Math.sin(wob * Math.PI * 6) * 0.35 * (1 - wob);
        setJellySquash(p, 0.88 + Math.sin(wob * Math.PI * 4) * 0.08);
      }
      p.tipWiggle = Math.sin(t * 15) * 0.9;
      p.sparkleWeight = 0.58;
      p.expression = 'surprised';
      break;
    }
    case 'lv1_hop_listen': {
      const hop = Math.abs(Math.sin(t * 3.6));
      p.rootY = hop * 0.09;
      p.headRoll = 0.22 + Math.sin(t * 2.2) * 0.08;
      p.headPitch = -0.06;
      setJellySquash(p, 0.95 + hop * 0.14);
      p.tipWiggle = 0.45 + Math.sin(t * 7.2) * 0.35;
      p.eyeLookX = -0.25;
      p.expression = 'curious';
      break;
    }
    case 'lv1_nod_bouncy': {
      const nod = Math.abs(Math.sin(t * 8.4)) * env;
      p.rootY = nod * 0.14;
      p.headPitch = nod * 0.34;
      setJellySquash(p, 1 - nod * 0.18);
      p.tipWiggle = nod * 0.8;
      p.expression = 'happy';
      break;
    }
    case 'lv1_spark_think': {
      p.headRoll = Math.sin(t * 1.8) * 0.18;
      p.headYaw = Math.sin(t * 1.1) * 0.22;
      setJellySquash(p, 1.0 + Math.sin(t * 3.6) * 0.06);
      p.tipWiggle = Math.sin(t * 9.5) * 0.65;
      p.sparkleWeight = 0.55 + Math.sin(t * 4) * 0.2;
      p.eyeLookY = 0.38;
      p.expression = 'focused';
      break;
    }
    case 'lv1_sneeze_pop': {
      const inhale = pulse(phase, 0.05, 0.38, 0.54);
      const pop = pulse(phase, 0.50, 0.66, 0.92);
      setJellySquash(p, 1 + 0.22 * inhale - 0.28 * pop);
      p.headPitch = -0.32 * inhale + 0.36 * pop;
      p.rootY = 0.30 * pop;
      p.rootZ = -0.14 * pop;
      p.tipWiggle = (pop - inhale) * 1.0;
      p.expression = pop > 0.25 ? 'surprised' : 'blush';
      break;
    }
    case 'lv1_proud_puff': {
      setJellySquash(p, lerp(1, 0.92, env), 0);
      p.scaleX = lerp(1, 1.24, env);
      p.scaleZ = lerp(1, 1.24, env);
      p.scaleY = lerp(1, 1.12, env);
      p.headPitch = -0.18 * env;
      p.sparkleWeight = 0.52 * env;
      p.tipWiggle = Math.sin(t * 6) * 0.3 * env;
      p.expression = 'proud';
      break;
    }
    case 'lv1_low_battery_melt': {
      const slow = Math.sin(t * 1.35);
      setJellySquash(p, 0.58 + slow * 0.04);
      p.headPitch = 0.26;
      p.headRoll = 0.16 + slow * 0.06;
      p.zzzWeight = 0.85;
      p.tipWiggle = -0.35;
      p.expression = 'sleepy';
      break;
    }
    case 'lv1_cry_shake': {
      const sh = Math.sin(t * 28.0) * env;
      p.rootX = sh * 0.032;
      setJellySquash(p, 0.84 + Math.abs(sh) * 0.06);
      p.headPitch = 0.22 * env;
      p.blushAmount = 0.72 * env;
      p.tipWiggle = sh * 0.6;
      p.expression = 'blush';
      break;
    }
    case 'lv1_giggle_hop': {
      const gig = Math.abs(Math.sin(t * 7.2));
      p.rootY = gig * 0.16;
      setJellySquash(p, 0.92 + gig * 0.22);
      p.headRoll = Math.sin(t * 3.6) * 0.16;
      p.tipWiggle = Math.sin(t * 7.2) * 0.7;
      p.blushAmount = 0.45;
      p.expression = 'happy';
      break;
    }
    case 'lv1_startled_boing': {
      const boing = pulse(phase, 0.04, 0.26, 0.74);
      const land = pulse(phase, 0.66, 0.82, 0.98);
      p.rootY = boing * 0.42;
      setJellySquash(p, 1 + boing * 0.34 - land * 0.30);
      p.headPitch = -0.22 * boing;
      p.tipWiggle = (boing - land) * 1.0;
      p.expression = 'surprised';
      break;
    }
    case 'lv1_heart_pop': {
      const pop = Math.abs(Math.sin(t * 4.8)) * env;
      p.rootY = pop * 0.14;
      setJellySquash(p, 0.94 + pop * 0.18);
      p.headRoll = Math.sin(t * 2.8) * 0.2 * env;
      p.blushAmount = 0.85 * env;
      p.sparkleWeight = 0.65 * env;
      p.tipWiggle = Math.sin(t * 5.6) * 0.6 * env;
      p.expression = 'blush';
      break;
    }
    case 'lv1_sleepy_sway': {
      const sway = Math.sin(t * 1.4);
      const nodDrop = Math.pow(Math.max(0, Math.sin(t * 1.9)), 3);
      p.headRoll = sway * 0.22;
      p.headPitch = 0.14 + nodDrop * 0.28;
      setJellySquash(p, 0.86 - nodDrop * 0.10);
      p.zzzWeight = 0.75;
      p.tipWiggle = sway * 0.25;
      p.expression = 'sleepy';
      break;
    }
    case 'lv1_curious_orbit': {
      const a = phase * TAU;
      p.rootX = Math.sin(a) * 0.16;
      p.rootZ = (1 - Math.cos(a)) * 0.10;
      p.headYaw = -Math.sin(a) * 0.35;
      p.headRoll = Math.sin(a) * 0.18;
      setJellySquash(p, 1 + Math.abs(Math.sin(a * 2)) * 0.10);
      p.tipWiggle = Math.cos(a * 2) * 0.55;
      p.expression = 'curious';
      break;
    }
    case 'lv1_cheer_firework': {
      const hop = Math.abs(Math.sin(phase * Math.PI * 3));
      p.rootY = hop * 0.32;
      p.rootYaw = Math.sin(phase * TAU) * 0.45;
      setJellySquash(p, 0.88 + hop * 0.28);
      p.sparkleWeight = 1.0 * env;
      p.tipWiggle = Math.sin(t * 12) * 0.85;
      p.expression = 'happy';
      break;
    }
    case 'lv1_rain_leaf': {
      const sway = Math.sin(t * 2.4);
      p.rootY = Math.abs(sway) * 0.08;
      p.headRoll = sway * 0.16;
      setJellySquash(p, 0.96 + Math.abs(sway) * 0.10);
      p.tipWiggle = sway * 0.45;
      p.expression = 'happy';
      break;
    }
  }
}

function evaluateLv2Pose(id: string, t: number, phase: number, p: StagePose): void {
  const env = bell(phase, 0.16, 0.84);
  switch (id) {
    case 'lv2_puff_angry': {
      const swell = bell(phase, 0.22, 0.76);
      const sc = lerp(1, 1.32, swell);
      p.scaleX = sc;
      p.scaleY = lerp(1, 1.18, swell);
      p.scaleZ = sc;
      p.headPitch = 0.12 * swell;
      p.ahogeTilt = Math.sin(t * 16) * 0.85 * swell;
      p.blushAmount = 0.65 * swell;
      p.browTilt = 0.85 * swell;
      p.expression = 'tsundere';
      break;
    }
    case 'lv2_fang_smirk': {
      const groove = Math.sin(t * 2.6);
      p.headYaw = -0.18 + groove * 0.12;
      p.headRoll = -0.10 + groove * 0.06;
      setJellySquash(p, 1 + Math.sin(t * 3.4) * 0.05);
      p.ahogeTilt = 0.35 + Math.sin(t * 4.2) * 0.25;
      p.eyeLookX = 0.28;
      p.browTilt = 0.4;
      p.expression = 'smirk';
      break;
    }
    case 'lv2_ahoge_whip': {
      const whip = Math.sin(phase * Math.PI * 4) * env;
      p.headYaw = -0.25 * env + whip * 0.35;
      p.headPitch = -0.14 * env;
      p.ahogeTilt = whip * 1.35;
      setJellySquash(p, 1.08 * env + (1 - env));
      p.sparkleWeight = 0.72 * env;
      p.expression = 'cool';
      break;
    }
    case 'lv2_tongue_tease': {
      const lean = bell(phase, 0.18, 0.82);
      p.headRoll = 0.30 * lean;
      p.headPitch = 0.10 * lean;
      p.rootZ = 0.14 * lean;
      setJellySquash(p, 1 - 0.10 * lean);
      p.ahogeTilt = Math.sin(t * 9) * 0.7 * lean;
      p.expression = 'whisper';
      break;
    }
    case 'lv2_turbo_spin': {
      p.rootYaw = phase * TAU * 3;
      p.rootY = bell(phase, 0.15, 0.82) * 0.26;
      setJellySquash(p, 1 + bell(phase, 0.2, 0.8) * 0.18);
      p.ahogeTilt = 1.0;
      p.emberWeight = 0.85 * env;
      p.sparkleWeight = 0.9 * env;
      p.expression = 'focused';
      break;
    }
    case 'lv2_slam_dust': {
      const rise = pulse(phase, 0.05, 0.34, 0.56);
      const slam = pulse(phase, 0.54, 0.68, 0.94);
      p.rootY = rise * 0.48;
      setJellySquash(p, 1 + rise * 0.26 - slam * 0.38);
      p.ahogeTilt = (rise - slam) * 1.1;
      p.sparkleWeight = slam * 0.95;
      p.emberWeight = slam * 0.6;
      p.expression = 'proud';
      break;
    }
    case 'lv2_question_bounce': {
      const b = Math.sin(t * 4.0);
      p.rootX = b * 0.10;
      p.rootY = Math.abs(b) * 0.12;
      p.headRoll = -b * 0.22;
      p.ahogeTilt = b * 0.8;
      setJellySquash(p, 0.94 + Math.abs(b) * 0.14);
      p.eyeLookY = 0.35;
      p.expression = 'curious';
      break;
    }
    case 'lv2_spy_peek': {
      const peek = pulse(phase, 0.08, 0.42, 0.64);
      const snap = pulse(phase, 0.62, 0.76, 0.94);
      p.rootYaw = 0.95 * peek;
      p.headYaw = -0.55 * peek + 0.18 * snap;
      p.rootX = -0.14 * peek;
      p.ahogeTilt = (snap - peek) * 0.85;
      p.expression = snap > 0.3 ? 'cool' : 'whisper';
      break;
    }
    case 'lv2_snack_chomp': {
      const chomp = Math.abs(Math.sin(t * 7.8));
      setJellySquash(p, 0.92 + chomp * 0.14);
      p.headPitch = -0.06 + chomp * 0.16;
      p.ahogeTilt = Math.sin(t * 7.8) * 0.45;
      p.expression = 'happy';
      break;
    }
    case 'lv2_music_groove': {
      const beat = t * 6.4;
      const bounce = Math.abs(Math.sin(beat));
      const side = Math.sin(beat * 0.5);
      p.rootY = bounce * 0.16;
      p.rootX = side * 0.12;
      p.headRoll = -side * 0.22;
      setJellySquash(p, 0.90 + bounce * 0.20);
      p.ahogeTilt = side * 1.1;
      p.sparkleWeight = 0.45;
      p.expression = 'happy';
      break;
    }
    case 'lv2_dodge_left_right': {
      const side = Math.sin(phase * Math.PI * 3);
      p.rootX = side * 0.26;
      p.rootY = Math.abs(side) * 0.14;
      p.headRoll = -side * 0.28;
      setJellySquash(p, 0.92 + Math.abs(side) * 0.16);
      p.ahogeTilt = -side * 1.1;
      p.expression = 'cool';
      break;
    }
    case 'lv2_showoff_tilt': {
      p.headPitch = -0.34 * env;
      p.headYaw = -0.22 * env;
      p.headRoll = -0.14 * env;
      setJellySquash(p, 1 + 0.14 * env);
      p.ahogeTilt = 0.65 * env;
      p.sparkleWeight = 0.62 * env;
      p.expression = 'proud';
      break;
    }
    case 'lv2_headbutt_launch': {
      const charge = pulse(phase, 0.0, 0.24, 0.38);
      const launch = pulse(phase, 0.34, 0.55, 0.86);
      p.rootZ = -0.15 * charge + 0.25 * launch;
      p.rootY = 0.24 * launch;
      p.headPitch = 0.26 * charge - 0.36 * launch;
      setJellySquash(p, 1 - 0.22 * charge + 0.28 * launch);
      p.holoLaptopWeight = 0.68 * launch;
      p.sparkleWeight = 0.82 * launch;
      p.ahogeTilt = launch * 1.0;
      p.expression = 'focused';
      break;
    }
    case 'lv2_cheeky_wink': {
      p.headRoll = -0.22 * env;
      p.headYaw = 0.16 * env;
      p.rootY = Math.sin(phase * Math.PI) * 0.10;
      p.ahogeTilt = Math.sin(t * 8) * 0.55 * env;
      p.sparkleWeight = 0.55 * env;
      p.expression = 'whisper';
      break;
    }
    case 'lv2_flame_spark': {
      const vib = Math.sin(t * 14) * 0.04;
      p.rootY = 0.08 + Math.sin(t * 4.5) * 0.06;
      setJellySquash(p, 1.06 + vib);
      p.emberWeight = 1.0;
      p.sparkleWeight = 0.7;
      p.ahogeTilt = Math.sin(t * 10) * 0.8;
      p.expression = 'cool';
      break;
    }
    case 'lv2_dizzy_orbit': {
      const a = phase * TAU * 1.5;
      p.headRoll = Math.sin(a) * 0.34 * env;
      p.headYaw = Math.cos(a) * 0.26 * env;
      p.ahogeTilt = Math.sin(a * 2) * 1.15 * env;
      p.sparkleWeight = 0.62 * env;
      p.expression = 'surprised';
      break;
    }
    case 'lv2_boast_swell': {
      p.scaleX = lerp(1, 1.26, env);
      p.scaleY = lerp(1, 1.20, env);
      p.scaleZ = lerp(1, 1.26, env);
      p.headPitch = -0.22 * env;
      p.ahogeTilt = 0.72 * env;
      p.sparkleWeight = 0.65 * env;
      p.expression = 'proud';
      break;
    }
    case 'lv2_sleep_snore': {
      const snore = Math.sin(t * 1.7);
      setJellySquash(p, 0.78 + snore * 0.07);
      p.headPitch = 0.22 + snore * 0.06;
      p.headRoll = 0.16;
      p.zzzWeight = 0.92;
      p.ahogeTilt = -0.45 + snore * 0.18;
      p.expression = 'sleepy';
      break;
    }
    case 'lv2_greeting_hop': {
      const hop = Math.abs(Math.sin(phase * Math.PI * 2.5));
      p.rootY = hop * 0.26;
      p.headRoll = Math.sin(phase * TAU) * 0.22;
      setJellySquash(p, 0.90 + hop * 0.24);
      p.ahogeTilt = Math.sin(phase * TAU * 2) * 0.9;
      p.sparkleWeight = 0.55 * env;
      p.expression = 'happy';
      break;
    }
    case 'lv2_weather_shiver': {
      const sh = Math.sin(t * 32) * env;
      p.rootX = sh * 0.036;
      setJellySquash(p, 0.84 + Math.abs(sh) * 0.06);
      p.ahogeTilt = sh * 0.8;
      p.expression = 'surprised';
      break;
    }
    case 'lv2_alarm_jolt': {
      const jolt = Math.abs(Math.sin(t * 14)) * env;
      p.rootY = jolt * 0.28;
      setJellySquash(p, 0.9 + jolt * 0.26);
      p.ahogeTilt = Math.sin(t * 22) * 1.15 * env;
      p.sparkleWeight = 0.68 * env;
      p.expression = 'surprised';
      break;
    }
    case 'lv2_victory_spiral': {
      p.rootYaw = phase * TAU * 2;
      p.rootY = Math.sin(phase * Math.PI) * 0.44;
      setJellySquash(p, 1 + Math.sin(phase * Math.PI) * 0.22);
      p.ahogeTilt = 1.05;
      p.sparkleWeight = 1.0 * env;
      p.expression = 'happy';
      break;
    }
  }
}

function evaluateLv3Pose(id: string, t: number, phase: number, p: StagePose): void {
  const env = bell(phase, 0.16, 0.84);
  // Neutral stubby chibi arm/leg rest angles for Lv.3
  p.lShoulderZ = -0.32;
  p.rShoulderZ = 0.32;
  p.lElbowX = -0.35;
  p.rElbowX = -0.35;

  switch (id) {
    case 'lv3_first_steps_trip': {
      const step = Math.sin(phase * Math.PI * 4);
      const stumble = pulse(phase, 0.48, 0.64, 0.88);
      p.lHipX = -0.45 * Math.max(0, step);
      p.rHipX = -0.45 * Math.max(0, -step);
      p.lKneeX = 0.5 * Math.max(0, step);
      p.rKneeX = 0.5 * Math.max(0, -step);
      p.spinePitch = 0.38 * stumble;
      p.rootY = -0.06 * stumble + Math.abs(step) * 0.06;
      p.lShoulderZ = -0.4 - stumble * 1.4;
      p.rShoulderZ = 0.4 + stumble * 1.4;
      p.scarfWindBoost = 0.65;
      p.expression = stumble > 0.25 ? 'surprised' : 'happy';
      break;
    }
    case 'lv3_clap_tiny_hands': {
      const clap = Math.abs(Math.sin(t * 8.5));
      p.lShoulderX = -1.05;
      p.rShoulderX = -1.05;
      p.lShoulderZ = 0.35 - clap * 0.45;
      p.rShoulderZ = -0.35 + clap * 0.45;
      p.lElbowX = -0.85;
      p.rElbowX = -0.85;
      p.rootY = clap * 0.08;
      p.sparkleWeight = 0.45;
      p.expression = 'happy';
      break;
    }
    case 'lv3_magnifier_search': {
      const scan = Math.sin(t * 2.4);
      p.spinePitch = 0.16;
      p.headYaw = scan * 0.35;
      p.headPitch = 0.14;
      p.rShoulderX = -1.15;
      p.rShoulderZ = 0.25 + scan * 0.22;
      p.rElbowX = -0.85;
      p.lShoulderZ = -0.55;
      p.magnifierWeight = 1.0;
      p.eyeLookX = clamp(scan * 0.65, -1, 1);
      p.expression = 'curious';
      break;
    }
    case 'lv3_notebook_write': {
      const scribble = Math.sin(t * 14.0);
      p.spinePitch = 0.16;
      p.headPitch = 0.26;
      p.lShoulderX = -0.85;
      p.lShoulderZ = 0.24;
      p.lElbowX = -1.0;
      p.rShoulderX = -0.92 + scribble * 0.14;
      p.rShoulderZ = -0.18 + scribble * 0.16;
      p.rElbowX = -1.05;
      p.holoLaptopWeight = 0.65;
      p.expression = 'focused';
      break;
    }
    case 'lv3_sprint_in_place': {
      const run = Math.sin(t * 13.5);
      p.rootY = Math.abs(run) * 0.12;
      p.spinePitch = 0.20;
      p.lHipX = run * 0.68;
      p.rHipX = -run * 0.68;
      p.lKneeX = Math.max(0, run) * 0.72;
      p.rKneeX = Math.max(0, -run) * 0.72;
      p.lShoulderX = -run * 0.85;
      p.rShoulderX = run * 0.85;
      p.lElbowX = -1.1;
      p.rElbowX = -1.1;
      p.scarfWindBoost = 1.0;
      p.expression = 'focused';
      break;
    }
    case 'lv3_push_window': {
      const windup = pulse(phase, 0, 0.25, 0.40);
      const push = pulse(phase, 0.36, 0.60, 0.90);
      p.rootZ = -0.10 * windup + 0.22 * push;
      p.spinePitch = -0.12 * windup + 0.24 * push;
      p.lShoulderX = lerp(-0.4, -1.35, push);
      p.rShoulderX = lerp(-0.4, -1.35, push);
      p.lElbowX = lerp(-1.1, -0.18, push);
      p.rElbowX = lerp(-1.1, -0.18, push);
      p.holoLaptopWeight = 0.78 * push;
      p.sparkleWeight = 0.65 * push;
      p.scarfWindBoost = 0.7 * push;
      p.expression = 'proud';
      break;
    }
    case 'lv3_sit_pant_sweat': {
      const pant = Math.sin(t * 6.5);
      p.rootY = -0.14 * env;
      p.lHipX = -0.78 * env;
      p.rHipX = -0.78 * env;
      p.lKneeX = 0.45 * env;
      p.rKneeX = 0.45 * env;
      p.spinePitch = (0.14 + pant * 0.05) * env;
      p.rShoulderX = -1.25 * env;
      p.rShoulderZ = (0.2 + Math.sin(t * 7.5) * 0.25) * env;
      p.rElbowX = -1.15 * env;
      p.breathScale = 1 + pant * 0.055;
      p.expression = 'sleepy';
      break;
    }
    case 'lv3_scarf_flutter': {
      p.rootYaw = -0.25 * env;
      p.rShoulderX = -0.95 * env;
      p.rShoulderZ = -0.15 * env;
      p.rElbowX = -1.05 * env;
      p.headPitch = -0.14 * env;
      p.scarfWindBoost = 1.0 * env;
      p.sparkleWeight = 0.55 * env;
      p.expression = 'proud';
      break;
    }
    case 'lv3_wave_both': {
      const w = Math.sin(t * 10.5);
      p.lShoulderZ = -2.15 + w * 0.35;
      p.rShoulderZ = 2.15 - w * 0.35;
      p.lElbowX = -0.25;
      p.rElbowX = -0.25;
      p.rootY = Math.abs(w) * 0.12;
      p.headRoll = w * 0.14;
      p.scarfWindBoost = 0.55;
      p.expression = 'happy';
      break;
    }
    case 'lv3_salute_wobble': {
      const wob = Math.sin(t * 5.2) * 0.12;
      p.rShoulderZ = lerp(0.32, 1.55, env);
      p.rShoulderX = lerp(0, -0.75, env);
      p.rElbowX = lerp(-0.35, -1.35, env);
      p.headRoll = wob;
      p.spineRoll = -wob * 0.8;
      p.expression = 'proud';
      break;
    }
    case 'lv3_hug_air': {
      p.lShoulderX = lerp(0, -1.15, env);
      p.rShoulderX = lerp(0, -1.15, env);
      p.lShoulderZ = lerp(-0.32, -0.95, env);
      p.rShoulderZ = lerp(0.32, 0.95, env);
      p.rootZ = 0.12 * env;
      p.rootY = Math.sin(phase * Math.PI) * 0.08;
      p.blushAmount = 0.55 * env;
      p.expression = 'happy';
      break;
    }
    case 'lv3_carry_clock': {
      const ring = Math.sin(t * 18) * env;
      p.lShoulderZ = -2.15;
      p.rShoulderZ = 2.15;
      p.rootY = Math.abs(ring) * 0.14;
      p.headRoll = ring * 0.16;
      p.sparkleWeight = 0.72 * env;
      p.expression = 'focused';
      break;
    }
    case 'lv3_phone_deliver': {
      const run = Math.sin(t * 11.5);
      p.rootZ = lerp(-0.12, 0.22, env);
      p.rootY = Math.abs(run) * 0.10;
      p.lHipX = run * 0.55;
      p.rHipX = -run * 0.55;
      p.lShoulderX = -1.05;
      p.rShoulderX = -1.05;
      p.lShoulderZ = 0.22;
      p.rShoulderZ = -0.22;
      p.holoLaptopWeight = 0.65 * env;
      p.scarfWindBoost = 0.85;
      p.expression = 'happy';
      break;
    }
    case 'lv3_tiptoe_peek': {
      const sway = Math.sin(t * 2.4);
      p.rootY = 0.08 + Math.abs(sway) * 0.05;
      p.lAnkleX = 0.28;
      p.rAnkleX = 0.28;
      p.spinePitch = 0.14;
      p.headYaw = sway * 0.34;
      p.lShoulderZ = -0.65;
      p.rShoulderZ = 0.65;
      p.expression = 'curious';
      break;
    }
    case 'lv3_happy_march': {
      const m = Math.sin(t * 5.8);
      p.rootY = Math.abs(m) * 0.08;
      p.lHipX = m * 0.45;
      p.rHipX = -m * 0.45;
      p.lKneeX = Math.max(0, m) * 0.48;
      p.rKneeX = Math.max(0, -m) * 0.48;
      p.lShoulderX = -m * 0.55;
      p.rShoulderX = m * 0.55;
      p.headRoll = m * 0.10;
      p.scarfWindBoost = 0.45;
      p.expression = 'happy';
      break;
    }
    case 'lv3_jump_cheer': {
      const jump = Math.sin(phase * Math.PI);
      p.rootY = jump * 0.38;
      p.lShoulderZ = lerp(-0.32, -2.35, jump);
      p.rShoulderZ = lerp(0.32, 2.35, jump);
      p.lKneeX = jump * 0.45;
      p.rKneeX = jump * 0.45;
      p.sparkleWeight = 0.92 * jump;
      p.scarfWindBoost = 0.85 * jump;
      p.expression = 'happy';
      break;
    }
    case 'lv3_shy_hide_face': {
      p.lShoulderX = lerp(0, -1.45, env);
      p.rShoulderX = lerp(0, -1.45, env);
      p.lShoulderZ = lerp(-0.32, 0.38, env);
      p.rShoulderZ = lerp(0.32, -0.38, env);
      p.lElbowX = lerp(-0.35, -1.25, env);
      p.rElbowX = lerp(-0.35, -1.25, env);
      p.headPitch = 0.16 * env;
      p.blushAmount = 0.88 * env;
      p.expression = 'blush';
      break;
    }
    case 'lv3_pout_kick': {
      const kick = pulse(phase, 0.25, 0.48, 0.72);
      p.rHipX = -0.82 * kick;
      p.rKneeX = 0.25 * kick;
      p.spineRoll = -0.14 * kick;
      p.lShoulderZ = -0.75 * env;
      p.rShoulderZ = 0.75 * env;
      p.headYaw = 0.25 * env;
      p.expression = 'tsundere';
      break;
    }
    case 'lv3_dance_waddle': {
      const w = Math.sin(t * 6.2);
      p.rootX = w * 0.14;
      p.rootY = Math.abs(w) * 0.08;
      p.spineRoll = -w * 0.18;
      p.headRoll = w * 0.20;
      p.lShoulderZ = -1.15 + w * 0.35;
      p.rShoulderZ = 1.15 + w * 0.35;
      p.lHipX = Math.max(0, w) * 0.35;
      p.rHipX = Math.max(0, -w) * 0.35;
      p.scarfWindBoost = 0.65;
      p.expression = 'happy';
      break;
    }
    case 'lv3_point_sky': {
      p.rShoulderZ = lerp(0.32, 2.38, env);
      p.rShoulderX = lerp(0, -0.35, env);
      p.lShoulderZ = -0.55 * env;
      p.headPitch = -0.18 * env;
      p.sparkleWeight = 0.75 * env;
      p.scarfWindBoost = 0.65 * env;
      p.expression = 'proud';
      break;
    }
    case 'lv3_stretch_stubby': {
      p.lShoulderZ = lerp(-0.32, -2.25, env);
      p.rShoulderZ = lerp(0.32, 2.25, env);
      p.spinePitch = -0.18 * env;
      p.headPitch = -0.22 * env;
      p.breathScale = 1 + 0.06 * env;
      p.zzzWeight = 0.35 * env;
      p.expression = 'sleepy';
      break;
    }
    case 'lv3_bow_tumble': {
      const bow = bell(phase, 0.2, 0.78);
      const wobble = Math.sin(t * 10) * 0.12 * bow;
      p.spinePitch = 0.56 * bow;
      p.headPitch = 0.26 * bow;
      p.lShoulderZ = -0.85 * bow + wobble;
      p.rShoulderZ = 0.85 * bow - wobble;
      p.blushAmount = 0.65 * bow;
      p.expression = 'blush';
      break;
    }
    case 'lv3_sleep_flop': {
      const br = Math.sin(t * 1.7);
      p.rootY = -0.14;
      p.lHipX = -0.75;
      p.rHipX = -0.75;
      p.spinePitch = 0.18 + br * 0.05;
      p.headPitch = 0.30 + br * 0.06;
      p.headRoll = 0.18;
      p.zzzWeight = 0.92;
      p.expression = 'sleepy';
      break;
    }
    case 'lv3_snack_munch': {
      const munch = Math.abs(Math.sin(t * 7.2));
      p.lShoulderX = -1.15;
      p.rShoulderX = -1.15;
      p.lShoulderZ = 0.28;
      p.rShoulderZ = -0.28;
      p.lElbowX = -1.15 + munch * 0.18;
      p.rElbowX = -1.15 + munch * 0.18;
      p.headPitch = 0.08 + munch * 0.08;
      p.expression = 'happy';
      break;
    }
    case 'lv3_rain_hop': {
      const hop = Math.abs(Math.sin(t * 5.4));
      p.rootY = hop * 0.18;
      p.lShoulderZ = -1.1 - hop * 0.35;
      p.rShoulderZ = 1.1 + hop * 0.35;
      p.lKneeX = hop * 0.38;
      p.rKneeX = hop * 0.38;
      p.scarfWindBoost = 0.65;
      p.expression = 'happy';
      break;
    }
    case 'lv3_sparkle_spin': {
      p.rootYaw = phase * TAU * 2;
      p.rootY = Math.sin(phase * Math.PI) * 0.24;
      p.lShoulderZ = -1.85;
      p.rShoulderZ = 1.85;
      p.scarfWindBoost = 1.0;
      p.sparkleWeight = 0.95 * env;
      p.expression = 'proud';
      break;
    }
    case 'lv3_alarm_ring': {
      const sh = Math.sin(t * 20) * env;
      p.lShoulderZ = -2.0 + sh * 0.3;
      p.rShoulderZ = 2.0 - sh * 0.3;
      p.rootY = Math.abs(sh) * 0.14;
      p.sparkleWeight = 0.8 * env;
      p.expression = 'surprised';
      break;
    }
    case 'lv3_hero_stumble': {
      const poseEnv = pulse(phase, 0.05, 0.35, 0.65);
      const slip = pulse(phase, 0.60, 0.78, 0.96);
      p.rShoulderZ = 2.2 * poseEnv + 0.8 * slip;
      p.lShoulderZ = -0.9 * poseEnv - 1.3 * slip;
      p.spineRoll = 0.24 * slip;
      p.scarfWindBoost = 0.9;
      p.sparkleWeight = 0.7 * poseEnv;
      p.expression = slip > 0.25 ? 'surprised' : 'proud';
      break;
    }
  }
}

function evaluateLv4Pose(id: string, t: number, phase: number, p: StagePose): void {
  const env = bell(phase, 0.16, 0.84);
  switch (id) {
    case 'lv4_oversized_shades': {
      const push = pulse(phase, 0.42, 0.60, 0.82);
      p.sunglassesWeight = env;
      p.rShoulderX = lerp(0.08, -1.25, push);
      p.rShoulderZ = lerp(0.20, -0.18, push);
      p.rElbowX = lerp(-0.44, -1.35, push);
      p.headPitch = -0.08 * env + 0.14 * (1 - push) * env;
      p.headRoll = -0.10 * env;
      p.expression = push > 0.3 ? 'surprised' : 'cool';
      break;
    }
    case 'lv4_pocket_swagger': {
      const sw = Math.sin(t * 2.8);
      const trip = Math.pow(Math.max(0, Math.sin(t * 1.4)), 6);
      p.rootX = sw * 0.08;
      p.pelvisRoll = -sw * 0.08;
      p.spineRoll = sw * 0.10 + trip * 0.22;
      p.headYaw = -sw * 0.18;
      p.lShoulderZ = -0.14;
      p.rShoulderZ = 0.14;
      p.lElbowX = -0.62;
      p.rElbowX = -0.62;
      p.expression = trip > 0.35 ? 'surprised' : 'smirk';
      break;
    }
    case 'lv4_kick_pebble_shy': {
      const kick = Math.sin(t * 4.5) * env;
      p.headPitch = 0.24 * env;
      p.headYaw = -0.22 * env;
      p.rHipX = -0.35 * Math.max(0, kick);
      p.rKneeX = 0.28 * Math.max(0, -kick);
      p.blushAmount = 0.85 * env;
      p.eyeLookX = -0.45 * env;
      p.eyeLookY = -0.45 * env;
      p.expression = 'blush';
      break;
    }
    case 'lv4_baby_moonwalk': {
      const cyc = t * 4.6;
      const slide = Math.sin(cyc);
      p.rootX = slide * 0.16;
      p.rootYaw = 0.35;
      p.lHipX = slide * 0.42;
      p.rHipX = -slide * 0.42;
      p.lKneeX = Math.max(0, slide) * 0.45;
      p.rKneeX = Math.max(0, -slide) * 0.45;
      p.lShoulderX = -slide * 0.45;
      p.rShoulderX = slide * 0.45;
      p.headPitch = -0.06;
      p.sparkleWeight = 0.45;
      p.expression = 'cool';
      break;
    }
    case 'lv4_holo_poke': {
      const poke = Math.sin(t * 7.2);
      p.rootY = 0.07 + Math.abs(poke) * 0.04;
      p.lAnkleX = 0.24;
      p.rAnkleX = 0.24;
      p.rShoulderX = -1.22 + poke * 0.16;
      p.rElbowX = -0.35;
      p.holoLaptopWeight = 1.0;
      p.expression = 'focused';
      break;
    }
    case 'lv4_cape_pose': {
      p.lShoulderX = -0.95 * env;
      p.lShoulderZ = 0.28 * env;
      p.lElbowX = -1.15 * env;
      p.rShoulderZ = 1.65 * env;
      p.rootYaw = -0.26 * env;
      p.headPitch = -0.18 * env;
      p.sparkleWeight = 0.85 * env;
      p.expression = 'proud';
      break;
    }
    case 'lv4_cover_face_cringe': {
      p.lShoulderX = -1.42 * env;
      p.rShoulderX = -1.42 * env;
      p.lShoulderZ = 0.35 * env;
      p.rShoulderZ = -0.35 * env;
      p.lElbowX = -1.32 * env;
      p.rElbowX = -1.32 * env;
      p.rootYaw = Math.sin(phase * TAU * 1.5) * 0.65;
      p.blushAmount = 0.95 * env;
      p.expression = 'blush';
      break;
    }
    case 'lv4_hoodie_pull': {
      const tug = Math.sin(phase * Math.PI * 3) * env;
      p.lShoulderX = -0.82 * env;
      p.rShoulderX = -0.82 * env;
      p.lShoulderZ = 0.24 * env;
      p.rShoulderZ = -0.24 * env;
      p.lElbowX = -1.05 + tug * 0.22;
      p.rElbowX = -1.05 - tug * 0.22;
      p.headPitch = -0.10 * env;
      p.expression = 'cool';
      break;
    }
    case 'lv4_fist_pump_hop': {
      const hop = Math.abs(Math.sin(phase * Math.PI * 2));
      p.rootY = hop * 0.28;
      p.rShoulderZ = 2.15 * hop + 0.35;
      p.rShoulderX = -0.45 * hop;
      p.lShoulderZ = -0.85;
      p.sparkleWeight = 0.78 * hop;
      p.expression = 'happy';
      break;
    }
    case 'lv4_cool_lean_slip': {
      const lean = pulse(phase, 0.05, 0.38, 0.62);
      const slip = pulse(phase, 0.58, 0.76, 0.96);
      p.spineRoll = 0.22 * lean - 0.32 * slip;
      p.rootX = 0.12 * lean - 0.18 * slip;
      p.lShoulderZ = -1.4 * slip - 0.3;
      p.rShoulderZ = 1.4 * slip + 0.3;
      p.expression = slip > 0.25 ? 'tsundere' : 'cool';
      break;
    }
    case 'lv4_peace_wink': {
      p.rShoulderX = -1.15 * env;
      p.rShoulderZ = 0.72 * env;
      p.rElbowX = -1.15 * env;
      p.headRoll = -0.18 * env;
      p.headYaw = 0.14 * env;
      p.sparkleWeight = 0.65 * env;
      p.expression = 'whisper';
      break;
    }
    case 'lv4_air_drums': {
      const d = Math.sin(t * 14.5);
      p.lShoulderX = -0.85 + d * 0.45;
      p.rShoulderX = -0.85 - d * 0.45;
      p.lElbowX = -0.95 + d * 0.3;
      p.rElbowX = -0.95 - d * 0.3;
      p.headPitch = Math.abs(d) * 0.14;
      p.rootY = Math.abs(d) * 0.06;
      p.sparkleWeight = 0.45;
      p.expression = 'happy';
      break;
    }
    case 'lv4_calendar_tap': {
      const tap = Math.sin(t * 7.5);
      p.rShoulderX = -1.12 + tap * 0.16;
      p.rElbowX = -0.45;
      p.holoLaptopWeight = 0.92 * env;
      p.expression = 'focused';
      break;
    }
    case 'lv4_browser_fling': {
      const fling = pulse(phase, 0.18, 0.50, 0.88);
      p.rShoulderX = lerp(-0.4, -1.25, fling);
      p.rShoulderZ = lerp(-0.35, 1.35, fling);
      p.rElbowX = lerp(-1.1, -0.2, fling);
      p.spineYaw = lerp(-0.28, 0.32, fling);
      p.holoLaptopWeight = 0.85 * fling;
      p.sparkleWeight = 0.75 * fling;
      p.expression = 'cool';
      break;
    }
    case 'lv4_sleepy_hood': {
      const br = Math.sin(t * 1.6);
      p.spinePitch = 0.16 + br * 0.04;
      p.headPitch = 0.28 + br * 0.06;
      p.lShoulderZ = 0.18;
      p.rShoulderZ = -0.18;
      p.lElbowX = -0.95;
      p.rElbowX = -0.95;
      p.zzzWeight = 0.9;
      p.expression = 'sleepy';
      break;
    }
    case 'lv4_hero_pose': {
      p.rootYaw = -0.24 * env;
      p.lShoulderZ = -0.68 * env;
      p.lElbowX = -1.05 * env;
      p.rShoulderZ = 0.68 * env;
      p.rElbowX = -1.05 * env;
      p.headPitch = -0.12 * env;
      p.sparkleWeight = 0.65 * env;
      p.expression = 'proud';
      break;
    }
  }
}

function evaluateLv5PhonePose(id: string, t: number, phase: number, p: StagePose): void {
  const env = bell(phase, 0.16, 0.84);
  switch (id) {
    case 'lv5_summon_browser': {
      const sweep = pulse(phase, 0.12, 0.48, 0.88);
      p.lShoulderX = lerp(0.08, -1.12, sweep);
      p.lShoulderZ = lerp(-0.2, -1.25, sweep);
      p.rShoulderX = lerp(0.08, -1.12, sweep);
      p.rShoulderZ = lerp(0.2, 1.25, sweep);
      p.holoLaptopWeight = 1.0 * sweep;
      p.sparkleWeight = 0.65 * sweep;
      p.scarfWindBoost = 0.85 * sweep;
      p.expression = 'cool';
      break;
    }
    case 'lv5_calendar_stamp': {
      const lift = pulse(phase, 0.08, 0.34, 0.52);
      const stamp = pulse(phase, 0.48, 0.62, 0.88);
      p.rShoulderX = -1.35 * lift - 0.85 * stamp;
      p.rShoulderZ = 0.45 * lift + 0.12 * stamp;
      p.rElbowX = -0.95 * lift - 0.35 * stamp;
      p.holoLaptopWeight = 0.92 * env;
      p.sparkleWeight = 0.72 * stamp;
      p.expression = 'focused';
      break;
    }
    case 'lv5_sms_radar': {
      const scan = Math.sin(t * 2.8);
      p.rShoulderX = -1.15;
      p.rShoulderZ = 0.25 + scan * 0.25;
      p.rElbowX = -0.82;
      p.headYaw = scan * 0.32;
      p.magnifierWeight = 0.95;
      p.holoLaptopWeight = 0.65;
      p.expression = 'focused';
      break;
    }
    case 'lv5_alarm_snap': {
      const snap = pulse(phase, 0.34, 0.52, 0.82);
      p.rShoulderX = -1.05 * env;
      p.rShoulderZ = 0.82 * env;
      p.rElbowX = -0.95 * env;
      p.rHandPitch = -0.45 * snap;
      p.sparkleWeight = 0.95 * snap;
      p.scarfWindBoost = 0.65 * snap;
      p.expression = 'cool';
      break;
    }
    case 'lv5_camera_snap': {
      const flash = pulse(phase, 0.45, 0.56, 0.74);
      p.lShoulderX = -1.25 * env;
      p.rShoulderX = -1.25 * env;
      p.lShoulderZ = 0.32 * env;
      p.rShoulderZ = -0.32 * env;
      p.lElbowX = -1.22 * env;
      p.rElbowX = -1.22 * env;
      p.headRoll = -0.14 * env;
      p.sparkleWeight = 1.0 * flash;
      p.expression = 'happy';
      break;
    }
    case 'lv5_battery_charge': {
      const br = Math.sin(t * 2.0);
      p.spinePitch = 0.14 + br * 0.04;
      p.headPitch = 0.22 + br * 0.05;
      p.emberWeight = 0.65 + br * 0.2;
      p.zzzWeight = 0.65;
      p.expression = 'sleepy';
      break;
    }
    case 'lv5_night_yawn_scold': {
      const yawn = pulse(phase, 0.08, 0.34, 0.56);
      const scold = pulse(phase, 0.52, 0.72, 0.94);
      p.lShoulderX = -1.15 * yawn;
      p.lElbowX = -1.2 * yawn;
      p.rShoulderX = -1.18 * scold;
      p.rElbowX = -0.35 * scold;
      p.rHandPitch = Math.sin(t * 11) * 0.25 * scold;
      p.zzzWeight = 0.55 * yawn;
      p.expression = scold > 0.25 ? 'tsundere' : 'sleepy';
      break;
    }
    case 'lv5_bug_bandaid': {
      const sh = Math.sin(t * 9.0);
      p.rShoulderX = -1.38;
      p.rShoulderZ = 0.25;
      p.rElbowX = -1.32;
      p.headRoll = 0.14 + sh * 0.06;
      p.holoLaptopWeight = 0.72;
      p.expression = 'surprised';
      break;
    }
    case 'lv5_coffee_toast': {
      p.rShoulderX = -1.15 * env;
      p.rShoulderZ = 0.28 * env;
      p.rElbowX = -0.82 * env;
      p.headPitch = -0.08 * env;
      p.headRoll = -0.10 * env;
      p.sparkleWeight = 0.45 * env;
      p.expression = 'cool';
      break;
    }
    case 'lv5_map_compass': {
      const scan = Math.sin(t * 3.0);
      p.lShoulderX = -0.95 * env;
      p.lElbowX = -1.05 * env;
      p.rShoulderX = -1.12 * env;
      p.rShoulderZ = (0.35 + scan * 0.35) * env;
      p.holoLaptopWeight = 0.75 * env;
      p.expression = 'focused';
      break;
    }
    case 'lv5_phone_call_cool': {
      p.rShoulderX = -1.25;
      p.rShoulderZ = 0.22;
      p.rElbowX = -1.38;
      p.lShoulderZ = -0.45;
      p.lElbowX = -0.85;
      p.headRoll = -0.14;
      p.headYaw = Math.sin(t * 1.4) * 0.14;
      p.expression = 'smirk';
      break;
    }
    case 'lv5_headline_news': {
      p.lShoulderX = -1.05 * env;
      p.lShoulderZ = -0.85 * env;
      p.rShoulderX = -1.05 * env;
      p.rShoulderZ = 0.85 * env;
      p.holoLaptopWeight = 1.0 * env;
      p.sparkleWeight = 0.62 * env;
      p.expression = 'proud';
      break;
    }
    case 'lv5_sandbox_forge': {
      const type = Math.sin(t * 12);
      p.lShoulderX = -0.95 + type * 0.16;
      p.rShoulderX = -0.95 - type * 0.16;
      p.lElbowX = -0.95;
      p.rElbowX = -0.95;
      p.holoLaptopWeight = 1.0;
      p.emberWeight = 0.75;
      p.sparkleWeight = 0.55;
      p.scarfWindBoost = 0.7;
      p.expression = 'focused';
      break;
    }
    case 'lv5_evolution_flex': {
      p.rootY = Math.sin(phase * Math.PI) * 0.18;
      p.lShoulderZ = -1.45 * env;
      p.rShoulderZ = 1.45 * env;
      p.lElbowX = -1.35 * env;
      p.rElbowX = -1.35 * env;
      p.emberWeight = 0.9 * env;
      p.sparkleWeight = 1.0 * env;
      p.scarfWindBoost = 1.0 * env;
      p.expression = 'proud';
      break;
    }
    case 'lv5_rain_shield': {
      p.rShoulderX = -1.25;
      p.rShoulderZ = 0.45;
      p.rElbowX = -0.75;
      p.shieldWeight = 0.82;
      p.expression = 'cool';
      break;
    }
    case 'lv5_spotlight_bow': {
      const bow = bell(phase, 0.22, 0.78);
      p.spinePitch = 0.44 * bow;
      p.headPitch = 0.22 * bow;
      p.rShoulderX = -0.85 * bow;
      p.rShoulderZ = -0.38 * bow;
      p.lShoulderZ = -1.05 * bow;
      p.sparkleWeight = 0.85 * bow;
      p.scarfWindBoost = 0.7 * bow;
      p.expression = 'happy';
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Unified Stage-Aware Pose Evaluator
// ---------------------------------------------------------------------------

/**
 * Evaluates a continuous, zero-NaN `StagePose` for any stage (Lv.1 .. Lv.5) and actionId.
 */
export function evaluateStageActionPose(
  stageLevel: EvolutionStageLevel,
  actionId: string,
  t: number,
  phase01: number,
  audioLevel = 0
): StagePose {
  const safeT = Number.isFinite(t) ? t : 0;
  const phase = clamp(Number.isFinite(phase01) ? phase01 : 0, 0, 1);
  const safeAudio = clamp(Number.isFinite(audioLevel) ? audioLevel : 0, 0, 1);
  const resolved = resolveStageActionId(stageLevel, actionId);

  // Lv.5 / Lv.4 base actions from existing 84-action engine
  if (!(resolved in STAGE_EXTRA_META_MAP) && resolved in ACTION_META_MAP) {
    const base = evaluateActionPose(resolved as MossActionId, safeT, phase, 1.0);
    return {
      ...base,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
      ahogeTilt: Math.sin(safeT * 2.8) * 0.18,
      tipWiggle: Math.sin(safeT * 2.4) * 0.15,
    };
  }

  const p = createNeutralStagePose();
  const meta = STAGE_EXTRA_META_MAP[resolved];
  if (meta) {
    p.expression = meta.defaultExpression;
  }

  if (resolved.startsWith('lv1_')) {
    evaluateLv1Pose(resolved, safeT, phase, p);
  } else if (resolved.startsWith('lv2_')) {
    evaluateLv2Pose(resolved, safeT, phase, p);
  } else if (resolved.startsWith('lv3_')) {
    evaluateLv3Pose(resolved, safeT, phase, p);
  } else if (resolved.startsWith('lv4_')) {
    evaluateLv4Pose(resolved, safeT, phase, p);
  } else if (resolved.startsWith('lv5_')) {
    evaluateLv5PhonePose(resolved, safeT, phase, p);
  }

  // Subtle live audio bounce resonance on all stages (extra bouncy on Lv.1/Lv.2 jelly!)
  if (safeAudio > 0.05) {
    const jellyBoost = stageLevel <= 2 ? 0.08 : 0.025;
    p.scaleY *= 1 + safeAudio * jellyBoost;
    const inv = 1 / Math.sqrt(1 + safeAudio * jellyBoost);
    p.scaleX *= inv;
    p.scaleZ *= inv;
    p.tipWiggle += Math.sin(safeT * 14) * safeAudio * 0.35;
    p.ahogeTilt += Math.cos(safeT * 13) * safeAudio * 0.35;
  }

  return p;
}

// ---------------------------------------------------------------------------
// Stage-Aware Semantic Speech Combos, Showcases & Living Idle Picker
// ---------------------------------------------------------------------------

/**
 * Builds a fluid 2-to-4-beat speech combo strictly respecting `stageLevel` anatomy!
 * NEVER picks arm-waving actions for Lv.1 or Lv.2!
 */
export function buildStageSpeechCombo(
  stageLevel: EvolutionStageLevel,
  input: ContextIntentInput
): string[] {
  const combined = `${input.text ?? ''} ${input.userText ?? ''}`.trim();
  const mood = (input.mood ?? '').toLowerCase();
  const seed = `${stageLevel}|${combined}|${mood}|${input.toolTrace?.length ?? 0}`;
  const hash = stableHash(seed);

  const hasBrowserTool = Boolean(
    input.toolTrace?.some((tr) => /browser|search|news|card/i.test(tr.tool))
  );
  const hasCalendarTool = Boolean(
    input.toolTrace?.some((tr) => /calendar|todo|task/i.test(tr.tool))
  );
  const hasAlarmTool = Boolean(input.toolTrace?.some((tr) => /alarm|timer|clock/i.test(tr.tool)));
  const hasSmsTool = Boolean(input.toolTrace?.some((tr) => /sms|express|flight/i.test(tr.tool)));
  const hasSandboxTool = Boolean(input.toolTrace?.some((tr) => /sandbox|repair|html/i.test(tr.tool)));

  const isNews = hasBrowserTool || /新闻|热搜|搜索|查一下|看看|网页|头条|news/i.test(combined);
  const isCalendar = hasCalendarTool || /日历|日程|提醒|待办|会议|安排/i.test(combined);
  const isAlarm = hasAlarmTool || /闹钟|计时|叫醒|定时/i.test(combined);
  const isSleepy = /晚安|好困|睡觉|累|低电|充电|sleep|tired/i.test(combined);
  const isRain = /下雨|暴雨|带伞|天气|雨/i.test(combined);
  const isGreet = /你好|早安|哈喽|hello|hi|嗨|在吗/i.test(combined);
  const isPraise = /厉害|真棒|可爱|谢谢|喜欢|爱|表扬|夸|开心/i.test(combined);
  const isTsundere = mood === 'tsundere' || /哼|才不是|笨蛋|生气|坏|讨厌/i.test(combined);

  if (stageLevel === 1) {
    const seq: string[] = [];
    if (isNews || isCalendar || isAlarm) {
      seq.push('lv1_headbutt_card', 'lv1_spark_think', 'lv1_proud_puff');
    } else if (isRain) {
      seq.push('lv1_rain_leaf', 'lv1_giggle_hop');
    } else if (isSleepy) {
      seq.push('lv1_sleepy_sway', 'lv1_nap_bubble');
    } else if (isGreet) {
      seq.push('lv1_jelly_bounce', 'lv1_happy_wiggle');
    } else if (isPraise) {
      seq.push('lv1_heart_pop', 'lv1_giggle_hop', 'lv1_nuzzle_ground');
    } else if (isTsundere) {
      seq.push('lv1_squish_pancake', 'lv1_peek_shy');
    } else {
      const openers = ['lv1_giggle_hop', 'lv1_nod_bouncy', 'lv1_wobble_lean', 'lv1_curious_orbit'];
      const closers = ['lv1_happy_wiggle', 'lv1_proud_puff', 'lv1_jelly_bounce', 'lv1_heart_pop'];
      seq.push(openers[hash % openers.length], closers[(hash >> 3) % closers.length]);
    }
    return seq;
  }

  if (stageLevel === 2) {
    const seq: string[] = [];
    if (isNews || isCalendar) {
      seq.push('lv2_headbutt_launch', 'lv2_turbo_spin', 'lv2_showoff_tilt');
    } else if (isAlarm) {
      seq.push('lv2_alarm_jolt', 'lv2_ahoge_whip');
    } else if (isSleepy) {
      seq.push('lv2_sleep_snore', 'lv2_fang_smirk');
    } else if (isGreet) {
      seq.push('lv2_greeting_hop', 'lv2_cheeky_wink');
    } else if (isPraise) {
      seq.push('lv2_boast_swell', 'lv2_victory_spiral', 'lv2_ahoge_whip');
    } else if (isTsundere) {
      seq.push('lv2_puff_angry', 'lv2_tongue_tease');
    } else {
      const openers = ['lv2_fang_smirk', 'lv2_ahoge_whip', 'lv2_music_groove', 'lv2_question_bounce'];
      const closers = ['lv2_showoff_tilt', 'lv2_cheeky_wink', 'lv2_flame_spark', 'lv2_boast_swell'];
      seq.push(openers[hash % openers.length], closers[(hash >> 3) % closers.length]);
    }
    return seq;
  }

  if (stageLevel === 3) {
    const seq: string[] = [];
    if (isNews) {
      seq.push('lv3_magnifier_search', 'lv3_push_window', 'lv3_clap_tiny_hands');
    } else if (isCalendar) {
      seq.push('lv3_notebook_write', 'lv3_salute_wobble', 'lv3_sit_pant_sweat');
    } else if (isAlarm) {
      seq.push('lv3_carry_clock', 'lv3_alarm_ring');
    } else if (isRain) {
      seq.push('lv3_rain_hop', 'lv3_scarf_flutter');
    } else if (isSleepy) {
      seq.push('lv3_stretch_stubby', 'lv3_sleep_flop');
    } else if (isGreet) {
      seq.push('lv3_wave_both', 'lv3_happy_march');
    } else if (isPraise) {
      seq.push('lv3_jump_cheer', 'lv3_shy_hide_face', 'lv3_hug_air');
    } else if (isTsundere) {
      seq.push('lv3_pout_kick', 'lv3_scarf_flutter');
    } else {
      const openers = ['lv3_point_sky', 'lv3_phone_deliver', 'lv3_clap_tiny_hands', 'lv3_scarf_flutter'];
      const closers = ['lv3_salute_wobble', 'lv3_dance_waddle', 'lv3_sparkle_spin', 'lv3_happy_march'];
      seq.push(openers[hash % openers.length], closers[(hash >> 3) % closers.length]);
    }
    return seq;
  }

  if (stageLevel === 4) {
    const seq: string[] = [];
    if (isNews) {
      seq.push('lv4_holo_poke', 'lv4_browser_fling', 'lv4_oversized_shades');
    } else if (isCalendar || isAlarm) {
      seq.push('lv4_calendar_tap', 'lv4_hero_pose');
    } else if (isSleepy) {
      seq.push('lv4_sleepy_hood', 'stretch_yawn');
    } else if (isGreet) {
      seq.push('lv4_peace_wink', 'lv4_pocket_swagger');
    } else if (isPraise) {
      seq.push('lv4_kick_pebble_shy', 'lv4_fist_pump_hop', 'lv4_cover_face_cringe');
    } else if (isTsundere) {
      seq.push('tsundere_hmph', 'lv4_hoodie_pull');
    } else {
      const openers = ['lv4_pocket_swagger', 'lv4_cape_pose', 'lv4_oversized_shades', 'talk_gesture'];
      const closers = ['lv4_peace_wink', 'lv4_hero_pose', 'lv4_hoodie_pull', 'finger_gun_wink'];
      seq.push(openers[hash % openers.length], closers[(hash >> 3) % closers.length]);
    }
    return seq;
  }

  // Lv.5: blend new phone-life moves seamlessly with our 84-action engine!
  if (hasSandboxTool) return ['lv5_sandbox_forge', 'lv5_evolution_flex', 'cool_shades'];
  if (hasSmsTool) return ['lv5_sms_radar', 'lv5_headline_news', 'thumbs_up'];
  if (isNews) return ['lv5_summon_browser', 'lv5_headline_news', 'finger_gun_wink'];
  if (isCalendar) return ['lv5_calendar_stamp', 'check_list', 'thumbs_up'];
  if (isAlarm) return ['lv5_alarm_snap', 'check_watch', 'cool_shades'];
  if (isRain) return ['lv5_rain_shield', 'umbrella_rain'];
  if (isSleepy) return ['lv5_night_yawn_scold', 'lv5_battery_charge'];

  return buildSpeechCombo(input);
}

/**
 * Builds a varied, non-repeating showcase sequence for `stageLevel`.
 */
export function buildStageShowcaseCombo(
  stageLevel: EvolutionStageLevel,
  count = 6
): string[] {
  if (stageLevel === 5) {
    const safeCount = clamp(Math.floor(count), 1, 12);
    const phonePick = LV5_PHONE_ACTIONS[Math.floor(Math.random() * LV5_PHONE_ACTIONS.length)].id;
    const base = buildRandomShowcaseCombo(Math.max(1, safeCount - 1));
    return [phonePick, ...base].slice(0, safeCount);
  }

  const catalog = getStageActionCatalog(stageLevel);
  const safeCount = clamp(Math.floor(count), 1, catalog.length);
  const pool = catalog.map((c) => c.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, safeCount);
}

/**
 * Picks the next organic living idle action for `stageLevel`.
 * When `lowBattery === true`, heavily biases toward adorable sleepy/melting animations!
 */
export function pickStageIdleAction(
  stageLevel: EvolutionStageLevel,
  prev?: string,
  lowBattery = false
): string {
  if (lowBattery) {
    const lowPools: Record<EvolutionStageLevel, readonly string[]> = {
      1: ['lv1_low_battery_melt', 'lv1_sleepy_sway', 'lv1_nap_bubble'],
      2: ['lv2_sleep_snore', 'lv1_low_battery_melt'],
      3: ['lv3_sleep_flop', 'lv3_sit_pant_sweat', 'lv3_stretch_stubby'],
      4: ['lv4_sleepy_hood', 'sleepy_doze'],
      5: ['lv5_battery_charge', 'sleepy_doze', 'lv5_night_yawn_scold'],
    };
    const pool = lowPools[stageLevel];
    const filtered = pool.filter((id) => id !== prev);
    const list = filtered.length > 0 ? filtered : pool;
    return list[Math.floor(Math.random() * list.length)];
  }

  if (stageLevel === 5) {
    return pickNextIdleAction(prev as MossActionId | undefined);
  }

  const idlePools: Record<1 | 2 | 3 | 4, readonly string[]> = {
    1: [
      'lv1_jelly_bounce',
      'lv1_wobble_lean',
      'lv1_tip_radar',
      'lv1_stretch_tall',
      'lv1_happy_wiggle',
      'lv1_curious_orbit',
      'lv1_nap_bubble',
    ],
    2: [
      'lv2_fang_smirk',
      'lv2_ahoge_whip',
      'lv2_question_bounce',
      'lv2_music_groove',
      'lv2_snack_chomp',
      'lv2_showoff_tilt',
      'lv2_flame_spark',
    ],
    3: [
      'lv3_happy_march',
      'lv3_scarf_flutter',
      'lv3_tiptoe_peek',
      'lv3_stretch_stubby',
      'lv3_dance_waddle',
      'lv3_snack_munch',
    ],
    4: [
      'lv4_pocket_swagger',
      'lv4_hoodie_pull',
      'lv4_oversized_shades',
      'lv4_baby_moonwalk',
      'lv4_hero_pose',
      'idle_breathe',
      'heel_bounce',
    ],
  };

  const pool = idlePools[stageLevel];
  const filtered = pool.filter((id) => id !== prev);
  const list = filtered.length > 0 ? filtered : pool;
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * Selects the default live mood action appropriate for `stageLevel`.
 */
export function selectStageMoodDefaultAction(
  stageLevel: EvolutionStageLevel,
  mood: string,
  micLevel: number,
  currentIdle: string
): string {
  switch (mood) {
    case 'listening':
      if (stageLevel === 1) return micLevel > 0.35 ? 'lv1_tip_radar' : 'lv1_hop_listen';
      if (stageLevel === 2) return 'lv2_question_bounce';
      if (stageLevel === 3) return 'lv3_tiptoe_peek';
      if (stageLevel === 4) return 'lean_in';
      return micLevel > 0.35 ? 'cup_ear' : 'lean_in';
    case 'thinking':
      if (stageLevel === 1) return 'lv1_spark_think';
      if (stageLevel === 2) return 'lv2_flame_spark';
      if (stageLevel === 3) return 'lv3_magnifier_search';
      if (stageLevel === 4) return 'lv4_holo_poke';
      return 'type_code';
    case 'speaking':
      if (stageLevel === 1) return 'lv1_giggle_hop';
      if (stageLevel === 2) return 'lv2_fang_smirk';
      if (stageLevel === 3) return 'lv3_point_sky';
      if (stageLevel === 4) return 'lv4_hero_pose';
      return 'talk_gesture';
    case 'tsundere':
      if (stageLevel === 1) return 'lv1_squish_pancake';
      if (stageLevel === 2) return 'lv2_puff_angry';
      if (stageLevel === 3) return 'lv3_pout_kick';
      return 'tsundere_hmph';
    case 'celebrate':
      if (stageLevel === 1) return 'lv1_cheer_firework';
      if (stageLevel === 2) return 'lv2_victory_spiral';
      if (stageLevel === 3) return 'lv3_jump_cheer';
      if (stageLevel === 4) return 'lv4_fist_pump_hop';
      return 'victory_jump';
    default:
      return currentIdle;
  }
}

/**
 * Stage-aware tactile touch choreography (head pat, body poke, double-tap flourish, spin dizzy).
 */
export function getStageTouchAction(
  stageLevel: EvolutionStageLevel,
  kind: 'head_pat' | 'body_poke' | 'double_tap' | 'dizzy',
  cycle: number
): string {
  if (kind === 'dizzy') {
    if (stageLevel === 1) return 'lv1_spin_dizzy';
    if (stageLevel === 2) return 'lv2_dizzy_orbit';
    if (stageLevel === 3) return 'lv3_first_steps_trip';
    return 'dizzy_wobble';
  }
  if (kind === 'head_pat') {
    if (stageLevel === 1) return cycle % 2 === 0 ? 'lv1_squish_pancake' : 'lv1_peek_shy';
    if (stageLevel === 2) return cycle % 2 === 0 ? 'lv2_ahoge_whip' : 'lv2_cheeky_wink';
    if (stageLevel === 3) return 'lv3_shy_hide_face';
    if (stageLevel === 4) return 'lv4_kick_pebble_shy';
    return 'pat_head_shy';
  }
  if (kind === 'double_tap') {
    if (stageLevel === 1) return cycle % 2 === 0 ? 'lv1_cheer_firework' : 'lv1_roll_tumble';
    if (stageLevel === 2) return cycle % 2 === 0 ? 'lv2_victory_spiral' : 'lv2_slam_dust';
    if (stageLevel === 3) return cycle % 2 === 0 ? 'lv3_sparkle_spin' : 'lv3_jump_cheer';
    if (stageLevel === 4) return cycle % 2 === 0 ? 'lv4_cape_pose' : 'lv4_fist_pump_hop';
    return cycle % 2 === 0 ? 'spin_celebrate' : 'victory_jump';
  }
  // body_poke
  if (stageLevel === 1) {
    const picks = ['lv1_startled_boing', 'lv1_heart_pop', 'lv1_squish_pancake'];
    return picks[cycle % picks.length];
  }
  if (stageLevel === 2) {
    const picks = ['lv2_puff_angry', 'lv2_tongue_tease', 'lv2_dodge_left_right'];
    return picks[cycle % picks.length];
  }
  if (stageLevel === 3) {
    const picks = ['lv3_clap_tiny_hands', 'lv3_hug_air', 'lv3_pout_kick'];
    return picks[cycle % picks.length];
  }
  if (stageLevel === 4) {
    const picks = ['lv4_oversized_shades', 'lv4_peace_wink', 'lv4_cover_face_cringe'];
    return picks[cycle % picks.length];
  }
  const picks = ['startled_jump', 'finger_gun_wink', 'proud_flex'];
  return picks[cycle % picks.length];
}
