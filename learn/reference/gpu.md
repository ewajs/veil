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

| Buffer                | Type               | Per      | Contents                                       |
| --------------------- | ------------------ | -------- | ---------------------------------------------- |
| `pos`                 | `array<vec4<f32>>` | vertex   | position (m), inverse mass (1/kg) in `w`       |
| `prev`                | `array<vec4<f32>>` | vertex   | position at the start of the substep           |
| `vel`                 | `array<vec4<f32>>` | vertex   | velocity (m/s)                                 |
| `triangles`           | `array<vec4<u32>>` | triangle | three world vertex indices, cloth index in `w` |
| `vertexTriangleStart` | `array<u32>`       | vertex+1 | where each vertex's triangle list starts       |
| `vertexTriangles`     | `array<u32>`       | corner   | triangle indices, grouped by vertex            |
| `outPositions`        | `array<f32>`       | vertex×3 | packed positions for rendering                 |
| `outNormals`          | `array<f32>`       | vertex×3 | packed unit normals for rendering              |
| `params`              | uniform `Params`   | substep  | gravity, substep length, counts, time          |

The vertex → triangle lists let a vertex _gather_ from its triangles (normals now, wind forces
later) instead of each triangle _scattering_ into its vertices, which would need atomic writes.
Veil's shaders use no atomics at all: WebKit's Metal backend miscompiles
`atomicCompareExchangeWeak`, which kept NeDO off iPhones in the Cloth demo.

`params` holds one slot per substep, 256 bytes apart (WebGPU's uniform offset alignment), bound with
a dynamic offset, so a whole frame's parameters are written with one `writeBuffer`.

## A frame

`step(frameDt)` plans the substeps (`planSubsteps`), writes their parameters, then encodes one
compute pass:

```
for each substep:
  predict      one thread per vertex   save prev; v += h·g; x += h·v
  velocities   one thread per vertex   v = (x − prev) / h
output         one thread per vertex   packed positions, area-weighted normals
```

and submits it. Dispatches within one pass run in order, each seeing the previous one's writes. At
cloth sizes (thousands of vertices) the GPU is limited by how many dispatches it runs, not by the
arithmetic in each, so the diagnostics overlay (`?debug` in the demo) counts dispatches per frame.

## Rendering without a CPU round trip

`world.output(cloth)` returns the output buffers and the cloth's byte offset. A renderer copies that
range into its own vertex buffers with `copyBufferToBuffer`, all on the GPU; the demo's
`ClothBinding` does this for a three.js mesh, the same way the Cloth demo's NeDO binding does. The
CPU sees positions only through `readPositions`, an asynchronous copy that lands a frame or two
later, for picking and tests.
