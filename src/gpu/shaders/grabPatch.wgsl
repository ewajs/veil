// Grab patch: pulls each vertex of a soft grab's patch towards the grabbed vertex's target plus the
// offset it had from the grabbed vertex when grabbed, after the constraints and colliders. On the
// substep that captures, the offsets are taken first, from the substep's start (`prev`). One thread
// per patch vertex. CPU twin: `pullGrabPatch` in src/cpu/kernels.ts.
//
// That substep also finds whether any of the fabric taken was already pressed (w <= -1, see
// src/sim/untangle.ts): then all of it counts as taken from a heap. A thread may read a mark another
// one just set; the answer is the same.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> prev: array<vec4<f32>>;
// Per patch vertex: x its world index (bitcast), y how firmly it is held.
@group(0) @binding(3) var<storage, read> grabPatch: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> grabOffsets: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> selfDelta: array<vec4<f32>>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let k = id.x;
  if (k >= params.grabPatchCount) {
    return;
  }
  let entry = grabPatch[k];
  let v = bitcast<u32>(entry.x);
  if (params.grabCapture != 0u) {
    grabOffsets[k] = vec4<f32>(prev[v].xyz - prev[params.grabVertex].xyz, 0.0);
    var least = selfDelta[params.grabVertex].w;
    for (var i = 0u; i < params.grabPatchCount; i++) {
      least = min(least, selfDelta[bitcast<u32>(grabPatch[i].x)].w);
    }
    if (least <= -1.0) {
      selfDelta[v].w = -1.0;
      selfDelta[params.grabVertex].w = -1.0;
    }
  }
  let p = pos[v];
  if (p.w <= 0.0) {
    return;
  }
  let share = 1.0 - exp(-params.dt * entry.y / GRAB_PATCH_TIME);
  let goal = params.grabTarget + grabOffsets[k].xyz;
  pos[v] = vec4<f32>(p.xyz + (goal - p.xyz) * share, p.w);
}
