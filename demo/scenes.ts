import { createGrid, type ClothSpec, type ColliderSpec, type Vec3, type WindSpec } from '../src';

/** Ids of the demo scenes, also used in the URL (`?scene=flag`). */
export type SceneId = 'square' | 'flag' | 'drape' | 'rail';

/** A demo scene: one cloth, what it is shown with, and where the camera looks from. */
export interface DemoScene {
  /** URL id. */
  readonly id: SceneId;
  /** Name in the panel. */
  readonly label: string;
  /** The cloth, with UVs for rendering. */
  readonly cloth: ClothSpec & { readonly uvs: Float32Array };
  /** Solid shapes the cloth collides with (all drawn; the floor plane is drawn as the floor). */
  readonly colliders: readonly ColliderSpec[];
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

/** The floor, at y = 0. */
export const FLOOR: ColliderSpec = { kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] };

/** Every demo scene, in panel order. */
export const SCENES: Record<SceneId, () => DemoScene> = {
  square: () => {
    const g = createGrid({ width: 1, height: 1, columns: 40, rows: 40, center: [0, 1.4, 0] });
    const top = 40 * g.stride;
    return {
      id: 'square',
      label: 'Hanging square',
      cloth: { ...g, pinned: new Uint32Array([top, top + 40]) },
      colliders: [FLOOR],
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
      colliders: [FLOOR],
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
      colliders: [{ kind: 'sphere', center: [0, 0.8, 0], radius: 0.35 }, FLOOR],
      camera: { position: [1.6, 1.6, 2], target: [0, 0.8, 0] },
      wind: CALM,
    };
  },
  rail: () => {
    // A towel dropped over a rail, slightly off center so it slides a little before it settles.
    const g = createGrid({
      width: 0.7,
      height: 1.1,
      columns: 28,
      rows: 44,
      plane: 'xz',
      center: [0, 1.35, 0.08],
    });
    return {
      id: 'rail',
      label: 'Towel over a rail',
      cloth: { ...g, material: { friction: 0.5 } },
      colliders: [{ kind: 'capsule', a: [-0.6, 1.2, 0], b: [0.6, 1.2, 0], radius: 0.03 }, FLOOR],
      camera: { position: [1.4, 1.5, 1.8], target: [0, 0.9, 0] },
      wind: CALM,
    };
  },
};

/** The scene named in the URL, or the hanging square. */
export function sceneFromUrl(search: string): SceneId {
  const id = new URLSearchParams(search).get('scene');
  return id && id in SCENES ? (id as SceneId) : 'square';
}
