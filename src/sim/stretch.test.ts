import { describe, expect, it } from 'vitest';
import { buildStretchRest } from '../model/stretch';
import { stretchConstraint, StretchKind } from './stretch';

const rest = Float64Array.from([0, 0, 0, 0.3, 0.02, 0, 0.05, 0.25, 0.01]);
const tri = new Uint32Array([0, 1, 2]);

function constraint(
  p: Float64Array,
  kind: StretchKind,
  invRest: Float32Array,
  g = new Float64Array(9),
) {
  const [a, b, c, d] = invRest;
  return stretchConstraint(p, 3, 0, 1, 2, a, b, c, d, kind, g);
}

describe('stretch constraints', () => {
  for (const angle of [0, Math.PI / 4]) {
    const { invRest } = buildStretchRest(Float32Array.from(rest), tri, undefined, angle);

    it(`are all zero at rest (grain ${angle.toFixed(2)})`, () => {
      for (const kind of [StretchKind.Warp, StretchKind.Weft, StretchKind.Shear]) {
        expect(constraint(rest, kind, invRest)).toBeCloseTo(0, 6);
      }
    });

    it(`have the gradient finite differences give (grain ${angle.toFixed(2)})`, () => {
      const p = rest.slice();
      p[3] += 0.04; // stretch and skew it
      p[7] -= 0.03;
      for (const kind of [StretchKind.Warp, StretchKind.Weft, StretchKind.Shear]) {
        const g = new Float64Array(9);
        constraint(p, kind, invRest, g);
        const h = 1e-6;
        for (let i = 0; i < 9; i++) {
          const q = p.slice();
          q[i] += h;
          const up = constraint(q, kind, invRest);
          q[i] -= 2 * h;
          const down = constraint(q, kind, invRest);
          expect(g[i]).toBeCloseTo((up - down) / (2 * h), 5);
        }
      }
    });
  }

  it('measure warp along the UV map v axis', () => {
    // A triangle whose v grows along +y: stretching it along y is warp strain, along x weft strain.
    const p = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const uvs = Float32Array.from([0, 0, 1, 0, 0, 1]);
    const { invRest } = buildStretchRest(p, tri, uvs, 0);
    const pulledUp = Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1.1, 0]);
    expect(constraint(pulledUp, StretchKind.Warp, invRest)).toBeCloseTo(0.1, 6);
    expect(constraint(pulledUp, StretchKind.Weft, invRest)).toBeCloseTo(0, 6);
  });
});
