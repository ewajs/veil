/**
 * The patch of fabric a soft grab holds: the vertices within a radius of the grabbed one, measured
 * along the fabric at rest, each pulled towards where it sat relative to the grabbed vertex, harder
 * the closer it is. See the guide's "Holding and grabbing" chapter.
 */

/** The most vertices a grab patch holds (the nearest are kept). */
export const GRAB_PATCH_MAX = 256;

/**
 * How quickly a patch vertex at the grabbed vertex's side closes its gap to its goal, seconds: each
 * substep it moves `1 − exp(−dt · falloff / GRAB_PATCH_TIME)` of the way. Short, so the patch holds
 * like fingers rather than a spring; the falloff softens it towards the patch's edge.
 */
export const GRAB_PATCH_TIME = 0.0005;

/** A vertex with less than this share of its inverse mass at rest is held by a grab. */
export const HELD_SHARE = 0.999;

/** The vertices of a grab patch and how firmly each is held. */
export interface GrabPatch {
  /** Vertex indices (local to the cloth when built, world indices once placed in a world). */
  readonly vertices: Uint32Array;
  /** How firmly each is held, from 1 at the grabbed vertex to 0 at the radius: `1 − d/r`. */
  readonly falloff: Float32Array;
}

/**
 * Finds the vertices within `radius` of `vertex` along the mesh's edges at rest (a Dijkstra search
 * that stops at the radius), nearest first, at most {@link GRAB_PATCH_MAX}, the grabbed vertex
 * itself left out. Along the fabric rather than through space, so a grab on the front of a garment
 * doesn't take the back with it.
 */
export function buildGrabPatch(
  positions: Float32Array,
  triangles: Uint32Array,
  vertex: number,
  radius: number,
): GrabPatch {
  const best = new Map<number, number>([[vertex, 0]]);
  const done = new Set<number>();
  // Neighbors of the vertices reached so far, found from the triangles as the search grows.
  const neighbors = vertexNeighbors(triangles, positions.length / 3);
  const found: [number, number][] = [];
  for (;;) {
    // The patch is small: a linear scan for the nearest open vertex is simpler than a heap.
    let v = -1;
    let d = Infinity;
    for (const [u, du] of best) {
      if (!done.has(u) && du < d) [v, d] = [u, du];
    }
    if (v < 0 || d >= radius) break;
    done.add(v);
    if (v !== vertex) found.push([v, d]);
    for (const u of neighbors(v)) {
      const e = Math.hypot(
        positions[3 * u] - positions[3 * v],
        positions[3 * u + 1] - positions[3 * v + 1],
        positions[3 * u + 2] - positions[3 * v + 2],
      );
      if (d + e < (best.get(u) ?? Infinity)) best.set(u, d + e);
    }
  }
  const kept = found.slice(0, GRAB_PATCH_MAX);
  return {
    vertices: Uint32Array.from(kept, ([v]) => v),
    falloff: Float32Array.from(kept, ([, d]) => 1 - d / radius),
  };
}

/** A function listing each vertex's neighbors along the triangles' edges. */
function vertexNeighbors(triangles: Uint32Array, n: number): (v: number) => Iterable<number> {
  const start = new Uint32Array(n + 1);
  for (const v of triangles) start[v + 1] += 2;
  for (let v = 0; v < n; v++) start[v + 1] += start[v];
  const fill = start.slice(0, n);
  const list = new Uint32Array(start[n]);
  for (let t = 0; t < triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[t + k];
      list[fill[a]++] = triangles[t + ((k + 1) % 3)];
      list[fill[a]++] = triangles[t + ((k + 2) % 3)];
    }
  }
  return (v) => list.subarray(start[v], start[v + 1]);
}
