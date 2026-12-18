import * as THREE from 'three';
import {
  addStylizedMesh,
  clamp,
  createForeheadBandageAndSmoke,
  createStageFaceCanvas,
  disposeObjectTree,
  lerp,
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
 * Parametric plump 3-tier creamy pearl-white soft-serve mochi body for Lv.1 萌芽小便便.
 * Sits flush at y = 0, spans y = 0..0.86 (plus springy coral-pink tapered tip -> total height ~1.04, ~42% of Lv.5!).
 */
function evalLv1BodyRaw(theta: number, v: number): { x: number; y: number; z: number; ao: number } {
  const height = 0.86;
  const y = v * height;

  // 3 lush plump Pop-Mart soft-vinyl swirl tiers with cozy rounded base
  const bottomEase = Math.pow(Math.sin(Math.min(1, v / 0.14) * Math.PI * 0.5), 0.52);
  const topTaper = Math.pow(Math.max(0.02, 1 - v * 0.92), 0.78);

  // Diagonal helical spiral groove separating the 3 plump tiers
  const tiltShift = Math.cos(theta - 0.45) * 0.24 * (1 - v * 0.45);
  const tierPhase = v * Math.PI * 2.85 + tiltShift;
  const tierPuff = Math.pow(Math.abs(Math.sin(tierPhase)), 0.65);

  // Extra generous lower-front cheek plumpness for the huge baby face
  const baseBell = 0.495 * bottomEase * topTaper;
  const coilBoost = (tierPuff - 0.18) * 0.085 * (1 - v * 0.35) * smoothstep(0.06, 0.22, v);
  const r = Math.max(0.015, baseBell + coilBoost);

  // Smooth 360° helical soft-serve flow
  const swirlMask = smoothstep(0.32, 0.48, v);
  const helixWave = Math.sin(theta + v * 10.6);
  const helix = 1 + 0.032 * swirlMask * helixWave;

  // Softly flattened front face zone so huge 65%-width baby eyes read crystal-clear
  const frontFactor = Math.max(0, Math.sin(theta));
  const faceFlatten = 1 - frontFactor * Math.exp(-Math.pow((v - 0.34) / 0.20, 2)) * 0.065;

  // Gentle organic top curve leaning slightly viewer-left
  const leanAmt = Math.pow(Math.max(0, v - 0.48) / 0.52, 1.9);
  const shiftX = -leanAmt * 0.065;
  const shiftZ = -leanAmt * 0.025;

  const rx = r * helix * 1.08;
  const rz = r * helix * 0.98 * faceFlatten;
  const ao = clamp(0.76 + 0.24 * Math.min(1, tierPuff * 1.25) - (v < 0.08 ? 0.12 * (1 - v / 0.08) : 0), 0, 1);

  return {
    x: shiftX + Math.cos(theta) * rx,
    y,
    z: shiftZ + Math.sin(theta) * rz,
    ao,
  };
}

function evalLv1Surface(theta: number, v: number): SurfaceSample {
  const epsU = 0.005;
  const epsV = 0.004;
  const p = evalLv1BodyRaw(theta, v);
  const pu = evalLv1BodyRaw(theta - epsU, v);
  const pv = evalLv1BodyRaw(theta, Math.min(0.998, v + epsV));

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

function createLv1BodyGeometry(): THREE.BufferGeometry {
  const segU = 68;
  const segV = 56;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cBase = new THREE.Color('#fff5ef');
  const cPearl = new THREE.Color('#fffaf6');
  const cCrease = new THREE.Color('#f0d4d2');
  const cSoftPink = new THREE.Color('#ffe3ea');
  const cCoral = new THREE.Color('#ffadc0');
  const tmp = new THREE.Color();

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const s = evalLv1BodyRaw(theta, v);

      if (v < 0.42) {
        tmp.copy(cBase).lerp(cPearl, v / 0.42);
      } else if (v < 0.76) {
        tmp.copy(cPearl).lerp(cSoftPink, (v - 0.42) / 0.34);
      } else {
        tmp.copy(cSoftPink).lerp(cCoral, (v - 0.76) / 0.24);
      }

      const aoStrength = (1 - s.ao) * (1 - Math.max(0, (v - 0.74) / 0.26) * 0.55);
      tmp.lerp(cCrease, aoStrength * 0.52);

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

function createLv1FacePatchGeometry(): THREE.BufferGeometry {
  const segU = 40;
  const segV = 34;
  const thetaCenter = Math.PI / 2;
  const halfArc = 1.06; // generous wrap so huge 65%-width baby eyes pop!
  const vMin = 0.09;
  const vMax = 0.62;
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
      const s = evalLv1Surface(theta, v);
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
 * Springy curved plump pastel strawberry-milk-pink top swirl tip (attached to `tipGroup` so it wiggles!).
 */
function createCoralTipGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.02, 0),
    new THREE.Vector3(-0.016, 0.082, -0.01),
    new THREE.Vector3(-0.072, 0.162, -0.015),
    new THREE.Vector3(-0.122, 0.194, -0.01),
  ]);
  const segs = 24;
  const radSegs = 18;
  const frames = curve.computeFrenetFrames(segs, false);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const cBase = new THREE.Color('#ffb8c9');
  const cMid = new THREE.Color('#ffa2b9');
  const cTip = new THREE.Color('#ff90ac');
  const col = new THREE.Color();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const pt = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    // Plump soft-mochi profile that rounds smoothly into a cute droplet tip
    const baseProfile = 0.148 * Math.pow(Math.max(0, 1 - t * 0.88), 0.58);
    const domeFactor = t > 0.8 ? Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.8) / 0.2, 2))) : 1;
    const radius = Math.max(0.004, baseProfile * domeFactor);

    if (t < 0.5) col.copy(cBase).lerp(cMid, t * 2);
    else col.copy(cMid).lerp(cTip, (t - 0.5) * 2);

    for (let j = 0; j <= radSegs; j++) {
      const a = (j / radSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      positions.push(
        pt.x + (N.x * ca + B.x * sa) * radius,
        pt.y + (N.y * ca + B.y * sa) * radius,
        pt.z + (N.z * ca + B.z * sa) * radius
      );
      colors.push(col.r, col.g, col.b);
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
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds Lv.1 萌芽小便便 (~42% height of Lv.5, ~1.04 units tall).
 * Adorable plump 3-tier creamy pearl-white swirl with coral-pink springy tip, NO arms/legs,
 * huge sparkling emerald baby eyes, and full 3-axis jelly Squash & Stretch support!
 */
export function buildPoopLv1Rig(shared: SharedStageMaterials): StageCharacterRig {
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

  // Main 3-tier plump creamy pearl-white -> pastel strawberry-milk-pink mochi vinyl body
  const bodyGeo = createLv1BodyGeometry();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.28,
    metalness: 0.02,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
    sheen: 0.35,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(0xffd6e7),
    envMapIntensity: 1.15,
  });
  addStylizedMesh(headGroup, bodyGeo, bodyMat, shared, 0.012, false);

  // Subtle rounded base cushion seal so bottom never looks hollow if tilted/rolling
  const baseCapMat = new THREE.MeshPhysicalMaterial({
    color: 0xfff0e9,
    roughness: 0.30,
    metalness: 0.02,
    clearcoat: 0.65,
    clearcoatRoughness: 0.22,
    sheen: 0.30,
    sheenRoughness: 0.48,
    sheenColor: new THREE.Color(0xffd6e7),
    envMapIntensity: 1.1,
  });
  const baseCap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.03, 28), baseCapMat);
  baseCap.position.y = 0.015;
  headGroup.add(baseCap);

  // Springy plump strawberry-pink top swirl tip (independent pivot for radar/antenna wiggle!)
  const tipGroup = new THREE.Group();
  tipGroup.position.set(-0.055, 0.81, -0.02);
  headGroup.add(tipGroup);

  const tipGeo = createCoralTipGeometry();
  const tipMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.24,
    metalness: 0.02,
    clearcoat: 0.78,
    clearcoatRoughness: 0.16,
    sheen: 0.38,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color(0xffd6e7),
    envMapIntensity: 1.18,
  });
  addStylizedMesh(tipGroup, tipGeo, tipMat, shared, 0.010, false);

  // Cute 360° back swirl detail: twin tiny pearl glossy ridges + baby coral dew-heart nub on back
  const backRidgeMat = new THREE.MeshPhysicalMaterial({
    color: 0xffe3ea,
    roughness: 0.26,
    metalness: 0.02,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
    sheen: 0.35,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(0xffd6e7),
    envMapIntensity: 1.15,
  });
  const backDimple = addStylizedMesh(
    headGroup,
    new THREE.SphereGeometry(0.055, 14, 12),
    backRidgeMat,
    shared,
    0.006,
    false
  );
  backDimple.scale.set(1.25, 0.85, 0.7);
  backDimple.position.set(0.02, 0.28, -0.45);

  // Cute rain-leaf / mini sprout prop hidden unless `lv1_rain_leaf` is playing!
  const rainLeafGroup = new THREE.Group();
  rainLeafGroup.position.set(0.04, 0.94, 0.02);
  rainLeafGroup.visible = false;
  headGroup.add(rainLeafGroup);

  const leafMat = new THREE.MeshPhysicalMaterial({
    color: 0x3ee69a,
    roughness: 0.32,
    metalness: 0.02,
    clearcoat: 0.58,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.05,
  });
  const leafStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.26, 10), leafMat);
  leafStem.position.y = 0.08;
  rainLeafGroup.add(leafStem);
  const leafCap = addStylizedMesh(
    rainLeafGroup,
    new THREE.SphereGeometry(0.42, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.44),
    leafMat,
    shared,
    0.01,
    false
  );
  leafCap.position.y = -0.11;
  leafCap.scale.set(1.12, 0.65, 1.05);

  // Conformal 1024x1024 baby face patch
  const { canvas: faceCanvas, ctx: faceCtx, tex: faceTex } = createStageFaceCanvas(
    shared.maxAnisotropy
  );
  const faceGeo = createLv1FacePatchGeometry();
  const faceMat = new THREE.MeshBasicMaterial({
    map: faceTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  headGroup.add(faceMesh);

  // Cute 3D forehead bandage + comic smoke puffs (toggled by sandboxFault)
  const bandageSurf = evalLv1Surface(Math.PI / 2 - 0.14, 0.59);
  const bandageRig = createForeheadBandageAndSmoke(
    shared,
    new THREE.Vector3(
      bandageSurf.x + bandageSurf.nx * 0.024,
      bandageSurf.y + bandageSurf.ny * 0.024,
      bandageSurf.z + bandageSurf.nz * 0.024
    ),
    0.9
  );
  bandageRig.group.rotation.set(-0.22, 0.14, -0.08);
  headGroup.add(bandageRig.group);

  let rainLeafWeight = 0;

  return {
    stageLevel: 1,
    height: 1.04,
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
    tipGroup,
    bandageGroup: bandageRig.group,
    updateExtras: (ctx) => {
      // Springy coral-pink top tip responds to pose tipWiggle, spin velocity & speech!
      const speechBob = ctx.speakingActive ? Math.sin(ctx.t * 11) * ctx.mouthOpen * 0.14 : 0;
      const idleSway = Math.sin(ctx.t * 2.6) * 0.08;
      tipGroup.rotation.z = clamp(
        idleSway + ctx.tipWiggle * 0.42 - ctx.rotVel * 0.045 + speechBob,
        -0.75,
        0.75
      );
      tipGroup.rotation.x = clamp(
        Math.cos(ctx.t * 2.1) * 0.06 - ctx.vertVel * 0.08 + Math.abs(ctx.tipWiggle) * 0.14,
        -0.55,
        0.55
      );

      // Cute mini green rain-leaf umbrella during `lv1_rain_leaf`
      const kLeaf = 1 - Math.exp(-9 * ctx.dt);
      rainLeafWeight = lerp(rainLeafWeight, ctx.actionId === 'lv1_rain_leaf' ? 1 : 0, kLeaf);
      rainLeafGroup.visible = rainLeafWeight > 0.03;
      if (rainLeafGroup.visible) {
        const s = Math.max(0.001, smoothstep(0, 1, rainLeafWeight));
        rainLeafGroup.scale.setScalar(s);
        rainLeafGroup.rotation.z = Math.sin(ctx.t * 2.8) * 0.09;
      }

      updateBandageSmoke(bandageRig, ctx.t, ctx.sandboxFault);
    },
    dispose: () => {
      faceTex.dispose();
      disposeObjectTree(root);
    },
  };
}
