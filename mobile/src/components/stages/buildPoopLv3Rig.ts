import * as THREE from 'three';
import {
  addStylizedMesh,
  clamp,
  createForeheadBandageAndSmoke,
  createMagnifierProp,
  createSculptedHairLockGeometry,
  createStageFaceCanvas,
  createVolumetricScarfRibbon,
  disposeObjectTree,
  smoothstep,
  updateBandageSmoke,
  updateVolumetricScarfRibbon,
  type ArticulatedArmRig,
  type ArticulatedLegRig,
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
 * Plump bouncy swirl body for Lv.3 长手脚便便, elevated on stubby articulated legs + mini sneakers!
 * Total standing height ~1.66 units (~68% of Lv.5).
 */
function evalLv3SwirlRaw(theta: number, v: number): { x: number; y: number; z: number; ao: number } {
  const height = 1.24;
  const y = -0.08 + v * height;

  let r = 0;
  let ao = 1.0;

  if (v < 0.48) {
    const t = v / 0.48;
    const baseCurve = Math.pow(Math.sin(Math.min(1, t * 1.08) * Math.PI * 0.5), 0.62);
    const bellyPlump = Math.exp(-Math.pow((t - 0.46) / 0.36, 2)) * 0.12;
    const upperEase = t > 0.72 ? Math.pow((t - 0.72) / 0.28, 1.5) * 0.065 : 0;
    r = Math.max(0.015, baseCurve * 0.46 + bellyPlump - upperEase);
    ao = 0.76 + 0.24 * Math.min(1, t / 0.24);
  } else {
    const t = (v - 0.48) / 0.52;
    const baseTaper = Math.pow(Math.max(0.01, 1 - t), 0.85) * 0.51;
    const tiltShift = Math.cos(theta - 0.55) * 0.22 * (1 - t * 0.48);
    const phase = t * Math.PI * 2.95 + tiltShift;
    const puff = Math.pow(Math.abs(Math.sin(phase)), 0.72);
    const tierAmp = 0.092 * (1 - t * 0.46);
    r = Math.max(0.012, baseTaper + (puff - 0.22) * tierAmp);
    ao = 0.72 + 0.28 * Math.min(1, puff * 1.28);
  }

  const swirlMask = smoothstep(0.38, 0.52, v);
  const helixWave = Math.sin(theta + v * 11.4);
  const helix = 1 + 0.036 * swirlMask * helixWave * (1 - v * 0.34);

  const frontFactor = Math.max(0, Math.sin(theta));
  const faceFlatten = 1 - frontFactor * Math.exp(-Math.pow((v - 0.32) / 0.16, 2)) * 0.058;

  const tipAmt = Math.pow(Math.max(0, v - 0.56) / 0.44, 2.0);
  const shiftX = -tipAmt * 0.14 + Math.sin(tipAmt * Math.PI) * 0.048;
  const shiftZ = -tipAmt * 0.048;

  const rx = r * helix * 1.04;
  const rz = r * helix * 0.95 * faceFlatten;

  return {
    x: shiftX + Math.cos(theta) * rx,
    y,
    z: shiftZ + Math.sin(theta) * rz,
    ao: clamp(ao + swirlMask * helixWave * 0.035, 0, 1),
  };
}

function evalLv3Surface(theta: number, v: number): SurfaceSample {
  const epsU = 0.005;
  const epsV = 0.004;
  const p = evalLv3SwirlRaw(theta, v);
  const pu = evalLv3SwirlRaw(theta - epsU, v);
  const pv = evalLv3SwirlRaw(theta, Math.min(0.998, v + epsV));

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

function createLv3SwirlGeometry(): THREE.BufferGeometry {
  const segU = 70;
  const segV = 58;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cBase = new THREE.Color('#f5e8e0');
  const cPearl = new THREE.Color('#fffaf5');
  const cCrease = new THREE.Color('#d8beb4');
  const cPeach = new THREE.Color('#fbcbb9');
  const cFlame = new THREE.Color('#f63c50');
  const tmp = new THREE.Color();

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = u * Math.PI * 2;
      const s = evalLv3SwirlRaw(theta, v);

      if (v < 0.44) {
        tmp.copy(cBase).lerp(cPearl, v / 0.44);
      } else if (v < 0.70) {
        tmp.copy(cPearl).lerp(cPeach, ((v - 0.44) / 0.26) * 0.55);
      } else {
        const k = (v - 0.70) / 0.30;
        tmp.copy(cPearl).lerp(cPeach, 0.55).lerp(cFlame, Math.pow(k, 1.12));
      }

      const aoStrength = (1 - s.ao) * (1 - Math.max(0, (v - 0.75) / 0.25) * 0.62);
      tmp.lerp(cCrease, aoStrength * 0.76);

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

function createLv3FacePatchGeometry(): THREE.BufferGeometry {
  const segU = 42;
  const segV = 34;
  const thetaCenter = Math.PI / 2;
  const halfArc = 0.94;
  const vMin = 0.13;
  const vMax = 0.54;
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
      const s = evalLv3Surface(theta, v);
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
 * Builds Lv.3 长手脚便便 (~68% height of Lv.5, ~1.66 units tall).
 * Bouncy swirl body + stubby articulated chibi arms (with cute rounded mittens) +
 * stubby legs wearing mini red-and-white round sneakers + 3D flowing 2-tail mini crimson scarf!
 */
export function buildPoopLv3Rig(shared: SharedStageMaterials): StageCharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xffe4d2,
    roughness: 0.36,
    metalness: 0.02,
    clearcoat: 0.42,
    clearcoatRoughness: 0.28,
    envMapIntensity: 1.05,
  });
  const creamLimbMat = new THREE.MeshPhysicalMaterial({
    color: 0xfff5ec,
    roughness: 0.32,
    metalness: 0.02,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.1,
  });
  const scarfMat = new THREE.MeshPhysicalMaterial({
    color: 0xe32b3e,
    roughness: 0.58,
    metalness: 0.02,
    clearcoat: 0.14,
    clearcoatRoughness: 0.46,
    sheen: 0.55,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(0xff9aa5),
    envMapIntensity: 0.95,
  });
  const shoeRedMat = new THREE.MeshPhysicalMaterial({
    color: 0xc2273c,
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.68,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.18,
  });
  const whiteSoleMat = new THREE.MeshPhysicalMaterial({
    color: 0xf9f8fa,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.52,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.1,
  });
  const darkSoleMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b1e28,
    roughness: 0.52,
    metalness: 0.12,
    clearcoat: 0.25,
    clearcoatRoughness: 0.38,
    envMapIntensity: 1.0,
  });

  // Pelvis sits at y = 0.35 so stubby sneakers stand flush at world y = 0!
  const pelvisBaseY = 0.35;
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, pelvisBaseY, 0);
  bodyPivot.add(pelvisGroup);

  // --- Stubby Articulated Legs + Mini Red-and-White Round Sneakers ---
  const makeStubbyLeg = (side: -1 | 1): ArticulatedLegRig => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.175, 0, 0.01);

    const upperLeg = addStylizedMesh(
      hip,
      new THREE.CapsuleGeometry(0.068, 0.085, 8, 16),
      creamLimbMat,
      shared,
      0.009,
      false
    );
    upperLeg.position.y = -0.075;

    const knee = new THREE.Group();
    knee.position.set(0, -0.135, 0);
    hip.add(knee);

    const shin = addStylizedMesh(
      knee,
      new THREE.CapsuleGeometry(0.058, 0.065, 8, 14),
      skinMat,
      shared,
      0.008,
      false
    );
    shin.position.y = -0.058;

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.148, 0.025);
    ankle.rotation.y = side * 0.14;
    knee.add(ankle);

    // Chunky round mini white outsole (bottom at world y = 0)
    const sole = addStylizedMesh(
      ankle,
      new THREE.CapsuleGeometry(0.095, 0.088, 8, 18),
      whiteSoleMat,
      shared,
      0.01,
      true
    );
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(1.06, 1.02, 0.54);
    sole.position.set(0, -0.024, 0.025);

    const tread = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.092, 0.084, 6, 14),
      darkSoleMat
    );
    tread.rotation.x = Math.PI / 2;
    tread.scale.set(1.02, 0.98, 0.14);
    tread.position.set(0, -0.056, 0.025);
    ankle.add(tread);

    // Cute rounded crimson sneaker upper
    const upper = addStylizedMesh(
      ankle,
      new THREE.CapsuleGeometry(0.086, 0.072, 10, 18),
      shoeRedMat,
      shared,
      0.01,
      true
    );
    upper.rotation.x = Math.PI / 2;
    upper.scale.set(1.02, 1.0, 0.96);
    upper.position.set(0, 0.028, 0.02);

    // White toe bumper & 2 mini white laces
    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.066, 12, 10), whiteSoleMat);
    toeCap.scale.set(1.12, 0.55, 0.85);
    toeCap.position.set(0, 0.005, 0.096);
    ankle.add(toeCap);

    for (let i = 0; i < 2; i++) {
      const lace = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.010, 0.054, 6, 10),
        whiteSoleMat
      );
      lace.rotation.z = Math.PI / 2;
      lace.position.set(0, 0.072 - i * 0.018, 0.044 + i * 0.026);
      ankle.add(lace);
    }

    const soleAnchor = new THREE.Object3D();
    soleAnchor.position.set(0, -0.064, 0.025);
    ankle.add(soleAnchor);

    return { hip, knee, ankle, soleAnchor };
  };

  const leftLeg = makeStubbyLeg(-1);
  const rightLeg = makeStubbyLeg(1);
  pelvisGroup.add(leftLeg.hip, rightLeg.hip);

  // --- Spine & Swirl Body ---
  const spineGroup = new THREE.Group();
  spineGroup.position.set(0, 0.04, 0);
  pelvisGroup.add(spineGroup);

  // --- Stubby Articulated Chibi Arms with Cute Rounded Mittens ---
  const makeStubbyArm = (side: -1 | 1): ArticulatedArmRig => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.44, 0.34, 0.03);

    const upperArm = addStylizedMesh(
      shoulder,
      new THREE.CapsuleGeometry(0.064, 0.11, 8, 16),
      creamLimbMat,
      shared,
      0.009,
      false
    );
    upperArm.position.y = -0.078;

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.145, 0);
    shoulder.add(elbow);

    const forearm = addStylizedMesh(
      elbow,
      new THREE.CapsuleGeometry(0.056, 0.085, 8, 14),
      creamLimbMat,
      shared,
      0.0085,
      false
    );
    forearm.position.y = -0.065;

    const hand = new THREE.Group();
    hand.position.set(0, -0.135, 0.01);
    elbow.add(hand);

    // Cute plump rounded mitten hand + tiny chibi thumb nub!
    const mitten = addStylizedMesh(
      hand,
      new THREE.SphereGeometry(0.074, 16, 14),
      skinMat,
      shared,
      0.0085,
      false
    );
    mitten.scale.set(0.96, 1.04, 0.86);

    const thumbGroup = new THREE.Group();
    thumbGroup.position.set(-side * 0.055, 0.012, 0.028);
    thumbGroup.rotation.set(0.25, 0, side * 0.55);
    addStylizedMesh(
      thumbGroup,
      new THREE.CapsuleGeometry(0.024, 0.032, 8, 12),
      skinMat,
      shared,
      0.0055,
      false
    );
    hand.add(thumbGroup);

    return { shoulder, elbow, hand, thumbGroup };
  };

  const leftArm = makeStubbyArm(-1);
  const rightArm = makeStubbyArm(1);
  spineGroup.add(leftArm.shoulder, rightArm.shoulder);

  // Attach reusable 3D magnifying glass to Lv.3 right mitten for `lv3_magnifier_search`!
  const magnifierGroup = createMagnifierProp(0.95);
  magnifierGroup.position.set(0.02, -0.04, 0.095);
  magnifierGroup.rotation.x = 0.35;
  rightArm.hand.add(magnifierGroup);

  // --- Flowing 2-Tail Mini Crimson Scarf (迷你红领巾) around lower swirl waist ---
  const scarfCollarGroup = new THREE.Group();
  scarfCollarGroup.position.set(0, 0.145, 0.01);
  spineGroup.add(scarfCollarGroup);

  const collarRing = addStylizedMesh(
    scarfCollarGroup,
    new THREE.TorusGeometry(0.455, 0.068, 14, 40),
    scarfMat,
    shared,
    0.011,
    false
  );
  collarRing.rotation.x = Math.PI / 2 + 0.08;
  collarRing.scale.set(1.04, 0.96, 0.88);

  const frontTri = addStylizedMesh(
    scarfCollarGroup,
    new THREE.ConeGeometry(0.135, 0.16, 14),
    scarfMat,
    shared,
    0.009,
    false
  );
  frontTri.rotation.x = Math.PI + 0.24;
  frontTri.scale.set(1.25, 0.92, 0.45);
  frontTri.position.set(0, -0.068, 0.425);

  const knot = addStylizedMesh(
    scarfCollarGroup,
    new THREE.SphereGeometry(0.088, 14, 12),
    scarfMat,
    shared,
    0.009,
    false
  );
  knot.position.set(0.37, 0.0, -0.14);

  const scarfTailGroup = new THREE.Group();
  scarfTailGroup.position.set(0.37, 0.0, -0.14);
  scarfCollarGroup.add(scarfTailGroup);

  const ribbon1 = createVolumetricScarfRibbon(
    scarfMat,
    shared.outlineDarkMat,
    0.58,
    0.125,
    0.028,
    0.03,
    0.0,
    0.0
  );
  const ribbon2 = createVolumetricScarfRibbon(
    scarfMat,
    shared.outlineDarkMat,
    0.48,
    0.105,
    0.024,
    -0.052,
    -0.04,
    1.35
  );
  scarfTailGroup.add(ribbon1.group, ribbon2.group);

  // --- Neck & Bouncy Swirl Head-Body ---
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0.04, 0);
  spineGroup.add(neckGroup);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0, 0);
  neckGroup.add(headGroup);

  const swirlGeo = createLv3SwirlGeometry();
  const swirlMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.03,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.1,
  });
  addStylizedMesh(headGroup, swirlGeo, swirlMat, shared, 0.017, false);

  // Cute sweeping mini bang above the eyes (foreshadowing Lv.4/Lv.5!)
  const miniBangCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.14, 0.65, 0.36),
    new THREE.Vector3(-0.04, 0.59, 0.46),
    new THREE.Vector3(-0.28, 0.56, 0.42),
    new THREE.Vector3(-0.46, 0.62, 0.26),
  ]);
  const bangMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.03,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.1,
  });
  addStylizedMesh(
    headGroup,
    createSculptedHairLockGeometry(miniBangCurve, 0.095, 0.052, 24, 14, 0.65, '#ff465c'),
    bangMat,
    shared,
    0.011,
    false
  );

  // Springy top crown tip
  const tipGroup = new THREE.Group();
  tipGroup.position.set(-0.125, 1.13, -0.045);
  headGroup.add(tipGroup);

  const tipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.01, 0),
    new THREE.Vector3(-0.04, 0.07, -0.01),
    new THREE.Vector3(-0.10, 0.14, 0.01),
  ]);
  const tipMat = new THREE.MeshPhysicalMaterial({
    color: 0xf63c50,
    roughness: 0.28,
    metalness: 0.04,
    clearcoat: 0.60,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.15,
  });
  addStylizedMesh(
    tipGroup,
    createSculptedHairLockGeometry(tipCurve, 0.078, 0.056, 18, 12, 1.0, '#ff2c46'),
    tipMat,
    shared,
    0.011,
    false
  );

  // Cute 3D button nose nub
  const noseSurf = evalLv3Surface(Math.PI / 2, 0.31);
  const noseMat = new THREE.MeshPhysicalMaterial({
    color: 0xffe4d6,
    roughness: 0.32,
    metalness: 0.02,
    clearcoat: 0.52,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.1,
  });
  const noseNub = new THREE.Mesh(new THREE.SphereGeometry(0.027, 16, 14), noseMat);
  noseNub.scale.set(1.2, 0.74, 0.92);
  noseNub.position.set(
    noseSurf.x + noseSurf.nx * 0.009,
    noseSurf.y + noseSurf.ny * 0.009,
    noseSurf.z + noseSurf.nz * 0.009
  );
  headGroup.add(noseNub);

  // Conformal 1024x1024 energetic chibi face patch
  const { canvas: faceCanvas, ctx: faceCtx, tex: faceTex } = createStageFaceCanvas(
    shared.maxAnisotropy
  );
  const faceGeo = createLv3FacePatchGeometry();
  const faceMat = new THREE.MeshBasicMaterial({
    map: faceTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  headGroup.add(new THREE.Mesh(faceGeo, faceMat));

  // Cute 3D forehead bandage + comic smoke puffs (toggled by sandboxFault)
  const bandageSurf = evalLv3Surface(Math.PI / 2 - 0.16, 0.56);
  const bandageRig = createForeheadBandageAndSmoke(
    shared,
    new THREE.Vector3(
      bandageSurf.x + bandageSurf.nx * 0.025,
      bandageSurf.y + bandageSurf.ny * 0.025,
      bandageSurf.z + bandageSurf.nz * 0.025
    ),
    0.92
  );
  bandageRig.group.rotation.set(-0.22, 0.14, -0.06);
  headGroup.add(bandageRig.group);

  return {
    stageLevel: 3,
    height: 1.66,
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
      baseY: 0.145,
    },
    tipGroup,
    bandageGroup: bandageRig.group,
    magnifierGroup,
    updateExtras: (ctx) => {
      // Dynamic mini crimson scarf ribbon whip physics
      scarfCollarGroup.position.y = 0.145 + Math.sin(ctx.t * 2.5 - 0.3) * 0.008;
      const windSpeed = 3.8 + ctx.scarfWindBoost * 4.5 + (ctx.speakingActive ? 1.8 : 0);
      const windEnergy =
        0.36 +
        ctx.scarfWindBoost * 0.78 +
        ctx.mouthOpen * 0.32 +
        Math.min(0.65, Math.abs(ctx.rotVel) * 0.2);
      updateVolumetricScarfRibbon(ribbon1, ctx.t, windSpeed, windEnergy, ctx.rotVel, ctx.vertVel);
      updateVolumetricScarfRibbon(
        ribbon2,
        ctx.t,
        windSpeed * 0.92,
        windEnergy * 0.88,
        ctx.rotVel * 0.9,
        ctx.vertVel * 0.9
      );

      // Crown tip bounce
      tipGroup.rotation.z = clamp(
        Math.sin(ctx.t * 3.1) * 0.08 + ctx.tipWiggle * 0.36 - ctx.rotVel * 0.04,
        -0.62,
        0.62
      );

      // Magnifier visibility
      const magW = ctx.magnifierWeight;
      magnifierGroup.visible = magW > 0.03;
      if (magnifierGroup.visible) {
        magnifierGroup.scale.setScalar(Math.max(0.001, smoothstep(0, 1, magW)) * 0.95);
        magnifierGroup.rotation.z = Math.sin(ctx.t * 3.4) * 0.16;
      }

      updateBandageSmoke(bandageRig, ctx.t, ctx.sandboxFault);
    },
    dispose: () => {
      faceTex.dispose();
      disposeObjectTree(root);
    },
  };
}
