/**
 * A hanging chain of point masses joined by distance constraints, solved by position-based
 * dynamics, for the guide's "Constraints" chapter. One dimension (vertical), so it runs instantly
 * and the numbers are easy to check: PBD's stiffness depends on how many iterations it runs; XPBD's
 * doesn't, and small steps beat extra iterations.
 */
import type { Point } from './plot';

/** How the constraints are solved. */
export type ChainMethod = 'pbd' | 'xpbd';

/** A chain simulation's settings. */
export interface ChainOptions {
  /** `'pbd'`: stiffness as a fraction per iteration. `'xpbd'`: stiffness as a compliance. */
  readonly method: ChainMethod;
  /** Number of links (masses below the fixed top). */
  readonly links: number;
  /** Substeps per 1/60 s frame. */
  readonly substeps: number;
  /** Constraint iterations per substep. */
  readonly iterations: number;
  /** PBD only: fraction of the error each projection removes, 0 to 1. */
  readonly stiffness: number;
  /** XPBD only: compliance of each link, meters per newton. */
  readonly compliance: number;
  /** Simulated time, seconds. */
  readonly duration: number;
  /** Velocity damping, 1/s, as in Veil (so the chain settles instead of bouncing). Default 4. */
  readonly damping?: number;
}

/** What {@link simulateChain} returns. */
export interface ChainRun {
  /** Total length over rest length minus one, in percent, over time (seconds). */
  readonly stretch: readonly Point[];
  /** Stretch at the end, percent. */
  readonly finalStretch: number;
}

/** Each link's rest length, meters. */
export const LINK_LENGTH = 0.05;
/** Each mass, kilograms. */
export const LINK_MASS = 0.01;
/** Gravity, m/s². */
const G = 9.81;

/**
 * How far an ideal elastic chain with links of compliance `compliance` stretches at rest, percent:
 * link `i` from the top carries the weight of the masses below it and stretches by
 * `compliance × tension`.
 */
export function restStretch(links: number, compliance: number): number {
  let extension = 0;
  for (let i = 0; i < links; i++) extension += compliance * (links - i) * LINK_MASS * G;
  return (100 * extension) / (links * LINK_LENGTH);
}

/** Simulates the chain hanging from rest under gravity and records how much it stretches. */
export function simulateChain(o: ChainOptions): ChainRun {
  const n = o.links;
  // y[0] is the fixed top; masses 1..n hang below it, starting at their rest spacing.
  const y = Float64Array.from({ length: n + 1 }, (_, i) => -i * LINK_LENGTH);
  const v = new Float64Array(n + 1);
  const prev = new Float64Array(n + 1);
  const w = Float64Array.from({ length: n + 1 }, (_, i) => (i === 0 ? 0 : 1 / LINK_MASS));
  const lambda = new Float64Array(n);
  const h = 1 / 60 / o.substeps;
  const stretch: Point[] = [[0, 0]];
  const frames = Math.round(o.duration * 60);
  const measure = () => (100 * (y[0] - y[n] - n * LINK_LENGTH)) / (n * LINK_LENGTH);
  for (let f = 1; f <= frames; f++) {
    for (let s = 0; s < o.substeps; s++) {
      for (let i = 1; i <= n; i++) {
        prev[i] = y[i];
        v[i] -= h * G;
        y[i] += h * v[i];
      }
      lambda.fill(0);
      const alpha = o.compliance / (h * h);
      for (let it = 0; it < o.iterations; it++) {
        for (let k = 0; k < n; k++) {
          const a = k;
          const b = k + 1;
          const wSum = w[a] + w[b];
          // C = distance − rest; ∇C is ±1 along the chain.
          const c = y[a] - y[b] - LINK_LENGTH;
          let dl: number;
          if (o.method === 'pbd') {
            dl = (-o.stiffness * c) / wSum;
          } else {
            dl = (-c - alpha * lambda[k]) / (wSum + alpha);
            lambda[k] += dl;
          }
          y[a] += w[a] * dl;
          y[b] -= w[b] * dl;
        }
      }
      const damp = 1 / (1 + (o.damping ?? 4) * h);
      for (let i = 1; i <= n; i++) v[i] = ((y[i] - prev[i]) / h) * damp;
    }
    stretch.push([f / 60, measure()]);
  }
  return { stretch, finalStretch: measure() };
}
