import { createGrid, type ClothSpec, type Vec3, type WindSpec } from '../src';

/** Ids of the demo scenes, also used in the URL (`?scene=flag`). */
export type SceneId = 'square' | 'flag' | 'drape';

/** A demo scene: one cloth, what it is shown with, and where the camera looks from. */
export interface DemoScene {
  /** URL id. */
  readonly id: SceneId;
  /** Name in the panel. */
  readonly label: string;
  /** The cloth, with UVs for rendering. */
  readonly cloth: ClothSpec & { readonly uvs: Float32Array };
  /** Spheres drawn in the scene (colliders from milestone 3). */
  readonly spheres: readonly { readonly center: Vec3; readonly radius: number }[];
  /** Camera position and the point it orbits around. */
  readonly camera: { readonly position: Vec3; readonly target: Vec3 };
  /** The wind the scene starts with: speed m/s, direction degrees around +y from +x, gustiness. */
  readonly wind: { readonly speed: number; readonly direction: number; readonly gustiness: number };
}

/** A {@link DemoScene}'s wind as the world takes it. */
export function windSpec(wind: DemoScene['wind']): WindSpec {
  const a = (wind.direction * Math.PI) / 180;
  return {
    velocity: [wind.speed * Math.cos(a), 0, -wind.speed * Math.sin(a)],
    gustiness: wind.gustiness,
  };
}

/** Still air. */
const CALM = { speed: 0, direction: 0, gustiness: 0.5 };

/** Every demo scene, in panel order. */
export const SCENES: Record<SceneId, () => DemoScene> = {
  square: () => {
    const g = createGrid({ width: 1, height: 1, columns: 40, rows: 40, center: [0, 1.4, 0] });
    const top = 40 * g.stride;
    return {
      id: 'square',
      label: 'Hanging square',
      cloth: { ...g, pinned: new Uint32Array([top, top + 40]) },
      spheres: [],
      camera: { position: [0, 1.2, 2.6], target: [0, 1.1, 0] },
      wind: CALM,
    };
  },
  flag: () => {
    const g = createGrid({ width: 1.5, height: 1, columns: 45, rows: 30, center: [0.75, 1.6, 0] });
    const pole = Array.from({ length: 31 }, (_, j) => j * g.stride);
    return {
      id: 'flag',
      label: 'Flag',
      cloth: { ...g, pinned: new Uint32Array(pole) },
      spheres: [],
      camera: { position: [0.6, 1.4, 3], target: [0.6, 1.3, 0] },
      // Blowing away from the pole, a little towards the camera.
      wind: { speed: 4, direction: -10, gustiness: 0.6 },
    };
  },
  drape: () => {
    const g = createGrid({
      width: 1.2,
      height: 1.2,
      columns: 48,
      rows: 48,
      plane: 'xz',
      center: [0, 1.3, 0],
    });
    return {
      id: 'drape',
      label: 'Drape over a sphere',
      cloth: g,
      spheres: [{ center: [0, 0.8, 0], radius: 0.35 }],
      camera: { position: [1.6, 1.6, 2], target: [0, 0.8, 0] },
      wind: CALM,
    };
  },
};

/** The scene named in the URL, or the hanging square. */
export function sceneFromUrl(search: string): SceneId {
  const id = new URLSearchParams(search).get('scene');
  return id && id in SCENES ? (id as SceneId) : 'square';
}
