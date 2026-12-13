import { DEFAULT_MATERIAL, type ClothSpec, type Material } from '../types';

/**
 * One cloth's simulation data, built once from its {@link ClothSpec} on the CPU. Both the CPU
 * reference and the GPU world use exactly these arrays (the GPU uploads them), so the two start from
 * identical data.
 */
export interface ClothModel {
  /** Number of vertices. */
  readonly vertexCount: number;
  /** Number of triangles. */
  readonly triangleCount: number;
  /** Rest positions, `[x, y, z]` per vertex, meters. */
  readonly restPositions: Float32Array;
  /** Inverse mass per vertex, 1/kg; 0 for pinned vertices (they never move). */
  readonly invMass: Float32Array;
  /** Triangle vertex indices, three per triangle. */
  readonly triangles: Uint32Array;
  /**
   * Vertex → triangle adjacency in compressed rows: the triangles touching vertex `v` are
   * `vertexTriangles[vertexTriangleStart[v] .. vertexTriangleStart[v + 1]]`. Lets each vertex gather
   * from its triangles (normals, wind forces) without two GPU threads writing the same vertex.
   */
  readonly vertexTriangleStart: Uint32Array;
  /** See {@link ClothModel.vertexTriangleStart}. */
  readonly vertexTriangles: Uint32Array;
  /** The material with every default filled in. */
  readonly material: Required<Material>;
}

/** Twice the area of triangle `(a, b, c)` in `p` (the length of the cross product of two edges). */
export function doubleArea(p: ArrayLike<number>, a: number, b: number, c: number): number {
  const e1x = p[3 * b] - p[3 * a];
  const e1y = p[3 * b + 1] - p[3 * a + 1];
  const e1z = p[3 * b + 2] - p[3 * a + 2];
  const e2x = p[3 * c] - p[3 * a];
  const e2y = p[3 * c + 1] - p[3 * a + 1];
  const e2z = p[3 * c + 2] - p[3 * a + 2];
  const nx = e1y * e2z - e1z * e2y;
  const ny = e1z * e2x - e1x * e2z;
  const nz = e1x * e2y - e1y * e2x;
  return Math.hypot(nx, ny, nz);
}

/**
 * Validates a cloth and builds its {@link ClothModel}.
 *
 * Mass is lumped: each triangle's mass (area × density) is shared equally by its three vertices.
 *
 * @throws If the arrays have the wrong length, an index is out of range or a triangle has no area.
 */
export function buildClothModel(spec: ClothSpec): ClothModel {
  const { positions, triangles } = spec;
  if (positions.length === 0 || positions.length % 3 !== 0) {
    throw new Error('[veil] positions must hold x, y, z for at least one vertex');
  }
  if (triangles.length === 0 || triangles.length % 3 !== 0) {
    throw new Error('[veil] triangles must hold three indices for at least one triangle');
  }
  const vertexCount = positions.length / 3;
  const triangleCount = triangles.length / 3;
  const material = { ...DEFAULT_MATERIAL, ...spec.material };
  if (!(material.density > 0)) throw new Error('[veil] material.density must be positive');

  const mass = new Float64Array(vertexCount);
  const degree = new Uint32Array(vertexCount);
  for (let t = 0; t < triangleCount; t++) {
    const a = triangles[3 * t];
    const b = triangles[3 * t + 1];
    const c = triangles[3 * t + 2];
    if (a >= vertexCount || b >= vertexCount || c >= vertexCount) {
      throw new Error(`[veil] triangle ${t} refers to a vertex that does not exist`);
    }
    const area = doubleArea(positions, a, b, c) / 2;
    if (!(area > 0)) throw new Error(`[veil] triangle ${t} has no area`);
    const share = (area * material.density) / 3;
    mass[a] += share;
    mass[b] += share;
    mass[c] += share;
    degree[a]++;
    degree[b]++;
    degree[c]++;
  }

  const invMass = new Float32Array(vertexCount);
  for (let v = 0; v < vertexCount; v++) invMass[v] = mass[v] > 0 ? 1 / mass[v] : 0;
  for (const v of spec.pinned ?? []) {
    if (v >= vertexCount) throw new Error(`[veil] pinned vertex ${v} does not exist`);
    invMass[v] = 0;
  }

  const vertexTriangleStart = new Uint32Array(vertexCount + 1);
  for (let v = 0; v < vertexCount; v++) {
    vertexTriangleStart[v + 1] = vertexTriangleStart[v] + degree[v];
  }
  const vertexTriangles = new Uint32Array(3 * triangleCount);
  const fill = vertexTriangleStart.slice(0, vertexCount);
  for (let t = 0; t < triangleCount; t++) {
    for (let k = 0; k < 3; k++) vertexTriangles[fill[triangles[3 * t + k]]++] = t;
  }

  return {
    vertexCount,
    triangleCount,
    restPositions: Float32Array.from(positions),
    invMass,
    triangles: Uint32Array.from(triangles),
    vertexTriangleStart,
    vertexTriangles,
    material,
  };
}
