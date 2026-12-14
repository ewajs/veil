/**
 * Untangling (intersection contour minimization), on the CPU reference: the piercing test, the
 * direction of the pushes, and a crossing self-collision alone would keep.
 */
import { describe, expect, it } from 'vitest';
import { createCpuWorld } from '../src/cpu/CpuWorld';
import { buildClothModel } from '../src/model/cloth';
import { buildLayout } from '../src/model/layout';
import {
  allocateSelfCandidates,
  findSelfCandidates,
  SELF_CANDIDATES,
} from '../src/sim/selfCollision';
import { pierce, UNTANGLE_STEP, untangleDeltas } from '../src/sim/untangle';
import { crossingEdgesOfAll } from './crossings';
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
    untangleDeltas(pos, layout, candidates, SELF_CANDIDATES + 1, delta);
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
    untangleDeltas(pos, layout, candidates, SELF_CANDIDATES + 1, delta);
    expect(delta.every((x) => x === 0)).toBe(true);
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
    return { out, upper: world.positions(b) };
  };

  it('frees a patch pulled through another sheet', () => {
    const { out, upper } = tangle(true, [0.5, 2]);
    expect(out[0]).toBeGreaterThan(30); // measured 52
    expect(out.slice(1)).toEqual([0, 0]); // measured 0 from 1/6 s on
    for (let i = 1; i < upper.length; i += 3) expect(upper[i]).toBeGreaterThan(TANGLE_HEIGHT);
  });

  it('without it, self-collision holds the crossing', () => {
    const { out } = tangle(false, [2]);
    expect(out[1]).toBeGreaterThan(30); // measured 52: each vertex kept on the side it went to
  });
});
