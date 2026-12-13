// Velocities: how far each vertex actually moved this substep, over the substep's duration, with
// plain damping. CPU twin: `updateVelocities` in src/cpu/kernels.ts.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> prev: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> vel: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> vertexParams: array<vec4<f32>>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= params.vertexCount) {
    return;
  }
  let p = pos[i];
  if (p.w <= 0.0) {
    vel[i] = vec4<f32>(0.0);
    return;
  }
  let keep = 1.0 / (params.dt * (1.0 + vertexParams[i].x * params.dt));
  vel[i] = vec4<f32>((p.xyz - prev[i].xyz) * keep, 0.0);
}
