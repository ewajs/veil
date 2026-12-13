import * as THREE from 'three/webgpu';
import type { ClothHandle, GpuWorld } from '../src';

/** The parts of three's WebGPU backend the binding reaches into (not in three's public types). */
interface Backend {
  readonly device: GPUDevice;
  get(attribute: THREE.BufferAttribute): { buffer?: GPUBuffer };
  createAttribute(attribute: THREE.BufferAttribute): void;
}

/** The GPU device three renders with (Veil must simulate on the same one). */
export function rendererDevice(renderer: THREE.WebGPURenderer): GPUDevice {
  const device = (renderer.backend as unknown as Partial<Backend>).device;
  if (!device) throw new Error('[demo] the renderer is not running on WebGPU');
  return device;
}

/**
 * Keeps a three.js mesh in step with a Veil cloth, entirely on the GPU: every frame it copies the
 * world's packed positions and normals into the mesh's own vertex buffers with `copyBufferToBuffer`.
 * This is the same path Cloth's NeDO binding takes, and the one an adapter for Cloth will take.
 *
 * It relies on three's WebGPU backend internals (`backend.get(attribute).buffer`), pinned by
 * three's version in package.json.
 */
export class ClothBinding {
  /** The mesh to add to the scene. */
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  readonly #renderer: THREE.WebGPURenderer;
  readonly #world: GpuWorld;
  readonly #cloth: ClothHandle;
  readonly #position: THREE.BufferAttribute;
  readonly #normal: THREE.BufferAttribute;

  constructor(
    renderer: THREE.WebGPURenderer,
    world: GpuWorld,
    cloth: ClothHandle,
    rest: { positions: Float32Array; triangles: Uint32Array; uvs?: Float32Array },
    material: THREE.Material,
  ) {
    this.#renderer = renderer;
    this.#world = world;
    this.#cloth = cloth;
    const geometry = new THREE.BufferGeometry();
    this.#position = new THREE.BufferAttribute(Float32Array.from(rest.positions), 3);
    this.#normal = new THREE.BufferAttribute(new Float32Array(rest.positions.length), 3);
    geometry.setAttribute('position', this.#position);
    geometry.setAttribute('normal', this.#normal);
    if (rest.uvs?.length === (2 * rest.positions.length) / 3) {
      geometry.setAttribute('uv', new THREE.BufferAttribute(rest.uvs, 2));
    }
    geometry.setIndex(new THREE.BufferAttribute(rest.triangles, 1));
    geometry.computeVertexNormals();
    this.mesh = new THREE.Mesh(geometry, material);
    // The CPU never sees the simulated positions, so three can't compute bounds to cull with.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  /** Copies the cloth's latest output into the mesh. Call after `world.step`, before rendering. */
  sync(): void {
    const backend = this.#renderer.backend as unknown as Backend;
    const target = (attribute: THREE.BufferAttribute) => {
      let buffer = backend.get(attribute).buffer;
      if (!buffer) {
        backend.createAttribute(attribute);
        buffer = backend.get(attribute).buffer;
      }
      return buffer;
    };
    const positions = target(this.#position);
    const normals = target(this.#normal);
    if (!positions || !normals) return;
    const out = this.#world.output(this.#cloth);
    const size = 12 * out.vertexCount;
    const encoder = backend.device.createCommandEncoder({ label: 'demo.sync' });
    encoder.copyBufferToBuffer(out.positions, out.byteOffset, positions, 0, size);
    encoder.copyBufferToBuffer(out.normals, out.byteOffset, normals, 0, size);
    backend.device.queue.submit([encoder.finish()]);
  }

  /** Frees the mesh's geometry (the material is the caller's). */
  dispose(): void {
    this.mesh.geometry.dispose();
  }
}
