/**
 * Long-range attachments (Kim, Chentanez and Müller 2012): each vertex is tied to its nearest pinned
 * vertex by a maximum distance, how far apart they are along the fabric at rest. See the guide's
 * "Holding and grabbing" chapter.
 */

/** Marks a vertex with no attachment (no pinned vertex reachable, or attachments off). */
export const NO_ANCHOR = 0xffffffff;

/** Each vertex's nearest pinned vertex and the distance to it along the fabric. */
export interface Attachments {
  /** Local index of the nearest pinned vertex, or {@link NO_ANCHOR}. */
  readonly anchor: Uint32Array;
  /** Most it may be from it: the distance along the mesh's edges at rest, plus any slack (meters). */
  readonly distance: Float32Array;
}

/**
 * Finds every vertex's nearest pinned vertex along the mesh (Dijkstra from all pinned vertices at
 * once, over the edges). Paths along edges are a little longer than the true distance across the
 * fabric when they zigzag, which only leaves the cloth a little slack; never too little.
 *
 * @param pinned Whether each vertex is pinned.
 * @param slack Extra length allowed, as a fraction of the distance (0 ties tightly).
 */
export function buildAttachments(
  positions: Float32Array,
  triangles: Uint32Array,
  pinned: (vertex: number) => boolean,
  slack = 0,
): Attachments {
  const n = positions.length / 3;
  const anchor = new Uint32Array(n).fill(NO_ANCHOR);
  const distance = new Float32Array(n);
  const best = new Float64Array(n).fill(Infinity);

  // Neighbor lists from the triangles' edges (each edge listed from both ends, duplicates harmless).
  const count = new Uint32Array(n + 1);
  for (const v of triangles) count[v + 1] += 2;
  for (let v = 0; v < n; v++) count[v + 1] += count[v];
  const fill = count.slice(0, n);
  const neighbors = new Uint32Array(count[n]);
  for (let t = 0; t < triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[t + k];
      neighbors[fill[a]++] = triangles[t + ((k + 1) % 3)];
      neighbors[fill[a]++] = triangles[t + ((k + 2) % 3)];
    }
  }

  const heap = new MinHeap();
  for (let v = 0; v < n; v++) {
    if (pinned(v)) {
      best[v] = 0;
      anchor[v] = v;
      heap.push(0, v);
    }
  }
  while (heap.size > 0) {
    const [d, v] = heap.pop();
    if (d > best[v]) continue;
    for (let i = count[v]; i < count[v + 1]; i++) {
      const u = neighbors[i];
      const e = Math.hypot(
        positions[3 * u] - positions[3 * v],
        positions[3 * u + 1] - positions[3 * v + 1],
        positions[3 * u + 2] - positions[3 * v + 2],
      );
      if (d + e < best[u]) {
        best[u] = d + e;
        anchor[u] = anchor[v];
        heap.push(d + e, u);
      }
    }
  }
  for (let v = 0; v < n; v++) {
    distance[v] = anchor[v] === NO_ANCHOR ? 0 : best[v] * (1 + slack);
    // Pinned vertices need no attachment of their own.
    if (pinned(v)) anchor[v] = NO_ANCHOR;
  }
  return { anchor, distance };
}

/** A binary min-heap of `(key, value)` pairs. */
class MinHeap {
  #keys: number[] = [];
  #values: number[] = [];

  get size(): number {
    return this.#keys.length;
  }

  push(key: number, value: number): void {
    const k = this.#keys;
    const v = this.#values;
    k.push(key);
    v.push(value);
    let i = k.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (k[parent] <= k[i]) break;
      this.#swap(i, parent);
      i = parent;
    }
  }

  pop(): [number, number] {
    const k = this.#keys;
    const v = this.#values;
    const top: [number, number] = [k[0], v[0]];
    const lastKey = k.pop()!;
    const lastValue = v.pop()!;
    if (k.length > 0) {
      k[0] = lastKey;
      v[0] = lastValue;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        this.#swap(i, m);
        i = m;
      }
    }
    return top;
  }

  #swap(a: number, b: number): void {
    const k = this.#keys;
    const v = this.#values;
    [k[a], k[b]] = [k[b], k[a]];
    [v[a], v[b]] = [v[b], v[a]];
  }
}
