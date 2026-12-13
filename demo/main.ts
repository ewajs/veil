import GUI from 'lil-gui';
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  createWorld,
  DEFAULT_MATERIAL,
  setDebug,
  type ClothHandle,
  type GpuWorld,
  type Material,
} from '../src';
import { ClothBinding, rendererDevice } from './binding';
import { SCENES, sceneFromUrl, windSpec, type DemoScene, type SceneId } from './scenes';

/** Diagnostics overlay refresh period, milliseconds. */
const DEBUG_REFRESH_MS = 500;
/** Fabric color in the demo. */
const FABRIC_COLOR = 0xc8536b;

/**
 * The fabric controls, in the units people think in: stiffnesses (N/m, N·m) rather than the
 * compliances the solver takes, and the bending stiffness as a power of ten.
 */
interface FabricUi {
  /** Areal density, g/m². */
  density: number;
  /** Warp and weft stiffness, N/m. */
  stretch: number;
  /** Shear stiffness, N/m. */
  shear: number;
  /** log₁₀ of the bending stiffness in N·m. */
  bendingLog: number;
  /** Velocity damping, 1/s. */
  damping: number;
  /** Grain angle, degrees (45 = bias cut). */
  grain: number;
}

const DEFAULT_FABRIC: FabricUi = {
  density: DEFAULT_MATERIAL.density * 1000,
  stretch: 1 / DEFAULT_MATERIAL.warpCompliance,
  shear: 1 / DEFAULT_MATERIAL.shearCompliance,
  bendingLog: Math.log10(1 / DEFAULT_MATERIAL.bendCompliance),
  damping: DEFAULT_MATERIAL.damping,
  grain: 0,
};

/** The solver's material for the panel's fabric. */
function material(f: FabricUi): Material {
  return {
    density: f.density / 1000,
    warpCompliance: 1 / f.stretch,
    weftCompliance: 1 / f.stretch,
    shearCompliance: 1 / f.shear,
    bendCompliance: 1 / 10 ** f.bendingLog,
    damping: f.damping,
    grainAngle: (f.grain * Math.PI) / 180,
  };
}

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
  const fabricUi = { ...DEFAULT_FABRIC };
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
    const cloth = world.addCloth({ ...s.cloth, material: material(fabricUi) });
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
  const wind = { ...SCENES[ui.scene]().wind };
  const applyWind = () => world.setWind(windSpec(wind));
  load(ui.scene);
  applyWind();
  ui.reset = () => current && world.reset(current.cloth);
  const gui = new GUI({ title: 'Veil' });
  const windFolder = gui.addFolder('Wind');
  gui
    .add(ui, 'scene', Object.fromEntries(Object.values(SCENES).map((f) => [f().label, f().id])))
    .name('Scene')
    .onChange((id: SceneId) => {
      load(id);
      Object.assign(wind, SCENES[id]().wind);
      windFolder.controllers.forEach((c) => c.updateDisplay());
      applyWind();
    });
  gui.add(ui, 'paused').name('Pause');
  gui.add(ui, 'reset').name('Reset');
  windFolder.add(wind, 'speed', 0, 12, 0.1).name('Speed (m/s)').onChange(applyWind);
  windFolder.add(wind, 'direction', -180, 180, 1).name('Direction (°)').onChange(applyWind);
  windFolder.add(wind, 'gustiness', 0, 1, 0.01).name('Gustiness').onChange(applyWind);
  // Changing the fabric rebuilds the cloth (the solver's constraint data depends on it).
  const reload = () => current && load(current.scene.id);
  const fabricFolder = gui.addFolder('Fabric (restarts the cloth)');
  fabricFolder.add(fabricUi, 'density', 30, 400, 1).name('Density (g/m²)').onFinishChange(reload);
  fabricFolder
    .add(fabricUi, 'stretch', 100, 20000, 10)
    .name('Stretch (N/m)')
    .onFinishChange(reload);
  fabricFolder.add(fabricUi, 'shear', 1, 2000, 1).name('Shear (N/m)').onFinishChange(reload);
  fabricFolder
    .add(fabricUi, 'bendingLog', -7, -3, 0.1)
    .name('Bending (log₁₀ N·m)')
    .onFinishChange(reload);
  fabricFolder.add(fabricUi, 'damping', 0, 3, 0.05).name('Damping (1/s)').onFinishChange(reload);
  fabricFolder.add(fabricUi, 'grain', 0, 90, 1).name('Grain angle (°)').onFinishChange(reload);
  fabricFolder
    .add(
      {
        defaults: () => {
          Object.assign(fabricUi, DEFAULT_FABRIC);
          fabricFolder.controllers.forEach((c) => c.updateDisplay());
          reload();
        },
      },
      'defaults',
    )
    .name('Defaults');
  fabricFolder.close();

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
