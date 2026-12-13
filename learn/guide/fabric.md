# 4. Woven fabric: warp, weft and bias

## Threads at right angles

A woven fabric is two sets of threads crossing at right angles. The **warp** runs along the length
of the bolt, held taut on the loom; the **weft** goes back and forth across it. Pull a woven fabric
along either set of threads and it hardly gives: you are pulling on the threads themselves. Pull it
along the diagonal, the **bias**, and it gives easily: the threads don't stretch, the little squares
between them lean over into diamonds. That leaning is called **shear**.

Dressmakers use it on purpose. A dress **cut on the bias** (its pieces laid at 45° to the warp)
hangs closer to the body and swings more, because gravity pulls along its stretchy direction. A
satin slip is the classic example.

So a fabric needs at least three stiffnesses: along the warp, along the weft, and against shear.
A simulator that only knows "how far apart are these two vertices" can't tell them apart.

## Measuring the weave on each triangle

Veil works per triangle. When you give it a cloth, you also say how its pattern was cut: **UV
coordinates**, a flat position on the pattern for each corner of each triangle, plus a **grain
angle** (0 means the warp runs along the pattern's vertical; 45° is a bias cut). From those, Veil
knows, for every triangle, which way its warp and weft threads ran in the uncut fabric.

Then, at every step, it asks three questions about each triangle:

- How much longer is the warp direction than at rest? (Should be 0: **warp** constraint.)
- How much longer is the weft direction? (**weft** constraint.)
- Are warp and weft still at right angles? (**shear** constraint.)

Each gets its own compliance, so warp and weft can be stiff and shear soft, like the real thing.
Without UVs Veil can't know the grain, and treats the fabric as the same in every direction.

<GrainExplorer />

## Why soft shear matters even without grain

A mesh of triangles is stiffer than the fabric it stands for: triangles can't change shape without
changing some edge's length, so a mesh where every edge is rigid can barely fold. That's called
**locking**, and it makes simulated cloth look like cardboard. Letting shear be soft gives the mesh
room to fold the way fabric does. (Jolt, one of the engines in the Cloth demo, showed exactly that
problem.)

## The precise version

This is Baraff and Witkin's 1998 model, written as XPBD constraints. For a triangle with corners
$\mathbf{x}_0, \mathbf{x}_1, \mathbf{x}_2$ and rest positions in the fabric's own 2D frame (warp
along one axis, weft along the other), the **deformation gradient** maps fabric directions to world
directions:

$$
\begin{bmatrix} \mathbf{w}_u & \mathbf{w}_v \end{bmatrix} =
\begin{bmatrix} \mathbf{x}_1 - \mathbf{x}_0 & \mathbf{x}_2 - \mathbf{x}_0 \end{bmatrix}
\begin{bmatrix} a & b \\ c & d \end{bmatrix}
$$

where the $2\times2$ matrix is the inverse of the rest edges in the fabric frame, computed once.
$\mathbf{w}_u$ is where a unit length of warp went; $\mathbf{w}_v$, a unit of weft. The three
constraints are

$$
C_\text{warp} = |\mathbf{w}_u| - 1, \qquad
C_\text{weft} = |\mathbf{w}_v| - 1, \qquad
C_\text{shear} = \mathbf{w}_u \cdot \mathbf{w}_v
$$

each with compliance (the inverse of stiffness in N/m) divided by the triangle's rest area $A$,
so the fabric is equally stiff whatever the mesh's resolution: a constraint's energy
$\frac{1}{2}C^2/\alpha$ then sums to $\frac{1}{2}k\int C^2\,dA$ over the cloth.

::: details Where this lives in the code

- `buildStretchRest` (`src/model/stretch.ts`) finds each triangle's fabric frame from the UVs and
  grain angle, and inverts its rest edges.
- `stretchConstraint` (`src/sim/stretch.ts`) evaluates one constraint and its gradient;
  `solveStretch` (`src/cpu/kernels.ts`) and `stretch.wgsl` apply warp, weft and shear in turn.
- `Material.warpCompliance`, `weftCompliance`, `shearCompliance` and `grainAngle` in
  `src/types.ts`; see [Parameters](../reference/parameters).

:::
