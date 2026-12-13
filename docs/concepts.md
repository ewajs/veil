# Concepts: how a cloth simulator works

A plain-language introduction to the ideas behind Veil, for someone who has never written a physics
simulator. No formulas you need to follow; the precise math lives in [solver.md](solver.md). This
file grows with each milestone: a section appears when the code that uses it does.

## 1. What a cloth simulator does

A piece of fabric on screen is a **mesh**: a few thousand points (vertices) joined into small
triangles, like a fishing net made of triangles. The simulator's whole job is this: every frame,
decide where each point is now. It never draws anything; a renderer (three.js in Cloth) draws the
triangles wherever the simulator puts the points.

Each point carries a little mass (the fabric's weight per square meter, shared among the points) and
a velocity. Some points are **pinned**: held in place, like the top of a strap on a hanger.

## 2. Time steps

A simulator cannot compute motion continuously. It jumps forward in small slices of time, called
**steps**: "given where everything is and how fast it moves, where will it be 1/600 of a second from
now?" A screen shows about 60 or 120 frames per second, so each frame runs several smaller steps,
called **substeps**. Smaller steps are more accurate and more stable, but each one costs work.

## 3. Forces, and why springs are hard

The textbook way: treat every edge of the net as a spring. Stretch it and it pulls back; compute all
the pulls (forces), turn them into accelerations (force / mass), update velocities, then positions.

The trouble is that real fabric barely stretches: its springs would have to be extremely stiff. A
very stiff spring stepped forward in time overshoots: it pulls back too far, then further the other
way, and in a few frames the cloth explodes. The usual fixes are tiny steps (too slow) or a heavy
mathematical machinery that solves a large system of equations every step ("implicit integration").

## 4. Position-based dynamics (PBD)

PBD (Müller et al. 2007) flips the approach. Instead of forces, it states **constraints**: rules
about where points may be. "These two points stay 1 cm apart." "This point stays above the floor."
Each step:

1. **Predict**: move every point as if nothing held it, only gravity and its own velocity.
2. **Project**: go through the constraints and nudge points directly until the rules hold (pull the
   two points back to 1 cm apart, push the point out of the floor).
3. **Update velocities**: a point's new velocity is simply how far it moved during the step,
   divided by the step's duration.

Because it fixes positions directly, nothing can overshoot and explode: a constraint is never
"pulled too hard", it is just satisfied. That's why games use it.

Its weakness: how stiff a material feels depends on how many times you loop over the constraints and
how small the steps are. Change the step size and your silk turns into rubber.

## 5. XPBD: extended PBD

XPBD (Macklin, Müller and Chentanez 2016) fixes that weakness with one extra number per constraint,
its **compliance**: how much it gives under a load. Compliance is the inverse of stiffness:

- compliance 0 means rigid: the rule must hold exactly;
- a larger compliance means softer: the rule may be broken a little, more so under more load.

XPBD keeps a small running tally per constraint (a "Lagrange multiplier", in effect the force that
constraint is exerting) so that the softness comes out the same whatever the step size or the
iteration count. You can now describe a fabric with physical numbers, and it behaves the same at
60 Hz or 120 Hz. That's the "X".

## 6. Small steps

A later paper (Macklin et al. 2019, "Small Steps in Physics Simulation") found that, for the same
amount of work, it is better to take many small substeps with a single pass over the constraints
each than a few big steps with many passes. Small steps are more accurate, more stable, and they damp
spurious jitter on their own. Veil does exactly this: something like ten substeps per frame, one pass
each.

## 7. Energy, and coming to rest

A real cloth left alone stops moving: air and internal friction slowly turn its motion into heat.
A simulator can get this wrong in both directions: lose motion too fast (the cloth looks like wet
cardboard) or, worse, *gain* energy from numerical error, so it keeps bouncing forever (this
happened with NeDO in Cloth). Veil has a test that leaves a cloth hanging and fails if its energy
ever grows or if it hasn't settled within a few seconds.

## 8. What the fabric's constraints are (milestone 2)

**Stretch.** Woven fabric is threads crossing at right angles: the **warp** (lengthwise) and the
**weft** (crosswise, *trama* in Spanish). Pulled along either thread, it barely stretches. Pulled
diagonally, "on the bias", the square weave turns into a diamond and it gives easily. That's
**shear**. A slip cut on the bias drapes and clings beautifully for exactly this reason.

So Veil doesn't treat each edge as a spring. For each triangle it asks three questions, each with its
own compliance: how much is it stretched along the warp, along the weft, and how much is its square
weave skewed into a diamond? To know which way the threads run, the mesh brings its UV coordinates
(the flat pattern the garment was cut from), plus a grain angle (45° for a bias cut).

**Bending.** Two triangles sharing an edge form a hinge. Bending is how much that hinge has folded.
A bending constraint resists folding: stiff for cotton (crisp folds), soft for satin (it pools).

## 9. The GPU, and why we color constraints (milestone 2)

A GPU is thousands of small workers doing the same thing at once, one per point or per triangle.
Constraints are a problem: if two workers fix two triangles that share a point at the same moment,
both write that point and one nudge is lost.

**Graph coloring** solves it. Before simulating, we paint the triangles with colors so that no two
triangles of the same color share a point, like a map where neighboring countries never share a
color. Then we fix all the red triangles at once (none of them touch each other), then all the blue
ones, and so on. Ten or so colors cover a cloth mesh. The CPU reference fixes them in the same order,
so both should agree.

## 10. Wind (milestone 2)

Real wind pushes harder on a face turned into it and slips past a face edge-on. A sail turned across
the wind is pushed sideways too: that's **lift**. Veil computes, for each little triangle, a push
from the wind relative to the triangle (its **drag** and **lift**), using its area and the way it
faces. Gusts sweep across the cloth rather than hitting every point at once, so the edges flutter and
flap. Still air counts too: a cloth moving through still air feels the air pushing back, which helps
it come to rest.

## Glossary

- **Vertex**: a point of the mesh.
- **Pinned**: a vertex held in place.
- **Substep**: one small slice of time; several per frame.
- **Constraint**: a rule about where points may be.
- **Compliance**: how much a constraint gives (0 = rigid). The inverse of stiffness.
- **Warp / weft**: the lengthwise and crosswise threads of a woven fabric.
- **Bias**: the diagonal of the weave, where fabric gives most.
- **Shear**: the weave's squares skewing into diamonds.
- **Damping**: whatever takes motion out, so things come to rest.
- **WebGPU**: the browser's modern access to the graphics card, including general computation.
- **Compute shader**: a small program the GPU runs on many items at once.
- **Dispatch**: one order to the GPU to run a compute shader over a batch of items.
