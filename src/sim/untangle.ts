/**
 * Untangling: layers that have already passed through each other are pulled back apart, by
 * shortening the line where the two surfaces cut each other (intersection contour minimization,
 * Volino and Magnenat-Thalmann 2006). It needs no memory of which side was which, so it recovers
 * crossings whatever made them: a fast pull, a fold too tight for the contacts, a bad start. See
 * the guide's "Layers" chapter.
 *
 * Where an edge pierces a triangle, the piercing point is on that line, and its two neighbors on it
 * are where the edge's adjacent triangles cross the triangle's plane. The line gets shorter if the
 * point moves against `g`, the sum of the unit vectors from those neighbors to it (the line's
 * discrete curvature). Moving the edge along the triangle's normal `n` moves the point along the
 * plane; the edge should go the way of the sign of `(g · E)(n · E)`, `E` the edge, and the triangle
 * the other way. Each vertex sums its share as an edge end and as a triangle corner (a gather: no
 * two threads write one vertex).
 *
 * Some crossings can't be undone: a crease tighter than the mesh's triangles, where an edge goes
 * through a triangle one edge away from it. Pushed out, the crease folds it straight back in, and
 * the pushes keep the cloth stirring for good. So a vertex tires of those ({@link UNTANGLE_PATIENCE}):
 * once tired it leaves them alone, and the contacts hold the crease as it is. It never tires of a
 * crossing between parts farther apart along the mesh, which are layers that belong apart.
 */
import type { WorldLayout } from '../model/layout';
import { SELF_CANDIDATES } from './selfCollision';

/** How far a vertex involved in a crossing moves per substep to undo it, meters (0.6 m/s at 600 Hz). */
export const UNTANGLE_STEP = 0.001;

/**
 * How far a corner must be from a candidate's plane to count as on one side of it, meters. A
 * triangle with no corner this far on each side can't cross it in a way worth undoing: this skips
 * the neighbors in the same smooth sheet, which lie in the plane give or take rounding.
 */
export const UNTANGLE_PLANE_TOLERANCE = 1e-6;

/**
 * How long a vertex keeps pushing a crossing between neighbors (an edge and a triangle one edge
 * apart) before it gives up, seconds: its push fades to nothing over this time.
 */
export const UNTANGLE_PATIENCE = 1;

/** How long a vertex that gave up takes to be fully rested, once out of such crossings, seconds. */
export const UNTANGLE_RECOVERY = 5;

/** Below this length the contour's curvature `g` gives no direction (a straight stretch). */
export const UNTANGLE_MIN_CURVATURE = 1e-3;

/** Where segment `a–b` pierces triangle `i, j, k`, if it does. */
interface Piercing {
  /** Unit normal of the triangle. */
  readonly n: [number, number, number];
  /** The piercing point. */
  readonly p: [number, number, number];
  /** Signed distances of `a` and `b` from the triangle's plane (opposite signs). */
  readonly da: number;
  readonly db: number;
}

const at = (pos: Float32Array, v: number, c: number) => pos[4 * v + c];

/** Where segment `a–b` passes through triangle `i, j, k` (positions stride 4), or null. */
export function pierce(
  pos: Float32Array,
  a: number,
  b: number,
  i: number,
  j: number,
  k: number,
): Piercing | null {
  const e1 = [0, 1, 2].map((c) => at(pos, j, c) - at(pos, i, c));
  const e2 = [0, 1, 2].map((c) => at(pos, k, c) - at(pos, i, c));
  const nx = e1[1] * e2[2] - e1[2] * e2[1];
  const ny = e1[2] * e2[0] - e1[0] * e2[2];
  const nz = e1[0] * e2[1] - e1[1] * e2[0];
  const len = Math.hypot(nx, ny, nz);
  if (!(len > 1e-12)) return null;
  const n: [number, number, number] = [nx / len, ny / len, nz / len];
  const side = (v: number) =>
    (at(pos, v, 0) - at(pos, i, 0)) * n[0] +
    (at(pos, v, 1) - at(pos, i, 1)) * n[1] +
    (at(pos, v, 2) - at(pos, i, 2)) * n[2];
  const da = side(a);
  const db = side(b);
  if (!(da * db < 0)) return null;
  const s = da / (da - db);
  const p: [number, number, number] = [0, 1, 2].map(
    (c) => at(pos, a, c) + s * (at(pos, b, c) - at(pos, a, c)),
  ) as [number, number, number];
  // Inside the triangle: the same side of all three edges, seen along n.
  const inside = (m: number, o: number) => {
    const ex = at(pos, o, 0) - at(pos, m, 0);
    const ey = at(pos, o, 1) - at(pos, m, 1);
    const ez = at(pos, o, 2) - at(pos, m, 2);
    const px = p[0] - at(pos, m, 0);
    const py = p[1] - at(pos, m, 1);
    const pz = p[2] - at(pos, m, 2);
    return (ey * pz - ez * py) * n[0] + (ez * px - ex * pz) * n[1] + (ex * py - ey * px) * n[2];
  };
  const s1 = inside(i, j);
  const s2 = inside(j, k);
  const s3 = inside(k, i);
  const ok = (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
  return ok ? { n, p, da, db } : null;
}

/**
 * Which way edge `a–b` should move along the normal of the triangle it pierces (see the module's
 * comment): +1, −1, or 0 where the contour is straight. `g` sums, over the edge's adjacent
 * triangles, the unit vector from where each crosses the triangle's plane to the piercing point.
 */
export function untangleSign(
  pos: Float32Array,
  layout: WorldLayout,
  a: number,
  b: number,
  hit: Piercing,
): number {
  const { triangles, vertexTriangleStart, vertexTriangles } = layout;
  const { n, p, da, db } = hit;
  // A point on the plane: the piercing point itself.
  const dist = (v: number) =>
    (at(pos, v, 0) - p[0]) * n[0] + (at(pos, v, 1) - p[1]) * n[1] + (at(pos, v, 2) - p[2]) * n[2];
  let gx = 0;
  let gy = 0;
  let gz = 0;
  for (let k = vertexTriangleStart[a]; k < vertexTriangleStart[a + 1]; k++) {
    const t = vertexTriangles[k];
    const corners = [triangles[4 * t], triangles[4 * t + 1], triangles[4 * t + 2]];
    if (!corners.includes(b)) continue;
    const c = corners.find((x) => x !== a && x !== b)!;
    const dc = dist(c);
    // The plane leaves this triangle through edge a–c if c is on b's side, else through b–c.
    const [from, df] = dc * da < 0 ? [a, da] : [b, db];
    const s = df === dc ? 0 : df / (df - dc);
    const qx = at(pos, from, 0) + s * (at(pos, c, 0) - at(pos, from, 0));
    const qy = at(pos, from, 1) + s * (at(pos, c, 1) - at(pos, from, 1));
    const qz = at(pos, from, 2) + s * (at(pos, c, 2) - at(pos, from, 2));
    const len = Math.hypot(p[0] - qx, p[1] - qy, p[2] - qz);
    if (len > 1e-9) {
      gx += (p[0] - qx) / len;
      gy += (p[1] - qy) / len;
      gz += (p[2] - qz) / len;
    }
  }
  if (Math.hypot(gx, gy, gz) < UNTANGLE_MIN_CURVATURE) return 0;
  const ex = at(pos, b, 0) - at(pos, a, 0);
  const ey = at(pos, b, 1) - at(pos, a, 1);
  const ez = at(pos, b, 2) - at(pos, a, 2);
  const s = (gx * ex + gy * ey + gz * ez) * (n[0] * ex + n[1] * ey + n[2] * ez);
  return s > 0 ? 1 : s < 0 ? -1 : 0;
}

/** Whether an edge of the mesh joins an end of edge `a–b` to a corner of triangle `tri`. */
export function areNeighbors(
  layout: WorldLayout,
  a: number,
  b: number,
  tri: readonly number[],
): boolean {
  const { triangles, vertexTriangleStart, vertexTriangles } = layout;
  for (let end = 0; end < 2; end++) {
    const v = end === 0 ? a : b;
    for (let k = vertexTriangleStart[v]; k < vertexTriangleStart[v + 1]; k++) {
      for (let e = 0; e < 3; e++) {
        const u = triangles[4 * vertexTriangles[k] + e];
        if (u === tri[0] || u === tri[1] || u === tri[2]) return true;
      }
    }
  }
  return false;
}

/** What {@link untangleVertex} finds for one vertex. */
interface Untangling {
  /** Its push for this substep, meters. */
  x: number;
  y: number;
  z: number;
  /** How many crossings push it (0: none, and no push). */
  hits: number;
  /** Whether it takes part in a crossing between neighbors, given up on or not. */
  creased: boolean;
}

/** Scratch for {@link untangleVertex}: a plane per candidate. */
const planes = new Float64Array(4 * SELF_CANDIDATES);

/**
 * Vertex `v`'s untangling push for this substep, into `out`. As an end of an edge that pierces one of its
 * candidate triangles, it moves with the edge; as a corner of a triangle that an edge of one of its
 * candidate triangles pierces, with the triangle. The pushes are averaged and scaled to
 * {@link UNTANGLE_STEP}. `candidates` holds, every `stride` entries, a count and that many
 * triangles (see `findSelfCandidates`).
 *
 * `tired` (0–1) is how far `v` has given up on crossings between neighbors: they weigh `1 − tired`,
 * and the push is as strong as the least given up of its crossings.
 *
 * A candidate is skipped when it is out of reach of `v`'s triangles (bounding spheres), and a pair of
 * a candidate and one of `v`'s own triangles is tested only if the own triangle has corners on both
 * sides of the candidate's plane (by more than {@link UNTANGLE_PLANE_TOLERANCE}): otherwise no edge
 * of either pierces the other, or only within rounding. An
 * inner edge belongs to two triangles and is met from both: each counts half.
 */
export function untangleVertex(
  pos: Float32Array,
  layout: WorldLayout,
  candidates: Uint32Array,
  stride: number,
  v: number,
  tired: number,
  out: Untangling,
): void {
  const { triangles, vertexTriangleStart, vertexTriangles, triangleBoundary, restTangled } = layout;
  const count = candidates[stride * v];
  out.x = out.y = out.z = out.hits = 0;
  out.creased = false;
  let effort = 0;
  let sx = 0;
  let sy = 0;
  let sz = 0;
  const add = (weight: number, n: readonly number[]) => {
    sx += weight * n[0];
    sy += weight * n[1];
    sz += weight * n[2];
    out.hits++;
  };
  const start = vertexTriangleStart[v];
  const end = vertexTriangleStart[v + 1];
  const cand = [0, 0, 0];
  const own = [0, 0, 0];
  const d = [0, 0, 0];
  // Allocation-free from here on: this runs for every vertex every substep.
  const vx = pos[4 * v];
  const vy = pos[4 * v + 1];
  const vz = pos[4 * v + 2];
  // How far v's own triangles reach from it: its longest edge.
  let reach = 0;
  for (let k = start; k < end; k++) {
    for (let e = 0; e < 3; e++) {
      const u = 4 * triangles[4 * vertexTriangles[k] + e];
      reach = Math.max(reach, Math.hypot(pos[u] - vx, pos[u + 1] - vy, pos[u + 2] - vz));
    }
  }
  // Each candidate's plane (unit normal, offset), or one no triangle reaches (0, 0, 0, 1) when it is
  // out of reach of v's triangles: the sphere around its center through its farthest corner,
  // against the one around v through its farthest neighbor.
  for (let c = 0; c < count; c++) {
    const ct = candidates[stride * v + 1 + c];
    const i = 4 * triangles[4 * ct];
    const j = 4 * triangles[4 * ct + 1];
    const l = 4 * triangles[4 * ct + 2];
    const cx = (pos[i] + pos[j] + pos[l]) / 3;
    const cy = (pos[i + 1] + pos[j + 1] + pos[l + 1]) / 3;
    const cz = (pos[i + 2] + pos[j + 2] + pos[l + 2]) / 3;
    const radius = Math.max(
      Math.hypot(pos[i] - cx, pos[i + 1] - cy, pos[i + 2] - cz),
      Math.hypot(pos[j] - cx, pos[j + 1] - cy, pos[j + 2] - cz),
      Math.hypot(pos[l] - cx, pos[l + 1] - cy, pos[l + 2] - cz),
    );
    const ax = pos[j] - pos[i];
    const ay = pos[j + 1] - pos[i + 1];
    const az = pos[j + 2] - pos[i + 2];
    const bx = pos[l] - pos[i];
    const by = pos[l + 1] - pos[i + 1];
    const bz = pos[l + 2] - pos[i + 2];
    const mx = ay * bz - az * by;
    const my = az * bx - ax * bz;
    const mz = ax * by - ay * bx;
    const len = Math.hypot(mx, my, mz);
    const p = 4 * c;
    planes[p] = planes[p + 1] = planes[p + 2] = 0;
    planes[p + 3] = 1;
    if (Math.hypot(vx - cx, vy - cy, vz - cz) <= radius + reach && len > 1e-12) {
      planes[p] = mx / len;
      planes[p + 1] = my / len;
      planes[p + 2] = mz / len;
      planes[p + 3] = planes[p] * pos[i] + planes[p + 1] * pos[i + 1] + planes[p + 2] * pos[i + 2];
    }
  }
  for (let k = start; k < end; k++) {
    const t = vertexTriangles[k];
    for (let e = 0; e < 3; e++) own[e] = triangles[4 * t + e];
    const o0 = 4 * own[0];
    const o1 = 4 * own[1];
    const o2 = 4 * own[2];
    // This triangle's plane, for which of the candidates' edges straddle it.
    const ax = pos[o1] - pos[o0];
    const ay = pos[o1 + 1] - pos[o0 + 1];
    const az = pos[o1 + 2] - pos[o0 + 2];
    const bx = pos[o2] - pos[o0];
    const by = pos[o2 + 1] - pos[o0 + 1];
    const bz = pos[o2 + 2] - pos[o0 + 2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const lo = Math.max(Math.hypot(nx, ny, nz), 1e-30);
    nx /= lo;
    ny /= lo;
    nz /= lo;
    const oo = nx * pos[o0] + ny * pos[o0 + 1] + nz * pos[o0 + 2];
    for (let c = 0; c < count; c++) {
      const p = 4 * c;
      let below = false;
      let above = false;
      for (let e = 0; e < 3; e++) {
        const u = 4 * own[e];
        const x =
          pos[u] * planes[p] +
          pos[u + 1] * planes[p + 1] +
          pos[u + 2] * planes[p + 2] -
          planes[p + 3];
        d[e] = x;
        if (x < -UNTANGLE_PLANE_TOLERANCE) below = true;
        if (x > UNTANGLE_PLANE_TOLERANCE) above = true;
      }
      if (!below || !above) continue;
      const ct = candidates[stride * v + 1 + c];
      for (let e = 0; e < 3; e++) cand[e] = triangles[4 * ct + e];
      // Steps 0–2: v as an end of this triangle's edges, against the candidate (only the two
      // edges through v). Steps 3–5: v as a corner, the candidate's edges against this triangle.
      for (let q = 0; q < 6; q++) {
        const edge = q < 3 ? own : cand;
        const tri = q < 3 ? cand : own;
        const e = q % 3;
        const a = edge[e];
        const b = edge[(e + 1) % 3];
        if (q < 3 && a !== v && b !== v) continue;
        if (a === tri[0] || a === tri[1] || a === tri[2]) continue;
        if (b === tri[0] || b === tri[1] || b === tri[2]) continue;
        // The edge must straddle the other triangle's plane.
        if (q < 3) {
          if (!(d[e] * d[(e + 1) % 3] < 0)) continue;
        } else {
          const da = nx * pos[4 * a] + ny * pos[4 * a + 1] + nz * pos[4 * a + 2] - oo;
          const db = nx * pos[4 * b] + ny * pos[4 * b + 1] + nz * pos[4 * b + 2] - oo;
          if (!(da * db < 0)) continue;
        }
        const hit = pierce(pos, a, b, tri[0], tri[1], tri[2]);
        if (!hit) continue;
        // A crossing with a vertex of one the rest shape is sewn with: leave it to the sewn shape.
        if (restTangled[a] || restTangled[b] || restTangled[tri[0]]) continue;
        if (restTangled[tri[1]] || restTangled[tri[2]]) continue;
        const neighbors = areNeighbors(layout, a, b, tri);
        if (neighbors) out.creased = true;
        const will = neighbors ? 1 - tired : 1;
        if (will <= 0) continue;
        const sign = untangleSign(pos, layout, a, b, hit);
        if (sign === 0) continue;
        effort = Math.max(effort, will);
        const weight = will * ((triangleBoundary[q < 3 ? t : ct] >> e) & 1 ? 1 : 0.5);
        add((q < 3 ? weight : -weight) * sign, hit.n);
      }
    }
  }
  const len = Math.hypot(sx, sy, sz);
  if (len > 1e-12) {
    const scale = (effort * UNTANGLE_STEP) / len;
    out.x = sx * scale;
    out.y = sy * scale;
    out.z = sz * scale;
  }
}

const found: Untangling = { x: 0, y: 0, z: 0, hits: 0, creased: false };

/** What `w` holds for a vertex being untangled that isn't tired at all: it has to be above 0. */
export const UNTANGLE_RESTED = 1e-6;

/**
 * Every vertex's untangling push for this substep of `dt` seconds (`untangle.wgsl`), into `delta`
 * (`[dx, dy, dz, w]` per vertex). `w` is how tired the vertex is of its crossings between neighbors
 * (see {@link UNTANGLE_PATIENCE}), kept from one substep to the next: above 0 while the vertex is
 * being untangled, 0 or below while it isn't. Self-collision (`selfCollisionPushes`) runs next and
 * leaves those being untangled alone.
 */
export function untangleDeltas(
  pos: Float32Array,
  layout: WorldLayout,
  candidates: Uint32Array,
  stride: number,
  dt: number,
  delta: Float32Array,
): void {
  for (let v = 0; v < layout.vertexCount; v++) {
    const before = Math.abs(delta[4 * v + 3]);
    delta[4 * v] = delta[4 * v + 1] = delta[4 * v + 2] = delta[4 * v + 3] = 0;
    if (!(pos[4 * v + 3] > 0) || layout.restTangled[v]) continue;
    untangleVertex(pos, layout, candidates, stride, v, before, found);
    const tired = found.creased
      ? Math.min(1, before + dt / UNTANGLE_PATIENCE)
      : Math.max(0, before - dt / UNTANGLE_RECOVERY);
    delta[4 * v] = found.x;
    delta[4 * v + 1] = found.y;
    delta[4 * v + 2] = found.z;
    delta[4 * v + 3] = found.hits > 0 ? Math.max(tired, UNTANGLE_RESTED) : -tired;
  }
}
