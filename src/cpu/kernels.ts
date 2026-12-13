/**
 * The CPU twins of the WGSL kernels in `src/gpu/shaders/`. Each function here does, over every item
 * in a loop, what its shader does in one GPU thread per item, in the same order of passes, so the CPU
 * reference and the GPU agree up to floating-point rounding. Keep each pair in step.
 */
import type { Vec3 } from '../types';

/** The simulation state of every vertex of a world, four floats per vertex. */
export interface CpuState {
  /** `[x, y, z, invMass]` per vertex: current positions, meters. */
  readonly pos: Float32Array;
  /** `[x, y, z, 0]` per vertex: positions at the start of the substep. */
  readonly prev: Float32Array;
  /** `[vx, vy, vz, 0]` per vertex, m/s. */
  readonly vel: Float32Array;
}

/** What every pass of one substep needs to know. */
export interface SubstepParams {
  /** Substep duration, seconds. */
  readonly dt: number;
  /** Gravity, m/s². */
  readonly gravity: Vec3;
  /** Simulated time at the start of the substep, seconds. */
  readonly time: number;
}

/**
 * Predict (`predict.wgsl`): remember where each vertex was, add gravity to its velocity and move it
 * freely for one substep. Constraints correct these guesses afterwards. Pinned vertices (inverse
 * mass 0) stay put.
 */
export function predict(state: CpuState, p: SubstepParams): void {
  const { pos, prev, vel } = state;
  const n = pos.length / 4;
  for (let i = 0; i < n; i++) {
    const o = 4 * i;
    prev[o] = pos[o];
    prev[o + 1] = pos[o + 1];
    prev[o + 2] = pos[o + 2];
    if (pos[o + 3] <= 0) continue;
    vel[o] += p.dt * p.gravity[0];
    vel[o + 1] += p.dt * p.gravity[1];
    vel[o + 2] += p.dt * p.gravity[2];
    pos[o] += p.dt * vel[o];
    pos[o + 1] += p.dt * vel[o + 1];
    pos[o + 2] += p.dt * vel[o + 2];
  }
}

/**
 * Velocities (`velocities.wgsl`): each vertex's new velocity is how far it actually moved this
 * substep, after the constraints, divided by the substep's duration. Pinned vertices keep zero.
 */
export function updateVelocities(state: CpuState, p: SubstepParams): void {
  const { pos, prev, vel } = state;
  const n = pos.length / 4;
  const inv = 1 / p.dt;
  for (let i = 0; i < n; i++) {
    const o = 4 * i;
    if (pos[o + 3] <= 0) {
      vel[o] = vel[o + 1] = vel[o + 2] = 0;
      continue;
    }
    vel[o] = (pos[o] - prev[o]) * inv;
    vel[o + 1] = (pos[o + 1] - prev[o + 1]) * inv;
    vel[o + 2] = (pos[o + 2] - prev[o + 2]) * inv;
  }
}

/**
 * Vertex normals (`output.wgsl`): each vertex's normal is the sum of its triangles' normals weighted
 * by their area (the raw cross product), normalized. Returns `[nx, ny, nz]` per vertex.
 *
 * @param triangles `[i, j, k, cloth]` per triangle (see `WorldLayout.triangles`).
 */
export function vertexNormals(
  pos: Float32Array,
  triangles: Uint32Array,
  vertexTriangleStart: Uint32Array,
  vertexTriangles: Uint32Array,
): Float32Array {
  const n = pos.length / 4;
  const out = new Float32Array(3 * n);
  for (let v = 0; v < n; v++) {
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let k = vertexTriangleStart[v]; k < vertexTriangleStart[v + 1]; k++) {
      const t = vertexTriangles[k];
      const a = 4 * triangles[4 * t];
      const b = 4 * triangles[4 * t + 1];
      const c = 4 * triangles[4 * t + 2];
      const e1x = pos[b] - pos[a];
      const e1y = pos[b + 1] - pos[a + 1];
      const e1z = pos[b + 2] - pos[a + 2];
      const e2x = pos[c] - pos[a];
      const e2y = pos[c + 1] - pos[a + 1];
      const e2z = pos[c + 2] - pos[a + 2];
      sx += e1y * e2z - e1z * e2y;
      sy += e1z * e2x - e1x * e2z;
      sz += e1x * e2y - e1y * e2x;
    }
    const len = Math.hypot(sx, sy, sz);
    if (len > 0) {
      out[3 * v] = sx / len;
      out[3 * v + 1] = sy / len;
      out[3 * v + 2] = sz / len;
    }
  }
  return out;
}
