import * as THREE from 'three';
import type { EvolutionStageLevel } from '../../core/evolutionTypes';
import {
  addStylizedMesh,
  clamp,
  createForeheadBandageAndSmoke,
  createMagnifierProp,
  createStageFaceCanvas,
  createVolumetricScarfRibbon,
  disposeObjectTree,
  lerp,
  smoothstep,
  updateBandageSmoke,
  updateVolumetricScarfRibbon,
  type ArticulatedArmRig,
  type ArticulatedLegRig,
  type SharedStageMaterials,
  type StageCharacterRig,
  type VolumetricScarfRibbon,
} from './stageFaceCanvas';

interface SurfaceSample {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

/**
 * Evaluates a plump Pop-Mart designer-toy rounded cat head centered around y = 0.
 * Features wide cute cheeks, gently rounded chin, and a subtly flattened front face
 * zone so the dynamic 512x512 anime face texture reads crystal-clear.
 */
function evalCatHeadRaw(
  theta: number,
  v: number,
  rxBase: number,
  ryBase: number,
  rzBase: number
): { x: number; y: number; z: number } {
  const phi = (v - 0.5) * Math.PI; // -PI/2 (chin) .. +PI/2 (crown)
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);

  // Cute designer-toy cheek fullness around lower-middle head
  const cheekBand = Math.exp(-Math.pow((v - 0.38) / 0.20, 2));
  const cheekBoost = 1 + cheekBand * 0.135;
  const crownRound = v > 0.65 ? 1 - Math.pow((v - 0.65) / 0.35, 2) * 0.04 : 1;

  // Gentle front face flattening for crisp eyes & lip-sync mouth
  const frontFactor = Math.max(0, Math.sin(theta));
  const faceFlatten = 1 - frontFactor * Math.exp(-Math.pow((v - 0.46) / 0.24, 2)) * 0.085;

  const rx = rxBase * cheekBoost * crownRound;
  const rz = rzBase * (1 + cheekBand * 0.05) * crownRound * faceFlatten;

  return {
    x: Math.cos(theta) * cosP * rx,
    y: sinP * ryBase,
    z: Math.sin(theta) * cosP * rz,
  };
}

function evalCatHeadSurface(
  theta: number,
  v: number,
  rxBase: number,
  ryBase: number,
  rzBase: number
): SurfaceSample {
  const epsU = 0.005;
  const epsV = 0.004;
  const p = evalCatHeadRaw(theta, v, rxBase, ryBase, rzBase);
  const pu = evalCatHeadRaw(theta - epsU, v, rxBase, ryBase, rzBase);
  const pv = evalCatHeadRaw(theta, Math.min(0.996, v + epsV), rxBase, ryBase, rzBase);

  const tx = pu.x - p.x;
  const ty = pu.y - p.y;
  const tz = pu.z - p.z;
  const bx = pv.x - p.x;
  const by = pv.y - p.y;
  const bz = pv.z - p.z;

  let nx = ty * bz - tz * by;
  let ny = tz * bx - tx * bz;
  let nz = tx * by - ty * bx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;

  return { x: p.x, y: p.y, z: p.z, nx, ny, nz };
}

function createCatHeadGeometry(
  stageLevel: EvolutionStageLevel,
  rxBase: number,
  ryBase: number,
  rzBase: number
): THREE.BufferGeometry {
  const segU = 56;
  const segV = 44;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Bright porcelain pearl-lavender face grading smoothly to satin pearl-violet / obsidian-violet crown & back
  const cFace = new THREE.Color(stageLevel <= 2 ? '#fbf7ff' : '#f5f0ff');
  const cCheek = new THREE.Color(stageLevel <= 2 ? '#efe6ff' : '#e5dcff');
  const cCrown = new THREE.Color(
    stageLevel === 1
      ? '#d8c8ff'
      : stageLevel === 2
        ? '#bfa8ff'
        : stageLevel === 3
          ? '#6f62a8'
          : stageLevel === 4
            ? '#2d284a'
            : '#1d1a33'
  );
  const cBack = new THREE.Color(
    stageLevel === 1
      ? '#cab6fa'
      : stageLevel === 2
        ? '#9d88e8'
        : stageLevel === 3
          ? '#4b417a'
          : stageLevel === 4
            ? '#221e38'
            : '#141226'
  );
  const tmp = new THREE.Color();

  for (let iv = 0; iv <= segV; iv++) {
    const v = 0.015 + (iv / segV) * 0.97;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const p = evalCatHeadRaw(theta, v, rxBase, ryBase, rzBase);

      // Keep the front face zone bright porcelain-pearl for crystal-clear eyes & mouth!
      const frontAmt = smoothstep(-0.15, 0.55, Math.sin(theta));
      const crownMask = smoothstep(0.62, 0.90, v);
      const backMask = (1 - frontAmt) * smoothstep(0.28, 0.72, v);

      tmp.copy(cCheek).lerp(cFace, frontAmt * (1 - crownMask * 0.75));
      tmp.lerp(cCrown, crownMask * (stageLevel <= 2 ? 0.65 : 0.92));
      tmp.lerp(cBack, backMask * (stageLevel <= 2 ? 0.42 : 0.85));

      positions.push(p.x, p.y, p.z);
      colors.push(tmp.r, tmp.g, tmp.b);
      uvs.push(u, iv / segV);
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = a + 1;
      const c = a + (segU + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCatFacePatchGeometry(
  rxBase: number,
  ryBase: number,
  rzBase: number
): THREE.BufferGeometry {
  const segU = 36;
  const segV = 30;
  const thetaCenter = Math.PI / 2;
  const halfArc = 0.95;
  const vMin = 0.16;
  const vMax = 0.76;
  const normalOffset = 0.0058;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const tv = iv / segV;
    const v = vMin + tv * (vMax - vMin);
    for (let iu = 0; iu <= segU; iu++) {
      const tu = iu / segU;
      const theta = thetaCenter + halfArc - tu * (halfArc * 2);
      const s = evalCatHeadSurface(theta, v, rxBase, ryBase, rzBase);
      positions.push(
        s.x + s.nx * normalOffset,
        s.y + s.ny * normalOffset,
        s.z + s.nz * normalOffset
      );
      normals.push(s.nx, s.ny, s.nz);
      uvs.push(tu, tv);
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = a + 1;
      const c = a + (segU + 1);
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Sculpted curved tapered tube along a CatmullRomCurve3 (used for drooping fold-ear flaps & articulated cat tail).
 */
function createTaperedCurveGeometry(
  curve: THREE.CatmullRomCurve3,
  rStart: number,
  rEnd: number,
  segs: number,
  radSegs: number,
  flattenZ = 1
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segs, false);
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const pt = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    const profile = lerp(rStart, rEnd, Math.pow(t, 0.85));
    const capDome = t > 0.85 ? Math.sqrt(Math.max(0.02, 1 - Math.pow((t - 0.85) / 0.15, 2))) : 1;
    const r = Math.max(0.004, profile * capDome);

    for (let j = 0; j <= radSegs; j++) {
      const a = (j / radSegs) * Math.PI * 2;
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r * flattenZ;
      positions.push(
        pt.x + N.x * ca + B.x * sa,
        pt.y + N.y * ca + B.y * sa,
        pt.z + N.z * ca + B.z * sa
      );
    }
  }

  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radSegs; j++) {
      const a = i * (radSegs + 1) + j;
      const b = a + 1;
      const c = a + (radSegs + 1);
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an ultra-cute, sleek designer-toy 3D 「赛博折耳猫」 across Lv.1 -> Lv.5.
 * Implements the exact StageCharacterRig interface with zero per-frame allocations.
 */
export function buildCyberCatRig(
  stageLevel: EvolutionStageLevel,
  shared: SharedStageMaterials,
  _holoTex?: THREE.CanvasTexture
): StageCharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const isStanding = stageLevel >= 3;
  const pelvisBaseY =
    stageLevel === 1 ? 0 : stageLevel === 2 ? 0 : stageLevel === 3 ? 0.38 : stageLevel === 4 ? 0.50 : 0.62;
  const totalHeight =
    stageLevel === 1 ? 1.08 : stageLevel === 2 ? 1.38 : stageLevel === 3 ? 1.68 : stageLevel === 4 ? 2.04 : 2.38;

  // --- Designer-Toy Satin Porcelain-Obsidian & Pearl-Violet Vinyl Materials ---
  const porcelainBodyMat = new THREE.MeshPhysicalMaterial({
    color: stageLevel <= 2 ? 0xf3ecff : stageLevel === 3 ? 0xe4dafc : 0x221e36,
    roughness: 0.24,
    metalness: stageLevel >= 4 ? 0.14 : 0.04,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
    sheen: 0.45,
    sheenRoughness: 0.38,
    sheenColor: new THREE.Color(stageLevel >= 4 ? 0x67e8f9 : 0xd8b4fe),
    envMapIntensity: 1.25,
  });

  const porcelainLimbMat = new THREE.MeshPhysicalMaterial({
    color: stageLevel <= 3 ? 0xf6f2ff : 0x2c2744,
    roughness: 0.26,
    metalness: 0.06,
    clearcoat: 0.76,
    clearcoatRoughness: 0.18,
    sheen: 0.38,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color(0xc4b5fd),
    envMapIntensity: 1.18,
  });

  const obsidianVinylMat = new THREE.MeshPhysicalMaterial({
    color: stageLevel <= 2 ? 0x3b3361 : 0x161426,
    roughness: 0.22,
    metalness: 0.22,
    clearcoat: 0.88,
    clearcoatRoughness: 0.12,
    sheen: 0.4,
    sheenRoughness: 0.35,
    sheenColor: new THREE.Color(0x52ecff),
    envMapIntensity: 1.3,
  });

  const violetTrimMat = new THREE.MeshPhysicalMaterial({
    color: 0x7c5cff,
    roughness: 0.28,
    metalness: 0.18,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
    sheen: 0.42,
    sheenColor: new THREE.Color(0xf472b6),
    envMapIntensity: 1.2,
  });

  const neonCyanMat = new THREE.MeshPhysicalMaterial({
    color: 0x52f8ff,
    emissive: 0x12e6ff,
    emissiveIntensity: 1.45,
    roughness: 0.14,
    metalness: 0.12,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.25,
  });

  const neonMagentaMat = new THREE.MeshPhysicalMaterial({
    color: 0xff62c4,
    emissive: 0xf42a9b,
    emissiveIntensity: 1.3,
    roughness: 0.16,
    metalness: 0.12,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.25,
  });

  const pawPadMat = new THREE.MeshPhysicalMaterial({
    color: stageLevel >= 3 ? 0x4ef6ff : 0xff9ec7,
    emissive: stageLevel >= 3 ? 0x16d2f2 : 0xff4f9a,
    emissiveIntensity: stageLevel >= 3 ? 1.1 : 0.42,
    roughness: 0.22,
    metalness: 0.08,
    clearcoat: 0.8,
    envMapIntensity: 1.15,
  });

  const whiteSoleMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f6ff,
    roughness: 0.26,
    metalness: 0.05,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.18,
  });

  const metalAccentMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbe7ff,
    roughness: 0.16,
    metalness: 0.88,
    clearcoat: 0.6,
    envMapIntensity: 1.35,
  });

  // --- Core Hierarchy ---
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, pelvisBaseY, 0);
  bodyPivot.add(pelvisGroup);

  const spineGroup = new THREE.Group();
  spineGroup.position.set(0, isStanding ? 0.04 : 0, 0);
  pelvisGroup.add(spineGroup);

  const stubPaws: THREE.Group[] = [];
  let arms: { left: ArticulatedArmRig; right: ArticulatedArmRig } | undefined;
  let legs: { left: ArticulatedLegRig; right: ArticulatedLegRig } | undefined;
  let magnifierGroup: THREE.Group | undefined;
  const energyRibbons: VolumetricScarfRibbon[] = [];

  // --- Stage-Specific Lower Body, Torso & Limbs ---
  let neckY = 0.44;
  let headRx = 0.42;
  let headRy = 0.36;
  let headRz = 0.38;

  if (!isStanding) {
    // Lv.1 & Lv.2: Plump sitting cyber kitten loaf + cute stubby jelly paws!
    const bodyScale = stageLevel === 1 ? 1.0 : 1.24;
    const torsoH = 0.46 * bodyScale;
    const torsoR = 0.34 * bodyScale;

    const loafProfile = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(torsoR * 0.92, 0.02),
      new THREE.Vector2(torsoR * 1.08, torsoH * 0.32),
      new THREE.Vector2(torsoR * 0.96, torsoH * 0.72),
      new THREE.Vector2(torsoR * 0.68, torsoH),
      new THREE.Vector2(0.01, torsoH + 0.02),
    ];
    const loafMesh = addStylizedMesh(
      spineGroup,
      new THREE.LatheGeometry(loafProfile, 36),
      porcelainBodyMat,
      shared,
      0.011,
      false
    );
    loafMesh.scale.set(1.06, 1, 0.98);

    // Cute glowing belly heart/diamond core
    const bellyCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.11 * bodyScale, 18, 14),
      stageLevel === 1 ? pawPadMat : neonCyanMat
    );
    bellyCore.scale.set(1.1, 1.0, 0.35);
    bellyCore.position.set(0, torsoH * 0.44, torsoR * 0.94);
    spineGroup.add(bellyCore);

    // 4 cute stubby kitten paws (2 front waving stubby paws, 2 bottom sitting toe-bean paws)
    for (const side of [-1, 1]) {
      const frontPaw = new THREE.Group();
      frontPaw.position.set(side * 0.25 * bodyScale, torsoH * 0.64, torsoR * 0.62);
      const pawMesh = addStylizedMesh(
        frontPaw,
        new THREE.CapsuleGeometry(0.068 * bodyScale, 0.08 * bodyScale, 8, 14),
        porcelainLimbMat,
        shared,
        0.008,
        false
      );
      pawMesh.rotation.z = side * 0.38;
      pawMesh.rotation.x = 0.55;
      const pad = new THREE.Mesh(
        new THREE.SphereGeometry(0.036 * bodyScale, 12, 10),
        pawPadMat
      );
      pad.scale.set(1, 0.85, 0.45);
      pad.position.set(side * 0.02 * bodyScale, -0.04 * bodyScale, 0.065 * bodyScale);
      frontPaw.add(pad);
      spineGroup.add(frontPaw);
      stubPaws.push(frontPaw);

      // Cute resting bottom foot paw sitting flush on y = 0
      const footPaw = new THREE.Group();
      footPaw.position.set(side * 0.20 * bodyScale, 0.065 * bodyScale, torsoR * 0.68);
      const footMesh = addStylizedMesh(
        footPaw,
        new THREE.SphereGeometry(0.086 * bodyScale, 16, 12),
        porcelainLimbMat,
        shared,
        0.008,
        false
      );
      footMesh.scale.set(1.0, 0.72, 1.24);
      const footPad = new THREE.Mesh(
        new THREE.SphereGeometry(0.045 * bodyScale, 12, 10),
        pawPadMat
      );
      footPad.scale.set(1.0, 0.7, 0.45);
      footPad.position.set(0, -0.008 * bodyScale, 0.082 * bodyScale);
      footPaw.add(footPad);
      spineGroup.add(footPaw);
    }

    // Glowing Cyber Collar + Bell/Core
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(torsoR * 0.72, 0.026 * bodyScale, 12, 32),
      obsidianVinylMat
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = torsoH * 0.94;
    spineGroup.add(collar);

    const collarGlow = new THREE.Mesh(
      new THREE.TorusGeometry(torsoR * 0.74, 0.011 * bodyScale, 10, 32),
      stageLevel === 1 ? neonCyanMat : neonMagentaMat
    );
    collarGlow.rotation.x = Math.PI / 2;
    collarGlow.position.y = torsoH * 0.94;
    spineGroup.add(collarGlow);

    const bell = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.056 * bodyScale, 1),
      neonCyanMat
    );
    bell.position.set(0, torsoH * 0.87, torsoR * 0.78);
    spineGroup.add(bell);

    neckY = torsoH * 0.96;
    headRx = stageLevel === 1 ? 0.40 : 0.46;
    headRy = stageLevel === 1 ? 0.34 : 0.39;
    headRz = stageLevel === 1 ? 0.37 : 0.42;
  } else {
    // Lv.3, Lv.4, Lv.5: Standing articulated chibi cyber-cat with hoodie/jacket, paws & glowing sneakers!
    const isLv3 = stageLevel === 3;
    const isLv4 = stageLevel === 4;
    const legHScale = isLv3 ? 0.76 : isLv4 ? 1.0 : 1.22;
    const kneeY = isLv3 ? -0.15 : isLv4 ? -0.21 : -0.26;
    const ankleY = isLv3 ? -0.16 : isLv4 ? -0.22 : -0.28;
    const soleDrop = isLv3 ? -0.07 : isLv4 ? -0.07 : -0.08;

    const makeCyberLeg = (side: -1 | 1): ArticulatedLegRig => {
      const hip = new THREE.Group();
      hip.position.set(side * (isLv3 ? 0.155 : isLv4 ? 0.18 : 0.195), 0, 0);
      hip.rotation.z = side * -0.03;

      const thigh = addStylizedMesh(
        hip,
        new THREE.CapsuleGeometry(0.085 * Math.sqrt(legHScale), Math.abs(kneeY) * 0.55, 8, 16),
        stageLevel >= 4 ? obsidianVinylMat : porcelainLimbMat,
        shared,
        0.009,
        stageLevel >= 4
      );
      thigh.position.y = kneeY * 0.5;

      const knee = new THREE.Group();
      knee.position.set(0, kneeY, 0);
      hip.add(knee);

      const calf = addStylizedMesh(
        knee,
        new THREE.CapsuleGeometry(0.068 * Math.sqrt(legHScale), Math.abs(ankleY) * 0.55, 8, 14),
        porcelainLimbMat,
        shared,
        0.008,
        false
      );
      calf.position.y = ankleY * 0.5;

      const ankle = new THREE.Group();
      ankle.position.set(0, ankleY, 0.03);
      ankle.rotation.y = side * 0.14;
      knee.add(ankle);

      // Chunky cyber sneaker with glowing neon sole pad!
      const sole = addStylizedMesh(
        ankle,
        new THREE.CapsuleGeometry(0.095, 0.115, 8, 16),
        whiteSoleMat,
        shared,
        0.01,
        true
      );
      sole.rotation.x = Math.PI / 2;
      sole.scale.set(1.06, 1.0, 0.48);
      sole.position.set(0, soleDrop + 0.042, 0.025);

      const neonPad = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.096, 0.118, 8, 16),
        side === -1 ? neonCyanMat : neonMagentaMat
      );
      neonPad.rotation.x = Math.PI / 2;
      neonPad.scale.set(1.08, 1.02, 0.16);
      neonPad.position.set(0, soleDrop + 0.014, 0.025);
      ankle.add(neonPad);

      const upper = addStylizedMesh(
        ankle,
        new THREE.CapsuleGeometry(0.085, 0.10, 8, 16),
        obsidianVinylMat,
        shared,
        0.009,
        true
      );
      upper.rotation.x = Math.PI / 2;
      upper.scale.set(1.02, 0.98, 0.88);
      upper.position.set(0, soleDrop + 0.095, 0.02);

      // Glowing cyber sneaker strap
      const strap = new THREE.Mesh(
        new THREE.BoxGeometry(0.145, 0.022, 0.04),
        neonCyanMat
      );
      strap.position.set(0, soleDrop + 0.125, 0.065);
      ankle.add(strap);

      const soleAnchor = new THREE.Object3D();
      soleAnchor.position.set(0, soleDrop, 0.025);
      ankle.add(soleAnchor);

      return { hip, knee, ankle, soleAnchor };
    };

    legs = {
      left: makeCyberLeg(-1),
      right: makeCyberLeg(1),
    };
    pelvisGroup.add(legs.left.hip, legs.right.hip);

    // Waist / Shorts base
    const waist = addStylizedMesh(
      pelvisGroup,
      new THREE.CylinderGeometry(isLv3 ? 0.25 : 0.29, isLv3 ? 0.28 : 0.32, 0.16, 24),
      obsidianVinylMat,
      shared,
      0.01,
      true
    );
    waist.scale.set(1.05, 1, 0.88);
    waist.position.y = 0.02;

    // Cyber-Hoodie / Techwear Torso
    const torsoH = isLv3 ? 0.42 : isLv4 ? 0.50 : 0.58;
    const torsoW = isLv3 ? 0.31 : isLv4 ? 0.35 : 0.37;
    const torsoProfile = [
      new THREE.Vector2(torsoW * 0.94, 0),
      new THREE.Vector2(torsoW * 1.04, torsoH * 0.22),
      new THREE.Vector2(torsoW * 0.98, torsoH * 0.62),
      new THREE.Vector2(torsoW * 0.84, torsoH * 0.86),
      new THREE.Vector2(torsoW * 0.52, torsoH),
    ];
    const torsoMesh = addStylizedMesh(
      spineGroup,
      new THREE.LatheGeometry(torsoProfile, 32),
      stageLevel >= 4 ? obsidianVinylMat : porcelainBodyMat,
      shared,
      0.012,
      stageLevel >= 4
    );
    torsoMesh.scale.set(1.06, 1, 0.9);

    // Neon hoodie bottom hem + chest core
    const hem = new THREE.Mesh(
      new THREE.TorusGeometry(torsoW * 0.97, 0.022, 10, 32),
      neonCyanMat
    );
    hem.rotation.x = Math.PI / 2;
    hem.scale.set(1.06, 0.9, 1);
    hem.position.y = 0.02;
    spineGroup.add(hem);

    const chestDiamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(isLv3 ? 0.052 : 0.064, 0),
      neonCyanMat
    );
    chestDiamond.scale.set(1.0, 1.25, 0.42);
    chestDiamond.position.set(0, torsoH * 0.62, torsoW * 0.88);
    spineGroup.add(chestDiamond);

    // Cyber Hoodie Collar & Back Hood Drape (Lv.4–5)
    const collar = addStylizedMesh(
      spineGroup,
      new THREE.TorusGeometry(torsoW * 0.68, isLv3 ? 0.042 : 0.072, 12, 32),
      stageLevel >= 4 ? violetTrimMat : obsidianVinylMat,
      shared,
      0.01,
      true
    );
    collar.rotation.x = Math.PI / 2 + 0.16;
    collar.position.set(0, torsoH * 0.95, -0.02);

    const collarNeon = new THREE.Mesh(
      new THREE.TorusGeometry(torsoW * 0.70, 0.014, 10, 32),
      neonMagentaMat
    );
    collarNeon.rotation.x = Math.PI / 2 + 0.16;
    collarNeon.position.set(0, torsoH * 0.96, -0.01);
    spineGroup.add(collarNeon);

    if (stageLevel >= 4) {
      const backHood = addStylizedMesh(
        spineGroup,
        new THREE.SphereGeometry(0.21, 16, 12),
        obsidianVinylMat,
        shared,
        0.01,
        true
      );
      backHood.scale.set(1.22, 0.7, 0.76);
      backHood.position.set(0, torsoH * 0.78, -torsoW * 0.78);

      // Glowing cyber zipper line
      const zip = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, torsoH * 0.56, 0.016),
        metalAccentMat
      );
      zip.position.set(0, torsoH * 0.44, torsoW * 0.89);
      spineGroup.add(zip);
    }

    // Twin Luminous Cyber Energy Ribbons on Lv.5!
    if (stageLevel === 5) {
      const tailAnchor = new THREE.Group();
      tailAnchor.position.set(0, torsoH * 0.88, -torsoW * 0.75);
      tailAnchor.rotation.y = Math.PI * 0.5;
      spineGroup.add(tailAnchor);

      const r1 = createVolumetricScarfRibbon(
        neonCyanMat,
        shared.outlineGarmentMat,
        0.72,
        0.072,
        0.018,
        0.04,
        -0.06,
        0
      );
      const r2 = createVolumetricScarfRibbon(
        neonMagentaMat,
        shared.outlineGarmentMat,
        0.64,
        0.064,
        0.016,
        -0.02,
        0.06,
        1.7
      );
      tailAnchor.add(r1.group, r2.group);
      energyRibbons.push(r1, r2);
    }

    // Articulated Cyber-Hoodie Paws / Arms
    const armLen = isLv3 ? 0.11 : isLv4 ? 0.145 : 0.175;
    const makeCyberArm = (side: -1 | 1): ArticulatedArmRig => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * (torsoW + 0.055), torsoH * 0.84, 0.01);

      const upper = addStylizedMesh(
        shoulder,
        new THREE.CapsuleGeometry(0.072, armLen * 0.72, 8, 14),
        stageLevel >= 4 ? obsidianVinylMat : porcelainLimbMat,
        shared,
        0.009,
        stageLevel >= 4
      );
      upper.position.y = -armLen * 0.48;

      const elbow = new THREE.Group();
      elbow.position.set(0, -armLen, 0);
      shoulder.add(elbow);

      const lower = addStylizedMesh(
        elbow,
        new THREE.CapsuleGeometry(0.066, armLen * 0.68, 8, 14),
        stageLevel >= 4 ? obsidianVinylMat : porcelainLimbMat,
        shared,
        0.008,
        stageLevel >= 4
      );
      lower.position.y = -armLen * 0.48;

      const cuff = new THREE.Mesh(
        new THREE.TorusGeometry(0.062, 0.014, 10, 20),
        side === -1 ? neonCyanMat : neonMagentaMat
      );
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -armLen * 0.94;
      elbow.add(cuff);

      // Cute plump cat-paw mitten with glowing toe-bean pad!
      const hand = new THREE.Group();
      hand.position.set(0, -armLen * 1.18, 0.012);
      elbow.add(hand);

      const pawBall = addStylizedMesh(
        hand,
        new THREE.SphereGeometry(0.068, 16, 12),
        porcelainLimbMat,
        shared,
        0.008,
        false
      );
      pawBall.scale.set(1.02, 0.94, 0.84);

      const centerPad = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), pawPadMat);
      centerPad.scale.set(1.1, 0.9, 0.45);
      centerPad.position.set(0, -0.012, 0.052);
      hand.add(centerPad);

      for (let tIdx = -1; tIdx <= 1; tIdx++) {
        const toeBean = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), pawPadMat);
        toeBean.position.set(tIdx * 0.026, 0.022 + (tIdx === 0 ? 0.008 : 0), 0.056);
        hand.add(toeBean);
      }

      return { shoulder, elbow, hand };
    };

    arms = {
      left: makeCyberArm(-1),
      right: makeCyberArm(1),
    };
    spineGroup.add(arms.left.shoulder, arms.right.shoulder);

    magnifierGroup = createMagnifierProp(isLv3 ? 0.85 : 0.95);
    magnifierGroup.position.set(0.02, -0.065, 0.095);
    magnifierGroup.rotation.x = 0.35;
    arms.right.hand.add(magnifierGroup);

    neckY = torsoH + 0.02;
    headRx = isLv3 ? 0.45 : isLv4 ? 0.48 : 0.50;
    headRy = isLv3 ? 0.38 : isLv4 ? 0.41 : 0.43;
    headRz = isLv3 ? 0.41 : isLv4 ? 0.44 : 0.46;
  }

  // --- Curved Articulated Neon-Tip Cat Tail ---
  const tailScale = lerp(0.74, 1.15, (stageLevel - 1) / 4);
  const tailRoot = new THREE.Group();
  tailRoot.position.set(0, isStanding ? 0.10 : 0.16 * tailScale, isStanding ? -0.26 : -0.32);
  pelvisGroup.add(tailRoot);

  const tailBaseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.02, 0.05 * tailScale, -0.18 * tailScale),
    new THREE.Vector3(0.06 * tailScale, 0.16 * tailScale, -0.30 * tailScale),
  ]);
  addStylizedMesh(
    tailRoot,
    createTaperedCurveGeometry(tailBaseCurve, 0.052 * tailScale, 0.044 * tailScale, 14, 12),
    stageLevel >= 3 ? obsidianVinylMat : porcelainBodyMat,
    shared,
    0.007,
    stageLevel >= 3
  );

  const tailMid = new THREE.Group();
  tailMid.position.set(0.06 * tailScale, 0.16 * tailScale, -0.30 * tailScale);
  tailRoot.add(tailMid);

  const tailTipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.08 * tailScale, 0.15 * tailScale, -0.12 * tailScale),
    new THREE.Vector3(0.04 * tailScale, 0.32 * tailScale, -0.02 * tailScale),
    new THREE.Vector3(-0.02 * tailScale, 0.42 * tailScale, 0.06 * tailScale),
  ]);
  addStylizedMesh(
    tailMid,
    createTaperedCurveGeometry(tailTipCurve, 0.044 * tailScale, 0.024 * tailScale, 18, 12),
    stageLevel >= 3 ? obsidianVinylMat : porcelainBodyMat,
    shared,
    0.007,
    stageLevel >= 3
  );

  // Glowing neon tail rings (Lv.2+) + luminous plasma tip diamond!
  if (stageLevel >= 2) {
    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(0.042 * tailScale, 0.011 * tailScale, 8, 18),
      neonCyanMat
    );
    ring1.position.set(0.075 * tailScale, 0.16 * tailScale, -0.11 * tailScale);
    ring1.rotation.x = Math.PI / 2.2;
    tailMid.add(ring1);
  }
  if (stageLevel >= 4) {
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.036 * tailScale, 0.01 * tailScale, 8, 18),
      neonMagentaMat
    );
    ring2.position.set(0.035 * tailScale, 0.30 * tailScale, -0.02 * tailScale);
    ring2.rotation.x = Math.PI / 2.4;
    tailMid.add(ring2);
  }
  const tailNeonTip = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.052 * tailScale, 1),
    stageLevel % 2 === 1 ? neonCyanMat : neonMagentaMat
  );
  tailNeonTip.scale.set(0.95, 1.35, 0.85);
  tailNeonTip.position.set(-0.02 * tailScale, 0.43 * tailScale, 0.065 * tailScale);
  tailMid.add(tailNeonTip);

  // --- Neck & Sculpted Plump Collectible Cat Head ---
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, neckY, 0.01);
  spineGroup.add(neckGroup);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, headRy * 0.86, 0);
  neckGroup.add(headGroup);

  const headGeo = createCatHeadGeometry(stageLevel, headRx, headRy, headRz);
  const headMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.24,
    metalness: 0.04,
    clearcoat: 0.84,
    clearcoatRoughness: 0.14,
    sheen: 0.42,
    sheenRoughness: 0.36,
    sheenColor: new THREE.Color(0x9beeff),
    envMapIntensity: 1.24,
  });
  addStylizedMesh(headGroup, headGeo, headMat, shared, 0.013, false);

  // Dynamic Conformal 512x512 Face Patch (full lip-sync, starlight eyes, blush, blink!)
  const { canvas: faceCanvas, ctx: faceCtx, tex: faceTex } = createStageFaceCanvas(
    shared.maxAnisotropy
  );
  const faceGeo = createCatFacePatchGeometry(headRx, headRy, headRz);
  const faceMat = new THREE.MeshBasicMaterial({
    map: faceTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  headGroup.add(faceMesh);

  // Tiny Glossy 3D Cat Nose + Glowing Holographic Whiskers (Lv.2+)
  const noseSurf = evalCatHeadSurface(Math.PI / 2, 0.41, headRx, headRy, headRz);
  const catNose = new THREE.Mesh(
    new THREE.SphereGeometry(0.028, 14, 12),
    stageLevel >= 4 ? neonMagentaMat : pawPadMat
  );
  catNose.scale.set(1.25, 0.82, 0.72);
  catNose.position.set(
    noseSurf.x + noseSurf.nx * 0.016,
    noseSurf.y + noseSurf.ny * 0.016,
    noseSurf.z + noseSurf.nz * 0.016
  );
  headGroup.add(catNose);

  if (stageLevel >= 2) {
    for (const side of [-1, 1]) {
      for (let w = 0; w < 2; w++) {
        const whisker = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.007, 0.068, 6, 8),
          w === 0 ? neonCyanMat : neonMagentaMat
        );
        whisker.rotation.z = Math.PI / 2 + side * (w === 0 ? -0.14 : 0.12);
        whisker.rotation.y = side * -0.45;
        whisker.position.set(
          side * (headRx * 0.84),
          -0.02 - w * 0.048,
          headRz * 0.64
        );
        headGroup.add(whisker);
      }
    }
  }

  // --- Iconic Cute Drooping Fold-Ears with Glowing Cyan/Magenta Neon Inner Tips ---
  const earScale = lerp(0.84, 1.08, (stageLevel - 1) / 4);
  const earOuterMat = stageLevel >= 3 ? obsidianVinylMat : violetTrimMat;

  const buildFoldEar = (side: -1 | 1): THREE.Group => {
    const earPivot = new THREE.Group();
    earPivot.position.set(side * headRx * 0.64, headRy * 0.70, 0.02);
    headGroup.add(earPivot);

    // Sculpted drooping Scottish-fold curve: rises slightly, then folds sweetly forward & outward!
    const earCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.02, -0.02),
      new THREE.Vector3(side * 0.06 * earScale, 0.11 * earScale, 0.02),
      new THREE.Vector3(side * 0.16 * earScale, 0.09 * earScale, 0.12 * earScale),
      new THREE.Vector3(side * 0.21 * earScale, -0.02 * earScale, 0.18 * earScale),
    ]);
    const earGeo = createTaperedCurveGeometry(
      earCurve,
      0.115 * earScale,
      0.042 * earScale,
      16,
      14,
      0.62
    );
    addStylizedMesh(earPivot, earGeo, earOuterMat, shared, 0.009, stageLevel >= 3);

    // Glowing cyan/magenta neon inner-ear fold accent strip!
    const neonMat = side === -1 ? neonCyanMat : neonMagentaMat;
    const innerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.04 * earScale, 0.06 * earScale, 0.04 * earScale),
      new THREE.Vector3(side * 0.13 * earScale, 0.04 * earScale, 0.125 * earScale),
      new THREE.Vector3(side * 0.185 * earScale, -0.04 * earScale, 0.175 * earScale),
    ]);
    const innerNeon = new THREE.Mesh(
      createTaperedCurveGeometry(innerCurve, 0.032 * earScale, 0.018 * earScale, 12, 10, 0.55),
      neonMat
    );
    earPivot.add(innerNeon);

    // Tiny glowing neon tip bead on Lv.2+
    if (stageLevel >= 2) {
      const tipBead = new THREE.Mesh(
        new THREE.SphereGeometry(0.028 * earScale, 12, 10),
        neonMat
      );
      tipBead.position.set(side * 0.21 * earScale, -0.03 * earScale, 0.185 * earScale);
      earPivot.add(tipBead);
    }

    return earPivot;
  };

  const leftEarGroup = buildFoldEar(-1);
  const rightEarGroup = buildFoldEar(1);

  // --- Translucent Glowing Cyan Cyber Visor (Lv.4 & Lv.5) ---
  let visorPivot: THREE.Group | undefined;
  let visorMat: THREE.MeshPhysicalMaterial | undefined;
  if (stageLevel >= 4) {
    visorPivot = new THREE.Group();
    visorPivot.position.set(0, headRy * 0.16, 0.03);
    headGroup.add(visorPivot);

    visorMat = new THREE.MeshPhysicalMaterial({
      color: 0x3ef8ff,
      emissive: 0x0ec8ff,
      emissiveIntensity: 0.62,
      roughness: 0.06,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      envMapIntensity: 1.45,
    });

    const visorRadius = headRx * 1.06;
    const visorGeo = new THREE.CylinderGeometry(
      visorRadius,
      visorRadius * 1.02,
      0.19,
      36,
      1,
      true,
      -Math.PI * 0.36,
      Math.PI * 0.72
    );
    const visorShield = new THREE.Mesh(visorGeo, visorMat);
    visorShield.position.set(0, 0, 0);
    visorPivot.add(visorShield);

    // Top glowing visor rim frame
    const visorRim = new THREE.Mesh(
      new THREE.TorusGeometry(visorRadius * 1.005, 0.014, 10, 36, Math.PI * 0.72),
      neonCyanMat
    );
    visorRim.rotation.x = Math.PI / 2;
    visorRim.rotation.z = Math.PI * 0.14;
    visorRim.position.y = 0.095;
    visorPivot.add(visorRim);

    // Side cyber-visor temple nodes
    for (const side of [-1, 1]) {
      const node = new THREE.Mesh(
        new THREE.CylinderGeometry(0.046, 0.046, 0.036, 16),
        obsidianVinylMat
      );
      node.rotation.z = Math.PI / 2;
      node.position.set(side * headRx * 1.02, 0.01, 0.04);
      visorPivot.add(node);

      const nodeLed = new THREE.Mesh(
        new THREE.TorusGeometry(0.032, 0.008, 8, 20),
        side === -1 ? neonCyanMat : neonMagentaMat
      );
      nodeLed.rotation.y = Math.PI / 2;
      nodeLed.position.set(side * (headRx * 1.045), 0.01, 0.04);
      visorPivot.add(nodeLed);
    }

    // Default stylish forehead perch; smoothly slides over eyes when cool / sunglassesWeight > 0
    visorPivot.rotation.x = -0.46;
  }

  // --- Neon Cyber Headphones (Lv.5 Full Cat-Ear Headphones, Lv.4 Sleek Ear-Pods) ---
  const headphoneRings: THREE.Mesh[] = [];
  if (stageLevel === 5) {
    const band = addStylizedMesh(
      headGroup,
      new THREE.TorusGeometry(headRx * 1.03, 0.034, 12, 40, Math.PI * 1.06),
      obsidianVinylMat,
      shared,
      0.008,
      true
    );
    band.rotation.z = -0.03 * Math.PI;
    band.position.set(0, headRy * 0.08, -0.02);

    const bandGlow = new THREE.Mesh(
      new THREE.TorusGeometry(headRx * 1.06, 0.01, 8, 36, Math.PI * 0.96),
      neonCyanMat
    );
    bandGlow.rotation.z = 0.02 * Math.PI;
    bandGlow.position.set(0, headRy * 0.08, -0.02);
    headGroup.add(bandGlow);

    for (const side of [-1, 1]) {
      const cup = addStylizedMesh(
        headGroup,
        new THREE.CylinderGeometry(0.115, 0.105, 0.075, 22),
        obsidianVinylMat,
        shared,
        0.008,
        true
      );
      cup.rotation.z = Math.PI / 2;
      cup.position.set(side * (headRx * 1.05), 0.02, -0.02);

      const cupRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.086, 0.015, 10, 26),
        side === -1 ? neonCyanMat : neonMagentaMat
      );
      cupRing.rotation.y = Math.PI / 2;
      cupRing.position.set(side * (headRx * 1.095), 0.02, -0.02);
      headGroup.add(cupRing);
      headphoneRings.push(cupRing);

      // Glowing holographic cyber cat-ear fins crowning the headphones!
      const fin = new THREE.Mesh(
        new THREE.ConeGeometry(0.068, 0.165, 4),
        side === -1 ? neonCyanMat : neonMagentaMat
      );
      fin.position.set(side * (headRx * 0.56), headRy * 1.16, -0.02);
      fin.rotation.z = side * -0.34;
      fin.rotation.y = Math.PI / 4;
      headGroup.add(fin);
    }
  }

  // --- Forehead Bandage & Comic Smoke (wired to sandboxFault) ---
  const bandageSurf = evalCatHeadSurface(Math.PI / 2 - 0.14, 0.78, headRx, headRy, headRz);
  const bandageRig = createForeheadBandageAndSmoke(
    shared,
    new THREE.Vector3(
      bandageSurf.x + bandageSurf.nx * 0.024,
      bandageSurf.y + bandageSurf.ny * 0.024,
      bandageSurf.z + bandageSurf.nz * 0.024
    ),
    0.88
  );
  bandageRig.group.rotation.set(-0.24, 0.12, -0.06);
  headGroup.add(bandageRig.group);

  let visorSlide = 0;

  return {
    stageLevel,
    height: totalHeight,
    pelvisBaseY,
    root,
    bodyPivot,
    pelvisGroup,
    spineGroup,
    neckGroup,
    headGroup,
    faceCanvas,
    faceCtx,
    faceTex,
    arms,
    legs,
    tipGroup: tailMid,
    bandageGroup: bandageRig.group,
    glassesGroup: visorPivot,
    magnifierGroup,
    updateExtras: (ctx) => {
      // 1. Expressive Fold-Ear Twitching & Emotion Response
      const sleepyDroop = ctx.expression === 'sleepy' ? 0.22 : 0;
      const perkBoost =
        (ctx.speakingActive ? Math.sin(ctx.t * 10) * ctx.mouthOpen * 0.12 : 0) +
        ctx.pokeFlash * 0.16;
      const earTwitchL = Math.sin(ctx.t * 2.4) * 0.045 + (Math.sin(ctx.t * 13.5) > 0.96 ? 0.11 : 0);
      const earTwitchR = Math.cos(ctx.t * 2.1 + 0.8) * 0.045;
      const spinDrag = clamp(-ctx.rotVel * 0.024, -0.25, 0.25);

      leftEarGroup.rotation.z = clamp(
        earTwitchL + sleepyDroop - perkBoost + ctx.tipWiggle * 0.15 + spinDrag,
        -0.38,
        0.42
      );
      rightEarGroup.rotation.z = clamp(
        -earTwitchR - sleepyDroop + perkBoost - ctx.tipWiggle * 0.15 + spinDrag,
        -0.42,
        0.38
      );
      leftEarGroup.rotation.x = clamp(sleepyDroop * 0.5 - ctx.vertVel * 0.05, -0.25, 0.35);
      rightEarGroup.rotation.x = clamp(sleepyDroop * 0.5 - ctx.vertVel * 0.05, -0.25, 0.35);

      // 2. Smooth Articulated Neon-Tip Tail Wag
      const wagSpeed = ctx.speakingActive || ctx.expression === 'happy' ? 5.6 : 2.8;
      const wagAmp = ctx.speakingActive || ctx.expression === 'happy' ? 0.34 : 0.18;
      const tailWag = Math.sin(ctx.t * wagSpeed) * wagAmp + ctx.tipWiggle * 0.28;
      tailRoot.rotation.y = clamp(tailWag - ctx.rotVel * 0.06, -0.75, 0.75);
      tailRoot.rotation.x = clamp(Math.cos(ctx.t * 2.2) * 0.08 - ctx.vertVel * 0.06, -0.35, 0.45);
      tailMid.rotation.z = clamp(Math.sin(ctx.t * wagSpeed - 0.9) * (wagAmp * 1.25), -0.68, 0.68);
      tailNeonTip.rotation.y = ctx.t * 2.6;

      // 3. Cute Stubby Baby Paws Wiggle on Lv.1–2
      if (stubPaws.length === 2) {
        const pawExcited = ctx.speakingActive ? ctx.mouthOpen * 0.35 : 0;
        const pawWave = Math.sin(ctx.t * 4.4) * 0.1 + pawExcited + ctx.pokeFlash * 0.28;
        stubPaws[0].rotation.x = -pawWave;
        stubPaws[1].rotation.x = -Math.cos(ctx.t * 4.4) * 0.1 - pawExcited - ctx.pokeFlash * 0.28;
      }

      // 4. Translucent Cyan Cyber Visor Slide (Lv.4–5)
      if (visorPivot && visorMat) {
        const wantDown =
          ctx.sunglassesWeight > 0.12 || ctx.expression === 'cool' || ctx.expression === 'focused'
            ? 1
            : 0;
        visorSlide = lerp(visorSlide, wantDown, 1 - Math.exp(-10 * ctx.dt));
        visorPivot.rotation.x = lerp(-0.46, 0.02, visorSlide);
        visorPivot.position.y = lerp(headRy * 0.22, headRy * 0.04, visorSlide);
        visorMat.emissiveIntensity = 0.55 + visorSlide * 0.45 + (ctx.speakingActive ? ctx.mouthOpen * 0.3 : 0);
      }

      // 5. Audio/Speech Reactive Neon Glow Pulse
      const pulse = 1.25 + Math.sin(ctx.t * 3.8) * 0.2 + (ctx.speakingActive ? ctx.mouthOpen * 0.8 : 0);
      neonCyanMat.emissiveIntensity = pulse;
      neonMagentaMat.emissiveIntensity = 1.15 + Math.cos(ctx.t * 3.4) * 0.2 + ctx.pokeFlash * 0.6;
      for (let i = 0; i < headphoneRings.length; i++) {
        const s = 1 + (ctx.speakingActive ? ctx.mouthOpen * 0.08 : Math.sin(ctx.t * 4 + i) * 0.03);
        headphoneRings[i].scale.setScalar(s);
      }

      // 6. Lv.5 Flowing Cyber Energy Ribbons
      if (energyRibbons.length > 0) {
        const energy = clamp(0.45 + ctx.scarfWindBoost * 0.8 + (ctx.speakingActive ? 0.25 : 0), 0.3, 1.5);
        for (const rib of energyRibbons) {
          updateVolumetricScarfRibbon(rib, ctx.t, 4.4 + energy * 1.4, energy, ctx.rotVel, ctx.vertVel);
        }
      }

      // 7. Right-Hand Magnifier Visibility (Lv.3+)
      if (magnifierGroup) {
        const mw = ctx.magnifierWeight;
        magnifierGroup.visible = mw > 0.04;
        if (magnifierGroup.visible) {
          magnifierGroup.scale.setScalar(Math.max(0.001, smoothstep(0, 1, mw)) * 0.92);
        }
      }

      updateBandageSmoke(bandageRig, ctx.t, ctx.sandboxFault);
    },
    dispose: () => {
      faceTex.dispose();
      disposeObjectTree(root);
    },
  };
}
