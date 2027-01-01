/**
 * Untangling (intersection contour minimization), on the CPU reference: the piercing test, the
 * direction of the pushes, and a crossing self-collision alone would keep.
 */
import { describe, expect, it } from 'vitest';
import { CpuWorld, createCpuWorld } from '../src/cpu/CpuWorld';
import { pullGrabPatch } from '../src/cpu/kernels';
import { createGrid } from '../src/meshes/grid';
import { buildClothModel } from '../src/model/cloth';
import { buildLayout } from '../src/model/layout';
import {
  allocateSelfCandidates,
  findSelfCandidates,
  SELF_CANDIDATES,
} from '../src/sim/selfCollision';
import {
  pierce,
  pressVertex,
  UNTANGLE_HELD,
  UNTANGLE_HELD_MOVING,
  UNTANGLE_HOLD,
  UNTANGLE_PATIENCE,
  UNTANGLE_PRESSED,
  UNTANGLE_STEP,
  untangleDeltas,
  untangleSlide,
} from '../src/sim/untangle';
import type { ClothSpec } from '../src/types';
import { crossingEdges, crossingEdgesOfAll, leastGapAbove } from './crossings';
import { meanSpeed, run, sheetsCutStraight, tangledSheets, TANGLE_HEIGHT } from './scenes';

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

  it('keeps pushing a vertex past the crossing only if it was stuck in it', () => {
    const layout = buildLayout(tangledSheets().map((s) => buildClothModel(s)));
    const search = allocateSelfCandidates(layout);
    const crossed = layout.restState;
    findSelfCandidates(crossed, new Float32Array(crossed.length), layout, 1 / 120, search);
    // The same sheets, the upper one lifted clear of the lower one.
    const apart = crossed.slice();
    for (let v = layout.ranges[1].vertexStart; v < layout.vertexCount; v++) apart[4 * v + 1] += 0.1;
    /** How many substeps vertices stay marked once apart, after `substeps` in the crossing. */
    const lasts = (substeps: number) => {
      const delta = new Float32Array(crossed.length);
      const untangle = (pos: Float32Array) =>
        untangleDeltas(pos, layout, search.candidates, SELF_CANDIDATES + 1, delta);
      for (let s = 0; s < substeps; s++) untangle(crossed);
      let left = 0;
      for (; left < 100; left++) {
        const before = delta.slice();
        untangle(apart);
        if (delta.every((x) => x === 0)) break;
        // The push stays the same; only the mark counts down.
        expect(delta.filter((_, i) => i % 4 !== 3)).toEqual(before.filter((_, i) => i % 4 !== 3));
      }
      return left;
    };
    expect(lasts(1)).toBe(0);
    expect(lasts(UNTANGLE_PATIENCE)).toBe(0);
    expect(lasts(UNTANGLE_PATIENCE + 1)).toBe(UNTANGLE_HOLD - 1);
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

  it('slides a straight crossing down once it is stuck', () => {
    const layout = buildLayout(sheetsCutStraight().map((s) => buildClothModel(s)));
    const search = allocateSelfCandidates(layout);
    const pos = layout.restState;
    findSelfCandidates(pos, new Float32Array(pos.length), layout, 1 / 120, search);
    /** How far the sheets are pushed apart along z after `substeps`, meters, summed over vertices. */
    const pushed = (substeps: number, gravity: number, moving = false) => {
      const delta = new Float32Array(pos.length);
      for (let s = 0; s < substeps; s++) {
        const slide = untangleSlide([0, gravity, 0], moving);
        untangleDeltas(pos, layout, search.candidates, SELF_CANDIDATES + 1, delta, slide);
      }
      let net = 0;
      for (let v = 0; v < layout.vertexCount; v++) {
        net += v < layout.ranges[1].vertexStart ? -delta[4 * v + 2] : delta[4 * v + 2];
      }
      return net;
    };
    // The leaning sheet forwards and the upright one backwards: where they cut moves down.
    const stuck = UNTANGLE_PATIENCE + 1;
    expect(pushed(stuck, -9.81)).toBeGreaterThan(20 * UNTANGLE_STEP);
    expect(pushed(stuck, 9.81)).toBeLessThan(-20 * UNTANGLE_STEP);
    // Measured 29 steps down; −4 on its own, when it has just begun or a hand moves the cloth.
    expect(Math.abs(pushed(1, -9.81))).toBeLessThan(5 * UNTANGLE_STEP);
    expect(Math.abs(pushed(stuck, -9.81, true))).toBeLessThan(5 * UNTANGLE_STEP);
  });
});

describe('pressed cloth', () => {
  it('is left alone until it has not been pressed for UNTANGLE_PRESSED substeps', () => {
    const layout = buildLayout(tangledSheets().map((s) => buildClothModel(s)));
    const search = allocateSelfCandidates(layout);
    const pos = layout.restState;
    findSelfCandidates(pos, new Float32Array(pos.length), layout, 1 / 120, search);
    const delta = new Float32Array(pos.length);
    /** One substep of untangling and pressing, no layer passing it on; whether any vertex moved. */
    const substep = (lies: boolean) => {
      untangleDeltas(pos, layout, search.candidates, SELF_CANDIDATES + 1, delta);
      const moved = delta.some((x, i) => i % 4 !== 3 && x !== 0);
      for (let v = 0; v < layout.vertexCount; v++) pressVertex(delta, v, false, false, lies, 0);
      return moved;
    };
    expect(substep(true)).toBe(true);
    for (let s = 0; s < UNTANGLE_PRESSED; s++) expect(substep(false)).toBe(false);
    expect(substep(false)).toBe(true);
  });

  it('spreads from a hand that keeps still, unless it took cloth that was already pressed', () => {
    const held = (w: number, grips: boolean) => {
      const delta = Float32Array.of(0, 0, 0, w);
      for (let s = 0; s < 2 * UNTANGLE_PRESSED; s++) pressVertex(delta, 0, true, grips, false, 0);
      return -delta[3];
    };
    // Hanging free, still coming undone, or held by a hand that was moving or still.
    for (const w of [0, 17, -UNTANGLE_HELD_MOVING, -UNTANGLE_HELD]) {
      expect(held(w, true)).toBe(UNTANGLE_HELD);
      expect(held(w, false)).toBe(UNTANGLE_HELD_MOVING);
    }
    // From the floor, or from inside a heap: it rests, but has nothing to pass on.
    for (const w of [-UNTANGLE_PRESSED, -120, -1]) {
      expect(held(w, true)).toBe(1);
      expect(held(w, false)).toBe(1);
    }
  });

  it('counts everything a hand takes as out of a heap if any of it was pressed', () => {
    const pos = Float32Array.from({ length: 16 }, () => 1);
    const state = { pos, prev: pos.slice(), vel: new Float32Array(16) };
    const patch = { vertices: Uint32Array.of(1, 2), falloff: Float32Array.of(0.9, 0.5) };
    const grab = { vertex: 0, target: [1, 1, 1], patch, grips: false } as const;
    /** Each vertex's w after the substep, from `w`; vertex 3 isn't held. */
    const marks = (w: number[], capture: boolean) => {
      const delta = Float32Array.from({ length: 16 }, (_, i) => (i % 4 === 3 ? w[(i - 3) / 4] : 0));
      pullGrabPatch(state, { ...grab, capture }, 1 / 600, new Float32Array(8), delta);
      return [3, 7, 11, 15].map((i) => delta[i]);
    };
    expect(marks([0, 0, -240, 0], true)).toEqual([-1, -1, -1, 0]);
    expect(marks([0, 17, 0, -240], true)).toEqual([0, 17, 0, -240]);
    expect(marks([0, 0, -240, 0], false)).toEqual([0, 0, -240, 0]); // only when it takes hold
  });

  it('a hand keeps still once it has stayed about the same place for a moment', () => {
    class Probe extends CpuWorld {
      get grips() {
        return this.substepGrab(0, { count: 1, dt: 1 / 600 })!.grips;
      }
    }
    const world = new Probe();
    const cloth = world.addCloth(createGrid({ width: 0.1, height: 0.1, columns: 1, rows: 1 }));
    world.grab(cloth, 0, [0, 0, 0]);
    let x = 0;
    /** Moves the hand to what `to` gives each 1/60 s frame for `seconds`; whether it grips after. */
    const after = (seconds: number, to: (frame: number) => number) => {
      for (let f = 0; f < 60 * seconds; f++) {
        world.moveGrab([(x = to(f)), 0, 0]);
        world.step(1 / 60);
      }
      return world.grips;
    };
    expect(after(0.2, () => 0)).toBe(false);
    expect(after(0.1, () => 0)).toBe(true);
    expect(after(0.5, (f) => 0.005 * (-1) ** f)).toBe(true); // a trembling finger
    expect(after(0.5, () => x + 0.005)).toBe(false); // 0.3 m/s
    expect(after(0.3, () => x)).toBe(true);
  });

  /** A slightly wavy square of fabric, 40 cm, and how fast its vertices move from frame to frame. */
  const crumpled = (bottom: number, pinned: boolean) => {
    const [cells, size] = [16, 0.4];
    const grid = createGrid({
      width: size,
      height: size,
      columns: cells,
      rows: cells,
      center: [0, bottom + size / 2, 0],
    });
    const p = grid.positions;
    for (let i = 0; i < p.length; i += 3) {
      p[i + 2] += 0.02 * Math.sin(7 * p[i + 1] + 5 * p[i]) + 0.01 * Math.sin(17 * p[i]);
    }
    const top = cells * grid.stride;
    const world = createCpuWorld();
    const cloth = world.addCloth({
      ...grid,
      ...(pinned ? { pinned: Uint32Array.from([top, top + cells]) } : {}),
    });
    world.addCollider({ kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] });
    /** Mean speed over the last quarter second of `seconds`, m/s. */
    const speedAfter = (seconds: number) => {
      run(world, seconds - 0.25);
      let sum = 0;
      for (let f = 0; f < 15; f++) {
        const before = world.positions(cloth).slice();
        world.step(1 / 60);
        const after = world.positions(cloth);
        sum += meanSpeed(after.map((x, i) => (x - before[i]) * 60));
      }
      return sum / 15;
    };
    return { grid, world, cloth, speedAfter };
  };

  it('a dropped cloth comes to rest in a heap, and untangles when lifted', () => {
    const { grid, world, cloth, speedAfter } = crumpled(0.1, false);
    // It lands within 0.3 s. Measured 0.005 m/s; 0.43 while the heap still untangled itself.
    expect(speedAfter(1.5)).toBeLessThan(0.03);
    // Its layers cross while it lies there. Lifted, it comes undone.
    const crossings = () => crossingEdges(grid.triangles, world.positions(cloth));
    expect(crossings()).toBeGreaterThan(50); // measured 318
    const corner = grid.positions.length / 3 - 1;
    const [x, y, z] = world.positions(cloth).subarray(3 * corner, 3 * corner + 3);
    world.grab(cloth, corner, [x, y, z], { radius: 0.05 });
    run(world, 0.5, (t) => world.moveGrab([x, y + 1.6 * t, z]));
    run(world, 2);
    expect(crossings()).toBeLessThan(10); // measured 0
  });

  it('a cloth held bunched against itself hangs still', () => {
    const { grid, world, cloth, speedAfter } = crumpled(0.8, true);
    run(world, 0.5);
    const v = 8 * grid.stride + 12;
    const [x, y, z] = world.positions(cloth).subarray(3 * v, 3 * v + 3);
    world.grab(cloth, v, [x, y, z], { radius: 0.05 });
    run(world, 0.5, (t) => world.moveGrab([x - 0.4 * t, y + 0.1 * t, z + 0.2 * t]));
    // Measured 0.040 m/s; 0.22 while it untangled itself in the hand.
    expect(speedAfter(1.5)).toBeLessThan(0.1);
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
