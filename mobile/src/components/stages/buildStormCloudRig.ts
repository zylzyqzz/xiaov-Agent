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
 * Evaluates the main front puffy cloud lobe where the dynamic face sits cleanly.
 */
function evalCloudMainLobe(
  theta: number,
  v: number,
  rxBase: number,
  ryBase: number,
  rzBase: number
): { x: number; y: number; z: number } {
  const phi = (v - 0.5) * Math.PI;
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);

  // Soft pillowy cloud fullness
  const puffBelt = 1 + Math.exp(-Math.pow((v - 0.45) / 0.28, 2)) * 0.08;
  const frontFactor = Math.max(0, Math.sin(theta));
  const faceFlatten = 1 - frontFactor * Math.exp(-Math.pow((v - 0.48) / 0.26, 2)) * 0.095;

  return {
    x: Math.cos(theta) * cosP * rxBase * puffBelt,
    y: sinP * ryBase,
    z: Math.sin(theta) * cosP * rzBase * puffBelt * faceFlatten,
  };
}

function evalCloudMainSurface(
  theta: number,
  v: number,
  rxBase: number,
  ryBase: number,
  rzBase: number
): SurfaceSample {
  const epsU = 0.005;
  const epsV = 0.004;
  const p = evalCloudMainLobe(theta, v, rxBase, ryBase, rzBase);
  const pu = evalCloudMainLobe(theta - epsU, v, rxBase, ryBase, rzBase);
  const pv = evalCloudMainLobe(theta, Math.min(0.996, v + epsV), rxBase, ryBase, rzBase);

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

function createCloudMainGeometry(
  rxBase: number,
  ryBase: number,
  rzBase: number
): THREE.BufferGeometry {
  const segU = 48;
  const segV = 36;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = 0.015 + (iv / segV) * 0.97;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const p = evalCloudMainLobe(theta, v, rxBase, ryBase, rzBase);
      positions.push(p.x, p.y, p.z);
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
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCloudFacePatchGeometry(
  rxBase: number,
  ryBase: number,
  rzBase: number
): THREE.BufferGeometry {
  const segU = 34;
  const segV = 28;
  const thetaCenter = Math.PI / 2;
  const halfArc = 0.92;
  const vMin = 0.17;
  const vMax = 0.78;
  const normalOffset = 0.0062;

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
      const s = evalCloudMainSurface(theta, v, rxBase, ryBase, rzBase);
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
 * Stylized designer-toy 3D beveled golden-electric lightning bolt geometry!
 */
function createLightningBoltGeometry(scale = 1): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.03 * scale, 0.24 * scale);
  s.lineTo(-0.095 * scale, 0.02 * scale);
  s.lineTo(-0.005 * scale, 0.02 * scale);
  s.lineTo(-0.065 * scale, -0.22 * scale);
  s.lineTo(0.115 * scale, 0.045 * scale);
  s.lineTo(0.022 * scale, 0.045 * scale);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.055 * scale,
    bevelEnabled: true,
    bevelThickness: 0.018 * scale,
    bevelSize: 0.014 * scale,
    bevelSegments: 3,
  });
  geo.center();
  return geo;
}

/**
 * Builds the volumetric designer-toy 3D 「暴躁小雷云」 across Lv.1 -> Lv.5.
 * Evolves from pearlescent lavender-white baby cloud cluster -> electric storm-indigo
 * thunder sovereign with floating cloud-puff mittens, lightning crest/tail, thunder cape & electric crown!
 */
export function buildStormCloudRig(
  stageLevel: EvolutionStageLevel,
  shared: SharedStageMaterials,
  _holoTex?: THREE.CanvasTexture
): StageCharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const pelvisBaseY =
    stageLevel === 1 ? 0.14 : stageLevel === 2 ? 0.22 : stageLevel === 3 ? 0.34 : stageLevel === 4 ? 0.44 : 0.52;
  const totalHeight =
    stageLevel === 1 ? 1.06 : stageLevel === 2 ? 1.38 : stageLevel === 3 ? 1.70 : stageLevel === 4 ? 2.04 : 2.38;
  const cloudScale =
    stageLevel === 1 ? 0.86 : stageLevel === 2 ? 1.0 : stageLevel === 3 ? 1.12 : stageLevel === 4 ? 1.24 : 1.36;

  // --- Pearlescent Lavender-White -> Electric Storm-Indigo Velvet + Glossy Rim Materials ---
  // Front face lobe remains luminous pearlescent lavender-white so face expressions pop crisply at every stage!
  const faceCloudColor =
    stageLevel === 1
      ? 0xfaf5ff
      : stageLevel === 2
        ? 0xf3ecff
        : stageLevel === 3
          ? 0xebe4ff
          : stageLevel === 4
            ? 0xe4dfff
            : 0xded9ff;

  const outerCloudColor =
    stageLevel === 1
      ? 0xf0e6ff
      : stageLevel === 2
        ? 0xd6c7ff
        : stageLevel === 3
          ? 0x8e7ce0
          : stageLevel === 4
            ? 0x4c409c
            : 0x2d266b;

  const underCloudColor =
    stageLevel === 1
      ? 0xe2d2ff
      : stageLevel === 2
        ? 0xb59ef5
        : stageLevel === 3
          ? 0x6755ba
          : stageLevel === 4
            ? 0x322970
            : 0x1d184d;

  const sheenHex =
    stageLevel <= 2 ? 0xe9d5ff : stageLevel === 3 ? 0xa5b4fc : stageLevel === 4 ? 0x67e8f9 : 0x7c8aff;

  const faceCloudMat = new THREE.MeshPhysicalMaterial({
    color: faceCloudColor,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.54,
    clearcoatRoughness: 0.22,
    sheen: 0.78,
    sheenRoughness: 0.36,
    sheenColor: new THREE.Color(sheenHex),
    envMapIntensity: 1.2,
  });

  const outerCloudMat = new THREE.MeshPhysicalMaterial({
    color: outerCloudColor,
    roughness: 0.38,
    metalness: stageLevel >= 4 ? 0.08 : 0.02,
    clearcoat: 0.52,
    clearcoatRoughness: 0.24,
    sheen: 0.85,
    sheenRoughness: 0.34,
    sheenColor: new THREE.Color(sheenHex),
    envMapIntensity: 1.24,
  });

  const underCloudMat = new THREE.MeshPhysicalMaterial({
    color: underCloudColor,
    roughness: 0.42,
    metalness: stageLevel >= 4 ? 0.12 : 0.03,
    clearcoat: 0.44,
    clearcoatRoughness: 0.28,
    sheen: 0.72,
    sheenRoughness: 0.4,
    sheenColor: new THREE.Color(0x5ef6ff),
    envMapIntensity: 1.18,
  });

  const boltGoldMat = new THREE.MeshPhysicalMaterial({
    color: 0xffe652,
    emissive: 0xffae00,
    emissiveIntensity: 1.35,
    roughness: 0.16,
    metalness: 0.32,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.35,
  });

  const electricCyanMat = new THREE.MeshPhysicalMaterial({
    color: 0x70f8ff,
    emissive: 0x26e6ff,
    emissiveIntensity: 1.45,
    roughness: 0.14,
    metalness: 0.15,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.3,
  });

  const capeIndigoMat = new THREE.MeshPhysicalMaterial({
    color: 0x2c246b,
    roughness: 0.42,
    metalness: 0.18,
    clearcoat: 0.45,
    sheen: 0.65,
    sheenColor: new THREE.Color(0xa855f7),
    envMapIntensity: 1.2,
  });

  // --- Core Hierarchy ---
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, pelvisBaseY, 0);
  bodyPivot.add(pelvisGroup);

  const spineGroup = new THREE.Group();
  spineGroup.position.set(0, 0, 0);
  pelvisGroup.add(spineGroup);

  // Subtle internal hover wrapper so the storm cloud gently levitates above the pedestal!
  const hoverGroup = new THREE.Group();
  spineGroup.add(hoverGroup);

  // --- Lower Billowing Storm-Base Cloud Skirt (attached to hoverGroup) ---
  const lowerPuffSpecs: Array<[number, number, number, number, number, number]> = [
    [-0.24, 0.22, -0.04, 0.24, 0.20, 0.22],
    [0.24, 0.22, -0.04, 0.24, 0.20, 0.22],
    [0, 0.18, -0.14, 0.26, 0.21, 0.24],
    [-0.14, 0.19, 0.12, 0.21, 0.18, 0.19],
    [0.14, 0.19, 0.12, 0.21, 0.18, 0.19],
  ];
  const baseSphereGeo = new THREE.SphereGeometry(1, 22, 16);
  for (const [px, py, pz, sx, sy, sz] of lowerPuffSpecs) {
    const puff = addStylizedMesh(
      hoverGroup,
      baseSphereGeo,
      underCloudMat,
      shared,
      0.011,
      stageLevel >= 4
    );
    puff.position.set(px * cloudScale, py * cloudScale, pz * cloudScale);
    puff.scale.set(sx * cloudScale, sy * cloudScale, sz * cloudScale);
  }

  // --- Neck & Volumetric Cloud Head Cluster (supports living head gaze tracking!) ---
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0.36 * cloudScale, 0);
  hoverGroup.add(neckGroup);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.14 * cloudScale, 0);
  neckGroup.add(headGroup);

  const mainRx = 0.42 * cloudScale;
  const mainRy = 0.34 * cloudScale;
  const mainRz = 0.36 * cloudScale;

  // Main front cloud lobe (holds dynamic conformal face patch!)
  const mainCloudGeo = createCloudMainGeometry(mainRx, mainRy, mainRz);
  addStylizedMesh(headGroup, mainCloudGeo, faceCloudMat, shared, 0.012, false);

  // Volumetric surrounding designer-toy cloud puffs (360° sculptural silhouette!)
  const clusterPuffs: Array<{
    pos: [number, number, number];
    rad: [number, number, number];
    mat: THREE.Material;
  }> = [
    // Fluffy side cheek billows
    { pos: [-0.36, -0.02, -0.03], rad: [0.27, 0.24, 0.25], mat: outerCloudMat },
    { pos: [0.36, -0.02, -0.03], rad: [0.27, 0.24, 0.25], mat: outerCloudMat },
    // Crown top puffs
    { pos: [-0.21, 0.27, -0.04], rad: [0.25, 0.23, 0.23], mat: outerCloudMat },
    { pos: [0.21, 0.27, -0.04], rad: [0.25, 0.23, 0.23], mat: outerCloudMat },
    { pos: [0, 0.33, -0.08], rad: [0.28, 0.24, 0.25], mat: outerCloudMat },
    // Rear plump cloud pillows for awesome 360° drag-inspect back view!
    { pos: [-0.18, 0.06, -0.28], rad: [0.26, 0.25, 0.24], mat: underCloudMat },
    { pos: [0.18, 0.06, -0.28], rad: [0.26, 0.25, 0.24], mat: underCloudMat },
    { pos: [0, -0.06, -0.32], rad: [0.25, 0.22, 0.24], mat: outerCloudMat },
  ];

  // Extra grand thunderhead shoulder billows on Lv.4–5!
  if (stageLevel >= 4) {
    clusterPuffs.push(
      { pos: [-0.46, 0.14, -0.10], rad: [0.22, 0.20, 0.21], mat: underCloudMat },
      { pos: [0.46, 0.14, -0.10], rad: [0.22, 0.20, 0.21], mat: underCloudMat }
    );
  }

  const puffMeshes: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  for (let i = 0; i < clusterPuffs.length; i++) {
    const spec = clusterPuffs[i];
    const m = addStylizedMesh(
      headGroup,
      baseSphereGeo,
      spec.mat,
      shared,
      0.011,
      stageLevel >= 4
    );
    const bx = spec.pos[0] * cloudScale;
    const by = spec.pos[1] * cloudScale;
    const bz = spec.pos[2] * cloudScale;
    m.position.set(bx, by, bz);
    m.scale.set(spec.rad[0] * cloudScale, spec.rad[1] * cloudScale, spec.rad[2] * cloudScale);
    puffMeshes.push({ mesh: m, baseX: bx, baseY: by, baseZ: bz, phase: i * 0.85 });
  }

  // Dynamic Conformal 512x512 Face Patch centered cleanly on front cloud lobe
  const { canvas: faceCanvas, ctx: faceCtx, tex: faceTex } = createStageFaceCanvas(
    shared.maxAnisotropy
  );
  const faceGeo = createCloudFacePatchGeometry(mainRx, mainRy, mainRz);
  const faceMat = new THREE.MeshBasicMaterial({
    map: faceTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  headGroup.add(faceMesh);

  // --- Floating Stylized Golden-Electric 3D Lightning Bolt Crest & Tail ---
  const boltCrestGroup = new THREE.Group();
  const crestBaseY = (stageLevel === 5 ? 0.78 : 0.68) * cloudScale;
  boltCrestGroup.position.set(0.02, crestBaseY, 0.04);
  headGroup.add(boltCrestGroup);

  const crestBoltScale = lerp(0.85, 1.32, (stageLevel - 1) / 4);
  const mainBoltMesh = addStylizedMesh(
    boltCrestGroup,
    createLightningBoltGeometry(crestBoltScale),
    boltGoldMat,
    shared,
    0.009,
    false
  );
  mainBoltMesh.rotation.z = -0.14;

  // Floating glowing cyan energy halo ring behind lightning crest (Lv.2+)
  let crestHalo: THREE.Mesh | undefined;
  if (stageLevel >= 2) {
    crestHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.16 * crestBoltScale, 0.014, 10, 28),
      electricCyanMat
    );
    crestHalo.position.set(0, 0.02, -0.04);
    boltCrestGroup.add(crestHalo);
  }

  // Trailing stylized golden-electric lightning tail bolt peeking from lower back cloud!
  const boltTailGroup = new THREE.Group();
  boltTailGroup.position.set(0, 0.12 * cloudScale, -0.34 * cloudScale);
  hoverGroup.add(boltTailGroup);

  const tailBolt = addStylizedMesh(
    boltTailGroup,
    createLightningBoltGeometry(lerp(0.55, 0.92, (stageLevel - 1) / 4)),
    boltGoldMat,
    shared,
    0.008,
    false
  );
  tailBolt.rotation.set(0.52, Math.PI * 0.5, 0.35);
  tailBolt.position.set(0, -0.06, -0.12);

  // --- Cute Floating Cloud-Puff Mittens (Lv.3+) ---
  let arms: { left: ArticulatedArmRig; right: ArticulatedArmRig } | undefined;
  let magnifierGroup: THREE.Group | undefined;
  const mittenWristRings: THREE.Mesh[] = [];

  if (stageLevel >= 3) {
    const makeCloudMitten = (side: -1 | 1): ArticulatedArmRig => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * (0.56 * cloudScale), 0.44 * cloudScale, 0.08);

      const elbow = new THREE.Group();
      elbow.position.set(side * 0.08, -0.12 * cloudScale, 0.05);
      shoulder.add(elbow);

      // Cute floating glowing spark-ring cuff between cloud body and floating mitten!
      const sparkRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.068 * cloudScale, 0.013, 8, 22),
        stageLevel >= 4 ? boltGoldMat : electricCyanMat
      );
      sparkRing.rotation.x = Math.PI / 2;
      sparkRing.position.set(0, -0.02, 0);
      elbow.add(sparkRing);
      mittenWristRings.push(sparkRing);

      const hand = new THREE.Group();
      hand.position.set(0, -0.10 * cloudScale, 0.04);
      elbow.add(hand);

      // Plump soft cloud-puff mitten + tiny thumb puff!
      const mittenMain = addStylizedMesh(
        hand,
        new THREE.SphereGeometry(0.115 * cloudScale, 18, 14),
        faceCloudMat,
        shared,
        0.009,
        false
      );
      mittenMain.scale.set(1.05, 0.94, 0.86);

      const thumbPuff = addStylizedMesh(
        hand,
        new THREE.SphereGeometry(0.055 * cloudScale, 12, 10),
        faceCloudMat,
        shared,
        0.007,
        false
      );
      thumbPuff.position.set(-side * 0.082 * cloudScale, 0.03 * cloudScale, 0.045 * cloudScale);

      return { shoulder, elbow, hand };
    };

    arms = {
      left: makeCloudMitten(-1),
      right: makeCloudMitten(1),
    };
    hoverGroup.add(arms.left.shoulder, arms.right.shoulder);

    magnifierGroup = createMagnifierProp(0.92);
    magnifierGroup.position.set(0.02, -0.06, 0.11);
    magnifierGroup.rotation.x = 0.35;
    arms.right.hand.add(magnifierGroup);
  }

  // --- Tiny Thunder Cape + Electric Crown + Orbiting Spark Shards (Lv.4–5) ---
  const capeRibbons: VolumetricScarfRibbon[] = [];
  if (stageLevel >= 4) {
    const capeAnchor = new THREE.Group();
    capeAnchor.position.set(0, 0.42 * cloudScale, -0.34 * cloudScale);
    capeAnchor.rotation.y = Math.PI * 0.5;
    hoverGroup.add(capeAnchor);

    // Sculpted storm-indigo collar band tying the mini thunder cape
    const capeCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.28 * cloudScale, 0.032, 10, 28, Math.PI * 1.15),
      boltGoldMat
    );
    capeCollar.rotation.x = Math.PI / 2;
    capeCollar.rotation.z = Math.PI * 0.92;
    capeCollar.position.set(0, 0.36 * cloudScale, -0.06);
    hoverGroup.add(capeCollar);

    const capeMain = createVolumetricScarfRibbon(
      capeIndigoMat,
      shared.outlineGarmentMat,
      stageLevel === 5 ? 0.78 : 0.62,
      stageLevel === 5 ? 0.24 : 0.19,
      0.026,
      0.02,
      0,
      0
    );
    const capeGoldTrimL = createVolumetricScarfRibbon(
      boltGoldMat,
      shared.outlineGarmentMat,
      stageLevel === 5 ? 0.72 : 0.56,
      0.044,
      0.016,
      0.08,
      -0.08,
      0.6
    );
    const capeGoldTrimR = createVolumetricScarfRibbon(
      boltGoldMat,
      shared.outlineGarmentMat,
      stageLevel === 5 ? 0.72 : 0.56,
      0.044,
      0.016,
      -0.06,
      0.08,
      1.8
    );
    capeAnchor.add(capeMain.group, capeGoldTrimL.group, capeGoldTrimR.group);
    capeRibbons.push(capeMain, capeGoldTrimL, capeGoldTrimR);
  }

  // Electric Crown (Lv.4 mini thunder diadem -> Lv.5 full floating Golden Electric Crown!)
  let crownGroup: THREE.Group | undefined;
  if (stageLevel >= 4) {
    crownGroup = new THREE.Group();
    crownGroup.position.set(0, 0.56 * cloudScale, 0.04);
    headGroup.add(crownGroup);

    const crownR = stageLevel === 5 ? 0.22 * cloudScale : 0.16 * cloudScale;
    const crownBand = addStylizedMesh(
      crownGroup,
      new THREE.TorusGeometry(crownR, 0.024, 10, 30),
      boltGoldMat,
      shared,
      0.007,
      false
    );
    crownBand.rotation.x = Math.PI / 2;

    const spikeCount = stageLevel === 5 ? 5 : 3;
    for (let i = 0; i < spikeCount; i++) {
      const a = ((i / spikeCount) - 0.5) * Math.PI * (stageLevel === 5 ? 2 : 1.0) + Math.PI / 2;
      const isCenter = stageLevel === 5 ? i === 0 : i === 1;
      const spikeH = isCenter ? 0.16 * cloudScale : 0.11 * cloudScale;
      const spike = addStylizedMesh(
        crownGroup,
        new THREE.ConeGeometry(0.036 * cloudScale, spikeH, 4),
        boltGoldMat,
        shared,
        0.006,
        false
      );
      spike.position.set(Math.cos(a) * crownR, spikeH * 0.45, Math.sin(a) * crownR);
      spike.rotation.y = -a;
    }

    // Glowing electric cyan storm gem set in crown front
    const crownGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.045 * cloudScale, 0),
      electricCyanMat
    );
    crownGem.scale.set(0.9, 1.3, 0.7);
    crownGem.position.set(0, 0.04 * cloudScale, crownR + 0.02);
    crownGroup.add(crownGem);
  }

  // Orbiting Electric Spark Motes underneath/around storm cloud (Lv.2+)
  const sparkMotes: Array<{ mesh: THREE.Mesh; angle: number; radius: number; yOff: number; spd: number }> = [];
  const moteCount = stageLevel === 1 ? 0 : stageLevel === 2 ? 2 : stageLevel === 3 ? 3 : stageLevel === 4 ? 4 : 6;
  const moteGeo = new THREE.OctahedronGeometry(0.042, 0);
  for (let i = 0; i < moteCount; i++) {
    const m = new THREE.Mesh(moteGeo, i % 2 === 0 ? boltGoldMat : electricCyanMat);
    hoverGroup.add(m);
    sparkMotes.push({
      mesh: m,
      angle: (i / Math.max(1, moteCount)) * Math.PI * 2,
      radius: (0.48 + (i % 2) * 0.12) * cloudScale,
      yOff: (0.14 + (i % 3) * 0.16) * cloudScale,
      spd: 1.5 + (i % 3) * 0.55,
    });
  }

  // Forehead Bandage & Comic Smoke (wired to sandboxFault)
  const bandageSurf = evalCloudMainSurface(Math.PI / 2 - 0.15, 0.78, mainRx, mainRy, mainRz);
  const bandageRig = createForeheadBandageAndSmoke(
    shared,
    new THREE.Vector3(
      bandageSurf.x + bandageSurf.nx * 0.026,
      bandageSurf.y + bandageSurf.ny * 0.026,
      bandageSurf.z + bandageSurf.nz * 0.026
    ),
    0.88
  );
  bandageRig.group.rotation.set(-0.22, 0.12, -0.08);
  headGroup.add(bandageRig.group);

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
    ahoge: boltCrestGroup,
    tipGroup: boltCrestGroup,
    bandageGroup: bandageRig.group,
    magnifierGroup,
    updateExtras: (ctx) => {
      const excited =
        (ctx.speakingActive ? 0.55 + ctx.mouthOpen * 0.85 : 0) +
        (ctx.expression === 'happy' || ctx.expression === 'tsundere' || ctx.expression === 'proud' ? 0.45 : 0) +
        ctx.pokeFlash * 0.9;

      // 1. Magical Cloud Levitation Hover Bob
      const hoverY = Math.sin(ctx.t * 2.5) * 0.048 + Math.sin(ctx.t * 5.2) * 0.012 * Math.min(1, excited);
      hoverGroup.position.y = hoverY;

      // 2. Subtle Organic Breathing Billow of Cloud Lobes
      for (let i = 0; i < puffMeshes.length; i++) {
        const pm = puffMeshes[i];
        pm.mesh.position.y = pm.baseY + Math.sin(ctx.t * 3.1 + pm.phase) * 0.014;
      }

      // 3. Floating Golden-Electric Lightning Bolt Crest & Tail Bob + Surge Glow!
      const boltBob = Math.sin(ctx.t * 4.2) * 0.036 + (ctx.speakingActive ? ctx.mouthOpen * 0.05 : 0);
      boltCrestGroup.position.y = crestBaseY + boltBob;
      boltCrestGroup.rotation.z = clamp(
        Math.sin(ctx.t * 3.0) * 0.1 + ctx.ahogeTilt * 0.45 + ctx.tipWiggle * 0.32 - ctx.rotVel * 0.04,
        -0.65,
        0.65
      );
      boltCrestGroup.rotation.y = Math.sin(ctx.t * 1.9) * 0.22;
      const boltScalePulse = 1 + Math.min(0.28, excited * 0.16);
      boltCrestGroup.scale.setScalar(boltScalePulse);

      if (crestHalo) {
        crestHalo.rotation.z = ctx.t * (1.8 + excited * 2.4);
        crestHalo.scale.setScalar(0.95 + Math.sin(ctx.t * 5.5) * 0.08 + Math.min(0.2, excited * 0.12));
      }

      // Lightning brightness surges when speaking, excited, or poked!
      boltGoldMat.emissiveIntensity =
        1.15 + Math.sin(ctx.t * 6.5) * 0.25 + excited * 1.35;
      electricCyanMat.emissiveIntensity =
        1.2 + Math.cos(ctx.t * 5.8) * 0.22 + excited * 1.1;

      // Trailing lightning tail wag
      boltTailGroup.rotation.y = clamp(
        Math.sin(ctx.t * (3.2 + excited * 2.2)) * (0.24 + excited * 0.12) - ctx.rotVel * 0.06,
        -0.75,
        0.75
      );
      boltTailGroup.rotation.x = clamp(-ctx.vertVel * 0.07, -0.35, 0.35);

      // 4. Floating Cloud-Puff Mitten Wrist Spark Rings
      for (let i = 0; i < mittenWristRings.length; i++) {
        mittenWristRings[i].rotation.z = ctx.t * (i === 0 ? 3.2 : -3.2);
      }

      // 5. Electric Crown Float (Lv.4–5)
      if (crownGroup) {
        crownGroup.position.y = 0.56 * cloudScale + Math.sin(ctx.t * 3.4 + 0.8) * 0.025;
        crownGroup.rotation.y = Math.sin(ctx.t * 1.4) * 0.14;
      }

      // 6. Tiny Thunder Cape Billowing Physics (Lv.4–5)
      if (capeRibbons.length > 0) {
        const windEnergy = clamp(0.55 + ctx.scarfWindBoost * 0.9 + excited * 0.45, 0.4, 1.8);
        for (const rib of capeRibbons) {
          updateVolumetricScarfRibbon(rib, ctx.t, 4.6 + windEnergy * 1.5, windEnergy, ctx.rotVel, ctx.vertVel);
        }
      }

      // 7. Orbiting Electric Spark Motes
      const moteSpdMul = 1 + excited * 1.4;
      for (let i = 0; i < sparkMotes.length; i++) {
        const sm = sparkMotes[i];
        const a = sm.angle + ctx.t * sm.spd * moteSpdMul;
        sm.mesh.position.set(
          Math.cos(a) * sm.radius,
          sm.yOff + Math.sin(ctx.t * 4.5 + i * 1.3) * 0.065,
          Math.sin(a) * sm.radius
        );
        sm.mesh.rotation.set(ctx.t * 3.8, ctx.t * 5.2 + i, 0);
        sm.mesh.scale.setScalar(0.72 + Math.sin(ctx.t * 7 + i) * 0.25 + Math.min(0.45, excited * 0.25));
      }

      // 8. Right-Hand Magnifier Prop (Lv.3+)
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
