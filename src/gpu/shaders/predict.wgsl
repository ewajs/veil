// Predict: remember where each vertex was, add gravity and its share of the air forces, and move it
// freely for one substep; the grabbed vertex jumps to its target. CPU twin: `predict` in
// src/cpu/kernels.ts.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> prev: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> vel: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> vertexTriangleStart: array<u32>;
@group(0) @binding(5) var<storage, read> vertexTriangles: array<u32>;
@group(0) @binding(6) var<storage, read> force: array<vec4<f32>>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= params.vertexCount) {
    return;
  }
  let p = pos[i];
  prev[i] = vec4<f32>(p.xyz, 0.0);
  if (i == params.grabVertex) {
    pos[i] = vec4<f32>(params.grabTarget, p.w);
    return;
  }
  if (p.w <= 0.0) {
    return;
  }
  var f = vec3<f32>(0.0);
  for (var k = vertexTriangleStart[i]; k < vertexTriangleStart[i + 1u]; k++) {
    f += force[vertexTriangles[k]].xyz;
  }
  let v = vel[i].xyz + params.dt * (params.gravity + (p.w / 3.0) * f);
  vel[i] = vec4<f32>(v, 0.0);
  pos[i] = vec4<f32>(p.xyz + params.dt * v, p.w);
}
