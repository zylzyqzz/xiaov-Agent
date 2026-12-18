import * as THREE from 'three';
import {
  addStylizedMesh,
  clamp,
  createForeheadBandageAndSmoke,
  createSculptedHairLockGeometry,
  createStageFaceCanvas,
  disposeObjectTree,
  smoothstep,
  updateBandageSmoke,
  type SharedStageMaterials,
  type StageCharacterRig,
} from './stageFaceCanvas';

interface SurfaceSample {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  ao: number;
}

/**
 * Sleeker, more stylized collectible 3-tier swirl silhouette for Lv.2 觉醒大便便.
 * Height ~1.37 units (~56% of Lv.5), vivid flame-crimson gradient on upper swirl & tip!
 */
function evalLv2BodyRaw(theta: number, v: number): { x: number; y: number; z: number; ao: number } {
  const height = 1.18;
  const y = v * height;

  let r = 0;
  let ao = 1.0;

  if (v < 0.46) {
    const t = v / 0.46;
    const baseCurve = Math.pow(Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.5), 0.58);
    const cheekPlump = Math.exp(-Math.pow((t - 0.48) / 0.36, 2)) * 0.125;
    const upperEase = t > 0.72 ? Math.pow((t - 0.72) / 0.28, 1.5) * 0.062 : 0;
    r = Math.max(0.015, baseCurve * 0.465 + cheekPlump - upperEase);
    ao = 0.76 + 0.24 * Math.min(1, t / 0.22);
  } else {
    const t = (v - 0.46) / 0.54;
    const baseTaper = Math.pow(Math.max(0.01, 1 - t), 0.84) * 0.525;
    const tiltShift = Math.cos(theta - 0.6) * 0.25 * (1 - t * 0.45);
    const phase = t * Math.PI * 2.95 + tiltShift;
    const puff = Math.pow(Math.abs(Math.sin(phase)), 0.70);
    const tierAmp = 0.098 * (1 - t * 0.44);
    r = Math.max(0.014, baseTaper + (puff - 0.22) * tierAmp);
    ao = 0.70 + 0.30 * Math.min(1, puff * 1.3);
  }

  const swirlMask = smoothstep(0.36, 0.50, v);
  const helixWave = Math.sin(theta + v * 11.8);
  const helix = 1 + 0.038 * swirlMask * helixWave * (1 - v * 0.32);

  const frontFactor = Math.max(0, Math.sin(theta));
  const faceFlatten = 1 - frontFactor * Math.exp(-Math.pow((v - 0.28) / 0.17, 2)) * 0.06;

  // Stylish flame-whip curve leaning viewer-left at top
  const tipAmt = Math.pow(Math.max(0, v - 0.54) / 0.46, 1.95);
  const shiftX = -tipAmt * 0.14 + Math.sin(tipAmt * Math.PI) * 0.045;
  const shiftZ = -tipAmt * 0.05;

  const rx = r * helix * 1.05;
  const rz = r * helix * 0.96 * faceFlatten;

  return {
    x: shiftX + Math.cos(theta) * rx,
    y,
    z: shiftZ + Math.sin(theta) * rz,
    ao: clamp(ao + swirlMask * helixWave * 0.035, 0, 1),
  };
}

function evalLv2Surface(theta: number, v: number): SurfaceSample {
  const epsU = 0.005;
  const epsV = 0.004;
  const p = evalLv2BodyRaw(theta, v);
  const pu = evalLv2BodyRaw(theta - epsU, v);
  const pv = evalLv2BodyRaw(theta, Math.min(0.998, v + epsV));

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

  return { x: p.x, y: p.y, z: p.z, nx, ny, nz, ao: p.ao };
}

function createLv2BodyGeometry(): THREE.BufferGeometry {
  const segU = 72;
  const segV = 60;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cBase = new THREE.Color('#f4e6de');
  const cPearl = new THREE.Color('#fffaf5');
  const cCrease = new THREE.Color('#d6bbb0');
  const cPeach = new THREE.Color('#ffbeaa');
  const cFlame = new THREE.Color('#ff314a');
  const tmp = new THREE.Color();

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const s = evalLv2BodyRaw(theta, v);

      if (v < 0.42) {
        tmp.copy(cBase).lerp(cPearl, v / 0.42);
      } else if (v < 0.66) {
        tmp.copy(cPearl).lerp(cPeach, ((v - 0.42) / 0.24) * 0.65);
      } else {
        const k = (v - 0.66) / 0.34;
        tmp.copy(cPearl).lerp(cPeach, 0.65).lerp(cFlame, Math.pow(k, 1.05));
      }

      const aoStrength = (1 - s.ao) * (1 - Math.max(0, (v - 0.72) / 0.28) * 0.65);
      tmp.lerp(cCrease, aoStrength * 0.78);

      positions.push(s.x, s.y, s.z);
      colors.push(tmp.r, tmp.g, tmp.b);
      uvs.push(u, v);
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

function createLv2FacePatchGeometry(): THREE.BufferGeometry {
  const segU = 42;
  const segV = 34;
  const thetaCenter = Math.PI / 2;
  const halfArc = 0.98;
  const vMin = 0.07;
  const vMax = 0.50;
  const normalOffset = 0.0055;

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
      const s = evalLv2Surface(theta, v);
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
 * Builds Lv.2 觉醒大便便 (~56% height of Lv.5, ~1.37 units tall).
 * Sleeker stylized swirl, vivid flame-crimson gradient tip, 1 sweeping springy ahoge (呆毛),
 * fierce dark brows, FIRST signature sharp fang smirk, and cyan-crimson breathing base halo ring!
 */
export function buildPoopLv2Rig(shared: SharedStageMaterials): StageCharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, 0, 0);
  bodyPivot.add(pelvisGroup);

  const spineGroup = new THREE.Group();
  spineGroup.position.set(0, 0, 0);
  pelvisGroup.add(spineGroup);

  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0, 0);
  spineGroup.add(neckGroup);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0, 0);
  neckGroup.add(headGroup);

  // Main sleek 3-tier pearl -> flame-crimson satin collectible vinyl body
  const bodyGeo = createLv2BodyGeometry();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.03,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.1,
  });
  addStylizedMesh(headGroup, bodyGeo, bodyMat, shared, 0.017, false);

  // Springy top flame-crimson whip tip
  const tipGroup = new THREE.Group();
  tipGroup.position.set(-0.125, 1.13, -0.045);
  headGroup.add(tipGroup);

  const tipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.02, 0),
    new THREE.Vector3(-0.04, 0.08, -0.01),
    new THREE.Vector3(-0.11, 0.16, 0.01),
    new THREE.Vector3(-0.17, 0.21, 0.02),
  ]);
  const tipMat = new THREE.MeshPhysicalMaterial({
    color: 0xff344e,
    roughness: 0.28,
    metalness: 0.04,
    clearcoat: 0.62,
    clearcoatRoughness: 0.20,
    envMapIntensity: 1.15,
  });
  addStylizedMesh(
    tipGroup,
    createSculptedHairLockGeometry(tipCurve, 0.09, 0.068, 20, 12, 1.0, '#ff2642'),
    tipMat,
    shared,
    0.012,
    false
  );

  // Signature Lv.2 sweeping springy AHOGE (呆毛) springing boldly from forehead crown!
  const ahoge = new THREE.Group();
  ahoge.position.set(0.06, 0.88, 0.25);
  headGroup.add(ahoge);

  const ahogeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.10, 0.22, 0.10),
    new THREE.Vector3(0.28, 0.36, 0.04),
    new THREE.Vector3(0.45, 0.26, -0.04),
  ]);
  const ahogeMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.30,
    metalness: 0.03,
    clearcoat: 0.58,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.12,
  });
  addStylizedMesh(
    ahoge,
    createSculptedHairLockGeometry(ahogeCurve, 0.095, 0.056, 28, 14, 0.95, '#ff2d49'),
    ahogeMat,
    shared,
    0.012,
    false
  );

  // Styled 360° back flame-accent ridge emblem so rotating shows badass awakened energy
  const backFlameMat = new THREE.MeshPhysicalMaterial({
    color: 0xff3e56,
    roughness: 0.28,
    metalness: 0.06,
    clearcoat: 0.62,
    clearcoatRoughness: 0.20,
    envMapIntensity: 1.15,
  });
  const backRidge = addStylizedMesh(
    headGroup,
    new THREE.ConeGeometry(0.082, 0.22, 12),
    backFlameMat,
    shared,
    0.009,
    false
  );
  backRidge.position.set(0, 0.56, -0.42);
  backRidge.rotation.x = -0.78;

  // Cute 3D button nose nub
  const noseSurf = evalLv2Surface(Math.PI / 2, 0.255);
  const noseMat = new THREE.MeshPhysicalMaterial({
    color: 0xffe4d6,
    roughness: 0.32,
    metalness: 0.02,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.1,
  });
  const noseNub = new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 14), noseMat);
  noseNub.scale.set(1.2, 0.72, 0.9);
  noseNub.position.set(
    noseSurf.x + noseSurf.nx * 0.009,
    noseSurf.y + noseSurf.ny * 0.009,
    noseSurf.z + noseSurf.nz * 0.009
  );
  headGroup.add(noseNub);

  // Subtle cyan-crimson breathing halo ring at its base (y = 0.036)!
  const baseHaloGroup = new THREE.Group();
  baseHaloGroup.position.set(0, 0.036, 0);
  bodyPivot.add(baseHaloGroup);

  const haloCyanMat = new THREE.MeshBasicMaterial({
    color: 0x45f2ff,
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const haloCrimsonMat = new THREE.MeshBasicMaterial({
    color: 0xff3d5a,
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const haloL = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.018, 10, 48, Math.PI), haloCrimsonMat);
  haloL.rotation.x = Math.PI / 2;
  haloL.rotation.z = Math.PI * 0.5;
  const haloR = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.018, 10, 48, Math.PI), haloCyanMat);
  haloR.rotation.x = Math.PI / 2;
  haloR.rotation.z = -Math.PI * 0.5;
  baseHaloGroup.add(haloL, haloR);

  // Conformal 1024x1024 mischievous face patch (fierce brows + FIRST signature fang!)
  const { canvas: faceCanvas, ctx: faceCtx, tex: faceTex } = createStageFaceCanvas(
    shared.maxAnisotropy
  );
  const faceGeo = createLv2FacePatchGeometry();
  const faceMat = new THREE.MeshBasicMaterial({
    map: faceTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  headGroup.add(new THREE.Mesh(faceGeo, faceMat));

  // Cute 3D forehead bandage + comic smoke puffs (toggled by sandboxFault)
  const bandageSurf = evalLv2Surface(Math.PI / 2 - 0.16, 0.52);
  const bandageRig = createForeheadBandageAndSmoke(
    shared,
    new THREE.Vector3(
      bandageSurf.x + bandageSurf.nx * 0.024,
      bandageSurf.y + bandageSurf.ny * 0.024,
      bandageSurf.z + bandageSurf.nz * 0.024
    ),
    0.92
  );
  bandageRig.group.rotation.set(-0.22, 0.14, -0.06);
  headGroup.add(bandageRig.group);

  return {
    stageLevel: 2,
    height: 1.37,
    pelvisBaseY: 0,
    root,
    bodyPivot,
    pelvisGroup,
    spineGroup,
    neckGroup,
    headGroup,
    faceCanvas,
    faceCtx,
    faceTex,
    ahoge,
    tipGroup,
    bandageGroup: bandageRig.group,
    updateExtras: (ctx) => {
      // Dynamic springy ahoge whip driven by pose ahogeTilt, spin velocity, and vocal bounce!
      const whipIdle = Math.sin(ctx.t * 3.8) * 0.11;
      const speechKick = ctx.speakingActive ? Math.sin(ctx.t * 13.5) * ctx.mouthOpen * 0.22 : 0;
      ahoge.rotation.z = clamp(
        whipIdle + ctx.ahogeTilt * 0.55 - ctx.rotVel * 0.065 + speechKick,
        -0.88,
        0.88
      );
      ahoge.rotation.y = clamp(-ctx.rotVel * 0.08 + Math.sin(ctx.t * 2.5) * 0.08, -0.75, 0.75);
      ahoge.rotation.x = clamp(-ctx.vertVel * 0.14 + Math.cos(ctx.t * 3.1) * 0.06, -0.5, 0.5);

      // Flame tip wiggle
      tipGroup.rotation.z = clamp(
        Math.sin(ctx.t * 3.0) * 0.08 + ctx.tipWiggle * 0.38 - ctx.rotVel * 0.04,
        -0.65,
        0.65
      );

      // Breathing cyan-crimson base halo ring
      const pulse = 0.5 + 0.5 * Math.sin(ctx.t * 3.2);
      const boost = ctx.speakingActive ? ctx.mouthOpen * 0.35 : 0;
      baseHaloGroup.rotation.y = ctx.t * (0.85 + boost * 2.2);
      const sc = 0.96 + pulse * 0.08 + boost * 0.1;
      baseHaloGroup.scale.set(sc, 1, sc);
      haloCyanMat.opacity = clamp(0.36 + pulse * 0.26 + boost * 0.35, 0.2, 0.92);
      haloCrimsonMat.opacity = clamp(0.36 + (1 - pulse) * 0.26 + boost * 0.35, 0.2, 0.92);

      updateBandageSmoke(bandageRig, ctx.t, ctx.sandboxFault);
    },
    dispose: () => {
      faceTex.dispose();
      disposeObjectTree(root);
    },
  };
}
