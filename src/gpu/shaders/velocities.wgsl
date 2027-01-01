// Velocities: how far each vertex actually moved this substep, over the substep's duration, with
// plain damping (pinned vertices didn't move, so theirs is zero). CPU twin: `updateVelocities` in
// src/cpu/kernels.ts. The first thread also counts how long the cloth near the hand has been asleep,
// for the next substep: `sleepAfter` in src/sim/sleep.ts.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> prev: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> vel: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> vertexParams: array<vec4<f32>>;
// The self-contacts' sums; after them, the slots that belong to no vertex.
@group(0) @binding(5) var<storage, read_write> selfPush: array<i32>;

fn sleep() {
  let o = SELF_PUSH_SLOTS * params.vertexCount;
  let tangled = selfPush[o + SLEEP_TANGLED_SLOT];
  let asleep = selfPush[o + SLEEP_ASLEEP_SLOT];
  let falls = asleep > 0 || (tangled > 0 && tangled <= params.sleepLimit);
  selfPush[o + SLEEP_ASLEEP_SLOT] = select(0, min(asleep + 1, SLEEP_RAMP), params.sleepLimit >= 0 && falls);
  selfPush[o + SLEEP_TANGLED_SLOT] = 0;
}

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= params.vertexCount) {
    return;
  }
  if (i == 0u) {
    sleep();
  }
  let p = pos[i];
  let keep = 1.0 / (params.dt * (1.0 + vertexParams[i].x * params.dt));
  vel[i] = vec4<f32>((p.xyz - prev[i].xyz) * keep, 0.0);
}
