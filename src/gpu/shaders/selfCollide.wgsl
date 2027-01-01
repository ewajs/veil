// Self-collision, every substep: each vertex against its candidate triangles. A contact pushes the
// vertex one way and the triangle's corners the other, so the pushes on one vertex come from many
// threads: they are summed atomically in `selfPush`, in whole numbers, whose total doesn't depend on
// the order. The collide pass applies the sums and clears them. See `selfCollisionPushes` in
// src/sim/selfCollision.ts, its CPU twin, for the model. (No atomicCompareExchangeWeak:
// WebKit miscompiles it.)

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> prev: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> triangles: array<vec4<u32>>;
@group(0) @binding(4) var<storage, read> candidates: array<u32>;
@group(0) @binding(5) var<storage, read> vertexParams: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read> triangleBoundary: array<u32>;
@group(0) @binding(7) var<storage, read> selfDelta: array<vec4<f32>>;
@group(0) @binding(8) var<storage, read_write> selfPush: array<atomic<i32>>;

// Unit normal of a triangle, or zero if it is degenerate.
fn unitNormal(a: vec3<f32>, b: vec3<f32>, c: vec3<f32>) -> vec3<f32> {
  let n = cross(b - a, c - a);
  let len = length(n);
  return select(vec3<f32>(0.0), n / len, len > 1e-12);
}

// How many contacts share the pushes on vertex i.
fn crowdOf(i: u32) -> i32 {
  return atomicLoad(&selfPush[SELF_PUSH_SLOTS * i + 7u]);
}

// Adds a push to vertex i, unless it is untangling: `still` is the part of it that changes no
// velocity, `full` how far the contact alone would move it.
fn add(i: u32, push: vec3<f32>, still: vec3<f32>, full: f32) {
  if (selfDelta[i].w > 0.0) {
    return;
  }
  let o = SELF_PUSH_SLOTS * i;
  let p = vec3<i32>(push * SELF_PUSH_UNITS);
  let q = vec3<i32>(still * SELF_PUSH_UNITS);
  atomicAdd(&selfPush[o], p.x);
  atomicAdd(&selfPush[o + 1u], p.y);
  atomicAdd(&selfPush[o + 2u], p.z);
  atomicAdd(&selfPush[o + 3u], q.x);
  atomicAdd(&selfPush[o + 4u], q.y);
  atomicAdd(&selfPush[o + 5u], q.z);
  atomicAdd(&selfPush[o + 6u], 1);
  atomicMax(&selfPush[o + 8u], i32(full * SELF_PUSH_UNITS));
}

// How pressed vertex i is (see UNTANGLE_PRESSED in src/sim/untangle.ts).
fn pressedOf(i: u32) -> i32 {
  return i32(-selfDelta[i].w);
}

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let v = id.x;
  if (v >= params.vertexCount) {
    return;
  }
  let base = (SELF_CANDIDATES + 1u) * v;
  let count = candidates[base];
  let p = pos[v];
  // Count the vertices near the hand that are in a crossing (see `tangledNear` in src/sim/sleep.ts).
  if (params.sleepLimit >= 0 && selfDelta[v].w > 0.0 &&
      distance(p.xyz, params.grabTarget) < SLEEP_REACH) {
    atomicAdd(&selfPush[SELF_PUSH_SLOTS * params.vertexCount + SLEEP_TANGLED_SLOT], 1);
  }
  // Part of a crossing (marked by untangle.wgsl): no contact holds it on the side it went to.
  if (count == 0u || !(p.w > 0.0) || selfDelta[v].w > 0.0) {
    return;
  }
  let x = p.xyz;
  let start = prev[v].xyz;
  let thickness = vertexParams[v].y;
  let mu = vertexParams[v].z;
  for (var k = 0u; k < count; k++) {
    let t = candidates[base + 1u + k];
    let tri = triangles[t];
    // Close layers pass on that they are pressed, touching or not.
    let passed = max(max(pressedOf(v), pressedOf(tri.x)), max(pressedOf(tri.y), pressedOf(tri.z))) -
      UNTANGLE_PRESSED_HOP;
    if (passed > 0) {
      atomicMax(&selfPush[SELF_PUSH_SLOTS * v + 9u], passed);
      atomicMax(&selfPush[SELF_PUSH_SLOTS * tri.x + 9u], passed);
      atomicMax(&selfPush[SELF_PUSH_SLOTS * tri.y + 9u], passed);
      atomicMax(&selfPush[SELF_PUSH_SLOTS * tri.z + 9u], passed);
    }
    let a = pos[tri.x];
    let b = pos[tri.y];
    let c = pos[tri.z];
    let n = unitNormal(a.xyz, b.xyz, c.xyz);
    if (all(n == vec3<f32>(0.0))) {
      continue;
    }
    let hit = closestOnTriangle(x, a.xyz, b.xyz, c.xyz);
    let bary = hit.bary;
    let pa = prev[tri.x].xyz;
    let pb = prev[tri.y].xyz;
    let pc = prev[tri.z].xyz;
    // From the closest point to the vertex, now and at the start of the substep.
    let r = x - hit.q;
    let s = start - (bary.x * pa + bary.y * pb + bary.z * pc);
    let along = dot(r, n);
    let lateral = length(r - along * n);
    let near = bary > vec3<f32>(SELF_INTERIOR);
    let edges = triangleBoundary[t];
    let hem = ((edges & 1u) != 0u && !near.z) || ((edges & 2u) != 0u && !near.x) ||
      ((edges & 4u) != 0u && !near.y);
    var dir: vec3<f32>;
    var gap: f32;
    if (all(near) || (hem && lateral <= thickness)) {
      // Over the triangle (or just past its hem): along the normal, to the vertex's side.
      var side = sign(dot(s, unitNormal(pa, pb, pc)));
      if (side == 0.0) {
        side = select(-1.0, 1.0, along >= 0.0);
      }
      gap = thickness - side * along;
      dir = side * n;
    } else {
      // Beside an edge or a corner: away from the closest point, or back the way it came.
      let len = length(r);
      let started = length(s);
      if (len >= thickness || !(started > 1e-9)) {
        continue;
      }
      dir = select(s / started, r / len, len > 1e-9 && dot(r, s) >= 0.0);
      gap = thickness - dot(r, dir);
    }
    if (!(gap > 0.0)) {
      continue;
    }
    // The overlap from before the substep, less what may push the layers apart: it is undone without
    // adding velocity (see collide.wgsl).
    let before = min(gap, thickness - dot(s, dir));
    let still = max(0.0, before - SELF_SEPARATION_SPEED * params.dt);
    // Friction: the sliding between the vertex and the triangle's point over the substep.
    let m = r - s;
    let tangent = m - dot(m, dir) * dir;
    let slide = length(tangent);
    let friction = select(0.0, min(1.0, mu * gap / slide), slide > 0.0);
    let push = gap * dir - friction * tangent;
    let weight = p.w + bary.x * bary.x * a.w + bary.y * bary.y * b.w + bary.z * bary.z * c.w;
    // One scale for the whole contact, so action and reaction stay equal.
    var crowd = max(1, crowdOf(v));
    if (near.x) {
      crowd = max(crowd, crowdOf(tri.x));
    }
    if (near.y) {
      crowd = max(crowd, crowdOf(tri.y));
    }
    if (near.z) {
      crowd = max(crowd, crowdOf(tri.z));
    }
    let scale = 1.0 / (weight * f32(crowd));
    let full = length(push) / weight;
    add(v, p.w * scale * push, p.w * scale * still * dir, p.w * full);
    if (near.x) {
      let f = -a.w * bary.x;
      add(tri.x, f * scale * push, f * scale * still * dir, -f * full);
    }
    if (near.y) {
      let f = -b.w * bary.y;
      add(tri.y, f * scale * push, f * scale * still * dir, -f * full);
    }
    if (near.z) {
      let f = -c.w * bary.z;
      add(tri.z, f * scale * push, f * scale * still * dir, -f * full);
    }
  }
}
