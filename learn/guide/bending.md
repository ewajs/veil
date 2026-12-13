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

Measured on the explorer's 12 cm strip at Veil's default 600 substeps per second: with triangles
2 cm and 1 cm long, the droop agrees up to about $3\times10^{-5}$ N·m. Stiffer than that, the 1 cm
mesh droops more, and a 5 mm mesh hangs whatever the stiffness. More substeps help (ten times as
many brings a stiff strip much closer), but cost as much more.

For the fabrics Veil is aimed at first (satin, silk, chiffon, jersey: $10^{-7}$ to $10^{-5}$ N·m) at
garment resolutions (1–2 cm triangles), this limit is out of the way. It matters for stiff fabrics
on fine meshes. If those are needed, the fixes are known: more substeps or extra passes for bending
only, or bending constraints that span several triangles.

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

::: details Where this lives in the code

- `buildBendingStencils` (`src/model/bending.ts`) finds every inner edge, its two triangles, the
  rest angle and the weight. `bending.test.ts` rolls meshes into cylinders to check the weight.
- `dihedralAngle` (`src/sim/bend.ts`) computes the angle and its gradients; `solveBend`
  (`src/cpu/kernels.ts`) and `bend.wgsl` apply the constraint.
- `Material.bendCompliance` and `ClothSpec.restBending` in `src/types.ts`.

:::
