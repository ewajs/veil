# 10. Holding and grabbing

## Pins

The simplest way to hold a cloth is to **pin** some of its vertices: they get an inverse mass of 0
(chapter 1), so no force and no constraint moves them. A flag pinned along its pole, a curtain along
its rod, a slip by its straps.

## Why a cloth held by a few points sags too much

Hang a cloth by two corners and look at the fabric near them. All of the cloth's weight hangs from
those two points, so the threads there carry the most load. In a real cloth they hardly stretch.
In the simulation they do, more than the fabric's stiffness says they should.

The reason is how XPBD spreads a correction. Each constraint talks only to its neighbors. When the
bottom of the cloth falls a little, the news that "the fabric above must hold this up" travels one
triangle per pass. With one pass per substep (chapter 3) and a cloth 40 triangles tall, it takes 40
substeps to reach the pins, and by then gravity has pulled again. The cloth ends up hanging
longer, mostly near the pins, where the load is largest. The finer the mesh, the worse it gets.

## Long-range attachments

The fix is a leash. Before the simulation starts, Veil finds, for every vertex, its **nearest pin
along the fabric** and how far it is. Walking along the mesh's edges from the pins, as water spreads
from several springs, gives the distance as the fabric measures it, not as the crow flies. Then in
every substep, if a vertex is farther from its pin than that, it is pulled straight back to that
distance. If it is nearer, nothing happens: the cloth can fold, swing and crumple, but no point can
end up farther from its pin than the fabric between them allows.

That is Kim, Chentanez and Müller's **long-range attachments** (2012). The news that "you are too
far from the pin" no longer has to travel triangle by triangle. It reaches every vertex in one go.

<HoldExplorer />

Long-range attachments are on by default (`attachments: true` in `addCloth`). They need pins: a
cloth with none, like the drape over a ball, has nothing to be leashed to. Two cases need them
loosened:

- **A cloth that should stretch.** A bias cut hangs longer because the fabric shears (chapter 4).
  A tight leash forbids exactly that. Give it some **slack**: `attachments: 0.2` lets every vertex
  reach 20 % farther than its rest distance. The grain explorer in chapter 4 uses it.
- **Studying the solver itself.** `attachments: false` turns them off, as the energy explorer in
  chapter 6 does, so you see the constraints alone.

## Grabbing

To drag a cloth with the mouse, `world.grab(cloth, vertex, target)` takes hold of one vertex. Each
substep it is placed on a path from where the target was at the last frame to where it is now, so
the hold is smooth however jerky the mouse. While held, it is treated like a pin: its inverse mass
is 0, so the fabric follows it and not the other way round. `world.moveGrab(target)` moves it;
`world.release()` lets go.

When you let go, the vertex keeps the velocity your hand gave it, because its velocity is computed
like every other vertex's: from how far it moved in the last substep. Flick the cloth and let go
and it flies on. Grab a pinned vertex and you move the pin; when you let go, it stays pinned where
you left it.

Grab and drag either cloth in the explorer above: the left one, without attachments, stretches much
more where you hold it.

## The precise version

**Attachment distances.** Multi-source Dijkstra over the mesh's edges, starting from every pinned
vertex at distance 0, gives each vertex $i$ its nearest pin $a_i$ along the mesh and the length
$d_i$ of that path at rest. With slack $s$ the leash length is $L_i = d_i(1 + s)$. The path along
edges is a little longer than a straight cut across the fabric, so the leash is never tighter than
the fabric itself.

**The constraint**, an inequality: $C_i = |\mathbf{x}_i - \mathbf{x}_{a_i}| - L_i \le 0$. When it
is violated, the pin doesn't move (its inverse mass is 0), so the whole correction goes to the
vertex:

$$
\mathbf{x}_i \leftarrow \mathbf{x}_{a_i} + L_i\,\frac{\mathbf{x}_i - \mathbf{x}_{a_i}}
{|\mathbf{x}_i - \mathbf{x}_{a_i}|}
$$

It is rigid (compliance 0) and runs once per substep, in the per-vertex pass after stretch and
bending and before collisions, so a collider always wins over a leash.

**Grab.** With the target $\mathbf{g}_0$ at the last frame and $\mathbf{g}_1$ now, a substep
ending at fraction $f$ of the frame puts the held vertex at $\mathbf{g}_0 + f(\mathbf{g}_1 -
\mathbf{g}_0)$, during the prediction step.

::: details Where this lives in the code

- `buildAttachments` in `src/model/attachments.ts`: the Dijkstra, at load, on the CPU.
- `constrainVertices` in `src/cpu/kernels.ts` and `collide.wgsl`: the leash, every substep.
- `grab`, `moveGrab`, `release` in `src/world/WorldCore.ts`, and the prediction step (`predict` in
  `src/cpu/kernels.ts`, `predict.wgsl`) that moves the held vertex.
- `demo/grab.ts`: picking the vertex under the mouse and dragging it on a plane facing the camera.
- The tests: the long-range attachment and grab tests in `test/collisions.test.ts`.

:::
