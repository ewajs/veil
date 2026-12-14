/**
 * Self-collision (cloth against itself and against the world's other cloths): vertices against
 * triangles, the CPU twin of `selfKeys.wgsl`, `selfSort.wgsl`, `selfCells.wgsl`,
 * `selfCandidates.wgsl` and `selfCollide.wgsl`.
 *
 * Every {@link SELF_REFRESH_SUBSTEPS} substeps, every triangle is hashed into a grid cell by its
 * centroid and the triangles are sorted by cell; each vertex then keeps as its candidates the
 * {@link SELF_CANDIDATES} nearest triangles it could touch before the next refresh, skipping its own
 * triangles. Every substep, each
 * vertex is pushed out of its candidates to its cloth's thickness, on the side it was on at the
 * start of the substep, with friction. Corrections are gathered per vertex (each vertex moves only
 * itself), so nothing needs atomics and the result doesn't depend on thread order.
 */
import type { WorldLayout } from '../model/layout';

/** Candidate triangles kept per vertex. */
export const SELF_CANDIDATES = 32;
/** Candidate triangles kept per grid cell, before a vertex's cells are merged. */
export const SELF_PER_CELL = 8;
/** Vertices whose candidates one GPU workgroup finds (32 threads each). */
export const SELF_GROUP_VERTICES = 2;
/**
 * Substeps between candidate searches: 5 is twice per 60 Hz frame at the default substep. Fewer
 * searches miss fast layers (a hem flapping at 3 m/s crosses 5 cm per frame); more cost a sort each.
 */
export const SELF_REFRESH_SUBSTEPS = 5;
/** Least extra distance beyond the thickness at which a triangle is a candidate, meters. */
export const SELF_MIN_MARGIN = 0.005;
/**
 * Most extra distance beyond the thickness at which a triangle is a candidate, meters: it sets the
 * grid's cell size. 3 cm covers layers closing at 3.6 m/s between searches.
 */
export const SELF_MARGIN = 0.03;
/**
 * How far ahead the search looks, as a multiple of how far the vertex and the triangle can close in
 * on each other before the next search at their current speeds (they may speed up).
 */
export const SELF_LOOKAHEAD = 1.5;
/** Largest self-collision correction of a vertex in one substep, meters. */
export const SELF_MAX_CORRECTION = 0.01;
/** Marks an empty slot: no key, no cell start. */
export const SELF_NONE = 0xffffffff;
/** A barycentric coordinate above this means the closest point is inside the triangle. */
export const SELF_INTERIOR = 1e-4;
/**
 * Elements one GPU workgroup sorts in its own memory (256 threads, two each). The sorted list is
 * never shorter, so the first sorting pass always fills whole blocks.
 */
export const SELF_SORT_BLOCK = 512;

/** The world's self-collision grid, fixed for a layout. */
export interface SelfGrid {
  /** Whether any cloth of the world collides with itself or the others. */
  readonly enabled: boolean;
  /** Edge of a grid cell, meters: the search radius plus the largest triangle's radius. */
  readonly cellSize: number;
  /** Farthest a triangle can ever be from a vertex and still be a candidate, meters. */
  readonly searchRadius: number;
  /** Buckets in the hash table (a power of two). */
  readonly hashSize: number;
  /**
   * Length of the sorted (key, triangle) list: the triangle count rounded up to a power of two, at
   * least {@link SELF_SORT_BLOCK}.
   */
  readonly sortedCount: number;
}

/** Smallest power of two at least `n` (and at least 1). */
export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/**
 * The grid for a world: cells as large as the search radius plus the largest triangle's radius
 * (centroid to farthest corner, at rest, with 25% room for stretch), so every triangle that can be a
 * candidate has its centroid in one of the 27 cells around the vertex.
 */
export function buildSelfGrid(
  restState: Float32Array,
  triangles: Uint32Array,
  vertexParams: Float32Array,
  selfCloth: Uint32Array,
): SelfGrid {
  const triangleCount = triangles.length / 4;
  let enabled = false;
  let thickness = 0;
  for (let v = 0; v < selfCloth.length; v++) {
    if (!selfCloth[v]) continue;
    enabled = true;
    thickness = Math.max(thickness, vertexParams[4 * v + 1]);
  }
  let radius = 0;
  for (let t = 0; t < triangleCount; t++) {
    const [a, b, c] = [triangles[4 * t], triangles[4 * t + 1], triangles[4 * t + 2]];
    if (!selfCloth[a]) continue;
    const cx = (restState[4 * a] + restState[4 * b] + restState[4 * c]) / 3;
    const cy = (restState[4 * a + 1] + restState[4 * b + 1] + restState[4 * c + 1]) / 3;
    const cz = (restState[4 * a + 2] + restState[4 * b + 2] + restState[4 * c + 2]) / 3;
    for (const v of [a, b, c]) {
      const d = Math.hypot(
        restState[4 * v] - cx,
        restState[4 * v + 1] - cy,
        restState[4 * v + 2] - cz,
      );
      radius = Math.max(radius, d);
    }
  }
  const searchRadius = thickness + SELF_MARGIN;
  return {
    enabled: enabled && triangleCount > 0,
    cellSize: searchRadius + 1.25 * radius,
    searchRadius,
    hashSize: Math.max(64, nextPowerOfTwo(2 * triangleCount)),
    sortedCount: Math.max(SELF_SORT_BLOCK, nextPowerOfTwo(triangleCount)),
  };
}

/** Grid cell of a coordinate, as the shaders compute it (float32 division, then floor). */
export function cellOf(x: number, cellSize: number): number {
  return Math.floor(Math.fround(Math.fround(x) / Math.fround(cellSize)));
}

/** Hash bucket of grid cell `(i, j, k)`, with 32-bit wrapping as in WGSL's `u32` arithmetic. */
export function cellHash(i: number, j: number, k: number, mask: number): number {
  return ((Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)) & mask) >>> 0;
}

/** Closest point of a triangle to a point: the point and its barycentric coordinates. */
export interface ClosestPoint {
  x: number;
  y: number;
  z: number;
  /** Weight of corner a. */
  u: number;
  /** Weight of corner b. */
  v: number;
  /** Weight of corner c. */
  w: number;
}

/**
 * Closest point to `p` on triangle `a, b, c` (Ericson, "Real-Time Collision Detection", 5.1.5),
 * written into `out`. Points are read from `pos` at vertex offsets `p`, `a`, `b`, `c` (stride 4).
 */
export function closestOnTriangle(
  px: number,
  py: number,
  pz: number,
  pos: Float32Array,
  a: number,
  b: number,
  c: number,
  out: ClosestPoint,
): void {
  const ax = pos[4 * a];
  const ay = pos[4 * a + 1];
  const az = pos[4 * a + 2];
  const abx = pos[4 * b] - ax;
  const aby = pos[4 * b + 1] - ay;
  const abz = pos[4 * b + 2] - az;
  const acx = pos[4 * c] - ax;
  const acy = pos[4 * c + 1] - ay;
  const acz = pos[4 * c + 2] - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;
  const set = (u: number, v: number, w: number) => {
    out.u = u;
    out.v = v;
    out.w = w;
    out.x = ax + v * abx + w * acx;
    out.y = ay + v * aby + w * acy;
    out.z = az + v * abz + w * acz;
  };
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return set(1, 0, 0);
  const bpx = px - pos[4 * b];
  const bpy = py - pos[4 * b + 1];
  const bpz = pz - pos[4 * b + 2];
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return set(0, 1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return set(1 - v, v, 0);
  }
  const cpx = px - pos[4 * c];
  const cpy = py - pos[4 * c + 1];
  const cpz = pz - pos[4 * c + 2];
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return set(0, 0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return set(1 - w, 0, w);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return set(0, 1 - w, w);
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return set(1 - v - w, v, w);
}

/** Per-frame self-collision data, as the GPU holds it. */
export interface SelfCandidates {
  /** `(key, triangle)` pairs sorted by key then triangle, `2 * sortedCount` entries. */
  readonly sorted: Uint32Array;
  /** First index in `sorted` of each hash bucket, or {@link SELF_NONE}. */
  readonly cellStart: Uint32Array;
  /** Per vertex: a count, then up to {@link SELF_CANDIDATES} triangle indices. */
  readonly candidates: Uint32Array;
}

/** Allocates the per-frame arrays for a layout. */
export function allocateSelfCandidates(layout: WorldLayout): SelfCandidates {
  const g = layout.selfGrid;
  return {
    sorted: new Uint32Array(2 * g.sortedCount),
    cellStart: new Uint32Array(g.hashSize),
    candidates: new Uint32Array((SELF_CANDIDATES + 1) * Math.max(1, layout.vertexCount)),
  };
}

const closest: ClosestPoint = { x: 0, y: 0, z: 0, u: 0, v: 0, w: 0 };

/** Speed of vertex `u` relative to vertex `v` (velocities `[vx, vy, vz, ·]`). */
function relativeSpeed(vel: Float32Array, u: number, v: number): number {
  return Math.hypot(
    vel[4 * u] - vel[4 * v],
    vel[4 * u + 1] - vel[4 * v + 1],
    vel[4 * u + 2] - vel[4 * v + 2],
  );
}

/**
 * Finds every vertex's candidate triangles (`selfKeys`, `selfSort`, `selfCells` and
 * `selfCandidates` on the GPU): those within its thickness plus a margin that grows with how far the
 * two can travel towards each other in `horizon` seconds, up to {@link SelfGrid.searchRadius}. Only
 * relative speed counts, so a cloth swinging as a whole doesn't make its own neighbors candidates.
 */
export function findSelfCandidates(
  pos: Float32Array,
  vel: Float32Array,
  layout: WorldLayout,
  horizon: number,
  out: SelfCandidates,
): void {
  const g = layout.selfGrid;
  const { triangles, selfCloth, restState, vertexParams } = layout;
  const mask = g.hashSize - 1;
  const triangleCount = layout.triangleCount;
  // 1. Keys: each colliding triangle's bucket, by its centroid.
  const keys = new Uint32Array(g.sortedCount).fill(SELF_NONE);
  const order = new Uint32Array(g.sortedCount);
  for (let t = 0; t < g.sortedCount; t++) order[t] = t < triangleCount ? t : SELF_NONE;
  for (let t = 0; t < triangleCount; t++) {
    const [a, b, c] = [triangles[4 * t], triangles[4 * t + 1], triangles[4 * t + 2]];
    if (!selfCloth[a]) continue;
    const cx = Math.fround((pos[4 * a] + pos[4 * b] + pos[4 * c]) / 3);
    const cy = Math.fround((pos[4 * a + 1] + pos[4 * b + 1] + pos[4 * c + 1]) / 3);
    const cz = Math.fround((pos[4 * a + 2] + pos[4 * b + 2] + pos[4 * c + 2]) / 3);
    keys[t] = cellHash(
      cellOf(cx, g.cellSize),
      cellOf(cy, g.cellSize),
      cellOf(cz, g.cellSize),
      mask,
    );
  }
  // 2. Sort by (key, triangle): the order the GPU's bitonic sort gives, since the pairs are unique.
  const idx = Array.from({ length: g.sortedCount }, (_, i) => i);
  idx.sort((i, j) => keys[i] - keys[j] || order[i] - order[j]);
  for (let i = 0; i < g.sortedCount; i++) {
    out.sorted[2 * i] = keys[idx[i]];
    out.sorted[2 * i + 1] = order[idx[i]];
  }
  // 3. Where each bucket starts.
  out.cellStart.fill(SELF_NONE);
  for (let i = 0; i < g.sortedCount; i++) {
    const key = out.sorted[2 * i];
    if (key !== SELF_NONE && (i === 0 || out.sorted[2 * (i - 1)] !== key)) out.cellStart[key] = i;
  }
  // 4. Each vertex's nearest triangles in the 27 cells around it: at most SELF_PER_CELL from each
  // cell, then at most SELF_CANDIDATES in all, nearest first (ties to the lower triangle), listed by
  // triangle. The GPU scans the cells in parallel; defined this way, the set doesn't depend on order.
  const stride = SELF_CANDIDATES + 1;
  const seen: number[] = [];
  const hits: [number, number][] = [];
  const cellHits: [number, number][] = [];
  const nearer = (p: [number, number], q: [number, number]) => p[0] - q[0] || p[1] - q[1];
  out.candidates.fill(0);
  for (let v = 0; v < layout.vertexCount; v++) {
    if (!selfCloth[v] || !(pos[4 * v + 3] > 0)) continue;
    const thickness = vertexParams[4 * v + 1];
    const x = pos[4 * v];
    const y = pos[4 * v + 1];
    const z = pos[4 * v + 2];
    const ci = cellOf(x, g.cellSize);
    const cj = cellOf(y, g.cellSize);
    const ck = cellOf(z, g.cellSize);
    seen.length = 0;
    hits.length = 0;
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        for (let dk = -1; dk <= 1; dk++) {
          const h = cellHash(ci + di, cj + dj, ck + dk, mask);
          if (seen.includes(h)) continue;
          seen.push(h);
          cellHits.length = 0;
          for (let i = out.cellStart[h]; i < g.sortedCount && out.sorted[2 * i] === h; i++) {
            const t = out.sorted[2 * i + 1];
            const [a, b, c] = [triangles[4 * t], triangles[4 * t + 1], triangles[4 * t + 2]];
            // Skip the vertex's own triangles.
            if (a === v || b === v || c === v) continue;
            closestOnTriangle(x, y, z, pos, a, b, c, closest);
            const d = Math.fround(Math.hypot(x - closest.x, y - closest.y, z - closest.z));
            const closing = Math.max(
              relativeSpeed(vel, a, v),
              relativeSpeed(vel, b, v),
              relativeSpeed(vel, c, v),
            );
            const travel = SELF_LOOKAHEAD * closing * horizon;
            const reach = Math.min(g.searchRadius, thickness + SELF_MIN_MARGIN + travel);
            if (d > reach) continue;
            // And triangles of its own cloth that touch it at rest (a pleat sewn shut).
            if (selfCloth[a] === selfCloth[v]) {
              const [rx, ry, rz] = [restState[4 * v], restState[4 * v + 1], restState[4 * v + 2]];
              closestOnTriangle(rx, ry, rz, restState, a, b, c, closest);
              const rest = Math.hypot(rx - closest.x, ry - closest.y, rz - closest.z);
              if (rest <= thickness) continue;
            }
            cellHits.push([d, t]);
          }
          hits.push(...cellHits.sort(nearer).slice(0, SELF_PER_CELL));
        }
      }
    }
    const kept = hits
      .sort(nearer)
      .slice(0, SELF_CANDIDATES)
      .map(([, t]) => t)
      .sort((p, q) => p - q);
    const base = stride * v;
    out.candidates[base] = kept.length;
    out.candidates.set(kept, base + 1);
  }
}

/** Unit normal of triangle `a, b, c` in `p` (stride 4), into `n`; false if degenerate. */
function unitNormal(p: Float32Array, a: number, b: number, c: number, n: number[]): boolean {
  const ux = p[4 * b] - p[4 * a];
  const uy = p[4 * b + 1] - p[4 * a + 1];
  const uz = p[4 * b + 2] - p[4 * a + 2];
  const wx = p[4 * c] - p[4 * a];
  const wy = p[4 * c + 1] - p[4 * a + 1];
  const wz = p[4 * c + 2] - p[4 * a + 2];
  const nx = uy * wz - uz * wy;
  const ny = uz * wx - ux * wz;
  const nz = ux * wy - uy * wx;
  const len = Math.hypot(nx, ny, nz);
  if (!(len > 1e-12)) return false;
  n[0] = nx / len;
  n[1] = ny / len;
  n[2] = nz / len;
  return true;
}

const normal = [0, 0, 0];
const prevNormal = [0, 0, 0];

/**
 * Each vertex's self-collision correction for this substep (`selfCollide.wgsl`), into `delta`
 * (`[dx, dy, dz, 0]` per vertex), from the positions now and at the start of the substep. Applied
 * afterwards, by `constrainVertices`, so every vertex reads the same positions. Runs after
 * `untangleDeltas`, which fills `delta` and marks the vertices it moves (`w = 1`): those are left
 * as they are.
 *
 * Against each candidate triangle: the side the vertex is on is the side it was on at the start of
 * the substep (so a vertex that went through is pushed back); if it is closer than its cloth's
 * thickness on that side, it is pushed out, by its share of the gap (its inverse mass against the
 * triangle's corners', half each for equal masses: the triangle's own vertices take the other half
 * when they meet this cloth from the other side), then Coulomb friction removes its share of the
 * sliding between the two, up to μ times the push. The corrections of all touching triangles are
 * averaged and capped at {@link SELF_MAX_CORRECTION}.
 */
export function selfCollisionDeltas(
  pos: Float32Array,
  prev: Float32Array,
  layout: WorldLayout,
  candidates: Uint32Array,
  delta: Float32Array,
): void {
  const { triangles, vertexParams, triangleBoundary } = layout;
  const stride = SELF_CANDIDATES + 1;
  for (let v = 0; v < layout.vertexCount; v++) {
    const count = candidates[stride * v];
    const wv = pos[4 * v + 3];
    if (count === 0 || !(wv > 0)) continue;
    // Part of a crossing (marked by untangleDeltas): no contact holds it on the side it went to.
    if (delta[4 * v + 3] > 0) continue;
    const thickness = vertexParams[4 * v + 1];
    const mu = vertexParams[4 * v + 2];
    const x = pos[4 * v];
    const y = pos[4 * v + 1];
    const z = pos[4 * v + 2];
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let active = 0;
    for (let k = 0; k < count; k++) {
      const t = candidates[stride * v + 1 + k];
      const [a, b, c] = [triangles[4 * t], triangles[4 * t + 1], triangles[4 * t + 2]];
      if (!unitNormal(pos, a, b, c, normal)) continue;
      closestOnTriangle(x, y, z, pos, a, b, c, closest);
      // Which side the vertex was on at the start of the substep.
      const { u, v: bv, w } = closest;
      const qpx = u * prev[4 * a] + bv * prev[4 * b] + w * prev[4 * c];
      const qpy = u * prev[4 * a + 1] + bv * prev[4 * b + 1] + w * prev[4 * c + 1];
      const qpz = u * prev[4 * a + 2] + bv * prev[4 * b + 2] + w * prev[4 * c + 2];
      let side = 0;
      if (unitNormal(prev, a, b, c, prevNormal)) {
        const s =
          (prev[4 * v] - qpx) * prevNormal[0] +
          (prev[4 * v + 1] - qpy) * prevNormal[1] +
          (prev[4 * v + 2] - qpz) * prevNormal[2];
        side = s > 0 ? 1 : s < 0 ? -1 : 0;
      }
      const rx = x - closest.x;
      const ry = y - closest.y;
      const rz = z - closest.z;
      const along = rx * normal[0] + ry * normal[1] + rz * normal[2];
      if (side === 0) side = along >= 0 ? 1 : -1;
      const signed = side * along; // distance on the vertex's own side (negative: went through)
      const lateral = Math.hypot(
        rx - along * normal[0],
        ry - along * normal[1],
        rz - along * normal[2],
      );
      const interior = u > SELF_INTERIOR && bv > SELF_INTERIOR && w > SELF_INTERIOR;
      // Beside a boundary edge (a hem), the triangle counts as reaching on by the thickness, so a
      // vertex can't slip around the edge and drag its own edges through the triangle.
      const edges = triangleBoundary[t];
      const hem =
        ((edges & 1) !== 0 && w <= SELF_INTERIOR) ||
        ((edges & 2) !== 0 && u <= SELF_INTERIOR) ||
        ((edges & 4) !== 0 && bv <= SELF_INTERIOR);
      let dx: number;
      let dy: number;
      let dz: number;
      let push: number;
      if (interior || signed < 0 || (hem && lateral <= thickness)) {
        // Over the triangle (or just past its hem), or through it near an edge: push along the
        // normal, to the vertex's side.
        if (!interior && lateral > thickness) continue;
        if (signed >= thickness) continue;
        push = thickness - signed;
        dx = side * normal[0];
        dy = side * normal[1];
        dz = side * normal[2];
      } else {
        // Beside an edge or a corner, on its side: push away from the closest point.
        const len = Math.hypot(rx, ry, rz);
        if (len >= thickness) continue;
        push = thickness - len;
        if (len > 1e-9) {
          dx = rx / len;
          dy = ry / len;
          dz = rz / len;
        } else {
          dx = side * normal[0];
          dy = side * normal[1];
          dz = side * normal[2];
        }
      }
      const wt = (pos[4 * a + 3] + pos[4 * b + 3] + pos[4 * c + 3]) / 3;
      const share = wv / (wv + wt);
      let cx = share * push * dx;
      let cy = share * push * dy;
      let cz = share * push * dz;
      // Friction: the sliding between the vertex and the triangle's point over the substep.
      const mx = x + cx - prev[4 * v] - (closest.x - qpx);
      const my = y + cy - prev[4 * v + 1] - (closest.y - qpy);
      const mz = z + cz - prev[4 * v + 2] - (closest.z - qpz);
      const mn = mx * dx + my * dy + mz * dz;
      const tx = mx - mn * dx;
      const ty = my - mn * dy;
      const tz = mz - mn * dz;
      const slide = Math.hypot(tx, ty, tz);
      if (slide > 0) {
        const f = share * Math.min(1, (mu * push) / slide);
        cx -= f * tx;
        cy -= f * ty;
        cz -= f * tz;
      }
      sx += cx;
      sy += cy;
      sz += cz;
      active++;
    }
    if (active === 0) continue;
    sx /= active;
    sy /= active;
    sz /= active;
    const len = Math.hypot(sx, sy, sz);
    const scale = len > SELF_MAX_CORRECTION ? SELF_MAX_CORRECTION / len : 1;
    delta[4 * v] = sx * scale;
    delta[4 * v + 1] = sy * scale;
    delta[4 * v + 2] = sz * scale;
  }
}
