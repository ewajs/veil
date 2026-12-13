/**
 * Models for the "Stepping through time" and "Springs" explorers: one mass on one spring, stepped
 * with two different time-stepping rules. Not Veil's solver: a one-dimensional toy that shows the
 * idea in isolation.
 */
import type { Point } from './plot';

/** How a step advances position and velocity. */
export type Integrator = 'explicit' | 'semi-implicit';

/** One run of the oscillator. */
export interface OscillatorRun {
  /** Position over time, `[t, x]`. */
  readonly position: Point[];
  /** Total energy over time (kinetic + spring), as a fraction of the starting energy, `[t, E/E0]`. */
  readonly energy: Point[];
  /** The exact position over time, for comparison. */
  readonly exact: Point[];
}

/**
 * A 1 kg mass on a spring of stiffness `k` (N/m), released from 1 m with no velocity, stepped with
 * `h`-second steps for `duration` seconds.
 *
 * - explicit Euler moves with the old velocity, then updates the velocity with the old force;
 * - semi-implicit Euler updates the velocity first, then moves with the new velocity (what Veil's
 *   predict step does).
 */
export function oscillate(
  integrator: Integrator,
  k: number,
  h: number,
  duration: number,
): OscillatorRun {
  const omega = Math.sqrt(k);
  let x = 1;
  let v = 0;
  const e0 = 0.5 * k;
  const position: Point[] = [[0, x]];
  const energy: Point[] = [[0, 1]];
  const exact: Point[] = [];
  const steps = Math.round(duration / h);
  for (let i = 1; i <= steps; i++) {
    if (integrator === 'explicit') {
      const a = -k * x;
      x += h * v;
      v += h * a;
    } else {
      v += h * -k * x;
      x += h * v;
    }
    const t = i * h;
    position.push([t, x]);
    energy.push([t, (0.5 * v * v + 0.5 * k * x * x) / e0]);
  }
  const samples = 400;
  for (let i = 0; i <= samples; i++) {
    const t = (duration * i) / samples;
    exact.push([t, Math.cos(omega * t)]);
  }
  return { position, energy, exact };
}

/**
 * The largest step that keeps semi-implicit Euler stable on a spring of stiffness `k` with a 1 kg
 * mass: `h < 2 / ω`, with `ω = √(k / m)`. Past it, each step overshoots more than the last.
 */
export function stableStepLimit(k: number): number {
  return 2 / Math.sqrt(k);
}
