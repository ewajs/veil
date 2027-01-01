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
 * It needs room to pull the layers apart. Where cloth is **pressed**, lying on the floor or bunched in
 * a hand that keeps still, there is none: weight or the hand puts back every crossing it undoes, and its pushes only
 * keep the cloth shaking. So it rests there (see {@link UNTANGLE_PRESSED}), and starts again once the
 * cloth is lifted or let go.
 */
import type { WorldLayout } from '../model/layout';
import type { Vec3 } from '../types';

/** How far a vertex involved in a crossing moves per substep to undo it, meters (0.6 m/s at 600 Hz). */
export const UNTANGLE_STEP = 0.001;

/**
 * A vertex that has been part of a crossing for more than this many substeps in a row is stuck: its
 * pushes and the contacts around it undo each other. It then keeps each push for
 * {@link UNTANGLE_HOLD} substeps.
 */
export const UNTANGLE_PATIENCE = 20;

/**
 * How many substeps in a row a stuck vertex repeats a push for, contacts off, before it looks again.
 * It carries on that far past the crossing, so the contacts find the layers clearly apart, on their
 * right sides. At most 15 (see {@link UNTANGLE_AGE_UNIT}).
 */
export const UNTANGLE_HOLD = 10;

/**
 * How many substeps a vertex stays pressed after it last lay on a plane that faces up. Pressed
 * vertices don't untangle. Layers pass it on: a vertex and a triangle close enough to be candidates
 * give each other what the most pressed of them has, less {@link UNTANGLE_PRESSED_HOP}, so a whole
 * heap is pressed, up to 10 layers or edges away from the floor.
 */
export const UNTANGLE_PRESSED = 300;

/**
 * The same for a vertex held by a grab that keeps still: as on the floor. The half tells it from the
 * whole numbers counted down since the floor.
 *
 * While the hand moves, it presses nothing: the layers it drags over each other have room, and would
 * pile up crossings. And a grab that took cloth already pressed never presses: a cloth picked up from
 * a heap brings its tangles along, and those that reached out of the resting part could never close.
 */
export const UNTANGLE_HELD = 300.5;

/** A held vertex that presses nothing around it rests itself: this, or 1 if taken out of a heap. */
export const UNTANGLE_HELD_MOVING = 0.5;

/** A grab keeps still once its target has stayed this long, seconds, … */
export const UNTANGLE_GRIP_TIME = 0.25;

/** … within this distance, meters (a finger on a screen trembles). */
export const UNTANGLE_GRIP_REACH = 0.02;

/** What being pressed loses from a layer to the next, substeps (see {@link UNTANGLE_PRESSED}). */
export const UNTANGLE_PRESSED_HOP = 30;

/** A plane whose unit normal has at least this much up in it presses the cloth lying on it (30°). */
export const UNTANGLE_PRESSED_UP = 0.5;

/**
 * A marked vertex's `w` is the substeps its push still lasts, this one included, plus this times how
 * many times in a row it has found itself in a crossing (up to one past {@link UNTANGLE_PATIENCE}).
 * A pressed vertex's is minus the substeps it still has left ({@link UNTANGLE_PRESSED}).
 */
export const UNTANGLE_AGE_UNIT = 16;

/**
 * How far a corner must be from a candidate's plane to count as on one side of it, meters. A
 * triangle with no corner this far on each side can't cross it in a way worth undoing: this skips
 * the neighbors in the same smooth sheet, which lie in the plane give or take rounding.
 */
export const UNTANGLE_PLANE_TOLERANCE = 1e-6;

/**
 * How strongly a stuck vertex ({@link UNTANGLE_PATIENCE}) also slides its crossing down, along gravity,
 * next to the contour's curvature (0 where it is straight, up to 2 where it doubles back). A narrow
 * pleat that lies to one side above and to the other below swaps its layers along a nearly straight
 * line, which gives no way to go: that knot wandered up and down for seconds. Sliding down, it leaves
 * at the hem. Only for stuck vertices: for every crossing, it makes tangles worse. And not while a hand
 * moves the cloth, which it then drags into more crossings.
 */
export const UNTANGLE_SLIDE = 0.3;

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
 * triangles, the unit vector from where each crosses the triangle's plane to the piercing point, less
 * `slide`, a way to go besides ({@link UNTANGLE_SLIDE}).
 */
export function untangleSign(
  pos: Float32Array,
  layout: WorldLayout,
  a: number,
  b: number,
  hit: Piercing,
  slide: Vec3,
): number {
  const { triangles, vertexTriangleStart, vertexTriangles } = layout;
  const { n, p, da, db } = hit;
  // A point on the plane: the piercing point itself.
  const dist = (v: number) =>
    (at(pos, v, 0) - p[0]) * n[0] + (at(pos, v, 1) - p[1]) * n[1] + (at(pos, v, 2) - p[2]) * n[2];
  let gx = -slide[0];
  let gy = -slide[1];
  let gz = -slide[2];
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

// Scratch for `untangleVertex`, which runs for every vertex every substep: the corners of a candidate
// and of one of the vertex's own triangles, their planes, and each one's corners' distances from the
// other's plane.
const cand = [0, 0, 0];
const own = [0, 0, 0];
const candPlane = [0, 0, 0, 0];
const ownPlane = [0, 0, 0, 0];
const d = [0, 0, 0];
const dc = [0, 0, 0];

/** The plane of triangle `tri` into `out` (unit normal, offset); returns twice its area, m². */
function planeOf(pos: Float32Array, tri: readonly number[], out: number[]): number {
  const i = 4 * tri[0];
  const j = 4 * tri[1];
  const k = 4 * tri[2];
  const ax = pos[j] - pos[i];
  const ay = pos[j + 1] - pos[i + 1];
  const az = pos[j + 2] - pos[i + 2];
  const bx = pos[k] - pos[i];
  const by = pos[k + 1] - pos[i + 1];
  const bz = pos[k + 2] - pos[i + 2];
  const nx = ay * bz - az * by;
  const ny = az * bx - ax * bz;
  const nz = ax * by - ay * bx;
  const area = Math.hypot(nx, ny, nz);
  const len = Math.max(area, 1e-30);
  out[0] = nx / len;
  out[1] = ny / len;
  out[2] = nz / len;
  out[3] = out[0] * pos[i] + out[1] * pos[i + 1] + out[2] * pos[i + 2];
  return area;
}

/** Signed distances of a triangle's corners from a plane, into `out`. */
function distancesTo(
  pos: Float32Array,
  tri: readonly number[],
  plane: readonly number[],
  out: number[],
): void {
  for (let e = 0; e < 3; e++) {
    const u = 4 * tri[e];
    out[e] = pos[u] * plane[0] + pos[u + 1] * plane[1] + pos[u + 2] * plane[2] - plane[3];
  }
}

/**
 * Vertex `v`'s untangling push for this substep into `out` (`[x, y, z]`, meters), and how many
 * crossings it takes part in (0: none, `out` zero). As an end of an edge that pierces one of its
 * candidate triangles, it moves with the edge; as a corner of a triangle that an edge of one of its
 * candidate triangles pierces, with the triangle. The pushes are averaged and scaled to
 * {@link UNTANGLE_STEP}. `candidates` holds, every `stride` entries, a count and that many
 * triangles (see `findSelfCandidates`).
 *
 * A candidate is skipped when it is out of reach of `v`'s triangles (bounding spheres), and a pair of
 * a candidate and one of `v`'s own triangles is tested only if each has corners on both sides of the
 * other's plane (the own triangle by more than {@link UNTANGLE_PLANE_TOLERANCE}): otherwise no edge
 * of either pierces the other, or only within rounding. An
 * inner edge belongs to two triangles and is met from both: each counts half.
 *
 * @param slide A way to slide the crossings besides, {@link UNTANGLE_SLIDE} long for a stuck vertex.
 */
export function untangleVertex(
  pos: Float32Array,
  layout: WorldLayout,
  candidates: Uint32Array,
  stride: number,
  v: number,
  out: number[],
  slide: Vec3,
): number {
  const { triangles, vertexTriangleStart, vertexTriangles, triangleBoundary, restTangled } = layout;
  const count = candidates[stride * v];
  out[0] = out[1] = out[2] = 0;
  let hits = 0;
  let sx = 0;
  let sy = 0;
  let sz = 0;
  const add = (weight: number, n: readonly number[]) => {
    sx += weight * n[0];
    sy += weight * n[1];
    sz += weight * n[2];
    hits++;
  };
  const start = vertexTriangleStart[v];
  const end = vertexTriangleStart[v + 1];
  if (count === 0) return 0;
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
  for (let c = 0; c < count; c++) {
    const ct = candidates[stride * v + 1 + c];
    for (let e = 0; e < 3; e++) cand[e] = triangles[4 * ct + e];
    // Out of reach of v's triangles: the sphere around the candidate's center through its farthest
    // corner, against the one around v through its farthest neighbor.
    const i = 4 * cand[0];
    const j = 4 * cand[1];
    const l = 4 * cand[2];
    const cx = (pos[i] + pos[j] + pos[l]) / 3;
    const cy = (pos[i + 1] + pos[j + 1] + pos[l + 1]) / 3;
    const cz = (pos[i + 2] + pos[j + 2] + pos[l + 2]) / 3;
    const radius = Math.max(
      Math.hypot(pos[i] - cx, pos[i + 1] - cy, pos[i + 2] - cz),
      Math.hypot(pos[j] - cx, pos[j + 1] - cy, pos[j + 2] - cz),
      Math.hypot(pos[l] - cx, pos[l + 1] - cy, pos[l + 2] - cz),
    );
    if (Math.hypot(vx - cx, vy - cy, vz - cz) > radius + reach) continue;
    if (!(planeOf(pos, cand, candPlane) > 1e-12)) continue;
    for (let k = start; k < end; k++) {
      const t = vertexTriangles[k];
      for (let e = 0; e < 3; e++) own[e] = triangles[4 * t + e];
      // Two triangles only cross if each has corners on both sides of the other's plane.
      distancesTo(pos, own, candPlane, d);
      if (Math.min(d[0], d[1], d[2]) >= -UNTANGLE_PLANE_TOLERANCE) continue;
      if (Math.max(d[0], d[1], d[2]) <= UNTANGLE_PLANE_TOLERANCE) continue;
      planeOf(pos, own, ownPlane);
      distancesTo(pos, cand, ownPlane, dc);
      if (Math.max(dc[0], dc[1], dc[2]) < -UNTANGLE_PLANE_TOLERANCE) continue;
      if (Math.min(dc[0], dc[1], dc[2]) > UNTANGLE_PLANE_TOLERANCE) continue;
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
        const side = q < 3 ? d : dc;
        if (!(side[e] * side[(e + 1) % 3] < 0)) continue;
        const hit = pierce(pos, a, b, tri[0], tri[1], tri[2]);
        if (!hit) continue;
        // A crossing with a vertex of one the rest shape is sewn with: leave it to the sewn shape.
        if (restTangled[a] || restTangled[b] || restTangled[tri[0]]) continue;
        if (restTangled[tri[1]] || restTangled[tri[2]]) continue;
        const sign = untangleSign(pos, layout, a, b, hit, slide);
        if (sign === 0) continue;
        const weight = (triangleBoundary[q < 3 ? t : ct] >> e) & 1 ? 1 : 0.5;
        add((q < 3 ? weight : -weight) * sign, hit.n);
      }
    }
  }
  if (hits === 0) return 0;
  const len = Math.hypot(sx, sy, sz);
  if (len > 1e-12) {
    out[0] = (sx / len) * UNTANGLE_STEP;
    out[1] = (sy / len) * UNTANGLE_STEP;
    out[2] = (sz / len) * UNTANGLE_STEP;
  }
  return hits;
}

const push = [0, 0, 0];
const NO_SLIDE: Vec3 = [0, 0, 0];

/** The way stuck vertices slide their crossings ({@link UNTANGLE_SLIDE}); `moving`: a hand moves the cloth. */
export function untangleSlide([x, y, z]: Vec3, moving: boolean): Vec3 {
  const s = moving ? 0 : UNTANGLE_SLIDE / Math.max(Math.hypot(x, y, z), 1e-6);
  return [s * x, s * y, s * z];
}

/**
 * Every vertex's untangling push for this substep (`untangle.wgsl`), into `delta` (`[dx, dy, dz,
 * w]` per vertex, `w` above 0 where the vertex is untangling, below 0 where it is pressed, else all
 * 0). `delta` must come in as
 * the last substep left it: a vertex stuck in a crossing for {@link UNTANGLE_PATIENCE} substeps
 * keeps each push for {@link UNTANGLE_HOLD} of them ({@link UNTANGLE_AGE_UNIT} says how `w` counts
 * both) and slides its crossing by `slide` ({@link untangleSlide}). Self-collision
 * (`selfCollisionPushes`) runs next and leaves the marked vertices alone.
 */
export function untangleDeltas(
  pos: Float32Array,
  layout: WorldLayout,
  candidates: Uint32Array,
  stride: number,
  delta: Float32Array,
  slide: Vec3 = NO_SLIDE,
): void {
  for (let v = 0; v < layout.vertexCount; v++) {
    const mark = delta[4 * v + 3];
    if (mark < 0) {
      delta.fill(0, 4 * v, 4 * v + 3);
      continue;
    }
    const free = pos[4 * v + 3] > 0 && !layout.restTangled[v];
    if (free && mark % UNTANGLE_AGE_UNIT > 1) {
      delta[4 * v + 3] = mark - 1;
      continue;
    }
    delta.fill(0, 4 * v, 4 * v + 4);
    if (!free) continue;
    const before = Math.min(Math.floor(mark / UNTANGLE_AGE_UNIT), UNTANGLE_PATIENCE);
    const way = before === UNTANGLE_PATIENCE ? slide : NO_SLIDE;
    if (untangleVertex(pos, layout, candidates, stride, v, push, way) === 0) continue;
    delta.set(push, 4 * v);
    const age = before + 1;
    const hold = age > UNTANGLE_PATIENCE ? UNTANGLE_HOLD : 1;
    delta[4 * v + 3] = UNTANGLE_AGE_UNIT * age + hold;
  }
}

/**
 * How pressed vertex `i` is after this substep, into its `w` in `delta` (part of `collide.wgsl`, last
 * of the vertex's constraints). A pressed vertex stops untangling. If a grab holds it, it is
 * {@link UNTANGLE_HELD} if the grab `grips` (keeps still), else {@link UNTANGLE_HELD_MOVING}; or 1 if it
 * was already pressed when the grab took it. Those two pass nothing on. Else it is the most of
 * {@link UNTANGLE_PRESSED} if it `lies` on a plane, what its neighbors `passed` on, and what it had less
 * one.
 */
export function pressVertex(
  delta: Float32Array,
  i: number,
  held: boolean,
  grips: boolean,
  lies: boolean,
  passed: number,
): void {
  const w = delta[4 * i + 3];
  if (held) {
    const taken = w <= -1 && w !== -UNTANGLE_HELD;
    delta[4 * i + 3] = taken ? -1 : grips ? -UNTANGLE_HELD : -UNTANGLE_HELD_MOVING;
    return;
  }
  const pressed = Math.max(lies ? UNTANGLE_PRESSED : 0, passed, -w - 1);
  delta[4 * i + 3] = pressed > 0 ? -pressed : Math.max(w, 0);
}
