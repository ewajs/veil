# 9. Collisions and friction

## Cloth that touches things

Up to now the cloth has hung in empty space. Real fabric rests on things: a towel over a rail, a
dress on a form, a sheet on a bed. For that the solver needs two more rules: the cloth can't go
inside a body, and where it touches one it rubs.

Veil's bodies, called **colliders**, are simple shapes described by a few numbers, not meshes:

- a **plane**: an endless flat surface, such as a floor or a table top;
- a **sphere**: a ball;
- a **capsule**: a rod with rounded ends, which is a line segment with a radius. That covers rails,
  hanger bars, arms and legs.

Simple shapes make the question "is this point inside, and where is the nearest surface?" a few
lines of arithmetic, so every vertex can check every collider in every substep. Body shapes made
of many triangles (a whole dress form) would be built from several of these, or come later.

## Pushing out

Every substep, after the fabric's own constraints, each vertex checks each collider. If it is
inside, or closer to the surface than the cloth's **thickness** (3 mm by default), it is moved
straight out to that distance. That is all there is to a collision in a position-based solver: like
any other constraint, it corrects a position, and the velocity follows from the corrected position.

The thickness matters for two reasons. Real fabric has some. And the solver only knows where the
vertices are, not every point of every triangle: a triangle between two vertices that just touch a
ball cuts slightly into it. A few millimeters of distance keep the drawn cloth outside.

## Rubbing: friction

Lay a cloth on a slope. Gravity pulls it downhill along the surface; friction holds it back. Charles
Coulomb's rule (1785) still describes it well: friction can resist sliding with a force up to
**μ times how hard the surfaces press together**, where μ, the friction coefficient, depends on the
two materials. If the downhill pull is less than that, the cloth stays put (**static friction**).
If it is more, the cloth slides, and friction brakes it with exactly μ times the pressing force
(**kinetic friction**).

In a position-based solver, "how hard the surfaces press" is how far the vertex had to be pushed
out. So Veil looks at how far the vertex slid along the surface during the substep. If the slide is
less than μ times the push, the slide is undone completely and the vertex sticks. If it is more,
only μ times the push is taken off and the rest of the slide goes through. That is Coulomb's rule
measured in distances instead of forces.

Each cloth has a friction (`material.friction`, 0.4 by default) and so does each collider
(`friction`, 0.5 by default). They combine as their geometric mean, $\sqrt{\mu_\text{cloth}
\mu_\text{collider}}$, so a slippery side makes the contact slippery.

<FrictionExplorer />

## Bodies that move

A collider can move: the demo's adapter will move it with a character's arm, and
`world.updateCollider` takes a new position every frame. Two things make that work:

- **Smooth motion.** The substeps of a frame see the collider at in-between positions, sliding
  from where it was at the last frame to where it is now. Without that, a fast arm would jump
  through the cloth in one go.
- **Friction against the moving surface.** The slide is measured relative to the surface's own
  motion over the substep. A ball rising under a cloth lifts it; a moving belt carries a cloth along;
  a cloth on a still floor stays where it is. A body that turns carries its clothes around: a
  capsule lying across the body turns with it, and its front and back sweep sideways even though its
  middle stays put.
- **Spin.** A neck that turns, or a rolling pin, turns about its own axis: neither end of the capsule
  moves, so Veil can't tell from them. Tell it with `spin`, how far the capsule has turned about its axis,
  and friction carries the collar around with the neck.

## What it doesn't do (yet)

- **The cloth against itself**, and against other cloths: that is self-collision, chapter 11.
- **Tunneling**: only positions are checked, not the path between them. With 600 substeps per
  second, a vertex at 5 m/s moves under a centimeter per substep, so a 3 cm rail is safe. A
  millimeter-thin collider would not be.
- **A ball that spins.** Veil works out how its surface moved from where its center went, and a spin
  doesn't move that. It rubs the cloth as if it were still; a capsule with `spin` and its ends close
  together does the job.

## The precise version

For each vertex at $\mathbf{x}$ (with $\mathbf{x}_\text{prev}$ where it started the substep) and
each collider, find the nearest surface point, the outward normal $\mathbf{n}$ there and the
signed distance $d$:

- plane through $\mathbf{p}$ with normal $\mathbf{n}$: $d = \mathbf{n}\cdot(\mathbf{x} -
  \mathbf{p})$;
- capsule from $\mathbf{a}$ to $\mathbf{b}$ with radius $r$ (a sphere is a capsule with
  $\mathbf{a} = \mathbf{b}$): take the nearest point $\mathbf{q}$ on the segment, then $d =
  |\mathbf{x} - \mathbf{q}| - r$ and $\mathbf{n} = (\mathbf{x} - \mathbf{q}) / |\mathbf{x} -
  \mathbf{q}|$.

With thickness $t$, if the push $\delta = t - d$ is positive:

$$
\mathbf{x} \leftarrow \mathbf{x} + \delta\,\mathbf{n}
$$

Then friction. Let $\mathbf{m}$ be how far the surface point moved over the substep. The slide is
the tangential part of the vertex's motion relative to the surface:

$$
\mathbf{s} = (\mathbf{x} - \mathbf{x}_\text{prev} - \mathbf{m}) - \big((\mathbf{x} -
\mathbf{x}_\text{prev} - \mathbf{m})\cdot\mathbf{n}\big)\,\mathbf{n}
$$

and with $\mu = \sqrt{\mu_\text{cloth}\,\mu_\text{collider}}$:

$$
\mathbf{x} \leftarrow \mathbf{x} - \min\!\left(1, \frac{\mu\,\delta}{|\mathbf{s}|}\right)\mathbf{s}
$$

This is the position-level friction of Macklin et al. 2014 ("Unified Particle Physics for
Real-Time Applications"). The collider's pose at fraction $f$ of the frame is a linear blend of its
pose at the last frame and its new one; a substep from $f_0$ to $f$ uses the pose at $f$ for the
contact and the difference between $f_0$ and $f$ for $\mathbf{m}$.

For a capsule, $\mathbf{m}$ has two parts: how far the axis point $\mathbf{q}$ moved (the same
fraction along the segment in both poses), and how far the offset from the axis to the surface,
$\mathbf{L} = r\mathbf{n}$, swung as the axis turned from direction $\mathbf{u}_0$ to
$\mathbf{u}$:

$$
\mathbf{m} = \mathbf{q} - \mathbf{q}_0 + \mathbf{L} - R\mathbf{L}, \qquad
R\mathbf{L} = \mathbf{L} + \mathbf{w}\times\mathbf{L} +
\frac{\mathbf{w}\times(\mathbf{w}\times\mathbf{L})}{1 + \mathbf{u}\cdot\mathbf{u}_0},
\qquad \mathbf{w} = \mathbf{u}\times\mathbf{u}_0
$$

$R$ is the smallest rotation that takes $\mathbf{u}$ back to $\mathbf{u}_0$ (Rodrigues' formula).

That leaves the turn about the axis itself, the capsule's `spin` $\varphi$ (radians, right-handed from
$\mathbf{a}$ to $\mathbf{b}$). If it changes by $\Delta\varphi$ over the frame, the substep adds

$$
\mathbf{m} \mathrel{+}= \Delta\varphi\,(f - f_0)\;\mathbf{u}\times\mathbf{L}
$$

to first order (a substep turns by a small angle). To get $\varphi$ for a limb that swings and twists:
take its rotation since the last frame, undo the smallest rotation that takes the old axis to the new one,
and add the angle that is left to a running total.

Collisions run last in the substep, in the same per-vertex pass as long-range attachments (next
chapter), so nothing undoes them before the velocities are computed. Each vertex writes only
itself, so the pass needs no coloring: one dispatch for all vertices.

::: details Where this lives in the code

- `collideVertex` in `src/sim/colliders.ts`: the push and the friction, on the CPU.
- `constrainVertices` in `src/cpu/kernels.ts` and `collide.wgsl`: the per-vertex pass.
- `packColliders` in `src/sim/colliders.ts`: each collider as 20 floats, with its pose at the last
  frame and the new one, uploaded once per frame.
- `addCollider`, `updateCollider`, `removeCollider` in `src/world/WorldCore.ts`.
- The tests: `test/collisions.test.ts` (floor, ball, rail, slope, moving, turning and
  spinning surfaces).

:::
