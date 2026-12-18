import * as THREE from 'three';
import type { MossMood } from '../../types';
import type { EvolutionStageLevel } from '../../core/evolutionTypes';
import type { ExpressionPreset } from '../../core/actionChoreography';

// ---------------------------------------------------------------------------
// Shared Math & Spring Utilities for Stage Rigs
// ---------------------------------------------------------------------------

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Multi-harmonic organic speech-cadence generator (used whenever mood === 'speaking'
 * and Web Audio AnalyserNode is silent/suspended/low, or blended subtly with live RMS).
 * Produces natural syllable bursts (~4.2 syl/s), breathing pauses, and vowel roundness.
 */
export function sampleOrganicSpeech(t: number): {
  energy: number;
  vowelRound: number;
  accent: number;
} {
  const phraseCycle = Math.sin(t * 2.15) * 0.55 + Math.sin(t * 0.87 + 1.3) * 0.45;
  const phraseGate = smoothstep(-0.52, -0.05, phraseCycle);

  const s1 = Math.sin(t * 14.2 + Math.sin(t * 3.1) * 0.9);
  const s2 = Math.sin(t * 22.7 + 0.8);
  const s3 = Math.sin(t * 9.4 + 2.1);
  const rawSyllable = 0.52 + 0.34 * s1 + 0.19 * s2 + 0.14 * s3;

  const syllableGate = smoothstep(0.18, 0.72, rawSyllable);
  const energy = clamp(phraseGate * (0.14 + syllableGate * 0.86), 0, 1);

  const vowelRound = clamp(
    0.5 + 0.38 * Math.sin(t * 6.3 + 0.5) + 0.22 * Math.cos(t * 10.9 + 1.7),
    0,
    1
  );

  const accent = clamp(phraseGate * Math.max(0, s1 * 0.65 + s3 * 0.35), 0, 1);
  return { energy, vowelRound, accent };
}

// ---------------------------------------------------------------------------
// Shared 5-Stage Character Rig Interfaces
// ---------------------------------------------------------------------------

export interface ArticulatedArmRig {
  shoulder: THREE.Group;
  elbow: THREE.Group;
  hand: THREE.Group;
  thumbGroup?: THREE.Group;
  indexGroup?: THREE.Group;
  middleGroup?: THREE.Group;
  ringGroup?: THREE.Group;
  pinkyGroup?: THREE.Group;
}

export interface ArticulatedLegRig {
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
  frontStrapPivot?: THREE.Group;
  outerStrapPivot?: THREE.Group;
  soleAnchor?: THREE.Object3D;
}

export interface VolumetricScarfRibbon {
  group: THREE.Group;
  mesh: THREE.Mesh;
  outlineMesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  outlineGeo: THREE.BufferGeometry;
  segs: number;
  length: number;
  baseWidth: number;
  baseThickness: number;
  baseY: number;
  baseZ: number;
  phaseOffset: number;
}

export interface ScarfRig {
  collarGroup: THREE.Group;
  tailGroup: THREE.Group;
  ribbons: VolumetricScarfRibbon[];
  baseY: number;
}

export interface BandageSmokePuff {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  phase: number;
  xOff: number;
  zOff: number;
}

export interface BandageSmokeRig {
  group: THREE.Group;
  smokePuffs: BandageSmokePuff[];
}

export interface StageRigFrameContext {
  t: number;
  dt: number;
  actionId: string;
  expression: ExpressionPreset;
  speakingActive: boolean;
  mouthOpen: number;
  blushAmount: number;
  pokeFlash: number;
  rotVel: number;
  vertVel: number;
  pelvisRoll: number;
  lHipX: number;
  rHipX: number;
  scarfWindBoost: number;
  holoLaptopWeight: number;
  sunglassesWeight: number;
  magnifierWeight: number;
  coffeeWeight: number;
  ahogeTilt: number;
  tipWiggle: number;
  sandboxFault: boolean;
}

export interface StageCharacterRig {
  stageLevel: EvolutionStageLevel;
  height: number;
  pelvisBaseY: number;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  pelvisGroup: THREE.Group;
  spineGroup: THREE.Group;
  neckGroup: THREE.Group;
  headGroup: THREE.Group;
  faceCanvas: HTMLCanvasElement;
  faceCtx: CanvasRenderingContext2D;
  faceTex: THREE.CanvasTexture;
  arms?: { left: ArticulatedArmRig; right: ArticulatedArmRig };
  legs?: { left: ArticulatedLegRig; right: ArticulatedLegRig };
  scarf?: ScarfRig;
  ahoge?: THREE.Group;
  tipGroup?: THREE.Group;
  bandageGroup: THREE.Group;
  glassesGroup?: THREE.Group;
  magnifierGroup?: THREE.Group;
  coffeeCupGroup?: THREE.Group;
  updateExtras?: (ctx: StageRigFrameContext) => void;
  dispose: () => void;
}

export interface SharedStageMaterials {
  toonGrad: THREE.CanvasTexture;
  outlineDarkMat: THREE.MeshBasicMaterial;
  outlineGarmentMat: THREE.MeshBasicMaterial;
  maxAnisotropy: number;
}

// ---------------------------------------------------------------------------
// Stylized 4-Band Silky Studio Toon Ramp + 3D Normal-Extruded Ink Outlines
// ---------------------------------------------------------------------------

export function createStylizedToonGradientMap(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 1;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(256, 1);

  for (let x = 0; x < 256; x++) {
    const u = x / 255;
    let lum = 0.48;
    if (u < 0.25) {
      lum = lerp(0.48, 0.54, smoothstep(0.0, 0.25, u));
    } else if (u < 0.55) {
      const k = smoothstep(0.23, 0.30, u);
      lum = lerp(0.54, 0.81, k) + (u - 0.30) * 0.11;
    } else if (u < 0.85) {
      const k = smoothstep(0.52, 0.59, u);
      lum = lerp(0.83, 0.96, k);
    } else {
      const k = smoothstep(0.83, 0.90, u);
      lum = lerp(0.96, 1.0, k);
    }
    const byte = Math.round(clamp(lum, 0, 1) * 255);
    const idx = x * 4;
    img.data[idx] = byte;
    img.data[idx + 1] = byte;
    img.data[idx + 2] = byte;
    img.data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function createNormalExtrudedOutlineGeometry(
  sourceGeo: THREE.BufferGeometry,
  thickness: number
): THREE.BufferGeometry {
  const posAttr = sourceGeo.getAttribute('position');
  if (!sourceGeo.getAttribute('normal')) {
    sourceGeo.computeVertexNormals();
  }
  const normAttr = sourceGeo.getAttribute('normal');
  const count = posAttr.count;

  const accum = new Map<string, [number, number, number]>();
  const keys = new Array<string>(count);
  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const key = `${Math.round(x * 1200)},${Math.round(y * 1200)},${Math.round(z * 1200)}`;
    keys[i] = key;
    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);
    const cur = accum.get(key);
    if (cur) {
      cur[0] += nx;
      cur[1] += ny;
      cur[2] += nz;
    } else {
      accum.set(key, [nx, ny, nz]);
    }
  }

  const outPositions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const avg = accum.get(keys[i])!;
    const len = Math.hypot(avg[0], avg[1], avg[2]) || 1;
    outPositions[i * 3] = posAttr.getX(i) + (avg[0] / len) * thickness;
    outPositions[i * 3 + 1] = posAttr.getY(i) + (avg[1] / len) * thickness;
    outPositions[i * 3 + 2] = posAttr.getZ(i) + (avg[2] / len) * thickness;
  }

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute('position', new THREE.BufferAttribute(outPositions, 3));
  if (sourceGeo.index) {
    outGeo.setIndex(sourceGeo.index.clone());
  }
  return outGeo;
}

export function addStylizedMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  shared: SharedStageMaterials,
  outlineThickness = 0,
  useGarmentInk = false
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  parent.add(m);
  if (outlineThickness > 0) {
    const outGeo = createNormalExtrudedOutlineGeometry(geo, outlineThickness);
    const outMesh = new THREE.Mesh(
      outGeo,
      useGarmentInk ? shared.outlineGarmentMat : shared.outlineDarkMat
    );
    m.add(outMesh);
  }
  return m;
}

// ---------------------------------------------------------------------------
// Shared Sculpted Hair Lock, Scarf, Band-Aid, Cheek Glow & Props Builders
// ---------------------------------------------------------------------------

export function createSculptedHairLockGeometry(
  curve: THREE.CatmullRomCurve3,
  maxWidth: number,
  maxThickness: number,
  segments = 32,
  radialSegs = 14,
  coralTipStrength = 0.45,
  tipHex = '#f77e86'
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segments, false);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const cRoot = new THREE.Color('#efe0d7');
  const cBody = new THREE.Color('#fffdf9');
  const cTip = new THREE.Color('#ffd3c8').lerp(new THREE.Color(tipHex), coralTipStrength * 0.72);
  const col = new THREE.Color();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    const env =
      t < 0.14
        ? Math.sin((t / 0.14) * (Math.PI / 2)) * 0.88 + 0.12
        : Math.pow(Math.max(0, 1 - (t - 0.14) / 0.86), 0.72);

    const w = Math.max(0.0022, maxWidth * env);
    const th = Math.max(0.002, maxThickness * env);

    if (t < 0.35) {
      col.copy(cRoot).lerp(cBody, t / 0.35);
    } else if (t < 0.68) {
      col.copy(cBody);
    } else {
      col.copy(cBody).lerp(cTip, (t - 0.68) / 0.32);
    }

    for (let j = 0; j <= radialSegs; j++) {
      const a = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      positions.push(
        pt.x + N.x * (ca * th) + B.x * (sa * w),
        pt.y + N.y * (ca * th) + B.y * (sa * w),
        pt.z + N.z * (ca * th) + B.z * (sa * w)
      );
      colors.push(col.r, col.g, col.b);
    }
  }

  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * (radialSegs + 1) + j;
      const b = a + 1;
      const c = a + (radialSegs + 1);
      const d = c + 1;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createVolumetricScarfRibbon(
  mat: THREE.Material,
  outlineMat: THREE.Material,
  length: number,
  baseWidth: number,
  baseThickness: number,
  baseY: number,
  baseZ: number,
  phaseOffset: number
): VolumetricScarfRibbon {
  const segs = 16;
  const ringPts = 4;
  const vertCount = (segs + 1) * ringPts;
  const positions = new Float32Array(vertCount * 3);
  const outPositions = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  for (let i = 0; i < segs; i++) {
    const r0 = i * ringPts;
    const r1 = (i + 1) * ringPts;
    for (let j = 0; j < ringPts; j++) {
      const jn = (j + 1) % ringPts;
      const a = r0 + j;
      const b = r0 + jn;
      const c = r1 + j;
      const d = r1 + jn;
      indices.push(a, b, d, a, d, c);
    }
  }
  const last = segs * ringPts;
  indices.push(last, last + 1, last + 2, last, last + 2, last + 3);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);

  const outlineGeo = new THREE.BufferGeometry();
  outlineGeo.setAttribute('position', new THREE.BufferAttribute(outPositions, 3));
  outlineGeo.setIndex(indices);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const outlineMesh = new THREE.Mesh(outlineGeo, outlineMat);
  outlineMesh.frustumCulled = false;

  const group = new THREE.Group();
  group.add(mesh, outlineMesh);

  return {
    group,
    mesh,
    outlineMesh,
    geo,
    outlineGeo,
    segs,
    length,
    baseWidth,
    baseThickness,
    baseY,
    baseZ,
    phaseOffset,
  };
}

export function updateVolumetricScarfRibbon(
  ribbon: VolumetricScarfRibbon,
  t: number,
  windSpeed: number,
  energy: number,
  rotDrag: number,
  vertDrag: number
): void {
  const pos = ribbon.geo.getAttribute('position') as THREE.BufferAttribute;
  const outPos = ribbon.outlineGeo.getAttribute('position') as THREE.BufferAttribute;
  const { segs, length, baseWidth, baseThickness, baseY, baseZ, phaseOffset } = ribbon;
  const outlinePad = 0.011;

  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const fPow = Math.pow(f, 1.3);
    const amp = fPow * (0.085 + energy * 0.068);
    const waveY =
      Math.sin(t * windSpeed - f * 4.5 + phaseOffset) * amp +
      Math.sin(t * windSpeed * 1.65 - f * 7.4 + phaseOffset) * amp * 0.26;
    const waveZ = Math.cos(t * windSpeed * 0.88 - f * 3.9 + phaseOffset) * amp * 0.9;

    const dragZ = clamp(rotDrag * 0.18, -0.52, 0.52) * fPow;
    const dragY = clamp(-vertDrag * 0.15, -0.30, 0.30) * fPow;
    const curlBackX = -Math.abs(dragZ) * 0.15 * f;

    const x = f * length + curlBackX;
    const cy = baseY - f * 0.11 + waveY + dragY;
    const cz = baseZ - f * 0.14 + waveZ + dragZ;

    const widthProfile =
      f < 0.72
        ? baseWidth * (0.76 + Math.sin(f * Math.PI * 0.92) * 0.44)
        : baseWidth * Math.max(0.08, 1 - (f - 0.72) / 0.29);
    const thickProfile = baseThickness * (1 - f * 0.65);

    const twist =
      Math.sin(t * windSpeed * 0.72 - f * 3.1 + phaseOffset) * 0.36 * f + dragZ * 0.4;
    const ct = Math.cos(twist);
    const st = Math.sin(twist);

    const hw = widthProfile * 0.5;
    const ht = thickProfile * 0.5;

    const uy = ct;
    const uz = st;
    const fy = -st;
    const fz = ct;

    const baseIdx = i * 4;
    pos.setXYZ(baseIdx + 0, x, cy + uy * hw, cz + uz * hw);
    pos.setXYZ(baseIdx + 1, x, cy + fy * ht, cz + fz * ht);
    pos.setXYZ(baseIdx + 2, x, cy - uy * hw, cz - uz * hw);
    pos.setXYZ(baseIdx + 3, x, cy - fy * ht, cz - fz * ht);

    const ohw = hw + outlinePad;
    const oht = ht + outlinePad * 0.85;
    outPos.setXYZ(baseIdx + 0, x, cy + uy * ohw, cz + uz * ohw);
    outPos.setXYZ(baseIdx + 1, x, cy + fy * oht, cz + fz * oht);
    outPos.setXYZ(baseIdx + 2, x, cy - uy * ohw, cz - uz * ohw);
    outPos.setXYZ(baseIdx + 3, x, cy - fy * oht, cz - fz * oht);
  }

  pos.needsUpdate = true;
  outPos.needsUpdate = true;
  ribbon.geo.computeVertexNormals();
}

export function createBandAidTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  const grad = ctx.createLinearGradient(0, 8, 0, H - 8);
  grad.addColorStop(0, '#fcdab3');
  grad.addColorStop(0.45, '#f2be8a');
  grad.addColorStop(1, '#dd9d66');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(6, 8, W - 12, H - 16, 54);
  ctx.fill();

  ctx.strokeStyle = '#5a311e';
  ctx.lineWidth = 10;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 248, 236, 0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(16, 16, W - 32, H - 32, 46);
  ctx.stroke();

  ctx.fillStyle = '#fff0db';
  ctx.strokeStyle = 'rgba(150, 96, 58, 0.52)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(W / 2 - 44, H / 2 - 34, 88, 68, 16);
  ctx.fill();
  ctx.stroke();

  const holeXs = [44, 66, 190, 212];
  const holeYs = [44, 84];
  for (const hx of holeXs) {
    for (const hy of holeYs) {
      ctx.fillStyle = '#7b4827';
      ctx.beginPath();
      ctx.arc(hx, hy, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4e2a14';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(hx - 3.2, hy - 3.2);
      ctx.lineTo(hx + 3.2, hy + 3.2);
      ctx.moveTo(hx + 3.2, hy - 3.2);
      ctx.lineTo(hx - 3.2, hy + 3.2);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCheekGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  g.addColorStop(0, 'rgba(255, 96, 122, 0.92)');
  g.addColorStop(0.45, 'rgba(255, 128, 140, 0.45)');
  g.addColorStop(1, 'rgba(255, 130, 145, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

/**
 * Reusable 3D Tinted Crimson-Rim Sunglasses (used by Lv.4 & Lv.5).
 */
export function createSunglassesProp(scale = 1): THREE.Group {
  const glassesGroup = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x181a24,
    roughness: 0.22,
    metalness: 0.78,
  });
  const crimsonRimAccentMat = new THREE.MeshStandardMaterial({
    color: 0xff3b54,
    emissive: 0x801224,
    emissiveIntensity: 0.45,
    roughness: 0.24,
    metalness: 0.65,
  });
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x101c2f,
    roughness: 0.05,
    metalness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.88,
  });

  const lensShape = createRoundedRectShape(0.245, 0.142, 0.042);
  const lensGeo = new THREE.ExtrudeGeometry(lensShape, {
    depth: 0.015,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 3,
  });
  lensGeo.center();

  const rimShape = createRoundedRectShape(0.272, 0.166, 0.048);
  const rimGeo = new THREE.ExtrudeGeometry(rimShape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 3,
  });
  rimGeo.center();

  for (const side of [-1, 1]) {
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(side * 0.172, 0, 0.008);
    lens.rotation.y = side * -0.20;
    glassesGroup.add(lens);

    const rim = new THREE.Mesh(rimGeo, crimsonRimAccentMat);
    rim.position.set(side * 0.172, 0, -0.004);
    rim.rotation.y = side * -0.20;
    glassesGroup.add(rim);

    const temple = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.022, 0.20), frameMat);
    temple.position.set(side * 0.33, 0.02, -0.105);
    temple.rotation.y = side * 0.28;
    glassesGroup.add(temple);
  }
  const bridge = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.012, 0.095, 6, 10),
    crimsonRimAccentMat
  );
  bridge.rotation.z = Math.PI / 2;
  bridge.position.set(0, 0.026, 0.02);
  glassesGroup.add(bridge);

  glassesGroup.scale.setScalar(scale);
  glassesGroup.visible = false;
  return glassesGroup;
}

/**
 * Reusable 3D Neon-Ring Magnifying Glass (held in right hand on Lv.3, Lv.4, Lv.5).
 */
export function createMagnifierProp(scale = 1): THREE.Group {
  const magnifierGroup = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x181a24,
    roughness: 0.22,
    metalness: 0.78,
  });
  const magHandle = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.15, 8, 12), frameMat);
  magHandle.position.set(0, -0.04, 0);
  magnifierGroup.add(magHandle);

  const magRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.145, 0.022, 12, 32),
    new THREE.MeshStandardMaterial({
      color: 0x3ef2ff,
      emissive: 0x20d8ff,
      emissiveIntensity: 0.95,
      roughness: 0.2,
      metalness: 0.55,
    })
  );
  magRim.position.set(0, 0.16, 0);
  magnifierGroup.add(magRim);

  const magGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.138, 0.138, 0.012, 28),
    new THREE.MeshPhysicalMaterial({
      color: 0x9cfaff,
      roughness: 0.04,
      metalness: 0.1,
      transparent: true,
      opacity: 0.38,
      clearcoat: 1.0,
    })
  );
  magGlass.rotation.x = Math.PI / 2;
  magGlass.position.set(0, 0.16, 0);
  magnifierGroup.add(magGlass);

  magnifierGroup.scale.setScalar(scale * 0.001);
  magnifierGroup.visible = false;
  return magnifierGroup;
}

/**
 * Cute 3D Criss-Cross White Forehead Bandage + Rising Grey-Cyan Comic Smoke Puffs
 * Shown on ANY evolution stage when `sandboxFault === true`!
 */
export function createForeheadBandageAndSmoke(
  shared: SharedStageMaterials,
  position: THREE.Vector3,
  scale = 1
): BandageSmokeRig {
  const group = new THREE.Group();
  group.position.copy(position);
  group.scale.setScalar(scale);
  group.visible = false;

  const whiteTapeMat = new THREE.MeshToonMaterial({
    color: 0xfffaf6,
    gradientMap: shared.toonGrad,
  });
  const gauzeMat = new THREE.MeshToonMaterial({
    color: 0xffe2e6,
    gradientMap: shared.toonGrad,
  });
  const crossRedMat = new THREE.MeshToonMaterial({
    color: 0xff4b62,
    gradientMap: shared.toonGrad,
  });

  // Criss-cross two plump white adhesive strips
  for (const ang of [0.58, -0.58]) {
    const strip = addStylizedMesh(
      group,
      new THREE.BoxGeometry(0.24, 0.068, 0.026),
      whiteTapeMat,
      shared,
      0.007,
      false
    );
    strip.rotation.z = ang;
    strip.position.z = ang > 0 ? 0.006 : -0.002;
  }

  // Soft center gauze pad + tiny cute crimson plus sign
  const pad = addStylizedMesh(
    group,
    new THREE.BoxGeometry(0.088, 0.072, 0.032),
    gauzeMat,
    shared,
    0.005,
    false
  );
  pad.position.z = 0.012;

  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.014, 0.008), crossRedMat);
  crossH.position.z = 0.030;
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.046, 0.008), crossRedMat);
  crossV.position.z = 0.030;
  group.add(crossH, crossV);

  // 5 rising grey-cyan comic smoke puffs drifting up from crown when sandbox crashes
  const smokePuffs: BandageSmokePuff[] = [];
  const puffGeo = new THREE.SphereGeometry(0.056, 12, 10);
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0xb8d4e0 : 0xdbe9f2,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(puffGeo, mat);
    group.add(mesh);
    smokePuffs.push({
      mesh,
      mat,
      phase: i / 5,
      xOff: (i % 2 === 0 ? -1 : 1) * (0.04 + (i % 3) * 0.03),
      zOff: -0.06 - (i % 2) * 0.04,
    });
  }

  return { group, smokePuffs };
}

export function updateBandageSmoke(rig: BandageSmokeRig, t: number, active: boolean): void {
  rig.group.visible = active;
  if (!active) return;

  for (const puff of rig.smokePuffs) {
    const cyc = (t * 0.62 + puff.phase) % 1;
    const wobble = Math.sin(t * 4.4 + puff.phase * 12) * 0.05;
    puff.mesh.position.set(
      puff.xOff + wobble + cyc * 0.08,
      0.16 + cyc * 0.54,
      puff.zOff + Math.cos(t * 3.5 + puff.phase * 9) * 0.03
    );
    const sc = lerp(0.42, 1.48, cyc);
    puff.mesh.scale.setScalar(sc);
    puff.mat.opacity = smoothstep(0, 0.18, cyc) * (1 - smoothstep(0.66, 1, cyc)) * 0.72;
  }
}

export function disposeObjectTree(root: THREE.Object3D): void {
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
      if (obj.geometry && !seenGeo.has(obj.geometry)) {
        seenGeo.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat || seenMat.has(mat)) continue;
        seenMat.add(mat);
        for (const val of Object.values(mat)) {
          if (
            val &&
            typeof val === 'object' &&
            'isTexture' in val &&
            (val as THREE.Texture).isTexture &&
            !seenTex.has(val as THREE.Texture)
          ) {
            seenTex.add(val as THREE.Texture);
            (val as THREE.Texture).dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Unified 1024x1024 Conformal Dynamic Face Canvas (All 5 Evolution Stages!)
// ---------------------------------------------------------------------------

export interface StageFaceDrawParams {
  stageLevel: EvolutionStageLevel;
  mood: MossMood;
  expression: ExpressionPreset;
  blink: number;
  lookX: number;
  lookY: number;
  mouthOpen: number;
  vowelRound: number;
  browLift: number;
  browTilt: number;
  blushAmount: number;
  pokeFlash: number;
  t: number;
  sandboxFault?: boolean;
}

export function createStageFaceCanvas(maxAnisotropy: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
} {
  // 512x512 with 0.5x logical transform keeps 1024-space vector precision at 4x lower GPU bandwidth!
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(0.5, 0.5);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(2, maxAnisotropy);
  return { canvas, ctx, tex };
}

/**
 * Draws Moss's crisp 1024x1024 Pop-Mart Anime Face tailored to each Evolution Stage:
 * - Lv.1: Huge sparkling baby emerald eyes (65% width!), twin starlight catchlights, rosy baby blush, cute round baby `a/o` mouth
 * - Lv.2: Mischievous big emerald eyes, fierce expressive dark slanted brows, FIRST signature sharp fang smirk
 * - Lv.3: Bright energetic chibi eyes with twin sparkles, earnest brows, wide cheerful grin + fang
 * - Lv.4: Streetwear chibi eyes (slightly rounder youth proportion), cheek band-aid cast shadow, roguish fang grin
 * - Lv.5: 100% preserved 1:1 `moss-stage-hero.jpg` soulful emerald-teal anime eyes, bold lashes, confident brows & roguish fang grin
 */
export function drawStageFace(ctx: CanvasRenderingContext2D, p: StageFaceDrawParams): void {
  const W = 1024;
  const H = 1024;
  ctx.clearRect(0, 0, W, H);

  const {
    stageLevel,
    mood,
    expression,
    blink,
    lookX,
    lookY,
    mouthOpen,
    vowelRound,
    browLift,
    browTilt,
    blushAmount,
    pokeFlash,
    t,
    sandboxFault = false,
  } = p;

  const isLv1 = stageLevel === 1;
  const isLv2 = stageLevel === 2;
  const isLv3 = stageLevel === 3;
  const isLv4 = stageLevel === 4;

  const isSleepy = expression === 'sleepy';
  const isHappy = expression === 'happy' || mood === 'celebrate';
  const isProud = expression === 'proud';
  const isTsundere = expression === 'tsundere' || mood === 'tsundere' || pokeFlash > 0.35;
  const isBlush = expression === 'blush';
  const isFocused = expression === 'focused' || mood === 'thinking';
  const isCurious = expression === 'curious';
  const isCool = expression === 'cool';
  const isSurprised = expression === 'surprised' || sandboxFault;
  const isWhisper = expression === 'whisper';
  const isPoetic = expression === 'poetic';

  const fx = lookX * 20;
  const fy = -lookY * 14;
  const cheekLift = mouthOpen * 7 + (isHappy ? 6 : 0);

  // Stage-specific facial proportions
  const eyeSpacing = isLv1 ? 196 : isLv2 ? 194 : isLv3 ? 192 : 194;
  const eyeCenterY = isLv1 ? 474 : isLv2 ? 462 : isLv3 ? 454 : 448;
  const eyeScaleX = isLv1 ? 1.22 : isLv2 ? 1.08 : isLv3 ? 1.05 : isLv4 ? 1.03 : 1.0;
  const eyeScaleY = isLv1 ? 1.28 : isLv2 ? 1.08 : isLv3 ? 1.06 : isLv4 ? 1.04 : 1.0;
  const mouthCenterY = isLv1 ? 684 : isLv2 ? 698 : isLv3 ? 692 : 690;

  // --- 1. Multi-Layered Warm Watercolor Cheek Blush ---
  const stageBlushFloor = isLv1 ? 0.56 : isLv2 ? 0.30 : isLv3 ? 0.32 : 0.24;
  const baseBlush = isBlush
    ? 0.78
    : isTsundere
      ? 0.64
      : isHappy || isProud
        ? isLv1
          ? 0.64
          : 0.48
        : stageBlushFloor + mouthOpen * 0.08;
  const blushAlpha = isLv1
    ? clamp(Math.max(0.54, baseBlush, blushAmount * 0.84), 0.54, 0.88)
    : clamp(Math.max(baseBlush, blushAmount * 0.8), 0.18, 0.86);

  for (const side of [-1, 1]) {
    const bx = 512 + fx + side * (isLv1 ? 268 : 270);
    const by = (isLv1 ? 626 : 602) + fy - cheekLift * 0.45;
    const rad = isLv1 ? 128 : 108;
    const g = ctx.createRadialGradient(bx, by, 12, bx, by, rad);
    if (isLv1) {
      // Plush rosy peach-pink oval blush right under the outer lower edge of both baby eyes
      g.addColorStop(0, `rgba(255, 118, 142, ${blushAlpha})`);
      g.addColorStop(0.52, `rgba(255, 160, 172, ${blushAlpha * 0.54})`);
      g.addColorStop(1, 'rgba(255, 174, 184, 0)');
    } else {
      g.addColorStop(0, `rgba(255, 108, 126, ${blushAlpha})`);
      g.addColorStop(0.55, `rgba(255, 148, 152, ${blushAlpha * 0.44})`);
      g.addColorStop(1, 'rgba(255, 148, 152, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(bx, by, rad, isLv1 ? 82 : 66, side * -0.06, 0, Math.PI * 2);
    ctx.fill();

    // Soft-vinyl Pop-Mart doll specular cheek dots on Lv.1
    if (isLv1) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
      ctx.beginPath();
      ctx.arc(bx - side * 18, by - 14, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(bx - side * 38, by - 4, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (isBlush || blushAmount > 0.58 || (isLv1 && isHappy)) {
      ctx.save();
      ctx.strokeStyle = isLv1
        ? `rgba(255, 110, 136, ${clamp(blushAlpha * 0.55, 0.24, 0.52)})`
        : `rgba(245, 76, 98, ${clamp(blushAlpha * 0.72, 0.25, 0.65)})`;
      ctx.lineWidth = isLv1 ? 5.5 : 6.5;
      ctx.lineCap = 'round';
      for (let k = -1; k <= 1; k++) {
        const lx = bx + k * 24;
        ctx.beginPath();
        ctx.moveTo(lx - 8, by + 16);
        ctx.lineTo(lx + 10, by - 14);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // --- 2. Soft Contact Shadow Under Real 3D Sculpted Cheek Band-Aid (Lv.4 & Lv.5) ---
  if (stageLevel >= 4) {
    ctx.save();
    ctx.translate(788, 624);
    ctx.rotate(-0.48);
    const bandShadow = ctx.createRadialGradient(0, 4, 14, 0, 4, 74);
    bandShadow.addColorStop(0, 'rgba(116, 66, 48, 0.34)');
    bandShadow.addColorStop(0.68, 'rgba(128, 78, 60, 0.16)');
    bandShadow.addColorStop(1, 'rgba(128, 78, 60, 0)');
    ctx.fillStyle = bandShadow;
    ctx.beginPath();
    ctx.roundRect(-68, -28, 136, 62, 28);
    ctx.fill();
    ctx.restore();
  }

  // --- 3. HUGE Soulful Emerald-Teal Pop-Mart Anime Eyes ---
  const drawEye = (side: -1 | 1) => {
    const cx = 512 + fx + side * eyeSpacing;
    const cy = eyeCenterY + fy;
    ctx.save();
    ctx.translate(cx, cy);

    const isWinkEye = isWhisper && side === -1;

    if (sandboxFault && !isSleepy) {
      // Adorable comic dizzy spiral / "> <" eyes when sandbox is faulted & bandaged!
      ctx.strokeStyle = '#26140f';
      ctx.lineWidth = 22;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (side === -1) {
        ctx.beginPath();
        ctx.moveTo(-76, -42);
        ctx.lineTo(54, 4);
        ctx.lineTo(-76, 52);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(76, -42);
        ctx.lineTo(-54, 4);
        ctx.lineTo(76, 52);
        ctx.stroke();
      }
      ctx.restore();
    } else if (isWinkEye) {
      ctx.strokeStyle = isLv1 ? '#5a3529' : '#26140f';
      ctx.lineWidth = isLv1 ? 14 : 20;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-98, 12);
      ctx.quadraticCurveTo(0, -34, 96, 18);
      ctx.stroke();
      ctx.restore();
    } else if (isSleepy) {
      const rx = 122 * eyeScaleX;
      const ry = 42 * eyeScaleY;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(0, 18, rx * 0.86, ry * 0.72, 0, 0, Math.PI);
      ctx.closePath();
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#00a896';
      ctx.beginPath();
      ctx.arc(0, 18, 48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#081b24';
      ctx.beginPath();
      ctx.arc(0, 18, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-14, 14, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = isLv1 ? '#5a3529' : '#26140f';
      ctx.lineWidth = isLv1 ? 14 : 20;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-108, 14);
      ctx.quadraticCurveTo(0, 34, 108, 12);
      ctx.stroke();
      ctx.restore();
    } else {
      const open = Math.max(0.06, 1 - blink * 0.95);
      const wideBoost = isSurprised ? 1.12 : isCurious || isHappy ? 1.05 : 1.0;
      const rx = 126 * eyeScaleX * wideBoost;
      const ry = 112 * eyeScaleY * open * wideBoost;

      // Lv.1 has ZERO tilt (pure round dewy baby puppy eyes); Lv.2-5 progressively sharpen
      const tiltMul = isLv1 ? 0 : isLv2 ? 0.55 : isLv3 ? 0.72 : 1.0;
      if (tiltMul > 0) {
        ctx.rotate(side * -0.085 * tiltMul);
      }

      if (open > 0.42 && !isLv1) {
        ctx.strokeStyle = 'rgba(138, 92, 76, 0.36)';
        ctx.lineWidth = 5.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.ellipse(0, -18, rx * 0.86, ry * 0.92, 0, Math.PI * 1.14, Math.PI * 1.86);
        ctx.stroke();
      }

      const traceEyeShape = () => {
        ctx.beginPath();
        if (isLv1) {
          // Giant dewy round puppy/baby eyes (fuller rounder ellipse)
          ctx.ellipse(0, 2, rx * 0.96, ry * 1.07, 0, 0, Math.PI * 2);
        } else {
          ctx.moveTo(-rx, 6 * open);
          ctx.bezierCurveTo(-rx * 0.72, -ry * 1.18, rx * 0.72, -ry * 1.18, rx, 2 * open);
          const lowerLift = isHappy ? 0.82 : 1.04;
          ctx.bezierCurveTo(rx * 0.78, ry * lowerLift, -rx * 0.78, ry * lowerLift, -rx, 6 * open);
          ctx.closePath();
        }
      };

      traceEyeShape();
      ctx.fillStyle = isLv1 ? '#fffefb' : '#ffffff';
      ctx.fill();

      ctx.save();
      ctx.clip();

      // Pure bright milky-white sclera on Lv.1 (NO dark gloomy upper sclera shadow!)
      if (!isLv1) {
        const scleraShade = ctx.createLinearGradient(0, -ry, 0, ry * 0.35);
        scleraShade.addColorStop(0, 'rgba(150, 184, 206, 0.52)');
        scleraShade.addColorStop(0.45, 'rgba(202, 224, 236, 0.14)');
        scleraShade.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = scleraShade;
        ctx.fillRect(-rx - 14, -ry - 14, rx * 2 + 28, ry * 1.65);
      }

      const focusScanX = isFocused
        ? (isLv1 ? 0.5 : 1) * (Math.sin(t * 3.6) * 22 + Math.sin(t * 7.4) * 6)
        : 0;
      const focusScanY = isFocused ? (isLv1 ? 6 : 14) + Math.cos(t * 2.5) * 6 : 0;
      const poeticLookY = isPoetic ? -16 : 0;
      const px = lookX * 26 + (isTsundere && !isLv1 ? 28 : 0) + focusScanX;
      const py = -lookY * 18 + focusScanY + poeticLookY;
      const irisR = (isSurprised ? 78 : 88) * (isLv1 ? 1.24 : isLv2 || isLv3 ? 1.06 : 1.0);

      // Limbal ring (softer warm deep-teal on Lv.1)
      ctx.fillStyle = isLv1 ? '#094a57' : '#042c36';
      ctx.beginPath();
      ctx.arc(px, py + 3, irisR + (isLv1 ? 4 : 6), 0, Math.PI * 2);
      ctx.fill();

      // Vibrant luminous emerald-teal iris gradient
      const irisGrad = ctx.createRadialGradient(px, py + 16, 10, px, py, irisR);
      if (isLv1) {
        irisGrad.addColorStop(0, '#6effef');
        irisGrad.addColorStop(0.42, '#0ee6cc');
        irisGrad.addColorStop(0.76, '#04a89a');
        irisGrad.addColorStop(0.94, '#085d6b');
        irisGrad.addColorStop(1, '#063c48');
      } else {
        irisGrad.addColorStop(0, '#6afff3');
        irisGrad.addColorStop(0.38, '#00e5c7');
        irisGrad.addColorStop(0.72, '#00a896');
        irisGrad.addColorStop(0.92, '#045764');
        irisGrad.addColorStop(1, '#03303a');
      }
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.arc(px, py + 3, irisR, 0, Math.PI * 2);
      ctx.fill();

      // Rich luminous teal-mint lower jewel glow (#6effef)
      const glowRadius = isLv1 ? irisR * 0.68 : 58;
      const glowY = isLv1 ? py + irisR * 0.36 : py + 34;
      const glowGrad = ctx.createRadialGradient(px, glowY + 6, 6, px, glowY, glowRadius);
      if (isLv1) {
        glowGrad.addColorStop(0, 'rgba(110, 255, 239, 0.98)');
        glowGrad.addColorStop(0.55, 'rgba(110, 255, 239, 0.58)');
        glowGrad.addColorStop(1, 'rgba(110, 255, 239, 0)');
      } else {
        glowGrad.addColorStop(0, 'rgba(190, 255, 248, 0.98)');
        glowGrad.addColorStop(0.58, 'rgba(48, 248, 224, 0.46)');
        glowGrad.addColorStop(1, 'rgba(48, 248, 224, 0)');
      }
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(px, glowY, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // Velvety glossy dark-emerald jewel pupil (~58% of iris radius on Lv.1!)
      const pupilR = isLv1
        ? irisR * (isSurprised ? 0.52 : 0.58)
        : isSurprised
          ? 30
          : isBlush || isHappy
            ? 44
            : 38;
      if (isLv1) {
        const pupilGrad = ctx.createRadialGradient(
          px - pupilR * 0.2,
          py - pupilR * 0.25,
          6,
          px,
          py - 1,
          pupilR
        );
        pupilGrad.addColorStop(0, '#104950');
        pupilGrad.addColorStop(0.52, '#082d35');
        pupilGrad.addColorStop(1, '#041c24');
        ctx.fillStyle = pupilGrad;
      } else {
        ctx.fillStyle = '#091822';
      }
      ctx.beginPath();
      ctx.arc(px, py - 2, pupilR, 0, Math.PI * 2);
      ctx.fill();

      // Oversized crisp upper-left white pearl highlight + bright lower-right dot
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(
        px - (isLv1 ? 38 : 31),
        py - (isLv1 ? 38 : 30),
        isLv1 ? 38 : 26,
        isLv1 ? 30 : 20,
        -0.35,
        0,
        Math.PI * 2
      );
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
      ctx.beginPath();
      ctx.arc(px + (isLv1 ? 38 : 30), py + (isLv1 ? 32 : 24), isLv1 ? 18 : 11.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(220, 255, 252, 0.9)';
      ctx.beginPath();
      ctx.arc(px - (isLv1 ? 42 : 36), py + (isLv1 ? 26 : 22), isLv1 ? 10.5 : 6.4, 0, Math.PI * 2);
      ctx.fill();

      // Twinkling 4-point star catchlight (ALWAYS on Lv.1 baby eyes, plus happy/proud/blush/surprised!)
      if (isLv1 || isHappy || isProud || isBlush || isSurprised) {
        ctx.save();
        ctx.translate(px + (isLv1 ? 34 : 30), py - (isLv1 ? 32 : 28));
        const sr = isLv1 ? 22 + Math.sin(t * 4.5 + side) * 2.8 : isBlush ? 16 : 13;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(0, -sr);
        ctx.quadraticCurveTo(3.5, -3.5, sr, 0);
        ctx.quadraticCurveTo(3.5, 3.5, 0, sr);
        ctx.quadraticCurveTo(-3.5, 3.5, -sr, 0);
        ctx.quadraticCurveTo(-3.5, -3.5, 0, -sr);
        ctx.fill();
        ctx.restore();
      }

      // Confident upper eyelid hood (NEVER dulling Lv.1's sparkling baby eyes!)
      if (!isLv1 && (isTsundere || isCool || isFocused || isPoetic || (stageLevel >= 4 && expression === 'smirk'))) {
        const lidDrop = isCool
          ? 34
          : isTsundere
            ? 32
            : isPoetic
              ? 24
              : isFocused
                ? 22
                : 12;
        ctx.fillStyle = '#fbf2eb';
        ctx.beginPath();
        ctx.moveTo(-rx - 18, -ry - 22);
        ctx.lineTo(rx + 18, -ry - 22);
        ctx.lineTo(rx + 18, -ry + lidDrop + side * -6);
        ctx.lineTo(-rx - 18, -ry + lidDrop + side * 6);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();

      // Soft warm milk-chocolate lash on Lv.1 (NO harsh black eyeliner!); bold curved lash on Lv.2-5
      if (isLv1) {
        ctx.strokeStyle = '#5a3529';
        ctx.lineWidth = 11;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.ellipse(0, 2, rx * 0.96, ry * 1.07, 0, Math.PI * 1.12, Math.PI * 1.88);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(116, 72, 58, 0.24)';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.ellipse(0, 2, rx * 0.96, ry * 1.07, 0, Math.PI * 0.16, Math.PI * 0.84);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#25130e';
        ctx.lineWidth = 22;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-rx - (side === -1 ? 14 : 4), 4 * open);
        ctx.bezierCurveTo(
          -rx * 0.7,
          -ry * 1.18,
          rx * 0.7,
          -ry * 1.18,
          rx + (side === 1 ? 14 : 4),
          0
        );
        ctx.stroke();

        ctx.strokeStyle = 'rgba(46, 24, 18, 0.52)';
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(-rx * 0.76, ry * (isHappy ? 0.44 : 0.56));
        ctx.quadraticCurveTo(
          0,
          ry * (isHappy ? 0.84 : 1.05),
          rx * 0.76,
          ry * (isHappy ? 0.42 : 0.54)
        );
        ctx.stroke();
      }

      ctx.restore();
    }

    // --- Stage-Tailored Eyebrows ---
    ctx.save();
    ctx.translate(cx, cy - (isLv1 ? 174 : 134));

    let tilt = 0;
    let lift = -browLift * 16;
    if (isLv1) {
      // ALWAYS soft, innocent baby/puppy eyebrows on Lv.1 — NEVER angry V-brows!
      tilt = side === -1 ? -0.16 : 0.16;
      if (isSurprised) {
        lift += -18;
      } else if (isSleepy) {
        lift += 8;
      } else if (isHappy || isPoetic || isBlush) {
        lift += -12;
      } else {
        lift += -8;
      }
    } else if (isTsundere) {
      tilt = side === -1 ? 0.34 : -0.34;
      lift += 14;
    } else if (isSurprised) {
      tilt = side === -1 ? -0.18 : 0.18;
      lift += -28;
    } else if (isBlush) {
      tilt = side === -1 ? -0.22 : 0.22;
      lift += -8;
    } else if (isCurious) {
      tilt = side === -1 ? 0.10 : -0.26;
      lift += side === 1 ? -22 : 4;
    } else if (isFocused) {
      tilt = side === -1 ? 0.24 : -0.26;
      lift += 8;
    } else if (isSleepy) {
      tilt = side === -1 ? -0.18 : 0.18;
      lift += 16;
    } else if (isHappy || isPoetic) {
      tilt = side === -1 ? -0.10 : 0.10;
      lift += -16;
    } else if (isLv2) {
      // Playful mischievous ("调皮古灵精怪") eyebrows — softer, never angry!
      tilt = side === -1 ? 0.16 : -0.18;
      lift += side === 1 ? -10 : 2;
    } else if (isCool || isProud) {
      tilt = side === -1 ? 0.22 : -0.24;
      lift += side === 1 ? -14 : 2;
    } else {
      tilt = side === -1 ? 0.25 : -0.27;
      lift += side === 1 ? -10 : 4;
    }

    if (isLv1) {
      // Only gentle upward bounce on Lv.1; never apply angry inward slant
      lift += -Math.abs(browTilt) * 5;
    } else {
      tilt += side * -browTilt * 0.16;
      lift += -browTilt * 10;
    }

    ctx.translate(0, lift);
    ctx.rotate(tilt);

    if (isLv1) {
      // Tiny, dainty, softly-curved warm cocoa bean/arc baby eyebrows
      ctx.strokeStyle = '#8a5a4a';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-28, 6);
      ctx.quadraticCurveTo(0, -10, 28, 6);
      ctx.stroke();
    } else if (isLv2) {
      // Softened playful rounded-tip eyebrows for Lv.2
      ctx.strokeStyle = '#422219';
      ctx.lineWidth = 22;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (side === -1) {
        ctx.moveTo(-76, 8);
        ctx.quadraticCurveTo(-4, -14, 74, -4);
      } else {
        ctx.moveTo(76, 8);
        ctx.quadraticCurveTo(4, -14, -74, -4);
      }
      ctx.stroke();
    } else {
      const browGrad = ctx.createLinearGradient(-92, 0, 92, 0);
      browGrad.addColorStop(0, '#361c14');
      browGrad.addColorStop(0.5, '#522e22');
      browGrad.addColorStop(1, '#341a12');
      ctx.fillStyle = browGrad;
      const bw = isLv3 ? 0.92 : 1.0;
      const bh = 1.0;
      ctx.beginPath();
      if (side === -1) {
        ctx.moveTo(-92 * bw, 6 * bh);
        ctx.quadraticCurveTo(-10 * bw, -24 * bh, 86 * bw, -15 * bh);
        ctx.quadraticCurveTo(96 * bw, 3 * bh, 80 * bw, 20 * bh);
        ctx.quadraticCurveTo(-8 * bw, 10 * bh, -92 * bw, 16 * bh);
      } else {
        ctx.moveTo(92 * bw, 6 * bh);
        ctx.quadraticCurveTo(10 * bw, -24 * bh, -86 * bw, -15 * bh);
        ctx.quadraticCurveTo(-96 * bw, 3 * bh, -80 * bw, 20 * bh);
        ctx.quadraticCurveTo(8 * bw, 10 * bh, 92 * bw, 16 * bh);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };

  drawEye(-1);
  drawEye(1);

  // --- 4. Soft Ambient Shadow Anchor Beneath 3D Button Nose ---
  if (stageLevel >= 2) {
    ctx.save();
    ctx.translate(512, 586);
    const noseShade = ctx.createRadialGradient(0, 2, 4, 0, 2, 34);
    noseShade.addColorStop(0, 'rgba(176, 112, 94, 0.42)');
    noseShade.addColorStop(0.58, 'rgba(196, 134, 114, 0.18)');
    noseShade.addColorStop(1, 'rgba(196, 134, 114, 0)');
    ctx.fillStyle = noseShade;
    ctx.beginPath();
    ctx.ellipse(0, 2, 30, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // --- 5. Crystal-Clear Audio-Synced Talking Mouth (Stage-Tailored!) ---
  const mx = 512 + fx;
  const my = mouthCenterY + fy;
  ctx.save();
  ctx.translate(mx, my);
  ctx.strokeStyle = isLv1 ? '#6e3434' : '#331812';
  ctx.lineWidth = isLv1 ? 8.5 : 12;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const openAmt = clamp(mouthOpen, 0, 1);

  if (isSleepy && openAmt < 0.08) {
    const breathe = Math.sin(t * 2.1) * 4;
    ctx.fillStyle = isLv1 ? '#eb7488' : '#bf4c5b';
    ctx.beginPath();
    ctx.ellipse(0, 10, (isLv1 ? 14 : 17) + breathe * 0.4, (isLv1 ? 16 : 19) + breathe * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (openAmt > 0.065) {
    if (isLv1) {
      // === Lv.1 ENDURABLY SOFT ROUND PEACH-PINK BABY "o" / "a" SPEECH MOUTH + CUTE PINK TONGUE ===
      const mw = lerp(22, 48, openAmt * 0.72 + 0.28) * (1 - vowelRound * 0.24);
      const mh = lerp(16, 54, Math.pow(openAmt, 0.85)) * (0.94 + vowelRound * 0.22);

      const mGrad = ctx.createLinearGradient(0, -8, 0, mh + 14);
      mGrad.addColorStop(0, '#b53f55');
      mGrad.addColorStop(0.55, '#e2647c');
      mGrad.addColorStop(1, '#ff90a4');
      ctx.fillStyle = mGrad;

      ctx.beginPath();
      ctx.ellipse(0, mh * 0.36, mw, mh * 0.64, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#ffb5c4';
      ctx.beginPath();
      ctx.ellipse(0, mh * 0.74, mw * 0.78, mh * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.stroke();
    } else {
      // === Lv.2-5 EXPRESSIVE CONTINUOUS TALKING MOUTH (a/e wide <-> o/u rounded + ruby interior + signature fang!) ===
      const wideFactor = 1 - vowelRound * 0.42;
      const mw = lerp(48, 82, openAmt * 0.72 + 0.28) * wideFactor;
      const mh = lerp(16, 66, Math.pow(openAmt, 0.84)) * (0.88 + vowelRound * 0.24);
      const rightLift = lerp(-14, -6, vowelRound);
      const topArch = lerp(5, -9, vowelRound);

      const mouthGrad = ctx.createLinearGradient(0, -14, 0, mh + 16);
      mouthGrad.addColorStop(0, '#6a1927');
      mouthGrad.addColorStop(0.55, '#9f2c3e');
      mouthGrad.addColorStop(1, '#c24355');
      ctx.fillStyle = mouthGrad;

      ctx.beginPath();
      ctx.moveTo(-mw, 0);
      ctx.quadraticCurveTo(2, topArch, mw, rightLift);
      ctx.bezierCurveTo(mw * 0.84, mh * 0.88 + 14, mw * 0.34, mh + 18, 0, mh + 18);
      ctx.bezierCurveTo(-mw * 0.34, mh + 18, -mw * 0.84, mh * 0.88 + 14, -mw, 0);
      ctx.closePath();
      ctx.fill();

      ctx.save();
      ctx.clip();

      const teethDrop = lerp(20, 12, vowelRound);
      ctx.fillStyle = '#fffefa';
      ctx.beginPath();
      ctx.moveTo(-mw * 0.92, -18);
      ctx.lineTo(mw * 0.92, -18);
      ctx.lineTo(mw * 0.84, teethDrop + rightLift * 0.55);
      ctx.quadraticCurveTo(0, teethDrop + 4, -mw * 0.84, teethDrop - 1);
      ctx.closePath();
      ctx.fill();

      // Signature tiny sharp fang peeking while speaking on Lv.2-Lv.5!
      if (vowelRound < 0.72) {
        const fangX = mw * 0.52;
        const fangTopY = teethDrop + rightLift * 0.45 - 6;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(fangX - 10, fangTopY);
        ctx.lineTo(fangX, fangTopY + 17);
        ctx.lineTo(fangX + 9, fangTopY - 3);
        ctx.closePath();
        ctx.fill();
      }

      const tongueGrad = ctx.createRadialGradient(0, mh + 10, 4, 0, mh + 10, mw * 0.74);
      tongueGrad.addColorStop(0, '#ff9aa8');
      tongueGrad.addColorStop(1, '#e66378');
      ctx.fillStyle = tongueGrad;
      ctx.beginPath();
      ctx.ellipse(2, mh + 14, mw * 0.62, Math.max(14, mh * 0.52), 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(182, 126, 110, 0.36)';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(-mw * 0.35, mh + 28);
      ctx.quadraticCurveTo(0, mh + 35, mw * 0.35, mh + 27);
      ctx.stroke();
    }
  } else if (sandboxFault) {
    // Wobbly comic "oops!" squiggly mouth when bandaged
    ctx.beginPath();
    ctx.moveTo(-44, 14);
    ctx.quadraticCurveTo(-22, -6, 0, 12);
    ctx.quadraticCurveTo(22, 30, 44, 10);
    ctx.stroke();
  } else if (isSurprised) {
    ctx.fillStyle = isLv1 ? '#e2647c' : '#a83042';
    ctx.beginPath();
    ctx.ellipse(0, 12, isLv1 ? 19 : 24, isLv1 ? 24 : 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (isLv1) {
    // Lv.1 ALWAYS adorable petite ":3" / "ω" baby cat-smile (or soft peach-pink happy baby giggle!)
    if (isHappy || isProud) {
      const mGrad = ctx.createLinearGradient(0, -2, 0, 44);
      mGrad.addColorStop(0, '#d85c74');
      mGrad.addColorStop(1, '#ff90a4');
      ctx.fillStyle = mGrad;
      ctx.beginPath();
      ctx.moveTo(-36, 0);
      ctx.quadraticCurveTo(0, 5, 36, 0);
      ctx.quadraticCurveTo(28, 40, 0, 40);
      ctx.quadraticCurveTo(-28, 40, -36, 0);
      ctx.closePath();
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#ffb8c7';
      ctx.beginPath();
      ctx.ellipse(0, 35, 25, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.stroke();
    } else {
      // Tiny soft pink smile dimple beneath the petite ":3" / "ω" cat-smile
      ctx.save();
      ctx.fillStyle = 'rgba(255, 134, 158, 0.48)';
      ctx.beginPath();
      ctx.ellipse(0, 22, 16, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(-32, 4);
      ctx.quadraticCurveTo(-16, 21, 0, 6);
      ctx.quadraticCurveTo(16, 21, 32, 4);
      ctx.stroke();
    }
  } else if (isTsundere) {
    ctx.beginPath();
    ctx.moveTo(-48, 12);
    ctx.quadraticCurveTo(-18, -10, 4, 5);
    ctx.quadraticCurveTo(26, -10, 50, 10);
    ctx.stroke();
  } else if (isBlush) {
    ctx.beginPath();
    ctx.moveTo(-34, 4);
    ctx.quadraticCurveTo(0, 22, 34, 0);
    ctx.stroke();
  } else if (isHappy) {
    ctx.fillStyle = '#aa3042';
    ctx.beginPath();
    ctx.moveTo(-72, -4);
    ctx.quadraticCurveTo(0, 6, 74, -14);
    ctx.quadraticCurveTo(52, 58, 0, 58);
    ctx.quadraticCurveTo(-52, 58, -72, -4);
    ctx.closePath();
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-76, -18, 152, 22);
    ctx.fillStyle = '#ff8b9c';
    ctx.beginPath();
    ctx.ellipse(0, 48, 44, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.stroke();
  } else if (isWhisper) {
    ctx.beginPath();
    ctx.moveTo(-26, 8);
    ctx.quadraticCurveTo(14, 16, 52, -12);
    ctx.stroke();
  } else if (isPoetic) {
    ctx.beginPath();
    ctx.moveTo(-48, 2);
    ctx.quadraticCurveTo(2, 26, 50, -6);
    ctx.stroke();
  } else if (isFocused || isCurious) {
    ctx.beginPath();
    ctx.moveTo(-46, 7);
    ctx.quadraticCurveTo(6, 18, 54, -12);
    ctx.stroke();
  } else if (isLv2 || isLv3) {
    // Lv.2 & Lv.3 mischievous smirk with prominent first signature tiny sharp fang!
    ctx.beginPath();
    ctx.moveTo(-62, 6);
    ctx.quadraticCurveTo(4, 30, 68, -14);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(28, 3);
    ctx.lineTo(42, 30);
    ctx.lineTo(54, -6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#331812';
    ctx.lineWidth = 6;
    ctx.stroke();
  } else {
    // Lv.4 & Lv.5 ICONIC 1:1 moss-stage-hero.jpg WIDE ROGUISH PEARLY-WHITE GRIN + SHARP SIGNATURE FANG!
    const scaleW = isProud ? 1.08 : 1.0;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-78 * scaleW, 2);
    ctx.quadraticCurveTo(10, 24, 86 * scaleW, -24);
    ctx.quadraticCurveTo(20, 58, -78 * scaleW, 2);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(205, 214, 228, 0.36)';
    ctx.fillRect(-84, -28, 176, 17);
    ctx.restore();

    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(38 * scaleW, -4);
    ctx.lineTo(50 * scaleW, 22);
    ctx.lineTo(62 * scaleW, -13);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 24, 18, 0.72)';
    ctx.lineWidth = 4.8;
    ctx.stroke();
  }
  ctx.restore();
}
