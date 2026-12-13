// Self-collision: one step of a bitonic sort of the (key, triangle) pairs, for compare distances of
// a whole block (SELF_SORT_BLOCK) or more, which cross workgroups. Each thread compares element i with
// element i ^ j and swaps them into the order of the run of size k it belongs to. Pairs are unique, so
// the result is the same as any other sort's (the CPU sorts with Array.sort).

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<uniform> selfStep: SelfStep;
@group(0) @binding(2) var<storage, read_write> grid: array<u32>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  let l = i ^ selfStep.j;
  if (i >= selfStep.sortedCount || l <= i) {
    return;
  }
  let a = vec2<u32>(grid[2u * i], grid[2u * i + 1u]);
  let b = vec2<u32>(grid[2u * l], grid[2u * l + 1u]);
  let ascending = (i & selfStep.k) == 0u;
  let greater = a.x > b.x || (a.x == b.x && a.y > b.y);
  if (greater == ascending) {
    grid[2u * i] = b.x;
    grid[2u * i + 1u] = b.y;
    grid[2u * l] = a.x;
    grid[2u * l + 1u] = a.y;
  }
}
