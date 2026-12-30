// Self-collision: each vertex's candidate triangles, the ones it could touch before the next search,
// from the 27 grid cells around it. Skips its own triangles and those of its own cloth it already
// touches at rest. CPU twin: `findSelfCandidates`, step 4.
//
// Each vertex gets LANES threads. They look up a cell each, then share the cells' triangles out in
// turn and keep the SELF_PER_LANE nearest of their share in workgroup memory; then lane 0 keeps the SELF_CANDIDATES nearest of them all and lists them by
// triangle. Scanning in parallel hides the memory latency a single thread per vertex would wait on.
// Triangles whose bounds are out of reach are skipped before reading their corners.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<uniform> selfStep: SelfStep;
@group(0) @binding(2) var<storage, read> pos: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> vel: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> triangles: array<vec4<u32>>;
@group(0) @binding(5) var<storage, read> grid: array<u32>;
@group(0) @binding(6) var<storage, read> selfCloth: array<u32>;
@group(0) @binding(7) var<storage, read> restState: array<vec4<f32>>;
@group(0) @binding(8) var<storage, read> vertexParams: array<vec4<f32>>;
// Per vertex: a count, then up to SELF_CANDIDATES triangles.
@group(0) @binding(9) var<storage, read_write> candidates: array<u32>;

const CELLS: u32 = 27u;
const GROUP_VERTICES: u32 = SELF_GROUP_VERTICES;
const SLOTS: u32 = GROUP_VERTICES * LANES * SELF_PER_LANE;

var<workgroup> hitDist: array<f32, SLOTS>;
var<workgroup> hitTriangle: array<u32, SLOTS>;
var<workgroup> hitCount: array<u32, GROUP_VERTICES * LANES>;
var<workgroup> cellFirst: array<u32, GROUP_VERTICES * CELLS>;
var<workgroup> cellLength: array<u32, GROUP_VERTICES * CELLS>;

// Whether hit (d, t) comes before hit (e, u): nearer first, then the lower triangle.
fn nearer(d: f32, t: u32, e: f32, u: u32) -> bool {
  return d < e || (d == e && t < u);
}

// The offset of cell l of the 27, in the CPU's loop order (x, then y, then z).
fn cellOffset(l: u32) -> vec3<i32> {
  return vec3<i32>(i32(l / 9u), i32((l / 3u) % 3u), i32(l % 3u)) - vec3<i32>(1);
}

// Whether the i-th sorted triangle could be within reach of a vertex at x moving at v, by its bounds
// (see selfCells.wgsl). Never false for one the full test would keep: the slack covers rounding.
fn mayReach(i: u32, x: vec3<f32>, v: vec3<f32>, thickness: f32) -> bool {
  let o = boundsOf(i);
  let center = bitcast<vec3<f32>>(vec3<u32>(grid[o], grid[o + 1u], grid[o + 2u]));
  let mean = bitcast<vec3<f32>>(vec3<u32>(grid[o + 4u], grid[o + 5u], grid[o + 6u]));
  let closing = distance(mean, v) + bitcast<f32>(grid[o + 7u]);
  let travel = SELF_LOOKAHEAD * closing * selfStep.horizon;
  let reach = min(selfStep.searchRadius, thickness + SELF_MIN_MARGIN + travel);
  return distance(x, center) <= (reach + bitcast<f32>(grid[o + 3u])) * 1.0001 + 1e-6;
}

// First index of bucket h in the sorted pairs, or `sortedCount` if it's empty (see selfCells.wgsl).
fn bucketStart(h: u32) -> u32 {
  let n = selfStep.sortedCount;
  let s = grid[2u * n + h];
  if (s >= n || grid[2u * s] != h || (s > 0u && grid[2u * (s - 1u)] == h)) {
    return n;
  }
  return s;
}

@compute @workgroup_size(LANES * GROUP_VERTICES)
fn main(@builtin(local_invocation_id) lid: vec3<u32>, @builtin(workgroup_id) wid: vec3<u32>) {
  let slot = lid.x / LANES;
  let lane = lid.x % LANES;
  let v = wid.x * GROUP_VERTICES + slot;
  let inside = v < params.vertexCount;
  let vi = select(0u, v, inside);
  let p = pos[vi];
  let cloth = selfCloth[vi];
  let live = inside && cloth != 0u && p.w > 0.0;

  // 1. Where each cell's triangles are in the sorted list, one cell per lane.
  let x = p.xyz;
  if (lane < CELLS) {
    var first = 0u;
    var size = 0u;
    if (live) {
      let cell = vec3<i32>(cellOf(x.x), cellOf(x.y), cellOf(x.z));
      let h = cellHash(cell + cellOffset(lane));
      // A cell that hashes like an earlier one is counted there.
      var dup = false;
      for (var m = 0u; m < lane; m++) {
        dup = dup || cellHash(cell + cellOffset(m)) == h;
      }
      if (!dup) {
        first = bucketStart(h);
        if (first < selfStep.sortedCount) {
          size = grid[2u * selfStep.sortedCount + selfStep.hashMask + 1u + h] - first;
        }
      }
    }
    cellFirst[slot * CELLS + lane] = first;
    cellLength[slot * CELLS + lane] = size;
  }
  workgroupBarrier();

  // 2. The cells' triangles, one after another, dealt out to the lanes in turn: each keeps the nearest
  // of its share. Most cells around a sheet are empty and a few are full, so a lane per cell would
  // leave most of them waiting.
  var n = 0u;
  var dists: array<f32, SELF_PER_LANE>;
  var tris: array<u32, SELF_PER_LANE>;
  if (live) {
    let thickness = vertexParams[v].y;
    let vv = vel[v].xyz;
    let rest = restState[v].xyz;
    var turn = lane;
    for (var c = 0u; c < CELLS; c++) {
      let size = cellLength[slot * CELLS + c];
      let first = cellFirst[slot * CELLS + c];
      for (; turn < size; turn += LANES) {
        let i = first + turn;
        if (!mayReach(i, x, vv, thickness)) {
          continue;
        }
        let t = grid[2u * i + 1u];
        let tri = triangles[t];
        if (tri.x == v || tri.y == v || tri.z == v) {
          continue;
        }
        let hit = closestOnTriangle(x, pos[tri.x].xyz, pos[tri.y].xyz, pos[tri.z].xyz);
        let d = distance(x, hit.q);
        // How fast they can close in: the fastest corner relative to the vertex.
        let closing = max(
          distance(vel[tri.x].xyz, vv),
          max(distance(vel[tri.y].xyz, vv), distance(vel[tri.z].xyz, vv)),
        );
        let travel = SELF_LOOKAHEAD * closing * selfStep.horizon;
        let reach = min(selfStep.searchRadius, thickness + SELF_MIN_MARGIN + travel);
        if (d > reach) {
          continue;
        }
        if (selfCloth[tri.x] == cloth) {
          let r = closestOnTriangle(rest, restState[tri.x].xyz, restState[tri.y].xyz, restState[tri.z].xyz);
          if (distance(rest, r.q) <= thickness) {
            continue;
          }
        }
        if (n < SELF_PER_LANE) {
          dists[n] = d;
          tris[n] = t;
          n++;
          continue;
        }
        var far = 0u;
        for (var m = 1u; m < SELF_PER_LANE; m++) {
          if (nearer(dists[far], tris[far], dists[m], tris[m])) {
            far = m;
          }
        }
        if (nearer(d, t, dists[far], tris[far])) {
          dists[far] = d;
          tris[far] = t;
        }
      }
      turn -= size;
    }
  }
  let mine = slot * LANES + lane;
  for (var k = 0u; k < n; k++) {
    hitDist[mine * SELF_PER_LANE + k] = dists[k];
    hitTriangle[mine * SELF_PER_LANE + k] = tris[k];
  }
  hitCount[mine] = n;
  workgroupBarrier();

  // 3. Lane 0: the nearest of all the lanes' hits, listed by triangle.
  if (lane != 0u || !inside) {
    return;
  }
  let base = (SELF_CANDIDATES + 1u) * v;
  var keptDist: array<f32, SELF_CANDIDATES>;
  var kept: array<u32, SELF_CANDIDATES>;
  var count = 0u;
  for (var l = 0u; l < LANES; l++) {
    let at = (slot * LANES + l) * SELF_PER_LANE;
    for (var k = 0u; k < hitCount[slot * LANES + l]; k++) {
      let d = hitDist[at + k];
      let t = hitTriangle[at + k];
      if (count < SELF_CANDIDATES) {
        keptDist[count] = d;
        kept[count] = t;
        count++;
        continue;
      }
      var far = 0u;
      for (var m = 1u; m < SELF_CANDIDATES; m++) {
        if (nearer(keptDist[far], kept[far], keptDist[m], kept[m])) {
          far = m;
        }
      }
      if (nearer(d, t, keptDist[far], kept[far])) {
        keptDist[far] = d;
        kept[far] = t;
      }
    }
  }
  // Insertion sort by triangle (count is at most SELF_CANDIDATES).
  for (var i = 1u; i < count; i++) {
    let t = kept[i];
    var j = i;
    while (j > 0u && kept[j - 1u] > t) {
      kept[j] = kept[j - 1u];
      j--;
    }
    kept[j] = t;
  }
  candidates[base] = count;
  for (var k = 0u; k < count; k++) {
    candidates[base + 1u + k] = kept[k];
  }
}
