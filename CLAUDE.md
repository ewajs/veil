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

- **The learning site** (`learn/`, VitePress, English only for now; owner, Dec 13, 2026) is the main
  doc. Its **Guide** explains each idea from zero, in plain words first and the math after, with
  interactive explorers (Vue components in `learn/.vitepress/theme/explorers/`) that run small
  models or Veil's own CPU solver in the page. Its **Reference** is the precise version: the
  algorithm, the GPU layout, every parameter, the papers. Grow both with every PR that introduces a
  concept, in the same PR as the code. Explorer models live in `learn/.vitepress/learn/` and have
  unit tests.
- **The API reference** is TypeDoc, strict (`treatWarningsAsErrors`, `notDocumented`): every
  export has TSDoc.
- Every PR description has a short **Concepts** section: what new idea this PR uses, in two or three
  plain sentences, linking to the guide.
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
  Discrete Shells weight (Grinspun et al. 2003) for resolution independence, as `|e|² / (A₁ + A₂)`
  (without its factor 3, so `B` is the plate's N·m; checked on rolled cylinders). Rest
  angle 0 by default (bend towards flat; Jolt "remembered" its cut shape otherwise), or from the rest
  mesh on request. Isometric bending (Bergou et al. 2006) is the fallback if bending turns out to be
  the bottleneck.
- **Physical units for materials** that match NeDO's table in Cloth (membrane N/m, bending N·m), so
  presets can start from those numbers: areal density (kg/m²), compliance per direction, bending,
  damping, friction, thickness.
- **Parallel solve by graph coloring** (greedy, on the CPU at load; constraints reordered so each
  color is a contiguous range; one dispatch per color, all in one compute pass). It keeps exact
  Gauss–Seidel XPBD semantics, is deterministic (the CPU reference runs the same order) and needs no
  atomics. At our mesh sizes the GPU is bound by dispatch latency, not arithmetic: measure dispatches
  per frame. Measured in milestone 2 (M1 Pro): ~290 dispatches and 1.3 ms per 60 Hz frame at 1.7k
  vertices, ~4 µs per dispatch; one dispatch per kind (the floor for Jacobi) would save ≤ 1 ms, so
  coloring stays (revisit on phones). `EXPERIMENTS.oneDispatchPerKind` in `GpuWorld.ts` reruns it.
- **Bending reach.** With nearly rigid hinges, one pass per substep removes ~1/N² of the error
  along N hinges while gravity re-adds it each substep, so stiff bending on fine meshes comes out
  softer, independently of the stiffness asked. Measured on a 12 cm strip (Dec 13, 2026): 1 and 2 cm
  triangles agree within millimeters up to 1e-4 N·m, which covers garment fabrics (1e-7–5e-5) and
  8× collars; at 3e-4 the 1 cm mesh is 2 cm too soft; 4 mm meshes hang at any stiffness.
  `bendIterations` (world option, default 1) runs the bending colors k times per substep with λ
  accumulated per hinge (`bendLambda`): 4 passes take 1e-3 N·m on 1 cm from 8.5 to 6.0 cm droop
  (converged ≈ 2.7). Cost grows with N², so it's for stiff parts, not a default. The opposite
  limit (Dec 14, 2026): bending length `(B/ρg)^⅓` shorter than an edge makes compressed fabric
  crumple into one-triangle creases (satin 1e-6 on Cloth's 2.5 cm slip, under a grab; clean at
  1e-5). Veil doesn't raise bending itself; the guide gives the rule `B ≳ ρ g h³` to callers.
- **Bending varies per vertex**: `bendScale` (multiplier, hinge = mean of its edge's ends) and
  `restBending` as a per-vertex mask (sewn shape kept where both edge ends are marked), for collars,
  cuffs, hoods. Cloth's adapter maps its `ClothSpec.stiffness` to both.
- **No `atomicCompareExchangeWeak` in shaders**: WebKit's Metal backend miscompiles it (see Cloth's
  `webkitShaderPatch.ts`). Scatter is done as gather (each vertex reads its triangles through a
  vertex→triangle CSR list), except the self-contacts' pushes, summed with `atomicAdd`/`atomicMax`
  on integers (order-independent, so still deterministic).
- **Wind as per-triangle aerodynamics, not a uniform push.** Each triangle gets drag and lift from its
  area, its normal and the relative wind velocity (two-sided, configurable coefficients; Keckeisen et
  al. 2004), computed per triangle and gathered per vertex. Gusts travel across the cloth (a function
  of `t − x · dir / c`), so cloth billows, flutters at the edges and flaps. Relative velocity is
  `wind − v`, so still air damps motion too. No air is simulated: a triangle doesn't shelter the ones
  behind it. Cloth's current breeze (a uniform acceleration added to gravity) sways and billows but
  never flaps: that's the gap this fixes.
- **Sheltered insides** (Dec 13, 2026): with no air simulated, a tube catches wind on its front
  and again on the inside of its back, so skirts sailed back twice as far. `material.innerWind`
  (0–1, default 1) scales the force when the air strikes a triangle's back (counter-clockwise =
  front); garments meshed facing outward use about 0.2. A per-triangle side test, no occlusion.
- **Colliders are analytic shapes** (plane, sphere, capsule; up to 64 per world, 20 floats each in
  a uniform buffer, poses at both ends of the frame blended per substep). One `collide` pass per
  substep, one thread per vertex, after bending: push out to the cloth's `thickness`, then
  position-level Coulomb friction against the surface's motion (Macklin et al. 2014; a capsule's
  includes its axis turning, Dec 30, 2026: without it a turning body of horizontal capsules held a
  sash back to 27 % of its turn; a turn about its own axis moves neither end, so it is the optional
  `spin`, an angle, owner's yes Dec 31, 2026), contact μ the
  geometric mean of cloth and collider. Last in the substep so nothing undoes it. GPU and CPU agree
  through contact to ~0.1 mm mean; single vertices can differ by millimeters (contact branches).
- **Long-range attachments on by default** (Kim et al. 2012), in the same per-vertex pass: each
  vertex leashed to its nearest pin by its rest distance along mesh edges (multi-source Dijkstra at
  load). Tight by default; `attachments: <slack>` for fabrics that must lengthen (a bias cut: a tight
  leash forbids it), `false` to study the bare solver.
- **Self-collision is points against triangles** (milestone 4, Dec 13, 2026; Bridson et al. 2002,
  PBD's point–triangle constraint), on by default per cloth (`selfCollision: false` opts out), and
  between cloths for free (one buffer pool). Every 5 substeps a search hashes triangles by center
  (Teschner et al. 2003), bitonic-sorts the (bucket, triangle) pairs (no atomics) and keeps each
  vertex's 32 nearest triangles within thickness + 5 mm + 1.5 × how far the two close in before the
  next search (relative speed, capped at 3 cm); 32 GPU threads per vertex share out the
  triangles of its 27 cells (one thread per vertex was latency-bound: 4.3 → 3.0 ms on the
  1.4k-vertex skirt), and reject most by bounds that `selfCells` stores in sorted order. Every substep a
  `selfCollide` pass pushes each vertex to the side it was on at the substep's start and the
  triangle's corners the other way, with friction; `collide` applies the sums before leash and
  colliders. **Contacts must be reciprocal** (Dec 2026): pushing only the vertex fed motion in
  forever (Cloth's satin maxi on the form: 15.8 → 3.9 mm/s after 8 s, CPU). One scale per contact, 1 / the largest
  contact count of its four vertices, keeps action equal to reaction; averaging per vertex doesn't
  (stayed at 11). Overlap from before the substep adds no velocity past 0.2 m/s, or stacked layers
  buzz. Past a hem
  edge the triangle counts as reaching on by the thickness (that alone took a skirt from 34 to
  under 15 crossing edges). Cost grows on fine meshes (3 cm look-ahead): 2.7 ms per 60 Hz
  frame at 1.7k vertices, 9 at 6.6k, 71 at 26k (clock, M1 Pro); untangling is over half of it at
  6.6k, then the search.
- **Untangling** (Dec 13, 2026; Volino & Magnenat-Thalmann 2006, intersection contour
  minimization, simplified): side memory holds crossed layers crossed forever (a yanked fold, a
  tight fold that snapped through, a sleeve that sank into the body). Every substep before
  `selfCollide`, an `untangle` pass finds each edge through a candidate triangle and moves its
  ends and the triangle's corners 1 mm apart along the triangle's normal, the way that shortens the
  contour where the surfaces cut (direction from the contour's neighbors only, no tracing); those
  vertices skip the contacts that substep. **Stuck vertices** (Dec 30, 2026; in a crossing for > 20
  substeps in a row) keep each push for 10 substeps, contacts off, so they end clear of the other
  layer; freed a hair apart, contacts and tangle undid each other forever. Not for every vertex: a
  free skirt then pokes through itself in gusts. Stuck vertices also **slide their crossing down**
  (Jan 1, 2027; `UNTANGLE_SLIDE` added to the contour's curvature): a pleat lying one way above and the
  other way below swaps its layers along a straight contour, which gives no direction, and shook for
  seconds. Not for every crossing (tangles got worse), and only for 1.5 s after a grab is let go, when those
  knots form: always on, it beat the tiny curvature of wide loops and pulled an XL tee's sleeve into its body. Judge untangling changes over ≥ 16 variations per
  scene, on ones not used for tuning: single runs range from 0 to 170 crossings. Its own pass because it needs the vertex→triangle lists
  too (WebGPU guarantees 8 storage buffers per stage). On by default, `untangle: false` in the world
  options. Only sees crossings within the candidate search's reach (a few cm). Crossings the rest
  shape already has within 2 edges of their triangle (where pieces meet at a seam: a hood, panels
  and body at a neckline) are exempt (`restTangled`, found at load): pushing them only fought the
  stretch constraints, every substep (the gate's hoodie: GPU 5 → 14 ms, edges stretched 3×).
  Farther ones are mesh flaws (a collar through panels) and get undone.
  **It rests where cloth is pressed** (Dec 31, 2026; `pressVertex`): lying on a plane that faces up, or
  near cloth that does, passed on between candidate pairs with a loss per hop. There its
  additive pushes were a motor (a 1.2 m cloth dropped in a heap shook for seconds; with untangling off
  it is still within 1 s), and nothing gentler was both calm and good at garments: slower, speed-capped,
  velocity-free or damped pushes, giving up after a while, edge–edge contacts, damping the approach.
  The price: a heap keeps thousands of crossing pairs until it is lifted. Contacts alone let a heap
  cross itself (creases tighter than a triangle first, then along them), so test drops with a cloth
  of 2,000+ vertices, not only small heaps.
- **Cloth bunched in a still hand falls asleep** (Jan 1, 2027; `src/sim/sleep.ts`): untangling works at full
  strength until few vertices near the hand are in a crossing (the limit rises with time), then the cloth
  within 15 cm moves 2 % of its way per substep, fading out at 30; before the colliders, which still push in
  full. It wakes when the hand, any collider or any pin moves 2 cm, or the hand lets go (asleep on a
  swaying body, arms went out through the sleeves); cloth with no crossing never sleeps (it must answer the
  wind). Resting untangling around the hand instead (#26, #28) was calm but froze crossings where everyone
  looks: held satin poked through itself. Sleeping sooner does too (3 of 8 maxis and slips). Gentler
  pushes and damping were neither calm nor clean. **Judge it by pictures**: counts under ~60 crossing edges
  can still look bad.
- **Grab** sets the vertex's inverse mass to 0 and moves it along the target's path across the
  frame; velocities are computed for every vertex, so it flies on when released. Grabbing a pin moves
  the pin.
- **It must come to rest.** Energy must never grow: a cloth left alone settles within a few seconds,
  and a time-series test enforces it. (Lesson from NeDO in Cloth, which bounced forever at some
  timesteps.)
- **A slow GPU gets fewer substeps, not longer ones** (Dec 30, 2026; `affordableSubsteps`): past 60 %
  of the frame, by GPU timestamps or else by `onSubmittedWorkDone`, down to 10, and the cloth slows down a little. More substeps per
  slow frame made the next one slower still (12–18 → 27–35 fps on big heaps, same speed of motion);
  longer ones let layers through each other.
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
- **Output**: `world.output(cloth)` gives packed `float32x3` positions and normals (an output pass
  writes them once per frame, from the solver's `vec4` state) at a 256-byte-aligned offset, in
  buffers made with `STORAGE | VERTEX | COPY_SRC`. Packed because three.js vertex attributes are
  `float32x3`: a renderer copies the range GPU to GPU into its mesh (as Cloth's NeDO binding does;
  the demo's `ClothBinding` shows how) or binds it directly. Plus an async CPU readback (lags a frame
  or two) for picking and tests.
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
- **Dev dependencies**: three (demo rendering), lil-gui (the demo's panel), VitePress and
  markdown-it-mathjax3 (learning site), TypeDoc (API reference), plus the usual tooling. The library
  itself has no runtime dependencies.
- **One site on GitHub Pages** from `main`: the demo at `/veil/`, the learning site at
  `/veil/learn/`, the API reference at `/veil/api/`, built into `dist/site`. Pages is on (Dec 13,
  2026): every merge to `main` deploys.
- **Package name `@ewajs/veil`**, `"private": true` for now (no npm publish). The repo is public,
  so Cloth can depend on `github:ewajs/veil#v0.1.0` without tokens or secrets.

## API sketch (refine in milestone 1; keep it small)

    const world = await createWorld({ device, substepDt?, maxFrameDt?, gravity? }); // compiles pipelines
    const cloth = world.addCloth({ positions, triangles, pinned, uvs?, material }); // meters
    const c = world.addCollider(spec); world.updateCollider(c, spec); world.removeCollider(c);
    world.updatePins(cloth, positions); // xyz per pin, blended over the next frame's substeps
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

   **Decision gate** (owner, Dec 13, 2026): before milestone 4, a quick adapter in Cloth puts Veil
   (still without self-collision) side by side with Jolt (with Cloth's self-collision patch) and
   NeDO. If its drape and wind don't look clearly better, rethink before the hard part. Milestones
   1–3 run autonomously; the owner judges at the gate.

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
- Docs he reads: the learning site (`learn/`), PR descriptions, `docs/verification.md` (fps per
  device, what was checked in a real browser).
- Code, comments and docs 100% in English. He chats in Spanish (Buenos Aires) or English.
- Conventions: `#private` fields, TSDoc on exports, named constants for tuning, `[area]`-tagged
  logs, debug output only under `?debug`.
- Small PRs with a Before/After description and a Concepts section. Merging your own PR to `main` is
  authorized once CI is green, the local e2e passes and you've looked at screenshots. Never leave
  `main` broken, never force-push it, never change repo settings. If `main` breaks, revert with a PR.

## Shared Mac GPU

Other Claude sessions on this Mac (the Cloth repo's workers) run WebGPU tests too, and parallel GPU
runs skew fps and stall each other. Before any Playwright, browser or GPU run, take the lock, in the
same shell command as the run (Cloth's CLAUDE.md has the same rules):

    (
      L=/private/tmp/claude-501/mac-gpu.lock
      mkdir -p "${L%/*}"
      until mkdir "$L" 2>/dev/null; do sleep 15; done
      trap 'rm -rf "$L"' EXIT
      trap 'exit 130' INT TERM HUP
      echo "<session> <what> $(date +%FT%T)" > "$L/holder"
      <the run>
    )

- Set the traps only after `mkdir` succeeds: a waiter killed earlier would delete someone else's
  lock. The signal trap exits, so an interrupted run can't carry on without the lock.
- Never break a lock on its age alone (a full e2e can take half an hour on a busy machine). Read
  `holder` and message that session; remove the lock only if it is gone or says it's done.

Hold it per run, not for hours. Use ports 5491 (dev) and 4517 (e2e preview); Cloth uses 5391 and 4417. Run e2e under `caffeinate -dimsu`. The Linux desktop (`ssh ezequiel@ezequiel-desktop`, RTX 3070
Ti) is fine for unit tests and builds. Its Chrome runs WebGPU only with `--enable-unsafe-webgpu
--enable-features=Vulkan`, and NeDO was measured at 3–6 fps there (under investigation), so don't
trust fps from it yet. Its GPU lock is `/tmp/cloth-gpu.lock` on that machine.

## Tests

- Unit tests (Vitest, node) run the CPU reference: the physics tests live there.
- Browser tests (Playwright, `e2e/`, local only) run headed real Chrome against the production
  preview at `/veil/`. `demo/harness.html` exposes `window.harness`, which runs a scene on the GPU
  world and the CPU reference and reports how far apart they end; the demo exposes `window.veil`
  under `?debug`. Every test fails on an unexpected console error. Screenshots go to `test-report/`
  (git-ignored).

## Gotchas

- Node >= 22.12 (Node 24 in `.nvmrc`).
- Headless Chrome on a machine without a GPU returns a null adapter: browser tests run headed in
  real Chrome.
- `npm run build:demo` empties `dist/site` (the learning site and API docs build into it after), so
  don't run it while an e2e preview is serving.
- The demo aliases `three` to `three/webgpu` with an exact-match regex (`/^three$/`); a plain alias
  also rewrites `three/webgpu` itself.
- `GPUBufferUsage` and friends don't exist in node: read them inside functions, never at module
  load, so the CPU tests can import the GPU modules.
- Velocities are rebuilt from float32 positions each substep, so they carry ~1e-4 relative rounding
  error: compare them relatively in tests.
