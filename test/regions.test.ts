/**
 * Bending that varies over a cloth: a stiffness multiplier per vertex (`bendScale`) and a rest shape
 * kept only where marked (`restBending` as a mask), for collars, cuffs and hoods.
 */
import { describe, expect, it } from 'vitest';
import { createGrid } from '../src/meshes/grid';
import { buildClothModel } from '../src/model/cloth';
import { dihedralAngle } from '../src/sim/bend';
import type { ClothSpec } from '../src/types';
import { cantilever, run, single } from './scenes';

/**
 * A strip 12 cm long and 4 cm wide held flat over its first 2 cm, sticking out along +x at 1 m:
 * how far its tip droops shows how stiff it is to bend.
 */
function strip(cell: number, bendStiffness: number): ClothSpec {
  const g = createGrid({
    width: 0.12,
    height: 0.04,
    columns: Math.round(0.12 / cell),
    rows: Math.max(2, Math.round(0.04 / cell)),
    plane: 'xz',
    center: [0.06, 1, 0],
  });
  const pinned: number[] = [];
  for (let v = 0; v < g.positions.length / 3; v++) {
    if (g.positions[3 * v] < 0.02 + 1e-6) pinned.push(v);
  }
  return {
    ...g,
    pinned: Uint32Array.from(pinned),
    material: { bendCompliance: 1 / bendStiffness, damping: 1, density: 0.14 },
  };
}

/** Height of the strip's free tip below the clamp, meters. */
function droop(spec: ClothSpec, p: Float32Array): number {
  let tip = -Infinity;
  let y = 0;
  for (let v = 0; v < p.length / 3; v++) {
    if (spec.positions[3 * v] > tip + 1e-6) {
      tip = spec.positions[3 * v];
      y = p[3 * v + 1];
    } else if (Math.abs(spec.positions[3 * v] - tip) < 1e-6) {
      y = Math.min(y, p[3 * v + 1]);
    }
  }
  return 1 - y;
}

/** A strip rolled into a half pipe (an arch), 1 m long, 30 cm wide. */
function halfPipe(restBending: ClothSpec['restBending']): ClothSpec {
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

describe('bendScale', () => {
  it('divides each hinge’s compliance by the mean scale of its edge', () => {
    const spec = cantilever(10, { bendCompliance: 1e5 });
    const n = spec.positions.length / 3;
    const plain = buildClothModel(spec).bend.compliance;
    const doubled = buildClothModel({ ...spec, bendScale: new Float32Array(n).fill(2) }).bend
      .compliance;
    for (let i = 0; i < plain.length; i += 4) {
      expect(doubled[i]).toBeCloseTo(plain[i] / 2, 3);
      expect(doubled[i + 1]).toBe(plain[i + 1]); // damping untouched
    }
  });

  it('makes the marked part stiffer: a strip droops less', () => {
    // 1e-4 N·m (a stiff cotton) against three times that, as a collar's interfacing would give.
    const base = strip(0.02, 1e-4);
    const n = base.positions.length / 3;
    const drop = (scale: number) => {
      const spec = { ...base, bendScale: new Float32Array(n).fill(scale) };
      const { world, cloth } = single(spec);
      run(world, 3);
      return droop(spec, world.positions(cloth));
    };
    const [soft, stiff] = [drop(1), drop(3)];
    console.log('[regions] droop at scale 1', soft.toFixed(4), 'at 3', stiff.toFixed(4));
    expect(stiff).toBeLessThan(soft - 0.015); // measured 9.1 cm against 7.0 cm
  });

  it('checks its input', () => {
    const spec = cantilever(5);
    const n = spec.positions.length / 3;
    expect(() => buildClothModel({ ...spec, bendScale: new Float32Array(n - 1) })).toThrow();
    expect(() => buildClothModel({ ...spec, bendScale: new Float32Array(n).fill(-1) })).toThrow();
    expect(() => buildClothModel({ ...spec, bendScale: new Float32Array(n) })).not.toThrow();
  });
});

describe('bendIterations', () => {
  /** Tip droop of `strip(cell, stiffness)` after 3 s, meters. */
  const drop = (cell: number, stiffness: number, bendIterations?: number) => {
    const spec = strip(cell, stiffness);
    const { world, cloth } = single(spec, bendIterations ? { bendIterations } : {});
    run(world, 3);
    return droop(spec, world.positions(cloth));
  };

  it('changes nothing at 1 (the default)', () => {
    expect(drop(0.02, 1e-4, 1)).toBe(drop(0.02, 1e-4));
  });

  it('lets stiff bending reach along a fine mesh', () => {
    // 1e-3 N·m on 1 cm triangles: one pass comes out far softer than the converged answer (about
    // 2.7 cm at 2 cm triangles with four passes); four passes get most of the way.
    const [one, four] = [drop(0.01, 1e-3, 1), drop(0.01, 1e-3, 4)];
    console.log(
      '[regions] 1e-3 N·m at 1 cm: droop',
      one.toFixed(4),
      'with 4 passes',
      four.toFixed(4),
    );
    expect(four).toBeLessThan(one - 0.015); // measured 8.5 cm against 6.0 cm
  });

  it('is a whole number, 1 or more', () => {
    expect(() => single(strip(0.02, 1e-4), { bendIterations: 0 })).toThrow();
    expect(() => single(strip(0.02, 1e-4), { bendIterations: 1.5 })).toThrow();
  });
});

describe('restBending mask', () => {
  it('keeps the rest shape only where marked', () => {
    // Mark the first half of the arch.
    const flat = halfPipe('flat');
    const n = flat.positions.length / 3;
    const mask = new Uint8Array(n);
    for (let v = 0; v < n; v++) mask[v] = flat.positions[3 * v] < 0 ? 1 : 0;
    const spec = halfPipe(mask);
    const model = buildClothModel(spec);
    const { indices, rest, count } = model.bend;
    const marked = (s: number) => rest[4 * s] !== 0;
    const curved = Array.from({ length: count }, (_, s) => s).filter(marked).length;
    expect(curved).toBeGreaterThan(0);
    expect(curved).toBeLessThan(count);
    // Let it go without gravity: the marked half keeps its bends, the other half straightens.
    const { world, cloth } = single(spec, { gravity: [0, 0, 0] });
    run(world, 4);
    const p = world.positions(cloth);
    const meanBend = (positions: Float32Array, want: boolean) => {
      let sum = 0;
      let k = 0;
      for (let s = 0; s < count; s++) {
        if (marked(s) !== want) continue;
        const [a, b, c, d] = indices.subarray(4 * s, 4 * s + 4);
        sum += Math.abs(dihedralAngle(positions, 3, a, b, c, d));
        k++;
      }
      return sum / k;
    };
    const kept = (want: boolean) => meanBend(p, want) / meanBend(spec.positions, want);
    console.log(
      '[regions] marked half keeps',
      kept(true).toFixed(3),
      'of its rest bend, unmarked',
      kept(false).toFixed(3),
    );
    expect(kept(true)).toBeGreaterThan(0.8);
    expect(kept(false)).toBeLessThan(0.2);
  });

  it('checks its length', () => {
    expect(() => buildClothModel(halfPipe(new Uint8Array(3)))).toThrow();
  });
});
