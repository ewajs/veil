import { DEFAULT_MATERIAL, type ClothSpec, type Material } from '../types';
import { buildAttachments, NO_ANCHOR, type Attachments } from './attachments';
import { buildBendingStencils } from './bending';

/** Smallest bending multiplier a hinge gets, so `bendScale` 0 keeps its compliance finite. */
const MIN_BEND_SCALE = 1e-9;
import { colorConstraints } from './coloring';
import { buildStretchRest } from './stretch';

/**
 * One kind of constraint of a cloth, ready to solve: reordered by color, with everything a solve
 * needs per constraint precomputed.
 */
export interface ConstraintSet {
  /** Number of constraints. */
  readonly count: number;
  /** Vertices per constraint (3 for stretch, 4 for bending). */
  readonly arity: number;
  /** `arity` local vertex indices per constraint, in color order. */
  readonly indices: Uint32Array;
  /** Four floats of rest data per constraint (meaning depends on the kind; see the kernels). */
  readonly rest: Float32Array;
  /** Four floats of compliance and damping per constraint (see the kernels). */
  readonly compliance: Float32Array;
  /** Color `c` is constraints `colorStart[c] .. colorStart[c + 1]`. */
  readonly colorStart: Uint32Array;
}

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
  /** Inverse mass per vertex, 1/kg; 0 for pinned vertices (nothing pushes them). */
  readonly invMass: Float32Array;
  /** The pinned vertices, in the spec's order. */
  readonly pinned: Uint32Array;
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
  /**
   * Stretch: one constraint per triangle. `rest` is the inverse rest matrix `[a, b, c, d]`;
   * `compliance` is `[warp, weft, shear]` compliance divided by the triangle's rest area, then the
   * internal damping time.
   */
  readonly stretch: ConstraintSet;
  /**
   * Bending: one constraint per interior edge, vertices `[p0, p1, p2, p3]` (see `BendingStencils`).
   * `rest` is `[restAngle, 0, 0, 0]`; `compliance` is `[bendCompliance / weight, internalDamping, 0, 0]`.
   */
  readonly bend: ConstraintSet;
  /**
   * Long-range attachments: each vertex's nearest pinned vertex (local index, or `NO_ANCHOR` when it
   * has none or attachments are off) and the most it may be from it, meters.
   */
  readonly attachments: Attachments;
  /** Whether the cloth collides with itself and with the world's other self-colliding cloths. */
  readonly selfCollision: boolean;
}

/** Reorders `arity`-wide rows of `data` (`width` values per row) by `order`. */
function reorder<T extends Float32Array | Uint32Array>(
  data: T,
  width: number,
  order: Uint32Array,
): T {
  const out = new (data.constructor as new (n: number) => T)(data.length);
  for (let n = 0; n < order.length; n++) {
    out.set(data.subarray(width * order[n], width * order[n] + width), width * n);
  }
  return out;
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
  // Fields left out, or given as undefined, take the default.
  const given = Object.entries(spec.material ?? {}).filter(([, value]) => value !== undefined);
  const material: Required<Material> = { ...DEFAULT_MATERIAL, ...Object.fromEntries(given) };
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

  for (const key of [
    'warpCompliance',
    'weftCompliance',
    'shearCompliance',
    'bendCompliance',
    'internalDamping',
    'damping',
    'drag',
    'lift',
    'thickness',
    'friction',
  ] as const) {
    if (!(material[key] >= 0)) throw new Error(`[veil] material.${key} must be zero or positive`);
  }
  if (!(material.innerWind >= 0 && material.innerWind <= 1)) {
    throw new Error('[veil] material.innerWind must be between 0 and 1');
  }
  const movable = (v: number) => invMass[v] > 0;

  // Stretch: one constraint per triangle.
  const stretchRest = buildStretchRest(positions, triangles, spec.uvs, material.grainAngle);
  const stretchCompliance = new Float32Array(4 * triangleCount);
  for (let t = 0; t < triangleCount; t++) {
    const a = stretchRest.area[t];
    stretchCompliance.set(
      [
        material.warpCompliance / a,
        material.weftCompliance / a,
        material.shearCompliance / a,
        material.internalDamping,
      ],
      4 * t,
    );
  }
  const stretchColors = colorConstraints(triangles, 3, movable, vertexCount);
  const stretch: ConstraintSet = {
    count: triangleCount,
    arity: 3,
    indices: reorder(Uint32Array.from(triangles), 3, stretchColors.order),
    rest: reorder(stretchRest.invRest, 4, stretchColors.order),
    compliance: reorder(stretchCompliance, 4, stretchColors.order),
    colorStart: stretchColors.colorStart,
  };

  // Bending: one constraint per interior edge.
  const restBending = spec.restBending ?? 'flat';
  if (restBending instanceof Uint8Array && restBending.length !== vertexCount) {
    throw new Error('[veil] restBending: a mask needs one entry per vertex');
  }
  const bendScale = spec.bendScale;
  if (bendScale) {
    if (bendScale.length !== vertexCount) {
      throw new Error('[veil] bendScale needs one entry per vertex');
    }
    for (let v = 0; v < vertexCount; v++) {
      if (!(bendScale[v] >= 0) || !Number.isFinite(bendScale[v])) {
        throw new Error(`[veil] bendScale[${v}] must be zero or positive`);
      }
    }
  }
  const stencils = buildBendingStencils(positions, triangles, restBending);
  const bendRest = new Float32Array(4 * stencils.count);
  const bendCompliance = new Float32Array(4 * stencils.count);
  for (let s = 0; s < stencils.count; s++) {
    bendRest[4 * s] = stencils.restAngle[s];
    // Stiffness × scale is compliance ÷ scale. A scale of 0 (a free hinge) is floored so the
    // compliance stays finite: shaders can't be trusted with infinities.
    const scale = bendScale
      ? Math.max(
          MIN_BEND_SCALE,
          (bendScale[stencils.indices[4 * s]] + bendScale[stencils.indices[4 * s + 1]]) / 2,
        )
      : 1;
    bendCompliance[4 * s] = material.bendCompliance / stencils.weight[s] / scale;
    bendCompliance[4 * s + 1] = material.internalDamping;
  }
  const bendColors = colorConstraints(stencils.indices, 4, movable, vertexCount);
  const bend: ConstraintSet = {
    count: stencils.count,
    arity: 4,
    indices: reorder(stencils.indices, 4, bendColors.order),
    rest: reorder(bendRest, 4, bendColors.order),
    compliance: reorder(bendCompliance, 4, bendColors.order),
    colorStart: bendColors.colorStart,
  };

  const slack = spec.attachments === true || spec.attachments === undefined ? 0 : spec.attachments;
  if (slack !== false && !(slack >= 0)) {
    throw new Error('[veil] attachments must be true, false or a slack of zero or more');
  }
  const attachments =
    slack === false
      ? {
          anchor: new Uint32Array(vertexCount).fill(NO_ANCHOR),
          distance: new Float32Array(vertexCount),
        }
      : buildAttachments(positions, triangles, (v) => invMass[v] === 0, slack);

  return {
    vertexCount,
    triangleCount,
    restPositions: Float32Array.from(positions),
    invMass,
    pinned: Uint32Array.from(spec.pinned ?? []),
    triangles: Uint32Array.from(triangles),
    vertexTriangleStart,
    vertexTriangles,
    material,
    stretch,
    bend,
    attachments,
    selfCollision: spec.selfCollision ?? true,
  };
}
