# Parameters

Every number you can give Veil, with its unit, its default and a sense of scale. SI units
throughout. The [API reference](/../api/) has the same in the types' documentation.

## Material

Given per cloth (`addCloth({ ..., material })`); anything left out takes the default.

| Field             | Unit    | Default    | What it is                                               | Typical                                             |
| ----------------- | ------- | ---------- | -------------------------------------------------------- | --------------------------------------------------- |
| `density`         | kg/m²   | 0.1        | mass per square meter                                    | chiffon 0.03, satin 0.1, cotton 0.15, denim 0.4     |
| `warpCompliance`  | m/N     | 1/2000     | give along the warp: 1 / membrane stiffness              | woven 1/5000 – 1/500; knits much softer             |
| `weftCompliance`  | m/N     | 1/2000     | give along the weft                                      | as warp, often a little softer                      |
| `shearCompliance` | m/N     | 1/20       | give on the bias (squares skewing into diamonds)         | 1/200 (firm) – 1 (very drapey)                      |
| `bendCompliance`  | 1/(N·m) | 1/(5·10⁻⁶) | 1 / bending stiffness                                    | satin 1/10⁻⁶, cotton 1/10⁻⁵, denim 1/10⁻⁴           |
| `internalDamping` | s       | 0.0005     | constraint damping time (quiets jitter, keeps swings)    | 0 – 0.002                                           |
| `damping`         | 1/s     | 0.3        | velocity damping (stands in for fiber friction)          | 0.1 (lively) – 2 (heavy, quickly still)             |
| `drag`            |         | 1          | aerodynamic drag coefficient                             | 0.8 – 1.3; sheers (chiffon, voile, tulle) about 0.5 |
| `lift`            |         | 0.5        | aerodynamic lift coefficient                             | 0 – 1                                               |
| `innerWind`       |         | 1          | share of the air force when it strikes a triangle's back | 0 – 1 (about 0.2 for a closed garment facing out)   |
| `grainAngle`      | rad     | 0          | warp direction from the UV v axis, towards +u            | 0 straight grain, π/4 bias                          |
| `thickness`       | m       | 0.003      | how far the cloth stays from colliders and layers        | 0.001 – 0.005                                       |
| `friction`        |         | 0.4        | friction against colliders (combined with theirs)        | satin 0.2, cotton 0.5, wool 0.7                     |

Stiffness is entered as compliance (its inverse) because that's what XPBD takes, and because 0
then means "rigid" cleanly. Stretch compliances are per unit of fabric, not per triangle: Veil divides
them by each triangle's area, and scales bending by each hinge's weight, so the same material looks
the same at any mesh resolution.

Bending stiffness is the parameter that most tells fabrics apart visually. Its **bending length**
$\sqrt[3]{B/(\rho g)}$ with density $\rho$ is a useful check: about 1 cm for satin, 2 cm for
cotton, 5 cm for denim. Stiff bending on fine meshes has a limit; see
[Bending](../guide/bending#the-limit-of-one-pass-per-substep). Soft bending on coarse meshes has the
opposite one: below $B \approx \rho g h^3$ for edge length $h$ (bending length shorter than an
edge), compressed fabric crumples into creases one triangle wide; see
[Bending](../guide/bending#the-other-limit-folds-finer-than-a-triangle).

## Cloth

| Field           | What it is                                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `positions`     | rest positions, meters, `[x, y, z]` per vertex, a welded mesh                                                                                    |
| `triangles`     | three vertex indices per triangle, counter-clockwise from the front                                                                              |
| `pinned`        | vertices held in place                                                                                                                           |
| `uvs`           | pattern coordinates: warp along +v, weft along +u; per vertex or per triangle corner                                                             |
| `restBending`   | `'flat'` (default): bend back to flat; `'mesh'`: keep the rest mesh's angles; or a per-vertex mask (`Uint8Array`) keeping them only where marked |
| `bendScale`     | per-vertex multiplier on bending stiffness (`Float32Array`; a collar 8, default 1)                                                               |
| `attachments`   | long-range attachments to the pins: `true` (default, tight), `false`, or a slack                                                                 |
| `selfCollision` | `true` (default): collides with itself and the world's other self-colliding cloths; `false` saves its cost (a flag)                              |

A slack of 0.2 lets each vertex get 20 % farther from its nearest pin than the fabric between them
measures at rest: use it for fabrics that should stretch under their weight, such as a bias cut. See
[Holding and grabbing](../guide/holding).

## World

| Option           | Unit | Default         | What it is                                                                                        |
| ---------------- | ---- | --------------- | ------------------------------------------------------------------------------------------------- |
| `substepDt`      | s    | 1/600           | longest substep; a frame runs as many equal substeps as needed (fewer when the GPU can't keep up) |
| `maxFrameDt`     | s    | 1/30            | frames longer than this are clamped (the cloth slows down)                                        |
| `gravity`        | m/s² | `[0, −9.81, 0]` | gravity vector                                                                                    |
| `bendIterations` |      | 1               | bending passes per substep, for stiff parts on fine meshes                                        |
| `untangle`       |      | `true`          | undo crossed layers (only with self-collision)                                                    |

## Self-collision constants

Fixed in `src/sim/selfCollision.ts`; the GPU kernels get the same values.

| Constant                | Value | What it is                                                                                  |
| ----------------------- | ----- | ------------------------------------------------------------------------------------------- |
| `SELF_REFRESH_SUBSTEPS` | 5     | substeps between candidate searches (twice per 60 Hz frame)                                 |
| `SELF_MIN_MARGIN`       | 5 mm  | how far beyond the thickness a triangle is always a candidate                               |
| `SELF_MARGIN`           | 3 cm  | the most beyond the thickness the search looks (sets the grid's cell size)                  |
| `SELF_LOOKAHEAD`        | 1.5   | look-ahead, in multiples of how far two can close in before the next search                 |
| `SELF_CANDIDATES`       | 32    | candidate triangles kept per vertex                                                         |
| `SELF_PER_LANE`         | 8     | candidates each of 32 GPU threads keeps of its share, before merging                        |
| `SELF_MAX_CORRECTION`   | 1 cm  | largest self-collision correction of a vertex in one substep                                |
| `UNTANGLE_STEP`         | 1 mm  | how far a vertex of a crossing moves per substep (`src/sim/untangle.ts`)                    |
| `UNTANGLE_PATIENCE`     | 20    | substeps in a row in a crossing after which a vertex counts as stuck                        |
| `UNTANGLE_HOLD`         | 10    | substeps a stuck vertex keeps each push for, contacts off                                   |
| `UNTANGLE_PRESSED`      | 300   | substeps a vertex that lay on the floor counts as pressed: no untangling                    |
| `UNTANGLE_SLIDE`        | 0.3   | how strongly a stuck vertex slides its crossing down, next to the curvature                 |
| `UNTANGLE_SLIDE_TIME`   | 1.5 s | for how long after a grab is let go it does                                                 |
| `UNTANGLE_PRESSED_HOP`  | 30    | what being pressed loses from one layer (or edge) to the next, substeps                     |
| `SLEEP_AFTER`           | 0.5 s | how long a grab must keep still for the cloth near it to fall asleep (`src/sim/sleep.ts`) … |
| `SLEEP_STILL_REACH`     | 2 cm  | … within this distance                                                                      |
| `SLEEP_TANGLED`         | 4     | vertices near the hand that may still be in a crossing when it does …                       |
| `SLEEP_TANGLED_LATE`    | 40    | … and after `SLEEP_TANGLED_TIME` = 4 s, rising evenly                                       |
| `SLEEP_LATEST`          | 5 s   | after this long, it falls asleep however tangled                                            |
| `SLEEP_REACH`           | 30 cm | how far from the hand cloth sleeps: in full up to half, then fading out                     |
| `SLEEP_MOBILITY`        | 0.02  | the share of its way a vertex fully asleep goes each substep                                |
| `SLEEP_RAMP`            | 120   | substeps falling asleep takes                                                               |
| `SEAM_RINGS`            | 2     | crossings at rest this many edges apart or fewer count as a seam's, exempt                  |

Smaller substeps make stiff constraints converge better (less sag, stiffer bending on fine
meshes) at a proportional cost. Extra bending passes help bending alone, at the cost of the bending
passes (see [Bending](../guide/bending#the-limit-of-one-pass-per-substep)).

## Wind

`world.setWind({ velocity, gustiness })`, for the whole world:

| Field       | Unit | Default     | What it is                                                     |
| ----------- | ---- | ----------- | -------------------------------------------------------------- |
| `velocity`  | m/s  | `[0, 0, 0]` | mean air velocity; a light breeze is 2–3 m/s, a fresh one 8–10 |
| `gustiness` |      | 0           | 0 steady, 1 swinging between calm and twice the mean           |

Air density is fixed at 1.225 kg/m³ (`AIR_DENSITY`).

## Moving things

`world.updatePins(cloth, positions)` moves a cloth's pinned vertices: `[x, y, z]` per pin, in the
order of `pinned`, reached smoothly over the next `step` (see [Holding](../guide/holding)).

## Colliders

`world.addCollider(spec)` returns a handle for `updateCollider(handle, spec)` (move it; the substeps
blend from the old pose to the new one) and `removeCollider(handle)`. Up to 64 per world
(`MAX_COLLIDERS`).

| `kind`      | Fields                 | What it is                                      |
| ----------- | ---------------------- | ----------------------------------------------- |
| `'plane'`   | `point`, `normal` (m)  | endless plane; cloth stays on the normal's side |
| `'sphere'`  | `center`, `radius` (m) | a ball                                          |
| `'capsule'` | `a`, `b`, `radius` (m) | a rod with rounded ends (rail, arm, bar)        |

A capsule also takes an optional `spin`, default 0: how far it has turned about its own axis, radians,
right-handed from `a` to `b`. Only its change between updates counts, so keep it continuous past $2\pi$.

Every collider takes an optional `friction`, default 0.5 (`DEFAULT_COLLIDER_FRICTION`). Contact
friction is $\sqrt{\mu_\text{cloth}\,\mu_\text{collider}}$. See
[Collisions and friction](../guide/collisions).

## Grab

`world.grab(cloth, vertex, target)` holds one vertex at `target` (meters), `world.moveGrab(target)`
moves it, `world.release()` lets go. One grab per world. Resetting the cloth releases it.

`world.grab(cloth, vertex, target, { radius })` also holds a patch: the vertices within `radius`
(meters along the fabric at rest; default 0, the vertex alone) follow the hand where they sat
relative to the grabbed vertex.

| Constant          | Value  | What it is                                                                        |
| ----------------- | ------ | --------------------------------------------------------------------------------- |
| `GRAB_PATCH_MAX`  | 256    | most vertices a patch holds (the nearest)                                         |
| `GRAB_PATCH_TIME` | 0.5 ms | time constant of the pull at the grabbed vertex's side; slower towards the radius |
