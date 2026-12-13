# 2. Stepping through time

## Jumping forward

A computer can't follow motion continuously. It jumps forward in small slices of time called
**steps**: knowing where everything is and how fast it moves now, it estimates where it will be a
short moment $h$ later. Then it does it again from there.

A screen shows about 60 or 120 frames per second. Veil splits each frame into several smaller
**substeps**, about 1/600 of a second each: ten per frame at 60 Hz, five at 120 Hz. Smaller steps
follow the motion more faithfully, and as later chapters show, they are also what keeps a stiff
fabric stable. But each one costs work.

## The simplest rule, and its flaw

The most obvious rule is **explicit Euler**: assume nothing changes during the step. Move the vertex
with its current velocity, then update the velocity with the current acceleration:

$$
x_{n+1} = x_n + h\,v_n \qquad v_{n+1} = v_n + h\,a(x_n)
$$

It has a nasty habit. On anything that swings (a pendulum, a spring, a piece of fabric) it adds a
little energy at every step. The swing grows and grows, although nothing pushes it.

## Swap two lines

**Semi-implicit Euler** (also called symplectic Euler) does the same two updates in the other order:
first the velocity, then move with the _new_ velocity:

$$
v_{n+1} = v_n + h\,a(x_n) \qquad x_{n+1} = x_n + h\,v_{n+1}
$$

That small change means energy no longer creeps up: it wobbles slightly around the right value but
stays put over time. This is exactly what Veil's first step does every substep (the "predict"
pass): add gravity to each vertex's velocity, then move the vertex with it.

<TimeSteps />

## Where the velocity comes from

There's one more twist, which matters from the next chapters on. After predicting where each vertex
goes, Veil corrects the positions (to keep the fabric from stretching, to push it out of the floor),
and only then works out the velocity, as how far the vertex actually moved divided by the step:

$$
v_{n+1} = \frac{x_{n+1} - x_n}{h}
$$

So a correction automatically becomes part of the motion: a vertex pushed out of the floor ends up
moving away from it. This is the heart of position-based dynamics, the family of methods Veil
belongs to.

::: tip A detail you can see in the tests
Positions are stored as 32-bit floating-point numbers, which keep about seven significant digits.
Subtracting two nearly equal positions to get a velocity loses some of them, so velocities carry a
tiny rounding error, around 0.01% over a few hundred substeps. The unit tests compare velocities with
a relative tolerance for that reason.
:::

::: details Where this lives in the code

- `planSubsteps` (`src/sim/schedule.ts`) splits each frame into equal substeps no longer than
  1/600 s. A slow frame is first clamped to 1/30 s, so a hiccup slows the cloth for a moment instead
  of making it jump.
- The predict pass: `predict` in `src/cpu/kernels.ts`, and its GPU twin `src/gpu/shaders/predict.wgsl`.
- The velocity pass: `updateVelocities` and `velocities.wgsl`.

:::
