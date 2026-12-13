// Self-collision: where each bucket's run starts in the sorted pairs, stored after them in `grid`.
// Buckets with no triangles keep whatever an earlier search left: a reader trusts a start only if
// the pair there has that key and the one before it doesn't (see selfCandidates.wgsl), so nothing
// needs clearing. CPU twin: `findSelfCandidates`, step 3.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<uniform> selfStep: SelfStep;
@group(0) @binding(2) var<storage, read_write> grid: array<u32>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= selfStep.sortedCount) {
    return;
  }
  let key = grid[2u * i];
  if (key != NONE && (i == 0u || grid[2u * (i - 1u)] != key)) {
    grid[2u * selfStep.sortedCount + key] = i;
  }
}
