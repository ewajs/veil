/**
 * Colliders, friction, long-range attachments and grabbing, on the CPU reference. Margins come from
 * measured values (in the comments).
 */
import { describe, expect, it } from 'vitest';
import { createCpuWorld } from '../src/cpu/CpuWorld';
import { createGrid } from '../src/meshes/grid';
import { collideVertex, packColliders, resolveCollider } from '../src/sim/colliders';
import { MAX_COLLIDERS, type ClothSpec, type Material, type Vec3 } from '../src/types';
import {
  edgeStretch,
  hangingSquare,
  hemHeight,
  lowest,
  meanSpeed,
  run,
  single,
  tube,
} from './scenes';

/** Default cloth thickness: how far it keeps from colliders. */
const THICKNESS = 0.003;

/** A horizontal square, `size` m wide, centered at `center`. */
function flatSheet(cells: number, size: number, center: Vec3, material: Material = {}): ClothSpec {
  const g = createGrid({
    width: size,
    height: size,
    columns: cells,
    rows: cells,
    plane: 'xz',
    center,
  });
  return { positions: g.positions, triangles: g.triangles, uvs: g.uvs, material };
}

/** Mean of coordinate `axis` over the vertices. */
function mean(p: Float32Array, axis: number): number {
  let sum = 0;
  for (let i = axis; i < p.length; i += 3) sum += p[i];
  return sum / (p.length / 3);
}

describe('colliders', () => {
  it('a cloth dropped on the floor rests on it at its thickness, never below', () => {
    const { world, cloth } = single(flatSheet(16, 1, [0, 0.3, 0]));
    world.addCollider({ kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] });
    let low = Infinity;
    run(world, 2, () => (low = Math.min(low, lowest(world.positions(cloth)))));
    expect(low).toBeGreaterThan(THICKNESS - 1e-5);
    expect(lowest(world.positions(cloth))).toBeCloseTo(THICKNESS, 4);
    expect(meanSpeed(world.velocities(cloth))).toBeLessThan(1e-3);
  });

  it('a cloth drapes over a sphere without entering it', () => {
    const { world, cloth } = single(flatSheet(24, 1.2, [0, 1.3, 0]));
    world.addCollider({ kind: 'sphere', center: [0, 0.8, 0], radius: 0.35 });
    let closest = Infinity;
    run(world, 3, () => {
      const p = world.positions(cloth);
      for (let i = 0; i < p.length / 3; i++) {
        const d = Math.hypot(p[3 * i], p[3 * i + 1] - 0.8, p[3 * i + 2]) - 0.35;
        closest = Math.min(closest, d);
      }
    });
    expect(closest).toBeGreaterThan(THICKNESS - 1e-4); // measured exactly 3 mm
    const p = world.positions(cloth);
    let top = -Infinity;
    for (let i = 1; i < p.length; i += 3) top = Math.max(top, p[i]);
    expect(top).toBeCloseTo(0.8 + 0.35 + THICKNESS, 3); // resting on the top
    expect(lowest(p)).toBeLessThan(0.8); // and hanging down past the middle
  });

  it('a cloth hangs over a capsule on both sides', () => {
    const { world, cloth } = single(flatSheet(20, 0.8, [0, 1.2, 0]));
    world.addCollider({ kind: 'capsule', a: [-0.6, 1, 0], b: [0.6, 1, 0], radius: 0.05 });
    run(world, 3);
    const p = world.positions(cloth);
    for (let i = 0; i < p.length / 3; i++) {
      // Distance from the axis (along x it runs past the cloth, so only y and z matter).
      expect(Math.hypot(p[3 * i + 1] - 1, p[3 * i + 2])).toBeGreaterThan(0.05 + THICKNESS - 1e-4);
    }
    expect(lowest(p)).toBeLessThan(0.8); // both halves hang down
  });

  it('friction holds a cloth on a slope only if steep enough to beat it', () => {
    const slope = (20 * Math.PI) / 180; // tan 20° = 0.36
    const slide = (friction: number) => {
      const g = createGrid({ width: 0.3, height: 0.3, columns: 8, rows: 8, plane: 'xz' });
      const p = g.positions;
      for (let i = 0; i < p.length / 3; i++) {
        const x = p[3 * i];
        p[3 * i] = x * Math.cos(slope);
        p[3 * i + 1] = x * Math.sin(slope) + 0.004;
      }
      const { world, cloth } = single({
        positions: p,
        triangles: g.triangles,
        material: { friction },
      });
      world.addCollider({
        kind: 'plane',
        point: [0, 0, 0],
        normal: [-Math.sin(slope), Math.cos(slope), 0],
        friction: 1,
      });
      run(world, 2);
      return Math.abs(mean(world.positions(cloth), 0));
    };
    // Combined friction is the geometric mean with the plane's 1: √0.1 = 0.32 slips, √0.2 = 0.45 holds.
    expect(slide(0.1)).toBeGreaterThan(0.05);
    expect(slide(0.2)).toBeLessThan(0.001);
  });

  it('a moving collider pushes the cloth, and friction drags it along', () => {
    const drag = (friction: number) => {
      const world = createCpuWorld();
      const cloth = world.addCloth(flatSheet(8, 0.3, [0, 0.0035, 0], { friction }));
      const floor = world.addCollider({ kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] });
      // A conveyor: the floor slides along +x at 0.5 m/s for a second.
      for (let f = 1; f <= 60; f++) {
        world.updateCollider(floor, {
          kind: 'plane',
          point: [f * (0.5 / 60), 0, 0],
          normal: [0, 1, 0],
        });
        world.step(1 / 60);
      }
      return mean(world.positions(cloth), 0);
    };
    expect(drag(0)).toBeLessThan(0.01);
    expect(drag(0.8)).toBeGreaterThan(0.3); // carried along most of the way

    const world = createCpuWorld();
    const cloth = world.addCloth(flatSheet(12, 0.6, [0, 1.004, 0]));
    const ball = world.addCollider({ kind: 'sphere', center: [0, 0.6, 0], radius: 0.4 });
    for (let f = 1; f <= 30; f++) {
      world.updateCollider(ball, { kind: 'sphere', center: [0, 0.6 + f * 0.01, 0], radius: 0.4 });
      world.step(1 / 60);
    }
    let top = -Infinity;
    const p = world.positions(cloth);
    for (let i = 1; i < p.length; i += 3) top = Math.max(top, p[i]);
    expect(top).toBeCloseTo(0.9 + 0.4 + THICKNESS, 2); // lifted with the ball
  });

  it('a capsule that turns carries the cloth around, its middle too', () => {
    // A body wider than deep: a horizontal capsule, turning about the vertical through its middle.
    const pose = (angle: number) => {
      const [x, z] = [0.06 * Math.cos(angle), -0.06 * Math.sin(angle)];
      return { kind: 'capsule', a: [-x, 0, -z], b: [x, 0, z], radius: 0.1, friction: 1 } as const;
    };
    // The contact alone: a vertex 1 mm inside the front, at the middle of the axis (which stays
    // put), ends stuck to the surface point it was under.
    const front = (angle: number, r: number) => [r * Math.sin(angle), 0, r * Math.cos(angle)];
    const colliders = packColliders([
      { from: resolveCollider(pose(0.3)), to: resolveCollider(pose(0.301)) },
    ]);
    const pos = Float32Array.from([...front(0.3, 0.099), 1]);
    collideVertex(pos, pos.slice(), 0, colliders, 1, 0, 1, 0, 1);
    front(0.301, 0.1).forEach((x, k) => expect(pos[k]).toBeCloseTo(x, 5));

    // A snug sash around it goes round with it: a quarter turn in one second.
    const world = createCpuWorld({ gravity: [0, 0, 0] });
    const sash = tube(0.13, 0.05, 32, 2, 0.025);
    const cloth = world.addCloth({ ...sash, material: { friction: 1 } });
    const body = world.addCollider(pose(0));
    run(world, 0.5);
    const before = world.positions(cloth);
    for (let f = 1; f <= 60; f++) {
      world.updateCollider(body, pose(((Math.PI / 2) * f) / 60));
      world.step(1 / 60);
    }
    const after = world.positions(cloth);
    let turned = 0;
    for (let i = 0; i < before.length; i += 3) {
      const [x0, z0, x1, z1] = [before[i], before[i + 2], after[i], after[i + 2]];
      turned += Math.atan2(z0 * x1 - x0 * z1, x0 * x1 + z0 * z1) / (before.length / 3);
    }
    expect(turned / (Math.PI / 2)).toBeGreaterThan(0.95);
  });

  it('a capsule that spins about its own axis carries the cloth around', () => {
    // A neck: a vertical capsule whose ends stay put.
    const pose = (spin?: number) =>
      ({
        kind: 'capsule',
        a: [0, -0.2, 0],
        b: [0, 0.2, 0],
        radius: 0.1,
        friction: 1,
        spin,
      }) as const;
    // The contact alone: a vertex 1 mm inside ends stuck to the surface point it was under. Right-handed
    // about a → b (up): the front (+z) goes towards +x. Whole turns before make no difference.
    const front = (angle: number, r: number) => [r * Math.sin(angle), 0, r * Math.cos(angle)];
    const turns = 20 * Math.PI;
    const colliders = packColliders([
      { from: resolveCollider(pose(turns + 0.3)), to: resolveCollider(pose(turns + 0.301)) },
    ]);
    const pos = Float32Array.from([...front(0.3, 0.099), 1]);
    collideVertex(pos, pos.slice(), 0, colliders, 1, 0, 1, 0, 1);
    front(0.301, 0.1).forEach((x, k) => expect(pos[k]).toBeCloseTo(x, 5));

    /** How much of a quarter turn in one second a snug collar follows. */
    const follows = (spin: (angle: number) => number | undefined) => {
      const world = createCpuWorld({ gravity: [0, 0, 0] });
      const cloth = world.addCloth({
        ...tube(0.1, 0.05, 32, 2, 0.025),
        material: { friction: 1 },
      });
      const neck = world.addCollider(pose(spin(0)));
      run(world, 0.5);
      const before = world.positions(cloth);
      for (let f = 1; f <= 60; f++) {
        world.updateCollider(neck, pose(spin(((Math.PI / 2) * f) / 60)));
        world.step(1 / 60);
      }
      const after = world.positions(cloth);
      let turned = 0;
      for (let i = 0; i < before.length; i += 3) {
        const [x0, z0, x1, z1] = [before[i], before[i + 2], after[i], after[i + 2]];
        turned += Math.atan2(z0 * x1 - x0 * z1, x0 * x1 + z0 * z1) / (before.length / 3);
      }
      return turned / (Math.PI / 2);
    };
    const spun = follows((angle) => angle);
    const still = follows(() => undefined);
    console.log('[collisions] collar follows a spinning neck', spun, 'and a still one', still);
    expect(spun).toBeGreaterThan(0.95);
    expect(Math.abs(still)).toBeLessThan(0.01);
  });

  it('holds MAX_COLLIDERS colliders, every one of them active, and refuses one more', () => {
    const { world, cloth } = single(flatSheet(16, 1, [0, 0.3, 0]));
    // Far-away balls fill every slot but the last; the floor is the last, so it only works if the
    // kernels read the whole list.
    for (let i = 0; i < MAX_COLLIDERS - 1; i++) {
      world.addCollider({ kind: 'sphere', center: [10 + i, 0, 0], radius: 0.1 });
    }
    world.addCollider({ kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] });
    expect(() => world.addCollider({ kind: 'sphere', center: [0, 5, 0], radius: 0.1 })).toThrow(
      /at most/,
    );
    run(world, 1);
    expect(lowest(world.positions(cloth))).toBeCloseTo(THICKNESS, 4);
  });

  it('checks its input', () => {
    const world = createCpuWorld();
    expect(() => world.addCollider({ kind: 'sphere', center: [0, 0, 0], radius: 0 })).toThrow();
    expect(() =>
      world.addCollider({ kind: 'plane', point: [0, 0, 0], normal: [0, 0, 0] }),
    ).toThrow();
    expect(() =>
      world.addCollider({ kind: 'capsule', a: [0, 0, 0], b: [1, 0, 0], radius: 1, friction: -1 }),
    ).toThrow();
    expect(() =>
      world.addCollider({ kind: 'capsule', a: [0, 0, 0], b: [1, 0, 0], radius: 1, spin: NaN }),
    ).toThrow();
    const handles = Array.from({ length: MAX_COLLIDERS }, () =>
      world.addCollider({ kind: 'sphere', center: [0, 0, 0], radius: 1 }),
    );
    expect(() => world.addCollider({ kind: 'sphere', center: [0, 0, 0], radius: 1 })).toThrow();
    world.removeCollider(handles[0]);
    expect(() =>
      world.updateCollider(handles[0], { kind: 'sphere', center: [0, 0, 0], radius: 1 }),
    ).toThrow();
    world.addCollider({ kind: 'sphere', center: [0, 0, 0], radius: 1 });
  });
});

describe('long-range attachments', () => {
  it('stop a cloth hung from two corners from stretching near its pins', () => {
    const stretch = (attachments: boolean) => {
      const spec = { ...hangingSquare(20, {}, 'corners'), attachments };
      const { world, cloth } = single(spec);
      run(world, 6);
      return edgeStretch(spec, world.positions(cloth)).max;
    };
    expect(stretch(false)).toBeGreaterThan(1.15); // measured 1.26
    expect(stretch(true)).toBeLessThan(1.05); // measured 1.024
  });

  it('stop a cloth hung from its top edge from sagging', () => {
    const spec = hangingSquare(20);
    const { world, cloth } = single(spec);
    run(world, 4);
    expect(1 - hemHeight(spec, world.positions(cloth))).toBeLessThan(0.002); // 0.8 cm without
  });

  it('leave a bias cut room to lengthen when given slack', () => {
    const hem = (attachments: boolean | number) => {
      const spec = {
        ...hangingSquare(20, { grainAngle: Math.PI / 4, shearCompliance: 1 }),
        attachments,
      };
      const { world, cloth } = single(spec);
      run(world, 5);
      return hemHeight(spec, world.positions(cloth));
    };
    const tight = hem(true);
    const loose = hem(0.2);
    expect(1 - tight).toBeLessThan(0.005);
    expect(tight - loose).toBeGreaterThan(0.03); // measured about 6 cm, as without attachments
  });
});

describe('grabbing', () => {
  it('holds the grabbed vertex at the target, and the cloth follows', () => {
    const spec = hangingSquare(12);
    const { world, cloth } = single(spec);
    run(world, 1);
    const hemCorner = 0; // bottom left
    world.grab(cloth, hemCorner, [-0.5, 1, 0.3]);
    run(world, 0.5);
    const p = world.positions(cloth);
    expect([p[0], p[1], p[2]]).toEqual([
      expect.closeTo(-0.5, 6),
      expect.closeTo(1, 6),
      expect.closeTo(0.3, 6),
    ]);
    expect(mean(p, 2)).toBeGreaterThan(0.05); // the cloth came along
  });

  it('lets go with the velocity it was moving at', () => {
    const { world, cloth } = single(hangingSquare(12));
    world.grab(cloth, 0, [-0.5, 1, 0]);
    run(world, 0.2);
    // Swing it towards +z at 1 m/s for a quarter second, then let go.
    for (let f = 1; f <= 15; f++) {
      world.moveGrab([-0.5, 1, f / 60]);
      world.step(1 / 60);
    }
    world.release();
    world.step(1 / 60);
    expect(world.velocities(cloth)[2]).toBeGreaterThan(0.5);
  });

  it('can move a pinned vertex, which stays pinned where it is left', () => {
    const spec = hangingSquare(12, {}, 'corners');
    const { world, cloth } = single(spec);
    const pin = spec.pinned![0];
    world.grab(cloth, pin, [-0.3, 1.6, 0]);
    run(world, 0.5);
    world.release();
    run(world, 0.5);
    const p = world.positions(cloth);
    expect(p[3 * pin + 1]).toBeCloseTo(1.6, 6);
  });

  it('with a radius, holds a patch: the fabric beside the hand follows it, no sharp tent', () => {
    // A 50 cm square of 2 cm cells hanging from its top corners; its middle pulled 15 cm towards +z.
    const cells = 24;
    const c = (cells / 2) * (cells + 1) + cells / 2;
    const pull = (radius: number, attachments: boolean) => {
      const { world, cloth } = single({ ...hangingSquare(cells, {}, 'corners', 0.5), attachments });
      run(world, 0.5);
      const p0 = world.positions(cloth);
      const start = [p0[3 * c], p0[3 * c + 1], p0[3 * c + 2]] as const;
      world.grab(cloth, c, start, { radius });
      for (let f = 1; f <= 30; f++) {
        world.moveGrab([start[0], start[1], start[2] + (0.15 * f) / 30]);
        world.step(1 / 60);
      }
      run(world, 0.5);
      const p = world.positions(cloth);
      expect(p[3 * c + 2] - start[2]).toBeCloseTo(0.15, 5);
      // How far the vertices one and two cells away (left, right, up, down) came, on average.
      const ring = (n: number) =>
        [c - n, c + n, c - n * (cells + 1), c + n * (cells + 1)].reduce(
          (sum, v) => sum + p[3 * v + 2] - start[2],
          0,
        ) / 4;
      return [ring(1), ring(2)];
    };
    // The bare solver: the patch follows the hand. Measured 13.8 and 12.7 cm hard, 15.0 and 14.9 soft.
    const [hard1, hard2] = pull(0, false);
    const [soft1, soft2] = pull(0.05, false);
    console.log(
      `[grab] ${[hard1, hard2, soft1, soft2].map((z) => (z * 100).toFixed(1)).join(', ')} cm`,
    );
    expect(soft1).toBeGreaterThan(0.148);
    expect(soft2).toBeGreaterThan(0.145);
    expect(hard2).toBeLessThan(soft2 - 0.01);
    // With the leash, which held vertices obey only as far as they are free, the fabric beside the
    // hand lags less. Measured 13.2 and 12.3 cm hard, 14.5 and 13.8 soft.
    const [leashHard] = pull(0, true);
    const [leashSoft] = pull(0.05, true);
    expect(0.15 - leashSoft).toBeLessThan((0.15 - leashHard) / 2);
  });

  it('with a radius, still lets go with its velocity and checks the radius', () => {
    const { world, cloth } = single(hangingSquare(12));
    world.grab(cloth, 0, [-0.5, 1, 0], { radius: 0.2 });
    run(world, 0.2);
    // Up as well as towards +z, so the fabric stays within reach of its pins.
    for (let f = 1; f <= 15; f++) {
      world.moveGrab([-0.5, 1 + f / 60, f / 60]);
      world.step(1 / 60);
    }
    world.release();
    world.step(1 / 60);
    expect(world.velocities(cloth)[2]).toBeGreaterThan(0.5);
    expect(() => world.grab(cloth, 0, [0, 0, 0], { radius: -1 })).toThrow();
  });

  it('is let go by reset, and checks its input', () => {
    const spec = hangingSquare(12);
    const { world, cloth } = single(spec);
    world.grab(cloth, 0, [0, 0, 1]);
    run(world, 0.2);
    world.reset(cloth);
    run(world, 0.2);
    expect(world.positions(cloth)[2]).toBeLessThan(0.05); // not pulled to z = 1 any more
    expect(() => world.grab(cloth, 9999, [0, 0, 0])).toThrow();
    expect(() => world.grab(cloth, 0, [0, Number.NaN, 0])).toThrow();
    world.release(); // nothing grabbed: no effect
  });
});
