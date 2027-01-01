# GPU data layout

How Veil lays out a world's data on the graphics card and what runs each frame. The code is the
final word: `src/model/layout.ts`, `src/gpu/GpuWorld.ts` and the shaders in `src/gpu/shaders/`.

## One pool per world

Every cloth in a world shares the same buffers, each cloth owning a range. Each pass is then one
dispatch whatever the number of cloths, and cloths can later collide with each other for free. Each
cloth's first vertex sits at a multiple of 64 vertices, so its range of the packed output starts at a
multiple of 768 bytes, which satisfies WebGPU's 256-byte offset alignment. The gap holds padding
vertices: inverse mass 0, no triangles, they never move.

Adding or removing a cloth rebuilds the layout and reallocates the buffers; surviving cloths' state
is copied across on the GPU, so they carry on moving.

## Buffers

| Buffer                | Type               | Per           | Contents                                                               |
| --------------------- | ------------------ | ------------- | ---------------------------------------------------------------------- |
| `pos`                 | `array<vec4<f32>>` | vertex        | position (m), inverse mass (1/kg) in `w`                               |
| `prev`                | `array<vec4<f32>>` | vertex        | position at the start of the substep                                   |
| `vel`                 | `array<vec4<f32>>` | vertex        | velocity (m/s)                                                         |
| `triangles`           | `array<vec4<u32>>` | triangle      | three world vertex indices, cloth index in `w`                         |
| `vertexTriangleStart` | `array<u32>`       | vertex+1      | where each vertex's triangle list starts                               |
| `vertexTriangles`     | `array<u32>`       | corner        | triangle indices, grouped by vertex                                    |
| `outPositions`        | `array<f32>`       | vertex×3      | packed positions for rendering                                         |
| `outNormals`          | `array<f32>`       | vertex×3      | packed unit normals for rendering                                      |
| `force`               | `array<vec4<f32>>` | triangle      | air force on the triangle (N)                                          |
| `vertexParams`        | `array<vec4<f32>>` | vertex        | damping (1/s), thickness (m), friction, leash                          |
| `vertexAnchor`        | `array<u32>`       | vertex        | nearest pin (world index), or `0xffffffff`                             |
| `clothParams`         | `array<vec4<f32>>` | cloth         | drag and lift coefficients                                             |
| `stretchIndices`      | `array<vec4<u32>>` | triangle      | its three vertices, in color order                                     |
| `stretchRest`         | `array<vec4<f32>>` | triangle      | inverse rest matrix `a, b, c, d`                                       |
| `stretchCompliance`   | `array<vec4<f32>>` | triangle      | warp, weft, shear compliance / area; damping                           |
| `bendIndices`         | `array<vec4<u32>>` | edge          | `p0, p1, p2, p3`, in color order                                       |
| `bendRest`            | `array<vec4<f32>>` | edge          | rest angle in `x`                                                      |
| `bendCompliance`      | `array<vec4<f32>>` | edge          | compliance / weight; damping                                           |
| `bendLambda`          | `array<f32>`       | edge          | the hinge's multiplier over a substep's passes                         |
| `params`              | uniform `Params`   | substep       | gravity, substep, wind, gustiness, counts, time                        |
| `ranges`              | uniform `Range`    | color         | first constraint, count, first-pass flag                               |
| `colliders`           | uniform, 64 × 80 B | collider      | kind, friction, radius; pose at both frame ends                        |
| `restState`           | `array<vec4<f32>>` | vertex        | rest position (pairs touching at rest are skipped)                     |
| `selfCloth`           | `array<u32>`       | vertex        | its cloth + 1 if it self-collides, else 0                              |
| `triangleBoundary`    | `array<u32>`       | triangle      | which of its edges are on the boundary (3 bits)                        |
| `grid`                | `array<u32>`       | —             | sorted (bucket, triangle) pairs, buckets' starts and ends, bounds      |
| `candidates`          | `array<u32>`       | vertex×33     | candidate count, then up to 32 triangles                               |
| `selfDelta`           | `array<vec4<f32>>` | vertex        | untangling move; `w` > 0: untangling (how long), < 0: pressed (−p)     |
| `selfPush`            | `array<i32>`       | vertex×10 + 2 | its contacts' pushes, summed atomically (see below)                    |
| `pins`                | `array<Pin>`, 32 B | moving pin    | its vertex, its place at both frame ends (only the pins that move)     |
| `selfSteps`           | uniform `SelfStep` | pass          | cell size, reach, hash mask, sort length; look-ahead time or sort step |

The vertex → triangle lists let a vertex _gather_ from its triangles (wind forces, normals) instead of each triangle _scattering_ into its vertices, which would need atomic writes.
The one exception is `selfPush`: a self-contact pushes its vertex and, the other way, the corners of
the triangle, so many threads push one vertex. Each vertex has ten integers: the push (three, in
units of 2⁻²⁸ m), the part of it that adds no velocity (three), how many contacts it is in, how many
share its pushes, the largest single push, and how pressed the layers around it are. Two more at the end belong to
no vertex: how many vertices near the hand are in a crossing, which `selfCollide` counts, and for how many substeps the cloth there
has been asleep, which `velocities` keeps. `selfCollide` adds to them with `atomicAdd` and
`atomicMax`; whole numbers make the total independent of the order. `collide` binds the same buffer
as plain integers, applies the sums and clears them. No shader uses `atomicCompareExchangeWeak`,
which WebKit's Metal backend miscompiles (it kept NeDO off iPhones in the Cloth demo).

`colliders` is rewritten once per frame: up to 64 colliders, each 20 floats (`kind`, `friction`,
`radius`, a capsule's spin over the frame, then two points for the pose at the last frame and two for the new one; a plane's
are a point and its normal, a sphere's its center twice). `params` (96 bytes) carries the substep's
start and end fractions of the frame for blending them, and the grabbed vertex with its target,
the size of its patch, whether this substep takes the patch's offsets, how tangled the cloth near the hand may be to
fall asleep, and whether stuck crossings slide. The patch itself
(`grabPatch`: each vertex's index and firmness) is written once per grab, and `grabOffsets` is filled
by the `grabPatch` kernel on the grab's first substep.

`params` holds one slot per substep, 256 bytes apart (WebGPU's uniform offset alignment), bound with
a dynamic offset, so a whole frame's parameters are written with one `writeBuffer`. `ranges` works
the same way, one slot per color (stretch colors first, then the bending colors twice: once flagged
as a substep's first pass, which zeroes each hinge's λ, once for later passes), so a color's dispatch
only changes an offset. Constraint arrays are padded to `vec4` so each thread reads its constraint
in one load.

## A frame

`step(frameDt)` plans the substeps (`planSubsteps`), writes their parameters, then encodes one
compute pass:

```
for each substep:
  every 5th, from the first (self-collision search):
    selfKeys        one thread per triangle   centroid → grid bucket, as (bucket, triangle)
    selfSortLocal   one workgroup per 512     bitonic sort inside blocks of 512 pairs
    selfSort        one thread per pair       a bitonic step across blocks (and selfSortLocal
                                              to finish each run size)
    selfCells       one thread per pair       where each bucket starts and ends, triangle bounds
    selfCandidates  32 threads per vertex     share the 27 cells' triangles; nearest 32
  aero         one thread per triangle      relative wind, drag and lift → force
  predict      one thread per vertex        save prev; v += h·(g + w·Σforce/3); x += h·v
  movePins     one thread per moving pin    x = its place at this fraction of the frame (if any moves)
  stretch      one dispatch per color       warp, weft, shear (one thread per triangle)
  bend         one dispatch per color       dihedral angle (one thread per inner edge), ×bendIterations
  untangle     one thread per vertex        a vertex of a crossing: 1 mm to shorten it → selfDelta, marked; pressed ones rest
  selfCollide  one thread per vertex        push it and its candidate triangles apart → selfPush
  collide      one thread per vertex        + selfDelta, selfPush; leash to the nearest pin; sleep; colliders, friction; pressed?
  velocities   one thread per vertex        v = (x − prev) / (h·(1 + damping·h)); the first thread: asleep?
output         one thread per vertex        packed positions, area-weighted normals
```

and submits it. Dispatches within one pass run in order, each seeing the previous one's writes. At
cloth sizes (thousands of vertices) the GPU is limited by how many dispatches it runs, not by the
arithmetic in each, so the diagnostics overlay (`?debug` in the demo) counts dispatches per frame:
about 300 at 60 Hz (see [Solving in parallel](../guide/parallel) for the measurements), plus
about 40 for self-collision (two searches of about 14 dispatches, at a few thousand triangles, and
an `untangle` and a `selfCollide` per substep). Untangling is its own pass because it reads the
vertex→triangle lists as well: with them, one kernel would need 10 storage buffers, and WebGPU
guarantees only 8 per shader stage.

`world.stats` (`FrameStats`) gives the last frame's substeps, dispatches and CPU encoding time, and
`gpuMs`: the compute pass's time on the GPU, from two timestamp queries written at its start and
end (`timestampWrites`), resolved into a buffer and read back without waiting, a frame or two late.
It needs the device's `timestamp-query` feature (three's WebGPU renderer requests every feature the
adapter offers; `createWorld`'s caller otherwise asks for it) and is null without it. Chrome rounds
timestamps to 0.1 ms. Frames can overlap on the GPU, so a pass's time can be longer than the time
per frame a clock measures over many frames: on an M1 Pro, 2.2 against 1.6 ms at 441 vertices.

The self-collision search needs no atomics. Buckets aren't filled as lists (that would need
atomic counters); the pairs are sorted so each bucket's triangles sit together, and `selfCells`
writes where each bucket starts and ends. It never clears the table: a reader trusts a start only if
the pair there has that bucket and the pair before it doesn't, so a stale entry from an earlier
search is simply ignored.

`selfCandidates` gives each vertex 32 threads, because a single one scanning all 27 cells waits on
memory most of the time. They share the cells' triangles out in turn, like dealing cards: around a
sheet most cells are empty and a few are full, so with a cell each most threads would wait for a
few. On a fine mesh a vertex has hundreds of triangles around it and most are out of reach, so
`selfCells` also stores each sorted triangle's bounds (a sphere around it and one around its corners'
velocities) next to each other in memory, and only triangles whose bounds are within reach have
their corners read.

## Rendering without a CPU round trip

`world.output(cloth)` returns the output buffers and the cloth's byte offset. A renderer copies that
range into its own vertex buffers with `copyBufferToBuffer`, all on the GPU; the demo's
`ClothBinding` does this for a three.js mesh, the same way the Cloth demo's NeDO binding does. The
CPU sees positions only through `readPositions`, an asynchronous copy that lands a frame or two
later, for picking and tests.
