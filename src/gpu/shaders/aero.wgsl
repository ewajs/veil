// Aerodynamics: the drag and lift moving air puts on each triangle. CPU twin: `aeroForces` in
// src/cpu/kernels.ts (the formulas are explained there).

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> vel: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> triangles: array<vec4<u32>>;
@group(0) @binding(4) var<storage, read> clothParams: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> force: array<vec4<f32>>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let t = id.x;
  if (t >= params.triangleCount) {
    return;
  }
  let tri = triangles[t];
  let a = pos[tri.x].xyz;
  let b = pos[tri.y].xyz;
  let c = pos[tri.z].xyz;
  let air = windAt((a + b + c) / 3.0, params.time);
  let u = air - (vel[tri.x].xyz + vel[tri.y].xyz + vel[tri.z].xyz) / 3.0;
  var n = cross(b - a, c - a);
  let doubleArea = length(n);
  let speed = length(u);
  if (!(doubleArea > 0.0) || !(speed > 1e-9)) {
    force[t] = vec4<f32>(0.0);
    return;
  }
  n /= doubleArea;
  let h = u / speed;
  var cosine = dot(n, h);
  let coeffs = clothParams[tri.w];
  // Air striking the back (flowing along the normal) catches only the inner share.
  var share = 1.0;
  if (cosine < 0.0) {
    n = -n;
    cosine = -cosine;
  } else {
    share = coeffs.z;
  }
  let k = 0.5 * AIR_DENSITY * (doubleArea / 2.0) * speed * speed * cosine * share;
  force[t] = vec4<f32>(k * coeffs.x * h + k * coeffs.y * (n - cosine * h), 0.0);
}
