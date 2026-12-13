# 11. Self-collision

## The cloth is its own obstacle

Colliders (chapter 9) are shapes we know in advance: a floor, a ball, a rail. Most of what a
garment touches, though, is itself. A skirt's front lies against its back, a fold rests on the layer
under it, a sleeve brushes the body of the shirt, a slip sits on a dress. Without anything to stop
them, two layers of the simulated cloth pass through each other as if they were smoke, and you see
the back of a shirt poking through its front.

**Self-collision** keeps every point of the cloth at a small distance, its **thickness**, from
every triangle of the cloth that isn't its own. The same goes between two cloths of a world: a
cloth meeting another is, to the solver, one more layer.

Two questions have to be answered every frame, for thousands of points and triangles that all move:

1. **Which pairs are close?** Testing every point against every triangle would be millions of
   tests. We need only the few triangles near each point.
2. **What to do about a close pair?** Push the point out, to the side it belongs on, and let
   friction act.

## Finding the near pairs

Imagine space divided into cubes, a few centimeters on a side. Put each triangle in the cube that
holds its center. A point can only touch triangles in its own cube or the 26 around it, as long as
the cubes are at least as big as the distance we care about plus the size of a triangle. So each
point looks at a few dozen triangles instead of all of them.

There are far too many cubes in space to keep a list for each, so cubes are **hashed**: a formula
turns a cube's three coordinates into a bucket number in a table about twice as long as the
triangle count. Two cubes far apart can share a bucket now and then. That only adds a few triangles
to look at, and the distance test throws them out.

On the GPU, thousands of threads can't safely add to the same list at once without atomic
operations, which Veil avoids (WebKit's Metal backend miscompiles them). So instead of filling
lists, Veil **sorts**: every triangle writes the pair (bucket, triangle), all the pairs are sorted
by bucket, and each bucket's triangles end up side by side. One more pass marks where each bucket
starts. The sort is a bitonic sort, which suits the GPU because every step compares fixed pairs of
elements, all in parallel.

Each point then keeps as **candidates** the triangles close enough that it could reach them before
the next search: its thickness, plus half a centimeter, plus how far the two can close in on each
other at their current speeds. Points and triangles that move together (the two sides of a calm
fold, or a whole cloth swinging) stay out of each other's lists; layers rushing together look
farther ahead. The search runs twice per frame, and the points check their candidates in every
substep.

## Which side?

A point near a triangle is on one side of it or the other, and it must stay there. Veil looks at
where the point was **at the start of the substep**: that is the side it belongs on. If during the
substep it has gone through, it is pushed back to that side, not out of the far side. This is what
stops layers from tunneling into each other in one bad step.

Then the push depends on where the point is next to the triangle:

- **Over the triangle**: pushed along the triangle's normal until it is a thickness away.
- **Beside one of its edges or corners**: pushed straight away from the nearest point of the edge
  or corner. The neighboring triangle across that edge handles the rest.
- **Beside an edge with no neighbor** (a hem, an opening): the triangle counts as reaching a
  thickness past it, so a point can't slip around the hem's edge and drag its own edges through.

## Sharing the push

A point and a triangle both move, so the push is shared: the point moves its share, in proportion
to its inverse mass against the triangle's corners' (half, for equal masses). The triangle's own
corners take the other half when they meet the point's layer from their side, which they do
whenever two layers lie against each other.

Friction works as against colliders: the sliding between the point and the spot of the triangle it
touches, over the substep, is removed up to the friction coefficient times the push. Layers of silk
slide over each other; cotton holds.

<LayersExplorer />

## What it doesn't catch

- **An edge slipping between two points.** Self-collision tests points against triangles. Two
  edges can cross like the arms of an X with no point near a triangle. Between smooth layers that
  can't last, because a point soon dips under the other layer and is pushed back. At a hem it
  shows as a brief poke of a millimeter, gone in a substep or two. The explorer counts them.
- **Folds tighter than a triangle.** A crease sharper than the mesh can draw has its two sides
  closer than a triangle apart. The mesh can't tell such a fold from a flat patch, and it can
  cross. A finer mesh resolves tighter folds.
  A free skirt whose inside is sheltered from the wind (see [Wind](./wind)) shows it in strong
  gusts: nothing holds its front out, so the front crumples onto the back and its hem folds
  under, with dozens of crossing edges at 3 m/s. In a breeze, or around a body, it doesn't.
- **Very fast layers.** The search looks ahead at most 3 cm between searches: layers closing faster
  than about 3.5 m/s can be missed.

It costs about 1 ms per frame for a 1,400-vertex skirt on an M1 Pro. A cloth that never folds onto
itself, like a flag, can skip it with `selfCollision: false` in `addCloth`.

## The precise version

### The contact

Let $\mathbf{x}$ be a point with inverse mass $w$, and $\mathbf{x}_\text{prev}$ where it was at
the start of the substep. Take a candidate triangle with corners $\mathbf{a}, \mathbf{b},
\mathbf{c}$ (inverse masses $w_a, w_b, w_c$), unit normal $\mathbf{n}$, and $\mathbf{q} =
\beta_a \mathbf{a} + \beta_b \mathbf{b} + \beta_c \mathbf{c}$ its point nearest to $\mathbf{x}$
(barycentric weights $\beta$; Ericson 2005, 5.1.5). The same weights on the corners' positions at
the start of the substep give $\mathbf{q}_\text{prev}$, and the normal there
$\mathbf{n}_\text{prev}$. The side is

$$
\sigma = \operatorname{sign}\big((\mathbf{x}_\text{prev} - \mathbf{q}_\text{prev}) \cdot
\mathbf{n}_\text{prev}\big)
$$

and with $\mathbf{r} = \mathbf{x} - \mathbf{q}$, the distance on that side is $s = \sigma\,
\mathbf{r}\cdot\mathbf{n}$ (negative if the point went through), and its distance across the
normal is $\ell = |\mathbf{r} - (\mathbf{r}\cdot\mathbf{n})\,\mathbf{n}|$. With thickness $h$:

- if $\mathbf{q}$ is inside the triangle (all $\beta > 10^{-4}$), or $s < 0$, or $\mathbf{q}$ is on
  a boundary edge: if $\ell \le h$ and $s < h$, push $\delta = h - s$ along $\mathbf{d} =
  \sigma\,\mathbf{n}$;
- otherwise (beside an inner edge or a corner, on its side): if $|\mathbf{r}| < h$, push $\delta =
  h - |\mathbf{r}|$ along $\mathbf{d} = \mathbf{r} / |\mathbf{r}|$.

The point moves its share of the push,

$$
\Delta\mathbf{x} = \frac{w}{w + \bar w}\,\delta\,\mathbf{d}, \qquad \bar w = \frac{w_a + w_b +
w_c}{3},
$$

then friction: with $\mathbf{m} = (\mathbf{x} + \Delta\mathbf{x} - \mathbf{x}_\text{prev}) -
(\mathbf{q} - \mathbf{q}_\text{prev})$ the relative motion and $\mathbf{t} = \mathbf{m} -
(\mathbf{m}\cdot\mathbf{d})\,\mathbf{d}$ its sliding part,

$$
\Delta\mathbf{x} \leftarrow \Delta\mathbf{x} - \frac{w}{w + \bar w}\min\!\left(1,
\frac{\mu\,\delta}{|\mathbf{t}|}\right)\mathbf{t}.
$$

The corrections of all the triangles the point touches are averaged, capped at 1 cm, and stored.
After every point has computed its correction from the same positions, the per-vertex pass (with
the long-range attachments and the colliders, which come after) adds it. Each thread writes only its
own point, so nothing needs atomics or coloring, and the result doesn't depend on thread order.
This is the point–triangle constraint of position-based dynamics (Müller et al. 2007) with
Bridson, Fedkiw and Anderson's (2002) idea of keeping a thickness and deciding the side from the
start of the step.

Pairs that touch at rest are skipped: a point's own triangles, and triangles of its own cloth nearer
than $h$ at rest (a pleat sewn shut).

### The search

Every 5 substeps (twice per 60 Hz frame), with $h_\text{max}$ the largest thickness and $R$ the
largest distance from a triangle's center to its corners at rest:

1. **Keys.** Grid cells have side $L = h_\text{max} + 3\text{ cm} + 1.25\,R$. Triangle $t$ with
   center $\mathbf{c}$ goes to cell $(i, j, k) = \lfloor \mathbf{c} / L \rfloor$ and bucket
   $(73856093\,i \oplus 19349663\,j \oplus 83492791\,k) \bmod H$ in 32-bit arithmetic, with $H$ a
   power of two at least twice the triangle count (Teschner et al. 2003).
2. **Sort.** The (bucket, triangle) pairs, padded to a power of two, are sorted by a bitonic sort
   (Batcher 1968): blocks of 512 in workgroup memory, then the larger strides across workgroups.
3. **Cells.** Each pair whose bucket differs from the previous pair's marks its bucket's start.
4. **Candidates.** Each point scans the 27 cells around it (32 GPU threads per point, one per
   cell). A triangle at distance $d$ is a candidate if

   $$
   d \le \min\!\big(h_\text{max} + 3\text{ cm},\; h + 0.5\text{ cm} + 1.5\,v\,\tau\big)
   $$

   with $v$ the fastest of the triangle's corners relative to the point and $\tau$ the time until
   the next search. Each cell keeps its 8 nearest and the point its 32 nearest (ties to the lower
   triangle), listed by triangle, so the list is the same whatever the order of the scan.

::: details Where this lives in the code

- `src/sim/selfCollision.ts`: the grid (`buildSelfGrid`), the search (`findSelfCandidates`) and the
  contact (`selfCollisionDeltas`), on the CPU.
- `selfKeys.wgsl`, `selfSortLocal.wgsl`, `selfSort.wgsl`, `selfCells.wgsl`, `selfCandidates.wgsl`
  and `selfCollide.wgsl`: the same on the GPU; `collide.wgsl` adds the correction.
- `ClothSpec.selfCollision` in `src/types.ts`; `selfCloth`, `triangleBoundary` and `selfGrid` in
  `src/model/layout.ts`.
- The tests: `test/selfCollision.test.ts` (the closest point, the search, sheets stacking, a skirt in
  a breeze) and the skirt agreement tests in `e2e/agreement.e2e.ts`.

:::
