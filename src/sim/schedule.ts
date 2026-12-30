/** Most of a frame's time the solver may take on the GPU before it settles for fewer substeps. */
export const GPU_FRAME_SHARE = 0.6;

/** How one rendered frame is split into substeps. */
export interface SubstepPlan {
  /** Number of substeps this frame (0 for an empty or invalid frame). */
  readonly count: number;
  /** Duration of each substep, seconds. */
  readonly dt: number;
}

/**
 * Splits a frame into equal substeps no longer than `substepDt`, and runs at most `maxSubsteps` of
 * them (see `affordableSubsteps`).
 *
 * The frame is first clamped to `maxFrameDt`, so a long hiccup slows the cloth down for a moment
 * instead of simulating seconds in one go. The substeps then cover the (clamped) frame exactly, so
 * the cloth keeps real time at any frame rate, unless `maxSubsteps` cuts them short: that slows it
 * down too. XPBD's compliance keeps a material equally stiff whatever the substep length, so the
 * count may vary from frame to frame.
 */
export function planSubsteps(
  frameDt: number,
  substepDt: number,
  maxFrameDt: number,
  maxSubsteps = Infinity,
): SubstepPlan {
  if (!(frameDt > 0) || !Number.isFinite(frameDt)) return { count: 0, dt: 0 };
  const frame = Math.min(frameDt, maxFrameDt);
  // The epsilon keeps a frame of exactly k substeps from rounding up to k + 1.
  const count = Math.max(1, Math.ceil(frame / substepDt - 1e-9));
  return { count: Math.min(count, maxSubsteps), dt: frame / count };
}

/**
 * The most substeps a frame of `frameDt` seconds should take when each costs `substepMs` of GPU time.
 *
 * Substeps cover the time that passed, so a slow frame asks for more of them, costs more, and makes
 * the next frame slower still: a page that could run at 55 fps ends up at 34. Past
 * {@link GPU_FRAME_SHARE} of the frame, the rest are left out and the cloth moves a little slower
 * than real time. That beats the two other ways out: at the frame clamp it slows down as much, with
 * half the frames; and with longer substeps the layers of a heap pass through each other (2 to 3.5
 * times as many crossings, measured on three sizes of heap). Never fewer than a 60 Hz frame takes.
 * A page that is slow for another reason (a phone saving power draws 30 frames a second) keeps all
 * of them.
 */
export function affordableSubsteps(frameDt: number, substepDt: number, substepMs: number): number {
  const least = planSubsteps(1 / 60, substepDt, 1 / 60).count;
  return Math.max(least, Math.floor((GPU_FRAME_SHARE * 1000 * frameDt) / substepMs));
}
