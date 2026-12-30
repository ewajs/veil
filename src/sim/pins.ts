/**
 * Moving pins: pinned vertices that follow a body, from where they were at the last frame to where
 * they are now, a step of the way per substep (see `WorldCore.updatePins`).
 */

/** Floats per moving pin: `[from x, y, z, vertex]`, `[to x, y, z, 0]` (`vertex` as integer bits). */
export const PIN_FLOATS = 8;

/** Where a cloth's pinned vertices are at the start and at the end of the coming frame. */
export interface PinMotion {
  /** The pinned vertices, local to the cloth. */
  readonly vertices: Uint32Array;
  /** `[x, y, z]` per pin at the frame's start, meters. */
  readonly from: Float32Array;
  /** The same at its end. */
  readonly to: Float32Array;
}

/**
 * Packs the pins that move this frame, {@link PIN_FLOATS} floats each, with world vertex indices.
 *
 * @param cloths Each cloth's pins and its first vertex in the world.
 * @param held World index of the grabbed vertex, which the hand moves instead, or null.
 */
export function packMovingPins(
  cloths: readonly { readonly pins: PinMotion; readonly vertexStart: number }[],
  held: number | null,
): Float32Array<ArrayBuffer> {
  const moving: [PinMotion, number, number][] = [];
  for (const { pins, vertexStart } of cloths) {
    const { from, to } = pins;
    pins.vertices.forEach((v, k) => {
      const still = [0, 1, 2].every((a) => from[3 * k + a] === to[3 * k + a]);
      if (!still && vertexStart + v !== held) moving.push([pins, k, vertexStart + v]);
    });
  }
  const data = new Float32Array(PIN_FLOATS * moving.length);
  const bits = new Uint32Array(data.buffer);
  moving.forEach(([pins, k, vertex], i) => {
    const o = PIN_FLOATS * i;
    data.set(pins.from.subarray(3 * k, 3 * k + 3), o);
    bits[o + 3] = vertex;
    data.set(pins.to.subarray(3 * k, 3 * k + 3), o + 4);
  });
  return data;
}

/**
 * Puts every moving pin where it is at `fraction` of the frame (`movePins.wgsl`), after the
 * prediction, which has kept where it was: its velocity then comes out like any vertex's.
 *
 * @param pos Positions, four floats per vertex.
 * @param pins From {@link packMovingPins}.
 */
export function movePins(pos: Float32Array, pins: Float32Array, fraction: number): void {
  const bits = new Uint32Array(pins.buffer, pins.byteOffset, pins.length);
  for (let o = 0; o < pins.length; o += PIN_FLOATS) {
    const v = 4 * bits[o + 3];
    for (let a = 0; a < 3; a++) {
      pos[v + a] = pins[o + a] * (1 - fraction) + pins[o + 4 + a] * fraction;
    }
  }
}
