// Shared by every kernel: prepended to each shader's source (see src/gpu/pipelines.ts), after the
// generated constants and functions (WORKGROUP_SIZE, AIR_DENSITY, the wind's gust sum): see
// `kernelSource` in src/gpu/pipelines.ts.

// One substep's parameters. Packed by `writeParams` in src/gpu/params.ts: keep the two in step.
struct Params {
  gravity: vec3<f32>,
  dt: f32,
  wind: vec3<f32>,
  gustiness: f32,
  vertexCount: u32,
  triangleCount: u32,
  time: f32,
  fraction0: f32,
  grabTarget: vec3<f32>,
  grabVertex: u32,
  fraction: f32,
  colliderCount: u32,
  // Vertices in the soft grab's patch (0 for none), and whether this substep takes their offsets.
  grabPatchCount: u32,
  grabCapture: u32,
  // Pins that move this frame.
  pinCount: u32,
  // At most how many vertices near the hand may be in a crossing for the cloth there to fall asleep,
  // or -1 if it must be awake (see `sleepLimit` in src/sim/sleep.ts).
  sleepLimit: i32,
  // Whether stuck crossings slide down (see UNTANGLE_SLIDE in src/sim/untangle.ts).
  slides: u32,
  _pad0: u32,
}

// Marks "nothing grabbed" in `Params.grabVertex`, and "no anchor" in the vertex anchor list.
const NONE: u32 = 0xffffffffu;

// Which constraints one dispatch solves: one color run.
struct Range {
  start: u32,
  count: u32,
  // Non-zero on a substep's first bending pass: start each hinge's multiplier from 0.
  first: u32,
  _pad0: u32,
}

const TAU: f32 = 6.283185307179586;

// Air velocity at point `p`, time `t`. GPU twin of `windAt` in src/sim/wind.ts.
fn windAt(p: vec3<f32>, t: f32) -> vec3<f32> {
  let speed = length(params.wind);
  if (speed == 0.0) {
    return vec3<f32>(0.0);
  }
  let d = params.wind / speed;
  let phase = t - dot(p, d) / max(speed, MIN_GUST_SPEED);
  let factor = 1.0 + params.gustiness * gustSum(phase);
  var side = vec2<f32>(-d.z, d.x);
  let slen = length(side);
  side = select(vec2<f32>(1.0, 0.0), side / slen, slen >= 1e-6);
  let swirl = speed * params.gustiness * SWIRL_STRENGTH * sin(TAU * SWIRL_FREQUENCY * phase + 0.7);
  return vec3<f32>(params.wind.x * factor + side.x * swirl, params.wind.y * factor, params.wind.z * factor + side.y * swirl);
}
