/** How one rendered frame is split into substeps. */
export interface SubstepPlan {
  /** Number of substeps this frame (0 for an empty or invalid frame). */
  readonly count: number;
  /** Duration of each substep, seconds. */
  readonly dt: number;
}

/**
 * Splits a frame into equal substeps no longer than `substepDt`.
 *
 * The frame is first clamped to `maxFrameDt`, so a long hiccup slows the cloth down for a moment
 * instead of simulating seconds in one go. The substeps then cover the (clamped) frame exactly, so
 * the cloth keeps real time at any frame rate. XPBD's compliance keeps a material equally stiff
 * whatever the substep length, so the count may vary from frame to frame.
 */
export function planSubsteps(frameDt: number, substepDt: number, maxFrameDt: number): SubstepPlan {
  if (!(frameDt > 0) || !Number.isFinite(frameDt)) return { count: 0, dt: 0 };
  const frame = Math.min(frameDt, maxFrameDt);
  // The epsilon keeps a frame of exactly k substeps from rounding up to k + 1.
  const count = Math.max(1, Math.ceil(frame / substepDt - 1e-9));
  return { count, dt: frame / count };
}
