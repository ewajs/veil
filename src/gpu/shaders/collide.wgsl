// Per-vertex constraints, after stretch and bending: the untangling move and the self-contacts' push
// (from untangle.wgsl and selfCollide.wgsl; zero without self-collision), the long-range attachment to the nearest pinned
// vertex, sleep, then every collider with thickness and friction, and last whether the vertex is
// pressed. Each thread writes only its own vertex.
// CPU twin: `constrainVertices` in src/cpu/kernels.ts, `applySelfPush` in src/sim/selfCollision.ts,
// `sleepShare` in src/sim/sleep.ts, `collideVertex` in src/sim/colliders.ts and `pressVertex` in
// src/sim/untangle.ts.

// A collider packed by `packColliders` (src/sim/colliders.ts): `head` is (kind, friction, radius, spin over the frame),
// then the shape's two points at the start of the frame (a0, b0) and at its end (a1, b1).
struct Collider {
  head: vec4<f32>,
  a0: vec4<f32>,
  b0: vec4<f32>,
  a1: vec4<f32>,
  b1: vec4<f32>,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> prev: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> vertexParams: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> vertexAnchor: array<u32>;
@group(0) @binding(5) var<uniform> colliders: array<Collider, MAX_COLLIDERS>;
@group(0) @binding(6) var<storage, read_write> selfDelta: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read> restState: array<vec4<f32>>;
// Written atomically by selfCollide.wgsl; here each thread touches its own vertex only.
@group(0) @binding(8) var<storage, read_write> selfPush: array<i32>;

// Where a collider's surface is relative to a point: outward normal, signed distance, and how far the
// surface point under it moved between two fractions of the frame.
struct Contact {
  n: vec3<f32>,
  d: f32,
  m: vec3<f32>,
}

fn surface(c: Collider, x: vec3<f32>, f0: f32, f: f32) -> Contact {
  let a = mix(c.a0.xyz, c.a1.xyz, f);
  let b = mix(c.b0.xyz, c.b1.xyz, f);
  var out: Contact;
  if (u32(c.head.x) == 0u) {
    // Plane: a is a point on it, b its normal.
    let len = length(b);
    out.n = b / select(1.0, len, len > 0.0);
    out.d = dot(x - a, out.n);
    out.m = a - mix(c.a0.xyz, c.a1.xyz, f0);
    return out;
  }
  // Sphere and capsule: the nearest point on the axis segment.
  let s = b - a;
  let ss = dot(s, s);
  let t = select(0.0, clamp(dot(x - a, s) / ss, 0.0, 1.0), ss > 0.0);
  let q = a + t * s;
  let r = x - q;
  let len = length(r);
  out.n = select(vec3<f32>(0.0, 1.0, 0.0), r / len, len > 1e-9);
  out.d = len - c.head.z;
  let a0 = mix(c.a0.xyz, c.a1.xyz, f0);
  let b0 = mix(c.b0.xyz, c.b1.xyz, f0);
  let s0 = b0 - a0;
  out.m = q - (a0 + t * s0);
  // A capsule that turns also sweeps its surface around the axis point (see `surface` in
  // colliders.ts).
  let lengths = length(s) * length(s0);
  if (lengths > 0.0) {
    let w = cross(s, s0) / lengths;
    let k = cross(w, c.head.z * out.n);
    out.m -= k + cross(w, k) / (1.0 + max(-0.99, dot(s, s0) / lengths));
    // Its spin about the axis itself.
    out.m += c.head.w * (f - f0) * c.head.z / length(s) * cross(s, out.n);
  }
  return out;
}

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= params.vertexCount) {
    return;
  }
  let p = pos[i];
  if (p.w <= 0.0) {
    // Picked up from the floor: no longer pressed, bit by bit.
    if (selfDelta[i].w < 0.0) {
      selfDelta[i].w = min(selfDelta[i].w + 1.0, 0.0);
    }
    return;
  }
  var x = p.xyz + selfDelta[i].xyz;
  let vp = vertexParams[i];

  // The self-contacts' push, held to the largest any one contact asks for. The part that undoes
  // overlap from before the substep moves its start too: it changes where the vertex is, not its
  // velocity.
  var start = prev[i].xyz;
  let o = SELF_PUSH_SLOTS * i;
  let contacts = selfPush[o + 6u];
  if (contacts > 0) {
    let push = vec3<f32>(vec3<i32>(selfPush[o], selfPush[o + 1u], selfPush[o + 2u])) / SELF_PUSH_UNITS;
    let still = vec3<f32>(vec3<i32>(selfPush[o + 3u], selfPush[o + 4u], selfPush[o + 5u])) / SELF_PUSH_UNITS;
    let len = length(push);
    let most = min(SELF_MAX_CORRECTION, f32(selfPush[o + 8u]) / SELF_PUSH_UNITS);
    let scale = select(1.0, most / len, len > most);
    x += scale * push;
    start += scale * still;
    prev[i] = vec4<f32>(start, prev[i].w);
    for (var k = 0u; k < 7u; k++) {
      selfPush[o + k] = 0;
    }
    selfPush[o + 8u] = 0;
  }
  // The crowd follows the count up at once and down one per substep.
  selfPush[o + 7u] = max(contacts, selfPush[o + 7u] - 1);

  // Long-range attachment: no farther from the anchor than along the fabric at rest.
  let anchor = vertexAnchor[i];
  if (anchor != NONE) {
    let a = pos[anchor].xyz;
    let r = x - a;
    let d = length(r);
    if (d > vp.w) {
      // A vertex a soft grab holds (made heavier, see `grab`) gives way in proportion.
      let share = min(1.0, p.w / restState[i].w);
      x = mix(x, a + r * (vp.w / d), share);
    }
  }

  // Asleep near a hand that keeps still: it goes only a small share of its way, unless the hand holds
  // it (heavier than at rest).
  let asleep = selfPush[SELF_PUSH_SLOTS * params.vertexCount + SLEEP_ASLEEP_SLOT];
  if (asleep > 0 && params.grabVertex != NONE && p.w >= HELD_SHARE * restState[i].w) {
    let near = clamp(2.0 - 2.0 * distance(x, params.grabTarget) / SLEEP_REACH, 0.0, 1.0);
    x = mix(start, x, pow(SLEEP_MOBILITY, f32(asleep) / f32(SLEEP_RAMP) * near));
  }

  var lies = false;
  // Colliders: push out to the thickness, then Coulomb friction against the surface's motion.
  for (var k = 0u; k < params.colliderCount; k++) {
    let c = colliders[k];
    let hit = surface(c, x, params.fraction0, params.fraction);
    let push = vp.y - hit.d;
    if (!(push > 0.0)) {
      continue;
    }
    lies = lies || (u32(c.head.x) == 0u && hit.n.y > UNTANGLE_PRESSED_UP);
    x += hit.n * push;
    let dx = x - start - hit.m;
    let tangent = dx - dot(dx, hit.n) * hit.n;
    let slide = length(tangent);
    if (!(slide > 0.0)) {
      continue;
    }
    let mu = sqrt(vp.z * c.head.y);
    x -= tangent * min(1.0, mu * push / slide);
  }
  pos[i] = vec4<f32>(x, p.w);

  // Pressed on the floor, or by the layers around (w < 0): untangle.wgsl leaves it alone.
  let w = selfDelta[i].w;
  let pressed = max(f32(max(select(0, UNTANGLE_PRESSED, lies), selfPush[o + 9u])), -w - 1.0);
  selfDelta[i].w = select(max(w, 0.0), -pressed, pressed > 0.0);
  selfPush[o + 9u] = 0;
}
