// Self-collision: each vertex's candidate triangles, the ones it could touch before the next search,
// from the 27 grid cells around it. Skips its own triangles and those of its own cloth it already
// touches at rest. CPU twin: `findSelfCandidates`, step 4.
//
// Each vertex gets LANES threads: lane l scans cell l and keeps its SELF_PER_CELL nearest hits in
// workgroup memory; then lane 0 keeps the SELF_CANDIDATES nearest of them all and lists them by
// triangle. Scanning in parallel hides the memory latency a single thread per vertex would wait on.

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

const LANES: u32 = 32u;
const CELLS: u32 = 27u;
const GROUP_VERTICES: u32 = SELF_GROUP_VERTICES;
const SLOTS: u32 = GROUP_VERTICES * CELLS * SELF_PER_CELL;

var<workgroup> hitDist: array<f32, SLOTS>;
var<workgroup> hitTriangle: array<u32, SLOTS>;
var<workgroup> hitCount: array<u32, GROUP_VERTICES * CELLS>;

// Whether hit (d, t) comes before hit (e, u): nearer first, then the lower triangle.
fn nearer(d: f32, t: u32, e: f32, u: u32) -> bool {
  return d < e || (d == e && t < u);
}

// The offset of cell l of the 27, in the CPU's loop order (x, then y, then z).
fn cellOffset(l: u32) -> vec3<i32> {
  return vec3<i32>(i32(l / 9u), i32((l / 3u) % 3u), i32(l % 3u)) - vec3<i32>(1);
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

  // 1. This lane's cell: its nearest hits.
  var n = 0u;
  var dists: array<f32, SELF_PER_CELL>;
  var tris: array<u32, SELF_PER_CELL>;
  if (live && lane < CELLS) {
    let x = p.xyz;
    let thickness = vertexParams[v].y;
    let vv = vel[v].xyz;
    let rest = restState[v].xyz;
    let cell = vec3<i32>(cellOf(x.x), cellOf(x.y), cellOf(x.z));
    let h = cellHash(cell + cellOffset(lane));
    // A cell that hashes like an earlier one is scanned there.
    var dup = false;
    for (var m = 0u; m < lane; m++) {
      dup = dup || cellHash(cell + cellOffset(m)) == h;
    }
    if (!dup) {
      for (var i = bucketStart(h); i < selfStep.sortedCount && grid[2u * i] == h; i++) {
        let t = grid[2u * i + 1u];
        let tri = triangles[t];
        if (tri.x == v || tri.y == v || tri.z == v) {
          continue;
        }
        let hit = closestOnTriangle(x, pos[tri.x].xyz, pos[tri.y].xyz, pos[tri.z].xyz);
        let d = length(x - hit.q);
        // How fast they can close in: the fastest corner relative to the vertex.
        let closing = max(
          length(vel[tri.x].xyz - vv),
          max(length(vel[tri.y].xyz - vv), length(vel[tri.z].xyz - vv)),
        );
        let travel = SELF_LOOKAHEAD * closing * selfStep.horizon;
        let reach = min(selfStep.searchRadius, thickness + SELF_MIN_MARGIN + travel);
        if (d > reach) {
          continue;
        }
        if (selfCloth[tri.x] == cloth) {
          let r = closestOnTriangle(rest, restState[tri.x].xyz, restState[tri.y].xyz, restState[tri.z].xyz);
          if (length(rest - r.q) <= thickness) {
            continue;
          }
        }
        if (n < SELF_PER_CELL) {
          dists[n] = d;
          tris[n] = t;
          n++;
          continue;
        }
        var far = 0u;
        for (var m = 1u; m < SELF_PER_CELL; m++) {
          if (nearer(dists[far], tris[far], dists[m], tris[m])) {
            far = m;
          }
        }
        if (nearer(d, t, dists[far], tris[far])) {
          dists[far] = d;
          tris[far] = t;
        }
      }
    }
  }
  if (lane < CELLS) {
    let at = (slot * CELLS + lane) * SELF_PER_CELL;
    for (var k = 0u; k < n; k++) {
      hitDist[at + k] = dists[k];
      hitTriangle[at + k] = tris[k];
    }
    hitCount[slot * CELLS + lane] = n;
  }
  workgroupBarrier();

  // 2. Lane 0: the nearest of all the cells' hits, listed by triangle.
  if (lane != 0u || !inside) {
    return;
  }
  let base = (SELF_CANDIDATES + 1u) * v;
  var keptDist: array<f32, SELF_CANDIDATES>;
  var kept: array<u32, SELF_CANDIDATES>;
  var count = 0u;
  for (var c = 0u; c < CELLS; c++) {
    let at = (slot * CELLS + c) * SELF_PER_CELL;
    for (var k = 0u; k < hitCount[slot * CELLS + c]; k++) {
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
