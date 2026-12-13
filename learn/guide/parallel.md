# 8. Solving in parallel on the GPU

## Thousands of small workers

A graphics card is a crowd of thousands of small, simple workers that all run the same short
program, each on its own item. Give it 10,000 vertices and it moves all of them at once. Steps that
treat each vertex or each triangle on its own (predicting, adding wind forces, updating velocities)
fit it perfectly: one worker per item.

Constraints don't fit so easily. Two neighboring triangles share vertices, and if two workers fix
them at the same moment, both read a shared vertex, both compute a correction, and one write
overwrites the other. The result depends on timing, changes from run to run, and can be badly
wrong. The usual escape is "atomic" operations that let workers take turns on a memory location,
but Veil avoids them altogether: WebKit (Safari, every browser on iPhone) has compiled one of them
wrongly, which is what kept another engine, NeDO, off iPhones in the Cloth demo.

## Coloring

The trick is to sort the constraints into groups in which **no two share a vertex**, like coloring
a map so that neighboring countries never have the same color. Within a color, every constraint can
be solved at once with no conflicts. The colors then run one after another, each seeing the
previous one's corrections.

That gives exactly the same result as solving the constraints one by one in that order (Gauss–Seidel,
from chapter 3), so the GPU and Veil's CPU reference compute the same thing and can be checked
against each other. Veil colors each cloth once, when it's added, with a simple greedy method: each
constraint takes the lowest color its vertices aren't already using. Pinned vertices don't count,
since nothing ever writes them.

<ColoringExplorer />

## Counting dispatches, not arithmetic

Each color is one **dispatch**: one command telling the GPU "run this program on these items".
A dispatch has a fixed cost, a few microseconds, however few items it has. At cloth sizes (a few
thousand vertices) the arithmetic is cheap and the number of dispatches sets the cost. A frame at
60 Hz runs ten substeps, each with a dispatch for the wind forces, the prediction, every stretch
color, every bending color and the velocities: about 290 dispatches.

The alternative is a **Jacobi** solver: every constraint computes its correction from the same old
positions, and each vertex averages the corrections from its constraints. That needs no colors, so
one or two dispatches per substep, but more work per dispatch, and it converges more slowly
(corrections from neighbors don't build on each other within a pass). Before choosing, Veil
measured how much fewer dispatches could save at most, by running the same work with one dispatch
per constraint kind (wrong results, real timing):

| Cloth     | Vertices | Dispatches per frame | GPU time, colored | One dispatch per kind |
| --------- | -------: | -------------------: | ----------------: | --------------------: |
| 20 × 20   |      441 |                  281 |           1.23 ms |               0.25 ms |
| 40 × 40   |    1,681 |                  291 |           1.33 ms |               0.28 ms |
| 80 × 80   |    6,561 |                  291 |           1.53 ms |               0.46 ms |
| 160 × 160 |   25,921 |                  291 |           2.95 ms |               1.73 ms |

(Apple M1 Pro, Chrome, a 60 Hz frame of ten substeps, gusty wind on. Measured by
`e2e/timing.e2e.ts`.) The colored solver costs about 1.3 ms of a 16.7 ms frame at garment sizes;
Jacobi could save at most about 1 ms of that, before paying for its slower convergence. Coloring
stays. Phones, where each dispatch may cost more, will be measured again in a later milestone.

## The precise version

- Stretch constraints (one per triangle) and bending constraints (one per inner edge) are colored
  separately; a regular grid needs 8 colors for stretch and 17–18 for bending, whatever its size.
  (A bending constraint touches four vertices, so it collides with more neighbors. A smarter
  coloring order could probably halve the bending colors: a possible saving of about half a
  millisecond per frame, kept for later.)
- Each cloth's constraints are reordered so each color is one contiguous range; when a world holds
  several cloths, color $c$ of every cloth is merged into one range, so a color is still one
  dispatch however many cloths there are.
- Each dispatch reads its range (`start`, `count`) from a small uniform buffer at a dynamic offset,
  so the whole frame is encoded into one compute pass.

::: details Where this lives in the code

- `colorConstraints` (`src/model/coloring.ts`): the greedy coloring, at most 64 colors.
- `mergeConstraints` (`src/model/layout.ts`): merges every cloth's colors.
- `simulate` in `src/gpu/GpuWorld.ts`: one dispatch per color.

:::
