// Per-vertex constraints, after stretch and bending: the self-collision correction (from
// selfCollide.wgsl; zero without self-collision), the long-range attachment to the nearest pinned
// vertex, then every collider with thickness and friction. Each thread writes only its own vertex.
// CPU twin: `constrainVertices` in src/cpu/kernels.ts and `collideVertex` in src/sim/colliders.ts.

// A collider packed by `packColliders` (src/sim/colliders.ts): `head` is (kind, friction, radius, 0),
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
@group(0) @binding(2) var<storage, read> prev: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> vertexParams: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> vertexAnchor: array<u32>;
@group(0) @binding(5) var<uniform> colliders: array<Collider, MAX_COLLIDERS>;
@group(0) @binding(6) var<storage, read> selfDelta: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read> restState: array<vec4<f32>>;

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
  out.m = q - (a0 + t * (b0 - a0));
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
    return;
  }
  var x = p.xyz + selfDelta[i].xyz;
  let vp = vertexParams[i];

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

  // Colliders: push out to the thickness, then Coulomb friction against the surface's motion.
  let start = prev[i].xyz;
  for (var k = 0u; k < params.colliderCount; k++) {
    let c = colliders[k];
    let hit = surface(c, x, params.fraction0, params.fraction);
    let push = vp.y - hit.d;
    if (!(push > 0.0)) {
      continue;
    }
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
}
