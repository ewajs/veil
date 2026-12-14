# 7. Wind

## A push isn't enough

The simplest wind is a constant push: add a little sideways acceleration to every vertex, like a
tilted gravity. The Cloth demo's breeze works that way. The cloth sways and billows, but it never
**flaps**: every vertex is pushed the same, whichever way it faces and however it moves, so nothing
makes one part of the fabric behave differently from another.

Real wind acts on surfaces. A piece of fabric facing the wind catches it fully; one edge-on to the
wind barely feels it; a piece already moving downwind as fast as the air feels nothing at all. Those
differences, from one part of the cloth to the next, are what make a flag ripple.

## Each triangle feels its own wind

Veil computes the air's force on every triangle separately, from:

- **its area**: more fabric, more force;
- **its tilt**: how squarely it faces the air;
- **the relative wind**: the air's velocity minus the triangle's own. A triangle swinging into the
  wind feels a stronger one; a triangle moving with it, a weaker one. In still air, any motion meets
  a headwind, which is the air drag from the last chapter.

The force has two parts. **Drag** pushes along the relative wind: the air shoves the fabric
downstream. **Lift** pushes across it, as on a kite or a sail: air hitting a tilted surface is
deflected and pushes the surface sideways. Each triangle's force is shared among its three corners
(each vertex gathers from its own triangles, so no two GPU threads write the same vertex).

Veil does not simulate the air itself: a triangle doesn't shelter the ones behind it, and there are
no swirling eddies trailing off the edges. That would take a fluid simulation, many times the cost
of the cloth. Per-triangle forces are what real-time cloth uses (Keckeisen et al. 2004), and they
are enough for billowing, fluttering edges and flapping.

## Gusts that travel

Real wind is never steady. Veil's wind has a mean velocity and a **gustiness** from 0 (steady) to 1
(very gusty). The gusts are a few slow waves of different frequencies added together, so the
pattern doesn't obviously repeat, plus a gentler sideways swirl. The waves travel _with_ the wind:
the strength of the wind at a point depends on $t - \mathbf{x}\cdot\hat{\mathbf{d}}/c$, the time
minus how long the air takes to get there. A gust reaches the pole of a flag first and its tip a
moment later, so the cloth is pushed in a wave along its length.

<WindExplorer />

## Closed garments: the inside is sheltered

Because no triangle shelters another, a tube of fabric (a skirt, a sleeve, a slip) catches the wind
twice: once on the front of the tube, where the wind really does strike, and again on the inside of
its back, where in reality the front stands in the way and there is hardly any wind left. A skirt
in a breeze then blows back like two sails, much further than it should.

Veil can't know what's in front of what without simulating the air, but it can know which side of
each triangle is the **inside**. A triangle has a front and a back, set by the order of its corners
(counter-clockwise seen from the front, the same convention renderers use to tell outside from
inside). When the wind strikes a triangle's back, Veil scales the force by the material's
**`innerWind`**, from 0 to 1. At 1, the default, both sides catch the air alike, right for flags,
sheets and curtains, which have no inside. For a garment whose triangles face outward, about 0.2
says "the inside sees a fifth of the wind": the back half of a skirt still moves with the front, as
it's pushed through the fabric and the waist, but no longer sails on its own.

<ShelterExplorer />

## Light fabrics: wind against weight

How far a breeze blows a garment back depends on one ratio: the wind's push per square meter
against the fabric's weight per square meter. The push of a gentle 0.85 m/s breeze on fabric facing
it is about $\tfrac12 \rho u^2 C_d \approx 0.44\,C_d$ pascals. Satin at 90 g/m² weighs 0.88 Pa; chiffon
at 50 g/m² weighs 0.49 Pa. With the same drag coefficient, the breeze moves chiffon about twice as
far, and that's right: light fabrics do fly.

What goes wrong is the look when wind and weight are close. A membrane pushed by pressure all over
is pulled taut, like a sail, and its folds flatten: the skirt swings as one smooth tilted panel.
Real chiffon doesn't, for two reasons Veil can't model directly: air flows through its open weave,
so it catches far less wind than a closed fabric of the same area, and the air around it ripples
in eddies smaller than the garment. The first one is in your hands: **sheer fabrics take a lower
`drag`** (and `lift`). Measured on Cloth's chiffon maxi in a gusty breeze (Dec 14, 2026): with drag
1.2 the hem moved 60 cm on average; with drag 0.5 it moved 34 cm, the same as the identical maxi in
satin's weight with drag 1. About 0.5 is a fair start for chiffon, voile or tulle; closed weaves
stay at 0.8 to 1.3.

## The precise version

For a triangle of area $A$, unit normal $\mathbf{n}$, and relative wind $\mathbf{u}$ (air velocity
at its center minus the mean velocity of its corners) with direction $\hat{\mathbf{u}}$, Veil first
flips $\mathbf{n}$ if needed so it faces downwind, $c = \mathbf{n}\cdot\hat{\mathbf{u}} \ge 0$. Then

$$
\mathbf{F}_\text{drag} = \tfrac{1}{2}\rho A |\mathbf{u}|^2\, c\, C_d\, \hat{\mathbf{u}},
\qquad
\mathbf{F}_\text{lift} = \tfrac{1}{2}\rho A |\mathbf{u}|^2\, c\, C_l\, (\mathbf{n} - c\,\hat{\mathbf{u}})
$$

with air density $\rho = 1.225$ kg/m³ and the material's drag and lift coefficients $C_d$, $C_l$.
Both forces are multiplied by the material's `innerWind` when the air strikes the triangle's back,
that is when $\mathbf{n}_\text{front}\cdot\hat{\mathbf{u}} \ge 0$ before the flip, where
$\mathbf{n}_\text{front} = (\mathbf{x}_1 - \mathbf{x}_0)\times(\mathbf{x}_2 - \mathbf{x}_0)$, normalized,
is the normal of the counter-clockwise side.
Drag is largest face-on ($c = 1$); lift, whose size goes as $c\sqrt{1 - c^2}$, is largest at 45°
and zero both face-on and edge-on. Each corner gets a third.

The air velocity at a point $\mathbf{x}$ and time $t$, for a mean wind $\mathbf{V}$ of speed $V$ and
direction $\hat{\mathbf{d}}$, with gustiness $g$:

$$
\phi = t - \frac{\mathbf{x}\cdot\hat{\mathbf{d}}}{\max(V, 0.5)},
\qquad
\mathbf{w} = \mathbf{V}\Big(1 + g\sum_k a_k \sin(2\pi f_k \phi + \varphi_k)\Big)
+ \hat{\mathbf{s}}\, V g\, s \sin(2\pi f_s \phi + 0.7)
$$

where $\hat{\mathbf{s}}$ is horizontal and across the wind. The gust frequencies (0.21, 0.53 and
1.17 Hz with weights 0.5, 0.3 and 0.2) and the swirl ($f_s$ = 0.37 Hz, $s$ = 0.35) are constants in
`src/sim/wind.ts`; the GPU shader's copy is generated from them, so the two can't drift apart.

::: details Where this lives in the code

- `windAt` (`src/sim/wind.ts`) and its WGSL twin in `common.wgsl`.
- `aeroForces` (`src/cpu/kernels.ts`) and `aero.wgsl`: one force per triangle.
- `predict` and `predict.wgsl` gather each vertex's share before moving it.
- `world.setWind({ velocity, gustiness })`; `Material.drag`, `Material.lift` and
  `Material.innerWind`.

:::
