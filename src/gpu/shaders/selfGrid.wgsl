// Shared by the self-collision search kernels (prepended after common.wgsl): the step uniform and
// the grid hash. CPU twins in src/sim/selfCollision.ts.

// One self-collision dispatch's settings. Packed by `#selfStepsData` in src/gpu/GpuWorld.ts.
struct SelfStep {
  cellSize: f32,
  searchRadius: f32,
  hashMask: u32,
  sortedCount: u32,
  // Seconds until the next candidate search (candidates only).
  horizon: f32,
  // Bitonic sort: the size of the runs being merged, and the distance between compared elements
  // (0 for a workgroup's whole-block sort).
  k: u32,
  j: u32,
  _pad0: u32,
}

// The grid cell of a coordinate. CPU twin: `cellOf`.
fn cellOf(x: f32) -> i32 {
  return i32(floor(x / selfStep.cellSize));
}

// The hash bucket of a grid cell. CPU twin: `cellHash`.
fn cellHash(c: vec3<i32>) -> u32 {
  let u = bitcast<vec3<u32>>(c);
  return ((u.x * 73856093u) ^ (u.y * 19349663u) ^ (u.z * 83492791u)) & selfStep.hashMask;
}
