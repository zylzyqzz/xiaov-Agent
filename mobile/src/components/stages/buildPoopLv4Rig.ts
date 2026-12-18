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
  disposeObjectTree,
  lerp,
  smoothstep,
  updateBandageSmoke,
  type ArticulatedArmRig,
  type ArticulatedLegRig,
  type SharedStageMaterials,
  type StageCharacterRig,
} from './stageFaceCanvas';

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
 * 2-Head-Tall Chibi Streetwear Pearl-to-Crimson Swirl Head for Lv.4 潮酷小 Baby.
 * Slightly rounder youth cheeks than Lv.5 with iconic 3-tier pearl -> crimson swirl peak!
 */
function evalLv4HeadRaw(theta: number, v: number): { x: number; y: number; z: number; ao: number } {
  const y = -0.35 + v * 1.12;
  let r = 0;
  let ao = 1.0;

  if (v < 0.44) {
    const t = v / 0.44;
    const chinCurve = Math.pow(Math.sin(Math.min(1, t * 1.05) * Math.PI * 0.5), 0.68);
    const cheekPlump = Math.exp(-Math.pow((t - 0.46) / 0.34, 2)) * 0.122;
    const upperEase = t > 0.72 ? Math.pow((t - 0.72) / 0.28, 1.5) * 0.065 : 0;
    r = Math.max(0.008, chinCurve * 0.445 + cheekPlump - upperEase);
    ao = 0.76 + 0.24 * Math.min(1, t / 0.24);
  } else if (v < 0.992) {
    const t = (v - 0.44) / 0.552;
    const baseTaper = Math.pow(1 - t, 0.87) * 0.50;
    const tiltShift = Math.cos(theta - 0.55) * 0.22 * (1 - t * 0.48);
    const phase = t * Math.PI * 2.95 + tiltShift;
    const puff = Math.pow(Math.abs(Math.sin(phase)), 0.72);
    const tierAmp = 0.086 * (1 - t * 0.48);
    r = Math.max(0.01, baseTaper + (puff - 0.22) * tierAmp);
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
  const sideCheeks = Math.pow(Math.abs(Math.cos(theta)), 1.45) * frontFactor * cheekBand * 0.035;
  const faceFlatten = 1 - frontFactor * Math.exp(-Math.pow((v - 0.23) / 0.16, 2)) * 0.055;

  const tipAmt = Math.pow(Math.max(0, v - 0.56) / 0.44, 2.02);
  const shiftX = -tipAmt * 0.148 + Math.sin(tipAmt * Math.PI) * 0.052;
  const shiftZ = -tipAmt * 0.052;

  const rx = (r + sideCheeks) * helix * 1.045;
  const rz = (r + sideCheeks * 0.32) * helix * 0.945 * faceFlatten;

  return {
    x: shiftX + Math.cos(theta) * rx,
    y,
    z: shiftZ + Math.sin(theta) * rz,
    ao: clamp(ao + swirlMask * helixWave * 0.035, 0, 1),
  };
}

function evalLv4HeadSurface(theta: number, v: number): HeadSurfaceSample {
  const epsU = 0.004;
  const epsV = 0.003;
  const p = evalLv4HeadRaw(theta, v);
  const pu = evalLv4HeadRaw(theta - epsU, v);
  const pv = evalLv4HeadRaw(theta, Math.min(0.999, v + epsV));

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

function createLv4HeadGeometry(): THREE.BufferGeometry {
  const segU = 70;
  const segV = 60;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cChin = new THREE.Color('#f7ebe3');
  const cPearl = new THREE.Color('#fffaf5');
  const cWarmCrease = new THREE.Color('#dac0b6');
  const cPeach = new THREE.Color('#fbd1c4');
  const cCrimson = new THREE.Color('#f44556');
  const tmp = new THREE.Color();

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const s = evalLv4HeadRaw(theta, v);

      if (v < 0.44) {
        tmp.copy(cChin).lerp(cPearl, v / 0.44);
      } else if (v < 0.72) {
        tmp.copy(cPearl).lerp(cPeach, ((v - 0.44) / 0.28) * 0.45);
      } else {
        const k = (v - 0.72) / 0.28;
        tmp.copy(cPearl).lerp(cPeach, 0.45).lerp(cCrimson, Math.pow(k, 1.15));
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

function createLv4FacePatchGeometry(): THREE.BufferGeometry {
  const segU = 42;
  const segV = 34;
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
      const s = evalLv4HeadSurface(theta, v);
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

function createLv4ConformalBandAidGeometry(): THREE.BufferGeometry {
  const thetaCenter = Math.PI / 2 - 0.514;
  const vCenter = 0.204;
  const tiltAngle = 0.48;
  const halfL = 0.10;
  const halfW = 0.045;
  const segX = 14;
  const segY = 6;
  const frontLift = 0.016;
  const backLift = 0.0036;

  const cosA = Math.cos(tiltAngle);
  const sinA = Math.sin(tiltAngle);

  const sampleAt = (u: number, w: number, lift: number) => {
    const sx = u * halfL;
    const endT = Math.max(0, (Math.abs(u) - 0.56) / 0.44);
    const widthScale = Math.sqrt(Math.max(0.06, 1 - endT * endT * 0.94));
    const sy = w * halfW * widthScale;

    const rx = sx * cosA - sy * sinA;
    const ry = sx * sinA + sy * cosA;
    const theta = thetaCenter - rx / 0.50;
    const v = clamp(vCenter + ry / 1.12, 0.04, 0.44);
    const s = evalLv4HeadSurface(theta, v);
    const pillow = Math.cos(u * Math.PI * 0.48) * Math.cos(w * Math.PI * 0.48) * 0.0038;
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

/**
 * Builds Lv.4 潮酷小 Baby (~84% height of Lv.5, ~2.05 units tall).
 * True 2-head-tall chibi streetwear figurine: pearl-to-crimson swirl head + 2 sweeping bangs +
 * 3D cheek band-aid + oversized black-and-red techwear hoodie (kangaroo pocket, drawstrings, zip) +
 * cargo shorts + chunky red-and-white mini sneakers + articulated 5-finger chibi hands!
 */
export function buildPoopLv4Rig(shared: SharedStageMaterials): StageCharacterRig {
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
  const hoodieDarkMat = new THREE.MeshPhysicalMaterial({
    color: 0x222530,
    roughness: 0.62,
    metalness: 0.06,
    clearcoat: 0.18,
    clearcoatRoughness: 0.42,
    sheen: 0.32,
    sheenRoughness: 0.60,
    sheenColor: new THREE.Color(0x4b5575),
    envMapIntensity: 1.05,
  });
  const hoodieAccentMat = new THREE.MeshPhysicalMaterial({
    color: 0x171a22,
    roughness: 0.46,
    metalness: 0.14,
    clearcoat: 0.34,
    clearcoatRoughness: 0.28,
    envMapIntensity: 1.12,
  });
  const crimsonMat = new THREE.MeshPhysicalMaterial({
    color: 0xe63646,
    roughness: 0.34,
    metalness: 0.06,
    clearcoat: 0.48,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.15,
  });
  const shortsMat = new THREE.MeshPhysicalMaterial({
    color: 0x333846,
    roughness: 0.58,
    metalness: 0.08,
    clearcoat: 0.16,
    clearcoatRoughness: 0.44,
    envMapIntensity: 1.0,
  });
  const shoeRedMat = new THREE.MeshPhysicalMaterial({
    color: 0xa62238,
    roughness: 0.24,
    metalness: 0.12,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.25,
  });
  const whiteSoleMat = new THREE.MeshPhysicalMaterial({
    color: 0xf7f6f8,
    roughness: 0.32,
    metalness: 0.03,
    clearcoat: 0.52,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.12,
  });
  const metalTrimMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbe5f4,
    roughness: 0.18,
    metalness: 0.92,
    clearcoat: 0.55,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.3,
  });
  const cyanEmblemMat = new THREE.MeshPhysicalMaterial({
    color: 0x4cf6ff,
    emissive: 0x28e2ff,
    emissiveIntensity: 1.35,
    roughness: 0.16,
    metalness: 0.18,
    clearcoat: 0.85,
    clearcoatRoughness: 0.10,
    envMapIntensity: 1.25,
  });

  // Pelvis sits at y = 0.50 (2-head-tall chibi ratio!)
  const pelvisBaseY = 0.50;
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, pelvisBaseY, 0);
  bodyPivot.add(pelvisGroup);

  // --- Cargo Shorts & Chunky Red-and-White Mini Sneakers ---
  const shortLegGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, -0.22),
      new THREE.Vector2(0.132, -0.22),
      new THREE.Vector2(0.148, -0.185),
      new THREE.Vector2(0.152, -0.08),
      new THREE.Vector2(0.146, 0.03),
      new THREE.Vector2(0.01, 0.04),
    ],
    24
  );
  const calfGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.052, -0.21),
      new THREE.Vector2(0.064, -0.14),
      new THREE.Vector2(0.074, -0.05),
      new THREE.Vector2(0.076, 0.03),
    ],
    20
  );

  const makeChibiLeg = (side: -1 | 1): ArticulatedLegRig => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.185, 0, 0);
    hip.rotation.z = side * -0.04;

    addStylizedMesh(hip, shortLegGeo, shortsMat, shared, 0.011, true);

    const pocket = addStylizedMesh(
      hip,
      new THREE.BoxGeometry(0.056, 0.11, 0.115),
      hoodieDarkMat,
      shared,
      0.007,
      true
    );
    pocket.position.set(side * 0.138, -0.115, 0.01);

    const knee = new THREE.Group();
    knee.position.set(0, -0.21, 0);
    hip.add(knee);

    addStylizedMesh(knee, calfGeo, skinMat, shared, 0.0085, false);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.218, 0.035);
    ankle.rotation.y = side * 0.14;
    knee.add(ankle);

    // Chunky white outsole touching y = 0 cleanly
    const sole = addStylizedMesh(
      ankle,
      new THREE.CapsuleGeometry(0.106, 0.132, 10, 20),
      whiteSoleMat,
      shared,
      0.011,
      true
    );
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(1.08, 1.04, 0.50);
    sole.position.set(0, -0.028, 0.03);

    const tread = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.102, 0.128, 8, 16),
      hoodieAccentMat
    );
    tread.rotation.x = Math.PI / 2;
    tread.scale.set(1.04, 1.0, 0.14);
    tread.position.set(0, -0.064, 0.03);
    ankle.add(tread);

    const upper = addStylizedMesh(
      ankle,
      new THREE.CapsuleGeometry(0.094, 0.114, 10, 18),
      shoeRedMat,
      shared,
      0.011,
      true
    );
    upper.rotation.x = Math.PI / 2;
    upper.scale.set(1.04, 1.0, 0.94);
    upper.position.set(0, 0.032, 0.026);

    for (let i = 0; i < 3; i++) {
      const lace = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.011, 0.066, 6, 10),
        whiteSoleMat
      );
      lace.rotation.z = Math.PI / 2;
      lace.position.set(0, 0.082 - i * 0.016, 0.056 + i * 0.026);
      ankle.add(lace);
    }

    const soleAnchor = new THREE.Object3D();
    soleAnchor.position.set(0, -0.072, 0.03);
    ankle.add(soleAnchor);

    return { hip, knee, ankle, soleAnchor };
  };

  const leftLeg = makeChibiLeg(-1);
  const rightLeg = makeChibiLeg(1);
  pelvisGroup.add(leftLeg.hip, rightLeg.hip);

  const waist = addStylizedMesh(
    pelvisGroup,
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.01, -0.07),
        new THREE.Vector2(0.325, -0.05),
        new THREE.Vector2(0.34, 0.04),
        new THREE.Vector2(0.315, 0.12),
        new THREE.Vector2(0.01, 0.13),
      ],
      28
    ),
    shortsMat,
    shared,
    0.011,
    true
  );
  waist.scale.set(1.04, 1, 0.88);

  // --- Spine & Oversized Black-and-Red Techwear Hoodie ---
  const spineGroup = new THREE.Group();
  spineGroup.position.set(0, 0.05, 0);
  pelvisGroup.add(spineGroup);

  // Slightly oversized boxy-plush chibi hoodie silhouette
  const hoodieProfile = [
    new THREE.Vector2(0.355, -0.01),
    new THREE.Vector2(0.378, 0.08),
    new THREE.Vector2(0.368, 0.25),
    new THREE.Vector2(0.345, 0.38),
    new THREE.Vector2(0.245, 0.45),
    new THREE.Vector2(0.165, 0.48),
  ];
  const hoodieBody = addStylizedMesh(
    spineGroup,
    new THREE.LatheGeometry(hoodieProfile, 34),
    hoodieDarkMat,
    shared,
    0.013,
    true
  );
  hoodieBody.scale.set(1.06, 1, 0.92);

  // Crimson ribbed bottom hem & shoulder accent stripes
  const hoodieHem = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.028, 10, 36),
    crimsonMat
  );
  hoodieHem.rotation.x = Math.PI / 2;
  hoodieHem.scale.set(1.06, 0.92, 1);
  hoodieHem.position.y = 0.01;
  spineGroup.add(hoodieHem);

  // Front Kangaroo Pocket with crimson stitched lip trim!
  const kangarooPocket = addStylizedMesh(
    spineGroup,
    new THREE.BoxGeometry(0.36, 0.145, 0.068),
    hoodieAccentMat,
    shared,
    0.008,
    true
  );
  kangarooPocket.position.set(0, 0.125, 0.305);

  const pocketCrimsonTrim = new THREE.Mesh(
    new THREE.BoxGeometry(0.37, 0.022, 0.072),
    crimsonMat
  );
  pocketCrimsonTrim.position.set(0, 0.195, 0.308);
  spineGroup.add(pocketCrimsonTrim);

  // Central Metallic Silver Half-Zipper Track + Pull Tab
  const zipTrack = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.25, 0.016), metalTrimMat);
  zipTrack.position.set(0, 0.33, 0.32);
  spineGroup.add(zipTrack);

  const zipPull = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.056, 0.014), metalTrimMat);
  zipPull.position.set(0, 0.215, 0.332);
  spineGroup.add(zipPull);

  // Twin Crimson Hoodie Drawstrings with metallic silver aglets!
  for (const side of [-1, 1]) {
    const stringMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.012, 0.17, 6, 10),
      crimsonMat
    );
    stringMesh.position.set(side * 0.088, 0.34, 0.325);
    stringMesh.rotation.z = side * -0.08;
    spineGroup.add(stringMesh);

    const aglet = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.032, 10), metalTrimMat);
    aglet.position.set(side * 0.098, 0.245, 0.328);
    spineGroup.add(aglet);
  }

  // Glowing Cyan Tech Emblem on hoodie chest & 360° back crimson chevron!
  const chestBadge = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 0), cyanEmblemMat);
  chestBadge.scale.set(1, 1.2, 0.45);
  chestBadge.position.set(-0.20, 0.335, 0.292);
  chestBadge.rotation.y = -0.35;
  spineGroup.add(chestBadge);

  // Plush Sculpted Rolled Hoodie Hood resting behind collar (killer 360° back silhouette!)
  const hoodCollar = addStylizedMesh(
    spineGroup,
    new THREE.TorusGeometry(0.285, 0.095, 16, 36),
    hoodieDarkMat,
    shared,
    0.012,
    true
  );
  hoodCollar.rotation.x = Math.PI / 2 + 0.22;
  hoodCollar.scale.set(1.08, 1.04, 0.92);
  hoodCollar.position.set(0, 0.45, -0.06);

  const hoodInnerCrimson = new THREE.Mesh(
    new THREE.TorusGeometry(0.255, 0.052, 12, 32),
    crimsonMat
  );
  hoodInnerCrimson.rotation.x = Math.PI / 2 + 0.22;
  hoodInnerCrimson.position.set(0, 0.46, -0.055);
  spineGroup.add(hoodInnerCrimson);

  const backHoodDrape = addStylizedMesh(
    spineGroup,
    new THREE.SphereGeometry(0.24, 18, 14),
    hoodieDarkMat,
    shared,
    0.011,
    true
  );
  backHoodDrape.scale.set(1.22, 0.72, 0.78);
  backHoodDrape.position.set(0, 0.37, -0.285);

  for (const side of [-1, 1]) {
    const backChevron = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.028, 0.022), crimsonMat);
    backChevron.position.set(side * 0.068, 0.19, -0.335);
    backChevron.rotation.z = side * 0.36;
    spineGroup.add(backChevron);
  }

  // --- Articulated Hoodie Arms + 5-Finger Chibi Hands ---
  const makeHoodieArm = (side: -1 | 1): ArticulatedArmRig => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.375, 0.40, 0.01);

    // Oversized black hoodie sleeve with crimson cuff band
    const upperSleeve = addStylizedMesh(
      shoulder,
      new THREE.CapsuleGeometry(0.088, 0.13, 10, 18),
      hoodieDarkMat,
      shared,
      0.011,
      true
    );
    upperSleeve.position.y = -0.075;

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.145, 0);
    shoulder.add(elbow);

    const lowerSleeve = addStylizedMesh(
      elbow,
      new THREE.CapsuleGeometry(0.078, 0.125, 10, 18),
      hoodieDarkMat,
      shared,
      0.010,
      true
    );
    lowerSleeve.position.y = -0.075;

    const cuffBand = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.018, 10, 20), crimsonMat);
    cuffBand.rotation.x = Math.PI / 2;
    cuffBand.position.y = -0.148;
    elbow.add(cuffBand);

    const hand = new THREE.Group();
    hand.position.set(0, -0.195, 0.01);
    elbow.add(hand);

    const palm = addStylizedMesh(
      hand,
      new THREE.SphereGeometry(0.066, 16, 14),
      skinMat,
      shared,
      0.008,
      false
    );
    palm.scale.set(0.95, 0.96, 0.72);

    const thumbGroup = new THREE.Group();
    thumbGroup.position.set(-side * 0.052, 0.006, 0.024);
    thumbGroup.rotation.set(0.28, 0, side * 0.62);
    const thumbMesh = addStylizedMesh(
      thumbGroup,
      new THREE.CapsuleGeometry(0.019, 0.036, 8, 12),
      skinMat,
      shared,
      0.005,
      false
    );
    thumbMesh.position.y = -0.016;
    hand.add(thumbGroup);

    const makeFinger = (xOff: number, yOff: number, zOff: number, r: number, len: number) => {
      const fg = new THREE.Group();
      fg.position.set(xOff, yOff, zOff);
      const fm = addStylizedMesh(
        fg,
        new THREE.CapsuleGeometry(r, len, 8, 10),
        skinMat,
        shared,
        0.0045,
        false
      );
      fm.position.y = -(len * 0.5 + r * 0.45);
      hand.add(fg);
      return fg;
    };

    const indexGroup = makeFinger(-side * 0.033, -0.040, 0.014, 0.0155, 0.038);
    const middleGroup = makeFinger(-side * 0.007, -0.046, 0.016, 0.016, 0.043);
    const ringGroup = makeFinger(side * 0.018, -0.042, 0.013, 0.015, 0.038);
    const pinkyGroup = makeFinger(side * 0.040, -0.034, 0.007, 0.0135, 0.029);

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

  const leftArm = makeHoodieArm(-1);
  const rightArm = makeHoodieArm(1);
  spineGroup.add(leftArm.shoulder, rightArm.shoulder);

  // Right-hand magnifier prop
  const magnifierGroup = createMagnifierProp(0.92);
  magnifierGroup.position.set(0.02, -0.075, 0.105);
  magnifierGroup.rotation.x = 0.35;
  rightArm.hand.add(magnifierGroup);

  // --- Neck & 2-Head-Tall Pearl-to-Crimson Swirl Head ---
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0.49, 0.015);
  spineGroup.add(neckGroup);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.33, 0); // top swirl peak at y ~2.05!
  neckGroup.add(headGroup);

  const headGeo = createLv4HeadGeometry();
  const headMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.30,
    metalness: 0.03,
    clearcoat: 0.45,
    clearcoatRoughness: 0.26,
    envMapIntensity: 1.15,
  });
  addStylizedMesh(headGroup, headGeo, headMat, shared, 0.017, false);

  // 2 Sweeping Side Bangs (signature Lv.4 streetwear silhouette!)
  const bangMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.30,
    metalness: 0.03,
    clearcoat: 0.45,
    clearcoatRoughness: 0.26,
    envMapIntensity: 1.15,
  });
  const mainBangCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.19, 0.25, 0.37),
    new THREE.Vector3(-0.02, 0.19, 0.51),
    new THREE.Vector3(-0.30, 0.13, 0.48),
    new THREE.Vector3(-0.54, 0.15, 0.33),
    new THREE.Vector3(-0.70, 0.26, 0.14),
  ]);
  addStylizedMesh(
    headGroup,
    createSculptedHairLockGeometry(mainBangCurve, 0.125, 0.068, 32, 16, 0.65),
    bangMat,
    shared,
    0.012,
    false
  );

  const subBangCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.15, 0.24, 0.38),
    new THREE.Vector3(0.02, 0.16, 0.51),
    new THREE.Vector3(-0.13, 0.09, 0.49),
  ]);
  addStylizedMesh(
    headGroup,
    createSculptedHairLockGeometry(subBangCurve, 0.084, 0.048, 20, 12, 0.40),
    bangMat,
    shared,
    0.010,
    false
  );

  // Conformal 1024x1024 anime face
  const { canvas: faceCanvas, ctx: faceCtx, tex: faceTex } = createStageFaceCanvas(
    shared.maxAnisotropy
  );
  const faceGeo = createLv4FacePatchGeometry();
  const faceMat = new THREE.MeshBasicMaterial({
    map: faceTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  headGroup.add(new THREE.Mesh(faceGeo, faceMat));

  // 3D Button Nose Nub
  const noseSurf = evalLv4HeadSurface(Math.PI / 2, 0.22);
  const noseMat = new THREE.MeshPhysicalMaterial({
    color: 0xffe4d6,
    roughness: 0.32,
    metalness: 0.02,
    clearcoat: 0.48,
    clearcoatRoughness: 0.26,
    envMapIntensity: 1.1,
  });
  const noseNub = new THREE.Mesh(new THREE.SphereGeometry(0.029, 18, 14), noseMat);
  noseNub.scale.set(1.2, 0.74, 0.92);
  noseNub.position.set(
    noseSurf.x + noseSurf.nx * 0.01,
    noseSurf.y + noseSurf.ny * 0.01,
    noseSurf.z + noseSurf.nz * 0.01
  );
  headGroup.add(noseNub);

  // Real 3D Raised Curved Cheek Band-Aid
  const bandAidTex = createBandAidTexture();
  bandAidTex.anisotropy = Math.min(4, shared.maxAnisotropy);
  const bandAidMat = new THREE.MeshPhysicalMaterial({
    map: bandAidTex,
    roughness: 0.56,
    metalness: 0.02,
    clearcoat: 0.16,
    envMapIntensity: 1.0,
  });
  headGroup.add(new THREE.Mesh(createLv4ConformalBandAidGeometry(), bandAidMat));

  // Cheek glow texture (reserved for smooth blush transitions)
  const cheekGlowTex = createCheekGlowTexture();

  // Oversized 3D Crimson-Rim Sunglasses (for `lv4_oversized_shades` & `cool_shades`!)
  const glassesGroup = createSunglassesProp(1.12);
  glassesGroup.position.set(0, -0.072, 0.54);
  headGroup.add(glassesGroup);

  // Forehead Bandage + Comic Smoke Puffs (sandboxFault)
  const bandageSurf = evalLv4HeadSurface(Math.PI / 2 - 0.14, 0.44);
  const bandageRig = createForeheadBandageAndSmoke(
    shared,
    new THREE.Vector3(
      bandageSurf.x + bandageSurf.nx * 0.026,
      bandageSurf.y + bandageSurf.ny * 0.026,
      bandageSurf.z + bandageSurf.nz * 0.026
    ),
    0.92
  );
  bandageRig.group.rotation.set(-0.22, 0.12, -0.06);
  headGroup.add(bandageRig.group);

  return {
    stageLevel: 4,
    height: 2.05,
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
    bandageGroup: bandageRig.group,
    glassesGroup,
    magnifierGroup,
    updateExtras: (ctx) => {
      // Oversized sunglasses with hilarious nose-slip wobble during `lv4_oversized_shades`!
      const gW = ctx.sunglassesWeight;
      glassesGroup.visible = gW > 0.03;
      if (glassesGroup.visible) {
        const slipOffset =
          ctx.actionId === 'lv4_oversized_shades'
            ? Math.max(0, Math.sin(ctx.t * 3.4)) * 0.068
            : 0;
        glassesGroup.position.y = lerp(0.16, -0.072, smoothstep(0, 1, gW)) - slipOffset;
        glassesGroup.scale.setScalar(lerp(0.8, 1.12, gW));
        glassesGroup.rotation.x = lerp(0.24, 0.08, gW) + slipOffset * 2.2;
        glassesGroup.rotation.z =
          ctx.actionId === 'lv4_oversized_shades' ? Math.sin(ctx.t * 3.4) * 0.12 : 0;
      }

      const magW = ctx.magnifierWeight;
      magnifierGroup.visible = magW > 0.03;
      if (magnifierGroup.visible) {
        magnifierGroup.scale.setScalar(Math.max(0.001, smoothstep(0, 1, magW)) * 0.92);
        magnifierGroup.rotation.z = Math.sin(ctx.t * 3.2) * 0.14;
      }

      cyanEmblemMat.emissiveIntensity =
        ctx.holoLaptopWeight > 0.2
          ? 1.85 + Math.sin(ctx.t * 9) * 0.65
          : 1.0 + ctx.mouthOpen * 1.0 + Math.sin(ctx.t * 3) * 0.22;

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
