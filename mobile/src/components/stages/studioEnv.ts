import * as THREE from 'three';

/**
 * Generates a lightweight procedural tabletop studio HDRI environment map
 * using Three.js PMREMGenerator in <2ms on startup (zero external HDR downloads,
 * zero per-frame GPU overhead).
 *
 * Studio light-tent layout:
 * - Overhead warm-white softbox panel (+ hotspot core for crisp vinyl speculars)
 * - Warm left key softbox panel
 * - Cool electric-cyan right rim strip
 * - Subtle coral-rose rear-left rim & floor bounce card
 */
export function createStudioEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#131726');

  const disposables: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material }> = [];

  const addPanel = (
    pos: [number, number, number],
    size: [number, number],
    color: THREE.Color,
    orient: 'lookCenter' | 'faceDown' | 'faceUp' = 'lookCenter'
  ) => {
    const geo = new THREE.PlaneGeometry(size[0], size[1]);
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    if (orient === 'faceDown') {
      mesh.rotation.x = Math.PI / 2;
    } else if (orient === 'faceUp') {
      mesh.rotation.x = -Math.PI / 2;
    } else {
      mesh.lookAt(0, 0.75, 0);
    }
    envScene.add(mesh);
    disposables.push({ geo, mat });
  };

  // 1. Overhead studio softbox panel + inner bright hotspot for designer-toy clearcoat gleam
  addPanel([0, 6.4, 0.8], [11.0, 9.2], new THREE.Color(2.45, 2.38, 2.30), 'faceDown');
  addPanel([0, 6.1, 1.1], [5.4, 4.4], new THREE.Color(3.35, 3.22, 3.08), 'faceDown');

  // 2. Warm left key softbox panel (gentle peach-cream studio fill on curved vinyl cheeks)
  addPanel([-5.8, 2.6, 4.2], [5.4, 6.8], new THREE.Color(2.35, 2.02, 1.82), 'lookCenter');

  // 3. Soft front-right studio fill card for balanced ceramic luster
  addPanel([5.4, 2.8, 4.6], [4.6, 5.8], new THREE.Color(1.55, 1.58, 1.72), 'lookCenter');

  // 4. Cool cyan right rim strip (crisp collectible-showcase edge highlight)
  addPanel([5.8, 2.2, -2.2], [2.4, 7.2], new THREE.Color(0.45, 2.15, 2.60), 'lookCenter');

  // 5. Subtle warm coral rear-left rim accent (complements Moss dual-neon stage mood)
  addPanel([-5.6, 1.8, -3.0], [3.6, 5.6], new THREE.Color(2.05, 0.68, 0.84), 'lookCenter');

  // 6. Subtle coral floor bounce card (soft warm bounce into mochi/vinyl undersides)
  addPanel([0, -4.2, 1.2], [11.5, 11.5], new THREE.Color(0.76, 0.46, 0.52), 'faceUp');

  const rt = pmrem.fromScene(envScene, 0.036);
  const envTex = rt.texture;

  // Clean up temporary studio scene geometry, materials & PMREMGenerator immediately
  for (const item of disposables) {
    item.geo.dispose();
    item.mat.dispose();
  }
  pmrem.dispose();

  // Ensure calling envTex.dispose() cleanly releases the backing WebGLRenderTarget too
  const origDispose = envTex.dispose.bind(envTex);
  let rtDisposed = false;
  envTex.dispose = () => {
    if (rtDisposed) {
      origDispose();
      return;
    }
    rtDisposed = true;
    envTex.dispose = origDispose;
    rt.dispose();
  };

  return envTex;
}
