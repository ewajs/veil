# Solver

The complete algorithm, as the code runs it. Every kernel exists twice with the same name: in
TypeScript (`src/cpu/kernels.ts`, the CPU reference) and in WGSL (`src/gpu/shaders/`). The browser
tests check that the two agree.

## A frame

`world.step(frameDt)`:

1. Clamp `frameDt` to `maxFrameDt` (default 1/30 s), so a stalled tab slows the cloth instead of
   making it jump.
2. Split it into $n = \lceil \text{frameDt} / \text{substepDt} \rceil$ equal substeps of
   $h = \text{frameDt}/n$ (`planSubsteps`; default `substepDt` 1/600 s).
3. Run each substep (below), then write the packed output positions and normals once.

## A substep

| #   | Kernel              | Threads            | Does                                                  |
| --- | ------------------- | ------------------ | ----------------------------------------------------- |
| 1   | `aero`              | one per triangle   | air force on the triangle (see [Wind](../guide/wind)) |
| 2   | `predict`           | one per vertex     | save `prev`; gather air forces; integrate; move       |
| 3   | `stretch` per color | one per triangle   | warp, weft and shear constraints, in that order       |
| 4   | `bend` per color    | one per inner edge | dihedral angle constraint                             |
| 5   | `velocities`        | one per vertex     | velocity from the displacement, with damping          |

### Predict

For a vertex with inverse mass $w > 0$, gathering a third of the force $\mathbf{F}_t$ of each of its
triangles $t$:

$$
\mathbf{x}_\text{prev} = \mathbf{x}, \qquad
\mathbf{v} \mathrel{+}= h\Big(\mathbf{g} + \frac{w}{3}\sum_t \mathbf{F}_t\Big), \qquad
\mathbf{x} \mathrel{+}= h\,\mathbf{v}
$$

Pinned vertices ($w = 0$) don't move.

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
Compliance $1/(B\,w)$ with $w = |\mathbf{e}|^2/(A_A + A_B)$.

### Velocities

$$
\mathbf{v} = \frac{\mathbf{x} - \mathbf{x}_\text{prev}}{h\,(1 + c\,h)}
$$

with the vertex's damping coefficient $c$ (its cloth's `damping`).

## Output

One thread per vertex writes packed `float32x3` positions and area-weighted unit normals (each
vertex gathering the unnormalized normals of its triangles through the vertex → triangle lists).

## Accuracy and limits

- **GPU against CPU.** Same data, same order within float32 rounding (the GPU may fuse
  multiply-adds and has its own `sin`): after 0.1 s of a hanging cloth they agree within 3 µm, after
  2 s within 10 µm, also in gusty wind (`e2e/agreement.e2e.ts`).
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
| `e2e/agreement.e2e.ts`                            | the GPU agrees with the CPU reference                          |
