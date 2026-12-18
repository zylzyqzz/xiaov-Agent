import * as THREE from 'three';
import {
  addStylizedMesh,
  clamp,
  createBandAidTexture,
  createCheekGlowTexture,
  createForeheadBandageAndSmoke,
  createMagnifierProp,
  createSculptedHairLockGeometry,
  createStageFaceCanvas,
  createSunglassesProp,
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
} from './stageFaceCanvas';

interface Spring1D {
  value: number;
  velocity: number;
}

function stepSpring(
  s: Spring1D,
  target: number,
  stiffness: number,
  damping: number,
  dt: number
): number {
  const force = (target - s.value) * stiffness;
  s.velocity = (s.velocity + force * dt) * Math.exp(-damping * dt);
  s.value += s.velocity * dt;
  return s.value;
}

interface HeadSurfaceSample {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  ao: number;
}

/**
 * 1:1 Sculpted Pop-Mart Pearl-White Soft-Serve Teardrop Swirl Head (`moss-stage-hero.jpg`).
 * Preserved verbatim from our verified 酷拽 1 号 craftsmanship!
 */
function evalHeadRaw(theta: number, v: number): { x: number; y: number; z: number; ao: number } {
  const y = -0.37 + v * 1.19;

  let r = 0;
  let ao = 1.0;

  if (v < 0.43) {
    const t = v / 0.43;
    const chinCurve = Math.pow(Math.sin(Math.min(1, t * 1.04) * Math.PI * 0.5), 0.70);
    const cheekPlump = Math.exp(-Math.pow((t - 0.46) / 0.34, 2)) * 0.118;
    const upperEase = t > 0.72 ? Math.pow((t - 0.72) / 0.28, 1.55) * 0.068 : 0;
    r = Math.max(0.008, chinCurve * 0.455 + cheekPlump - upperEase);
    ao = 0.76 + 0.24 * Math.min(1, t / 0.24);
  } else if (v < 0.992) {
    const t = (v - 0.43) / 0.562;
    const baseTaper = Math.pow(1 - t, 0.88) * 0.515;
    const tiltShift = Math.cos(theta - 0.55) * 0.22 * (1 - t * 0.5);
    const phase = t * Math.PI * 2.95 + tiltShift;
    const puff = Math.pow(Math.abs(Math.sin(phase)), 0.72);
    const tierAmp = 0.088 * (1 - t * 0.48);
    r = Math.max(0.010, baseTaper + (puff - 0.22) * tierAmp);
    ao = 0.72 + 0.28 * Math.min(1, puff * 1.28);
  } else {
    r = 0.003;
    ao = 1.0;
  }

  const swirlMask = smoothstep(0.38, 0.52, v);
  const helixWave = Math.sin(theta + v * 11.4);
  const helix = 1 + 0.036 * swirlMask * helixWave * (1 - v * 0.35);

  const frontFactor = Math.max(0, Math.sin(theta));
  const cheekBand = Math.exp(-Math.pow((v - 0.20) / 0.13, 2));
  const sideCheeks = Math.pow(Math.abs(Math.cos(theta)), 1.45) * frontFactor * cheekBand * 0.034;

  const faceFlatten = 1 - frontFactor * Math.exp(-Math.pow((v - 0.23) / 0.16, 2)) * 0.055;

  const tipAmt = Math.pow(Math.max(0, v - 0.56) / 0.44, 2.05);
  const shiftX = -tipAmt * 0.155 + Math.sin(tipAmt * Math.PI) * 0.055;
  const shiftZ = -tipAmt * 0.055;

  const rx = (r + sideCheeks) * helix * 1.045;
  const rz = (r + sideCheeks * 0.32) * helix * 0.945 * faceFlatten;

  return {
    x: shiftX + Math.cos(theta) * rx,
    y,
    z: shiftZ + Math.sin(theta) * rz,
    ao: clamp(ao + swirlMask * helixWave * 0.035, 0, 1),
  };
}

function evalHeadSurface(theta: number, v: number): HeadSurfaceSample {
  const epsU = 0.004;
  const epsV = 0.003;
  const p = evalHeadRaw(theta, v);
  const pu = evalHeadRaw(theta - epsU, v);
  const pv = evalHeadRaw(theta, Math.min(0.999, v + epsV));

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

function createPearlSwirlHeadGeometry(): THREE.BufferGeometry {
  const segU = 72;
  const segV = 64;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cChin = new THREE.Color('#f7ebe3');
  const cPearl = new THREE.Color('#fffaf5');
  const cWarmCrease = new THREE.Color('#dac0b6');
  const cPeach = new THREE.Color('#fbd1c4');
  const cCrimson = new THREE.Color('#f44b5a');
  const tmp = new THREE.Color();

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const s = evalHeadRaw(theta, v);

      if (v < 0.44) {
        tmp.copy(cChin).lerp(cPearl, v / 0.44);
      } else if (v < 0.72) {
        tmp.copy(cPearl).lerp(cPeach, ((v - 0.44) / 0.28) * 0.45);
      } else {
        const k = (v - 0.72) / 0.28;
        tmp.copy(cPearl).lerp(cPeach, 0.45).lerp(cCrimson, Math.pow(k, 1.18));
      }

      const aoStrength = (1 - s.ao) * (1 - Math.max(0, (v - 0.78) / 0.22) * 0.62);
      tmp.lerp(cWarmCrease, aoStrength * 0.78);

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

function createConformalFacePatchGeometry(): THREE.BufferGeometry {
  const segU = 44;
  const segV = 36;
  const thetaCenter = Math.PI / 2;
  const halfArc = 0.96;
  const vMin = 0.032;
  const vMax = 0.462;
  const normalOffset = 0.0052;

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
      const s = evalHeadSurface(theta, v);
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

function createConformalBandAidGeometry(): THREE.BufferGeometry {
  const thetaCenter = Math.PI / 2 - 0.514;
  const vCenter = 0.204;
  const tiltAngle = 0.48;
  const halfL = 0.106;
  const halfW = 0.048;
  const segX = 16;
  const segY = 8;
  const frontLift = 0.0175;
  const backLift = 0.0038;

  const cosA = Math.cos(tiltAngle);
  const sinA = Math.sin(tiltAngle);

  const sampleAt = (u: number, w: number, lift: number) => {
    const sx = u * halfL;
    const endT = Math.max(0, (Math.abs(u) - 0.56) / 0.44);
    const widthScale = Math.sqrt(Math.max(0.06, 1 - endT * endT * 0.94));
    const sy = w * halfW * widthScale;

    const rx = sx * cosA - sy * sinA;
    const ry = sx * sinA + sy * cosA;
    const theta = thetaCenter - rx / 0.515;
    const v = clamp(vCenter + ry / 1.19, 0.04, 0.44);
    const s = evalHeadSurface(theta, v);
    const pillow = Math.cos(u * Math.PI * 0.48) * Math.cos(w * Math.PI * 0.48) * 0.004;
    const totalLift = lift + (lift > 0.01 ? pillow : 0);
    return {
      x: s.x + s.nx * totalLift,
      y: s.y + s.ny * totalLift,
      z: s.z + s.nz * totalLift,
    };
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy++) {
    const ty = iy / segY;
    const w = ty * 2 - 1;
    for (let ix = 0; ix <= segX; ix++) {
      const tx = ix / segX;
      const u = tx * 2 - 1;
      const p = sampleAt(u, w, frontLift);
      positions.push(p.x, p.y, p.z);
      uvs.push(tx, ty);
    }
  }
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * (segX + 1) + ix;
      const b = a + 1;
      const c = a + (segX + 1);
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const rimPts: Array<[number, number]> = [];
  for (let ix = 0; ix <= segX; ix++) rimPts.push([(ix / segX) * 2 - 1, -1]);
  for (let iy = 1; iy <= segY; iy++) rimPts.push([1, (iy / segY) * 2 - 1]);
  for (let ix = segX - 1; ix >= 0; ix--) rimPts.push([(ix / segX) * 2 - 1, 1]);
  for (let iy = segY - 1; iy >= 0; iy--) rimPts.push([-1, (iy / segY) * 2 - 1]);

  const skirtBase = positions.length / 3;
  for (let i = 0; i < rimPts.length; i++) {
    const [u, w] = rimPts[i];
    const pf = sampleAt(u, w, frontLift);
    const pb = sampleAt(u, w, backLift);
    positions.push(pf.x, pf.y, pf.z, pb.x, pb.y, pb.z);
    uvs.push(0.03, 0.5, 0.03, 0.5);
  }
  for (let i = 0; i < rimPts.length - 1; i++) {
    const f0 = skirtBase + i * 2;
    const b0 = f0 + 1;
    const f1 = skirtBase + (i + 1) * 2;
    const b1 = f1 + 1;
    indices.push(f0, b0, b1, f0, b1, f1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createConformalCheekGlowGeometry(side: -1 | 1): THREE.BufferGeometry {
  const segU = 12;
  const segV = 10;
  const thetaCenter = Math.PI / 2 - side * 0.49;
  const vCenter = 0.210;
  const halfTheta = 0.25;
  const halfV = 0.068;
  const lift = 0.0078;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const tv = iv / segV;
    const v = vCenter + (tv * 2 - 1) * halfV;
    for (let iu = 0; iu <= segU; iu++) {
      const tu = iu / segU;
      const theta = thetaCenter + (1 - tu * 2) * halfTheta;
      const s = evalHeadSurface(theta, v);
      positions.push(s.x + s.nx * lift, s.y + s.ny * lift, s.z + s.nz * lift);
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
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSilverRectBuckle(mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.0085, 0.012), mat);
  topBar.position.y = 0.018;
  const botBar = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.0085, 0.012), mat);
  botBar.position.y = -0.018;
  const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.0085, 0.044, 0.012), mat);
  leftBar.position.x = -0.022;
  const rightBar = new THREE.Mesh(new THREE.BoxGeometry(0.0085, 0.044, 0.012), mat);
  rightBar.position.x = 0.022;
  const midPin = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.0055, 0.009), mat);
  g.add(topBar, botBar, leftBar, rightBar, midPin);
  return g;
}

/**
 * Builds Lv.5 酷拽完全体 — 100% preserved 1:1 酷拽 1 号 sculpted Pop-Mart figurine!
 */
export function buildPoopLv5Rig(shared: SharedStageMaterials): StageCharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xffdbc4,
    roughness: 0.36,
    metalness: 0.02,
    clearcoat: 0.38,
    clearcoatRoughness: 0.28,
    envMapIntensity: 1.05,
  });
  const redTeeMat = new THREE.MeshPhysicalMaterial({
    color: 0xe63c46,
    roughness: 0.44,
    metalness: 0.03,
    clearcoat: 0.28,
    clearcoatRoughness: 0.34,
    sheen: 0.28,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0xff9aa4),
    envMapIntensity: 1.05,
  });
  const vestMat = new THREE.MeshPhysicalMaterial({
    color: 0x262934,
    roughness: 0.54,
    metalness: 0.10,
    clearcoat: 0.26,
    clearcoatRoughness: 0.36,
    sheen: 0.26,
    sheenRoughness: 0.58,
    sheenColor: new THREE.Color(0x526082),
    envMapIntensity: 1.1,
  });
  const vestAccentDarkMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a1d26,
    roughness: 0.36,
    metalness: 0.20,
    clearcoat: 0.45,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.2,
  });
  const shortsMat = new THREE.MeshPhysicalMaterial({
    color: 0x353946,
    roughness: 0.56,
    metalness: 0.08,
    clearcoat: 0.18,
    clearcoatRoughness: 0.42,
    envMapIntensity: 1.02,
  });
  const scarfMat = new THREE.MeshPhysicalMaterial({
    color: 0xdc2839,
    roughness: 0.56,
    metalness: 0.02,
    clearcoat: 0.16,
    clearcoatRoughness: 0.44,
    sheen: 0.58,
    sheenRoughness: 0.52,
    sheenColor: new THREE.Color(0xff96a0),
    envMapIntensity: 0.98,
  });
  const shoeRedMat = new THREE.MeshPhysicalMaterial({
    color: 0x9e2135,
    roughness: 0.22,
    metalness: 0.14,
    clearcoat: 0.76,
    clearcoatRoughness: 0.15,
    envMapIntensity: 1.25,
  });
  const whiteSoleMat = new THREE.MeshPhysicalMaterial({
    color: 0xf7f6f8,
    roughness: 0.30,
    metalness: 0.03,
    clearcoat: 0.54,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.12,
  });
  const metalTrimMat = new THREE.MeshPhysicalMaterial({
    color: 0xdce6f5,
    roughness: 0.18,
    metalness: 0.92,
    clearcoat: 0.58,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.3,
  });
  const chestEmblemMat = new THREE.MeshPhysicalMaterial({
    color: 0x4cf6ff,
    emissive: 0x28e2ff,
    emissiveIntensity: 1.4,
    roughness: 0.15,
    metalness: 0.20,
    clearcoat: 0.88,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.25,
  });
  const frameMat = new THREE.MeshPhysicalMaterial({
    color: 0x181a24,
    roughness: 0.20,
    metalness: 0.85,
    clearcoat: 0.62,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.25,
  });

  // --- 5A. Pelvis, Articulated Legs & Crimson/White Sneakers ---
  const pelvisBaseY = 0.65;
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, pelvisBaseY, 0);
  bodyPivot.add(pelvisGroup);

  const shortLegProfile = [
    new THREE.Vector2(0.01, -0.30),
    new THREE.Vector2(0.144, -0.30),
    new THREE.Vector2(0.16, -0.265),
    new THREE.Vector2(0.152, -0.225),
    new THREE.Vector2(0.168, -0.125),
    new THREE.Vector2(0.162, 0.03),
    new THREE.Vector2(0.01, 0.045),
  ];
  const shortLegGeo = new THREE.LatheGeometry(shortLegProfile, 26);

  const calfProfile = [
    new THREE.Vector2(0.055, -0.29),
    new THREE.Vector2(0.067, -0.21),
    new THREE.Vector2(0.082, -0.09),
    new THREE.Vector2(0.084, 0.04),
  ];
  const calfGeo = new THREE.LatheGeometry(calfProfile, 22);

  const makeLeg = (side: -1 | 1): ArticulatedLegRig => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.20, 0, 0);
    hip.rotation.z = side * -0.045;

    addStylizedMesh(hip, shortLegGeo, shortsMat, shared, 0.012, true);

    const cuff = new THREE.Mesh(
      new THREE.TorusGeometry(0.15, 0.018, 10, 24),
      vestAccentDarkMat
    );
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.282;
    hip.add(cuff);

    const pocket = addStylizedMesh(
      hip,
      new THREE.BoxGeometry(0.064, 0.136, 0.128),
      vestMat,
      shared,
      0.008,
      true
    );
    pocket.position.set(side * 0.152, -0.162, 0.01);
    pocket.rotation.z = side * 0.06;

    const flap = new THREE.Mesh(new THREE.BoxGeometry(0.070, 0.038, 0.134), shortsMat);
    flap.position.set(side * 0.157, -0.10, 0.01);
    flap.rotation.z = side * 0.06;
    hip.add(flap);

    for (const dz of [-0.036, 0.036]) {
      const snap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.008, 0.008, 10),
        metalTrimMat
      );
      snap.rotation.z = Math.PI / 2;
      snap.position.set(side * 0.192, -0.104, 0.01 + dz);
      hip.add(snap);
    }

    if (side === -1) {
      const thighBand = new THREE.Mesh(
        new THREE.TorusGeometry(0.158, 0.013, 8, 24),
        vestAccentDarkMat
      );
      thighBand.rotation.x = Math.PI / 2 + 0.08;
      thighBand.position.set(0, -0.205, 0.004);
      hip.add(thighBand);
    }

    const frontStrapPivot = new THREE.Group();
    frontStrapPivot.position.set(side * 0.068, 0.008, 0.146);
    hip.add(frontStrapPivot);

    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(0.030, 0.235, 0.014),
      vestAccentDarkMat
    );
    strap.position.set(side * 0.008, -0.118, 0);
    strap.rotation.z = side * -0.07;
    frontStrapPivot.add(strap);

    const buckle = createSilverRectBuckle(metalTrimMat);
    buckle.position.set(side * 0.016, -0.214, 0.008);
    buckle.rotation.z = side * -0.07;
    frontStrapPivot.add(buckle);

    const outerStrapPivot = new THREE.Group();
    outerStrapPivot.position.set(side * 0.146, -0.242, 0.008);
    hip.add(outerStrapPivot);

    const outerStrap = new THREE.Mesh(
      new THREE.BoxGeometry(0.026, 0.112, 0.012),
      vestAccentDarkMat
    );
    outerStrap.position.set(side * 0.014, -0.056, 0);
    outerStrap.rotation.z = side * 0.24;
    outerStrapPivot.add(outerStrap);

    const outerTipCap = new THREE.Mesh(
      new THREE.BoxGeometry(0.028, 0.016, 0.015),
      metalTrimMat
    );
    outerTipCap.position.set(side * 0.026, -0.108, 0);
    outerTipCap.rotation.z = side * 0.24;
    outerStrapPivot.add(outerTipCap);

    const backPocket = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.092, 0.03), vestMat);
    backPocket.position.set(side * 0.015, -0.09, -0.146);
    backPocket.rotation.y = side * -0.16;
    hip.add(backPocket);

    const knee = new THREE.Group();
    knee.position.set(0, -0.285, 0);
    hip.add(knee);

    addStylizedMesh(knee, calfGeo, skinMat, shared, 0.009, false);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.282, 0.04);
    ankle.rotation.y = side * 0.15;
    knee.add(ankle);

    const soleGeo = new THREE.CapsuleGeometry(0.115, 0.156, 10, 22);
    const soleMain = addStylizedMesh(ankle, soleGeo, whiteSoleMat, shared, 0.011, true);
    soleMain.rotation.x = Math.PI / 2;
    soleMain.scale.set(1.08, 1.04, 0.48);
    soleMain.position.set(0, -0.032, 0.036);

    const whiteFoxing = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.118, 0.158, 8, 20),
      whiteSoleMat
    );
    whiteFoxing.rotation.x = Math.PI / 2;
    whiteFoxing.scale.set(1.08, 1.04, 0.22);
    whiteFoxing.position.set(0, -0.045, 0.038);
    ankle.add(whiteFoxing);

    const soleRim = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.114, 0.154, 8, 18),
      vestAccentDarkMat
    );
    soleRim.rotation.x = Math.PI / 2;
    soleRim.scale.set(1.05, 1.02, 0.13);
    soleRim.position.set(0, -0.068, 0.036);
    ankle.add(soleRim);

    const upperGeo = new THREE.CapsuleGeometry(0.102, 0.132, 12, 20);
    const upper = addStylizedMesh(ankle, upperGeo, shoeRedMat, shared, 0.011, true);
    upper.rotation.x = Math.PI / 2;
    upper.scale.set(1.04, 1.0, 0.92);
    upper.position.set(0, 0.032, 0.03);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.076, 0.025, 12, 24), shoeRedMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.084, -0.02);
    ankle.add(collar);

    const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.054, 8, 14), shoeRedMat);
    tongue.position.set(0, 0.095, 0.054);
    tongue.rotation.x = -0.35;
    ankle.add(tongue);

    const heelTab = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.066, 0.02), vestMat);
    heelTab.position.set(0, 0.09, -0.10);
    heelTab.rotation.x = 0.25;
    ankle.add(heelTab);

    for (let i = 0; i < 3; i++) {
      const ly = 0.092 - i * 0.017;
      const lz = 0.064 + i * 0.029;
      const laceBar = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.0125, 0.076, 6, 12),
        whiteSoleMat
      );
      laceBar.rotation.z = Math.PI / 2;
      laceBar.position.set(0, ly, lz);
      ankle.add(laceBar);

      for (const es of [-1, 1]) {
        const eyelet = new THREE.Mesh(
          new THREE.TorusGeometry(0.010, 0.0032, 6, 10),
          metalTrimMat
        );
        eyelet.rotation.y = es * 0.65;
        eyelet.position.set(es * 0.044, ly - 0.002, lz);
        ankle.add(eyelet);
      }
    }

    const soleAnchor = new THREE.Object3D();
    soleAnchor.position.set(0, -0.075, 0.036);
    ankle.add(soleAnchor);

    return { hip, knee, ankle, frontStrapPivot, outerStrapPivot, soleAnchor };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  pelvisGroup.add(leftLeg.hip, rightLeg.hip);

  const waistProfile = [
    new THREE.Vector2(0.01, -0.08),
    new THREE.Vector2(0.345, -0.06),
    new THREE.Vector2(0.365, 0.04),
    new THREE.Vector2(0.338, 0.142),
    new THREE.Vector2(0.01, 0.152),
  ];
  const waist = addStylizedMesh(
    pelvisGroup,
    new THREE.LatheGeometry(waistProfile, 32),
    shortsMat,
    shared,
    0.012,
    true
  );
  waist.scale.set(1.04, 1, 0.88);

  const waistBand = new THREE.Mesh(
    new THREE.TorusGeometry(0.348, 0.023, 10, 36),
    vestAccentDarkMat
  );
  waistBand.rotation.x = Math.PI / 2;
  waistBand.scale.set(1.04, 0.88, 1);
  waistBand.position.y = 0.08;
  pelvisGroup.add(waistBand);

  // --- 5B. Spine / Upper Torso (Crimson Tee + Open Charcoal Streetwear Vest) ---
  const spineGroup = new THREE.Group();
  spineGroup.position.set(0, 0.06, 0);
  pelvisGroup.add(spineGroup);

  const chestProfile = [
    new THREE.Vector2(0.32, 0.02),
    new THREE.Vector2(0.308, 0.18),
    new THREE.Vector2(0.328, 0.37),
    new THREE.Vector2(0.28, 0.49),
    new THREE.Vector2(0.175, 0.56),
  ];
  const chest = addStylizedMesh(
    spineGroup,
    new THREE.LatheGeometry(chestProfile, 36),
    redTeeMat,
    shared,
    0.011,
    false
  );
  chest.scale.set(1.04, 1, 0.88);

  const vestCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 0.29, 0.105, 32),
    vestMat
  );
  vestCollar.scale.set(1.04, 1, 0.9);
  vestCollar.position.set(0, 0.52, -0.01);
  spineGroup.add(vestCollar);

  const vestProfile = [
    new THREE.Vector2(0.34, 0.04),
    new THREE.Vector2(0.36, 0.10),
    new THREE.Vector2(0.344, 0.27),
    new THREE.Vector2(0.354, 0.41),
    new THREE.Vector2(0.306, 0.51),
  ];
  for (const side of [-1, 1]) {
    const phiStart = side === 1 ? 0.34 : Math.PI;
    const phiLen = Math.PI - 0.34;
    const panelGeo = new THREE.LatheGeometry(vestProfile, 26, phiStart, phiLen);
    const panel = addStylizedMesh(spineGroup, panelGeo, vestMat, shared, 0.012, true);
    panel.scale.set(1.04, 1, 0.9);

    const collarLapel = addStylizedMesh(
      spineGroup,
      new THREE.BoxGeometry(0.076, 0.132, 0.026),
      vestAccentDarkMat,
      shared,
      0.007,
      true
    );
    collarLapel.position.set(side * 0.156, 0.462, 0.264);
    collarLapel.rotation.y = side * 0.34;
    collarLapel.rotation.z = side * -0.18;

    const lapel = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.42, 8, 12), vestMat);
    lapel.position.set(side * 0.122, 0.27, 0.28);
    lapel.rotation.z = side * 0.032;
    spineGroup.add(lapel);

    const zipTrack = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.011, 0.42, 6, 10),
      metalTrimMat
    );
    zipTrack.position.set(side * 0.115, 0.27, 0.298);
    zipTrack.rotation.z = side * 0.032;
    spineGroup.add(zipTrack);

    for (let ti = 0; ti < 7; ti++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.008), metalTrimMat);
      tooth.position.set(side * 0.108, 0.095 + ti * 0.056, 0.304);
      spineGroup.add(tooth);
    }

    const pocketSlit = new THREE.Mesh(
      new THREE.BoxGeometry(0.118, 0.016, 0.018),
      vestAccentDarkMat
    );
    pocketSlit.position.set(side * 0.214, 0.178, 0.248);
    pocketSlit.rotation.y = side * 0.44;
    pocketSlit.rotation.z = side * 0.45;
    spineGroup.add(pocketSlit);

    const pocketTrim = new THREE.Mesh(new THREE.BoxGeometry(0.116, 0.028, 0.026), redTeeMat);
    pocketTrim.position.set(side * 0.220, 0.190, 0.256);
    pocketTrim.rotation.y = side * 0.44;
    pocketTrim.rotation.z = side * 0.45;
    spineGroup.add(pocketTrim);
  }

  const vestHem = new THREE.Mesh(
    new THREE.TorusGeometry(0.346, 0.024, 10, 36, Math.PI * 1.76),
    vestAccentDarkMat
  );
  vestHem.rotation.x = Math.PI / 2;
  vestHem.rotation.z = 0.38;
  vestHem.scale.set(1.04, 0.90, 1);
  vestHem.position.y = 0.055;
  spineGroup.add(vestHem);

  const zipPullPivot = new THREE.Group();
  zipPullPivot.position.set(0.116, 0.068, 0.304);
  spineGroup.add(zipPullPivot);

  const zipSlider = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.030, 0.022), metalTrimMat);
  zipPullPivot.add(zipSlider);

  const zipRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.011, 0.0035, 6, 12),
    metalTrimMat
  );
  zipRing.position.set(0, -0.018, 0.008);
  zipPullPivot.add(zipRing);

  const zipPull = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.064, 0.010), metalTrimMat);
  zipPull.position.set(0.002, -0.052, 0.010);
  zipPull.rotation.z = 0.06;
  zipPullPivot.add(zipPull);

  const chestBarSlit = new THREE.Mesh(
    new THREE.BoxGeometry(0.092, 0.014, 0.016),
    vestAccentDarkMat
  );
  chestBarSlit.position.set(0.202, 0.372, 0.252);
  chestBarSlit.rotation.y = 0.42;
  spineGroup.add(chestBarSlit);

  const chestBar = new THREE.Mesh(new THREE.BoxGeometry(0.090, 0.026, 0.024), redTeeMat);
  chestBar.position.set(0.205, 0.384, 0.260);
  chestBar.rotation.y = 0.42;
  spineGroup.add(chestBar);

  const chestEmblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.03, 0), chestEmblemMat);
  chestEmblem.scale.set(1, 1.2, 0.45);
  chestEmblem.position.set(-0.204, 0.386, 0.264);
  chestEmblem.rotation.y = -0.38;
  spineGroup.add(chestEmblem);

  // 180° Back-of-vest details
  const backYoke = new THREE.Mesh(
    new THREE.BoxGeometry(0.41, 0.136, 0.038),
    vestAccentDarkMat
  );
  backYoke.position.set(0, 0.39, -0.288);
  spineGroup.add(backYoke);

  for (const side of [-1, 1]) {
    const backStripe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.027, 0.022), redTeeMat);
    backStripe.position.set(side * 0.07, 0.26, -0.308);
    backStripe.rotation.z = side * 0.34;
    backStripe.rotation.y = side * -0.18;
    spineGroup.add(backStripe);

    const lowerStripe = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.021, 0.02), redTeeMat);
    lowerStripe.position.set(side * 0.054, 0.20, -0.308);
    lowerStripe.rotation.z = side * 0.34;
    lowerStripe.rotation.y = side * -0.16;
    spineGroup.add(lowerStripe);
  }

  const backEmblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.034, 0), chestEmblemMat);
  backEmblem.scale.set(0.95, 1.25, 0.42);
  backEmblem.position.set(0, 0.358, -0.312);
  spineGroup.add(backEmblem);

  // --- 5C. Layered Plush 3D Crimson Scarf + Volumetric Twin Flowing Ribbons ---
  const scarfCollarGroup = new THREE.Group();
  scarfCollarGroup.position.set(0, 0.545, 0.01);
  spineGroup.add(scarfCollarGroup);

  const scarfLower = addStylizedMesh(
    scarfCollarGroup,
    new THREE.TorusGeometry(0.315, 0.094, 18, 44),
    scarfMat,
    shared,
    0.013,
    false
  );
  scarfLower.rotation.x = Math.PI / 2 + 0.11;
  scarfLower.scale.set(1.06, 0.96, 0.92);
  scarfLower.position.set(0, 0.0, 0.008);

  const scarfUpper = addStylizedMesh(
    scarfCollarGroup,
    new THREE.TorusGeometry(0.285, 0.08, 18, 44),
    scarfMat,
    shared,
    0.012,
    false
  );
  scarfUpper.rotation.x = Math.PI / 2 - 0.06;
  scarfUpper.rotation.y = 0.08;
  scarfUpper.scale.set(1.06, 0.97, 0.88);
  scarfUpper.position.set(0.01, 0.068, 0.012);

  const scarfFrontFold = addStylizedMesh(
    scarfCollarGroup,
    new THREE.ConeGeometry(0.14, 0.155, 16),
    scarfMat,
    shared,
    0.01,
    false
  );
  scarfFrontFold.rotation.x = Math.PI + 0.24;
  scarfFrontFold.scale.set(1.24, 0.95, 0.54);
  scarfFrontFold.position.set(-0.01, -0.052, 0.282);

  const scarfKnot = addStylizedMesh(
    scarfCollarGroup,
    new THREE.SphereGeometry(0.106, 16, 14),
    scarfMat,
    shared,
    0.011,
    false
  );
  scarfKnot.scale.set(1.12, 0.86, 0.96);
  scarfKnot.position.set(0.27, 0.022, -0.095);

  // Anodized metallic streetwear clasp ring accenting the scarf knot
  const scarfClasp = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.012, 8, 20), metalTrimMat);
  scarfClasp.position.set(0.275, 0.022, -0.095);
  scarfClasp.rotation.set(0.35, 0.82, 0.2);
  scarfCollarGroup.add(scarfClasp);

  const scarfTailGroup = new THREE.Group();
  scarfTailGroup.position.set(0.27, 0.022, -0.095);
  scarfCollarGroup.add(scarfTailGroup);

  const ribbon1 = createVolumetricScarfRibbon(
    scarfMat,
    shared.outlineDarkMat,
    0.80,
    0.16,
    0.034,
    0.04,
    0.0,
    0.0
  );
  const ribbon2 = createVolumetricScarfRibbon(
    scarfMat,
    shared.outlineDarkMat,
    0.66,
    0.132,
    0.03,
    -0.068,
    -0.048,
    1.35
  );
  scarfTailGroup.add(ribbon1.group, ribbon2.group);

  // --- 5D. Articulated 5-Finger Arms ---
  const sleeveProfile = [
    new THREE.Vector2(0.092, -0.17),
    new THREE.Vector2(0.116, -0.16),
    new THREE.Vector2(0.112, -0.04),
    new THREE.Vector2(0.095, 0.03),
    new THREE.Vector2(0.01, 0.052),
  ];
  const sleeveGeo = new THREE.LatheGeometry(sleeveProfile, 22);

  const makeArm = (side: -1 | 1): ArticulatedArmRig => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.352, 0.47, 0.01);

    addStylizedMesh(shoulder, sleeveGeo, redTeeMat, shared, 0.011, false);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.15, 0);
    shoulder.add(elbow);

    const forearm = addStylizedMesh(
      elbow,
      new THREE.CapsuleGeometry(0.06, 0.185, 10, 18),
      skinMat,
      shared,
      0.009,
      false
    );
    forearm.position.y = -0.102;

    const hand = new THREE.Group();
    hand.position.set(0, -0.236, 0.01);

    const palm = addStylizedMesh(
      hand,
      new THREE.SphereGeometry(0.072, 18, 16),
      skinMat,
      shared,
      0.0085,
      false
    );
    palm.scale.set(0.95, 0.96, 0.72);

    const thumbGroup = new THREE.Group();
    thumbGroup.position.set(-side * 0.056, 0.006, 0.026);
    thumbGroup.rotation.set(0.28, 0, side * 0.62);
    const thumbMesh = addStylizedMesh(
      thumbGroup,
      new THREE.CapsuleGeometry(0.021, 0.040, 8, 12),
      skinMat,
      shared,
      0.0055,
      false
    );
    thumbMesh.position.set(0, -0.018, 0);
    hand.add(thumbGroup);

    const makeFinger = (xOff: number, yOff: number, zOff: number, r: number, len: number) => {
      const fg = new THREE.Group();
      fg.position.set(xOff, yOff, zOff);
      const fm = addStylizedMesh(
        fg,
        new THREE.CapsuleGeometry(r, len, 8, 10),
        skinMat,
        shared,
        0.005,
        false
      );
      fm.position.set(0, -(len * 0.5 + r * 0.45), 0);
      hand.add(fg);
      return fg;
    };

    const indexGroup = makeFinger(-side * 0.036, -0.044, 0.015, 0.017, 0.042);
    const middleGroup = makeFinger(-side * 0.008, -0.050, 0.018, 0.0175, 0.048);
    const ringGroup = makeFinger(side * 0.020, -0.046, 0.014, 0.016, 0.042);
    const pinkyGroup = makeFinger(side * 0.044, -0.038, 0.008, 0.0145, 0.032);

    elbow.add(hand);
    return {
      shoulder,
      elbow,
      hand,
      thumbGroup,
      indexGroup,
      middleGroup,
      ringGroup,
      pinkyGroup,
    };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  spineGroup.add(leftArm.shoulder, rightArm.shoulder);

  // Right-hand Props: Neon Magnifier + Takeaway Coffee/Boba Cup with Steam!
  const magnifierGroup = createMagnifierProp(1.0);
  magnifierGroup.position.set(0.02, -0.08, 0.11);
  magnifierGroup.rotation.x = 0.35;
  rightArm.hand.add(magnifierGroup);

  const coffeeCupGroup = new THREE.Group();
  coffeeCupGroup.position.set(-0.015, -0.055, 0.088);
  coffeeCupGroup.rotation.set(0.32, 0.12, -0.14);
  coffeeCupGroup.scale.setScalar(0.001);
  coffeeCupGroup.visible = false;
  rightArm.hand.add(coffeeCupGroup);

  const cupBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b1e28,
    roughness: 0.26,
    metalness: 0.35,
    clearcoat: 0.62,
    clearcoatRoughness: 0.20,
    envMapIntensity: 1.2,
  });
  const cupBody = addStylizedMesh(
    coffeeCupGroup,
    new THREE.CylinderGeometry(0.058, 0.041, 0.152, 20),
    cupBodyMat,
    shared,
    0.006,
    true
  );
  cupBody.position.y = 0.01;

  const cupSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0565, 0.049, 0.058, 20),
    scarfMat
  );
  cupSleeve.position.y = 0.014;
  coffeeCupGroup.add(cupSleeve);

  const cupLogo = new THREE.Mesh(new THREE.OctahedronGeometry(0.014, 0), chestEmblemMat);
  cupLogo.scale.set(0.9, 1.15, 0.4);
  cupLogo.position.set(0, 0.014, 0.054);
  coffeeCupGroup.add(cupLogo);

  const cupLid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.063, 0.060, 0.022, 20),
    frameMat
  );
  cupLid.position.y = 0.094;
  coffeeCupGroup.add(cupLid);

  const cupStraw = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0085, 0.0085, 0.115, 10),
    redTeeMat
  );
  cupStraw.position.set(0.014, 0.142, 0.006);
  cupStraw.rotation.z = -0.18;
  coffeeCupGroup.add(cupStraw);

  const coffeeSteamPuffs: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }> = [];
  const steamGeo = new THREE.SphereGeometry(0.016, 8, 8);
  for (let i = 0; i < 3; i++) {
    const sMat = new THREE.MeshBasicMaterial({
      color: 0xfff8f2,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sm = new THREE.Mesh(steamGeo, sMat);
    coffeeCupGroup.add(sm);
    coffeeSteamPuffs.push({ mesh: sm, mat: sMat, phase: i / 3 });
  }

  // --- 5E. Neck & Sleek 1:1 Teardrop Pearl Swirl Head + 3 Sweeping Bangs + Anime Face ---
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0.59, 0.015);
  spineGroup.add(neckGroup);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.36, 0);
  neckGroup.add(headGroup);

  const headGeo = createPearlSwirlHeadGeometry();
  const headMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.30,
    metalness: 0.03,
    clearcoat: 0.45,
    clearcoatRoughness: 0.26,
    envMapIntensity: 1.18,
  });
  addStylizedMesh(headGroup, headGeo, headMat, shared, 0.018, false);

  const bangMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.30,
    metalness: 0.03,
    clearcoat: 0.45,
    clearcoatRoughness: 0.26,
    envMapIntensity: 1.18,
  });

  const mainBangCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.20, 0.27, 0.38),
    new THREE.Vector3(-0.02, 0.20, 0.53),
    new THREE.Vector3(-0.32, 0.14, 0.50),
    new THREE.Vector3(-0.56, 0.16, 0.34),
    new THREE.Vector3(-0.74, 0.28, 0.14),
  ]);
  addStylizedMesh(
    headGroup,
    createSculptedHairLockGeometry(mainBangCurve, 0.132, 0.072, 34, 16, 0.62),
    bangMat,
    shared,
    0.013,
    false
  );

  const subBangCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.16, 0.26, 0.40),
    new THREE.Vector3(0.02, 0.17, 0.53),
    new THREE.Vector3(-0.14, 0.09, 0.51),
  ]);
  addStylizedMesh(
    headGroup,
    createSculptedHairLockGeometry(subBangCurve, 0.088, 0.052, 22, 14, 0.35),
    bangMat,
    shared,
    0.011,
    false
  );

  const topBangCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.22, 0.31, 0.35),
    new THREE.Vector3(-0.06, 0.31, 0.47),
    new THREE.Vector3(-0.38, 0.29, 0.39),
  ]);
  addStylizedMesh(
    headGroup,
    createSculptedHairLockGeometry(topBangCurve, 0.086, 0.048, 20, 12, 0.48),
    bangMat,
    shared,
    0.010,
    false
  );

  // Conformal Seamless 1024x1024 Anime Face
  const { canvas: faceCanvas, ctx: faceCtx, tex: faceTex } = createStageFaceCanvas(
    shared.maxAnisotropy
  );
  const faceGeo = createConformalFacePatchGeometry();
  const faceMat = new THREE.MeshBasicMaterial({
    map: faceTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  headGroup.add(new THREE.Mesh(faceGeo, faceMat));

  // 3D Sculpted Button Nose Nub
  const noseSurf = evalHeadSurface(Math.PI / 2, 0.2195);
  const noseMat = new THREE.MeshPhysicalMaterial({
    color: 0xffe4d6,
    roughness: 0.32,
    metalness: 0.02,
    clearcoat: 0.48,
    clearcoatRoughness: 0.26,
    emissive: 0x3b1e16,
    emissiveIntensity: 0.08,
    envMapIntensity: 1.1,
  });
  const noseNub = new THREE.Mesh(new THREE.SphereGeometry(0.031, 20, 16), noseMat);
  noseNub.scale.set(1.22, 0.74, 0.94);
  noseNub.position.set(
    noseSurf.x + noseSurf.nx * 0.010,
    noseSurf.y + noseSurf.ny * 0.010,
    noseSurf.z + noseSurf.nz * 0.010
  );
  noseNub.lookAt(
    noseNub.position.x + noseSurf.nx,
    noseNub.position.y + noseSurf.ny,
    noseNub.position.z + noseSurf.nz
  );
  headGroup.add(noseNub);

  // Raised 3D Curved Cheek Band-Aid
  const bandAidTex = createBandAidTexture();
  bandAidTex.anisotropy = Math.min(4, shared.maxAnisotropy);
  const bandAidMat = new THREE.MeshPhysicalMaterial({
    map: bandAidTex,
    roughness: 0.56,
    metalness: 0.02,
    clearcoat: 0.16,
    clearcoatRoughness: 0.42,
    envMapIntensity: 1.0,
  });
  headGroup.add(new THREE.Mesh(createConformalBandAidGeometry(), bandAidMat));

  // Warm Coral 3D Cheek-Tint Glow Patches
  const cheekGlowTex = createCheekGlowTexture();
  const cheekGlowMat = new THREE.MeshBasicMaterial({
    map: cheekGlowTex,
    transparent: true,
    opacity: 0.18,
    blending: THREE.NormalBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  headGroup.add(
    new THREE.Mesh(createConformalCheekGlowGeometry(-1), cheekGlowMat),
    new THREE.Mesh(createConformalCheekGlowGeometry(1), cheekGlowMat)
  );

  // 3D Crimson-Rim Sunglasses
  const glassesGroup = createSunglassesProp(1.0);
  glassesGroup.position.set(0, -0.075, 0.56);
  headGroup.add(glassesGroup);

  // Forehead Bandage + Comic Smoke Puffs (sandboxFault)
  const bandageSurf = evalHeadSurface(Math.PI / 2 - 0.14, 0.43);
  const bandageRig = createForeheadBandageAndSmoke(
    shared,
    new THREE.Vector3(
      bandageSurf.x + bandageSurf.nx * 0.026,
      bandageSurf.y + bandageSurf.ny * 0.026,
      bandageSurf.z + bandageSurf.nz * 0.026
    ),
    0.95
  );
  bandageRig.group.rotation.set(-0.22, 0.12, -0.06);
  headGroup.add(bandageRig.group);

  // Secondary physics springs for scarf collar lag & cargo-shorts hanging straps
  const scarfLagYSpring: Spring1D = { value: 0, velocity: 0 };
  const strapSwayZSpring: Spring1D = { value: 0, velocity: 0 };
  const strapSwayXSpring: Spring1D = { value: 0, velocity: 0 };

  return {
    stageLevel: 5,
    height: 2.44,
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
    arms: { left: leftArm, right: rightArm },
    legs: { left: leftLeg, right: rightLeg },
    scarf: {
      collarGroup: scarfCollarGroup,
      tailGroup: scarfTailGroup,
      ribbons: [ribbon1, ribbon2],
      baseY: 0.545,
    },
    bandageGroup: bandageRig.group,
    glassesGroup,
    magnifierGroup,
    coffeeCupGroup,
    updateExtras: (ctx) => {
      // Secondary hip/spin velocity sway for cargo shorts straps & silver zipper pull
      const strapSwayZ = stepSpring(
        strapSwayZSpring,
        clamp(-ctx.rotVel * 0.055 + ctx.pelvisRoll * 0.55, -0.45, 0.45),
        95,
        7.5,
        ctx.dt
      );
      const strapSwayX = stepSpring(
        strapSwayXSpring,
        clamp(-ctx.vertVel * 0.12 + Math.abs(ctx.rotVel) * 0.032, -0.35, 0.42),
        110,
        8.2,
        ctx.dt
      );
      leftLeg.frontStrapPivot?.rotation.set(strapSwayX * 0.7 - ctx.lHipX * 0.35, 0, strapSwayZ);
      rightLeg.frontStrapPivot?.rotation.set(strapSwayX * 0.7 - ctx.rHipX * 0.35, 0, strapSwayZ);
      leftLeg.outerStrapPivot?.rotation.set(
        strapSwayX * 0.9,
        0,
        strapSwayZ * 1.25 - Math.abs(ctx.rotVel) * 0.025
      );
      rightLeg.outerStrapPivot?.rotation.set(
        strapSwayX * 0.9,
        0,
        strapSwayZ * 1.25 + Math.abs(ctx.rotVel) * 0.025
      );
      zipPullPivot.rotation.set(
        clamp(strapSwayX * 0.55, -0.25, 0.35),
        0,
        clamp(strapSwayZ * 0.85, -0.35, 0.35)
      );

      // Warm 3D coral cheek-tint glow reactive to blushAmount & pokeFlash
      const targetCheekGlow = clamp(
        0.10 +
          ctx.blushAmount * 0.44 +
          ctx.pokeFlash * 0.24 +
          (ctx.actionId === 'pat_head_shy' ? 0.22 : 0),
        0.08,
        0.62
      );
      cheekGlowMat.opacity = lerp(
        cheekGlowMat.opacity,
        targetCheekGlow,
        1 - Math.exp(-10 * ctx.dt)
      );

      // Dynamic 3D Scarf Cloth Physics
      scarfCollarGroup.rotation.y = stepSpring(
        scarfLagYSpring,
        -ctx.rotVel * 0.04,
        70,
        8,
        ctx.dt
      );
      scarfCollarGroup.position.y = 0.545 + Math.sin(ctx.t * 2.2 - 0.35) * 0.009;
      const windSpeed = 3.5 + ctx.scarfWindBoost * 4.4 + (ctx.speakingActive ? 1.8 : 0);
      const windEnergy =
        0.34 +
        ctx.scarfWindBoost * 0.78 +
        ctx.mouthOpen * 0.35 +
        Math.min(0.6, Math.abs(ctx.rotVel) * 0.18);
      updateVolumetricScarfRibbon(ribbon1, ctx.t, windSpeed, windEnergy, ctx.rotVel, ctx.vertVel);
      updateVolumetricScarfRibbon(
        ribbon2,
        ctx.t,
        windSpeed * 0.93,
        windEnergy * 0.9,
        ctx.rotVel * 0.92,
        ctx.vertVel * 0.9
      );

      // Reactive Tech Emblem Glow
      chestEmblemMat.emissiveIntensity =
        ctx.holoLaptopWeight > 0.2
          ? 1.85 + Math.sin(ctx.t * 9) * 0.7
          : 1.0 + ctx.mouthOpen * 1.1 + Math.sin(ctx.t * 3) * 0.25;
      chestEmblemMat.emissive.setHex(
        ctx.expression === 'tsundere' || ctx.speakingActive ? 0xff4660 : 0x2ae8ff
      );

      // Sunglasses
      const gW = ctx.sunglassesWeight;
      glassesGroup.visible = gW > 0.03;
      if (glassesGroup.visible) {
        glassesGroup.position.y = lerp(0.18, -0.072, smoothstep(0, 1, gW));
        glassesGroup.scale.setScalar(lerp(0.75, 1.0, gW));
        glassesGroup.rotation.x = lerp(0.24, 0.07, gW);
      }

      // Magnifier
      const magW = ctx.magnifierWeight;
      magnifierGroup.visible = magW > 0.03;
      if (magnifierGroup.visible) {
        magnifierGroup.scale.setScalar(Math.max(0.001, smoothstep(0, 1, magW)));
        magnifierGroup.rotation.z = Math.sin(ctx.t * 3.2) * 0.14;
      }

      // Coffee/Boba Cup with Steam (`sip_coffee` / `lv5_coffee_toast`)
      const cW = ctx.coffeeWeight;
      coffeeCupGroup.visible = cW > 0.03;
      if (coffeeCupGroup.visible) {
        const s = Math.max(0.001, smoothstep(0, 1, cW));
        coffeeCupGroup.scale.setScalar(s);
        for (const sp of coffeeSteamPuffs) {
          const cyc = (ctx.t * 0.58 + sp.phase) % 1;
          sp.mesh.position.set(
            Math.sin(cyc * Math.PI * 2 + sp.phase * 5) * 0.024,
            0.12 + cyc * 0.16,
            0
          );
          sp.mesh.scale.setScalar(lerp(0.45, 1.35, cyc));
          sp.mat.opacity =
            smoothstep(0, 0.25, cyc) * (1 - smoothstep(0.65, 1, cyc)) * 0.48 * s;
        }
      }

      updateBandageSmoke(bandageRig, ctx.t, ctx.sandboxFault);
    },
    dispose: () => {
      faceTex.dispose();
      bandAidTex.dispose();
      cheekGlowTex.dispose();
      disposeObjectTree(root);
    },
  };
}
