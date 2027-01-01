/**
 * The CPU twins of the WGSL kernels in `src/gpu/shaders/`. Each function here does, over every item
 * in a loop, what its shader does in one GPU thread per item, in the same order of passes, so the CPU
 * reference and the GPU agree up to floating-point rounding. Keep each pair in step.
 */
import { NO_ANCHOR } from '../model/attachments';
import type { MergedConstraints, WorldLayout } from '../model/layout';
import { collideVertex } from '../sim/colliders';
import { applySelfPush, SELF_PUSH_SLOTS } from '../sim/selfCollision';
import { sleepShare } from '../sim/sleep';
import { pressVertex } from '../sim/untangle';
import { dihedralAngle } from '../sim/bend';
import { stretchConstraint, StretchKind } from '../sim/stretch';
import { windAt } from '../sim/wind';
import { AIR_DENSITY, type Vec3 } from '../types';
import { GRAB_PATCH_TIME, HELD_SHARE } from '../model/grabPatch';
import type { SubstepGrab } from '../world/WorldCore';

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
  /** Mean wind velocity, m/s. */
  readonly wind: Vec3;
  /** Wind gustiness, 0 to 1. */
  readonly gustiness: number;
  /** Fraction of the frame at the start of the substep (colliders move through the frame). */
  readonly fraction0: number;
  /** Fraction of the frame at its end. */
  readonly fraction: number;
  /** The grabbed vertex and its target for this substep, or null. */
  readonly grab: SubstepGrab | null;
  /** Packed colliders (see `packColliders`). */
  readonly colliders: Float32Array;
  /** Number of colliders in {@link SubstepParams.colliders}. */
  readonly colliderCount: number;
}

const air: [number, number, number] = [0, 0, 0];

/**
 * Aerodynamics (`aero.wgsl`), one triangle at a time: the force moving air puts on it, written to
 * `force` (`[fx, fy, fz, 0]` per triangle, newtons). With `u` the air's velocity relative to the
 * triangle (the wind at its center minus the triangle's mean velocity), `U = |u|`, `û = u / U`, `A`
 * its area and `n` its unit normal turned to face downwind (so either side catches the wind), and
 * `c = n · û`:
 *
 *   drag = ½ ρ A U² c · C_drag · û                (along the flow)
 *   lift = ½ ρ A U² c · C_lift · (n − c û)        (across the flow, magnitude ∝ c·sin)
 *
 * After Keckeisen et al. 2004. Each triangle is pushed on its own: nothing shelters the triangles
 * behind it, except that air striking a triangle's back (for a garment, its inside) is scaled by the
 * cloth's `innerWind`.
 */
export function aeroForces(
  state: CpuState,
  layout: WorldLayout,
  p: SubstepParams,
  force: Float32Array,
): void {
  const { pos, vel } = state;
  const { triangles, clothParams } = layout;
  for (let t = 0; t < layout.triangleCount; t++) {
    const a = 4 * triangles[4 * t];
    const b = 4 * triangles[4 * t + 1];
    const c = 4 * triangles[4 * t + 2];
    const cloth = triangles[4 * t + 3];
    const cx = (pos[a] + pos[b] + pos[c]) / 3;
    const cy = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3;
    const cz = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
    windAt(p.wind, p.gustiness, cx, cy, cz, p.time, air);
    const ux = air[0] - (vel[a] + vel[b] + vel[c]) / 3;
    const uy = air[1] - (vel[a + 1] + vel[b + 1] + vel[c + 1]) / 3;
    const uz = air[2] - (vel[a + 2] + vel[b + 2] + vel[c + 2]) / 3;
    const e1x = pos[b] - pos[a];
    const e1y = pos[b + 1] - pos[a + 1];
    const e1z = pos[b + 2] - pos[a + 2];
    const e2x = pos[c] - pos[a];
    const e2y = pos[c + 1] - pos[a + 1];
    const e2z = pos[c + 2] - pos[a + 2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const doubleArea = Math.hypot(nx, ny, nz);
    const speed = Math.hypot(ux, uy, uz);
    force[4 * t] = force[4 * t + 1] = force[4 * t + 2] = force[4 * t + 3] = 0;
    if (!(doubleArea > 0) || !(speed > 1e-9)) continue;
    nx /= doubleArea;
    ny /= doubleArea;
    nz /= doubleArea;
    const hx = ux / speed;
    const hy = uy / speed;
    const hz = uz / speed;
    let cos = nx * hx + ny * hy + nz * hz;
    // Air flowing against the normal strikes the front; along it, the back, which catches only the
    // cloth's inner share (a closed garment's inside is sheltered).
    let share = 1;
    if (cos < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
      cos = -cos;
    } else {
      share = clothParams[4 * cloth + 2];
    }
    const k = 0.5 * AIR_DENSITY * (doubleArea / 2) * speed * speed * cos * share;
    const drag = k * clothParams[4 * cloth];
    const lift = k * clothParams[4 * cloth + 1];
    force[4 * t] = drag * hx + lift * (nx - cos * hx);
    force[4 * t + 1] = drag * hy + lift * (ny - cos * hy);
    force[4 * t + 2] = drag * hz + lift * (nz - cos * hz);
  }
}

/**
 * Predict (`predict.wgsl`): remember where each vertex was, add gravity and its share of the air
 * forces (from {@link aeroForces}) to its velocity, and move it freely for one substep. Constraints
 * correct these guesses afterwards. Pinned vertices (inverse mass 0) stay put; the grabbed vertex
 * (also inverse mass 0) jumps to its target.
 */
export function predict(
  state: CpuState,
  layout: WorldLayout,
  force: Float32Array,
  p: SubstepParams,
): void {
  const { pos, prev, vel } = state;
  const { vertexTriangleStart, vertexTriangles } = layout;
  const n = pos.length / 4;
  for (let i = 0; i < n; i++) {
    const o = 4 * i;
    prev[o] = pos[o];
    prev[o + 1] = pos[o + 1];
    prev[o + 2] = pos[o + 2];
    if (p.grab && i === p.grab.vertex) {
      [pos[o], pos[o + 1], pos[o + 2]] = p.grab.target;
      continue;
    }
    const w = pos[o + 3];
    if (w <= 0) continue;
    // Each triangle's air force is shared equally by its three corners.
    let fx = 0;
    let fy = 0;
    let fz = 0;
    for (let k = vertexTriangleStart[i]; k < vertexTriangleStart[i + 1]; k++) {
      const t = vertexTriangles[k];
      fx += force[4 * t];
      fy += force[4 * t + 1];
      fz += force[4 * t + 2];
    }
    const s = w / 3;
    vel[o] += p.dt * (p.gravity[0] + s * fx);
    vel[o + 1] += p.dt * (p.gravity[1] + s * fy);
    vel[o + 2] += p.dt * (p.gravity[2] + s * fz);
    pos[o] += p.dt * vel[o];
    pos[o + 1] += p.dt * vel[o + 1];
    pos[o + 2] += p.dt * vel[o + 2];
  }
}

/**
 * Grab patch (`grabPatch.wgsl`), after {@link predict}: pulls each vertex of a soft grab's patch
 * towards the grabbed vertex's target plus the offset it had from the grabbed vertex when grabbed,
 * `1 − exp(−dt · falloff / GRAB_PATCH_TIME)` of the way. On the substep that captures, the offsets
 * are taken first, from the positions at the substep's start (`prev`). Pinned vertices stay put.
 *
 * @param offsets The patch's offsets, `[x, y, z, 0]` per patch vertex, kept between substeps.
 */
export function pullGrabPatch(
  state: CpuState,
  grab: SubstepGrab,
  dt: number,
  offsets: Float32Array,
): void {
  const { pos, prev } = state;
  const patch = grab.patch;
  if (!patch) return;
  const c = 4 * grab.vertex;
  for (let k = 0; k < patch.vertices.length; k++) {
    const o = 4 * patch.vertices[k];
    if (grab.capture) {
      for (let a = 0; a < 3; a++) offsets[4 * k + a] = prev[o + a] - prev[c + a];
    }
    if (pos[o + 3] <= 0) continue;
    const share = 1 - Math.exp((-dt * patch.falloff[k]) / GRAB_PATCH_TIME);
    for (let a = 0; a < 3; a++) {
      const goal = grab.target[a] + offsets[4 * k + a];
      pos[o + a] += (goal - pos[o + a]) * share;
    }
  }
}

/**
 * Velocities (`velocities.wgsl`): each vertex's new velocity is how far it actually moved this
 * substep, after the constraints, divided by the substep's duration (zero for pinned vertices, which
 * don't move; the grabbed vertex's is its target's, so it flies on when let go).
 */
export function updateVelocities(
  state: CpuState,
  vertexParams: Float32Array,
  p: SubstepParams,
): void {
  const { pos, prev, vel } = state;
  const n = pos.length / 4;
  for (let i = 0; i < n; i++) {
    const o = 4 * i;
    // Plain damping, implicit so it can never overshoot: v ← v / (1 + damping · h).
    const keep = 1 / (p.dt * (1 + vertexParams[o] * p.dt));
    vel[o] = (pos[o] - prev[o]) * keep;
    vel[o + 1] = (pos[o + 1] - prev[o + 1]) * keep;
    vel[o + 2] = (pos[o + 2] - prev[o + 2]) * keep;
  }
}

/**
 * One XPBD constraint projection (Macklin et al. 2016, with their damping term), shared by every
 * constraint kind. With one iteration per substep the Lagrange multiplier starts at zero, so:
 *
 *   Δλ = (−C − γ ∇C·(x − x_prev)) / ((1 + γ) Σ wᵢ|∇Cᵢ|² + α̃),   xᵢ += wᵢ ∇Cᵢ Δλ
 *
 * with α̃ = compliance / h² and γ = internalDamping / h. With `lambda`, the constraint's multiplier
 * λ accumulated over this substep's earlier passes enters too (`−α̃λ` in the numerator, as XPBD has
 * it for several iterations) and is updated; without, λ is 0, as for a single pass.
 *
 * @param verts World vertex index of each of the `n` vertices.
 * @param grad Gradient of C, three floats per vertex.
 * @param lambda Multipliers of the constraint set, or null for a single pass.
 * @param li This constraint's index in `lambda`.
 */
function project(
  state: CpuState,
  verts: ArrayLike<number>,
  n: number,
  grad: ArrayLike<number>,
  C: number,
  compliance: number,
  internalDamping: number,
  h: number,
  lambda: Float32Array | null = null,
  li = 0,
): void {
  const { pos, prev } = state;
  const alpha = compliance / (h * h);
  const gamma = internalDamping / h;
  let weighted = 0;
  let drift = 0;
  for (let k = 0; k < n; k++) {
    const o = 4 * verts[k];
    const w = pos[o + 3];
    const gx = grad[3 * k];
    const gy = grad[3 * k + 1];
    const gz = grad[3 * k + 2];
    weighted += w * (gx * gx + gy * gy + gz * gz);
    drift +=
      gx * (pos[o] - prev[o]) + gy * (pos[o + 1] - prev[o + 1]) + gz * (pos[o + 2] - prev[o + 2]);
  }
  const denom = (1 + gamma) * weighted + alpha;
  if (!(denom > 1e-20)) return;
  const l = lambda ? lambda[li] : 0;
  const dl = (-C - alpha * l - gamma * drift) / denom;
  if (lambda) lambda[li] = l + dl;
  for (let k = 0; k < n; k++) {
    const o = 4 * verts[k];
    const s = pos[o + 3] * dl;
    pos[o] += s * grad[3 * k];
    pos[o + 1] += s * grad[3 * k + 1];
    pos[o + 2] += s * grad[3 * k + 2];
  }
}

const stretchGrad = new Float64Array(9);
const stretchVerts = new Uint32Array(3);

/**
 * Stretch (`stretch.wgsl`), constraints `start .. end` (one color): for each triangle, three
 * constraints in turn on its deformed warp and weft directions `fw = a·e1 + c·e2`,
 * `ff = b·e1 + d·e2` (Baraff and Witkin 1998, as XPBD constraints):
 *
 * - warp: `C = |fw| − 1`;
 * - weft: `C = |ff| − 1`;
 * - shear: `C = fw · ff`.
 */
export function solveStretch(
  state: CpuState,
  c: MergedConstraints,
  start: number,
  end: number,
  p: SubstepParams,
): void {
  for (let n = start; n < end; n++) {
    stretchVerts[0] = c.indices[4 * n];
    stretchVerts[1] = c.indices[4 * n + 1];
    stretchVerts[2] = c.indices[4 * n + 2];
    const [a, b, cc, d] = c.rest.subarray(4 * n, 4 * n + 4);
    for (const kind of [StretchKind.Warp, StretchKind.Weft, StretchKind.Shear]) {
      const C = stretchConstraint(
        state.pos,
        4,
        stretchVerts[0],
        stretchVerts[1],
        stretchVerts[2],
        a,
        b,
        cc,
        d,
        kind,
        stretchGrad,
      );
      if (Number.isNaN(C)) continue;
      const compliance = c.compliance[4 * n + kind];
      project(state, stretchVerts, 3, stretchGrad, C, compliance, c.compliance[4 * n + 3], p.dt);
    }
  }
}

const bendGrad = new Float64Array(12);
const bendVerts = new Uint32Array(4);

/**
 * Bending (`bend.wgsl`), constraints `start .. end` (one color): for each hinge, `C = θ − θ₀`, the
 * dihedral angle against its rest angle (gradient: Bridson et al. 2003; see `src/sim/bend.ts`).
 * `lambda` holds each hinge's multiplier across the substep's passes; the first pass (`first`)
 * starts it from 0.
 */
export function solveBend(
  state: CpuState,
  c: MergedConstraints,
  start: number,
  end: number,
  p: SubstepParams,
  lambda: Float32Array,
  first: boolean,
): void {
  for (let n = start; n < end; n++) {
    for (let k = 0; k < 4; k++) bendVerts[k] = c.indices[4 * n + k];
    const theta = dihedralAngle(
      state.pos,
      4,
      bendVerts[0],
      bendVerts[1],
      bendVerts[2],
      bendVerts[3],
      bendGrad,
    );
    if (first) lambda[n] = 0;
    if (Number.isNaN(theta)) continue;
    const C = theta - c.rest[4 * n];
    project(
      state,
      bendVerts,
      4,
      bendGrad,
      C,
      c.compliance[4 * n],
      c.compliance[4 * n + 1],
      p.dt,
      lambda,
      n,
    );
  }
}

/**
 * Per-vertex constraints (`collide.wgsl`), after stretch and bending, one vertex at a time:
 *
 * 0. Self-collision, when given: add the vertex's untangling move (`self.delta`, see
 *    `untangleDeltas`) and its contacts' push (`self.push`, see `applySelfPush`).
 * 1. Long-range attachment: if the vertex is farther from its anchor (its nearest pinned vertex)
 *    than their distance along the fabric at rest, pull it straight back to that distance.
 * 2. Sleep: near a hand that keeps still, it goes only a small share of its way (see `sleepShare`);
 *    the vertices the hand holds go all of it.
 * 3. Colliders: push it out of each to its cloth's thickness, with friction (see `collideVertex`).
 * 4. With self-collision, whether it is pressed, and so doesn't untangle (see `pressVertex`).
 *
 * Each vertex writes only itself, so no coloring is needed. Last in the substep, so nothing undoes
 * the collisions.
 */
export function constrainVertices(
  state: CpuState,
  layout: WorldLayout,
  p: SubstepParams,
  self: {
    readonly delta: Float32Array;
    readonly push: Int32Array;
    readonly asleep: number;
  } | null = null,
): void {
  const { pos, prev } = state;
  const { vertexParams, vertexAnchor, restState } = layout;
  const n = pos.length / 4;
  const hand = self && self.asleep > 0 && p.grab ? p.grab.target : null;
  for (let i = 0; i < n; i++) {
    const o = 4 * i;
    if (pos[o + 3] <= 0) {
      // Picked up from the floor: no longer pressed, bit by bit.
      if (self) pressVertex(self.delta, i, false, 0);
      continue;
    }
    if (self) {
      pos[o] += self.delta[o];
      pos[o + 1] += self.delta[o + 1];
      pos[o + 2] += self.delta[o + 2];
      applySelfPush(pos, prev, self.push, i);
    }
    const anchor = vertexAnchor[i];
    if (anchor !== NO_ANCHOR) {
      const a = 4 * anchor;
      const dx = pos[o] - pos[a];
      const dy = pos[o + 1] - pos[a + 1];
      const dz = pos[o + 2] - pos[a + 2];
      const d = Math.hypot(dx, dy, dz);
      const max = vertexParams[o + 3];
      if (d > max) {
        // A vertex a soft grab holds (made heavier, see `grab`) gives way in proportion.
        const share = Math.min(1, pos[o + 3] / restState[o + 3]);
        const k = max / d;
        pos[o] += (pos[a] + dx * k - pos[o]) * share;
        pos[o + 1] += (pos[a + 1] + dy * k - pos[o + 1]) * share;
        pos[o + 2] += (pos[a + 2] + dz * k - pos[o + 2]) * share;
      }
    }
    // Held by a grab: heavier than at rest.
    const held = pos[o + 3] < HELD_SHARE * restState[o + 3];
    if (self && hand && !held) {
      const d = Math.hypot(pos[o] - hand[0], pos[o + 1] - hand[1], pos[o + 2] - hand[2]);
      const share = sleepShare(self.asleep, d);
      for (let k = o; k < o + 3; k++) pos[k] = prev[k] + (pos[k] - prev[k]) * share;
    }
    const lies = collideVertex(
      pos,
      prev,
      o,
      p.colliders,
      p.colliderCount,
      vertexParams[o + 1],
      vertexParams[o + 2],
      p.fraction0,
      p.fraction,
    );
    if (self) {
      const passed = SELF_PUSH_SLOTS * i + 9;
      pressVertex(self.delta, i, lies, self.push[passed]);
      self.push[passed] = 0;
    }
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
