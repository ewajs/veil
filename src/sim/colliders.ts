/**
 * Colliders: validation, the packed layout both worlds use (the GPU uploads it as a uniform array),
 * and the contact math of one vertex against one collider. See the guide's "Collisions" chapter.
 */
import { DEFAULT_COLLIDER_FRICTION, MAX_COLLIDERS, type ColliderSpec, type Vec3 } from '../types';
import { UNTANGLE_PRESSED_UP } from './untangle';

/** Kind codes in the packed layout. */
export enum ColliderKind {
  Plane = 0,
  Sphere = 1,
  Capsule = 2,
}

/**
 * Floats per packed collider: a header `[kind, friction, radius, spin]` (the kind as
 * a float, the spin as the angle turned during the frame), then the shape's two
 * points at the start of the frame and at its end, `[a₀, 0, b₀, 0, a₁, 0, b₁, 0]`. A plane's points
 * are a point on it and its unit normal; a sphere's are its center twice; a capsule's, its ends.
 */
export const COLLIDER_FLOATS = 20;

/** A collider reduced to what the kernels need. */
export interface ResolvedCollider {
  readonly kind: ColliderKind;
  readonly friction: number;
  /** 0 for planes. */
  readonly radius: number;
  readonly a: Vec3;
  readonly b: Vec3;
  /** Turn about the axis from `a` to `b`, radians; 0 but for capsules. */
  readonly spin: number;
}

const finite = (v: Vec3) => v.length === 3 && v.every(Number.isFinite);

/**
 * Checks a collider and reduces it to two points and a radius.
 *
 * @throws If a point or a spin isn't finite, a radius isn't positive, a plane's normal is zero or the friction
 *   is negative.
 */
export function resolveCollider(spec: ColliderSpec): ResolvedCollider {
  const friction = spec.friction ?? DEFAULT_COLLIDER_FRICTION;
  if (!(friction >= 0)) throw new Error('[veil] collider friction must be zero or positive');
  switch (spec.kind) {
    case 'plane': {
      const [x, y, z] = spec.normal;
      const len = Math.hypot(x, y, z);
      if (!finite(spec.point) || !finite(spec.normal) || !(len > 0)) {
        throw new Error('[veil] a plane needs a finite point and a non-zero normal');
      }
      return {
        kind: ColliderKind.Plane,
        friction,
        radius: 0,
        a: [...spec.point],
        b: [x / len, y / len, z / len],
        spin: 0,
      };
    }
    case 'sphere':
      if (!finite(spec.center) || !(spec.radius > 0 && Number.isFinite(spec.radius))) {
        throw new Error('[veil] a sphere needs a finite center and a positive radius');
      }
      return {
        kind: ColliderKind.Sphere,
        friction,
        radius: spec.radius,
        a: [...spec.center],
        b: [...spec.center],
        spin: 0,
      };
    case 'capsule':
      if (
        !finite(spec.a) ||
        !finite(spec.b) ||
        !(spec.radius > 0 && Number.isFinite(spec.radius)) ||
        !Number.isFinite(spec.spin ?? 0)
      ) {
        throw new Error('[veil] a capsule needs finite ends, a positive radius and a finite spin');
      }
      return {
        kind: ColliderKind.Capsule,
        friction,
        radius: spec.radius,
        a: [...spec.a],
        b: [...spec.b],
        spin: spec.spin ?? 0,
      };
    default:
      throw new Error('[veil] unknown collider kind');
  }
}

/** A collider's pose at the start and at the end of the coming frame. */
export interface ColliderMotion {
  readonly from: ResolvedCollider;
  readonly to: ResolvedCollider;
}

/**
 * About how far a collider's surface moved between two poses, meters: the most its points did, plus
 * its turn about its own axis. For a plane, a turn counts as if seen from 1 m away.
 */
export function colliderTravel(from: ResolvedCollider, to: ResolvedCollider): number {
  const moved = (p: Vec3, q: Vec3) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
  return (
    Math.max(moved(from.a, to.a), moved(from.b, to.b)) +
    Math.abs(to.radius - from.radius) +
    Math.abs(to.spin - from.spin) * to.radius
  );
}

/** Packs up to {@link MAX_COLLIDERS} colliders into `COLLIDER_FLOATS` floats each. */
export function packColliders(colliders: readonly ColliderMotion[]): Float32Array<ArrayBuffer> {
  const data = new Float32Array(COLLIDER_FLOATS * MAX_COLLIDERS);
  colliders.forEach(({ from, to }, i) => {
    const o = COLLIDER_FLOATS * i;
    data[o] = to.kind;
    data[o + 1] = to.friction;
    data[o + 2] = to.radius;
    data[o + 3] = to.spin - from.spin;
    data.set(from.a, o + 4);
    data.set(from.b, o + 8);
    data.set(to.a, o + 12);
    data.set(to.b, o + 16);
  });
  return data;
}

/** Scratch for {@link collideVertex}: the contact normal, distance and the surface's motion. */
const contact = { nx: 0, ny: 0, nz: 0, d: 0, mx: 0, my: 0, mz: 0 };

/**
 * Where the collider's surface is relative to point `(x, y, z)` at fraction `f` of the frame:
 * fills {@link contact} with the outward normal, the signed distance from the surface, and how far
 * the surface point under `(x, y, z)` moved between fractions `f0` and `f`.
 */
function surface(
  data: Float32Array,
  kind: ColliderKind,
  o: number,
  x: number,
  y: number,
  z: number,
  f0: number,
  f: number,
): void {
  const at = (k: number, t: number) => data[o + 4 + k] + (data[o + 12 + k] - data[o + 4 + k]) * t;
  const radius = data[o + 2];
  if (kind === ColliderKind.Plane) {
    const nx = at(4, f);
    const ny = at(5, f);
    const nz = at(6, f);
    const len = Math.hypot(nx, ny, nz) || 1;
    contact.nx = nx / len;
    contact.ny = ny / len;
    contact.nz = nz / len;
    contact.d =
      (x - at(0, f)) * contact.nx + (y - at(1, f)) * contact.ny + (z - at(2, f)) * contact.nz;
    contact.mx = at(0, f) - at(0, f0);
    contact.my = at(1, f) - at(1, f0);
    contact.mz = at(2, f) - at(2, f0);
    return;
  }
  // Sphere and capsule: the nearest point on the axis segment (a sphere's segment has no length).
  const ax = at(0, f);
  const ay = at(1, f);
  const az = at(2, f);
  const sx = at(4, f) - ax;
  const sy = at(5, f) - ay;
  const sz = at(6, f) - az;
  const ss = sx * sx + sy * sy + sz * sz;
  const s =
    ss > 0 ? Math.min(1, Math.max(0, ((x - ax) * sx + (y - ay) * sy + (z - az) * sz) / ss)) : 0;
  const qx = ax + s * sx;
  const qy = ay + s * sy;
  const qz = az + s * sz;
  let nx = x - qx;
  let ny = y - qy;
  let nz = z - qz;
  const len = Math.hypot(nx, ny, nz);
  if (len > 1e-9) {
    nx /= len;
    ny /= len;
    nz /= len;
  } else {
    nx = 0;
    ny = 1;
    nz = 0;
  }
  contact.nx = nx;
  contact.ny = ny;
  contact.nz = nz;
  contact.d = len - radius;
  // The axis point at the same parameter, one fraction earlier.
  const p0x = at(0, f0) + s * (at(4, f0) - at(0, f0));
  const p0y = at(1, f0) + s * (at(5, f0) - at(1, f0));
  const p0z = at(2, f0) + s * (at(6, f0) - at(2, f0));
  contact.mx = qx - p0x;
  contact.my = qy - p0y;
  contact.mz = qz - p0z;
  // A capsule that turns also sweeps its surface around that axis point: take the offset from the
  // axis, L = radius·n, back by the rotation that brings the axis to its earlier direction, with
  // w = u × u₀ (sine) and c = u · u₀ (cosine): R L = L + w × L + w × (w × L) / (1 + c).
  const s0x = at(4, f0) - at(0, f0);
  const s0y = at(5, f0) - at(1, f0);
  const s0z = at(6, f0) - at(2, f0);
  const lengths = Math.sqrt(ss) * Math.hypot(s0x, s0y, s0z);
  if (!(lengths > 0)) return;
  const wx = (sy * s0z - sz * s0y) / lengths;
  const wy = (sz * s0x - sx * s0z) / lengths;
  const wz = (sx * s0y - sy * s0x) / lengths;
  const c = Math.max(-0.99, (sx * s0x + sy * s0y + sz * s0z) / lengths);
  const kx = radius * (wy * nz - wz * ny);
  const ky = radius * (wz * nx - wx * nz);
  const kz = radius * (wx * ny - wy * nx);
  contact.mx -= kx + (wy * kz - wz * ky) / (1 + c);
  contact.my -= ky + (wz * kx - wx * kz) / (1 + c);
  contact.mz -= kz + (wx * ky - wy * kx) / (1 + c);
  // Its spin moves the surface around the axis itself: angle · u × L, small within a substep.
  const turn = (data[o + 3] * (f - f0) * radius) / Math.sqrt(ss);
  contact.mx += turn * (sy * nz - sz * ny);
  contact.my += turn * (sz * nx - sx * nz);
  contact.mz += turn * (sx * ny - sy * nx);
}

/**
 * Pushes vertex `o` of `pos` (`[x, y, z, w]` per vertex) out of every collider to at least
 * `thickness` from its surface, then applies Coulomb friction against the surface's own motion over
 * the substep (as in Macklin et al. 2014): the sliding part of the vertex's motion is removed up to
 * `μ` times the push, entirely if it is smaller (the vertex sticks).
 *
 * @param f0 Fraction of the frame at the start of the substep.
 * @param f Fraction of the frame at its end.
 * @returns Whether the vertex lies on a plane that faces up (see `UNTANGLE_PRESSED`).
 */
export function collideVertex(
  pos: Float32Array,
  prev: Float32Array,
  o: number,
  colliders: Float32Array,
  count: number,
  thickness: number,
  friction: number,
  f0: number,
  f: number,
): boolean {
  let lies = false;
  for (let c = 0; c < count; c++) {
    const base = COLLIDER_FLOATS * c;
    const kind: ColliderKind = colliders[base];
    surface(colliders, kind, base, pos[o], pos[o + 1], pos[o + 2], f0, f);
    const push = thickness - contact.d;
    if (!(push > 0)) continue;
    lies ||= kind === ColliderKind.Plane && contact.ny > UNTANGLE_PRESSED_UP;
    pos[o] += contact.nx * push;
    pos[o + 1] += contact.ny * push;
    pos[o + 2] += contact.nz * push;
    // Motion over the substep relative to the surface, and its part along the surface.
    const dx = pos[o] - prev[o] - contact.mx;
    const dy = pos[o + 1] - prev[o + 1] - contact.my;
    const dz = pos[o + 2] - prev[o + 2] - contact.mz;
    const dn = dx * contact.nx + dy * contact.ny + dz * contact.nz;
    const tx = dx - dn * contact.nx;
    const ty = dy - dn * contact.ny;
    const tz = dz - dn * contact.nz;
    const slide = Math.hypot(tx, ty, tz);
    if (!(slide > 0)) continue;
    const mu = Math.sqrt(friction * colliders[base + 1]);
    const k = Math.min(1, (mu * push) / slide);
    pos[o] -= tx * k;
    pos[o + 1] -= ty * k;
    pos[o + 2] -= tz * k;
  }
  return lies;
}
