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

## Pins that move

A waistband sits on a body, and the body walks. `world.updatePins(cloth, positions)` takes the new
place of every pinned vertex, `[x, y, z]` each, in the order of the cloth's `pinned`. Call it
before `step`, every frame that they move; pins you don't move stay where they are.

Jumping them there at once would yank the fabric: at 60 frames a second, a waist walking at 1 m/s
moves 1.7 cm per frame, more than half a triangle. So the pins travel in a straight line from their
last place to the new one, a little per substep, as colliders do. The rest is ordinary physics. The
fabric below lags behind, because only the pins pull it, then swings past when they stop. Leashes
hold on to their pin wherever it goes, so a skirt carried along doesn't stretch.

Move the body's colliders in the same frame (`updateCollider`), or the pins and the body they sit
on part for a moment.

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

## A pinch, not a point

Held by one vertex, the cloth is pulled into a sharp point: everything around the vertex hangs
from it, and the triangles next to it fold steeply away. Fingers don't hold fabric that way. They
hold a little patch, and the fabric in it keeps the shape it had.

`world.grab(cloth, vertex, target, { radius })` holds a patch: every vertex within `radius` of the
grabbed one, measured along the fabric (so a grab on the front of a garment doesn't take the back
with it). Each substep, after the constraints, each vertex of the patch is pulled towards where it
sat relative to the grabbed vertex when it was grabbed: firmly next to it, softly towards the
edge. Held vertices are also made heavier, the more firmly held, so the fabric around the patch
gives way rather than the patch, and they obey the long-range attachments only as far as they are
free. The colliders still win over the hand, as over everything else.

Hold the cloth still, bunched up against itself, and the folds around the hand settle and [fall
asleep](./self-collision#cloth-asleep-in-the-hand) until you, or the body wearing it, move again.

The radius should span a few triangles: one smaller than the triangles holds nothing more than the
vertex. The demo uses 5 cm.

<PinchExplorer />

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

**Moving pins.** The same, for each pin: from its place at the last frame to the one given to
`updatePins`, in a pass of its own (`movePins`) right after the prediction, which has saved where it
was; its velocity then comes out of the displacement like any vertex's. The pass runs only on
frames when some pin moves. A grabbed pin follows the hand instead.

**Grab patch.** Dijkstra from the grabbed vertex $c$ over the rest mesh's edges, stopped at the
radius $r$, gives the patch: each vertex $j$ within distance $d_j < r$ (at most 256, the nearest),
held with firmness $h_j = 1 - d_j/r$. On the first substep the offsets
$\mathbf{o}_j = \mathbf{x}_j - \mathbf{x}_c$ are taken from the positions at its start. Every
substep, after stretch, bending and self-collision and before the leash and colliders,

$$
\mathbf{x}_j \leftarrow \mathbf{x}_j + \big(1 - e^{-\Delta t\, h_j / \tau}\big)
\big(\mathbf{g} + \mathbf{o}_j - \mathbf{x}_j\big)
$$

with $\mathbf{g}$ the substep's target and $\tau$ = `GRAB_PATCH_TIME` = 0.5 ms: a relaxation
with a time constant, so the hold doesn't depend on the substep. While held, $w_j$ is scaled by
$1 - h_j$, and the leash moves vertex $j$ by $\min(1, w_j / w_j^\text{rest})$ of its correction:
fully for free vertices, not at all for the grabbed one (as for pins), in proportion between.

::: details Where this lives in the code

- `buildAttachments` in `src/model/attachments.ts`: the Dijkstra, at load, on the CPU.
- `constrainVertices` in `src/cpu/kernels.ts` and `collide.wgsl`: the leash, every substep.
- `grab`, `moveGrab`, `release` in `src/world/WorldCore.ts`, and the prediction step (`predict` in
  `src/cpu/kernels.ts`, `predict.wgsl`) that moves the held vertex.
- `updatePins` in `src/world/WorldCore.ts`; `packMovingPins` and `movePins` in `src/sim/pins.ts`, and
  `movePins.wgsl`.
- `buildGrabPatch` in `src/model/grabPatch.ts`: the patch, on the CPU at `grab`. `pullGrabPatch`
  in `src/cpu/kernels.ts` and `grabPatch.wgsl`: the pull, one thread per patch vertex.
- `demo/grab.ts`: picking the vertex under the mouse and dragging it on a plane facing the camera.
- The tests: the long-range attachment and grab tests in `test/collisions.test.ts`; moving pins in
  `test/pins.test.ts`.

:::
