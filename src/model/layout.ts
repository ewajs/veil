import type { ClothModel } from './cloth';

/**
 * Each cloth's first vertex sits at a multiple of this many vertices in the world's buffers. At
 * 12 bytes per packed output vertex that is 768 bytes, a multiple of WebGPU's 256-byte alignment for
 * buffer offsets, so a renderer can bind or copy one cloth's range on its own. The gap is filled with
 * still, massless padding vertices that no triangle uses.
 */
export const VERTEX_ALIGNMENT = 64;

/** Where one cloth's data lives inside the world's merged arrays. */
export interface ClothRange {
  /** Index of the cloth's first vertex in the world. */
  readonly vertexStart: number;
  /** Number of vertices (without padding). */
  readonly vertexCount: number;
  /** Index of the cloth's first triangle in the world. */
  readonly triangleStart: number;
  /** Number of triangles. */
  readonly triangleCount: number;
}

/**
 * Every cloth of a world merged into one set of structure-of-arrays buffers, so each simulation pass
 * is one GPU dispatch however many cloths there are. Indices are global (world vertex and triangle
 * numbers).
 */
export interface WorldLayout {
  /** Total vertices, padding included. */
  readonly vertexCount: number;
  /** Total triangles. */
  readonly triangleCount: number;
  /** One range per cloth, in the order given. */
  readonly ranges: readonly ClothRange[];
  /** Rest state, `[x, y, z, invMass]` per vertex. */
  readonly restState: Float32Array<ArrayBuffer>;
  /** `[i, j, k, cloth]` per triangle: three world vertex indices and the cloth's position in `ranges`. */
  readonly triangles: Uint32Array;
  /** Vertex → triangle adjacency (see {@link ClothModel.vertexTriangleStart}), world indices. */
  readonly vertexTriangleStart: Uint32Array;
  /** See {@link WorldLayout.vertexTriangleStart}. */
  readonly vertexTriangles: Uint32Array;
}

/** Rounds `n` up to a multiple of `step`. */
export function alignUp(n: number, step: number): number {
  return Math.ceil(n / step) * step;
}

/** Merges cloth models into one {@link WorldLayout}. */
export function buildLayout(models: readonly ClothModel[]): WorldLayout {
  const ranges: ClothRange[] = [];
  let vertexCount = 0;
  let triangleCount = 0;
  for (const m of models) {
    ranges.push({
      vertexStart: vertexCount,
      vertexCount: m.vertexCount,
      triangleStart: triangleCount,
      triangleCount: m.triangleCount,
    });
    vertexCount = alignUp(vertexCount + m.vertexCount, VERTEX_ALIGNMENT);
    triangleCount += m.triangleCount;
  }

  const restState = new Float32Array(4 * vertexCount);
  const triangles = new Uint32Array(4 * triangleCount);
  const vertexTriangleStart = new Uint32Array(vertexCount + 1);
  const vertexTriangles = new Uint32Array(3 * triangleCount);

  models.forEach((m, c) => {
    const { vertexStart: v0, triangleStart: t0 } = ranges[c];
    for (let v = 0; v < m.vertexCount; v++) {
      restState.set(m.restPositions.subarray(3 * v, 3 * v + 3), 4 * (v0 + v));
      restState[4 * (v0 + v) + 3] = m.invMass[v];
    }
    for (let t = 0; t < m.triangleCount; t++) {
      for (let k = 0; k < 3; k++) triangles[4 * (t0 + t) + k] = v0 + m.triangles[3 * t + k];
      triangles[4 * (t0 + t) + 3] = c;
    }
  });

  // Adjacency: cloths are already in vertex order, so walk vertices and append each one's triangles.
  let cursor = 0;
  let cloth = 0;
  for (let v = 0; v < vertexCount; v++) {
    vertexTriangleStart[v] = cursor;
    while (cloth < models.length && v >= ranges[cloth].vertexStart + ranges[cloth].vertexCount) {
      cloth++;
    }
    const r = ranges[cloth];
    if (r && v >= r.vertexStart) {
      const m = models[cloth];
      const local = v - r.vertexStart;
      for (let k = m.vertexTriangleStart[local]; k < m.vertexTriangleStart[local + 1]; k++) {
        vertexTriangles[cursor++] = r.triangleStart + m.vertexTriangles[k];
      }
    }
  }
  vertexTriangleStart[vertexCount] = cursor;

  return {
    vertexCount,
    triangleCount,
    ranges,
    restState,
    triangles,
    vertexTriangleStart,
    vertexTriangles,
  };
}
