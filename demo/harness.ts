/**
 * Browser test harness (`harness.html`): runs the same scene on the GPU world and the CPU reference
 * and reports how far apart they end up. The e2e tests call `window.harness`; there is no UI.
 */
import { createCpuWorld, createWorld, type WorldOptions } from '../src';
import { SCENES, type SceneId } from './scenes';

/** How far the GPU's positions are from the CPU reference's, meters. */
export interface Agreement {
  /** Largest distance of any vertex. */
  readonly maxError: number;
  /** Mean distance over the vertices. */
  readonly meanError: number;
  /** Mean height of the cloth on the CPU, meters (to tell "both still" from "both moved alike"). */
  readonly cpuMeanY: number;
  /** Mean height of the cloth on the GPU. */
  readonly gpuMeanY: number;
}

/** What `window.harness` offers the e2e tests. */
export interface Harness {
  /** Steps `scene` for `frames` frames of `frameDt` on both worlds and compares the positions. */
  compare(
    scene: SceneId,
    frames: number,
    frameDt: number,
    options?: WorldOptions,
  ): Promise<Agreement>;
}

declare global {
  interface Window {
    harness?: Harness;
  }
}

/** Fails loudly without a WebGPU adapter: the tests check the GPU path, not a fallback. */
async function device(): Promise<GPUDevice> {
  if (!('gpu' in navigator)) throw new Error('no WebGPU in this browser');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('no WebGPU adapter');
  return adapter.requestDevice();
}

function meanY(p: Float32Array): number {
  let sum = 0;
  for (let v = 0; v < p.length / 3; v++) sum += p[3 * v + 1];
  return sum / (p.length / 3);
}

window.harness = {
  async compare(id, frames, frameDt, options = {}) {
    const spec = SCENES[id]().cloth;
    const gpu = await createWorld({ ...options, device: await device() });
    const cpu = createCpuWorld(options);
    const g = gpu.addCloth(spec);
    const c = cpu.addCloth(spec);
    for (let f = 0; f < frames; f++) {
      gpu.step(frameDt);
      cpu.step(frameDt);
    }
    const a = await gpu.readPositions(g);
    const b = cpu.positions(c);
    let maxError = 0;
    let sum = 0;
    for (let v = 0; v < a.length / 3; v++) {
      const d = Math.hypot(
        a[3 * v] - b[3 * v],
        a[3 * v + 1] - b[3 * v + 1],
        a[3 * v + 2] - b[3 * v + 2],
      );
      maxError = Math.max(maxError, d);
      sum += d;
    }
    gpu.dispose();
    return { maxError, meanError: sum / (a.length / 3), cpuMeanY: meanY(b), gpuMeanY: meanY(a) };
  },
};
