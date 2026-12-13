// Self-collision, first step of a candidate search: each triangle's grid bucket, by its centroid, as
// a (key, triangle) pair to sort. Triangles of cloths that don't self-collide, and the padding up to
// the sorted length, get the key NONE and sort last. CPU twin: `findSelfCandidates`, step 1.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<uniform> selfStep: SelfStep;
@group(0) @binding(2) var<storage, read> pos: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> triangles: array<vec4<u32>>;
@group(0) @binding(4) var<storage, read> selfCloth: array<u32>;
// The sorted (key, triangle) pairs, then each bucket's first index (see selfCells.wgsl).
@group(0) @binding(5) var<storage, read_write> grid: array<u32>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let t = id.x;
  if (t >= selfStep.sortedCount) {
    return;
  }
  var key = NONE;
  var triangle = NONE;
  if (t < params.triangleCount) {
    triangle = t;
    let tri = triangles[t];
    if (selfCloth[tri.x] != 0u) {
      let centroid = (pos[tri.x].xyz + pos[tri.y].xyz + pos[tri.z].xyz) / 3.0;
      key = cellHash(vec3<i32>(cellOf(centroid.x), cellOf(centroid.y), cellOf(centroid.z)));
    }
  }
  grid[2u * t] = key;
  grid[2u * t + 1u] = triangle;
}
