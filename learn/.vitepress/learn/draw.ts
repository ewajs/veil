/**
 * Draws cloth meshes on a 2D canvas for the guide's explorers: an orthographic view, triangles
 * painted back to front and shaded by how much they face the light. No WebGL: the explorers run
 * Veil's CPU solver and need nothing more.
 */

/**
 * Which way the camera looks. `front`: down −z (x right, y up). `side`: down +x (z right, y up).
 * `top`: down −y (x right, −z up). `oblique`: from the front, turned {@link OBLIQUE_YAW} to the
 * right and {@link OBLIQUE_PITCH} from above, to see slopes and drapes in depth.
 */
export type View = 'front' | 'side' | 'top' | 'oblique';

/** How far the oblique camera is turned around the vertical, radians. */
export const OBLIQUE_YAW = Math.PI / 7;
/** How far the oblique camera looks down, radians. */
export const OBLIQUE_PITCH = Math.PI / 8;

/** The window of world space to show, meters: `[left, right]` and `[bottom, top]` on screen. */
export interface Frame {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
}

/** One mesh to draw. */
export interface Drawable {
  /** `[x, y, z]` per vertex. */
  readonly positions: ArrayLike<number>;
  /** Three vertex indices per triangle. */
  readonly triangles: ArrayLike<number>;
  /** Base color, `[r, g, b]` 0–255. */
  readonly color: readonly [number, number, number];
  /** Optional per-triangle colors (overrides `color`), CSS strings. */
  readonly triangleColors?: readonly string[];
}

/** Screen coordinates (x right, y up) and depth (larger is nearer) of a world point. */
export function project(view: View, x: number, y: number, z: number): [number, number, number] {
  switch (view) {
    case 'front':
      return [x, y, z];
    case 'side':
      return [z, y, -x];
    case 'top':
      return [x, -z, y];
    case 'oblique': {
      const x1 = x * Math.cos(OBLIQUE_YAW) - z * Math.sin(OBLIQUE_YAW);
      const z1 = x * Math.sin(OBLIQUE_YAW) + z * Math.cos(OBLIQUE_YAW);
      return [
        x1,
        y * Math.cos(OBLIQUE_PITCH) - z1 * Math.sin(OBLIQUE_PITCH),
        z1 * Math.cos(OBLIQUE_PITCH) + y * Math.sin(OBLIQUE_PITCH),
      ];
    }
  }
}

/**
 * The world point under screen coordinates `sx`, `sy` (as {@link project} gives them), at the
 * depth of `near` (a world point): the inverse of `project` on the plane through `near` that faces
 * the viewer. For dragging a vertex with the pointer.
 */
export function unproject(
  view: View,
  sx: number,
  sy: number,
  near: readonly [number, number, number],
): [number, number, number] {
  switch (view) {
    case 'front':
      return [sx, sy, near[2]];
    case 'side':
      return [near[0], sy, sx];
    case 'top':
      return [sx, near[1], -sy];
    case 'oblique': {
      const depth = project(view, near[0], near[1], near[2])[2];
      // Undo the pitch, then the yaw.
      const y = sy * Math.cos(OBLIQUE_PITCH) + depth * Math.sin(OBLIQUE_PITCH);
      const z1 = depth * Math.cos(OBLIQUE_PITCH) - sy * Math.sin(OBLIQUE_PITCH);
      return [
        sx * Math.cos(OBLIQUE_YAW) + z1 * Math.sin(OBLIQUE_YAW),
        y,
        -sx * Math.sin(OBLIQUE_YAW) + z1 * Math.cos(OBLIQUE_YAW),
      ];
    }
  }
}

/** Light direction in view space (from the viewer's upper left, towards the scene). */
const LIGHT = normalize([-0.4, 0.6, 0.7]);

function normalize(v: readonly number[]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** A rectangle of the canvas, pixels. */
export interface Viewport {
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

/** Maps between view coordinates (see {@link project}) and pixels of a viewport. */
export interface ScreenMap {
  /** Pixel position of view coordinates `x`, `y`. */
  toPixels(x: number, y: number): [number, number];
  /** View coordinates of pixel `px`, `py`. */
  fromPixels(px: number, py: number): [number, number];
}

/** How `frame` is scaled to fit `viewport` and centered in it. */
export function screenMap(viewport: Viewport, frame: Frame): ScreenMap {
  const { left, width, height } = viewport;
  const sx = width / (frame.x[1] - frame.x[0]);
  const sy = height / (frame.y[1] - frame.y[0]);
  const s = Math.min(sx, sy);
  const ox = (width - s * (frame.x[1] - frame.x[0])) / 2;
  const oy = (height - s * (frame.y[1] - frame.y[0])) / 2;
  return {
    toPixels: (x, y) => [left + ox + (x - frame.x[0]) * s, height - oy - (y - frame.y[0]) * s],
    fromPixels: (px, py) => [
      (px - left - ox) / s + frame.x[0],
      (height - oy - py) / s + frame.y[0],
    ],
  };
}

/**
 * Clears `viewport` and draws the meshes in it, all triangles of all meshes sorted back to front,
 * `frame` scaled to fit and centered. `under` is drawn first, sorted on its own, so it never covers
 * `meshes` (a board a cloth lies on: a few millimeters apart, too close to sort reliably).
 */
export function drawMeshes(
  ctx: CanvasRenderingContext2D,
  viewport: Viewport,
  view: View,
  frame: Frame,
  meshes: readonly Drawable[],
  background: string,
  under: readonly Drawable[] = [],
): void {
  const { left, width, height } = viewport;
  ctx.fillStyle = background;
  ctx.fillRect(left, 0, width, height);
  const map = screenMap(viewport, frame);
  const toScreen = (p: [number, number, number]): [number, number] => map.toPixels(p[0], p[1]);

  const paint = (layer: readonly Drawable[]): void => {
    const faces: { depth: number; pts: [number, number][]; fill: string }[] = [];
    for (const m of layer) {
      const p = m.positions;
      const t = m.triangles;
      for (let f = 0; f < t.length / 3; f++) {
        const q = [0, 1, 2].map((k) => {
          const i = t[3 * f + k];
          return project(view, p[3 * i], p[3 * i + 1], p[3 * i + 2]);
        });
        const u = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]];
        const w = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
        const n = normalize([
          u[1] * w[2] - u[2] * w[1],
          u[2] * w[0] - u[0] * w[2],
          u[0] * w[1] - u[1] * w[0],
        ]);
        // Two-sided: shade by how much either side faces the light.
        const light = 0.35 + 0.65 * Math.abs(n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
        const [r, g, b] = m.color;
        faces.push({
          depth: (q[0][2] + q[1][2] + q[2][2]) / 3,
          pts: q.map(toScreen),
          fill:
            m.triangleColors?.[f] ??
            `rgb(${Math.round(r * light)} ${Math.round(g * light)} ${Math.round(b * light)})`,
        });
      }
    }
    faces.sort((a, b) => a.depth - b.depth);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.6;
    for (const face of faces) {
      ctx.beginPath();
      ctx.moveTo(...face.pts[0]);
      ctx.lineTo(...face.pts[1]);
      ctx.lineTo(...face.pts[2]);
      ctx.closePath();
      ctx.fillStyle = face.fill;
      ctx.strokeStyle = face.fill; // hides hairline seams between triangles
      ctx.fill();
      ctx.stroke();
    }
  };
  paint(under);
  paint(meshes);
}
