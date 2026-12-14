# 5. Bending

## What makes satin look like satin

Two fabrics can weigh the same and stretch the same and still look nothing alike: satin pools in
soft, small folds; denim makes a few big stiff ones. The difference is **bending stiffness**: how
hard the fabric resists being folded. It's tiny compared to stretching (you can fold any fabric with
a fingertip), but it decides the size and shape of every fold you see.

## A hinge on every edge

In a mesh, folding happens at the edges between triangles: two triangles sharing an edge are like
the two leaves of a door hinge. The angle between them, the **dihedral angle**, is 0 when they lie
flat and grows as the fabric folds along that edge.

Veil puts a constraint on every inner edge that pulls its hinge back towards a **rest angle**, with
a compliance that comes from the fabric's bending stiffness. By default the rest angle is 0: the
fabric wants to lie flat, as real fabric does. (If you give Veil a shirt modeled with its sleeves
already curved, it should not try to keep them curved: Jolt does, and its garments "remember"
their cut shape.) For meshes that really should keep a shape, a cloth can ask for the rest mesh's
own angles instead (`restBending: 'mesh'`).

## The same fabric at every resolution

A finer mesh has more hinges, each folding a smaller angle. For the fabric to feel the same, each
hinge's stiffness has to be scaled to the piece of fabric it stands for. Veil uses the weight from
**Discrete Shells** (Grinspun et al. 2003): a hinge counts more when its edge is long and its two
triangles are small. With that weight, the total bending energy of a mesh matches the energy of a
smooth sheet of fabric bent the same way, whatever the mesh. The unit tests check it by rolling
meshes of different resolutions into cylinders.

So the bending stiffness is a physical number, in newton-meters, as fabric labs report it: about
$10^{-6}$ N·m for satin, $10^{-5}$ for cotton shirting, $10^{-4}$ for denim. A handy way to read it
is the fabric's **bending length**, $\sqrt[3]{B/(\rho g)}$: roughly how far a strip can stick out
over a table edge before it gives in and hangs. For satin it's under a centimeter, for denim several.

<BendingExplorer />

## The limit of one pass per substep

The explorer shows a real limitation. Bending a strip that sticks out means passing a turning force
(a moment) from the tip all the way back to the clamp, hinge by hinge. Each substep, Veil solves
every constraint once, so on a fine mesh, with many hinges in a row, that moment takes many
substeps to get through, and meanwhile gravity keeps pulling. Below a certain size, the mesh simply
can't be as stiff as asked.

Measured on the explorer's 12 cm strip at Veil's default 600 substeps per second, with a cotton's
140 g/m²: with triangles 2 cm and 1 cm long, the droop agrees within a few millimeters up to about
$10^{-4}$ N·m. At $3\times10^{-4}$ the 1 cm mesh comes out 2 cm softer, and a 4 mm mesh hangs
whatever the stiffness.

Why it gets worse so fast: with nearly rigid hinges, each pass removes only about $1/N^2$ of the
error along a row of $N$ hinges, while gravity adds the same amount every substep. So the error
left over grows with the square of the number of hinges, and stops depending on the stiffness at
all, which is why asking for stiffer changes nothing past a point.

**Extra bending passes** (`bendIterations` in the world's options) are the fix Veil offers: each
substep runs the bending constraints that many times instead of once, at the cost of the bending
passes only. On the 1 cm mesh at $10^{-3}$ N·m, four passes bring the droop from 8.5 cm to 6.0 cm,
most of the way to the 2.7 cm the coarser mesh converges to. Because the error grows with $N^2$,
halving the triangle size needs about four times the passes, so this is for stiff parts and fine
meshes, not a free lunch.

For garment fabrics (satin, silk, chiffon, jersey, cotton shirting: $10^{-7}$ to about
$5\times10^{-5}$ N·m) at garment resolutions (1–3 cm triangles), one pass is enough. Their bending
length is a few centimeters, as long as a triangle or two, so few hinges have to carry each moment.
A hanging garment is held mostly by its own weight pulling it straight, so even ten times stiffer
bending changes its shape only at the folds.

## The other limit: folds finer than a triangle

The opposite problem shows on soft fabrics on coarse meshes. The bending length also sets the size
of the folds: a fabric pushed together buckles into folds a few bending lengths across. Satin's
bending length is about a centimeter, so it wants folds a few centimeters wide. A mesh can only
bend at its edges, though, so a fold has to be at least a couple of triangles wide. When the
fabric asks for narrower folds than that, the mesh draws each one as a sharp crease, a single row
of hinges folded hard, and the fabric looks like crumpled paper instead of satin.

It shows wherever fabric is pushed together: under a hand that grabs and drags it, where a hem
lands on the floor, in a gathered waist. It barely shows on fabric hanging still, since gravity
keeps that taut.

The rule of thumb: **the bending length should be at least about one edge long**, that is
$B \gtrsim \rho\, g\, h^3$ for edge length $h$. Measured on Cloth's satin slip (2.5 cm edges,
90 g/m²), grabbed and dragged 29 cm in 170 ms: at satin's $10^{-6}$ N·m (bending length 1.0 cm) the
fabric under the hand crumples into creases one triangle wide, whatever the size and softness of
the hand. At $10^{-5}$ N·m (2.25 cm, about one edge) it makes a few clean folds running from the
hand. So there are two ways out:

- **A finer mesh**, if the fabric must be that soft: about 1 cm edges for satin, at about six
  times the vertices.
- **Stiffer bending on the coarse mesh**, up to about $\rho g h^3$ (1.4·10⁻⁵ N·m for 90 g/m² and
  2.5 cm). The fabric doesn't get stiffer than the mesh lets it look anyway: those creases were
  never satin's real folds.

Veil doesn't raise the bending on its own: the material says what the fabric is, and the mesh is
the caller's choice. The check is one line for whoever picks both.

## Stiffer parts: collars, cuffs and hoods

A shirt is not one fabric. Its collar and cuffs are interfaced, a hood's shell holds its shape, and
these parts are also sewn into a curve rather than lying flat. Two options of `addCloth` describe
that:

- **`bendScale`**, a multiplier per vertex on the material's bending stiffness: 8 on the collar's
  vertices makes it 8 times stiffer to bend there, 1 leaves the rest as it was. Each hinge takes
  the mean of the two ends of its edge, so the stiffness changes over one row of triangles at the
  border.
- **`restBending` as a mask**, one byte per vertex: the marked parts keep the rest mesh's shape,
  the sewn curve, while the rest bends back towards flat. A hinge keeps its rest angle when both
  ends of its edge are marked.

Together, a collar keeps its roll and stands up, and the body of the shirt still drapes as cut flat.

## The precise version

For the hinge on edge $\mathbf{x}_0\mathbf{x}_1$, with far corners $\mathbf{x}_2$ (triangle A) and
$\mathbf{x}_3$ (triangle B), the dihedral angle is measured from the two triangles' normals
$\mathbf{n}_A, \mathbf{n}_B$ and the unit edge $\hat{\mathbf{e}}$:

$$
\theta = \operatorname{atan2}\big((\mathbf{n}_A \times \mathbf{n}_B)\cdot\hat{\mathbf{e}},\;
\mathbf{n}_A\cdot\mathbf{n}_B\big),
\qquad C = \theta - \theta_0
$$

The gradients with respect to the four vertices are Bridson et al.'s (2003), which stay well behaved
as the triangles fold flat or become thin. The compliance is $1/(B\,w)$, with bending stiffness $B$
and hinge weight

$$
w = \frac{|\mathbf{e}|^2}{A_A + A_B}
$$

so the constraint energy $\frac{1}{2}B\sum w\,\theta^2$ approximates the plate's
$\frac{1}{2}B\int\kappa^2\,dA$. (Discrete Shells write the weight with a factor 3 and absorb it in
their stiffness; Veil drops it so $B$ is the plate's own value.) On a regular grid the weight is
exact for folds along the grid lines and about 1.5 times too stiff along the diagonals; on
irregular meshes it evens out.

With `bendScale` $s$ at the edge's two ends, the hinge's compliance is $1/(B\,w\,\bar s)$ with
$\bar s$ their mean. With $k$ bending passes per substep, each hinge keeps its multiplier
$\lambda$ across the passes (reset to 0 on the first), and each pass applies

$$
\Delta\lambda = \frac{-C - \tilde\alpha\,\lambda - \gamma\,\nabla C\cdot(\mathbf{x} -
\mathbf{x}_\text{prev})}{(1 + \gamma)\sum_i w_i|\nabla_i C|^2 + \tilde\alpha},
\qquad \lambda \mathrel{+}= \Delta\lambda
$$

which is XPBD's update for several iterations (Macklin et al. 2016); with one pass $\lambda$ is 0
and it is the update of chapter 3.

::: details Where this lives in the code

- `buildBendingStencils` (`src/model/bending.ts`) finds every inner edge, its two triangles, the
  rest angle and the weight. `bending.test.ts` rolls meshes into cylinders to check the weight.
- `dihedralAngle` (`src/sim/bend.ts`) computes the angle and its gradients; `solveBend`
  (`src/cpu/kernels.ts`) and `bend.wgsl` apply the constraint.
- `Material.bendCompliance`, `ClothSpec.restBending`, `ClothSpec.bendScale` and
  `WorldOptions.bendIterations` in `src/types.ts`; each hinge's λ lives in `bendLambda` on the GPU.
- `test/regions.test.ts`: the multiplier, the mask and the extra passes.

:::
