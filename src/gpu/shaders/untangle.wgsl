// Untangling, every substep before selfCollide: each vertex that takes part in a crossing (an end
// of an edge through a triangle, or a corner of a triangle an edge goes through) is pushed to
// shorten the line where the two surfaces cut each other, and marked (w > 0) so selfCollide leaves
// it alone. A vertex stuck in a crossing for UNTANGLE_PATIENCE substeps keeps each push for
// UNTANGLE_HOLD of them, so selfDelta carries over from the last substep. A pressed vertex (w < 0, set
// by collide.wgsl) is left alone. CPU twin: `untangleDeltas` and `untangleVertex` in
// src/sim/untangle.ts, which explain the model.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> triangles: array<vec4<u32>>;
@group(0) @binding(3) var<storage, read> candidates: array<u32>;
@group(0) @binding(4) var<storage, read> triangleBoundary: array<u32>;
@group(0) @binding(5) var<storage, read> vertexTriangleStart: array<u32>;
@group(0) @binding(6) var<storage, read> vertexTriangles: array<u32>;
@group(0) @binding(7) var<storage, read_write> selfDelta: array<vec4<f32>>;
@group(0) @binding(8) var<storage, read> restTangled: array<u32>;

struct Piercing {
  hit: bool,
  n: vec3<f32>,
  p: vec3<f32>,
  da: f32,
  db: f32,
}

// Where segment a–b passes through triangle i, j, k, if it does. Twin of `pierce`.
fn pierce(a: u32, b: u32, i: u32, j: u32, k: u32) -> Piercing {
  var out: Piercing;
  out.hit = false;
  let xi = pos[i].xyz;
  let xj = pos[j].xyz;
  let xk = pos[k].xyz;
  let m = cross(xj - xi, xk - xi);
  let len = length(m);
  if (!(len > 1e-12)) {
    return out;
  }
  let n = m / len;
  let xa = pos[a].xyz;
  let xb = pos[b].xyz;
  let da = dot(xa - xi, n);
  let db = dot(xb - xi, n);
  if (!(da * db < 0.0)) {
    return out;
  }
  let p = xa + (da / (da - db)) * (xb - xa);
  let s1 = dot(cross(xj - xi, p - xi), n);
  let s2 = dot(cross(xk - xj, p - xj), n);
  let s3 = dot(cross(xi - xk, p - xk), n);
  out.hit = (s1 >= 0.0 && s2 >= 0.0 && s3 >= 0.0) || (s1 <= 0.0 && s2 <= 0.0 && s3 <= 0.0);
  out.n = n;
  out.p = p;
  out.da = da;
  out.db = db;
  return out;
}

// The vertex of triangle t that is neither a nor b.
fn third(t: vec4<u32>, a: u32, b: u32) -> u32 {
  if (t.x != a && t.x != b) {
    return t.x;
  }
  if (t.y != a && t.y != b) {
    return t.y;
  }
  return t.z;
}

fn has(t: vec4<u32>, v: u32) -> bool {
  return t.x == v || t.y == v || t.z == v;
}

// Which way edge a–b moves along the pierced triangle's normal: +1, −1 or 0. Twin of `untangleSign`.
fn untangleSign(a: u32, b: u32, hit: Piercing, slide: vec3<f32>) -> f32 {
  var g = -slide;
  for (var k = vertexTriangleStart[a]; k < vertexTriangleStart[a + 1u]; k++) {
    let t = triangles[vertexTriangles[k]];
    if (!has(t, b)) {
      continue;
    }
    let c = third(t, a, b);
    let xc = pos[c].xyz;
    let dc = dot(xc - hit.p, hit.n);
    var origin = a;
    var df = hit.da;
    if (!(dc * hit.da < 0.0)) {
      origin = b;
      df = hit.db;
    }
    let xf = pos[origin].xyz;
    let s = select(df / (df - dc), 0.0, df == dc);
    let q = xf + s * (xc - xf);
    let len = length(hit.p - q);
    if (len > 1e-9) {
      g += (hit.p - q) / len;
    }
  }
  if (length(g) < UNTANGLE_MIN_CURVATURE) {
    return 0.0;
  }
  let e = pos[b].xyz - pos[a].xyz;
  return sign(dot(g, e) * dot(hit.n, e));
}

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let v = id.x;
  if (v >= params.vertexCount) {
    return;
  }
  if (selfDelta[v].w < 0.0) {
    selfDelta[v] = vec4<f32>(0.0, 0.0, 0.0, selfDelta[v].w);
    return;
  }
  // Pinned, held, or part of a crossing the rest shape is sewn with.
  if (!(pos[v].w > 0.0) || restTangled[v] != 0u) {
    selfDelta[v] = vec4<f32>(0.0);
    return;
  }
  // Substeps the last push still lasts, this one included, + UNTANGLE_AGE_UNIT * pushes in a row.
  let mark = u32(selfDelta[v].w);
  if (mark % UNTANGLE_AGE_UNIT > 1u) {
    selfDelta[v].w -= 1.0;
    return;
  }
  // A stuck vertex also slides its crossing down, unless a hand moves the cloth (see UNTANGLE_SLIDE in
  // src/sim/untangle.ts).
  let slides = mark / UNTANGLE_AGE_UNIT >= UNTANGLE_PATIENCE
    && (params.grabVertex == NONE || params.grabGrips != 0u);
  let slide = select(0.0, UNTANGLE_SLIDE, slides) * params.gravity / max(length(params.gravity), 1e-6);
  selfDelta[v] = vec4<f32>(0.0);
  let base = (SELF_CANDIDATES + 1u) * v;
  let count = candidates[base];
  if (count == 0u) {
    return;
  }
  let start = vertexTriangleStart[v];
  let end = vertexTriangleStart[v + 1u];
  var sum = vec3<f32>(0.0);
  var hits = 0u;
  let xv = pos[v].xyz;
  // How far v's own triangles reach from it: its longest edge.
  var reach = 0.0;
  for (var k = start; k < end; k++) {
    let own = triangles[vertexTriangles[k]];
    reach = max(reach, max(distance(xv, pos[own.x].xyz), max(distance(xv, pos[own.y].xyz), distance(xv, pos[own.z].xyz))));
  }
  for (var c = 0u; c < count; c++) {
    let ct = candidates[base + 1u + c];
    let cand = triangles[ct];
    let xi = pos[cand.x].xyz;
    let xj = pos[cand.y].xyz;
    let xk = pos[cand.z].xyz;
    // Out of reach of v's triangles: the sphere around the candidate's center through its farthest
    // corner, against the one around v through its farthest neighbor.
    let center = (xi + xj + xk) / 3.0;
    let radius = max(distance(xi, center), max(distance(xj, center), distance(xk, center)));
    let m = cross(xj - xi, xk - xi);
    let area = length(m);
    if (distance(xv, center) > radius + reach || !(area > 1e-12)) {
      continue;
    }
    let n = m / area;
    let o = dot(n, xi);
    for (var k = start; k < end; k++) {
      let t = vertexTriangles[k];
      let own = triangles[t];
      let x0 = pos[own.x].xyz;
      let x1 = pos[own.y].xyz;
      let x2 = pos[own.z].xyz;
      // Two triangles only cross if each has corners on both sides of the other's plane.
      let d = vec3<f32>(dot(x0, n), dot(x1, n), dot(x2, n)) - o;
      if (!any(d < vec3<f32>(-UNTANGLE_PLANE_TOLERANCE)) || !any(d > vec3<f32>(UNTANGLE_PLANE_TOLERANCE))) {
        continue;
      }
      let mo = cross(x1 - x0, x2 - x0);
      let no = mo / max(length(mo), 1e-30);
      let oo = dot(no, x0);
      let dc = vec3<f32>(dot(xi, no), dot(xj, no), dot(xk, no)) - oo;
      if (all(dc < vec3<f32>(-UNTANGLE_PLANE_TOLERANCE)) || all(dc > vec3<f32>(UNTANGLE_PLANE_TOLERANCE))) {
        continue;
      }
      // Steps 0–2: v as an end of this triangle's edges, against the candidate (only the two
      // edges through v). Steps 3–5: v as a corner, the candidate's edges against this triangle.
      for (var q = 0u; q < 6u; q++) {
        var a: u32;
        var b: u32;
        var tri: vec4<u32>;
        var weight: f32;
        if (q < 3u) {
          a = own[q];
          b = own[(q + 1u) % 3u];
          if ((a != v && b != v) || has(cand, a) || has(cand, b) || !(d[q] * d[(q + 1u) % 3u] < 0.0)) {
            continue;
          }
          tri = cand;
          weight = select(0.5, 1.0, ((triangleBoundary[t] >> q) & 1u) != 0u);
        } else {
          a = cand[q - 3u];
          b = cand[(q - 2u) % 3u];
          if (has(own, a) || has(own, b) || !(dc[q - 3u] * dc[(q - 2u) % 3u] < 0.0)) {
            continue;
          }
          tri = own;
          weight = -select(0.5, 1.0, ((triangleBoundary[ct] >> (q - 3u)) & 1u) != 0u);
        }
        let hit = pierce(a, b, tri.x, tri.y, tri.z);
        if (!hit.hit) {
          continue;
        }
        // A crossing with a vertex of one the rest shape is sewn with: leave it to the sewn shape.
        if ((restTangled[a] | restTangled[b] | restTangled[tri.x] | restTangled[tri.y] | restTangled[tri.z]) != 0u) {
          continue;
        }
        let s = untangleSign(a, b, hit, slide);
        if (s == 0.0) {
          continue;
        }
        sum += weight * s * hit.n;
        hits++;
      }
    }
  }
  if (hits == 0u) {
    return;
  }
  let len = length(sum);
  let push = select(vec3<f32>(0.0), sum / len * UNTANGLE_STEP, len > 1e-12);
  let age = min(mark / UNTANGLE_AGE_UNIT, UNTANGLE_PATIENCE) + 1u;
  let hold = select(1u, UNTANGLE_HOLD, age > UNTANGLE_PATIENCE);
  selfDelta[v] = vec4<f32>(push, f32(UNTANGLE_AGE_UNIT * age + hold));
}
