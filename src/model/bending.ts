/**
 * Bending stencils: one per interior edge, the two triangles that share it. See the guide's
 * "Bending" chapter and the reference's solver page.
 */
import { dihedralAngle } from '../sim/bend';

/** Per-edge bending data for one cloth. */
export interface BendingStencils {
  /** Number of stencils (interior edges). */
  readonly count: number;
  /**
   * Four vertex indices per stencil `[p0, p1, p2, p3]`: the shared edge `p0 → p1` as triangle A
   * (`p0, p1, p2`) runs along it, and the far corners of triangle A (`p2`) and triangle B (`p3`).
   */
  readonly indices: Uint32Array;
  /** Angle the hinge bends back towards, radians (0 = flat). */
  readonly restAngle: Float32Array;
  /**
   * Hinge weight `|e|² / (A₁ + A₂)`, the Discrete Shells weight (Grinspun et al. 2003) without its
   * factor 3, so that `½·B·Σ weight·θ²` is the plate energy `½·B·∫κ² dA` with the bending stiffness
   * `B` in N·m (checked on rolled cylinders in `bending.test.ts`). It makes the bending stiffness a
   * property of the fabric, whatever the mesh's resolution.
   */
  readonly weight: Float32Array;
}

/**
 * Finds every edge shared by two triangles and builds its stencil. Boundary edges (one triangle)
 * have no hinge; edges shared by more than two triangles (non-manifold) keep the first pair only.
 * `restBending` as in `ClothSpec.restBending`: a mask keeps the rest angle of hinges whose edge has
 * both ends marked.
 */
export function buildBendingStencils(
  positions: Float32Array,
  triangles: Uint32Array,
  restBending: 'flat' | 'mesh' | Uint8Array,
): BendingStencils {
  const triangleCount = triangles.length / 3;
  const vertexCount = positions.length / 3;
  // First triangle seen on each undirected edge: key → (triangle, opposite corner, edge from, to).
  const firstSeen = new Map<number, [number, number, number, number]>();
  const stencils: number[] = [];
  const key = (a: number, b: number) => Math.min(a, b) * vertexCount + Math.max(a, b);
  const done = new Set<number>();
  for (let t = 0; t < triangleCount; t++) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[3 * t + k];
      const b = triangles[3 * t + ((k + 1) % 3)];
      const c = triangles[3 * t + ((k + 2) % 3)];
      const id = key(a, b);
      const first = firstSeen.get(id);
      if (!first) {
        firstSeen.set(id, [t, c, a, b]);
      } else if (!done.has(id)) {
        done.add(id);
        const [, p2, p0, p1] = first;
        stencils.push(p0, p1, p2, c);
      }
    }
  }
  const count = stencils.length / 4;
  const indices = Uint32Array.from(stencils);
  const restAngle = new Float32Array(count);
  const weight = new Float32Array(count);
  for (let s = 0; s < count; s++) {
    const [p0, p1, p2, p3] = indices.subarray(4 * s, 4 * s + 4);
    const v = (i: number) =>
      [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]] as const;
    const e = Math.hypot(...v(p1).map((x, i) => x - v(p0)[i]));
    const area = (a: number, b: number, c: number) => {
      const u = v(b).map((x, i) => x - v(a)[i]);
      const w = v(c).map((x, i) => x - v(a)[i]);
      return (
        Math.hypot(
          u[1] * w[2] - u[2] * w[1],
          u[2] * w[0] - u[0] * w[2],
          u[0] * w[1] - u[1] * w[0],
        ) / 2
      );
    };
    weight[s] = (e * e) / (area(p0, p1, p2) + area(p1, p0, p3));
    const keep =
      restBending === 'mesh' ||
      (restBending instanceof Uint8Array && restBending[p0] !== 0 && restBending[p1] !== 0);
    restAngle[s] = keep ? dihedralAngle(positions, 3, p0, p1, p2, p3) : 0;
  }
  return { count, indices, restAngle, weight };
}
