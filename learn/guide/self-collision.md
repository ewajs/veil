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

On the GPU, thousands of threads can't add to the same lists at once without slow, delicate
bookkeeping (and WebKit's Metal backend miscompiles the operation it needs). So instead of filling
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

A point and a triangle both move, so the push is shared: the point goes one way, the triangle's
corners go the other, and heavier ones move less. **The two halves must match.** Newton's third law
isn't decoration here. If a point is pushed and nothing is pushed back, every contact creates a
little motion out of nothing, and a pile of cloth with thousands of contacts trembles forever.
Veil did exactly that at first: a point moved its share and trusted the other layer's points to do
theirs, and since those meet different triangles, the halves never quite matched.

A point is usually in several contacts at once: its own, plus one for every point that touches a
triangle it is a corner of. Adding up all their pushes would overshoot, and the layers would bounce
off each other. So each contact is divided by the number of contacts its busiest point is in, and
divided the same on both sides, so the halves still match.

One more source of trembling hides in how Veil measures speed: how far a point moved during the
substep. Push out a point that was already too close when the substep began, and that push counts as
speed. Layers at rest get kicked apart, fall back, and get kicked again. So undoing an overlap from
before the substep moves the point _without_ giving it speed, except for a gentle 0.2 m/s.

Friction works as against colliders: the sliding between the point and the spot of the triangle it
touches, over the substep, is removed up to the friction coefficient times the push. Layers of silk
slide over each other; cotton holds.

<LayersExplorer />

## When layers have already crossed

Keeping each point on the side it was on has a catch. If layers ever do get through each other (a
hand yanks a fold through, a fold tighter than a triangle snaps shut, a sleeve was sewn a little
inside the body), self-collision now holds them _crossed_: the point that went through is kept on
the wrong side, as firmly as it would be kept on the right one. The crossing never comes undone,
and it shows as fabric poking through fabric, or as a patch stretched where it is caught.

So before the contacts, Veil looks for crossings: an edge of the cloth that passes right through a
triangle. Where two layers cut each other, the places where edges pierce triangles line up into a
closed line, like the rim of a hole one sheet makes in the other. Shrink that line to nothing and
the layers are apart. So the points of every crossing edge and pierced triangle are pushed, a
millimeter per substep, the way that makes the line shorter: the edge one way across the triangle,
the triangle's corners the other way. Each has its own small part of the line to shorten, but
together they pull the hole closed, the way a drawstring closes a bag. Those points skip the
contacts that substep (contacts would hold them where they are). Once nothing crosses, there's
nothing to push, and the contacts take over again.

Some tangles don't come apart that way. The moment a point is free, the contacts take over, and
while the layers are still a hair apart, with half their neighbors crossed, the next small motion
puts it back through: free, crossed, free, crossed. So a point that has been stuck in a crossing for more than 20 substeps (a
thirtieth of a second) gets a longer push: 10 substeps the same way, contacts off, about a
centimeter. It overshoots, on purpose. When the contacts come back they find the layers clearly
apart, each on its own side. Points that only brush through another layer seldom wait that long, and they
shouldn't get the long push: when every crossing got it, a skirt in the wind poked through itself
several times more.

One kind of tangle has no way out of its own. Picture a narrow pleat that lies folded to the left higher
up and to the right lower down. Somewhere between, its layers have to swap sides, and they do it by
passing through each other along a line that is almost straight. Shortening a line tells you which way to
go where it bends. Where it's straight, neither way is shorter, so the knot wandered up and down the
cloth for seconds, shaking it. So points that are stuck also lean **downwards**: where the line bends, the
bend decides, and where it doesn't, the knot slides down until it leaves at the hem. In 18 knots caught
in the act, the wait went from about five seconds to half a second.

Leaning helps only there, so it is used sparingly. Only stuck points lean: when all of them did, tangles got
worse. And they lean only for a second and a half after a hand lets go, which is when these knots form.
Another kind of crossing looks the same to a point on it: a sleeve pushed through the side of a shirt cuts it
along a wide loop, and a wide loop is nearly straight everywhere. There, leaning
carried the whole sleeve further inside.

### Where untangling must rest

Pulling layers apart takes room. In a heap on the floor there is none: the weight above presses every
layer back onto the one below, so a layer pushed out of one crossing goes straight into another. And
each push adds speed, a millimeter every substep, over and over. It works like a small motor in every
fold. A cloth dropped on the floor used to shake for seconds, with nothing moving it but the solver
itself.

So untangling rests where the cloth is **pressed**. A point that lies on the floor is pressed. Layers that
nearly touch tell each other, so the news climbs through the heap, a little weaker from each layer to the
next, and dies out about ten layers away.
Pressed points still collide and rub; they just stop trying to come undone. Now a dropped cloth lands and lies still
within a second.

The price is that the layers inside a heap stay crossed, where hardly anyone can see them. Half a
second after the cloth is picked up, it no longer counts as pressed, and it comes undone in the air.

### Cloth asleep in the hand

A cloth bunched up in a hand had the same motor in it: folds tighter than the mesh can draw cross,
come undone, and cross again, for as long as the hand keeps them that tight. The first cure was the floor's:
let untangling rest around a hand that keeps still. It was calm, and it looked wrong. In a heap nobody sees the
crossed layers; in a hand they are what you are looking at, and a satin slip's inside showed through
its outside.

What settles a real bunch of cloth is friction inside the folds, at a scale much finer than our triangles.
So Veil does what friction would do, and only once the layers are in order: it lets untangling finish its work, then
puts the cloth to **sleep**. When the hand has kept still for half a second and only a few points near it are
still crossed, the cloth within 15 cm of it moves, each substep, just 2% of the way it would have gone.
Between 15 and 30 cm the effect fades to nothing, so the rest of the garment hangs and sways as always. If a few points
never come in order, it settles for a little less every moment, and after five seconds it sleeps as it is.

Three things keep it honest. A body still pushes sleeping cloth out of its way at full strength. The cloth
wakes the moment the hand moves more than 2 cm or lets go, or the body under it does: sleeping cloth stays with
the hand, so a body that turned away would pull its arms out through the sleeves. And cloth with nothing crossed
never falls asleep: it isn't shaking, and it should still answer the wind.

### Crossings sewn in

One kind of crossing is always left alone: the ones the cloth is sewn with. Where three pieces meet at a
seam, say a hood, the front panels and the body at a neckline, the mesh can't always keep their
triangles out of each other right next to the seam, and they cross already at rest. Pushing those
apart only fights the stretch constraints, which pull them straight back, so untangling pushes
forever and stretches the small triangles there. So when the cloth is added, Veil looks for edges
that pass through a triangle at rest within two edges of it, and untangling skips every crossing
that involves one of their points. A crossing at rest farther apart (a collar meshed through the
panels, a sleeve through the body) is a flaw of the mesh, and untangling undoes it.

<TangleExplorer />

## What it doesn't catch

- **An edge slipping between two points.** Self-collision tests points against triangles. Two
  edges can cross like the arms of an X with no point near a triangle. Untangling sees that as an
  edge through a triangle and undoes it within a few substeps, so at a hem it shows as a brief poke
  of a millimeter at most. The skirt explorer above counts them.
- **Folds tighter than a triangle.** A crease sharper than the mesh can draw has its two sides
  closer than a triangle apart. The mesh can't tell such a fold from a flat patch, and it can
  cross; untangling then undoes it, but it may cross again while the crease lasts. A finer mesh
  resolves tighter folds. A free skirt whose inside is sheltered from the wind (see
  [Wind](./wind)) shows it in strong gusts: nothing holds its front out, so the front crumples
  onto the back and its hem folds under. In a breeze, or around a body, it doesn't.
- **The inside of a heap.** The layers of a cloth dropped in a pile cross each other, and stay that way
  while it lies there (see above). Seen up close, some folds have sharper creases than real fabric. Lifted,
  most of it comes undone within a second or two, shaking a little as it does.
- **Every tangle after a violent pull.** A shirt yanked hard by the hem passes through itself; most
  come fully apart in a few seconds, but some keep a few points crossed.
- **Very fast layers.** The search looks ahead at most 3 cm between searches: layers closing faster
  than about 3.5 m/s can be missed. Untangling brings them back, at 0.6 m/s (a millimeter per
  substep), so a deep crossing takes a few tenths of a second to undo.
- **Layers that are not near each other.** Untangling only sees triangles on a point's list of
  candidates, the ones within a few centimeters. A whole sleeve passed through the body, deeper
  than that, is too far gone. Meshes should start untangled; untangling is for the crossings that
  happen along the way.

On an M1 Pro, self-collision adds about 1 ms per frame to a 1,700-vertex cloth, half of it untangling, and about 7 ms to a 6,500-vertex one, over two thirds of it untangling. Untangling can be turned off with `untangle: false` in the world's options. A cloth that never folds onto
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

- if $\mathbf{q}$ is inside the triangle (all $\beta > 10^{-4}$), or on a boundary edge with
  $\ell \le h$: if $s < h$, push $\delta = h - s$ along $\mathbf{d} = \sigma\,\mathbf{n}$;
- otherwise (beside an inner edge or a corner): if $|\mathbf{r}| < h$, push $\delta = h -
  \mathbf{r}\cdot\mathbf{d}$ along $\mathbf{d} = \mathbf{r} / |\mathbf{r}|$, or, if the point passed to
  the other side during the substep, along where it was, $\mathbf{x}_\text{prev} -
  \mathbf{q}_\text{prev}$ normalized.

With $\mathbf{m} = \mathbf{r} - (\mathbf{x}_\text{prev} - \mathbf{q}_\text{prev})$ the relative
motion over the substep and $\mathbf{t} = \mathbf{m} - (\mathbf{m}\cdot\mathbf{d})\,\mathbf{d}$ its
sliding part, the contact asks for the relative move

$$
\mathbf{p} = \delta\,\mathbf{d} - \min\!\left(1, \frac{\mu\,\delta}{|\mathbf{t}|}\right)\mathbf{t},
$$

the push and its Coulomb friction, and shares it between the point and the corners:

$$
\Delta\mathbf{x} = \frac{w}{N\,W}\,\mathbf{p}, \qquad
\Delta\mathbf{a} = -\frac{w_a\,\beta_a}{N\,W}\,\mathbf{p} \;\;\text{(and } \mathbf{b},
\mathbf{c}\text{)}, \qquad
W = w + \beta_a^2 w_a + \beta_b^2 w_b + \beta_c^2 w_c.
$$

Since $\beta_a + \beta_b + \beta_c = 1$, the masses times the moves add up to zero: a contact can't
move the center of mass. $N$ is the largest number of contacts any of the four vertices is in,
counted in the substep before (it rises at once and falls by one per substep, so a contact that
opens for a moment doesn't come back at full strength). One $N$ for the whole contact keeps the sum
at zero, where averaging each vertex's pushes on its own would not. When contacts first meet, $N$
doesn't know them yet, so a vertex's total is held to the largest single push asked of it (and to
1 cm); for that substep the balance is not exact.

The part of $\delta$ that was already there at the start of the substep, $\min(\delta,\, h -
(\mathbf{x}_\text{prev} - \mathbf{q}_\text{prev})\cdot\mathbf{d})$, less $0.2\text{ m/s}$ times the
substep, moves $\mathbf{x}_\text{prev}$ along with $\mathbf{x}$, so it adds no velocity.

A push on a vertex now comes from many threads, one per point that touches its triangles. They are
summed with `atomicAdd`, in whole numbers (units of $2^{-28}$ m), so the total doesn't depend on
the order of the threads. The per-vertex pass (with the long-range attachments and the colliders,
which come after) applies the sums and clears them.
This is the point–triangle constraint of position-based dynamics (Müller et al. 2007) with
Bridson, Fedkiw and Anderson's (2002) idea of keeping a thickness and deciding the side from the
start of the step.

Pairs that touch at rest are skipped: a point's own triangles, and triangles of its own cloth nearer
than $h$ at rest (a pleat sewn shut).

### Untangling

Every substep, before the contacts, with positions $\mathbf{x}$: for every edge $\mathbf{a}\mathbf{b}$
and triangle $T$ (unit normal $\mathbf{n}$) that share no vertex, where the segment passes through
$T$ at $\mathbf{p}$, the two surfaces cut each other along a contour through $\mathbf{p}$. Its
neighbors along the contour are where the plane of $T$ cuts the triangles beside the edge: for
each triangle $\mathbf{a}\mathbf{b}\mathbf{c}$ holding the edge, the point $\mathbf{q}$ where the
plane crosses $\mathbf{a}\mathbf{c}$ or $\mathbf{b}\mathbf{c}$. With

$$
\mathbf{g} = \sum_{\mathbf{q}} \frac{\mathbf{p} - \mathbf{q}}{|\mathbf{p} - \mathbf{q}|}
$$

(the contour's curvature at $\mathbf{p}$, pointing out of its bend), moving the edge by
$\delta$ along $\mathbf{n}$ moves $\mathbf{p}$ along the plane by $-\delta\,(\mathbf{n}\cdot
\mathbf{e})^{-1}$ times the edge's part in the plane, with $\mathbf{e} = \mathbf{b} -
\mathbf{a}$; the contour's length changes at the rate $-(\mathbf{g}\cdot\mathbf{e}) /
(\mathbf{n}\cdot\mathbf{e})$. So the edge moves along

$$
s\,\mathbf{n}, \qquad s = \operatorname{sign}\big((\mathbf{g}\cdot\mathbf{e})(\mathbf{n}\cdot
\mathbf{e})\big),
$$

and $T$'s corners along $-s\,\mathbf{n}$ (no direction where $|\mathbf{g}| < 10^{-3}$, a straight
contour). For a stuck vertex (below), during the first `UNTANGLE_SLIDE_TIME` = 1.5 s after a grab is let go,
$\mathbf{g}$ is replaced by $\mathbf{g} - \sigma\,\hat{\mathbf{G}}$, with
$\hat{\mathbf{G}}$ the direction of gravity and $\sigma$ = `UNTANGLE_SLIDE` = 0.3:
$|\mathbf{g}|$ goes from 0 on a straight contour to 2 where it doubles back. Each vertex sums the directions of the crossings it takes part in (as an end of the
edge, from its own edges against its candidate triangles; as a corner, from its candidate triangles'
edges against its own triangles, an inner edge counting half since both its triangles may be
candidates), and moves $h_u = 1\text{ mm}$ along the sum's direction. Every vertex that takes part
in a crossing is marked, and the contact pass leaves marked vertices alone that substep; the
per-vertex pass adds the move like a contact's. A vertex marked for more than
`UNTANGLE_PATIENCE` = 20 substeps in a row keeps its move and its mark for `UNTANGLE_HOLD` = 10
substeps before it looks again, whether or not it still crosses anything. The mark counts both: the
substeps the move still lasts, plus 16 times the looks in a row that found a crossing.

A vertex is **pressed** by $p$ substeps, and untangles only while $p = 0$. Each substep

$$
p \leftarrow \max\big(p - 1,\; s,\; \max_{c}\,\max_{i \in c} p_i - 30\big),
$$

where $s$ is `UNTANGLE_PRESSED` = 300 if the vertex lies on a plane whose normal points up (by more than
0.5), else 0; and $c$ runs over the candidate pairs the vertex
is part of, each a vertex and a triangle, $i$ over their four vertices (`UNTANGLE_PRESSED_HOP` = 30). It
uses the candidates, not the contacts, so layers a few millimeters apart count too. A vertex that isn't
pressed any more counts down to 0 in at most half a second.

**Sleep.** Let $\mathbf{h}$ be a grab's target, $\theta$ how long it, every collider and every
pin have stayed within `SLEEP_STILL_REACH` = 2 cm, and $m$ the number of vertices within $R$ = `SLEEP_REACH` =
30 cm of $\mathbf{h}$ marked by untangling. The cloth
falls asleep in the first substep with $0 < m \le M(\theta)$, where $M$ rises linearly from 4 at $\theta$ =
0.5 s to 40 at 4 s and is unlimited from 5 s on; $m$ no longer matters after that. After $n$ substeps of sleep,
a vertex at distance $d$ from $\mathbf{h}$ that the grab doesn't hold goes the share

$$
\mu^{\,\min(n / 120,\; 1)\; \operatorname{clamp}(2 - 2d/R,\; 0,\; 1)}, \qquad \mu = \texttt{SLEEP\_MOBILITY} = 0.02,
$$

of its way from the start of the substep to where the constraints left it, before the colliders push it. When
$\theta$ starts over or the grab ends, $n$ goes back to 0.

This is intersection contour minimization (Volino & Magnenat-Thalmann 2006) in a simplified,
translational form: Volino and Magnenat-Thalmann move the surfaces along the gradient of the
contour's length, computed over the whole contour; here each piercing gives a direction from its
neighbors only, and every move has the same length, so the pass needs no contour to be traced and
works one vertex per thread.

Crossings sewn into the rest shape at seams are exempt: when the cloth is added, every edge that
passes through a triangle in the rest positions, with an end at most two edges from one of the
triangle's corners (`SEAM_RINGS`), marks its two ends and the triangle's three corners
(`restTangled`), and untangling skips the marked vertices and every crossing that involves one.

Most vertices cross nothing, so the tests are ordered from cheap to costly: a candidate is skipped
when its bounding sphere is farther from the vertex than the vertex's longest edge; a pair of a
candidate and one of the vertex's triangles, unless each of the two has corners on both sides of the
other's plane, give or take $1\,\mu\text{m}$ (in a smooth sheet neighbors rarely do, flat or
curved); and an edge, when its ends don't straddle the other triangle's plane. Only what
is left gets the full test. Where the triangulated contour bends inwards, a few vertices move the
other way (shortening it there means moving outwards); the contour as a whole shrinks.

### The search

Every 5 substeps (twice per 60 Hz frame), with $h_\text{max}$ the largest thickness and $R$ the
largest distance from a triangle's center to its corners at rest:

1. **Keys.** Grid cells have side $L = h_\text{max} + 3\text{ cm} + 1.25\,R$. Triangle $t$ with
   center $\mathbf{c}$ goes to cell $(i, j, k) = \lfloor \mathbf{c} / L \rfloor$ and bucket
   $(73856093\,i \oplus 19349663\,j \oplus 83492791\,k) \bmod H$ in 32-bit arithmetic, with $H$ a
   power of two at least twice the triangle count (Teschner et al. 2003).
2. **Sort.** The (bucket, triangle) pairs, padded to a power of two, are sorted by a bitonic sort
   (Batcher 1968): blocks of 512 in workgroup memory, then the larger strides across workgroups.
3. **Cells.** Each pair whose bucket differs from the previous pair's marks its bucket's start, and
   each whose bucket differs from the next one's, its end.
4. **Candidates.** Each point scans the triangles in the 27 cells around it, dealt out in turn to 32
   GPU threads. A triangle at distance $d$ is a candidate if

   $$
   d \le \min\!\big(h_\text{max} + 3\text{ cm},\; h + 0.5\text{ cm} + 1.5\,v\,\tau\big)
   $$

   with $v$ the fastest of the triangle's corners relative to the point and $\tau$ the time until
   the next search. Each thread keeps the 8 nearest of its share and the point its 32 nearest
   (ties to the lower triangle), listed by triangle, so the list is the same on every machine.

::: details Where this lives in the code

- `src/sim/selfCollision.ts`: the grid (`buildSelfGrid`), the search (`findSelfCandidates`) and the
  contact (`selfCollisionPushes`, `applySelfPush`), on the CPU; `src/sim/untangle.ts`: untangling
  (`untangleDeltas`) and where it rests (`pressVertex`); `src/sim/sleep.ts`: sleep.
- `selfKeys.wgsl`, `selfSortLocal.wgsl`, `selfSort.wgsl`, `selfCells.wgsl`, `selfCandidates.wgsl`,
  `untangle.wgsl` and `selfCollide.wgsl`: the same on the GPU; `collide.wgsl` applies the pushes.
- `src/model/restTangle.ts`: the crossings sewn in at seams (`findRestTangled`).
- `WorldOptions.untangle` in `src/types.ts` turns untangling off.
- `ClothSpec.selfCollision` in `src/types.ts`; `selfCloth`, `triangleBoundary` and `selfGrid` in
  `src/model/layout.ts`.
- The tests: `test/selfCollision.test.ts` (the closest point, the search, sheets stacking, the center of
  mass, a skirt in a breeze), `test/untangle.test.ts` (the piercing test, the direction of the pushes, the tangled
  sheets, a dropped cloth and a bunched one coming to rest) and the skirt and tangled-sheets agreement tests in `e2e/agreement.e2e.ts`.

:::
