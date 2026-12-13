import GUI from 'lil-gui';
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createWorld, setDebug, type ClothHandle, type GpuWorld } from '../src';
import { ClothBinding, rendererDevice } from './binding';
import { SCENES, sceneFromUrl, type DemoScene, type SceneId } from './scenes';

/** Diagnostics overlay refresh period, milliseconds. */
const DEBUG_REFRESH_MS = 500;
/** Fabric color in the demo. */
const FABRIC_COLOR = 0xc8536b;

const search = new URLSearchParams(location.search);
const debug = search.has('debug');
setDebug(debug);

const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;
const overlay = document.querySelector<HTMLPreElement>('#debug')!;

/** What the e2e tests read under `?debug`. */
interface DebugApi {
  scene: SceneId;
  frames: number;
  fps: number;
  world: GpuWorld;
  cloth: ClothHandle;
}
declare global {
  interface Window {
    veil?: DebugApi;
  }
}

async function main(): Promise<void> {
  if (!('gpu' in navigator)) throw new Error('This browser has no WebGPU.');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
  await renderer.init();
  if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
    throw new Error('WebGPU is not available here (three.js fell back to WebGL).');
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;

  const world = await createWorld({ device: rendererDevice(renderer) });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15171c);
  const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.05, 50);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;

  scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x302820, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(2, 4, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -2;
  sun.shadow.camera.right = sun.shadow.camera.top = 2;
  scene.add(sun);
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(4, 64),
    new THREE.MeshStandardMaterial({ color: 0x24272e, roughness: 0.95 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const fabric = new THREE.MeshStandardMaterial({
    color: FABRIC_COLOR,
    roughness: 0.6,
    side: THREE.DoubleSide,
  });
  const props = new THREE.Group();
  scene.add(props);

  interface Loaded {
    scene: DemoScene;
    cloth: ClothHandle;
    binding: ClothBinding;
  }
  let current = null as Loaded | null;
  const load = (id: SceneId) => {
    if (current) {
      world.removeCloth(current.cloth);
      scene.remove(current.binding.mesh);
      current.binding.dispose();
    }
    props.clear();
    const s = SCENES[id]();
    const cloth = world.addCloth(s.cloth);
    const binding = new ClothBinding(renderer, world, cloth, s.cloth, fabric);
    scene.add(binding.mesh);
    for (const sphere of s.spheres) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(sphere.radius, 48, 32),
        new THREE.MeshStandardMaterial({ color: 0xb9b4aa, roughness: 0.5 }),
      );
      mesh.position.set(...sphere.center);
      mesh.castShadow = mesh.receiveShadow = true;
      props.add(mesh);
    }
    camera.position.set(...s.camera.position);
    controls.target.set(...s.camera.target);
    current = { scene: s, cloth, binding };
    const url = new URL(location.href);
    url.searchParams.set('scene', id);
    history.replaceState(null, '', url);
    if (window.veil) {
      window.veil.scene = id;
      window.veil.cloth = cloth;
    }
  };

  const ui = { scene: sceneFromUrl(location.search), paused: false, reset: () => {} };
  load(ui.scene);
  ui.reset = () => current && world.reset(current.cloth);
  const gui = new GUI({ title: 'Veil' });
  gui
    .add(ui, 'scene', Object.fromEntries(Object.values(SCENES).map((f) => [f().label, f().id])))
    .name('Scene')
    .onChange((id: SceneId) => load(id));
  gui.add(ui, 'paused').name('Pause');
  gui.add(ui, 'reset').name('Reset');

  if (debug && current) {
    window.veil = { scene: ui.scene, frames: 0, fps: 0, world, cloth: current.cloth };
    overlay.hidden = false;
  }

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  let last = performance.now();
  let windowStart = last;
  let windowFrames = 0;
  void renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    if (!ui.paused) world.step(dt);
    current?.binding.sync();
    controls.update();
    renderer.render(scene, camera);

    windowFrames++;
    if (now - windowStart >= DEBUG_REFRESH_MS) {
      const fps = (1000 * windowFrames) / (now - windowStart);
      windowStart = now;
      windowFrames = 0;
      if (window.veil) {
        window.veil.fps = fps;
        const { substeps, dispatches, encodeMs } = world.stats;
        const r = current?.scene.cloth;
        overlay.textContent = [
          `fps         ${fps.toFixed(0)}`,
          `encode      ${encodeMs.toFixed(2)} ms`,
          `substeps    ${substeps}`,
          `dispatches  ${dispatches}`,
          `vertices    ${r ? r.positions.length / 3 : 0}`,
          `triangles   ${r ? r.triangles.length / 3 : 0}`,
        ].join('\n');
      }
    }
    if (window.veil) window.veil.frames++;
  });
}

main().catch((err: unknown) => {
  status.textContent = err instanceof Error ? err.message : String(err);
  console.error('[demo]', err);
});
