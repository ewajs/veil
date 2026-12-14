/**
 * Two sheets with a patch of the upper one pulled through the lower one, for the guide's
 * "Self-collision" chapter: with untangling they come apart, without it they stay crossed.
 */
import { createCpuWorld } from '../../../src/cpu/CpuWorld';
import type { ClothSpec } from '../../../src/types';
import { crossingEdgesOfAll } from '../../../test/crossings';
import { tangledSheets } from '../../../test/scenes';

/** Cells along each side of a sheet (24 cm, so 2.4 cm cells: light enough for the page). */
export const TANGLE_CELLS = 10;
/** Side of a sheet, meters. */
export const TANGLE_SIZE = 0.24;

/** The two sheets, lower first. */
export function tangleSheets(): [ClothSpec, ClothSpec] {
  return tangledSheets(TANGLE_CELLS, TANGLE_SIZE);
}

/** Edges of either sheet that pass through a triangle of either, for the sheets' positions. */
export function tangleCrossings(specs: readonly ClothSpec[], positions: Float32Array[]): number {
  return crossingEdgesOfAll(specs.map((s, i) => [s.triangles, positions[i]]));
}

/** Crossing edges at the start and after `seconds`, with or without untangling, no gravity. */
export function crossingsAfter(untangle: boolean, seconds: number): [number, number] {
  const specs = tangleSheets();
  const world = createCpuWorld({ gravity: [0, 0, 0], untangle });
  const cloths = specs.map((s) => world.addCloth(s));
  const count = () =>
    tangleCrossings(
      specs,
      cloths.map((c) => world.positions(c)),
    );
  const start = count();
  for (let f = 0; f < Math.round(seconds * 60); f++) world.step(1 / 60);
  return [start, count()];
}
