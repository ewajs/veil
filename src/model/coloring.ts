/**
 * Graph coloring of constraints, so the GPU can solve many at once without two threads writing the
 * same vertex. See the guide's "The GPU" chapter.
 */

/** Most colors a constraint set may need. Cloth meshes need about 10 (triangles) to 20 (bending). */
export const MAX_COLORS = 64;

/** Constraints reordered so each color is one contiguous run. */
export interface Coloring {
  /** `order[n]` is the original index of the constraint now in position `n`. */
  readonly order: Uint32Array;
  /** Color `c` covers positions `colorStart[c] .. colorStart[c + 1]`; length `colors + 1`. */
  readonly colorStart: Uint32Array;
}

/**
 * Greedy coloring: each constraint takes the lowest color none of its vertices already uses. Two
 * constraints of the same color then never share a moving vertex, so a whole color can be solved in
 * parallel with exactly the result of solving it one by one. Vertices that never move (inverse mass
 * 0) don't count: a constraint never writes them.
 *
 * @param vertices `arity` vertex indices per constraint.
 * @param movable Whether each vertex can move (inverse mass > 0).
 * @throws If more than {@link MAX_COLORS} colors would be needed.
 */
export function colorConstraints(
  vertices: Uint32Array,
  arity: number,
  movable: (vertex: number) => boolean,
  vertexCount: number,
): Coloring {
  const count = vertices.length / arity;
  // Colors already used at each vertex, as two 32-bit masks (colors 0–31 and 32–63).
  const low = new Uint32Array(vertexCount);
  const high = new Uint32Array(vertexCount);
  const colorOf = new Uint8Array(count);
  const sizes = new Uint32Array(MAX_COLORS);
  let colors = 0;
  for (let n = 0; n < count; n++) {
    let usedLow = 0;
    let usedHigh = 0;
    for (let k = 0; k < arity; k++) {
      const v = vertices[arity * n + k];
      if (!movable(v)) continue;
      usedLow |= low[v];
      usedHigh |= high[v];
    }
    let color = -1;
    if (~usedLow >>> 0) color = 31 - Math.clz32(~usedLow & (usedLow + 1));
    else if (~usedHigh >>> 0) color = 32 + 31 - Math.clz32(~usedHigh & (usedHigh + 1));
    if (color < 0) throw new Error(`[veil] constraints need more than ${MAX_COLORS} colors`);
    for (let k = 0; k < arity; k++) {
      const v = vertices[arity * n + k];
      if (!movable(v)) continue;
      if (color < 32) low[v] |= 1 << color;
      else high[v] |= 1 << (color - 32);
    }
    colorOf[n] = color;
    sizes[color]++;
    colors = Math.max(colors, color + 1);
  }
  const colorStart = new Uint32Array(colors + 1);
  for (let c = 0; c < colors; c++) colorStart[c + 1] = colorStart[c] + sizes[c];
  const fill = colorStart.slice(0, colors);
  const order = new Uint32Array(count);
  for (let n = 0; n < count; n++) order[fill[colorOf[n]]++] = n;
  return { order, colorStart };
}
