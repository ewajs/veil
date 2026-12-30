import { NO_ANCHOR } from './attachments';
import { buildSelfGrid, type SelfGrid } from '../sim/selfCollision';
import type { ClothModel, ConstraintSet } from './cloth';
import { findRestTangled } from './restTangle';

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
 * One kind of constraint for the whole world: every cloth's constraints of color `c` sit together in
 * color run `c`, so one dispatch per color solves them all.
 */
export interface MergedConstraints {
  /** Number of constraints. */
  readonly count: number;
  /** Four world vertex indices per constraint (unused slots 0), for `array<vec4<u32>>`. */
  readonly indices: Uint32Array<ArrayBuffer>;
  /** Four floats of rest data per constraint (see {@link ConstraintSet.rest}). */
  readonly rest: Float32Array<ArrayBuffer>;
  /** Four floats of compliance and damping per constraint (see {@link ConstraintSet.compliance}). */
  readonly compliance: Float32Array<ArrayBuffer>;
  /** Color `c` is constraints `colorStart[c] .. colorStart[c + 1]`. */
  readonly colorStart: Uint32Array;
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
  /** Pinned vertices of every cloth together. */
  readonly pinCount: number;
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
  /**
   * `[drag, lift, innerWind, 0]` per cloth, from its material (at least one entry, for GPU binding).
   */
  readonly clothParams: Float32Array<ArrayBuffer>;
  /**
   * `[damping, thickness, friction, attachment distance]` per vertex, from its cloth's material and
   * attachments (0 for padding).
   */
  readonly vertexParams: Float32Array<ArrayBuffer>;
  /** World index of each vertex's long-range attachment anchor, or `NO_ANCHOR`. */
  readonly vertexAnchor: Uint32Array<ArrayBuffer>;
  /** Stretch constraints of every cloth, merged by color. */
  readonly stretch: MergedConstraints;
  /** Bending constraints of every cloth, merged by color. */
  readonly bend: MergedConstraints;
  /**
   * Per vertex: its cloth's position in `ranges` plus one when the cloth self-collides, 0 when it
   * doesn't (and for padding).
   */
  readonly selfCloth: Uint32Array<ArrayBuffer>;
  /**
   * 1 per vertex that takes part in a crossing the rest shape is sewn with where pieces meet (see
   * `findRestTangled`), which untangling leaves alone; else 0.
   */
  readonly restTangled: Uint32Array<ArrayBuffer>;
  /**
   * Per triangle, which of its edges are on the cloth's boundary (a hem, an opening): bit 0 for the
   * edge from its first corner to its second, bit 1 second to third, bit 2 third to first.
   */
  readonly triangleBoundary: Uint32Array<ArrayBuffer>;
  /** The self-collision grid. */
  readonly selfGrid: SelfGrid;
}

/** Merges one kind of constraint of every cloth by color, offsetting vertex indices. */
function mergeConstraints(
  sets: readonly ConstraintSet[],
  ranges: readonly ClothRange[],
): MergedConstraints {
  const count = sets.reduce((n, s) => n + s.count, 0);
  const colors = Math.max(0, ...sets.map((s) => s.colorStart.length - 1));
  const indices = new Uint32Array(4 * count);
  const rest = new Float32Array(4 * count);
  const compliance = new Float32Array(4 * count);
  const colorStart = new Uint32Array(colors + 1);
  let n = 0;
  for (let c = 0; c < colors; c++) {
    colorStart[c] = n;
    sets.forEach((set, cloth) => {
      if (c + 1 >= set.colorStart.length) return;
      const v0 = ranges[cloth].vertexStart;
      for (let k = set.colorStart[c]; k < set.colorStart[c + 1]; k++, n++) {
        for (let a = 0; a < set.arity; a++)
          indices[4 * n + a] = v0 + set.indices[set.arity * k + a];
        rest.set(set.rest.subarray(4 * k, 4 * k + 4), 4 * n);
        compliance.set(set.compliance.subarray(4 * k, 4 * k + 4), 4 * n);
      }
    });
  }
  colorStart[colors] = n;
  return { count, indices, rest, compliance, colorStart };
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
  const vertexParams = new Float32Array(4 * vertexCount);
  const vertexAnchor = new Uint32Array(Math.max(1, vertexCount)).fill(NO_ANCHOR);
  const clothParams = new Float32Array(4 * Math.max(1, models.length));
  models.forEach((m, c) =>
    clothParams.set([m.material.drag, m.material.lift, m.material.innerWind], 4 * c),
  );
  const triangles = new Uint32Array(4 * triangleCount);
  const vertexTriangleStart = new Uint32Array(vertexCount + 1);
  const vertexTriangles = new Uint32Array(3 * triangleCount);
  const selfCloth = new Uint32Array(Math.max(1, vertexCount));
  const triangleBoundary = new Uint32Array(Math.max(1, triangleCount));

  models.forEach((m, c) => {
    const { vertexStart: v0, triangleStart: t0 } = ranges[c];
    for (let v = 0; v < m.vertexCount; v++) {
      restState.set(m.restPositions.subarray(3 * v, 3 * v + 3), 4 * (v0 + v));
      restState[4 * (v0 + v) + 3] = m.invMass[v];
      const anchor = m.attachments.anchor[v];
      vertexParams.set(
        [m.material.damping, m.material.thickness, m.material.friction, m.attachments.distance[v]],
        4 * (v0 + v),
      );
      if (anchor !== NO_ANCHOR) vertexAnchor[v0 + v] = v0 + anchor;
      if (m.selfCollision) selfCloth[v0 + v] = c + 1;
    }
    const uses = new Map<number, number>();
    const key = (i: number, j: number) => Math.min(i, j) * m.vertexCount + Math.max(i, j);
    for (let t = 0; t < m.triangleCount; t++) {
      for (let k = 0; k < 3; k++) triangles[4 * (t0 + t) + k] = v0 + m.triangles[3 * t + k];
      triangles[4 * (t0 + t) + 3] = c;
      for (let k = 0; k < 3; k++) {
        const e = key(m.triangles[3 * t + k], m.triangles[3 * t + ((k + 1) % 3)]);
        uses.set(e, (uses.get(e) ?? 0) + 1);
      }
    }
    for (let t = 0; t < m.triangleCount; t++) {
      for (let k = 0; k < 3; k++) {
        const e = key(m.triangles[3 * t + k], m.triangles[3 * t + ((k + 1) % 3)]);
        if (uses.get(e) === 1) triangleBoundary[t0 + t] |= 1 << k;
      }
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
    pinCount: models.reduce((n, m) => n + m.pinned.length, 0),
    ranges,
    restState,
    triangles,
    vertexTriangleStart,
    vertexTriangles,
    vertexParams,
    vertexAnchor,
    clothParams,
    stretch: mergeConstraints(
      models.map((m) => m.stretch),
      ranges,
    ),
    bend: mergeConstraints(
      models.map((m) => m.bend),
      ranges,
    ),
    selfCloth,
    restTangled: findRestTangled(
      restState,
      triangles,
      selfCloth,
      vertexCount,
      vertexTriangleStart,
      vertexTriangles,
    ),
    triangleBoundary,
    selfGrid: buildSelfGrid(restState, triangles, vertexParams, selfCloth),
  };
}
