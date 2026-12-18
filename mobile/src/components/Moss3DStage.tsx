import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { MossMood } from '../types';
import type { EvolutionStageLevel } from '../core/evolutionTypes';
import { getLiveMicLevel, getLiveOutputAudioLevel } from '../core/voiceEngine';
import type { MossActionId } from '../core/actionChoreography';
import {
  TOTAL_EVOLUTION_ACTION_COUNT,
  createNeutralStagePose,
  evaluateStageActionPose,
  getStageActionMeta,
  getStageTouchAction,
  pickStageIdleAction,
  resolveStageActionId,
  selectStageMoodDefaultAction,
  type StagePose,
} from '../core/evolutionChoreography';
import {
  clamp,
  createStylizedToonGradientMap,
  disposeObjectTree,
  drawStageFace,
  lerp,
  sampleOrganicSpeech,
  smoothstep,
  type ArticulatedArmRig,
  type SharedStageMaterials,
  type StageCharacterRig,
} from './stages/stageFaceCanvas';
import {
  buildSpeciesStageRig,
  getSpeciesPlinthTintHex,
  normalizeStageSpeciesId,
  type ResolvedStageSpeciesId,
  type StageSpeciesId,
} from './stages/speciesRegistry';
import { createStudioEnvMap } from './stages/studioEnv';

export type MossActionOverride =
  | MossActionId
  | 'spin'
  | 'working'
  | 'flame'
  | 'sunglasses'
  | 'wave'
  | 'jump'
  | 'sleepy'
  | 'cool'
  | (string & {})
  | null;

export interface Moss3DStageProps {
  mood: MossMood;
  micLevel: number;
  strangerFlash: boolean;
  actionOverride: MossActionOverride;
  onActionDone?: () => void;
  onPoke: () => void;
  customGlbUrl?: string | null;
  activeActionLabel?: string;
  /** Multi-beat continuous choreography sequence (smoothly transitions across beats) */
  actionQueue?: readonly string[] | null;
  /** Fired only when the active choreographed action changes (never per-frame) */
  onActiveActionChange?: (actionId: string, label: string) => void;
  /** V3.0 Multi-Species Selector ('poop_cool' | 'cyber_cat' | 'storm_cloud', default 'poop_cool') */
  speciesId?: StageSpeciesId;
  /** V2.0 Evolution Stage Level (1..5, default 1) */
  stageLevel?: EvolutionStageLevel;
  /** Incrementing trigger/timestamp launching the 3.5s Fullscreen Evolution Particle Ceremony */
  evolvingTrigger?: number;
  /** Incrementing trigger/timestamp launching the 1.8s Onboarding Hatch Bounce-In Ceremony */
  hatchTrigger?: number;
  /** Toggles cute 3D forehead bandage + comic smoke puffs when HTML sandbox crashes */
  sandboxFault?: boolean;
  /** Biases living idle behavior toward sleepy/melting animations when phone battery < 20% */
  lowBattery?: boolean;
  /** Care interaction FX trigger (pet / feed / checkin) fired whenever `seq` changes */
  interactionEffect?: { type: 'pet' | 'feed' | 'checkin'; seq: number } | null;
}

/** Re-export total evolution action count (192+) */
export const MOSS_ACTION_COUNT = TOTAL_EVOLUTION_ACTION_COUNT;

interface Spring1D {
  value: number;
  velocity: number;
}

function stepSpring(s: Spring1D, target: number, stiffness: number, damping: number, dt: number): number {
  const force = (target - s.value) * stiffness;
  s.velocity = (s.velocity + force * dt) * Math.exp(-damping * dt);
  s.value += s.velocity * dt;
  return s.value;
}

function wrapAngleDelta(delta: number): number {
  let d = (delta + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

function dampStagePose(cur: StagePose, target: StagePose, dt: number, isSpinning360: boolean): void {
  const kRoot = 1 - Math.exp(-9.5 * dt);
  const kBody = 1 - Math.exp(-10.5 * dt);
  const kLimb = 1 - Math.exp(-13.5 * dt);
  const kProp = 1 - Math.exp(-9.0 * dt);
  const kFace = 1 - Math.exp(-12.0 * dt);

  cur.rootY = lerp(cur.rootY, target.rootY, kLimb);
  cur.rootX = lerp(cur.rootX, target.rootX, kRoot);
  cur.rootZ = lerp(cur.rootZ, target.rootZ, kRoot);
  if (isSpinning360) {
    cur.rootYaw = lerp(cur.rootYaw, target.rootYaw, 1 - Math.exp(-18 * dt));
  } else {
    const diff = wrapAngleDelta(target.rootYaw - cur.rootYaw);
    cur.rootYaw = wrapAngleDelta(cur.rootYaw + diff * kRoot);
  }
  cur.pelvisRoll = lerp(cur.pelvisRoll, target.pelvisRoll, kBody);
  cur.pelvisPitch = lerp(cur.pelvisPitch, target.pelvisPitch, kBody);
  cur.spinePitch = lerp(cur.spinePitch, target.spinePitch, kBody);
  cur.spineYaw = lerp(cur.spineYaw, target.spineYaw, kBody);
  cur.spineRoll = lerp(cur.spineRoll, target.spineRoll, kBody);
  cur.breathScale = lerp(cur.breathScale, target.breathScale, kBody);
  cur.headPitch = lerp(cur.headPitch, target.headPitch, kLimb);
  cur.headYaw = lerp(cur.headYaw, target.headYaw, kLimb);
  cur.headRoll = lerp(cur.headRoll, target.headRoll, kLimb);

  cur.lShoulderX = lerp(cur.lShoulderX, target.lShoulderX, kLimb);
  cur.lShoulderY = lerp(cur.lShoulderY, target.lShoulderY, kLimb);
  cur.lShoulderZ = lerp(cur.lShoulderZ, target.lShoulderZ, kLimb);
  cur.lElbowX = lerp(cur.lElbowX, target.lElbowX, kLimb);
  cur.lElbowZ = lerp(cur.lElbowZ, target.lElbowZ, kLimb);
  cur.lHandPitch = lerp(cur.lHandPitch, target.lHandPitch, kLimb);
  cur.lHandRoll = lerp(cur.lHandRoll, target.lHandRoll, kLimb);

  cur.rShoulderX = lerp(cur.rShoulderX, target.rShoulderX, kLimb);
  cur.rShoulderY = lerp(cur.rShoulderY, target.rShoulderY, kLimb);
  cur.rShoulderZ = lerp(cur.rShoulderZ, target.rShoulderZ, kLimb);
  cur.rElbowX = lerp(cur.rElbowX, target.rElbowX, kLimb);
  cur.rElbowZ = lerp(cur.rElbowZ, target.rElbowZ, kLimb);
  cur.rHandPitch = lerp(cur.rHandPitch, target.rHandPitch, kLimb);
  cur.rHandRoll = lerp(cur.rHandRoll, target.rHandRoll, kLimb);

  cur.lHipX = lerp(cur.lHipX, target.lHipX, kLimb);
  cur.lHipZ = lerp(cur.lHipZ, target.lHipZ, kLimb);
  cur.lKneeX = lerp(cur.lKneeX, target.lKneeX, kLimb);
  cur.lAnkleX = lerp(cur.lAnkleX, target.lAnkleX, kLimb);
  cur.rHipX = lerp(cur.rHipX, target.rHipX, kLimb);
  cur.rHipZ = lerp(cur.rHipZ, target.rHipZ, kLimb);
  cur.rKneeX = lerp(cur.rKneeX, target.rKneeX, kLimb);
  cur.rAnkleX = lerp(cur.rAnkleX, target.rAnkleX, kLimb);

  cur.sunglassesWeight = clamp(lerp(cur.sunglassesWeight, target.sunglassesWeight, kProp), 0, 1);
  cur.emberWeight = clamp(lerp(cur.emberWeight, target.emberWeight, kProp), 0, 1);
  cur.holoLaptopWeight = clamp(lerp(cur.holoLaptopWeight, target.holoLaptopWeight, kProp), 0, 1);
  cur.magnifierWeight = clamp(lerp(cur.magnifierWeight, target.magnifierWeight, kProp), 0, 1);
  cur.sparkleWeight = clamp(lerp(cur.sparkleWeight, target.sparkleWeight, kProp), 0, 1);
  cur.zzzWeight = clamp(lerp(cur.zzzWeight, target.zzzWeight, kProp), 0, 1);
  cur.shieldWeight = clamp(lerp(cur.shieldWeight, target.shieldWeight, kProp), 0, 1);
  cur.scarfWindBoost = clamp(lerp(cur.scarfWindBoost, target.scarfWindBoost, kProp), 0, 1);

  cur.expression = target.expression;
  cur.eyeLookX = clamp(lerp(cur.eyeLookX, target.eyeLookX, kFace), -1, 1);
  cur.eyeLookY = clamp(lerp(cur.eyeLookY, target.eyeLookY, kFace), -1, 1);
  cur.blushAmount = clamp(lerp(cur.blushAmount, target.blushAmount, kFace), 0, 1);
  cur.browTilt = clamp(lerp(cur.browTilt, target.browTilt, kFace), -1, 1);

  cur.scaleX = lerp(cur.scaleX, target.scaleX, kLimb);
  cur.scaleY = lerp(cur.scaleY, target.scaleY, kLimb);
  cur.scaleZ = lerp(cur.scaleZ, target.scaleZ, kLimb);
  cur.ahogeTilt = lerp(cur.ahogeTilt, target.ahogeTilt, kLimb);
  cur.tipWiggle = lerp(cur.tipWiggle, target.tipWiggle, kLimb);
}

// ---------------------------------------------------------------------------
// Stage Textures, Dynamic Day/Night Atmosphere & Camera Framing
// ---------------------------------------------------------------------------

type AtmosphereKey = 'morning' | 'day' | 'sunset' | 'night';

interface AtmospherePreset {
  key: AtmosphereKey;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  keyColor: THREE.Color;
  keyIntensity: number;
  fillColor: THREE.Color;
  fillIntensity: number;
  rimLeftColor: THREE.Color;
  rimLeftBase: number;
  rimRightColor: THREE.Color;
  rimRightBase: number;
  plinthBiasColor: THREE.Color;
  plinthBiasWeight: number;
  spotOpacityMul: number;
  envIntensity: number;
}

const ATMOSPHERE_PRESETS: Record<AtmosphereKey, AtmospherePreset> = {
  // 06:00 - 11:00: Morning Warm Gold
  morning: {
    key: 'morning',
    hemiSky: new THREE.Color(0xfff7e6),
    hemiGround: new THREE.Color(0x3a354c),
    hemiIntensity: 1.12,
    keyColor: new THREE.Color(0xffebd0),
    keyIntensity: 1.86,
    fillColor: new THREE.Color(0xffe6cc),
    fillIntensity: 0.62,
    rimLeftColor: new THREE.Color(0xff7e6b),
    rimLeftBase: 2.5,
    rimRightColor: new THREE.Color(0x52f2e8),
    rimRightBase: 2.3,
    plinthBiasColor: new THREE.Color(0xffd28a),
    plinthBiasWeight: 0.24,
    spotOpacityMul: 1.04,
    envIntensity: 0.80,
  },
  // 11:00 - 17:00: Crisp Studio Day
  day: {
    key: 'day',
    hemiSky: new THREE.Color(0xfff9f3),
    hemiGround: new THREE.Color(0x2a2f46),
    hemiIntensity: 1.08,
    keyColor: new THREE.Color(0xfff6ee),
    keyIntensity: 1.78,
    fillColor: new THREE.Color(0xdaf3ff),
    fillIntensity: 0.56,
    rimLeftColor: new THREE.Color(0xff4a5c),
    rimLeftBase: 2.65,
    rimRightColor: new THREE.Color(0x42ecff),
    rimRightBase: 2.45,
    plinthBiasColor: new THREE.Color(0xffffff),
    plinthBiasWeight: 0.08,
    spotOpacityMul: 1.0,
    envIntensity: 0.76,
  },
  // 17:00 - 20:00: Sunset Coral-Violet
  sunset: {
    key: 'sunset',
    hemiSky: new THREE.Color(0xffe4da),
    hemiGround: new THREE.Color(0x372448),
    hemiIntensity: 1.04,
    keyColor: new THREE.Color(0xffcfb2),
    keyIntensity: 1.70,
    fillColor: new THREE.Color(0xe0c4ff),
    fillIntensity: 0.64,
    rimLeftColor: new THREE.Color(0xff5277),
    rimLeftBase: 2.85,
    rimRightColor: new THREE.Color(0xa96eff),
    rimRightBase: 2.75,
    plinthBiasColor: new THREE.Color(0xff8fab),
    plinthBiasWeight: 0.28,
    spotOpacityMul: 1.06,
    envIntensity: 0.74,
  },
  // 20:00 - 06:00: Deep Cyberpunk Night
  night: {
    key: 'night',
    hemiSky: new THREE.Color(0xd6e8ff),
    hemiGround: new THREE.Color(0x161b30),
    hemiIntensity: 0.94,
    keyColor: new THREE.Color(0xe0f0ff),
    keyIntensity: 1.56,
    fillColor: new THREE.Color(0x8cd8ff),
    fillIntensity: 0.62,
    rimLeftColor: new THREE.Color(0xff3366),
    rimLeftBase: 3.1,
    rimRightColor: new THREE.Color(0x14f2ff),
    rimRightBase: 3.0,
    plinthBiasColor: new THREE.Color(0x56d8ff),
    plinthBiasWeight: 0.26,
    spotOpacityMul: 1.14,
    envIntensity: 0.72,
  },
};

function resolveAtmospherePreset(date: Date): AtmospherePreset {
  const h = date.getHours();
  if (h >= 6 && h < 11) return ATMOSPHERE_PRESETS.morning;
  if (h >= 11 && h < 17) return ATMOSPHERE_PRESETS.day;
  if (h >= 17 && h < 20) return ATMOSPHERE_PRESETS.sunset;
  return ATMOSPHERE_PRESETS.night;
}

function getStageCameraSpec(level: EvolutionStageLevel): { camY: number; lookY: number; camZ: number } {
  switch (level) {
    case 1:
      return { camY: 0.92, lookY: 0.44, camZ: 4.15 };
    case 2:
      return { camY: 1.08, lookY: 0.58, camZ: 4.65 };
    case 3:
      return { camY: 1.22, lookY: 0.74, camZ: 5.15 };
    case 4:
      return { camY: 1.38, lookY: 0.92, camZ: 5.72 };
    default:
      return { camY: 1.48, lookY: 1.05, camZ: 6.20 };
  }
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 120);
  g.addColorStop(0, 'rgba(3, 5, 10, 0.76)');
  g.addColorStop(0.45, 'rgba(5, 8, 15, 0.44)');
  g.addColorStop(0.78, 'rgba(6, 10, 18, 0.12)');
  g.addColorStop(1, 'rgba(6, 10, 18, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSpotlightTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255, 250, 244, 0.30)');
  g.addColorStop(0.28, 'rgba(242, 246, 255, 0.16)');
  g.addColorStop(0.65, 'rgba(204, 232, 255, 0.065)');
  g.addColorStop(0.92, 'rgba(176, 224, 255, 0.015)');
  g.addColorStop(1, 'rgba(176, 224, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSpotPoolTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 6, 128, 128, 124);
  g.addColorStop(0, 'rgba(255, 250, 244, 0.34)');
  g.addColorStop(0.5, 'rgba(210, 240, 255, 0.14)');
  g.addColorStop(1, 'rgba(180, 230, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createZzzTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 160, 160);
  const glow = ctx.createRadialGradient(80, 80, 8, 80, 80, 72);
  glow.addColorStop(0, 'rgba(84, 244, 255, 0.42)');
  glow.addColorStop(1, 'rgba(84, 244, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 160, 160);
  ctx.strokeStyle = '#241c38';
  ctx.lineWidth = 14;
  ctx.font = '900 94px "SF Pro Rounded", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText('Z', 80, 84);
  const grad = ctx.createLinearGradient(40, 34, 120, 126);
  grad.addColorStop(0, '#c8ffff');
  grad.addColorStop(0.55, '#58ecff');
  grad.addColorStop(1, '#ff7d96');
  ctx.fillStyle = grad;
  ctx.fillText('Z', 80, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHexShieldTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const traceHex = (x: number, y: number, r: number) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  traceHex(256, 256, 232);
  const bg = ctx.createLinearGradient(32, 32, 480, 480);
  bg.addColorStop(0, 'rgba(255, 72, 98, 0.32)');
  bg.addColorStop(0.5, 'rgba(18, 42, 74, 0.24)');
  bg.addColorStop(1, 'rgba(56, 236, 255, 0.34)');
  ctx.fillStyle = bg;
  ctx.fill();
  const rimGrad = ctx.createLinearGradient(32, 256, 480, 256);
  rimGrad.addColorStop(0, '#ff4d66');
  rimGrad.addColorStop(0.5, '#f0f8ff');
  rimGrad.addColorStop(1, '#4af0ff');
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 12;
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawHologramScreen(ctx: CanvasRenderingContext2D, t: number, actionId: string): void {
  const W = 512;
  const H = 320;
  ctx.clearRect(0, 0, W, H);
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, 'rgba(18, 224, 255, 0.28)');
  bg.addColorStop(0.55, 'rgba(10, 38, 72, 0.44)');
  bg.addColorStop(1, 'rgba(255, 75, 108, 0.26)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(10, 10, W - 20, H - 20, 26);
  ctx.fill();
  ctx.strokeStyle = 'rgba(110, 245, 255, 0.90)';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.fillStyle = 'rgba(225, 252, 255, 0.95)';
  ctx.font = 'bold 17px monospace';
  const title = /calendar|notebook/.test(actionId)
    ? 'MOSS // CALENDAR SYNC'
    : /browser|headline|card|window/.test(actionId)
      ? 'MOSS // LIVE STAGE FEED'
      : 'MOSS // AGENT CORE';
  ctx.fillText(title, 34, 46);

  for (let i = 0; i < 6; i++) {
    const y = 78 + i * 32;
    const pulse = 0.5 + 0.5 * Math.sin(t * 5.2 + i * 1.15);
    const barW = 85 + ((i * 53 + Math.floor(t * 32)) % 165);
    ctx.fillStyle =
      i % 3 === 0 ? 'rgba(255, 96, 120, 0.84)' : `rgba(88, 248, 255, ${0.44 + pulse * 0.46})`;
    ctx.beginPath();
    ctx.roundRect(36, y, barW, 13, 6);
    ctx.fill();
  }

  ctx.strokeStyle = '#62ffff';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(392, 174, 52, t * 2.8, t * 2.8 + Math.PI * 1.25);
  ctx.stroke();

  ctx.strokeStyle = '#ff5b73';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(392, 174, 34, -t * 3.6, -t * 3.6 + Math.PI * 0.95);
  ctx.stroke();
}

function createPlinthSheenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Soft studio reflection pool in center
  const centerGlow = ctx.createRadialGradient(128, 128, 8, 128, 128, 118);
  centerGlow.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
  centerGlow.addColorStop(0.45, 'rgba(255, 255, 255, 0.12)');
  centerGlow.addColorStop(0.78, 'rgba(255, 255, 255, 0.03)');
  centerGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle machined studio bevel specular ring
  const ringGrad = ctx.createRadialGradient(128, 128, 92, 128, 128, 122);
  ringGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  ringGrad.addColorStop(0.42, 'rgba(255, 255, 255, 0.42)');
  ringGrad.addColorStop(0.68, 'rgba(255, 255, 255, 0.16)');
  ringGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = ringGrad;
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function createCareHeartTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  const aura = ctx.createRadialGradient(64, 66, 6, 64, 66, 56);
  aura.addColorStop(0, 'rgba(255, 240, 248, 0.95)');
  aura.addColorStop(0.45, 'rgba(255, 138, 178, 0.55)');
  aura.addColorStop(1, 'rgba(255, 108, 148, 0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, 128, 128);

  ctx.save();
  ctx.translate(64, 68);
  ctx.beginPath();
  ctx.moveTo(0, 28);
  ctx.bezierCurveTo(-36, 4, -40, -30, -18, -32);
  ctx.bezierCurveTo(-4, -33, 0, -18, 0, -14);
  ctx.bezierCurveTo(0, -18, 4, -33, 18, -32);
  ctx.bezierCurveTo(40, -30, 36, 4, 0, 28);
  ctx.closePath();
  const fill = ctx.createLinearGradient(0, -32, 0, 28);
  fill.addColorStop(0, '#fff7fb');
  fill.addColorStop(0.45, '#ff9ec0');
  fill.addColorStop(1, '#ff5f8a');
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function createCareStarTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  const aura = ctx.createRadialGradient(64, 64, 4, 64, 64, 56);
  aura.addColorStop(0, 'rgba(255, 255, 255, 1)');
  aura.addColorStop(0.38, 'rgba(255, 232, 132, 0.65)');
  aura.addColorStop(1, 'rgba(255, 196, 64, 0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, 128, 128);

  ctx.save();
  ctx.translate(64, 64);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? 40 : 12;
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = '#fffef2';
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

// ---------------------------------------------------------------------------
// Optional GLB Humanoid Bone Detection & Hand Finger Articulation
// ---------------------------------------------------------------------------

interface BoundGlbBone {
  bone: THREE.Object3D;
  rest: THREE.Euler;
}

interface GlbRigBindings {
  hips?: BoundGlbBone;
  spine?: BoundGlbBone;
  neck?: BoundGlbBone;
  head?: BoundGlbBone;
  leftArm?: BoundGlbBone;
  rightArm?: BoundGlbBone;
  leftForeArm?: BoundGlbBone;
  rightForeArm?: BoundGlbBone;
  leftUpLeg?: BoundGlbBone;
  rightUpLeg?: BoundGlbBone;
  leftLeg?: BoundGlbBone;
  rightLeg?: BoundGlbBone;
}

function detectHumanoidBones(root: THREE.Object3D): GlbRigBindings {
  const b: GlbRigBindings = {};
  const set = (k: keyof GlbRigBindings, obj: THREE.Object3D) => {
    if (!b[k]) b[k] = { bone: obj, rest: obj.rotation.clone() };
  };
  root.traverse((obj) => {
    if (!obj.name) return;
    const n = obj.name.toLowerCase().replace(/^mixamorig[:_]?/, '').replace(/[^a-z0-9]/g, '');
    if (n === 'hips' || n === 'pelvis') set('hips', obj);
    else if (n === 'spine' || n === 'spine1' || n === 'spine2' || n === 'chest') set('spine', obj);
    else if (n === 'neck') set('neck', obj);
    else if (n === 'head') set('head', obj);
    else if (n === 'leftarm' || n === 'leftupperarm' || n === 'arml') set('leftArm', obj);
    else if (n === 'rightarm' || n === 'rightupperarm' || n === 'armr') set('rightArm', obj);
    else if (n === 'leftforearm' || n === 'leftlowerarm') set('leftForeArm', obj);
    else if (n === 'rightforearm' || n === 'rightlowerarm') set('rightForeArm', obj);
    else if (n === 'leftupleg' || n === 'leftthigh') set('leftUpLeg', obj);
    else if (n === 'rightupleg' || n === 'rightthigh') set('rightUpLeg', obj);
    else if (n === 'leftleg' || n === 'leftshin') set('leftLeg', obj);
    else if (n === 'rightleg' || n === 'rightshin') set('rightLeg', obj);
  });
  return b;
}

function applyFiveFingerPose(arm: ArticulatedArmRig, aid: string, side: -1 | 1, k: number): void {
  if (!arm.indexGroup || !arm.middleGroup || !arm.ringGroup || !arm.pinkyGroup || !arm.thumbGroup) {
    return;
  }
  let idxX = -0.34;
  let idxZ = 0;
  let midX = -0.44;
  let midZ = 0;
  let ringX = -0.54;
  let pinkX = -0.60;
  let thX = 0.28;
  let thZ = side * 0.62;

  if ((aid === 'peace_sign' || aid === 'lv4_peace_wink') && side === 1) {
    idxX = 0.04;
    idxZ = -0.18;
    midX = 0.04;
    midZ = 0.16;
    ringX = -1.42;
    pinkX = -1.48;
    thX = -0.78;
    thZ = 0.28;
  } else if (/point|finger_gun|eureka|calendar_tap|holo_poke/.test(aid) && side === 1) {
    idxX = 0.05;
    midX = -1.38;
    ringX = -1.45;
    pinkX = -1.5;
    thX = 0.08;
    thZ = 0.92;
  } else if (/fist|flex|victory|kungfu|boxing|coffee|inspect|magnifier|alarm_snap/.test(aid)) {
    idxX = -1.42;
    midX = -1.46;
    ringX = -1.48;
    pinkX = -1.52;
    thX = -0.62;
    thZ = side * 0.25;
  } else if (/wave|heart|kiss|clap|high_five|salute|summon_browser|shrug/.test(aid)) {
    idxX = -0.06;
    idxZ = -side * 0.08;
    midX = -0.08;
    ringX = -0.1;
    pinkX = -0.14;
    thX = 0.14;
    thZ = side * 0.78;
  }

  arm.indexGroup.rotation.x = lerp(arm.indexGroup.rotation.x, idxX, k);
  arm.indexGroup.rotation.z = lerp(arm.indexGroup.rotation.z, idxZ, k);
  arm.middleGroup.rotation.x = lerp(arm.middleGroup.rotation.x, midX, k);
  arm.middleGroup.rotation.z = lerp(arm.middleGroup.rotation.z, midZ, k);
  arm.ringGroup.rotation.x = lerp(arm.ringGroup.rotation.x, ringX, k);
  arm.pinkyGroup.rotation.x = lerp(arm.pinkyGroup.rotation.x, pinkX, k);
  arm.thumbGroup.rotation.x = lerp(arm.thumbGroup.rotation.x, thX, k);
  arm.thumbGroup.rotation.z = lerp(arm.thumbGroup.rotation.z, thZ, k);
}

// ---------------------------------------------------------------------------
// Main Moss3DStage Modular Orchestrator Component
// ---------------------------------------------------------------------------

export const Moss3DStage: React.FC<Moss3DStageProps> = ({
  mood,
  micLevel,
  strangerFlash,
  actionOverride,
  onActionDone,
  onPoke,
  customGlbUrl = null,
  activeActionLabel,
  actionQueue = null,
  onActiveActionChange,
  speciesId = 'poop_cool',
  stageLevel = 1,
  evolvingTrigger = 0,
  hatchTrigger = 0,
  sandboxFault = false,
  lowBattery = false,
  interactionEffect = null,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const moodRef = useRef(mood);
  const micRef = useRef(micLevel);
  const strangerRef = useRef(strangerFlash);
  const actionRef = useRef<MossActionOverride>(actionOverride);
  const actionQueueRef = useRef<readonly string[] | null>(actionQueue);
  const onActionDoneRef = useRef(onActionDone);
  const onActiveActionChangeRef = useRef(onActiveActionChange);
  const onPokeRef = useRef(onPoke);
  const resolvedSpecies = normalizeStageSpeciesId(speciesId);
  const speciesIdRef = useRef<ResolvedStageSpeciesId>(resolvedSpecies);
  const stageLevelRef = useRef<EvolutionStageLevel>(stageLevel);
  const sandboxFaultRef = useRef<boolean>(sandboxFault);
  const lowBatteryRef = useRef<boolean>(lowBattery);

  const glbLoaderTriggerRef = useRef<((url: string | null) => void) | null>(null);
  const stageSwapTriggerRef = useRef<
    ((species: ResolvedStageSpeciesId, level: EvolutionStageLevel, deferForCeremony: boolean) => void) | null
  >(null);
  const evolveCeremonyTriggerRef = useRef<(() => void) | null>(null);
  const hatchCeremonyTriggerRef = useRef<(() => void) | null>(null);
  const careInteractionTriggerRef = useRef<((type: 'pet' | 'feed' | 'checkin') => void) | null>(null);
  const lastCareSeqRef = useRef<number | null>(null);

  moodRef.current = mood;
  micRef.current = micLevel;
  strangerRef.current = strangerFlash;
  actionRef.current = actionOverride;
  actionQueueRef.current = actionQueue;
  onActionDoneRef.current = onActionDone;
  onActiveActionChangeRef.current = onActiveActionChange;
  onPokeRef.current = onPoke;
  speciesIdRef.current = resolvedSpecies;
  stageLevelRef.current = stageLevel;
  sandboxFaultRef.current = sandboxFault;
  lowBatteryRef.current = lowBattery;

  useEffect(() => {
    glbLoaderTriggerRef.current?.(customGlbUrl ?? null);
  }, [customGlbUrl]);

  useEffect(() => {
    stageSwapTriggerRef.current?.(resolvedSpecies, stageLevel, false);
  }, [resolvedSpecies, stageLevel]);

  useEffect(() => {
    if (evolvingTrigger > 0) {
      evolveCeremonyTriggerRef.current?.();
    }
  }, [evolvingTrigger]);

  useEffect(() => {
    if (hatchTrigger > 0) {
      hatchCeremonyTriggerRef.current?.();
    }
  }, [hatchTrigger]);

  useEffect(() => {
    if (interactionEffect && interactionEffect.seq !== lastCareSeqRef.current) {
      lastCareSeqRef.current = interactionEffect.seq;
      careInteractionTriggerRef.current?.(interactionEffect.type);
    }
  }, [interactionEffect?.seq, interactionEffect?.type]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // --- 1. Scene, Camera, Renderer ---
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      32,
      host.clientWidth / Math.max(1, host.clientHeight),
      0.1,
      40
    );

    const camCur = { ...getStageCameraSpec(stageLevelRef.current) };
    let viewportAspect = host.clientWidth / Math.max(1, host.clientHeight);

    const applyCamera = (camY: number, lookY: number, baseZ: number) => {
      const narrowBoost = viewportAspect < 0.54 ? Math.pow(0.54 / Math.max(0.40, viewportAspect), 0.62) : 1;
      const wideAdjust = viewportAspect > 0.72 ? 0.96 : 1;
      camera.position.set(0, camY, baseZ * narrowBoost * wideAdjust);
      camera.lookAt(0, lookY, 0);
    };
    applyCamera(camCur.camY, camCur.lookY, camCur.camZ);

    const isMobileViewport =
      host.clientWidth <= 520 || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '');
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobileViewport ? 1.35 : 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    host.appendChild(renderer.domElement);

    const envTex = createStudioEnvMap(renderer);
    scene.environment = envTex;
    scene.environmentIntensity = 0.76;

    // --- 2. Dynamic Day/Night Studio Lighting + Overhead Spotlight Cone ---
    let activeAtmo = resolveAtmospherePreset(new Date());
    const atmoRefreshTimer = setInterval(() => {
      activeAtmo = resolveAtmospherePreset(new Date());
    }, 5 * 60 * 1000);

    scene.environmentIntensity = activeAtmo.envIntensity;

    const hemiLight = new THREE.HemisphereLight(
      activeAtmo.hemiSky.getHex(),
      activeAtmo.hemiGround.getHex(),
      activeAtmo.hemiIntensity
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(activeAtmo.keyColor.getHex(), activeAtmo.keyIntensity);
    keyLight.position.set(2.8, 6.2, 5.0);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(activeAtmo.fillColor.getHex(), activeAtmo.fillIntensity);
    fillLight.position.set(-3.6, 2.8, 3.2);
    scene.add(fillLight);

    const crimsonRim = new THREE.PointLight(activeAtmo.rimLeftColor.getHex(), activeAtmo.rimLeftBase, 10);
    crimsonRim.position.set(-2.5, 1.9, -1.75);
    scene.add(crimsonRim);

    const cyanRim = new THREE.PointLight(activeAtmo.rimRightColor.getHex(), activeAtmo.rimRightBase, 10);
    cyanRim.position.set(2.6, 2.2, -1.75);
    scene.add(cyanRim);

    const spotTex = createSpotlightTexture();
    const spotBeamMat = new THREE.MeshBasicMaterial({
      map: spotTex,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const spotBeam = new THREE.Mesh(new THREE.ConeGeometry(2.25, 5.4, 44, 1, true), spotBeamMat);
    spotBeam.position.set(0, 2.52, -0.42);
    scene.add(spotBeam);

    // --- 3. Obsidian Dual-Neon Pedestal Stage (Top Flush at y = 0) ---
    const stageGroup = new THREE.Group();
    stageGroup.position.set(0, -0.143, 0);
    scene.add(stageGroup);

    stageGroup.add(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.92, 1.02, 0.22, 64),
        new THREE.MeshPhysicalMaterial({
          color: 0x151923,
          metalness: 0.72,
          roughness: 0.26,
          clearcoat: 0.42,
          clearcoatRoughness: 0.28,
          envMapIntensity: 1.15,
        })
      )
    );
    const pedTopMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e2432,
      metalness: 0.66,
      roughness: 0.14,
      clearcoat: 0.92,
      clearcoatRoughness: 0.12,
      reflectivity: 0.95,
      sheen: 0.35,
      sheenRoughness: 0.35,
      sheenColor: new THREE.Color(getSpeciesPlinthTintHex(speciesIdRef.current, stageLevelRef.current)),
      envMapIntensity: 1.35,
    });
    const pedTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.86, 0.90, 0.046, 64),
      pedTopMat
    );
    pedTop.position.y = 0.12;
    stageGroup.add(pedTop);

    // Stage-tinted studio radial specular reflection sheen overlay on pedestal top
    const plinthSheenTex = createPlinthSheenTexture();
    const plinthSheenMat = new THREE.MeshBasicMaterial({
      map: plinthSheenTex,
      color: getSpeciesPlinthTintHex(speciesIdRef.current, stageLevelRef.current),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const plinthSheen = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 1.72), plinthSheenMat);
    plinthSheen.rotation.x = -Math.PI / 2;
    plinthSheen.position.y = 0.1445;
    stageGroup.add(plinthSheen);

    const spotPoolTex = createSpotPoolTexture();
    const spotPoolMat = new THREE.MeshBasicMaterial({
      map: spotPoolTex,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const spotPool = new THREE.Mesh(new THREE.PlaneGeometry(1.64, 1.64), spotPoolMat);
    spotPool.rotation.x = -Math.PI / 2;
    spotPool.position.y = 0.145;
    stageGroup.add(spotPool);

    const ringCrimsonMat = new THREE.MeshBasicMaterial({ color: 0xff4b5c });
    const ringCyanMat = new THREE.MeshBasicMaterial({ color: 0x45ebff });
    const ringHaloCrimsonMat = new THREE.MeshBasicMaterial({
      color: 0xff4660,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringHaloCyanMat = new THREE.MeshBasicMaterial({
      color: 0x42f0ff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const addPedRing = (radius: number, tube: number, y: number, isCyan: boolean, isHalo: boolean) => {
      const m = new THREE.Mesh(
        new THREE.TorusGeometry(radius, tube, 12, 64, Math.PI),
        isHalo ? (isCyan ? ringHaloCyanMat : ringHaloCrimsonMat) : isCyan ? ringCyanMat : ringCrimsonMat
      );
      m.rotation.x = Math.PI / 2;
      m.rotation.z = isCyan ? -Math.PI * 0.5 : Math.PI * 0.5;
      m.position.y = y;
      stageGroup.add(m);
      return m;
    };
    addPedRing(0.86, 0.017, 0.143, false, false);
    const ringHaloTopL = addPedRing(0.86, 0.044, 0.143, false, true);
    addPedRing(0.86, 0.017, 0.143, true, false);
    const ringHaloTopR = addPedRing(0.86, 0.044, 0.143, true, true);
    addPedRing(0.97, 0.02, -0.02, false, false);
    addPedRing(0.97, 0.052, -0.02, false, true);
    addPedRing(0.97, 0.02, -0.02, true, false);
    addPedRing(0.97, 0.052, -0.02, true, true);

    // --- 4. Shared Toon-3D Materials + Active 5-Stage Figurine Rig Container ---
    const sharedMats: SharedStageMaterials = {
      toonGrad: createStylizedToonGradientMap(),
      outlineDarkMat: new THREE.MeshBasicMaterial({ color: 0x3b2019, side: THREE.BackSide }),
      outlineGarmentMat: new THREE.MeshBasicMaterial({ color: 0x161217, side: THREE.BackSide }),
      maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
    };

    const charRoot = new THREE.Group();
    scene.add(charRoot);

    const shadowTex = createSoftShadowTexture();
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 0.92), contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, 0.004, 0.03);
    charRoot.add(contactShadow);

    const leftFootShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const rightFootShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const leftFootShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.40, 0.52), leftFootShadowMat);
    leftFootShadow.rotation.x = -Math.PI / 2;
    const rightFootShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.40, 0.52), rightFootShadowMat);
    rightFootShadow.rotation.x = -Math.PI / 2;
    charRoot.add(leftFootShadow, rightFootShadow);

    const masterPivot = new THREE.Group();
    charRoot.add(masterPivot);

    const proceduralHost = new THREE.Group();
    masterPivot.add(proceduralHost);

    const glbContainer = new THREE.Group();
    masterPivot.add(glbContainer);
    let activeGlbScene: THREE.Object3D | null = null;
    let activeGlbBindings: GlbRigBindings = {};

    const holoCanvas = document.createElement('canvas');
    holoCanvas.width = 512;
    holoCanvas.height = 320;
    const holoCtx = holoCanvas.getContext('2d')!;
    const holoTex = new THREE.CanvasTexture(holoCanvas);
    holoTex.colorSpace = THREE.SRGBColorSpace;

    let displayedSpeciesId: ResolvedStageSpeciesId = speciesIdRef.current;
    let displayedStageLevel: EvolutionStageLevel = stageLevelRef.current;
    let activeRig: StageCharacterRig = buildSpeciesStageRig(
      displayedSpeciesId,
      displayedStageLevel,
      sharedMats,
      holoTex
    );
    proceduralHost.add(activeRig.root);

    const swapToStageRig = (targetSpecies: ResolvedStageSpeciesId, targetLevel: EvolutionStageLevel) => {
      if (targetSpecies === displayedSpeciesId && targetLevel === displayedStageLevel) return;
      proceduralHost.remove(activeRig.root);
      activeRig.dispose();
      activeRig = buildSpeciesStageRig(targetSpecies, targetLevel, sharedMats, holoTex);
      proceduralHost.add(activeRig.root);
      displayedSpeciesId = targetSpecies;
      displayedStageLevel = targetLevel;
      lastFaceKey = '';
    };

    // --- 5. Stage-Shared Floating 3D FX (Ember, Hologram, Sparkles, Zzz, Shield) ---
    const emberGroup = new THREE.Group();
    emberGroup.visible = false;
    masterPivot.add(emberGroup);
    const outerFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.12, 0.29, 18),
      new THREE.MeshBasicMaterial({ color: 0xff455a, transparent: true, opacity: 0.82 })
    );
    outerFlame.position.y = 0.1;
    const innerFlame = new THREE.Mesh(
      new THREE.SphereGeometry(0.082, 16, 14),
      new THREE.MeshBasicMaterial({ color: 0x58f8ff, transparent: true, opacity: 0.95 })
    );
    const emberLight = new THREE.PointLight(0x4ef6ff, 0, 3.2);
    emberGroup.add(outerFlame, innerFlame, emberLight);

    const holoGroup = new THREE.Group();
    holoGroup.visible = false;
    masterPivot.add(holoGroup);
    holoGroup.add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(0.82, 0.50),
        new THREE.MeshBasicMaterial({
          map: holoTex,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      )
    );
    const holoGlowLight = new THREE.PointLight(0x4cf6ff, 0, 2.6);
    holoGroup.add(holoGlowLight);

    const burstSparkleGroup = new THREE.Group();
    burstSparkleGroup.visible = false;
    masterPivot.add(burstSparkleGroup);
    const burstStars: Array<{ mesh: THREE.Mesh; angle: number; radius: number; yBase: number; spd: number; ph: number }> = [];
    const starGeo = new THREE.OctahedronGeometry(0.052, 0);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(
        starGeo,
        new THREE.MeshBasicMaterial({
          color: i % 3 === 0 ? 0xffd666 : i % 3 === 1 ? 0x62f8ff : 0xff6e86,
          transparent: true,
          opacity: 0.92,
        })
      );
      burstSparkleGroup.add(m);
      burstStars.push({
        mesh: m,
        angle: (i / 12) * Math.PI * 2,
        radius: 0.56 + (i % 3) * 0.16,
        yBase: 0.45 + (i % 4) * 0.34,
        spd: 1.7 + (i % 3) * 0.45,
        ph: i * 0.7,
      });
    }

    const zzzTex = createZzzTexture();
    const zzzGroup = new THREE.Group();
    zzzGroup.visible = false;
    masterPivot.add(zzzGroup);
    const zzzNodes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; offset: number }> = [];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: zzzTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), mat);
      zzzGroup.add(mesh);
      zzzNodes.push({ mesh, mat, offset: i / 3 });
    }

    const shieldTex = createHexShieldTexture();
    const shieldGroup = new THREE.Group();
    shieldGroup.visible = false;
    masterPivot.add(shieldGroup);
    const shieldMat = new THREE.MeshBasicMaterial({
      map: shieldTex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    shieldGroup.add(new THREE.Mesh(new THREE.PlaneGeometry(1.24, 1.24), shieldMat));

    // --- 6. 3.5-Second Fullscreen Evolution Ceremony FX + 1.8s Hatch FX ---
    const ceremonyGroup = new THREE.Group();
    ceremonyGroup.visible = false;
    scene.add(ceremonyGroup);

    const spiralRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; idx: number }> = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xff4662 : 0x45f2ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78 - i * 0.08, 0.022, 10, 48), mat);
      ring.rotation.x = Math.PI / 2;
      ceremonyGroup.add(ring);
      spiralRings.push({ mesh: ring, mat, idx: i });
    }

    const shockwaveMat = new THREE.MeshBasicMaterial({
      color: 0x66f8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const shockwaveRing = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.036, 12, 64), shockwaveMat);
    shockwaveRing.rotation.x = Math.PI / 2;
    shockwaveRing.position.y = 0.06;
    ceremonyGroup.add(shockwaveRing);

    const burstCount = 48;
    const burstParticles: Array<{
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      dir: THREE.Vector3;
      spd: number;
    }> = [];
    const burstGeo = new THREE.OctahedronGeometry(0.056, 0);
    for (let i = 0; i < burstCount; i++) {
      const col = i % 3 === 0 ? 0xff4b66 : i % 3 === 1 ? 0x4ef6ff : 0xffe066;
      const mat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const m = new THREE.Mesh(burstGeo, mat);
      const theta = (i / burstCount) * Math.PI * 2 + (i % 5) * 0.25;
      const elev = 0.15 + ((i * 7) % 10) / 11;
      const dir = new THREE.Vector3(Math.cos(theta) * (1.1 - elev * 0.4), elev, Math.sin(theta) * (1.1 - elev * 0.4)).normalize();
      ceremonyGroup.add(m);
      burstParticles.push({ mesh: m, mat, dir, spd: 1.4 + (i % 5) * 0.42 });
    }

    const ceremonyLight = new THREE.PointLight(0x66f6ff, 0, 7);
    ceremonyLight.position.set(0, 1.3, 0.6);
    ceremonyGroup.add(ceremonyLight);

    // --- 6B. Pre-Allocated Zero-Alloc Care Interaction FX Pool (pet / feed / checkin) ---
    const careHeartTex = createCareHeartTexture();
    const careStarTex = createCareStarTexture();
    const careFxGroup = new THREE.Group();
    careFxGroup.visible = false;
    scene.add(careFxGroup);

    const CARE_POOL_SIZE = 12;
    const careSprites: Array<{
      sprite: THREE.Sprite;
      mat: THREE.SpriteMaterial;
      angle: number;
      radius: number;
      speed: number;
      heightMul: number;
      phase: number;
      baseScale: number;
    }> = [];
    for (let i = 0; i < CARE_POOL_SIZE; i++) {
      const mat = new THREE.SpriteMaterial({
        map: careHeartTex,
        color: 0xff8fb4,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      careFxGroup.add(sprite);
      careSprites.push({
        sprite,
        mat,
        angle: (i / CARE_POOL_SIZE) * Math.PI * 2 + (i % 3) * 0.18,
        radius: 0.36 + (i % 4) * 0.12,
        speed: 1.2 + (i % 3) * 0.45,
        heightMul: 0.72 + (i % 4) * 0.16,
        phase: i * 0.58,
        baseScale: 0.19 + (i % 3) * 0.045,
      });
    }

    const careHaloOuterMat = new THREE.MeshBasicMaterial({
      color: 0x4ef6ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const careHaloOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.026, 10, 48),
      careHaloOuterMat
    );
    careHaloOuter.rotation.x = Math.PI / 2;
    careHaloOuter.position.y = 0.028;
    careHaloOuter.visible = false;
    careFxGroup.add(careHaloOuter);

    const careHaloInnerMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const careHaloInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.44, 0.018, 10, 44),
      careHaloInnerMat
    );
    careHaloInner.rotation.x = Math.PI / 2;
    careHaloInner.position.y = 0.042;
    careHaloInner.visible = false;
    careFxGroup.add(careHaloInner);

    // Ambient floating studio sparkles
    const sparkCount = 42;
    const sparkPos = new Float32Array(sparkCount * 3);
    const sparkCol = new Float32Array(sparkCount * 3);
    const sparkSpd = new Float32Array(sparkCount);
    for (let i = 0; i < sparkCount; i++) {
      sparkPos[i * 3] = (Math.random() - 0.5) * 3.1;
      sparkPos[i * 3 + 1] = -0.25 + Math.random() * 3.2;
      sparkPos[i * 3 + 2] = (Math.random() - 0.5) * 2.1;
      sparkSpd[i] = 0.14 + Math.random() * 0.30;
      const isCyan = i % 2 === 0;
      sparkCol[i * 3] = isCyan ? 0.28 : 1.0;
      sparkCol[i * 3 + 1] = isCyan ? 0.94 : 0.36;
      sparkCol[i * 3 + 2] = isCyan ? 1.0 : 0.44;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
    const sparks = new THREE.Points(
      sparkGeo,
      new THREE.PointsMaterial({
        size: 0.048,
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    scene.add(sparks);

    // --- 7. Ceremony State + Stage Swap + GLTFLoader Hot-Swap ---
    let evoCeremonyActive = false;
    let evoCeremonyStart = 0;
    let evoSwappedRig = false;
    let hatchActive = false;
    let hatchStart = 0;

    // Care interaction FX state (zero allocations during animation!)
    let careFxType: 'pet' | 'feed' | 'checkin' | null = null;
    let careFxStart = 0;
    let careFxDurationMs = 1400;
    const PET_PALETTE = [0xff7fa8, 0xffa8c5, 0xff6b8b];
    const FEED_PALETTE = [0xffe066, 0xffb84d, 0xfff3a8];
    const CHECKIN_PALETTE = [0x5ef6ff, 0xffe066];

    stageSwapTriggerRef.current = (nextSpecies: ResolvedStageSpeciesId, nextLevel: EvolutionStageLevel) => {
      if (!evoCeremonyActive) {
        swapToStageRig(nextSpecies, nextLevel);
      }
    };

    evolveCeremonyTriggerRef.current = () => {
      evoCeremonyActive = true;
      evoCeremonyStart = performance.now();
      evoSwappedRig = false;
      ceremonyGroup.visible = true;
    };

    hatchCeremonyTriggerRef.current = () => {
      hatchActive = true;
      hatchStart = performance.now();
      ceremonyGroup.visible = true;
    };

    careInteractionTriggerRef.current = (type: 'pet' | 'feed' | 'checkin') => {
      careFxType = type;
      careFxStart = performance.now();
      careFxDurationMs = type === 'checkin' ? 1600 : 1400;
      careFxGroup.visible = true;

      const useHeart = type === 'pet';
      const palette =
        type === 'pet' ? PET_PALETTE : type === 'feed' ? FEED_PALETTE : CHECKIN_PALETTE;
      for (let i = 0; i < CARE_POOL_SIZE; i++) {
        const node = careSprites[i];
        node.mat.map = useHeart ? careHeartTex : careStarTex;
        node.mat.color.setHex(palette[i % palette.length]);
        node.mat.opacity = 0;
        node.sprite.visible = true;
      }
      const isCheckin = type === 'checkin';
      careHaloOuter.visible = isCheckin;
      careHaloInner.visible = isCheckin;
      careHaloOuterMat.opacity = 0;
      careHaloInnerMat.opacity = 0;

      if (type === 'pet') {
        headSquishSpring.velocity = -5.2;
        pokeFlash = Math.max(pokeFlash, 0.85);
      } else if (type === 'feed') {
        pokeSpring.velocity = 4.6;
      } else {
        pokeSpring.velocity = 6.5;
      }
    };

    let disposed = false;
    let loadSeq = 0;
    const gltfLoader = new GLTFLoader();

    const clearExternalGlb = () => {
      if (activeGlbScene) {
        glbContainer.remove(activeGlbScene);
        disposeObjectTree(activeGlbScene);
        activeGlbScene = null;
        activeGlbBindings = {};
      }
      proceduralHost.visible = true;
    };

    const loadExternalGlb = async (explicitUrl: string | null) => {
      const seq = ++loadSeq;
      const targetUrl = explicitUrl?.trim() || null;
      if (disposed || seq !== loadSeq) return;
      if (!targetUrl) {
        clearExternalGlb();
        return;
      }
      try {
        const gltf = await gltfLoader.loadAsync(targetUrl);
        if (disposed || seq !== loadSeq) {
          disposeObjectTree(gltf.scene);
          return;
        }
        clearExternalGlb();
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        box.getSize(size);
        root.scale.setScalar(2.35 / Math.max(0.001, size.y));
        root.updateMatrixWorld(true);
        const scaledBox = new THREE.Box3().setFromObject(root);
        const center = new THREE.Vector3();
        scaledBox.getCenter(center);
        root.position.set(-center.x, -scaledBox.min.y, -center.z);
        activeGlbBindings = detectHumanoidBones(root);
        activeGlbScene = root;
        glbContainer.add(root);
        proceduralHost.visible = false;
      } catch {
        if (!disposed && seq === loadSeq) clearExternalGlb();
      }
    };

    glbLoaderTriggerRef.current = (url: string | null) => void loadExternalGlb(url);
    if (customGlbUrl) void loadExternalGlb(customGlbUrl);

    // --- 8. Silky 360° Free Drag-Inspect + Spring-Back + Double-Tap Showcase + Gaze Tracking ---
    let pointerDown = false;
    let startX = 0;
    let startY = 0;
    let lastDragX = 0;
    let lastDragTime = 0;
    let downAt = 0;
    let userOrbitAngle = 0;
    let targetOrbitAngle = 0;
    let userOrbitVel = 0;
    let peakSpinVel = 0;
    let pendingDizzyFromSpin = false;
    let lastOrbitInteractAt = 0;
    let pointerLookX = 0;
    let pointerLookY = 0;
    let gazeSmoothX = 0;
    let gazeSmoothY = 0;
    let lastPointerMoveAt = 0;
    let hasPointerHover = false;
    let pokeFlash = 0;

    let doubleTapSpinActive = false;
    let doubleTapSpinStart = 0;
    const DOUBLE_TAP_SPIN_MS = 820;

    let localTouchActionId: string | null = null;
    let localTouchStartedAt = 0;
    let localTouchDurationMs = 0;
    let localSparkleBoost = 0;
    let lastTapAt = 0;
    let bodyTapCycle = 0;
    let doubleTapCycle = 0;
    let pendingPokeTimer: ReturnType<typeof setTimeout> | null = null;

    const pokeSpring: Spring1D = { value: 0, velocity: 0 };
    const headSquishSpring: Spring1D = { value: 0, velocity: 0 };

    const triggerLocalTouch = (aid: string, durationMs: number, nowMs: number, sparkle = 0) => {
      localTouchActionId = aid;
      localTouchStartedAt = nowMs;
      localTouchDurationMs = durationMs;
      if (sparkle > 0) localSparkleBoost = Math.max(localSparkleBoost, sparkle);
    };

    const el = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      pointerDown = true;
      startX = e.clientX;
      startY = e.clientY;
      lastDragX = e.clientX;
      downAt = performance.now();
      lastDragTime = downAt;
      lastOrbitInteractAt = downAt;
      targetOrbitAngle = userOrbitAngle;
      userOrbitVel = 0;
      peakSpinVel = 0;
      pendingDizzyFromSpin = false;

      const rect = el.getBoundingClientRect();
      hasPointerHover = true;
      lastPointerMoveAt = downAt;
      pointerLookX = clamp(((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1, -1, 1);
      pointerLookY = clamp(-(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1), -1, 1);
    };
    const onPointerMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const nowMove = performance.now();
      hasPointerHover = true;
      lastPointerMoveAt = nowMove;
      pointerLookX = clamp(((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1, -1, 1);
      pointerLookY = clamp(-(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1), -1, 1);
      if (pointerDown) {
        const dtMove = Math.max(0.005, (nowMove - lastDragTime) / 1000);
        const dx = e.clientX - lastDragX;
        lastDragX = e.clientX;
        lastDragTime = nowMove;
        const deltaAngle = dx * 0.015;
        targetOrbitAngle += deltaAngle;
        userOrbitVel = lerp(userOrbitVel, clamp(deltaAngle / dtMove, -26, 26), 0.45);
        peakSpinVel = Math.max(peakSpinVel, Math.abs(userOrbitVel));
        lastOrbitInteractAt = nowMove;
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!pointerDown) return;
      pointerDown = false;
      const nowUp = performance.now();
      const dragDist = Math.hypot(e.clientX - startX, e.clientY - startY);
      const dtClick = nowUp - downAt;
      lastOrbitInteractAt = nowUp;

      if (dragDist < 8 && dtClick < 320) {
        const rect = el.getBoundingClientRect();
        const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
        const isDoubleTap = nowUp - lastTapAt < 290;
        lastTapAt = nowUp;

        if (isDoubleTap) {
          if (pendingPokeTimer !== null) {
            clearTimeout(pendingPokeTimer);
            pendingPokeTimer = null;
          }
          lastTapAt = 0;
          // Instant 360° celebratory showcase spin + sparkle burst (never interferes with single-tap onPoke!)
          doubleTapSpinActive = true;
          doubleTapSpinStart = nowUp;
          const aid = getStageTouchAction(displayedStageLevel, 'double_tap', doubleTapCycle++);
          pokeSpring.velocity = 8.4;
          triggerLocalTouch(aid, 2400, nowUp, 1.0);
        } else {
          pokeFlash = 1;
          if (relY < 0.46) {
            headSquishSpring.velocity = -10.5;
            pokeSpring.velocity = -4.2;
            const aid = getStageTouchAction(displayedStageLevel, 'head_pat', bodyTapCycle++);
            triggerLocalTouch(aid, 2100, nowUp, 0.35);
          } else {
            pokeSpring.velocity = -9.0;
            const aid = getStageTouchAction(displayedStageLevel, 'body_poke', bodyTapCycle++);
            triggerLocalTouch(aid, 1950, nowUp, 0.35);
          }
          if (pendingPokeTimer !== null) clearTimeout(pendingPokeTimer);
          pendingPokeTimer = setTimeout(() => {
            pendingPokeTimer = null;
            onPokeRef.current();
          }, 295);
        }
      } else if (Math.abs(userOrbitVel) > 9 || peakSpinVel > 9.5) {
        pendingDizzyFromSpin = true;
      }
    };
    const onPointerCancel = () => {
      pointerDown = false;
    };

    el.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);

    const onResize = () => {
      if (!host) return;
      const w = host.clientWidth;
      const h = Math.max(1, host.clientHeight);
      viewportAspect = w / h;
      camera.aspect = viewportAspect;
      applyCamera(camCur.camY, camCur.lookY, camCur.camZ);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // --- 9. Continuous Stage Choreography & Render Loop ---
    const currentPose: StagePose = createNeutralStagePose();
    let activeActionId = pickStageIdleAction(displayedStageLevel, undefined, lowBatteryRef.current);
    let lastReportedActionId: string | null = null;
    let actionStartedAt = performance.now();
    let prevOverrideProp: MossActionOverride = null;
    let activeOverrideId: string | null = null;
    let overrideDurationMs = 3000;

    let prevQueueProp: readonly string[] | null = null;
    let activeQueueList: string[] = [];
    let activeQueueIndex = 0;
    let queueBeatStartedAt = performance.now();

    let idleActionId = activeActionId;
    let idleActionStartedAt = performance.now();
    let idleActionDurationMs = 5200;

    let nextBlink = performance.now() + 2100;
    let blinkVal = 0;
    let saccadeX = 0;
    let saccadeY = 0;
    let saccadeTargetX = 0;
    let saccadeTargetY = 0;
    let nextSaccadeAt = performance.now() + 1400;

    let mouthOpenSmooth = 0;
    let vowelRoundSmooth = 0.25;
    let browLiftSmooth = 0;
    let prevBodyYaw = 0;
    let prevBodyY = 0;
    let coffeeWeight = 0;

    const tmpLeftSole = new THREE.Vector3();
    const tmpRightSole = new THREE.Vector3();
    const tmpPlinthTint = new THREE.Color(getSpeciesPlinthTintHex(displayedSpeciesId, displayedStageLevel));

    let rafId = 0;
    let last = performance.now();
    let lastFaceDrawMs = -1000;
    let lastFaceKey = '';
    let lastHoloDrawMs = -1000;
    let tabHidden = typeof document !== 'undefined' ? document.hidden : false;
    const onVisChange = () => {
      tabHidden = document.hidden;
      if (!tabHidden) last = performance.now();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisChange);
    }

    const tick = (now: number) => {
      if (disposed) return;
      if (tabHidden) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.035, Math.max(0.001, (now - last) / 1000));
      last = now;
      const t = now / 1000;
      const m = moodRef.current;
      const micPulse = clamp(Math.max(micRef.current, getLiveMicLevel()), 0, 1);

      // Smooth auto-camera framing per stage height
      const targetCam = getStageCameraSpec(displayedStageLevel);
      const kCam = 1 - Math.exp(-4.5 * dt);
      camCur.camY = lerp(camCur.camY, targetCam.camY, kCam);
      camCur.lookY = lerp(camCur.lookY, targetCam.lookY, kCam);
      camCur.camZ = lerp(camCur.camZ, targetCam.camZ, kCam);
      applyCamera(camCur.camY, camCur.lookY, camCur.camZ);

      // A. Action Override Handling
      if (actionRef.current !== prevOverrideProp) {
        prevOverrideProp = actionRef.current;
        if (actionRef.current) {
          activeOverrideId = resolveStageActionId(displayedStageLevel, actionRef.current);
          actionStartedAt = now;
          localTouchActionId = null;
          const meta = getStageActionMeta(displayedStageLevel, activeOverrideId);
          overrideDurationMs = (meta.loop ? Math.max(meta.durationSec, 4.0) : meta.durationSec) * 1000;
        } else {
          activeOverrideId = null;
        }
      }
      if (activeOverrideId && now - actionStartedAt >= overrideDurationMs) {
        activeOverrideId = null;
        if (actionRef.current) onActionDoneRef.current?.();
      }

      // A2. Multi-Beat Queue Handling
      if (actionQueueRef.current !== prevQueueProp) {
        prevQueueProp = actionQueueRef.current;
        if (actionQueueRef.current && actionQueueRef.current.length > 0) {
          activeQueueList = actionQueueRef.current.map((raw) =>
            resolveStageActionId(displayedStageLevel, raw)
          );
          activeQueueIndex = 0;
          queueBeatStartedAt = now;
        } else {
          activeQueueList = [];
          activeQueueIndex = 0;
        }
      }

      const rawOut = getLiveOutputAudioLevel();
      const speakingActive = m === 'speaking' || rawOut > 0.02;

      if (activeQueueList.length > 0 && !activeOverrideId && !localTouchActionId) {
        const beatMeta = getStageActionMeta(displayedStageLevel, activeQueueList[activeQueueIndex]);
        const beatSec = speakingActive ? clamp(beatMeta.durationSec, 2.2, 2.95) : beatMeta.durationSec;
        if (now - queueBeatStartedAt >= beatSec * 1000) {
          if (activeQueueIndex + 1 < activeQueueList.length) {
            activeQueueIndex++;
            queueBeatStartedAt = now;
          } else {
            activeQueueList = [];
            activeQueueIndex = 0;
          }
        }
      }

      if (localTouchActionId && now - localTouchStartedAt >= localTouchDurationMs) {
        localTouchActionId = null;
      }
      localSparkleBoost = Math.max(0, localSparkleBoost - dt * 0.55);

      // B. Autonomous Living Idle Cycling (lowBattery-aware!)
      if (
        m === 'idle' &&
        !activeOverrideId &&
        !localTouchActionId &&
        activeQueueList.length === 0 &&
        !pointerDown &&
        pokeFlash < 0.2
      ) {
        if (now - idleActionStartedAt >= idleActionDurationMs) {
          idleActionId = pickStageIdleAction(displayedStageLevel, idleActionId, lowBatteryRef.current);
          idleActionStartedAt = now;
          const meta = getStageActionMeta(displayedStageLevel, idleActionId);
          idleActionDurationMs = Math.max(3.6, meta.durationSec) * 1000;
        }
      }

      let nextActionId: string;
      let startRef = actionStartedAt;
      if (activeOverrideId) {
        nextActionId = activeOverrideId;
      } else if (localTouchActionId) {
        nextActionId = localTouchActionId;
        startRef = localTouchStartedAt;
      } else if (activeQueueList.length > 0) {
        nextActionId = activeQueueList[activeQueueIndex];
        startRef = queueBeatStartedAt;
      } else if (m !== 'idle') {
        nextActionId = selectStageMoodDefaultAction(displayedStageLevel, m, micPulse, idleActionId);
      } else {
        nextActionId = resolveStageActionId(displayedStageLevel, idleActionId);
        startRef = idleActionStartedAt;
      }

      if (nextActionId !== activeActionId) {
        activeActionId = nextActionId;
        if (!activeOverrideId && !localTouchActionId && activeQueueList.length === 0) {
          actionStartedAt = m === 'idle' ? idleActionStartedAt : now;
          startRef = actionStartedAt;
        }
      }

      const activeMeta = getStageActionMeta(displayedStageLevel, activeActionId);
      if (activeActionId !== lastReportedActionId) {
        lastReportedActionId = activeActionId;
        onActiveActionChangeRef.current?.(activeActionId, activeMeta.label);
      }

      const elapsedSec = Math.max(0, (now - startRef) / 1000);
      const rawPhase = elapsedSec / Math.max(0.25, activeMeta.durationSec);
      const phase01 = activeMeta.loop ? rawPhase % 1 : clamp(rawPhase, 0, 1);

      // C. Audio-Synced Talking Mouth
      const organic = sampleOrganicSpeech(t);
      let targetMouthOpen = 0;
      let targetVowelRound = 0.25;
      let targetBrowLift = 0;
      if (speakingActive) {
        if (rawOut > 0.025) {
          const audioNorm = clamp((rawOut - 0.015) * 1.65, 0, 1);
          targetMouthOpen = clamp(audioNorm * 0.85 + organic.energy * 0.22, 0.04, 1);
          targetVowelRound = organic.vowelRound;
          targetBrowLift = clamp(audioNorm * 0.75, 0, 1);
        } else {
          targetMouthOpen = organic.energy;
          targetVowelRound = organic.vowelRound;
          targetBrowLift = organic.accent * 0.65;
        }
      }
      const mouthRate = targetMouthOpen > mouthOpenSmooth ? 28 : 13.5;
      mouthOpenSmooth += (targetMouthOpen - mouthOpenSmooth) * Math.min(1, dt * mouthRate);
      vowelRoundSmooth += (targetVowelRound - vowelRoundSmooth) * Math.min(1, dt * 10);
      browLiftSmooth += (targetBrowLift - browLiftSmooth) * Math.min(1, dt * 12);

      // D. Evaluate Stage Pose & Smooth Damp
      const targetPose = evaluateStageActionPose(
        displayedStageLevel,
        activeActionId,
        t,
        phase01,
        mouthOpenSmooth
      );
      if (speakingActive) {
        targetPose.headPitch += Math.sin(t * 5.6) * 0.04 * (0.3 + mouthOpenSmooth) + mouthOpenSmooth * 0.03;
        targetPose.rootY += mouthOpenSmooth * 0.014;
      } else if (m === 'listening') {
        targetPose.headPitch += Math.sin(t * 4.6) * (0.03 + micPulse * 0.09);
      }

      const isSpin360 = /spin_celebrate|ballet_twirl|turbo_spin|victory_spiral|sparkle_spin|lv1_spin_dizzy/.test(
        activeActionId
      );
      dampStagePose(currentPose, targetPose, dt, isSpin360);

      stepSpring(pokeSpring, 0, 210, 9.8, dt);
      stepSpring(headSquishSpring, 0, 240, 10.5, dt);
      pokeFlash = Math.max(0, pokeFlash - dt * 1.25);

      // E. Natural Eye Blinks & Micro-Saccades
      if (now > nextBlink) {
        blinkVal = 1;
        nextBlink = now + (Math.random() < 0.22 ? 220 : 2200 + Math.random() * 2800);
      }
      if (blinkVal > 0) blinkVal = Math.max(0, blinkVal - dt * 11);

      if (now > nextSaccadeAt) {
        saccadeTargetX = (Math.random() - 0.5) * 0.38;
        saccadeTargetY = (Math.random() - 0.5) * 0.22;
        nextSaccadeAt = now + 1100 + Math.random() * 2200;
      }
      saccadeX = lerp(saccadeX, saccadeTargetX, Math.min(1, dt * 12));
      saccadeY = lerp(saccadeY, saccadeTargetY, Math.min(1, dt * 12));

      const gazeActive = hasPointerHover && (pointerDown || now - lastPointerMoveAt < 3200);
      const kGaze = 1 - Math.exp(-(gazeActive ? 10.5 : 3.2) * dt);
      gazeSmoothX = lerp(gazeSmoothX, gazeActive ? pointerLookX : 0, kGaze);
      gazeSmoothY = lerp(gazeSmoothY, gazeActive ? pointerLookY : 0, kGaze);

      const lookCurX = clamp(
        currentPose.eyeLookX + gazeSmoothX * 0.45 + saccadeX * 0.45,
        -1,
        1
      );
      const lookCurY = clamp(
        currentPose.eyeLookY + gazeSmoothY * 0.34 + saccadeY * 0.45,
        -1,
        1
      );

      // F. Silky 360° Free Drag-Inspect + Inertia + 2.2s Gentle Spring-Back + Fast-Spin Dizzy Recovery
      if (pointerDown) {
        userOrbitAngle = lerp(userOrbitAngle, targetOrbitAngle, 1 - Math.exp(-22 * dt));
      } else {
        if (Math.abs(userOrbitVel) > 0.008) {
          userOrbitAngle += userOrbitVel * dt;
          userOrbitVel *= Math.exp(-(pendingDizzyFromSpin ? 2.15 : 2.85) * dt);
          if (pendingDizzyFromSpin && Math.abs(userOrbitVel) < 2.6) {
            pendingDizzyFromSpin = false;
            triggerLocalTouch(getStageTouchAction(displayedStageLevel, 'dizzy', 0), 2400, now, 0.72);
          }
        } else {
          userOrbitVel = 0;
          if (pendingDizzyFromSpin) {
            pendingDizzyFromSpin = false;
            triggerLocalTouch(getStageTouchAction(displayedStageLevel, 'dizzy', 0), 2400, now, 0.72);
          }
        }
        if (now - lastOrbitInteractAt > 2200 && Math.abs(userOrbitVel) < 0.15) {
          const shortest = wrapAngleDelta(-userOrbitAngle);
          userOrbitAngle += shortest * (1 - Math.exp(-3.2 * dt));
          if (Math.abs(shortest) < 0.002) userOrbitAngle = 0;
        }
        targetOrbitAngle = userOrbitAngle;
      }

      // F2. Double-Tap Instant 360° Celebratory Showcase Spin + Sparkle Surge
      let doubleTapYawOffset = 0;
      let doubleTapYOffset = 0;
      let doubleTapScaleY = 1;
      let doubleTapScaleXZ = 1;
      if (doubleTapSpinActive) {
        const dp = clamp((now - doubleTapSpinStart) / DOUBLE_TAP_SPIN_MS, 0, 1);
        const easeOut = 1 - Math.pow(1 - dp, 3);
        doubleTapYawOffset = easeOut * Math.PI * 2;
        doubleTapYOffset = Math.sin(dp * Math.PI) * 0.22;
        doubleTapScaleY = 1 + Math.sin(dp * Math.PI * 2) * 0.10;
        doubleTapScaleXZ = 1 / Math.sqrt(Math.max(0.8, doubleTapScaleY));
        if (dp >= 1) {
          doubleTapSpinActive = false;
        }
      }

      // G. 3.5-Second Evolution Particle Ceremony & 1.8-Second Hatch Bounce-In Overlay
      let ceremonyYOffset = 0;
      let ceremonyYawOffset = 0;
      let ceremonyScaleX = 1;
      let ceremonyScaleY = 1;
      let ceremonyScaleZ = 1;

      if (evoCeremonyActive) {
        const p = clamp((now - evoCeremonyStart) / 3500, 0, 1);
        ceremonyGroup.visible = true;

        // Rising spiraling crimson/cyan energy rings (0..0.55)
        const riseEnv = smoothstep(0, 0.12, p) * (1 - smoothstep(0.52, 0.65, p));
        for (const r of spiralRings) {
          const cyc = (p * 3.2 + r.idx * 0.25) % 1;
          r.mesh.position.y = 0.08 + cyc * (activeRig.height + 0.65);
          r.mesh.rotation.z = t * (5 + r.idx * 2.2);
          const sc = 1.15 - cyc * 0.45;
          r.mesh.scale.setScalar(sc);
          r.mat.opacity = riseEnv * (1 - cyc) * 0.92;
        }

        // Levitation & accelerating spin up to apex (~0.55), then swap rig & burst!
        if (p < 0.55) {
          const k = p / 0.55;
          ceremonyYOffset = smoothstep(0, 1, k) * 0.72;
          ceremonyYawOffset = k * k * Math.PI * 10;
          const compress = 1 - Math.sin(k * Math.PI) * 0.14;
          ceremonyScaleX = compress;
          ceremonyScaleY = 1 / compress;
          ceremonyScaleZ = compress;
          ceremonyLight.intensity = 1.5 + k * 5.0;
        } else {
          if (!evoSwappedRig) {
            evoSwappedRig = true;
            swapToStageRig(speciesIdRef.current, stageLevelRef.current);
            pokeSpring.velocity = -9.5;
          }
          const k = (p - 0.55) / 0.45;
          // Landing drop (0..0.28) + celebratory jelly rebound bounce!
          const drop = k < 0.28 ? (1 - k / 0.28) * 0.72 : Math.abs(Math.sin((k - 0.28) * Math.PI * 2.6)) * 0.24 * (1 - k);
          ceremonyYOffset = drop;
          const landImpact = k > 0.24 && k < 0.42 ? Math.sin(((k - 0.24) / 0.18) * Math.PI) : 0;
          ceremonyScaleY = 1 - landImpact * 0.28;
          ceremonyScaleX = 1 / Math.sqrt(ceremonyScaleY);
          ceremonyScaleZ = ceremonyScaleX;

          // Shockwave ring + 48 starlight particle explosion!
          const shockP = clamp(k / 0.65, 0, 1);
          shockwaveRing.scale.setScalar(0.4 + shockP * 3.8);
          shockwaveMat.opacity = (1 - shockP) * 0.92;

          for (const bp of burstParticles) {
            const d = shockP * bp.spd * 1.45;
            bp.mesh.position.set(
              bp.dir.x * d,
              0.75 + bp.dir.y * d - shockP * shockP * 0.65,
              bp.dir.z * d
            );
            bp.mesh.rotation.set(t * 5, t * 6, 0);
            bp.mesh.scale.setScalar(Math.max(0.01, (1 - shockP) * 1.25));
            bp.mat.opacity = (1 - shockP) * 0.95;
          }
          ceremonyLight.intensity = (1 - k) * 5.5;
        }

        if (p >= 1) {
          evoCeremonyActive = false;
          ceremonyGroup.visible = false;
          ceremonyLight.intensity = 0;
        }
      } else if (hatchActive) {
        // 1.8s Cute Onboarding "啵地破壳落地" Bounce-In Ceremony!
        const p = clamp((now - hatchStart) / 1800, 0, 1);
        ceremonyGroup.visible = true;
        for (const r of spiralRings) r.mat.opacity = 0;

        if (p < 0.22) {
          const k = p / 0.22;
          ceremonyScaleX = lerp(0.05, 1.25, k);
          ceremonyScaleY = lerp(0.05, 0.72, k);
          ceremonyScaleZ = ceremonyScaleX;
          ceremonyYOffset = Math.sin(k * Math.PI) * 0.42;
        } else {
          const k = (p - 0.22) / 0.78;
          const decay = Math.exp(-k * 3.8);
          ceremonyYOffset = Math.abs(Math.sin(k * Math.PI * 2.4)) * 0.34 * decay;
          ceremonyScaleY = 1 + Math.sin(k * Math.PI * 4.8) * 0.26 * decay;
          ceremonyScaleX = 1 / Math.sqrt(Math.max(0.6, ceremonyScaleY));
          ceremonyScaleZ = ceremonyScaleX;
        }

        shockwaveRing.scale.setScalar(0.35 + p * 2.4);
        shockwaveMat.opacity = (1 - p) * 0.85;
        for (let i = 0; i < burstParticles.length; i++) {
          const bp = burstParticles[i];
          const d = p * bp.spd * 0.95;
          bp.mesh.position.set(bp.dir.x * d, 0.45 + bp.dir.y * d, bp.dir.z * d);
          bp.mesh.scale.setScalar(Math.max(0.01, (1 - p) * 1.0));
          bp.mat.opacity = (1 - p) * 0.88;
        }
        ceremonyLight.intensity = (1 - p) * 3.5;

        if (p >= 1) {
          hatchActive = false;
          ceremonyGroup.visible = false;
          ceremonyLight.intensity = 0;
        }
      }

      // G2. Care Interaction FX (pet / feed / checkin) — zero per-frame allocations!
      let careYOffset = 0;
      let careScaleX = 1;
      let careScaleY = 1;
      let careScaleZ = 1;
      let careBlushBoost = 0;
      let careMouthBoost = 0;
      let careHeadPitchOffset = 0;

      if (careFxType !== null) {
        const p = clamp((now - careFxStart) / careFxDurationMs, 0, 1);
        const rigH = activeRig.height;

        if (careFxType === 'pet') {
          const env = smoothstep(0, 0.08, p) * (1 - smoothstep(0.72, 1, p));
          const purrWave = Math.sin(p * Math.PI * 5);
          careScaleY = 1 + purrWave * 0.11 * env;
          careScaleX = 1 / Math.sqrt(Math.max(0.76, careScaleY));
          careScaleZ = careScaleX;
          careYOffset = Math.max(0, purrWave) * 0.085 * env;
          careBlushBoost = 0.65 * env;
          careHeadPitchOffset = -0.08 * env;

          for (let i = 0; i < CARE_POOL_SIZE; i++) {
            const node = careSprites[i];
            const lp = clamp((p - (i % 4) * 0.055) / 0.78, 0, 1);
            const alpha = smoothstep(0, 0.16, lp) * (1 - smoothstep(0.64, 1, lp));
            const swirlA = node.angle + lp * 1.45;
            const r = node.radius + lp * 0.24;
            node.sprite.position.set(
              Math.cos(swirlA) * r,
              0.18 + lp * (rigH + 0.55) * node.heightMul,
              Math.sin(swirlA) * r
            );
            const sc = node.baseScale * (0.65 + 0.55 * Math.sin(lp * Math.PI));
            node.sprite.scale.set(sc, sc, 1);
            node.mat.opacity = alpha * 0.92;
          }
        } else if (careFxType === 'feed') {
          const env = smoothstep(0, 0.06, p) * (1 - smoothstep(0.76, 1, p));
          const munch = Math.abs(Math.sin(p * Math.PI * 4));
          careYOffset = munch * 0.135 * env;
          careScaleY = 1 + (munch - 0.35) * 0.155 * env;
          careScaleX = 1 / Math.sqrt(Math.max(0.76, careScaleY));
          careScaleZ = careScaleX;
          careMouthBoost = munch * 0.52 * env;

          for (let i = 0; i < CARE_POOL_SIZE; i++) {
            const node = careSprites[i];
            const lp = clamp((p - (i % 3) * 0.045) / 0.84, 0, 1);
            const alpha = smoothstep(0, 0.12, lp) * (1 - smoothstep(0.68, 1, lp));
            const orbitA = node.angle + lp * Math.PI * 2.3 * node.speed * 0.65;
            const popR = node.radius * (0.55 + Math.sin(lp * Math.PI) * 0.92);
            node.sprite.position.set(
              Math.cos(orbitA) * popR,
              rigH * 0.36 + lp * (rigH * 0.68) + Math.sin(lp * 10 + node.phase) * 0.08,
              Math.sin(orbitA) * popR
            );
            const twinkle = 0.58 + 0.52 * Math.sin(lp * 18 + node.phase);
            const sc = node.baseScale * twinkle;
            node.sprite.scale.set(sc, sc, 1);
            node.mat.opacity = alpha * 0.95;
          }
        } else {
          // 'checkin': proud salute hop + expanding cyan/gold halo burst ring across plinth
          if (p < 0.12) {
            const k = p / 0.12;
            careScaleY = 1 - Math.sin(k * Math.PI) * 0.14;
          } else if (p < 0.56) {
            const k = (p - 0.12) / 0.44;
            const arc = Math.sin(k * Math.PI);
            careYOffset = arc * 0.30;
            careScaleY = 1 + arc * 0.14;
            careHeadPitchOffset = -0.14 * arc;
          } else {
            const k = (p - 0.56) / 0.44;
            const decay = Math.exp(-k * 4.4);
            const bounce = Math.sin(k * Math.PI * 2.4);
            careScaleY = 1 - bounce * 0.15 * decay;
            careYOffset = Math.max(0, -bounce) * 0.065 * decay;
          }
          careScaleX = 1 / Math.sqrt(Math.max(0.74, careScaleY));
          careScaleZ = careScaleX;

          // Expanding cyan/gold double halo ring across plinth
          const haloEnv = smoothstep(0, 0.08, p) * (1 - smoothstep(0.48, 1, p));
          const outerScale = 0.42 + smoothstep(0, 0.92, p) * 2.15;
          const innerScale = 0.35 + smoothstep(0.06, 1, p) * 2.35;
          careHaloOuter.scale.setScalar(outerScale);
          careHaloOuter.position.y = 0.028 + p * 0.05;
          careHaloOuterMat.opacity = haloEnv * 0.92;
          careHaloInner.scale.setScalar(innerScale);
          careHaloInner.position.y = 0.042 + p * 0.12;
          careHaloInnerMat.opacity = haloEnv * 0.85;

          for (let i = 0; i < CARE_POOL_SIZE; i++) {
            const node = careSprites[i];
            const lp = clamp((p - (i % 4) * 0.04) / 0.82, 0, 1);
            const alpha = smoothstep(0, 0.12, lp) * (1 - smoothstep(0.62, 1, lp));
            const a = node.angle + lp * 1.1;
            const r = 0.55 + lp * 0.62;
            node.sprite.position.set(
              Math.cos(a) * r,
              0.08 + lp * (rigH * 0.88 + 0.35) * node.heightMul,
              Math.sin(a) * r
            );
            const sc = node.baseScale * (0.7 + 0.45 * Math.sin(lp * 14 + node.phase));
            node.sprite.scale.set(sc, sc, 1);
            node.mat.opacity = alpha * 0.9;
          }
        }

        if (p >= 1) {
          careFxType = null;
          careFxGroup.visible = false;
          careHaloOuter.visible = false;
          careHaloInner.visible = false;
          for (let i = 0; i < CARE_POOL_SIZE; i++) {
            careSprites[i].sprite.visible = false;
          }
        }
      }

      // H. Master Pivot Position, Rotation & 3-Axis Volume-Preserving Squash & Stretch
      const finalBodyYaw =
        userOrbitAngle + (pointerDown ? 0 : currentPose.rootYaw) + ceremonyYawOffset + doubleTapYawOffset;
      const rotVel = (finalBodyYaw - prevBodyYaw) / dt;
      prevBodyYaw = finalBodyYaw;

      const finalBodyY = Math.max(
        0,
        currentPose.rootY +
          Math.max(0, pokeSpring.value * 0.08) +
          ceremonyYOffset +
          careYOffset +
          doubleTapYOffset
      );
      const vertVel = (finalBodyY - prevBodyY) / dt;
      prevBodyY = finalBodyY;

      masterPivot.position.set(currentPose.rootX, finalBodyY, currentPose.rootZ);
      masterPivot.rotation.y = finalBodyYaw;

      const pokeSy = clamp(currentPose.breathScale + pokeSpring.value * 0.11, 0.82, 1.18);
      const pokeSxz = 1 / Math.sqrt(Math.max(0.8, pokeSy));
      masterPivot.scale.set(
        currentPose.scaleX * pokeSxz * ceremonyScaleX * careScaleX * doubleTapScaleXZ,
        currentPose.scaleY * pokeSy * ceremonyScaleY * careScaleY * doubleTapScaleY,
        currentPose.scaleZ * pokeSxz * ceremonyScaleZ * careScaleZ * doubleTapScaleXZ
      );

      // Ground Contact Shadows
      const shadowScale = Math.max(0.45, (displayedStageLevel <= 2 ? 0.86 : 1.0) - finalBodyY * 0.62);
      contactShadow.position.set(currentPose.rootX * 0.75, 0.004, 0.03 + currentPose.rootZ * 0.75);
      contactShadow.scale.set(shadowScale, shadowScale, 1);
      const hasLegShadows = Boolean(proceduralHost.visible && activeRig.legs?.left.soleAnchor && activeRig.legs?.right.soleAnchor);
      contactShadowMat.opacity = Math.max(0.16, (hasLegShadows ? 0.44 : 0.78) - finalBodyY * 0.62);
      leftFootShadow.visible = hasLegShadows;
      rightFootShadow.visible = hasLegShadows;

      // I. Apply Articulated Pose to Current Stage Rig
      if (proceduralHost.visible) {
        activeRig.pelvisGroup.position.y =
          activeRig.pelvisBaseY + Math.min(0, currentPose.rootY) * 0.65;
        activeRig.pelvisGroup.rotation.set(
          currentPose.pelvisPitch,
          -currentPose.rootX * 1.15,
          currentPose.pelvisRoll
        );

        activeRig.spineGroup.rotation.set(
          currentPose.spinePitch,
          currentPose.spineYaw,
          currentPose.spineRoll
        );
        const bDelta = currentPose.breathScale - 1;
        activeRig.spineGroup.scale.set(1 + bDelta * 0.85, 1 + bDelta * 0.6, 1 + bDelta * 1.1);

        activeRig.headGroup.rotation.set(
          currentPose.headPitch - lookCurY * 0.08 - gazeSmoothY * 0.14 + careHeadPitchOffset,
          currentPose.headYaw + lookCurX * 0.14 + gazeSmoothX * 0.22,
          currentPose.headRoll - gazeSmoothX * 0.05
        );
        const headSy = clamp(1 + headSquishSpring.value * 0.12, 0.82, 1.16);
        const headSxz = 1 / Math.sqrt(Math.max(0.82, headSy));
        activeRig.headGroup.scale.set(headSxz, headSy, headSxz);

        if (activeRig.arms) {
          const { left, right } = activeRig.arms;
          left.shoulder.rotation.set(currentPose.lShoulderX, currentPose.lShoulderY, currentPose.lShoulderZ);
          left.elbow.rotation.set(currentPose.lElbowX, 0, currentPose.lElbowZ);
          left.hand.rotation.set(currentPose.lHandPitch, 0, currentPose.lHandRoll);
          right.shoulder.rotation.set(currentPose.rShoulderX, currentPose.rShoulderY, currentPose.rShoulderZ);
          right.elbow.rotation.set(currentPose.rElbowX, 0, currentPose.rElbowZ);
          right.hand.rotation.set(currentPose.rHandPitch, 0, currentPose.rHandRoll);

          const kFinger = 1 - Math.exp(-15 * dt);
          applyFiveFingerPose(left, activeActionId, -1, kFinger);
          applyFiveFingerPose(right, activeActionId, 1, kFinger);
        }

        if (activeRig.legs) {
          const { left, right } = activeRig.legs;
          left.hip.rotation.set(currentPose.lHipX, 0, currentPose.lHipZ);
          left.knee.rotation.x = currentPose.lKneeX;
          left.ankle.rotation.x = currentPose.lAnkleX;
          right.hip.rotation.set(currentPose.rHipX, 0, currentPose.rHipZ);
          right.knee.rotation.x = currentPose.rKneeX;
          right.ankle.rotation.x = currentPose.rAnkleX;

          if (hasLegShadows && left.soleAnchor && right.soleAnchor) {
            masterPivot.updateMatrixWorld(true);
            left.soleAnchor.getWorldPosition(tmpLeftSole);
            right.soleAnchor.getWorldPosition(tmpRightSole);
            const lLift = Math.max(0, tmpLeftSole.y);
            const rLift = Math.max(0, tmpRightSole.y);
            leftFootShadow.position.set(tmpLeftSole.x, 0.0055, tmpLeftSole.z);
            leftFootShadow.rotation.z = -finalBodyYaw + 0.15;
            leftFootShadow.scale.setScalar(clamp(1 - lLift * 0.65, 0.5, 1.0));
            leftFootShadowMat.opacity = clamp(0.74 - lLift * 1.4, 0.14, 0.74);

            rightFootShadow.position.set(tmpRightSole.x, 0.0055, tmpRightSole.z);
            rightFootShadow.rotation.z = -finalBodyYaw - 0.15;
            rightFootShadow.scale.setScalar(clamp(1 - rLift * 0.65, 0.5, 1.0));
            rightFootShadowMat.opacity = clamp(0.74 - rLift * 1.4, 0.14, 0.74);
          }
        }

        coffeeWeight = lerp(
          coffeeWeight,
          activeActionId === 'sip_coffee' || activeActionId === 'lv5_coffee_toast' ? 1 : 0,
          1 - Math.exp(-9.5 * dt)
        );

        const effectiveMouthOpen = Math.max(mouthOpenSmooth, careMouthBoost);
        const effectiveBlush = clamp(currentPose.blushAmount + careBlushBoost, 0, 1);

        activeRig.updateExtras?.({
          t,
          dt,
          actionId: activeActionId,
          expression: currentPose.expression,
          speakingActive,
          mouthOpen: effectiveMouthOpen,
          blushAmount: effectiveBlush,
          pokeFlash,
          rotVel,
          vertVel,
          pelvisRoll: currentPose.pelvisRoll,
          lHipX: currentPose.lHipX,
          rHipX: currentPose.rHipX,
          scarfWindBoost: currentPose.scarfWindBoost,
          holoLaptopWeight: currentPose.holoLaptopWeight,
          sunglassesWeight: currentPose.sunglassesWeight,
          magnifierWeight: currentPose.magnifierWeight,
          coffeeWeight,
          ahogeTilt: currentPose.ahogeTilt,
          tipWiggle: currentPose.tipWiggle,
          sandboxFault: sandboxFaultRef.current,
        });

        // Throttled & dirty-checked face texture redraw (~24Hz speaking/blinking, ~10Hz idle -> >90% GPU bandwidth saved!)
        const faceIntervalMs =
          speakingActive || blinkVal > 0.02 || pokeFlash > 0.02 || careFxType !== null ? 42 : 100;
        const faceKey = `${displayedSpeciesId}|${displayedStageLevel}|${m}|${currentPose.expression}|${Math.round(blinkVal * 20)}|${Math.round(effectiveMouthOpen * 24)}|${Math.round(vowelRoundSmooth * 10)}|${Math.round(lookCurX * 14)}|${Math.round(lookCurY * 14)}|${Math.round(effectiveBlush * 10)}|${Math.round(pokeFlash * 10)}|${sandboxFaultRef.current ? 1 : 0}`;
        if (now - lastFaceDrawMs >= faceIntervalMs && (faceKey !== lastFaceKey || speakingActive)) {
          lastFaceDrawMs = now;
          lastFaceKey = faceKey;
          drawStageFace(activeRig.faceCtx, {
            stageLevel: displayedStageLevel,
            mood: m,
            expression: currentPose.expression,
            blink: blinkVal,
            lookX: lookCurX,
            lookY: lookCurY,
            mouthOpen: effectiveMouthOpen,
            vowelRound: vowelRoundSmooth,
            browLift: browLiftSmooth,
            browTilt: currentPose.browTilt,
            blushAmount: effectiveBlush,
            pokeFlash,
            t,
            sandboxFault: sandboxFaultRef.current,
          });
          activeRig.faceTex.needsUpdate = true;
        }
      }

      // Optional GLB humanoid bone sync
      if (activeGlbScene) {
        const b = activeGlbBindings;
        if (b.hips) b.hips.bone.rotation.set(b.hips.rest.x + currentPose.pelvisPitch * 0.7, b.hips.rest.y, b.hips.rest.z + currentPose.pelvisRoll * 0.7);
        if (b.spine) b.spine.bone.rotation.set(b.spine.rest.x + currentPose.spinePitch * 0.85, b.spine.rest.y + currentPose.spineYaw * 0.85, b.spine.rest.z + currentPose.spineRoll * 0.85);
        if (b.head) b.head.bone.rotation.set(b.head.rest.x + currentPose.headPitch * 0.65, b.head.rest.y + currentPose.headYaw * 0.65, b.head.rest.z + currentPose.headRoll * 0.65);
        if (b.leftArm) b.leftArm.bone.rotation.set(b.leftArm.rest.x + (currentPose.lShoulderX - 0.08) * 0.75, b.leftArm.rest.y, b.leftArm.rest.z + (currentPose.lShoulderZ + 0.2) * 0.65);
        if (b.rightArm) b.rightArm.bone.rotation.set(b.rightArm.rest.x + (currentPose.rShoulderX - 0.08) * 0.75, b.rightArm.rest.y, b.rightArm.rest.z + (currentPose.rShoulderZ - 0.2) * 0.65);
      }

      // J. Stage-Scaled Shared 3D Props & FX
      const hScale = activeRig.height / 2.44;
      const eW = currentPose.emberWeight;
      emberGroup.visible = eW > 0.03;
      if (emberGroup.visible) {
        emberGroup.position.set(
          -0.46 + Math.sin(t * 2.4) * 0.05,
          activeRig.height * 0.56 + Math.cos(t * 2.8) * 0.05,
          0.38
        );
        outerFlame.scale.setScalar((0.85 + Math.sin(t * 18) * 0.16) * eW);
        innerFlame.scale.setScalar((0.82 + Math.cos(t * 22) * 0.14) * eW);
        emberLight.intensity = 2.0 * eW;
      } else {
        emberLight.intensity = 0;
      }

      const hW = currentPose.holoLaptopWeight;
      holoGroup.visible = hW > 0.03;
      if (holoGroup.visible) {
        const s = Math.max(0.001, smoothstep(0, 1, hW)) * lerp(0.74, 1.0, hScale);
        holoGroup.scale.setScalar(s);
        holoGroup.position.set(0, activeRig.height * 0.52 + Math.sin(t * 2.8) * 0.025, 0.72);
        holoGroup.rotation.x = -0.15;
        holoGlowLight.intensity = 1.8 * s;
        if (now - lastHoloDrawMs >= 75) {
          lastHoloDrawMs = now;
          drawHologramScreen(holoCtx, t, activeActionId);
          holoTex.needsUpdate = true;
        }
      } else {
        holoGlowLight.intensity = 0;
      }

      const spW = clamp(Math.max(currentPose.sparkleWeight, localSparkleBoost, doubleTapSpinActive ? 1 : 0), 0, 1);
      burstSparkleGroup.visible = spW > 0.03;
      if (burstSparkleGroup.visible) {
        const radiusBoost = doubleTapSpinActive ? 1.32 : 1.0;
        for (const item of burstStars) {
          const a = item.angle + t * item.spd * (doubleTapSpinActive ? 1.85 : 1.0);
          item.mesh.position.set(
            Math.cos(a) * item.radius * radiusBoost,
            item.yBase * lerp(0.55, 1.0, hScale) + Math.sin(t * 3.6 + item.ph) * 0.15,
            Math.sin(a) * item.radius * radiusBoost
          );
          item.mesh.rotation.set(t * 2.8, t * 4.5 + item.ph, 0);
          item.mesh.scale.setScalar(spW * (0.55 + 0.55 * Math.sin(t * 9 + item.ph)));
        }
      }

      const zW = currentPose.zzzWeight;
      zzzGroup.visible = zW > 0.03;
      if (zzzGroup.visible) {
        zzzGroup.position.set(0.36, activeRig.height * 0.86, 0.16);
        for (const zNode of zzzNodes) {
          const cyc = (t * 0.42 + zNode.offset) % 1;
          zNode.mesh.position.set(Math.sin(cyc * Math.PI * 2) * 0.1 + cyc * 0.24, cyc * 0.55, 0);
          zNode.mesh.scale.setScalar(lerp(0.42, 1.05, cyc) * zW);
          zNode.mat.opacity = smoothstep(0, 0.2, cyc) * (1 - smoothstep(0.68, 1, cyc)) * zW;
          zNode.mesh.lookAt(camera.position);
        }
      }

      const shW = currentPose.shieldWeight;
      shieldGroup.visible = shW > 0.03;
      if (shieldGroup.visible) {
        shieldGroup.position.set(0, activeRig.height * 0.52, 0.68);
        shieldGroup.scale.setScalar(Math.max(0.001, smoothstep(0, 1, shW)));
        shieldMat.opacity = (0.72 + Math.sin(t * 8) * 0.14) * shW;
      }

      // K. Dynamic Day/Night Living Atmosphere + Audio-Reactive Pedestal Neon Rings & Floating Sparkles
      const kAtmo = 1 - Math.exp(-1.8 * dt);
      hemiLight.color.lerp(activeAtmo.hemiSky, kAtmo);
      hemiLight.groundColor.lerp(activeAtmo.hemiGround, kAtmo);
      hemiLight.intensity = lerp(hemiLight.intensity, activeAtmo.hemiIntensity, kAtmo);
      keyLight.color.lerp(activeAtmo.keyColor, kAtmo);
      keyLight.intensity = lerp(keyLight.intensity, activeAtmo.keyIntensity, kAtmo);
      fillLight.color.lerp(activeAtmo.fillColor, kAtmo);
      fillLight.intensity = lerp(fillLight.intensity, activeAtmo.fillIntensity, kAtmo);
      crimsonRim.color.lerp(activeAtmo.rimLeftColor, kAtmo);
      cyanRim.color.lerp(activeAtmo.rimRightColor, kAtmo);
      scene.environmentIntensity = lerp(scene.environmentIntensity, activeAtmo.envIntensity, kAtmo);

      const liveVoicePulse = clamp(Math.max(clamp((rawOut - 0.012) * 1.9, 0, 1), mouthOpenSmooth * 0.85), 0, 1);
      const idleBreath = 0.5 + 0.5 * Math.sin(t * 2.35);
      const activeBoost = Math.max(liveVoicePulse, micPulse, spW * 0.6);

      if (strangerRef.current) {
        ringCyanMat.color.setHex(0x667085);
        ringCrimsonMat.color.setHex(0x667085);
        ringHaloCrimsonMat.opacity = 0.08;
        ringHaloCyanMat.opacity = 0.08;
      } else {
        const crimI = clamp(0.18 * idleBreath + liveVoicePulse * 0.82, 0, 1);
        ringCrimsonMat.color.setRGB(1.0, lerp(0.28, 0.44, crimI), lerp(0.35, 0.52, crimI));
        ringHaloCrimsonMat.opacity = lerp(0.22, 0.72, crimI);
        ringHaloTopL.scale.set(1 + liveVoicePulse * 0.022, 1 + liveVoicePulse * 0.022, 1);

        const cyanI = clamp(0.18 * (1 - idleBreath) + micPulse * 0.85 + hW * 0.4, 0, 1);
        ringCyanMat.color.setRGB(lerp(0.24, 0.54, cyanI), lerp(0.9, 1.0, cyanI), 1.0);
        ringHaloCyanMat.opacity = lerp(0.22, 0.72, cyanI);
        ringHaloTopR.scale.set(1 + micPulse * 0.024, 1 + micPulse * 0.024, 1);

        crimsonRim.intensity = activeAtmo.rimLeftBase + crimI * 1.15;
        cyanRim.intensity = activeAtmo.rimRightBase + cyanI * 1.15;
      }

      // Softly tint the studio pedestal sheen to match active species + stage + day/night mood (zero allocs)
      tmpPlinthTint.setHex(getSpeciesPlinthTintHex(displayedSpeciesId, displayedStageLevel));
      tmpPlinthTint.lerp(activeAtmo.plinthBiasColor, activeAtmo.plinthBiasWeight);
      const kTint = 1 - Math.exp(-4.5 * dt);
      plinthSheenMat.color.lerp(tmpPlinthTint, kTint);
      pedTopMat.sheenColor.lerp(tmpPlinthTint, kTint);
      plinthSheenMat.opacity = 0.36 + activeBoost * 0.16 + idleBreath * 0.06;

      spotBeamMat.opacity = (0.48 + activeBoost * 0.14 + idleBreath * 0.04) * activeAtmo.spotOpacityMul;
      spotPoolMat.opacity = (0.48 + activeBoost * 0.2) * activeAtmo.spotOpacityMul;
      stageGroup.rotation.y += dt * (evoCeremonyActive ? 2.6 : 0.18 + activeBoost * 0.42);

      const spAttr = sparkGeo.getAttribute('position') as THREE.BufferAttribute;
      const spdMul = evoCeremonyActive ? 3.2 : spW > 0.3 ? 2.2 : speakingActive ? 1.5 : 1.0;
      for (let i = 0; i < sparkCount; i++) {
        let syPos = spAttr.getY(i) + sparkSpd[i] * dt * spdMul;
        if (syPos > 2.95) syPos = -0.25;
        spAttr.setY(i, syPos);
      }
      spAttr.needsUpdate = true;

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      clearInterval(atmoRefreshTimer);
      if (pendingPokeTimer !== null) clearTimeout(pendingPokeTimer);
      glbLoaderTriggerRef.current = null;
      stageSwapTriggerRef.current = null;
      evolveCeremonyTriggerRef.current = null;
      hatchCeremonyTriggerRef.current = null;
      careInteractionTriggerRef.current = null;
      cancelAnimationFrame(rafId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisChange);
      }
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('resize', onResize);

      clearExternalGlb();
      activeRig.dispose();
      disposeObjectTree(scene);
      sharedMats.toonGrad.dispose();
      sharedMats.outlineDarkMat.dispose();
      sharedMats.outlineGarmentMat.dispose();
      holoTex.dispose();
      zzzTex.dispose();
      shieldTex.dispose();
      shadowTex.dispose();
      spotTex.dispose();
      spotPoolTex.dispose();
      plinthSheenTex.dispose();
      careHeartTex.dispose();
      careStarTex.dispose();
      envTex.dispose();
      renderer.dispose();
      if (el.parentNode === host) host.removeChild(el);
    };
  }, []);

  return (
    <div
      ref={hostRef}
      className="moss-3d-stage"
      data-species-id={resolvedSpecies}
      data-stage-level={stageLevel}
      data-action={activeActionLabel || ''}
      aria-label={activeActionLabel ? `Moss 3D Stage - ${activeActionLabel}` : 'Moss 3D Stage'}
    />
  );
};
