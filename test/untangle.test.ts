/**
 * Untangling (intersection contour minimization), on the CPU reference: the piercing test, the
 * direction of the pushes, and a crossing self-collision alone would keep.
 */
import { describe, expect, it } from 'vitest';
import { createCpuWorld } from '../src/cpu/CpuWorld';
import { createGrid } from '../src/meshes/grid';
import { buildClothModel } from '../src/model/cloth';
import { buildLayout } from '../src/model/layout';
import {
  allocateSelfCandidates,
  findSelfCandidates,
  SELF_CANDIDATES,
} from '../src/sim/selfCollision';
import { pierce, UNTANGLE_PATIENCE, UNTANGLE_STEP, untangleDeltas } from '../src/sim/untangle';
import type { ClothSpec } from '../src/types';
import { crossingEdgesOfAll, leastGapAbove } from './crossings';
import { run, tangledSheets, TANGLE_HEIGHT } from './scenes';

describe('pierce', () => {
  // A triangle in the y = 0 plane (counter-clockwise from +y), then the ends of segments.
  const pos = (...points: number[][]) => Float32Array.from(points.flatMap((p) => [...p, 1]));
  const triangle = [
    [0, 0, 0],
    [0, 0, -1],
    [-1, 0, 0],
  ];

  it('finds where a segment goes through, and the triangle normal', () => {
    const hit = pierce(pos(...triangle, [-0.2, 1, -0.2], [-0.2, -3, -0.2]), 3, 4, 0, 1, 2);
    expect(hit).not.toBeNull();
    expect(Math.abs(hit!.n[1])).toBeCloseTo(1, 6);
    expect(hit!.p[1]).toBeCloseTo(0, 6);
    expect(hit!.p[0]).toBeCloseTo(-0.2, 6);
    expect(Math.sign(hit!.da)).toBe(-Math.sign(hit!.db));
  });

  it('misses beside the triangle, and when both ends are on one side', () => {
    expect(pierce(pos(...triangle, [0.5, 1, 0.5], [0.5, -1, 0.5]), 3, 4, 0, 1, 2)).toBeNull();
    expect(pierce(pos(...triangle, [-0.2, 1, -0.2], [-0.2, 0.1, -0.2]), 3, 4, 0, 1, 2)).toBeNull();
  });
});

describe('untangling', () => {
  it('moves the pulled-through patch back up and the sheet it went through down', () => {
    const layout = buildLayout(tangledSheets().map((s) => buildClothModel(s)));
    const search = allocateSelfCandidates(layout);
    const { candidates } = search;
    const pos = layout.restState;
    findSelfCandidates(pos, new Float32Array(pos.length), layout, 1 / 120, search);
    const delta = new Float32Array(pos.length);
    untangleDeltas(pos, layout, candidates, SELF_CANDIDATES + 1, 1 / 600, delta);
    const upper = layout.ranges[1].vertexStart;
    // Net vertical push per sheet. A few vertices go the other way where the triangulated contour
    // bends inwards (shortening it there means moving outwards); measured 8 of 9 up, 12 of 16 down.
    const net = [0, 0];
    let marked = 0;
    for (let v = 0; v < layout.vertexCount; v++) {
      const push = Math.hypot(delta[4 * v], delta[4 * v + 1], delta[4 * v + 2]);
      if (delta[4 * v + 3] === 0) {
        expect(push).toBe(0);
        continue;
      }
      marked++;
      expect(push).toBeLessThan(UNTANGLE_STEP * (1 + 1e-6)); // 0 where its pushes cancel
      net[v >= upper ? 1 : 0] += delta[4 * v + 1];
    }
    expect(marked).toBeGreaterThan(20); // measured 31
    // Up for the patch, down for the sheet it pierces: the contour where they cut shrinks.
    expect(net[1]).toBeGreaterThan(5 * UNTANGLE_STEP);
    expect(net[0]).toBeLessThan(-5 * UNTANGLE_STEP);
  });

  it('leaves layers that do not cross alone', () => {
    const [lower, upper] = tangledSheets();
    upper.positions.forEach((_, i) => {
      if (i % 3 === 1) upper.positions[i] = TANGLE_HEIGHT + 0.004;
    });
    const layout = buildLayout([lower, upper].map((s) => buildClothModel(s)));
    const search = allocateSelfCandidates(layout);
    const { candidates } = search;
    const pos = layout.restState;
    findSelfCandidates(pos, new Float32Array(pos.length), layout, 1 / 120, search);
    expect(candidates[(SELF_CANDIDATES + 1) * 120]).toBeGreaterThan(0); // they are close
    const delta = new Float32Array(pos.length);
    untangleDeltas(pos, layout, candidates, SELF_CANDIDATES + 1, 1 / 600, delta);
    expect(delta.every((x) => x === 0)).toBe(true);
  });

  /**
   * The strongest push, before and after `seconds` of the same crossing, in steps, for a cloth held
   * in `posed` positions.
   */
  const strongest = (specs: ClothSpec[], posed: Float32Array | null, seconds: number) => {
    const layout = buildLayout(specs.map((s) => buildClothModel(s)));
    const pos = layout.restState.slice();
    posed?.forEach((x, i) => (pos[4 * Math.floor(i / 3) + (i % 3)] = x));
    const search = allocateSelfCandidates(layout);
    findSelfCandidates(pos, new Float32Array(pos.length), layout, 1 / 120, search);
    const delta = new Float32Array(pos.length);
    const now = () => {
      untangleDeltas(pos, layout, search.candidates, SELF_CANDIDATES + 1, 1 / 600, delta);
      let most = 0;
      let marked = 0;
      for (let v = 0; v < layout.vertexCount; v++) {
        most = Math.max(most, Math.hypot(delta[4 * v], delta[4 * v + 1], delta[4 * v + 2]));
        if (delta[4 * v + 3] > 0) marked++;
      }
      return { push: most / UNTANGLE_STEP, marked };
    };
    const first = now();
    for (let s = 1; s < 600 * seconds; s++) now();
    return { first, last: now() };
  };

  it('gives up on a crease tighter than the triangles, and hands it back to the contacts', () => {
    // A strip of 2.5 cm triangles, creased: two columns folded back over the ones before them so
    // steeply that they cut through their neighbors.
    const g = createGrid({ width: 0.15, height: 0.1, columns: 6, rows: 4, plane: 'xz' });
    const posed = g.positions.slice();
    for (let v = 0; v < posed.length / 3; v++) {
      const column = v % g.stride;
      const [x, y] = [
        [-0.025, 0],
        [0, 0],
        [0.02, 0.008],
        [0.0, 0.004],
        [0.02, -0.006],
        [0.045, -0.006],
        [0.07, -0.006],
      ][column];
      posed[3 * v] = x + (Math.floor(v / g.stride) % 2) * 0.003;
      posed[3 * v + 1] = y;
    }
    const { first, last } = strongest([g], posed, 1.1 * UNTANGLE_PATIENCE);
    expect(first.marked).toBeGreaterThan(0);
    expect(first.push).toBeCloseTo(1, 3);
    expect(last).toEqual({ push: 0, marked: 0 });
  });

  it('never gives up on layers that crossed', () => {
    const { first, last } = strongest(tangledSheets(), null, 3 * UNTANGLE_PATIENCE);
    expect(first.push).toBeCloseTo(1, 3);
    expect(last).toEqual(first);
  });

  /** The tangled sheets' crossing edges after each of `times` seconds. */
  const tangle = (untangle: boolean, times: number[]) => {
    const [lower, upper] = tangledSheets();
    const world = createCpuWorld({ gravity: [0, 0, 0], untangle });
    const a = world.addCloth(lower);
    const b = world.addCloth(upper);
    const crossings = () =>
      crossingEdgesOfAll([
        [lower.triangles, world.positions(a)],
        [upper.triangles, world.positions(b)],
      ]);
    const out = [crossings()];
    let t = 0;
    for (const time of times) {
      run(world, time - t);
      t = time;
      out.push(crossings());
    }
    return { out, lower: world.positions(a), upper: world.positions(b) };
  };

  it('frees a patch pulled through another sheet', () => {
    const { out, lower, upper } = tangle(true, [0.5, 2]);
    expect(out[0]).toBeGreaterThan(30); // measured 52
    expect(out.slice(1)).toEqual([0, 0]); // measured 0 from 1/6 s on
    // Both sheets are baggy and swing together, so against each other, not where they started: every
    // vertex of the upper one ends above the lower one. Measured 2.98 mm, the thickness.
    expect(leastGapAbove(tangledSheets()[0].triangles, lower, upper)).toBeGreaterThan(0.0025);
  });

  it('without it, self-collision holds the crossing', () => {
    const { out } = tangle(false, [2]);
    expect(out[1]).toBeGreaterThan(30); // measured 52: each vertex kept on the side it went to
  });
});

describe('crossings sewn into the rest shape', () => {
  /**
   * A horizontal triangle 0, 1, 2 that edge 3–4 passes through, the edge's triangle 3, 4, 5, and,
   * when `joined`, a triangle 5, 0, 6 that puts the edge two edges from the triangle, as at a seam.
   */
  const pierced = (joined: boolean): ClothSpec => ({
    positions: Float32Array.from([
      0, 0, 0, 0.01, 0, 0, 0, 0, 0.01, 0.002, 0.005, 0.002, 0.002, -0.005, 0.002, -0.01, 0, 0.002,
      -0.01, 0, -0.01,
    ]),
    triangles: Uint32Array.from(joined ? [0, 1, 2, 3, 4, 5, 5, 0, 6] : [0, 1, 2, 3, 4, 5]),
  });
  const tangled = (spec: ClothSpec) =>
    Array.from(buildLayout([buildClothModel(spec)]).restTangled.subarray(0, 7));

  it('marks a crossing near its triangle, as where pieces meet at a seam', () => {
    // Two triangles that cut each other do it along a line with two piercings: edge 3–4 through
    // triangle 0, 1, 2, and its edge 0–2 through triangle 3, 4, 5. Vertex 6 takes no part.
    expect(tangled(pierced(true))).toEqual([1, 1, 1, 1, 1, 1, 0]);
  });

  it('leaves a crossing far from its triangle to untangling: a flaw of the mesh', () => {
    expect(tangled(pierced(false))).toEqual([0, 0, 0, 0, 0, 0, 0]);
    // The tangled sheets as one mesh: the crossing still comes undone.
    const [lower, upper] = tangledSheets();
    const n = lower.positions.length / 3;
    const one: ClothSpec = {
      positions: Float32Array.from([...lower.positions, ...upper.positions]),
      triangles: Uint32Array.from([...lower.triangles, ...upper.triangles.map((v) => v + n)]),
      pinned: Uint32Array.from([...lower.pinned!, ...upper.pinned!.map((v) => v + n)]),
    };
    expect(buildLayout([buildClothModel(one)]).restTangled.every((x) => x === 0)).toBe(true);
    const world = createCpuWorld({ gravity: [0, 0, 0] });
    const cloth = world.addCloth(one);
    run(world, 0.5);
    expect(crossingEdgesOfAll([[one.triangles, world.positions(cloth)]])).toBe(0);
  });
});
