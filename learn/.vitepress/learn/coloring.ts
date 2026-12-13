/**
 * The graph coloring Veil's model build computes, on a small grid, for the guide's "Solving in
 * parallel" chapter.
 */
import { buildClothModel } from '../../../src/model/cloth';
import { createGrid } from '../../../src/meshes/grid';

/** One constraint, as the vertices it touches and the color it got. */
export interface ColoredConstraint {
  readonly vertices: readonly number[];
  readonly color: number;
}

/** A colored grid. */
export interface ColoredGrid {
  /** `[x, y]` per vertex, meters (the grid lies in the xy plane). */
  readonly positions: readonly (readonly [number, number])[];
  readonly constraints: readonly ColoredConstraint[];
  /** Number of colors: dispatches per substep for this kind of constraint. */
  readonly colors: number;
}

/**
 * Colors the stretch constraints (one per triangle) or the bending constraints (one per interior
 * edge) of a 1 m grid with `cells` × `cells` cells and its top corners pinned.
 */
export function colorGrid(cells: number, kind: 'stretch' | 'bend'): ColoredGrid {
  const g = createGrid({ width: 1, height: 1, columns: cells, rows: cells, center: [0, 0, 0] });
  const top = cells * g.stride;
  const model = buildClothModel({
    positions: g.positions,
    triangles: g.triangles,
    uvs: g.uvs,
    pinned: Uint32Array.from([top, top + cells]),
  });
  const set = kind === 'stretch' ? model.stretch : model.bend;
  const constraints: ColoredConstraint[] = [];
  for (let c = 0; c + 1 < set.colorStart.length; c++) {
    for (let n = set.colorStart[c]; n < set.colorStart[c + 1]; n++) {
      constraints.push({
        vertices: Array.from(set.indices.subarray(set.arity * n, set.arity * n + set.arity)),
        color: c,
      });
    }
  }
  const positions = Array.from(
    { length: model.vertexCount },
    (_, v) => [g.positions[3 * v], g.positions[3 * v + 1]] as const,
  );
  return { positions, constraints, colors: set.colorStart.length - 1 };
}
