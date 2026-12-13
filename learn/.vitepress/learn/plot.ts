/** A point `[x, y]` of a plotted series. */
export type Point = readonly [number, number];

/**
 * About `count` evenly spaced, round tick values (1, 2 or 5 times a power of ten) covering
 * `[lo, hi]`.
 */
export function niceTicks(lo: number, hi: number, count: number): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power;
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step - 1e-9) * step; t <= hi + 1e-9 * step; t += step) {
    ticks.push(Math.abs(t) < 1e-12 * step ? 0 : Number(t.toPrecision(12)));
  }
  return ticks;
}
