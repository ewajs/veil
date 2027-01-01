# Solver

The complete algorithm, as the code runs it. Every kernel exists twice with the same name: in
TypeScript (`src/cpu/kernels.ts`, the CPU reference) and in WGSL (`src/gpu/shaders/`). The browser
tests check that the two agree.

## A frame

`world.step(frameDt)`:

1. Clamp `frameDt` to `maxFrameDt` (default 1/30 s), so a stalled tab slows the cloth instead of
   making it jump.
2. Split it into $n = \lceil \text{frameDt} / \text{substepDt} \rceil$ equal substeps of
   $h = \text{frameDt}/n$ (`planSubsteps`; default `substepDt` 1/600 s). On the GPU, when $n$
   substeps would take over 60 % of the frame by the GPU's own clock (or, on a device without
   `timestamp-query`, by when the queue reports the work done), $n$ drops to what fits, never
   below a 60 Hz frame's 10, and the cloth moves a little slower than real time (`affordableSubsteps`): a
   slow frame would otherwise ask for more substeps and make the next one slower still. The substeps
   stay as short as ever: longer ones let the layers of a heap through each other.
3. Run each substep (below), then write the packed output positions and normals once. Before
   substeps 0, 5, 10, … the self-collision candidates are found again (see
   [Self-collision](#self-collision)), when any cloth of the world self-collides.

## A substep

| #   | Kernel              | Threads              | Does                                                                                                  |
| --- | ------------------- | -------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | `aero`              | one per triangle     | air force on the triangle, scaled by `innerWind` from behind (see [Wind](../guide/wind))              |
| 2   | `predict`           | one per vertex       | save `prev`; gather air forces; integrate; move                                                       |
| 3   | `stretch` per color | one per triangle     | warp, weft and shear constraints, in that order                                                       |
| 4   | `bend` per color    | one per inner edge   | dihedral angle constraint (`bendIterations` times)                                                    |
| 5   | `untangle`          | one per vertex       | a vertex of a crossing (edge through triangle): push to shorten the contour, mark it (not if pressed) |
| 6   | `selfCollide`       | one per vertex       | unmarked vertices: push it and its candidate triangles apart                                          |
| 7   | `grabPatch`         | one per patch vertex | while a soft grab holds a patch: pull each towards the hand (see [Holding](../guide/holding))         |
| 8   | `collide`           | one per vertex       | self-collision pushes, long-range attachment (held vertices give way in proportion),                  |
|     |                     |                      | sleep near a still hand, then colliders with friction, and whether the vertex is pressed              |
| 9   | `velocities`        | one per vertex       | velocity from the displacement, with damping; one thread counts the substeps of sleep                 |

### Predict

For a vertex with inverse mass $w > 0$, gathering a third of the force $\mathbf{F}_t$ of each of its
triangles $t$:

$$
\mathbf{x}_\text{prev} = \mathbf{x}, \qquad
\mathbf{v} \mathrel{+}= h\Big(\mathbf{g} + \frac{w}{3}\sum_t \mathbf{F}_t\Big), \qquad
\mathbf{x} \mathrel{+}= h\,\mathbf{v}
$$

Pinned vertices ($w = 0$) don't move, except those given a new place with `updatePins`, which the
`movePins` pass blends across the frame the same way as the grab below. The grabbed vertex (inverse mass set to 0 while held) is put
at its target blended across the frame: $\mathbf{g}_0 + f(\mathbf{g}_1 - \mathbf{g}_0)$ at the
substep's end fraction $f$ (see [Holding and grabbing](../guide/holding)).

### Projection

Every constraint $C$ over vertices $i$ with gradients $\nabla_i C$, compliance $\alpha$ and damping
time $\beta$ applies, with $\tilde\alpha = \alpha/h^2$ and $\gamma = \beta/h$:

$$
\Delta\lambda = \frac{-C - \gamma \sum_i \nabla_i C\cdot(\mathbf{x}_i - \mathbf{x}_{\text{prev},i})}
{(1+\gamma)\sum_i w_i|\nabla_i C|^2 + \tilde\alpha},
\qquad
\mathbf{x}_i \mathrel{+}= w_i\,\nabla_i C\,\Delta\lambda
$$

(XPBD, Macklin et al. 2016, with one iteration per substep so $\lambda$ starts at zero; damping is
their stiffness-proportional form.) A constraint whose denominator is zero (all its vertices pinned)
is skipped.

### Stretch

Per triangle with corners $\mathbf{x}_0,\mathbf{x}_1,\mathbf{x}_2$, edges
$\mathbf{e}_1 = \mathbf{x}_1-\mathbf{x}_0$, $\mathbf{e}_2 = \mathbf{x}_2-\mathbf{x}_0$, and the
inverse rest matrix $\begin{bmatrix} a & b\\ c & d\end{bmatrix}$ (rest edges expressed in the warp/weft
frame, inverted, computed once by `buildStretchRest`):

$$
\mathbf{w}_u = a\,\mathbf{e}_1 + c\,\mathbf{e}_2, \qquad \mathbf{w}_v = b\,\mathbf{e}_1 + d\,\mathbf{e}_2
$$

| Constraint | $C$                             | Gradient w.r.t. $\mathbf{x}_1$, $\mathbf{x}_2$ ($\mathbf{x}_0$: minus their sum) |
| ---------- | ------------------------------- | -------------------------------------------------------------------------------- |
| warp       | $\lvert\mathbf{w}_u\rvert - 1$  | $a\,\hat{\mathbf{w}}_u$, $c\,\hat{\mathbf{w}}_u$                                 |
| weft       | $\lvert\mathbf{w}_v\rvert - 1$  | $b\,\hat{\mathbf{w}}_v$, $d\,\hat{\mathbf{w}}_v$                                 |
| shear      | $\mathbf{w}_u\cdot\mathbf{w}_v$ | $a\,\mathbf{w}_v + b\,\mathbf{w}_u$, $c\,\mathbf{w}_v + d\,\mathbf{w}_u$         |

Compliances are the material's divided by the triangle's rest area. The three are projected one
after the other by the same thread (they share the triangle's vertices).

**The fabric frame.** From per-corner UVs, the warp is the direction $\partial\mathbf{x}/\partial v$
on the rest triangle (UV $v$ runs up the pattern), projected into the triangle's plane; the weft is
perpendicular to it in the plane, on the side of $+u$. Both are rotated by `grainAngle` towards $+u$.
Without UVs (or with degenerate ones) the first edge is the warp.

### Bend

Per inner edge $\mathbf{x}_0\mathbf{x}_1$ with far corners $\mathbf{x}_2$ (triangle A, which runs
$\mathbf{x}_0\to\mathbf{x}_1$) and $\mathbf{x}_3$ (triangle B):
$\theta = \operatorname{atan2}((\mathbf{n}_A\times\mathbf{n}_B)\cdot\hat{\mathbf{e}},
\mathbf{n}_A\cdot\mathbf{n}_B)$ and $C = \theta - \theta_0$, with Bridson et al.'s (2003) gradients
(`dihedralAngle` in `src/sim/bend.ts`; checked against finite differences in `bend.test.ts`).
Compliance $1/(B\,w\,\bar s)$ with $w = |\mathbf{e}|^2/(A_A + A_B)$ and $\bar s$ the mean
`bendScale` of the edge's ends. With `bendIterations` $k > 1$ the colors run $k$ times per substep and
each hinge accumulates its multiplier $\lambda$ (zeroed on the first pass) as in XPBD's iterated form:
the numerator gains $-\tilde\alpha\lambda$.

### Self-collision

Every vertex of a self-colliding cloth keeps its cloth's thickness $h$ from every candidate
triangle (any cloth's that self-collides, not its own): it is pushed to the side it was on at the
start of the substep and the triangle's corners the other way, with Coulomb friction, shared by
inverse mass so the center of mass stays put. Each contact is divided by the largest number of
contacts any of its four vertices is in; overlap from before the substep is undone without adding
velocity beyond 0.2 m/s. The pushes are summed atomically into `selfPush`. The search, every 5 substeps: hash the triangles by center into cells of side
$h_\text{max} + 3\text{ cm} + 1.25R$, bitonic-sort the (bucket, triangle) pairs, mark each bucket's
start and end, then keep each vertex's 32 nearest triangles within its thickness plus
0.5 cm plus 1.5 times how far the two can close in before the next search. The formulas are in
[Self-collision](../guide/self-collision#the-precise-version).

Before the contacts, **untangling** (on unless `untangle: false`): every vertex that is an end of an
edge passing through one of its candidate triangles, or a corner of one of its own triangles that a
candidate's edge passes through, moves 1 mm along the summed directions that shorten the contour
where the two surfaces cut (a simplified intersection contour minimization, Volino &
Magnenat-Thalmann 2006), and skips the contacts that substep, which would hold it on the side it
went to. A vertex in a crossing for more than 20 substeps in a row keeps each move, contacts off, for
10 substeps, so it ends clear of the other layer; for 1.5 s after a grab is let go, it also leans downwards
where the contour is nearly straight and gives no direction. It rests where the cloth is **pressed**: vertices
lying on a plane that faces up (for 300 substeps after) and the layers near them, 30 substeps
less from each to the next. Crossings the rest shape already has within two edges of their triangle (at seams where
pieces meet) are left alone. See [Self-collision](../guide/self-collision#untangling).

### Collide

One thread per vertex, each writing only itself:

0. **Self-collision**: add the vertex's untangling move (`selfDelta`) and its contacts' summed push
   (`selfPush`), at most 1 cm (zero without self-collision).
1. **Long-range attachment** (Kim et al. 2012): if the vertex is farther from its anchor
   $\mathbf{x}_a$ (its nearest pin along the mesh, found at load by multi-source Dijkstra) than
   $L = d(1+s)$, with $d$ the rest path length and $s$ the slack, move it to distance $L$ along
   $\mathbf{x} - \mathbf{x}_a$.
2. **Sleep**: within 30 cm of a grab, once it, the colliders and the pins have kept still and few vertices
   there are in a crossing, a vertex goes only a share of its way from the substep's start, 2% near the hand. See
   [Self-collision](../guide/self-collision#cloth-asleep-in-the-hand).
3. **Colliders** (planes, spheres, capsules), each in turn: with signed distance $d$ and normal
   $\mathbf{n}$ at the nearest surface point, push $\delta = t - d$ out if positive ($t$ the cloth's
   thickness); then remove the slide $\mathbf{s}$ (motion over the substep relative to the surface's,
   tangential part) by $\min(1, \mu\delta/|\mathbf{s}|)$ with
   $\mu = \sqrt{\mu_\text{cloth}\mu_\text{collider}}$ (Macklin et al. 2014). Collider poses are
   blended linearly across the frame; a capsule's surface moves with its axis, turns with it, and
   spins about it by its `spin`. See [Collisions and friction](../guide/collisions).

### Velocities

$$
\mathbf{v} = \frac{\mathbf{x} - \mathbf{x}_\text{prev}}{h\,(1 + c\,h)}
$$

with the vertex's damping coefficient $c$ (its cloth's `damping`). Every vertex gets one, pinned or
not, so a vertex let go after a grab flies on with its hand's velocity.

## Output

One thread per vertex writes packed `float32x3` positions and area-weighted unit normals (each
vertex gathering the unnormalized normals of its triangles through the vertex → triangle lists).

## Accuracy and limits

- **GPU against CPU.** Same data, same order within float32 rounding (the GPU may fuse
  multiply-adds and has its own `sin`): after 0.1 s of a hanging cloth they agree within 3 µm, after
  2 s within 10 µm, also in gusty wind (`e2e/agreement.e2e.ts`). Through contact (a cloth landing
  on a ball, a towel dragged over a rail) the mean distance stays under 0.1 mm, but the odd vertex
  differs by millimeters: contact is a branch (in or out, stick or slide), and rounding can send a
  vertex down the other one. A skirt in a breeze agrees to 0.08 mm mean after 0.25 s through
  self-contact; over a second it diverges like any chaotic motion, and both pass through themselves
  about as little (0 to 40 crossing edges against about 500 without self-collision). A patch
  pulled through another sheet comes apart on both, and they end within 1.1 mm.
- **Self-collision.** Points against triangles: two edges can cross with no point near a triangle,
  folds tighter than a triangle can cross, and layers closing faster than about 3.5 m/s can be
  missed. Untangling undoes such crossings at 0.6 m/s while the layers are within a few centimeters
  of each other (on each other's candidate lists), but not inside a heap on the floor; deeper ones (a sleeve meshed through the body)
  stay.
- **Convergence.** With one iteration per substep, constraints stiffer than a single pass can
  reach come out softer. The hem of a 1 m cloth hanging from its top edge sags 2.8 cm at 300
  substeps/s, 0.8 cm at 600 and 0.2 cm at 1200 (true value: under 1 mm). Very stiff bending on fine
  meshes is softer than asked (see [Bending](../guide/bending)).
- **Energy.** Never grows: tested on a cloth swinging from two corners (`test/physics.test.ts`).

## Tests that pin the physics down

| Test                                              | Checks                                                         |
| ------------------------------------------------- | -------------------------------------------------------------- |
| `src/sim/stretch.test.ts`, `src/sim/bend.test.ts` | constraints are zero at rest; gradients by finite differences  |
| `src/model/bending.test.ts`                       | hinge energy equals plate energy, at every resolution          |
| `test/physics.test.ts`                            | settling, stretch, convergence, energy, bias, rest angle, wind |
| `src/model/attachments.test.ts`                   | nearest pin and distance along the mesh                        |
| `test/collisions.test.ts`                         | floor, ball, rail, slope friction, moving surfaces, LRA, grab  |
| `e2e/agreement.e2e.ts`                            | the GPU agrees with the CPU reference                          |
