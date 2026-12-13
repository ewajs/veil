# 3. Keeping fabric together: constraints

## Springs, and why stiff ones explode

The first idea everyone has: join neighboring vertices with **springs**. Stretch a spring and it
pulls back with a force proportional to the stretch, $F = k\,\Delta x$, where $k$ is its stiffness.
Add that force to gravity, step forward as in the last chapter, done.

It works for a rubber sheet. It fails for fabric, because fabric is _stiff_: a woven cotton barely
stretches at all under its own weight. A stiff spring makes a fast oscillation (a mass on a spring
of stiffness $k$ swings with angular frequency $\sqrt{k/m}$), and the last chapter's explorer
showed what happens when the step is too long for the swing: it blows up. Semi-implicit Euler is
stable only while $h < 2\sqrt{m/k}$. For a 2 mm square of satin (0.4 mg) on a 2,000 N/m spring,
that is a step under 30 microseconds: some 40,000 steps per second for a single spring, and a real
cloth's stiff springs gang up into even faster vibrations. Far too many.

## Move the points instead: position-based dynamics

**Position-based dynamics** (PBD; Müller et al. 2007) turns the problem around. Instead of a force
that pulls two vertices back towards their rest distance, it states a **constraint**, a rule about
positions ("these two vertices stay 5 cm apart"), and every step simply _moves the vertices_ until
the rule holds:

1. Predict where each vertex would go with only its momentum and gravity (the last chapter's step).
2. For each constraint, nudge its vertices so it holds again. A heavy vertex moves less than a
   light one; a pinned one (inverse mass zero) doesn't move at all.
3. The velocity is how far each vertex actually moved, divided by the step.

Moving points to where they should be can't overshoot the way a stiff force does, so nothing
explodes, whatever the step.

Constraints touch each other (a vertex belongs to several), so fixing one disturbs its neighbors.
PBD goes around them several times, **iterations**, each time fixing each one in turn. That's an
iterative solver called **Gauss–Seidel**: it gets closer with every pass but, with a finite number
of passes, never exactly there.

That last part is PBD's flaw. How stiff the fabric looks depends on how many iterations you run: a
few passes leave it stretchy, many make it stiff. The stiffness is not a property of the fabric any
more; it's a property of the solver settings. Change the frame rate or the mesh resolution and the
fabric changes.

## Stiffness as a property again: XPBD

**XPBD** ("extended" PBD; Macklin, Müller and Chentanez 2016) fixes that with one more number per
constraint, its **compliance** $\alpha$: how much it gives per unit of force, the inverse of
stiffness, in meters per newton for a distance constraint. Zero compliance is perfectly rigid.

With compliance, each correction stops where the constraint's elastic pull balances the
displacement, which is what a real material does, and the result no longer depends on the number of
iterations or the step length (as long as the solver converges). So in Veil a fabric's stiffness is
a number you can look up: newtons per meter, as fabric labs measure it.

## Small steps

One more discovery made XPBD practical (Macklin et al. 2019, "Small Steps in Physics Simulation").
Given a fixed amount of work per frame, it is much better spent on **many short substeps with one
iteration each** than on a few long steps with many iterations. Each substep starts from a better
prediction, errors don't build up, and the cloth gets some damping for free. That is what Veil does:
a frame runs about ten substeps of 1/600 s, each solving every constraint once.

<ChainExplorer />

::: tip There is still a limit
One pass per substep can only do so much. If a constraint is so stiff that a single pass can't
reach it, the result is softer than asked. With Veil's defaults this doesn't matter for stretching
(fabric is meant to be nearly rigid there, and it is), but it shows in two places: a cloth hanging
from two pins sags a little more than it should (the next milestone adds long-range attachments for
that), and very stiff bending on very fine meshes (chapter 5).
:::

## The precise version

A constraint is a function $C(\mathbf{x})$ of some vertex positions that is zero when it holds: for
two vertices that should stay $L$ apart, $C = |\mathbf{x}_1 - \mathbf{x}_2| - L$. Each substep of
length $h$, XPBD moves each vertex $i$ of the constraint by

$$
\Delta \mathbf{x}_i = w_i \, \nabla_i C \, \Delta\lambda,
\qquad
\Delta\lambda = \frac{-C}{\sum_j w_j |\nabla_j C|^2 + \tilde\alpha},
\qquad
\tilde\alpha = \frac{\alpha}{h^2}
$$

where $w_i$ is the vertex's inverse mass and $\nabla_i C$ the direction that changes $C$ fastest.
With one iteration per substep the full XPBD update (which carries $\lambda$ across iterations)
reduces to this. Veil adds a damping term to the numerator (see [Coming to rest](./rest)); the
[solver reference](../reference/solver) has every detail.

::: details Where this lives in the code

- `project` in `src/cpu/kernels.ts` applies the formula above; every constraint kind calls it.
- The GPU twins are `stretch.wgsl` and `bend.wgsl` in `src/gpu/shaders/`.
- `simulate` in `src/cpu/CpuWorld.ts` and `src/gpu/GpuWorld.ts` runs the substeps: forces,
  predict, constraints, velocities.

:::
