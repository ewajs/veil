// Self-collision, every substep: each vertex's correction against its candidate triangles, written to
// `selfDelta` for the collide pass to add (so every thread reads the same positions). See
// `selfCollisionDeltas` in src/sim/selfCollision.ts, its CPU twin, for the model.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> prev: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> triangles: array<vec4<u32>>;
@group(0) @binding(4) var<storage, read> candidates: array<u32>;
@group(0) @binding(5) var<storage, read> vertexParams: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read> triangleBoundary: array<u32>;
@group(0) @binding(7) var<storage, read_write> selfDelta: array<vec4<f32>>;

// Unit normal of a triangle, or zero if it is degenerate.
fn unitNormal(a: vec3<f32>, b: vec3<f32>, c: vec3<f32>) -> vec3<f32> {
  let n = cross(b - a, c - a);
  let len = length(n);
  return select(vec3<f32>(0.0), n / len, len > 1e-12);
}

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let v = id.x;
  if (v >= params.vertexCount) {
    return;
  }
  // Part of a crossing (marked by untangle.wgsl): no contact holds it on the side it went to.
  if (selfDelta[v].w > 0.0) {
    return;
  }
  let base = (SELF_CANDIDATES + 1u) * v;
  let count = candidates[base];
  let p = pos[v];
  let wv = p.w;
  if (count == 0u || !(wv > 0.0)) {
    selfDelta[v] = vec4<f32>(0.0);
    return;
  }
  let x = p.xyz;
  let start = prev[v].xyz;
  let thickness = vertexParams[v].y;
  let mu = vertexParams[v].z;
  var sum = vec3<f32>(0.0);
  var touching = 0u;
  for (var k = 0u; k < count; k++) {
    let t = candidates[base + 1u + k];
    let tri = triangles[t];
    let a = pos[tri.x];
    let b = pos[tri.y];
    let c = pos[tri.z];
    let n = unitNormal(a.xyz, b.xyz, c.xyz);
    if (all(n == vec3<f32>(0.0))) {
      continue;
    }
    let hit = closestOnTriangle(x, a.xyz, b.xyz, c.xyz);
    let bary = hit.bary;
    // Which side the vertex was on at the start of the substep.
    let pa = prev[tri.x].xyz;
    let pb = prev[tri.y].xyz;
    let pc = prev[tri.z].xyz;
    let qp = bary.x * pa + bary.y * pb + bary.z * pc;
    var side = 0.0;
    let pn = unitNormal(pa, pb, pc);
    if (any(pn != vec3<f32>(0.0))) {
      side = sign(dot(start - qp, pn));
    }
    let r = x - hit.q;
    let along = dot(r, n);
    if (side == 0.0) {
      side = select(-1.0, 1.0, along >= 0.0);
    }
    let signed = side * along;
    let lateral = length(r - along * n);
    let interior = all(bary > vec3<f32>(SELF_INTERIOR));
    let edges = triangleBoundary[t];
    let hem = ((edges & 1u) != 0u && bary.z <= SELF_INTERIOR) ||
      ((edges & 2u) != 0u && bary.x <= SELF_INTERIOR) ||
      ((edges & 4u) != 0u && bary.y <= SELF_INTERIOR);
    var dir: vec3<f32>;
    var push: f32;
    if (interior || signed < 0.0 || (hem && lateral <= thickness)) {
      if (!interior && lateral > thickness) {
        continue;
      }
      if (signed >= thickness) {
        continue;
      }
      push = thickness - signed;
      dir = side * n;
    } else {
      let len = length(r);
      if (len >= thickness) {
        continue;
      }
      push = thickness - len;
      dir = select(side * n, r / len, len > 1e-9);
    }
    let wt = (a.w + b.w + c.w) / 3.0;
    let share = wv / (wv + wt);
    var corr = share * push * dir;
    // Friction: the sliding between the vertex and the triangle's point over the substep.
    let m = x + corr - start - (hit.q - qp);
    let tangent = m - dot(m, dir) * dir;
    let slide = length(tangent);
    if (slide > 0.0) {
      corr -= tangent * (share * min(1.0, mu * push / slide));
    }
    sum += corr;
    touching++;
  }
  if (touching == 0u) {
    selfDelta[v] = vec4<f32>(0.0);
    return;
  }
  sum /= f32(touching);
  let len = length(sum);
  let scale = select(1.0, SELF_MAX_CORRECTION / len, len > SELF_MAX_CORRECTION);
  selfDelta[v] = vec4<f32>(sum * scale, 0.0);
}
