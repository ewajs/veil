/**
 * Sleep: cloth bunched in a hand that keeps still stops moving. Folds tighter than a triangle can't
 * settle: contacts alone let them through each other, and untangling takes them apart again, for as
 * long as the hand holds them there. Real cloth has thickness and friction inside the fold, and lies
 * still. So once untangling has done its work (few vertices near the hand are in a crossing), the
 * cloth around the hand falls asleep: each substep, a vertex goes only {@link SLEEP_MOBILITY} of the
 * way it would. Colliders still push it in full. It wakes as soon as the hand moves or lets go, and
 * stays awake while a collider or a pin moves: the cloth has to follow the body under it.
 */

/** How far from the grab's target cloth falls asleep, meters: in full up to half, then fading out. */
export const SLEEP_REACH = 0.3;

/** What share of its way a vertex fully asleep goes each substep. */
export const SLEEP_MOBILITY = 0.02;

/** How many substeps falling asleep takes. */
export const SLEEP_RAMP = 120;

/**
 * A hand keeps still while the grab's target stays within this distance, meters (fingers tremble), and
 * so do every collider and every pin.
 */
export const SLEEP_STILL_REACH = 0.02;

/** How long the target must have kept still before the cloth may fall asleep, seconds. */
export const SLEEP_AFTER = 0.5;

/** How many vertices within reach may still be in a crossing when it does, at first … */
export const SLEEP_TANGLED = 4;

/** … and how many {@link SLEEP_TANGLED_TIME} seconds after the hand came to rest, rising evenly. */
export const SLEEP_TANGLED_LATE = 40;

/** See {@link SLEEP_TANGLED_LATE}. */
export const SLEEP_TANGLED_TIME = 4;

/** After this long, seconds, it falls asleep however tangled it is. */
export const SLEEP_LATEST = 5;

/** {@link sleepLimit} for cloth that must be awake. */
export const AWAKE = -1;

/**
 * Whole numbers the GPU keeps after the self-contacts' sums (`selfPush`): how many vertices near the
 * hand are in a crossing ({@link tangledNear}), and for how many substeps the cloth there has been
 * asleep ({@link sleepAfter}).
 */
export const SLEEP_SLOTS = 2;

/** {@link sleepLimit} for no limit: the largest `i32`. */
const ANY = 2 ** 31 - 1;

/**
 * At most how many vertices near a hand may be in a crossing for the cloth there to fall asleep, when
 * the hand has kept still for `still` seconds; {@link AWAKE} if it may not yet.
 */
export function sleepLimit(still: number): number {
  if (!(still >= SLEEP_AFTER)) return AWAKE;
  if (still >= SLEEP_LATEST) return ANY;
  const f = Math.min(1, (still - SLEEP_AFTER) / (SLEEP_TANGLED_TIME - SLEEP_AFTER));
  return Math.floor(SLEEP_TANGLED + (SLEEP_TANGLED_LATE - SLEEP_TANGLED) * f);
}

/**
 * How many vertices within {@link SLEEP_REACH} of `target` are in a crossing (part of
 * `selfCollide.wgsl`).
 *
 * @param pos `[x, y, z, invMass]` per vertex.
 * @param delta Untangling moves, `w` > 0 where the vertex is in a crossing.
 */
export function tangledNear(
  pos: Float32Array,
  delta: Float32Array,
  target: readonly [number, number, number],
): number {
  let count = 0;
  for (let o = 0; o < pos.length; o += 4) {
    if (!(delta[o + 3] > 0)) continue;
    const d = Math.hypot(pos[o] - target[0], pos[o + 1] - target[1], pos[o + 2] - target[2]);
    if (d < SLEEP_REACH) count++;
  }
  return count;
}

/**
 * How many substeps the cloth near the hand has been asleep after this one, up to
 * {@link SLEEP_RAMP} (part of `velocities.wgsl`). It falls asleep when some of it is `tangled`, but no
 * more than `limit` ({@link sleepLimit}): cloth with no crossing needs no sleep, and moves on in the
 * wind. Once asleep, it stays so until the limit is {@link AWAKE}.
 */
export function sleepAfter(asleep: number, tangled: number, limit: number): number {
  if (limit === AWAKE) return 0;
  const falls = asleep > 0 || (tangled > 0 && tangled <= limit);
  return falls ? Math.min(asleep + 1, SLEEP_RAMP) : 0;
}

/**
 * What share of its way a vertex `distance` meters from the hand goes, after `asleep` substeps of
 * sleep (part of `collide.wgsl`).
 */
export function sleepShare(asleep: number, distance: number): number {
  const near = Math.min(1, Math.max(0, 2 - (2 * distance) / SLEEP_REACH));
  return SLEEP_MOBILITY ** ((asleep / SLEEP_RAMP) * near);
}
