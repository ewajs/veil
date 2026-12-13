# 6. Coming to rest

## Energy must only go down

Hang a real scarf and let go: it swings a few times and stops. Its motion turns into heat, in the
air around it and in the fibers rubbing against each other. A simulator must do the same. If a
cloth left alone keeps bouncing, or worse, slowly starts moving more, nobody believes it. (NeDO,
another engine in the Cloth demo, bounced forever at some step sizes.)

So Veil has a rule, enforced by a test: **energy never grows**. A cloth hanging from two corners is
dropped, its energy (motion plus height) is measured every frame, and each second's peak must be no
higher than the one before. Another test checks it comes to rest within seconds.

## Where the energy goes

Veil takes energy out in four ways, each with its own job:

- **Velocity damping** (`damping`): every substep, each vertex keeps slightly less of its velocity,
  as if moving through syrup. It's the main knob for how quickly a cloth settles. Veil applies it
  _implicitly_ (dividing by $1 + c\,h$ rather than multiplying by $1 - c\,h$), so no value can make
  it unstable.
- **Constraint damping** (`internalDamping`): resists how fast a constraint is changing, not the
  motion as a whole. It quiets the fine jitter between neighbors (the buzzing of a stiff fabric)
  without slowing the cloth's big swings.
- **Air**: still air brakes a moving cloth. That comes for free from the wind model (next chapter),
  which computes drag from the air's velocity _relative to the fabric_: with no wind, any motion
  meets a headwind.
- **The small steps themselves** lose a little energy each swing, which is part of why they are
  stable.

<EnergyExplorer />

## The precise version

Velocity damping with coefficient $c$ (1/s) turns the velocity update into

$$
\mathbf{v} = \frac{\mathbf{x} - \mathbf{x}_\text{prev}}{h\,(1 + c\,h)}
$$

Constraint damping is XPBD's (Macklin et al. 2016), stiffness-proportional (Rayleigh): with a
damping time $\beta$ in seconds (`internalDamping`) and $\gamma = \beta/h$, each projection becomes

$$
\Delta\lambda = \frac{-C - \gamma\,\nabla C\cdot(\mathbf{x} - \mathbf{x}_\text{prev})}
{(1 + \gamma)\sum_j w_j|\nabla_j C|^2 + \tilde\alpha}
$$

The extra term in the numerator opposes the constraint's rate of change over the substep.

::: details Where this lives in the code

- `updateVelocities` in `src/cpu/kernels.ts` and `velocities.wgsl`: velocity damping.
- `project` in `src/cpu/kernels.ts` (and the shaders): constraint damping.
- The energy and settling tests: `test/physics.test.ts`.

:::
