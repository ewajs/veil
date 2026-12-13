# 1. What a cloth simulator does

## A net of points

On screen, a piece of fabric is a **mesh**: a few thousand points, called **vertices**, joined into
small triangles, like a fishing net made of triangles. The triangles are the surface you see; the
vertices are what moves.

A simulator's whole job is this: **every frame, decide where each vertex is now.** It never draws
anything. A renderer (three.js, in the Cloth demo) draws the triangles wherever the simulator put the
vertices, with lights, color and shadows.

```
   you give Veil                    every frame Veil gives back
   ─────────────                    ───────────────────────────
   the mesh in its rest shape  ──►  where every vertex is now
   what the fabric is made of        (and which way each faces)
   what holds it, what it hits
```

## What each vertex carries

- **A position**: where it is, in meters. Veil uses SI units throughout: meters, kilograms, seconds.
- **A velocity**: how fast and in which direction it is moving, in meters per second.
- **A mass**: a share of the fabric's weight. Fabric is described by its **areal density**, mass per
  square meter (satin weighs about 0.1 kg/m²). Each triangle's mass is its area times the density,
  shared equally by its three corners.

Some vertices are **pinned**: they never move, like the top of a strap resting on a hanger. Veil
stores the _inverse_ of each vertex's mass (one over the mass) rather than the mass itself, and
gives pinned vertices an inverse mass of zero: "infinitely heavy", so nothing can push them. You'll
see why that trick is convenient when constraints arrive.

## What moves the vertices

Three kinds of things decide where a vertex goes next:

1. **Its own momentum.** A moving vertex keeps moving.
2. **Outside forces**: gravity, and later the wind.
3. **The fabric itself and what it touches.** Neighboring vertices can't drift apart (fabric barely
   stretches), the fabric resists folding a little, and it can't pass through a body or the floor.

The first two are easy: Newton's laws, one vertex at a time. The third is where all the difficulty
of cloth simulation lives, and most of this guide is about it.

## In Veil today

Veil does all three: gravity and wind push the vertices; the fabric resists stretching, shearing
and bending, with stiffnesses you can look up for a real fabric; and it rests on floors, balls and
rails, with friction. Pinned vertices stay put, and you can grab and drag any vertex. The next
chapters explain each piece. The one thing missing is the cloth colliding with itself, which comes
next.

::: details Where this lives in the code

- `createGrid` (`src/meshes/grid.ts`) builds the demo's rectangular meshes.
- `buildClothModel` (`src/model/cloth.ts`) checks a mesh and computes each vertex's inverse mass:
  each triangle's area × density, split three ways, inverted; zero for pinned vertices.
- `buildLayout` (`src/model/layout.ts`) puts every cloth of a world into shared arrays, so the
  graphics card can process all of them at once. See [GPU data layout](../reference/gpu).

:::
