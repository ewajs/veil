// Stretch: one triangle per thread, one color per dispatch. Three XPBD constraints in turn on the
// deformed warp and weft directions (Baraff and Witkin 1998). CPU twins: `solveStretch` in
// src/cpu/kernels.ts and `stretchConstraint` in src/sim/stretch.ts.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<uniform> range: Range;
@group(0) @binding(2) var<storage, read_write> pos: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> prev: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> indices: array<vec4<u32>>;
@group(0) @binding(5) var<storage, read> rest: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read> compliance: array<vec4<f32>>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= range.count) {
    return;
  }
  let n = range.start + id.x;
  let v = indices[n];
  let r = rest[n]; // a, b, c, d
  let cmp = compliance[n];
  let h = params.dt;
  let gamma = cmp.w / h;
  for (var kind = 0u; kind < 3u; kind++) {
    let p0 = pos[v.x];
    let p1 = pos[v.y];
    let p2 = pos[v.z];
    let e1 = p1.xyz - p0.xyz;
    let e2 = p2.xyz - p0.xyz;
    let fw = r.x * e1 + r.z * e2;
    let ff = r.y * e1 + r.w * e2;
    var C: f32;
    var g1: vec3<f32>;
    var g2: vec3<f32>;
    if (kind == 2u) {
      C = dot(fw, ff);
      g1 = r.x * ff + r.y * fw;
      g2 = r.z * ff + r.w * fw;
    } else {
      let f = select(ff, fw, kind == 0u);
      let k1 = select(r.y, r.x, kind == 0u);
      let k2 = select(r.w, r.z, kind == 0u);
      let len = length(f);
      if (!(len > 1e-12)) {
        continue;
      }
      C = len - 1.0;
      let dir = f / len;
      g1 = k1 * dir;
      g2 = k2 * dir;
    }
    let g0 = -(g1 + g2);
    // XPBD projection with damping; see `project` in src/cpu/kernels.ts.
    let alpha = cmp[kind] / (h * h);
    let weighted = p0.w * dot(g0, g0) + p1.w * dot(g1, g1) + p2.w * dot(g2, g2);
    let drift = dot(g0, p0.xyz - prev[v.x].xyz) + dot(g1, p1.xyz - prev[v.y].xyz) + dot(g2, p2.xyz - prev[v.z].xyz);
    let denom = (1.0 + gamma) * weighted + alpha;
    if (!(denom > 1e-20)) {
      continue;
    }
    let dl = (-C - gamma * drift) / denom;
    pos[v.x] = vec4<f32>(p0.xyz + p0.w * dl * g0, p0.w);
    pos[v.y] = vec4<f32>(p1.xyz + p1.w * dl * g1, p1.w);
    pos[v.z] = vec4<f32>(p2.xyz + p2.w * dl * g2, p2.w);
  }
}
