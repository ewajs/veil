// Self-collision, after the sort: where each bucket's run starts and ends in the sorted pairs, and every
// sorted triangle's bounds, stored after the pairs in `grid`. Buckets with no triangles keep whatever an
// earlier search left: a reader trusts a start only if the pair there has that key and the one before
// it doesn't (see selfCandidates.wgsl), so nothing needs clearing. CPU twin: `findSelfCandidates`,
// step 3.
//
// The bounds are a sphere around the triangle, and one around its corners' velocities. A vertex scans
// hundreds of triangles on a fine mesh and most are out of reach: the bounds tell so from eight
// numbers next to each other in memory, instead of reading three corners scattered over it. They only
// ever skip triangles the full test would reject, so the CPU twin does without them.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<uniform> selfStep: SelfStep;
@group(0) @binding(2) var<storage, read> pos: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> vel: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> triangles: array<vec4<u32>>;
@group(0) @binding(5) var<storage, read_write> grid: array<u32>;

// The largest of three corners' distances to their middle.
fn spread(a: vec3<f32>, b: vec3<f32>, c: vec3<f32>, middle: vec3<f32>) -> f32 {
  return max(distance(a, middle), max(distance(b, middle), distance(c, middle)));
}

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= selfStep.sortedCount) {
    return;
  }
  let key = grid[2u * i];
  if (key == NONE) {
    return;
  }
  let starts = 2u * selfStep.sortedCount;
  if (i == 0u || grid[2u * (i - 1u)] != key) {
    grid[starts + key] = i;
  }
  if (i + 1u == selfStep.sortedCount || grid[2u * (i + 1u)] != key) {
    grid[starts + selfStep.hashMask + 1u + key] = i + 1u;
  }
  let tri = triangles[grid[2u * i + 1u]];
  let a = pos[tri.x].xyz;
  let b = pos[tri.y].xyz;
  let c = pos[tri.z].xyz;
  let center = (a + b + c) / 3.0;
  let va = vel[tri.x].xyz;
  let vb = vel[tri.y].xyz;
  let vc = vel[tri.z].xyz;
  let mean = (va + vb + vc) / 3.0;
  let o = boundsOf(i);
  let p = bitcast<vec3<u32>>(center);
  let v = bitcast<vec3<u32>>(mean);
  grid[o] = p.x;
  grid[o + 1u] = p.y;
  grid[o + 2u] = p.z;
  grid[o + 3u] = bitcast<u32>(spread(a, b, c, center));
  grid[o + 4u] = v.x;
  grid[o + 5u] = v.y;
  grid[o + 6u] = v.z;
  grid[o + 7u] = bitcast<u32>(spread(va, vb, vc, mean));
}
