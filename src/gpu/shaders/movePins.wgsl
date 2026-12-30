// Moving pins: puts each pinned vertex that moves this frame where it is at the substep's end, on
// the straight line from its place at the last frame to its new one. After the prediction, which has
// saved where it was. One thread per moving pin. CPU twin: `movePins` in src/sim/pins.ts.

struct Pin {
  start: vec3<f32>,
  vertex: u32,
  end: vec3<f32>,
  _pad: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> pins: array<Pin>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= params.pinCount) {
    return;
  }
  let pin = pins[id.x];
  pos[pin.vertex] = vec4<f32>(mix(pin.start, pin.end, params.fraction), pos[pin.vertex].w);
}
