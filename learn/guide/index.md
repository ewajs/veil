# Start here

Veil is a cloth simulator: give it a piece of fabric as a mesh of triangles, tell it what the fabric
is made of and what holds it, and every frame it tells you where each point of the fabric is. It runs
on the graphics card through WebGPU, fast enough for a web page, and it is written to be read.

This guide explains how it works for someone who has never written a physics simulation. Each chapter
starts with the idea in plain words, then shows it in an explorer you can play with, and ends with
the precise version: a formula or two, and where to find it in the code.

## The chapters

1. [What a cloth simulator does](./simulation): points, triangles, mass, and what "simulate" means.
2. [Stepping through time](./time-steps): how a computer moves things forward in small jumps, and
   why the order of two lines of code decides whether energy appears from nowhere.
3. [Keeping fabric together](./constraints): why stiff springs explode, and how position-based
   dynamics, XPBD and small steps avoid it.
4. [Woven fabric](./fabric): warp, weft and bias, and why a bias cut hangs differently.
5. [Bending](./bending): hinges between triangles, and what makes satin look like satin.
6. [Coming to rest](./rest): where the energy goes, and why it must only go down.
7. [Wind](./wind): drag and lift on every triangle, and gusts that travel.
8. [Solving in parallel](./parallel): how the graphics card solves thousands of constraints at
   once, and what a frame costs.
9. [Collisions and friction](./collisions): floors, balls and rails, and why a cloth on a slope
   holds or slides.
10. [Holding and grabbing](./holding): pins, the leashes that stop a hanging cloth from sagging,
    and dragging it with the mouse.
11. [Self-collision](./self-collision): keeping a skirt's front out of its back, and finding which
    of thousands of triangles are near each point.

## How to read it

- Read in order the first time; later chapters lean on earlier ones.
- Play with every explorer. Most ideas here are easier to see than to read.
- The math blocks are optional on a first read. The words around them say the same thing.
- The [Reference](../reference/solver) is for when you want the exact details: what each GPU kernel
  does, what each parameter means, which paper each idea comes from.
- The [API reference](/../api/) documents every function and type in the code.

## Words you'll meet

| Word           | Meaning                                                                       |
| -------------- | ----------------------------------------------------------------------------- |
| Vertex         | A point of the mesh.                                                          |
| Mesh           | Vertices joined into triangles: the shape of the fabric.                      |
| Pinned         | A vertex held in place, like the top of a strap on a hanger.                  |
| Step, substep  | One small jump forward in time; a frame runs several substeps.                |
| Constraint     | A rule about where vertices may be ("these two stay 1 cm apart").             |
| Compliance     | How much a constraint gives under load. 0 is rigid. The inverse of stiffness. |
| Warp, weft     | The lengthwise and crosswise threads of a woven fabric.                       |
| Bias           | The diagonal of the weave, where woven fabric gives most.                     |
| Damping        | Whatever takes motion out, so things come to rest.                            |
| Collider       | A body the cloth can't go through: a plane, a ball or a capsule.              |
| Friction       | What resists sliding where the cloth touches a collider.                      |
| WebGPU         | The browser's access to the graphics card, including general computation.     |
| Compute shader | A small program the graphics card runs on many items at once.                 |
