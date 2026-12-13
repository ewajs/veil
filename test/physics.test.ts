/**
 * Physics tests on the CPU reference: how a cloth hangs, comes to rest, bends, follows its grain and
 * moves in the wind. Margins are set from measured values (in the comments) with room to spare, so
 * they catch a broken model, not a retuned constant.
 */
import { describe, expect, it } from 'vitest';
import { createGrid } from '../src/meshes/grid';
import type { ClothSpec } from '../src/types';
import {
  edgeStretch,
  hangingSquare,
  hemHeight,
  lowest,
  meanSpeed,
  mechanicalEnergy,
  run,
  single,
  tube,
} from './scenes';

/** Rest height of the hem of {@link hangingSquare}. */
const REST_HEM = 1;

describe('a cloth hanging from its top edge', () => {
  it('comes to rest within five seconds, barely stretched', () => {
    const spec = hangingSquare(20);
    const { world, cloth } = single(spec);
    run(world, 5);
    expect(meanSpeed(world.velocities(cloth))).toBeLessThan(1e-3); // measured 8e-5 m/s
    const stretch = edgeStretch(spec, world.positions(cloth));
    expect(stretch.mean).toBeLessThan(1.01); // measured 1.004
    expect(stretch.max).toBeLessThan(1.06); // measured 1.031, next to the pins
  });

  it('sags less as the substeps get smaller (the solver converges)', () => {
    const hem = (substepDt: number) => {
      // Without long-range attachments, which would hide the solver's own sag.
      const spec = { ...hangingSquare(20), attachments: false };
      const { world, cloth } = single(spec, { substepDt });
      run(world, 4);
      return hemHeight(spec, world.positions(cloth));
    };
    const [h300, h600, h1200] = [hem(1 / 300), hem(1 / 600), hem(1 / 1200)];
    expect(h300).toBeLessThan(h600); // measured 0.972 < 0.992 < 0.998
    expect(h600).toBeLessThan(h1200);
    expect(REST_HEM - h1200).toBeLessThan(0.01);
  });
});

describe('a cloth hanging from two corners', () => {
  it('never gains energy, and settles', () => {
    const spec = hangingSquare(20, {}, 'corners');
    const { world, cloth } = single(spec);
    // Kinetic energy and height trade back and forth (and with the stretch energy we don't count), so
    // compare the peak of each second with the one before.
    const peaks: number[] = [];
    let peak = -Infinity;
    run(world, 10, (t) => {
      peak = Math.max(peak, mechanicalEnergy(spec, world, cloth));
      if (Math.abs(t - Math.round(t)) < 1e-9) {
        peaks.push(peak);
        peak = -Infinity;
      }
    });
    expect(peaks).toHaveLength(10);
    for (let i = 1; i < peaks.length; i++)
      expect(peaks[i]).toBeLessThanOrEqual(peaks[i - 1] + 1e-5);
    expect(meanSpeed(world.velocities(cloth))).toBeLessThan(0.02); // measured 0.005 m/s
  });
});

describe('grain', () => {
  it('a bias cut hangs longer than the straight grain', () => {
    const hem = (grainAngle: number) => {
      const spec = { ...hangingSquare(20, { grainAngle, shearCompliance: 1 }), attachments: 0.2 };
      const { world, cloth } = single(spec);
      run(world, 5);
      return hemHeight(spec, world.positions(cloth));
    };
    // Straight grain hangs on its stiff warp; on the bias every thread runs at 45° and the cloth
    // stretches by shearing. Measured 0.992 against 0.934.
    expect(hem(0) - hem(Math.PI / 4)).toBeGreaterThan(0.03);
  });
});

describe('bending', () => {
  /** Half a cylinder (1 m of arc), weightless, with a stiff bend so it moves quickly. */
  function halfPipe(restBending: 'flat' | 'mesh'): ClothSpec {
    const g = createGrid({ width: 1, height: 0.3, columns: 20, rows: 6, plane: 'xz' });
    const p = g.positions;
    for (let v = 0; v < p.length / 3; v++) {
      const a = (p[3 * v] + 0.5) * Math.PI;
      p[3 * v] = -Math.cos(a) / Math.PI;
      p[3 * v + 1] = Math.sin(a) / Math.PI;
    }
    return {
      positions: p,
      triangles: g.triangles,
      restBending,
      material: { damping: 1, bendCompliance: 1 / 1e-2 },
    };
  }

  /** Height of the arch: highest y minus lowest y. */
  function height(p: Float32Array): number {
    let top = -Infinity;
    let bottom = Infinity;
    for (let i = 1; i < p.length; i += 3) {
      top = Math.max(top, p[i]);
      bottom = Math.min(bottom, p[i]);
    }
    return top - bottom;
  }

  it('pulls a curved cloth flat by default', () => {
    const spec = halfPipe('flat');
    const { world, cloth } = single(spec, { gravity: [0, 0, 0] });
    run(world, 4);
    expect(height(world.positions(cloth))).toBeLessThan(0.1 / Math.PI);
  });

  it('keeps the mesh’s curve with restBending: "mesh"', () => {
    const spec = halfPipe('mesh');
    const { world, cloth } = single(spec, { gravity: [0, 0, 0] });
    run(world, 4);
    expect(height(world.positions(cloth))).toBeCloseTo(1 / Math.PI, 2);
  });
});

describe('wind', () => {
  /** Mean z of the hem (the wind blows along +z). */
  function hemZ(spec: ClothSpec, p: Float32Array): number {
    const low = lowest(spec.positions);
    let sum = 0;
    let n = 0;
    for (let i = 0; i < p.length / 3; i++) {
      if (spec.positions[3 * i + 1] < low + 1e-6) {
        sum += p[3 * i + 2];
        n++;
      }
    }
    return sum / n;
  }

  it('lifts the hem, keeps it moving in the gusts, and lets it settle when it stops', () => {
    const spec = hangingSquare(20);
    const { world, cloth } = single(spec);
    world.setWind({ velocity: [0, 0, 4], gustiness: 0.6 });
    const hem: number[] = [];
    run(world, 4, (t) => {
      if (t > 2) hem.push(hemZ(spec, world.positions(cloth)));
    });
    // A 4 m/s breeze carries the hem a good part of the cloth's length downwind...
    expect(Math.max(...hem)).toBeGreaterThan(0.4); // measured about 1 m
    // ...and the gusts keep it moving rather than holding it still.
    const mean = hem.reduce((a, b) => a + b, 0) / hem.length;
    const spread = Math.sqrt(hem.reduce((a, b) => a + (b - mean) ** 2, 0) / hem.length);
    expect(spread).toBeGreaterThan(0.01);

    world.setWind({ velocity: [0, 0, 0] });
    run(world, 8);
    expect(meanSpeed(world.velocities(cloth))).toBeLessThan(0.04); // measured 0.013 m/s
    expect(Math.abs(hemZ(spec, world.positions(cloth)))).toBeLessThan(0.1);
  });

  describe('sheltered insides (innerWind)', () => {
    /** A 20 cm skirt held at eight waist points, in a steady breeze along +x. */
    function skirt(innerWind: number): ClothSpec {
      const t = tube(0.1, 0.3, 24, 10, 1.3);
      const pinned = Uint32Array.from({ length: 8 }, (_, i) => 3 * i);
      return { ...t, pinned, material: { innerWind } };
    }
    /** Mean x of the hem ring after `seconds` in the breeze. */
    function hemX(innerWind: number, seconds = 1.5): number {
      const spec = skirt(innerWind);
      const { world, cloth } = single(spec);
      world.setWind({ velocity: [2, 0, 0] });
      run(world, seconds);
      const p = world.positions(cloth);
      const ring = 24 * 10;
      let sum = 0;
      for (let i = 0; i < 24; i++) sum += p[3 * (ring + i)];
      return sum / 24;
    }

    it("the tube's triangles face outwards", () => {
      const { positions: p, triangles: t } = tube(0.1, 0.3, 24, 10, 1.3);
      for (let f = 0; f < t.length / 3; f++) {
        const [a, b, c] = [t[3 * f], t[3 * f + 1], t[3 * f + 2]];
        const e1 = [0, 1, 2].map((k) => p[3 * b + k] - p[3 * a + k]);
        const e2 = [0, 1, 2].map((k) => p[3 * c + k] - p[3 * a + k]);
        const nx = e1[1] * e2[2] - e1[2] * e2[1];
        const nz = e1[0] * e2[1] - e1[1] * e2[0];
        expect(nx * p[3 * a] + nz * p[3 * a + 2]).toBeGreaterThan(0);
      }
    });

    it('a skirt whose inside is sheltered blows back less', () => {
      const open = hemX(1);
      const sheltered = hemX(0.2);
      // Measured: the hem goes 13.8 cm downwind two-sided, 9.5 cm at 0.2 (5.8 cm at 0).
      expect(open).toBeGreaterThan(0.1);
      expect(sheltered).toBeLessThan(0.8 * open);
      expect(sheltered).toBeGreaterThan(0.02); // the outside still catches the wind
    });

    it('a flag is unchanged: it is all front and back, both open', () => {
      const flag = (innerWind?: number) => {
        const spec = { ...hangingSquare(12), material: { innerWind } };
        const { world, cloth } = single(spec);
        world.setWind({ velocity: [0, 0, 3] });
        run(world, 0.5);
        return world.positions(cloth);
      };
      expect(Array.from(flag(1))).toEqual(Array.from(flag(undefined)));
    });

    it('must be between 0 and 1', () => {
      expect(() => single(skirt(1.5))).toThrow(/innerWind/);
      expect(() => single(skirt(-0.1))).toThrow(/innerWind/);
    });
  });
});
