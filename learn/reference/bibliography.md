# Bibliography

The papers behind Veil, what each contributes, and where it is used. Implementing from papers is
fine under Veil's MIT license; no code was taken from any of them.

## Solver

- **Müller, Heidelberger, Hennix, Ratcliff (2007).** _Position Based Dynamics._ Journal of Visual
  Communication and Image Representation 18(2). Constraints solved by moving positions; the frame of
  everything else. [Guide, chapter 3](../guide/constraints).
- **Macklin, Müller, Chentanez (2016).** _XPBD: Position-Based Simulation of Compliant Constrained
  Dynamics._ Motion in Games. Compliance, so stiffness no longer depends on iterations; the
  stiffness-proportional damping Veil uses. [Chapter 3](../guide/constraints),
  [chapter 6](../guide/rest).
- **Macklin, Storey, Lu, Terdiman, Chentanez, Jeschke, Müller (2019).** _Small Steps in Physics
  Simulation._ Symposium on Computer Animation. Many substeps with one iteration each beat few
  substeps with many iterations. [Chapter 3](../guide/constraints).

## Fabric

- **Baraff, Witkin (1998).** _Large Steps in Cloth Simulation._ SIGGRAPH. The stretch and shear
  conditions on each triangle's deformation in the warp/weft frame, which Veil turns into XPBD
  constraints. [Chapter 4](../guide/fabric).
- **Bridson, Marino, Fedkiw (2003).** _Simulation of Clothing with Folds and Wrinkles._ Symposium on
  Computer Animation. The dihedral angle's robust gradients. [Chapter 5](../guide/bending).
- **Grinspun, Hirani, Desbrun, Schröder (2003).** _Discrete Shells._ Symposium on Computer
  Animation. The hinge weight that makes bending independent of the mesh. [Chapter 5](../guide/bending).
- **Bergou, Wardetzky, Harmon, Zorin, Grinspun (2006).** _A Quadratic Bending Model for Inextensible
  Surfaces._ Symposium on Geometry Processing. Isometric bending: the fallback if bending becomes a
  bottleneck. Not used yet.

## Air

- **Keckeisen, Kimmerle, Thomaszewski, Wacker (2004).** _Modelling Effects of Wind Fields in Cloth
  Animations._ Journal of WSCG. Drag and lift per triangle from the relative wind.
  [Chapter 7](../guide/wind).

## Contact and holding

- **Macklin, Müller, Chentanez, Kim (2014).** _Unified Particle Physics for Real-Time
  Applications._ SIGGRAPH. Position-level friction: the slide over a step is removed up to μ times
  the penetration depth. [Chapter 9](../guide/collisions).
- **Kim, Chentanez, Müller (2012).** _Long Range Attachments: A Method to Simulate Inextensible
  Clothing in Computer Games._ Symposium on Computer Animation. Each vertex leashed to its nearest
  pin by its distance along the mesh, so hanging cloth doesn't over-stretch.
  [Chapter 10](../guide/holding).

## Self-collision

- **Bridson, Fedkiw, Anderson (2002).** _Robust Treatment of Collisions, Contact and Friction for
  Cloth Animation._ SIGGRAPH. Cloth kept a thickness apart from itself, the side of a contact taken
  from the start of the step, friction between layers. [Chapter 11](../guide/self-collision).
- **Müller, Heidelberger, Hennix, Ratcliff (2007).** _Position Based Dynamics_ (above). The
  point–triangle collision constraint solved by moving positions. [Chapter 11](../guide/self-collision).
- **Teschner, Heidelberger, Müller, Pomeranets, Gross (2003).** _Optimized Spatial Hashing for
  Collision Detection of Deformable Objects._ Vision, Modeling and Visualization. Hashing grid cells
  into a table, with the three primes Veil uses. [Chapter 11](../guide/self-collision).
- **Batcher (1968).** _Sorting Networks and Their Applications._ AFIPS Spring Joint Computer
  Conference. The bitonic sort, whose fixed compare pattern suits the GPU.
  [Chapter 11](../guide/self-collision).
- **Ericson (2005).** _Real-Time Collision Detection._ Morgan Kaufmann. The closest point on a
  triangle (section 5.1.5). [Chapter 11](../guide/self-collision).
- **Volino, Magnenat-Thalmann (2006).** _Resolving Surface Collisions through Intersection Contour
  Minimization._ ACM Transactions on Graphics 25(3), SIGGRAPH. Undoing intersections by shrinking
  the contour where two surfaces cut; Veil's untangling is a simplified, per-vertex form.
  [Chapter 11](../guide/self-collision#untangling).
- **Baraff, Witkin, Kass (2003).** _Untangling Cloth._ ACM Transactions on Graphics 22(3),
  SIGGRAPH. The other classic answer, which finds which regions are on the wrong side by tracing
  intersection paths and lets them pass back; not used, as it needs the whole path traced.
  [Chapter 11](../guide/self-collision#untangling).

## Fabric data

- **Kawabata (1980).** _The Standardization and Analysis of Hand Evaluation._ The KES instruments
  behind most published fabric bending and shear measurements, from which the typical values in
  [Parameters](./parameters) are taken (orders of magnitude, not a specific fabric).
- **Peirce (1930).** _The "Handle" of Cloth as a Measurable Quantity._ Journal of the Textile
  Institute. The bending length test: a strip pushed over an edge until it bends down.
