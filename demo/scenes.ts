import { createGrid, type ClothSpec, type ColliderSpec, type Vec3, type WindSpec } from '../src';

/** Ids of the demo scenes, also used in the URL (`?scene=flag`). */
export type SceneId = 'square' | 'flag' | 'drape' | 'rail' | 'skirt';

/** A demo scene: one cloth, what it is shown with, and where the camera looks from. */
export interface DemoScene {
  /** URL id. */
  readonly id: SceneId;
  /** Name in the panel. */
  readonly label: string;
  /** The cloth (its UVs, when it has one per vertex, are also used for rendering). */
  readonly cloth: ClothSpec;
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
  skirt: () => {
    // A tube of fabric hung by its waist from twelve points of a hoop: wind presses the front
    // against the back, which only self-collision keeps apart.
    const around = 48;
    const rows = 28;
    const [radius, top, length] = [0.2, 1.5, 0.7];
    const positions = new Float32Array(3 * around * (rows + 1));
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < around; i++) {
        const a = (2 * Math.PI * i) / around;
        positions.set(
          [radius * Math.cos(a), top - (length * j) / rows, radius * Math.sin(a)],
          3 * (j * around + i),
        );
      }
    }
    const triangles: number[] = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < around; i++) {
        const a = j * around + i;
        const b = j * around + ((i + 1) % around);
        const [c, d] = [a + around, b + around];
        // Counter-clockwise seen from outside: the front of each triangle is the skirt's outside.
        if ((i + j) % 2) triangles.push(a, b, c, b, d, c);
        else triangles.push(a, d, c, a, b, d);
      }
    }
    const pinned = Uint32Array.from({ length: 12 }, (_, i) => (i * around) / 12);
    return {
      id: 'skirt',
      label: 'Skirt in a breeze',
      cloth: {
        positions,
        triangles: Uint32Array.from(triangles),
        pinned,
        // A closed garment: air reaching the inside has come through the other side.
        material: { innerWind: 0.2 },
      },
      colliders: [FLOOR],
      camera: { position: [1.1, 1.3, 1.4], target: [0, 1.15, 0] },
      wind: { speed: 1.2, direction: 0, gustiness: 0.5 },
    };
  },
};

/** The scene named in the URL, or the hanging square. */
export function sceneFromUrl(search: string): SceneId {
  const id = new URLSearchParams(search).get('scene');
  return id && id in SCENES ? (id as SceneId) : 'square';
}
