// Shared by every kernel: prepended to each shader's source (see src/gpu/pipelines.ts), after the
// generated constants (WORKGROUP_SIZE).

// One substep's parameters. Packed by `writeParams` in src/gpu/params.ts: keep the two in step.
struct Params {
  gravity: vec3<f32>,
  dt: f32,
  vertexCount: u32,
  triangleCount: u32,
  time: f32,
  _pad: f32,
}
