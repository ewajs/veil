// Untangling, every substep before selfCollide: each vertex that takes part in a crossing (an end
// of an edge through a triangle, or a corner of a triangle an edge goes through) is pushed to
// shorten the line where the two surfaces cut each other, and marked (w above 0) so selfCollide leaves
// it alone. The size of w is how tired the vertex is of crossings between neighbors, kept from one
// substep to the next. Every vertex's selfDelta is written. CPU twin: `untangleDeltas` and
// `untangleVertex` in src/sim/untangle.ts, which explain the model.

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

// Whether an edge of the mesh joins an end of edge a–b to a corner of triangle t. Twin of
// `areNeighbors`.
fn areNeighbors(a: u32, b: u32, t: vec4<u32>) -> bool {
  for (var end = 0u; end < 2u; end++) {
    let v = select(b, a, end == 0u);
    for (var k = vertexTriangleStart[v]; k < vertexTriangleStart[v + 1u]; k++) {
      let u = triangles[vertexTriangles[k]];
      if (has(t, u.x) || has(t, u.y) || has(t, u.z)) {
        return true;
      }
    }
  }
  return false;
}

// Which way edge a–b moves along the pierced triangle's normal: +1, −1 or 0. Twin of `untangleSign`.
fn untangleSign(a: u32, b: u32, hit: Piercing) -> f32 {
  var g = vec3<f32>(0.0);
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
  let before = abs(selfDelta[v].w);
  selfDelta[v] = vec4<f32>(0.0);
  // Pinned, held, or part of a crossing the rest shape is sewn with.
  if (!(pos[v].w > 0.0) || restTangled[v] != 0u) {
    return;
  }
  let base = (SELF_CANDIDATES + 1u) * v;
  let count = candidates[base];
  let start = vertexTriangleStart[v];
  let end = vertexTriangleStart[v + 1u];
  var sum = vec3<f32>(0.0);
  var hits = 0u;
  var creased = false;
  var effort = 0.0;
  let xv = pos[v].xyz;
  // How far v's own triangles reach from it: its longest edge.
  var reach = 0.0;
  for (var k = start; k < end; k++) {
    let own = triangles[vertexTriangles[k]];
    reach = max(reach, max(distance(xv, pos[own.x].xyz), max(distance(xv, pos[own.y].xyz), distance(xv, pos[own.z].xyz))));
  }
  // Each candidate's plane (unit normal, offset), or one no triangle reaches (0, 0, 0, 1) when it is
  // out of reach of v's triangles: the sphere around its center through its farthest corner,
  // against the one around v through its farthest neighbor.
  var planes: array<vec4<f32>, SELF_CANDIDATES>;
  for (var c = 0u; c < count; c++) {
    let cand = triangles[candidates[base + 1u + c]];
    let xi = pos[cand.x].xyz;
    let xj = pos[cand.y].xyz;
    let xk = pos[cand.z].xyz;
    let center = (xi + xj + xk) / 3.0;
    let radius = max(distance(xi, center), max(distance(xj, center), distance(xk, center)));
    let m = cross(xj - xi, xk - xi);
    let len = length(m);
    planes[c] = vec4<f32>(0.0, 0.0, 0.0, 1.0);
    if (distance(xv, center) <= radius + reach && len > 1e-12) {
      let n = m / len;
      planes[c] = vec4<f32>(n, dot(n, xi));
    }
  }
  for (var k = start; k < end; k++) {
    let t = vertexTriangles[k];
    let own = triangles[t];
    let x0 = pos[own.x].xyz;
    let x1 = pos[own.y].xyz;
    let x2 = pos[own.z].xyz;
    // This triangle's plane, for which of the candidates' edges straddle it.
    let mo = cross(x1 - x0, x2 - x0);
    let no = mo / max(length(mo), 1e-30);
    let oo = dot(no, x0);
    for (var c = 0u; c < count; c++) {
      let plane = planes[c];
      let d = vec3<f32>(dot(x0, plane.xyz), dot(x1, plane.xyz), dot(x2, plane.xyz)) - plane.w;
      if (!any(d < vec3<f32>(-UNTANGLE_PLANE_TOLERANCE)) || !any(d > vec3<f32>(UNTANGLE_PLANE_TOLERANCE))) {
        continue;
      }
      let ct = candidates[base + 1u + c];
      let cand = triangles[ct];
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
          if (has(own, a) || has(own, b) || !((dot(pos[a].xyz, no) - oo) * (dot(pos[b].xyz, no) - oo) < 0.0)) {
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
        // A crease tighter than the triangles: worth less the more tired this vertex is of it.
        let neighbors = areNeighbors(a, b, tri);
        creased = creased || neighbors;
        let will = select(1.0, 1.0 - before, neighbors);
        if (will <= 0.0) {
          continue;
        }
        let s = untangleSign(a, b, hit);
        if (s == 0.0) {
          continue;
        }
        effort = max(effort, will);
        sum += will * weight * s * hit.n;
        hits++;
      }
    }
  }
  let tired = select(
    max(0.0, before - params.dt / UNTANGLE_RECOVERY),
    min(1.0, before + params.dt / UNTANGLE_PATIENCE),
    creased,
  );
  let len = length(sum);
  let push = select(vec3<f32>(0.0), sum / len * (effort * UNTANGLE_STEP), len > 1e-12);
  selfDelta[v] = vec4<f32>(push, select(-tired, max(tired, UNTANGLE_RESTED), hits > 0u));
}
