# Working on this repo

Veil is an open-source (MIT) real-time cloth solver for the web: XPBD (extended position-based dynamics) on WebGPU, with
self-collision. It knows nothing about garments: it takes a triangle mesh, materials, colliders and
forces, and returns positions. Its first consumer is the Cloth demo (github.com/ewajs/cloth, public,
Apache-2.0, at `~/Repos/misc/cloth`), through an adapter there that implements Cloth's `ClothEngine`
interface (`src/engines/types.ts` there). The second will be a commercial build for a nightwear
seller.

Its job is realistic cloth motion: how fabric hangs, folds, swings, flutters and comes to rest. It does
not simulate airflow. Wind is a force model applied to the cloth, not a fluid simulation.

## License

MIT, open source, public repo (owner, Dec 13, 2026). `LICENSE` holds the MIT text, "Copyright (c)
2026 Ezequiel Wajs"; `package.json` says `"license": "MIT"`. Anything we take in must stay usable
in a closed-source commercial build (the nightwear seller's): MIT, BSD, Apache-2.0 and zlib are fine
(keep their notices in `THIRD_PARTY_NOTICES.md`). GPL, LGPL, AGPL, non-commercial and unlicensed code
are not. Papers are fine to implement; cite them in docs.

## The owner is learning this as we go (Dec 13, 2026)

The owner is new to physics simulation. He has delegated the mathematical modeling and solver
decisions to Claude, and wants to learn along the way without being a bottleneck:

- `docs/concepts.md` is the plain-language introduction: what each idea is, why it is there, with
  pictures in words and no unexplained jargon. Grow it with every milestone that introduces a new
  concept, before or with the code that uses it.
- `docs/solver.md` is the precise version: the math, the GPU layout, the references.
- Every PR description has a short **Concepts** section: what new idea this PR uses, in two or three
  plain sentences, linking to the doc section.
- Architecture and dependency choices are still discussed with him first; modeling choices are
  Claude's, documented and justified.

## Decisions so far (and why)

### Solver

- **XPBD with small steps** (Macklin et al. 2016, "XPBD"; Macklin et al. 2019, "Small Steps in Physics
  Simulation"): many substeps with one iteration each. Stiffness is set as compliance, so it holds
  whatever the substep count, and small steps give stability and implicit damping. A target substep
  (about 1/600 s, tuned in milestone 2); each frame runs `n = ceil(frameDt / target)` substeps of
  `frameDt / n`, with `frameDt` clamped (1/30 s), so the cloth runs in real time.
- **Anisotropic stretch as Baraff–Witkin conditions** (Baraff & Witkin 1998) turned into XPBD
  constraints: per triangle, the deformation's warp and weft columns `w_u`, `w_v` in the material
  frame give three scalar constraints, `|w_u| − 1` (warp), `|w_v| − 1` (weft) and `w_u · w_v` (shear),
  each with its own compliance, scaled by rest area so it doesn't depend on mesh resolution. Soft
  shear keeps triangle meshes from locking (a lesson from Jolt in Cloth).
- **Grain from per-corner UVs plus a grain angle.** `addCloth` takes optional UVs per triangle
  corner (a welded tube's UVs jump at the seam, so per-vertex UVs can't express it) and
  `material.grainAngle` (bias cut is 45°). No UVs means isotropic.
- **Bending as a dihedral angle constraint**, with Bridson et al. 2003's robust gradients and the
  Discrete Shells weight `3|e|² / (A₁ + A₂)` (Grinspun et al. 2003) for resolution independence. Rest
  angle 0 by default (bend towards flat; Jolt "remembered" its cut shape otherwise), or from the rest
  mesh on request. Isometric bending (Bergou et al. 2006) is the fallback if bending turns out to be
  the bottleneck.
- **Physical units for materials** that match NeDO's table in Cloth (membrane N/m, bending N·m), so
  presets can start from those numbers: areal density (kg/m²), compliance per direction, bending,
  damping, friction, thickness.
- **Parallel solve by graph coloring** (greedy, on the CPU at load; constraints reordered so each
  color is a contiguous range; one dispatch per color, all in one compute pass). It keeps exact
  Gauss–Seidel XPBD semantics, is deterministic (the CPU reference runs the same order) and needs no
  atomics. Jacobi (vertex-gather, no atomics) is measured against it in milestone 2. At our mesh
  sizes the GPU is bound by dispatch latency, not arithmetic: measure dispatches per frame.
- **No atomics in shaders**, in particular no `atomicCompareExchangeWeak`: WebKit's Metal backend
  miscompiles it (see Cloth's `webkitShaderPatch.ts`). Scatter is done as gather (each vertex reads its
  triangles through a vertex→triangle CSR list).
- **Wind as per-triangle aerodynamics, not a uniform push.** Each triangle gets drag and lift from its
  area, its normal and the relative wind velocity (two-sided, configurable coefficients; Keckeisen et
  al. 2004), computed per triangle and gathered per vertex. Gusts travel across the cloth (a function
  of `t − x · dir / c`), so cloth billows, flutters at the edges and flaps. Relative velocity is
  `wind − v`, so still air damps motion too. No air is simulated: a triangle doesn't shelter the ones
  behind it. Cloth's current breeze (a uniform acceleration added to gravity) sways and billows but
  never flaps: that's the gap this fixes.
- **It must come to rest.** Energy must never grow: a cloth left alone settles within a few seconds,
  and a time-series test enforces it. (Lesson from NeDO in Cloth, which bounced forever at some
  timesteps.)
- **Lessons from Cloth worth keeping:** fps stays real time (substeps clamp to the frame time);
  long-range attachments to pins stop sag-stretch; a breeze must look comparably lively on every
  engine.

### Architecture

- **WebGPU first, no WebGL fallback.** The Cloth demo already falls back to Jolt where WebGPU is
  missing.
- **Framework-agnostic core**: depends only on WebGPU types, takes a `GPUDevice` (Cloth passes the one
  three.js renders with). No three.js in the core.
- **One buffer pool per world**: all cloths of a world share structure-of-arrays storage buffers,
  each cloth a range (offsets aligned to 256 bytes), so each pass is one dispatch however many cloths
  there are, and cloth-cloth collision comes for free later. Adding or removing a cloth reallocates.
- **Output**: per cloth, `{ buffer, offset, vertexCount }` of `vec4<f32>` positions and normals
  (buffers made with `STORAGE | VERTEX | COPY_SRC`), which a renderer binds or copies GPU to GPU, plus
  an async CPU readback (may lag a frame or two) for picking and tests.
- **A CPU reference solver in TypeScript** with the same algorithm: the model build (topology, rest
  data, coloring, CSR lists) is shared TS that both paths use, the GPU uploads exactly those arrays,
  and every kernel exists twice with the same name (WGSL in `.wgsl` files imported with `?raw`, and
  TS). Physics unit tests run on the CPU in node (CI has no GPU); a browser test checks GPU against
  CPU: positions after a short horizon, statistics (mean height, bounds, energy) over long ones.
- **Units: SI**, meters, kilograms, seconds. Gravity −Y 9.81 m/s².
- **The demo uses three.js** (a devDependency of the demo only; owner, Dec 13, 2026), because Cloth,
  the real consumer, renders with three: the demo exercises the same path an adapter will (copy the
  positions buffer GPU to GPU into the mesh, as Cloth's NeDO binding does), and we don't build a
  renderer.
- **Package name `@ewajs/veil`**, `"private": true` for now (no npm publish). The repo is public,
  so Cloth can depend on `github:ewajs/veil#v0.1.0` without tokens or secrets.

## API sketch (refine in milestone 1; keep it small)

    const world = await createWorld({ device, substepDt?, maxFrameDt?, gravity? }); // compiles pipelines
    const cloth = world.addCloth({ positions, triangles, pinned, uvs?, material }); // meters
    const c = world.addCollider(spec); world.updateCollider(c, spec); world.removeCollider(c);
    world.step(frameDt);              // encodes and submits compute passes; clamps and substeps
    world.positions(cloth);           // { buffer, offset, vertexCount }, vec4<f32> per vertex
    world.normals(cloth);             // same layout
    world.latestPositions(cloth);     // last CPU snapshot (may lag), or null
    await world.readPositions(cloth); // Float32Array, for picking/tests
    world.grab(cloth, vertex, target); world.moveGrab(target); world.release();
    world.setWind({ velocity, gustiness }); world.reset(cloth); world.removeCloth(cloth); world.dispose();

That mirrors Cloth's `ClothEngine` so the adapter is thin. Where Veil is better (wind as a velocity,
GPU normals, removable colliders), Cloth's interface should evolve in milestone 5 rather than the
adapter hiding it.

## Milestones (each a small PR, merged when CI is green and the local e2e passes)

1. **Scaffold and plumbing:**
   - Vite library mode, TypeScript strict, type-aware ESLint, Prettier, Vitest, `.d.ts` from `tsc`;
   - `npm run check` in CI (format, lint, types, unit tests, build);
   - the real API with a trivial integrator (gravity, pins, velocities) on CPU and GPU;
   - `demo/` with three.js: hanging square, flag, drape over a sphere, a `?debug` overlay (fps, step
     time, dispatches per frame);
   - Playwright e2e, strict about WebGPU (no adapter is a failure), failing on any console error,
     with the GPU-vs-CPU agreement test passing in free fall.
2. **Core solver:**
   - stretch and bending constraints, anisotropic (warp, weft, shear) from the start;
   - pins, gravity, damping, substeps;
   - per-triangle aerodynamic drag and lift with a gusty wind;
   - parallel solve on the GPU: coloring, measured against Jacobi;
   - the CPU reference agrees with the GPU within tolerance;
   - a settling test, and a test that the hem of a hanging cloth flutters in a gust and settles once
     the wind stops.
3. **Collisions and interaction:**
   - planes, spheres and capsules with thickness and friction;
   - grab and drag, reset;
   - long-range attachments.
4. **Self-collision:**
   - a GPU spatial hash (counting sort);
   - vertex-vertex with thickness, skipping pairs whose rest distance is short;
   - then vertex-triangle;
   - friction.
5. **Cloth integration:**
   - tag `v0.1.0`;
   - Cloth adds `src/engines/xpbd/XpbdEngine.ts`, material presets per fabric and its e2e;
   - a satin slip on the hanger and the dress form reads as believable;
   - ≥ 60 fps at pixel ratio 2 on an M1 Pro, with self-collision on.
6. **Phones and performance:**
   - workgroup sizes, f16 where available;
   - iPhone Safari 26 (WebKit quirks: Cloth's `webkitShaderPatch.ts` shows what bit NeDO).

## How the owner works (same as Cloth)

- Talk architecture, design and a plan with reviewable milestones first; then work autonomously and
  report. He wants to stay on top of the architecture and key decisions.
- Simple over clever; abstract only when the pattern has emerged. Add a dependency only when it's a
  popular, standard, meaningful choice that simplifies a non-essential part, and only under a
  license allowed above.
- Docs he reads: `docs/concepts.md` (learn), `docs/solver.md` (math, GPU layout, references),
  `docs/verification.md` (fps per device, what was checked in a real browser).
- Code, comments and docs 100% in English. He chats in Spanish (Buenos Aires) or English.
- Conventions: `#private` fields, TSDoc on exports, named constants for tuning, `[area]`-tagged
  logs, debug output only under `?debug`.
- Small PRs with a Before/After description and a Concepts section. Merging your own PR to `main` is
  authorized once CI is green, the local e2e passes and you've looked at screenshots. Never leave
  `main` broken, never force-push it, never change repo settings. If `main` breaks, revert with a PR.

## Shared Mac GPU

Other Claude sessions on this Mac (the Cloth repo's workers) run WebGPU tests too, and parallel GPU
runs skew fps and stall each other. Before any Playwright, browser or GPU run, take the lock:

    until mkdir /private/tmp/claude-501/-Users-ezequielwajs-Repos-misc-cloth/dd183b73-1d9e-522c-8753-3b676dfbde6b/scratchpad/mac-gpu.lock 2>/dev/null; do sleep 15; done

Release it right after, also on failure:

    rmdir /private/tmp/claude-501/-Users-ezequielwajs-Repos-misc-cloth/dd183b73-1d9e-522c-8753-3b676dfbde6b/scratchpad/mac-gpu.lock

Hold it per run, not for hours. Use ports 5491 (dev) and 4517 (e2e preview); Cloth uses 5391 and
4417. Run e2e under `caffeinate -dimsu`. The Linux desktop (`ssh ezequiel@ezequiel-desktop`, RTX 3070
Ti) is fine for unit tests and builds. Its Chrome runs WebGPU only with `--enable-unsafe-webgpu
--enable-features=Vulkan`, and NeDO was measured at 3–6 fps there (under investigation), so don't
trust fps from it yet. Its GPU lock is `/tmp/cloth-gpu.lock` on that machine.

## Gotchas

- Node >= 22.12 (Node 24 in `.nvmrc`).
- Headless Chrome on a machine without a GPU returns a null adapter: browser tests run headed in
  real Chrome.
