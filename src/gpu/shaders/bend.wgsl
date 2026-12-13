// Bending: one hinge per thread, one color per dispatch. XPBD constraint C = θ − θ₀ on the dihedral
// angle, with Bridson et al. 2003's gradients. With several passes per substep (`bendIterations`),
// each hinge's multiplier λ accumulates in `lambda`, from 0 on the first pass. CPU twins:
// `solveBend` in src/cpu/kernels.ts and `dihedralAngle` in src/sim/bend.ts.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<uniform> range: Range;
@group(0) @binding(2) var<storage, read_write> pos: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> prev: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> indices: array<vec4<u32>>;
@group(0) @binding(5) var<storage, read> rest: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read> compliance: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read_write> lambda: array<f32>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= range.count) {
    return;
  }
  let n = range.start + id.x;
  var l = lambda[n];
  if (range.first != 0u) {
    l = 0.0;
    lambda[n] = 0.0;
  }
  let v = indices[n];
  let q0 = pos[v.x];
  let q1 = pos[v.y];
  let q2 = pos[v.z];
  let q3 = pos[v.w];
  let x0 = q0.xyz;
  let x1 = q1.xyz;
  let x2 = q2.xyz;
  let x3 = q3.xyz;
  let e = x1 - x0;
  let elen = length(e);
  let n1 = cross(x2 - x0, x2 - x1);
  let n2 = cross(x3 - x1, x3 - x0);
  let n1sq = dot(n1, n1);
  let n2sq = dot(n2, n2);
  if (!(elen > 0.0) || !(n1sq > 0.0) || !(n2sq > 0.0)) {
    return;
  }
  let ehat = e / elen;
  let theta = atan2(dot(cross(n1, n2), ehat), dot(n1, n2));
  let s1 = 1.0 / n1sq;
  let s2 = 1.0 / n2sq;
  // Gradient of θ (signs as in src/sim/bend.ts, whose SIGN is −1).
  let g2 = -(elen * s1) * n1;
  let g3 = -(elen * s2) * n2;
  let g0 = -(dot(x2 - x1, ehat) * s1 * n1 + dot(x3 - x1, ehat) * s2 * n2);
  let g1 = -(-dot(x2 - x0, ehat) * s1 * n1 - dot(x3 - x0, ehat) * s2 * n2);
  let C = theta - rest[n].x;
  let cmp = compliance[n];
  let h = params.dt;
  let alpha = cmp.x / (h * h);
  let gamma = cmp.y / h;
  let weighted = q0.w * dot(g0, g0) + q1.w * dot(g1, g1) + q2.w * dot(g2, g2) + q3.w * dot(g3, g3);
  let drift = dot(g0, x0 - prev[v.x].xyz) + dot(g1, x1 - prev[v.y].xyz) + dot(g2, x2 - prev[v.z].xyz) + dot(g3, x3 - prev[v.w].xyz);
  let denom = (1.0 + gamma) * weighted + alpha;
  if (!(denom > 1e-20)) {
    return;
  }
  let dl = (-C - alpha * l - gamma * drift) / denom;
  lambda[n] = l + dl;
  pos[v.x] = vec4<f32>(x0 + q0.w * dl * g0, q0.w);
  pos[v.y] = vec4<f32>(x1 + q1.w * dl * g1, q1.w);
  pos[v.z] = vec4<f32>(x2 + q2.w * dl * g2, q2.w);
  pos[v.w] = vec4<f32>(x3 + q3.w * dl * g3, q3.w);
}
