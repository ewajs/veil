// Self-collision: the bitonic sort's steps that stay inside one block of SELF_SORT_BLOCK pairs, done
// by one workgroup in its own memory. With `selfStep.j == 0` it sorts each block completely (every
// run size up to the block, the first pass); otherwise it finishes merging runs of size
// `selfStep.k`, for every compare distance below the block. See selfSort.wgsl.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<uniform> selfStep: SelfStep;
@group(0) @binding(2) var<storage, read_write> grid: array<u32>;

const THREADS: u32 = SELF_SORT_BLOCK / 2u;

var<workgroup> block: array<vec2<u32>, SELF_SORT_BLOCK>;

// One compare-and-swap of the step (k, j), by thread t, for the block starting at `base`.
fn compareSwap(t: u32, k: u32, j: u32, base: u32) {
  let i = 2u * j * (t / j) + (t % j);
  let l = i + j;
  let a = block[i];
  let b = block[l];
  let ascending = ((base + i) & k) == 0u;
  let greater = a.x > b.x || (a.x == b.x && a.y > b.y);
  if (greater == ascending) {
    block[i] = b;
    block[l] = a;
  }
}

@compute @workgroup_size(THREADS)
fn main(@builtin(local_invocation_id) lid: vec3<u32>, @builtin(workgroup_id) wid: vec3<u32>) {
  let t = lid.x;
  let base = wid.x * SELF_SORT_BLOCK;
  for (var e = t; e < SELF_SORT_BLOCK; e += THREADS) {
    block[e] = vec2<u32>(grid[2u * (base + e)], grid[2u * (base + e) + 1u]);
  }
  workgroupBarrier();
  if (selfStep.j == 0u) {
    for (var k = 2u; k <= SELF_SORT_BLOCK; k *= 2u) {
      for (var j = k / 2u; j > 0u; j /= 2u) {
        compareSwap(t, k, j, base);
        workgroupBarrier();
      }
    }
  } else {
    for (var j = SELF_SORT_BLOCK / 2u; j > 0u; j /= 2u) {
      compareSwap(t, selfStep.k, j, base);
      workgroupBarrier();
    }
  }
  for (var e = t; e < SELF_SORT_BLOCK; e += THREADS) {
    grid[2u * (base + e)] = block[e].x;
    grid[2u * (base + e) + 1u] = block[e].y;
  }
}
