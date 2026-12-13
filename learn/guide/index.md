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

More chapters arrive as the solver grows: springs and why stiff ones explode, position-based
dynamics, XPBD and compliance, small steps, energy and rest, woven fabric (warp, weft, bias),
bending, the GPU and graph coloring, wind, collisions.

## How to read it

- Read in order the first time; later chapters lean on earlier ones.
- Play with every explorer. Most ideas here are easier to see than to read.
- The math blocks are optional on a first read. The words around them say the same thing.
- The [Reference](../reference/gpu) is for when you want the exact details: what each GPU kernel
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
| WebGPU         | The browser's access to the graphics card, including general computation.     |
| Compute shader | A small program the graphics card runs on many items at once.                 |
