# Verification

What was checked in a real browser and on which device, newest first. Unit tests run in CI; the
browser tests (`npm run test:e2e`) run locally in headed Chrome, because CI has no GPU.

## Awake while the body moves (Jan 1, 2027)

Sleep (the entry below, c8fcd75) broke garments held by a still hand on a body that sways: the sleeping cloth
stayed with the hand, the body turned away, and its arms went out through the sleeves within 1.5 s. Cloth found
it; I had only tried sleep on bodies that stand still. Now a collider or a pin that moves more than 2 cm wakes the
cloth, as the hand does.

Cloth's garments on its swaying mannequin, recorded from its page (every collider and pin, every
frame) and replayed here, pulled up 15–19 cm and held still; 3 start times each, M1 Pro, Chrome, on the GPU:

| Worst of each run                              |         61d6d4e |            c8fcd75 |           After |
| ---------------------------------------------- | --------------: | -----------------: | --------------: |
| T-shirt, hem: crossings in the last 4 s held   | 159 / 451 / 527 |   555 / 1051 / 261 | 159 / 451 / 527 |
| Hoodie, hem                                    | 137 / 422 / 522 |  2053 / 1676 / 401 | 137 / 422 / 522 |
| Shirt, hem                                     | 169 / 327 / 506 |   978 / 1674 / 856 | 169 / 327 / 506 |
| Shirt, back                                    | 368 / 559 / 684 | 1982 / 2050 / 1493 | 368 / 559 / 684 |
| Longest edge while held, times its rest length |            4–10 |              10–29 |            4–10 |
| … 3 s after letting go                         |         1.2–4.5 |            2.9–6.9 |         1.2–4.7 |

While held, all 12 runs are the same as on 61d6d4e to the last crossing, which had no sleep: nothing falls asleep.

**What this leaves.** On a body that sways, held cloth shakes as it did on 61d6d4e, and the hold itself
still isn't good: hundreds of crossings at the end of each sway, and edges stretched several times their
length. Where the body stands still, nothing changes.

## Cloth asleep in a still hand (Jan 1, 2027)

The entry below (8da6d80) made held cloth calm and broke two things, which Cloth measured the same day: held
satin poked through itself near the hand (9 of 24 pulls, rated blind; 0 of 24 on 61d6d4e), and an XL cotton tee on
the hanger tangled about 4 s after a drag (140–270 crossing edges) and ended with a sleeve inside its body. I had
looked at how few crossings there were, not at where.

- Resting the untangling around a still hand froze the crossings where everyone looks. Now it works at full
  strength until few are left near the hand, and then the cloth there falls asleep.
- The slide that frees knots also carried the sleeve along: on a wide loop it beats the contour's tiny
  curvature. Now it lasts 1.5 s after a grab is let go.

On variations not used to choose the version, M1 Pro, Chrome, on the GPU, 10 substeps per frame:

| Scene                                                                  | 61d6d4e | 89cab9f | 8da6d80 |   After |
| ---------------------------------------------------------------------- | ------: | ------: | ------: | ------: |
| Slip, satin and chiffon maxi pulled and held (24): speed near the hand | 90 mm/s | 65 mm/s | 15 mm/s | 28 mm/s |
| … in the first 1.5 s                                                   |     161 |      81 |      36 |     105 |
| … crossings while held                                                 |      17 |     164 |      95 |      18 |
| … satin with its inside showing through, by eye (10)                   |       0 |       – |       6 |       0 |
| XL tee dragged and let go (8): most crossings from 4 s on              |   30–55 |       – |   0–366 |   22–77 |
| Drape lifted clear of the floor (12): no crossings left                | 6 of 12 | 1 of 12 | 8 of 12 | 8 of 12 |
| … shake, 4 s after (mean)                                              | 50 mm/s | 76 mm/s | 71 mm/s | 15 mm/s |
| Hanging square pinched onto itself (8): shake in the third second      | 94 mm/s | 33 mm/s | 15 mm/s | 68 mm/s |
| Drape dropped on the floor (8): shake, 0.5–1.5 s after                 |     608 |       – |      19 |      19 |
| Satin shirt pulled three times (12): crossings, mean                   |       – |       – |     6.3 |    10.9 |

Knots just after letting go (18): gone after 0.7 s on average, none left at 6 s. With no grab nothing slides, so a
garment on a walking body moves as on 89cab9f.

**The price** is the wait. Bunched cloth still trembles in the hand for a moment, and then stops completely (0–1
mm/s). Of the 24 holds, 19 were still within a second, 22 within three, and two shook hard (200–550 mm/s, as on
61d6d4e) until the limit of 5 s; 8da6d80 was calm sooner. Sleeping sooner brings the poke-through back: with the limit reached at 2.5 s
instead of 4, 3 of 8 satin holds showed it, against 1 of 8 (a small patch, on the variations the wait was tuned on).
One lift in twelve still shook after 4 s (121 mm/s).

## Calm hands, and knots that leave (Jan 1, 2027)

Resting around a grab (the entry on pressed cloth, below) had side effects that Cloth measured: held
chiffon got worse on the dress form (84 → 137 mm/s, with hundreds of crossings), and 5 of 37 runs kept a small
knot shaking 5 s after letting go. Three changes: a hand presses only once it keeps still, and then as
far as the floor does; a vertex stuck in a crossing also slides it down; and a grab that takes any
pressed cloth counts as taking it all from a heap.

Before all of it (61d6d4e), main (89cab9f) and after, on the same variations, none used to choose the
version except the lifts, which were. M1 Pro, Chrome, on the GPU, 10 substeps per frame.

| Scene                                                                  | 61d6d4e |    Main |    After |
| ---------------------------------------------------------------------- | ------: | ------: | -------: |
| Slip, satin and chiffon maxi pulled and held (24): speed near the hand | 90 mm/s | 67 mm/s |  16 mm/s |
| … chiffon on the form (4)                                              |     164 |     124 |        5 |
| … crossings while held                                                 |      17 |     173 |       90 |
| … still shaking (> 45 mm/s) 5 s after letting go                       | 0 of 24 | 3 of 24 |  0 of 24 |
| Hanging square pinched onto itself, held still (8): shake              | 73 mm/s | 28 mm/s |  10 mm/s |
| Drape dropped on the floor (8): shake, 0.5–1.5 s after                 |     673 |      21 |       20 |
| Satin shirt pulled three times (12): crossings, mean                   |    31.5 |    30.1 |      9.3 |
| … still tangled at the end                                             | 4 of 12 | 5 of 12 |  0 of 12 |
| … GPU time per frame                                                   |  5.0 ms |  4.5 ms |   3.6 ms |
| Satin maxi in twice the usual breeze (12): crossings, mean             |     2.1 |     4.5 |      0.1 |
| Drape lifted clear of the floor (12; 20 after): no crossings left      | 9 of 12 | 3 of 12 | 16 of 20 |
| … shake, 4 s after (mean)                                              | 36 mm/s | 82 mm/s |  81 mm/s |

The GPU and the CPU agree on which vertices are pressed, vertex by vertex, through grabs that move, keep
still and take cloth off the floor (checked once, not in a test); and a straight crossing slides the same way on both, within
0.002 mm after three frames (`e2e/agreement.e2e.ts`).

Knots: 18 moments just after letting go, with a knot, on garments from Cloth. Without the slide 12 still had it
6 s later; with it, none, and they were gone after 0.6 s on average.

**Not solved:** about one lift in seven, in every version, keeps a flap poked through near the hand that
never comes undone and shakes the cloth (190–620 mm/s). The lifts' mean shake above comes from those; the others end at 4–77 mm/s, most
of them under 20. Held cloth keeps more crossings near the hand than 61d6d4e did, the price of lying still.

Tried and dropped: sliding every crossing (tangles in held cloth two to eight times worse), sliding while
the hand moves (holds 12 → 21 mm/s), a stronger slide, and resting near the hand for less (calm only at the
floor's reach).

## Capsules that spin about their own axis (Dec 31, 2026)

`spin` on a capsule: friction carries the cloth around with it. A snug collar on a neck that makes a
quarter turn in one second follows 97 % of it (CPU; without `spin`, 0). A sheet on a spinning capsule
ends 0.002 mm apart on the GPU and the CPU, on average (M1 Pro, Chrome); if one ignored the spin it
would be 9.6 mm. Not yet tried on a garment.

## Untangling rests where cloth is pressed (Dec 31, 2026)

The owner, on an iPhone 15 Pro: the drape dropped on the floor shakes a lot before it settles, and so
does a cloth pinched onto itself. Main (61d6d4e) and after, on the same variations, not used to
choose the version (except 8 of the 24 lifts). M1 Pro, Chrome, on the GPU, 10 substeps per frame. Shake is how much a vertex's
velocity changes from one frame to the next, averaged over the cloth; crossings are edges through triangles.

| Scene                                                             |   Before |   After |
| ----------------------------------------------------------------- | -------: | ------: |
| Drape pulled off its ball and dropped (8): shake, 0.5–1.5 s after | 627 mm/s | 19 mm/s |
| … 4–5 s after                                                     | 267 mm/s |  2 mm/s |
| … GPU time per frame                                              |  14.1 ms |  4.8 ms |
| … crossings left inside the heap                                  |      202 |   3,852 |
| Hanging square pinched onto itself, held still (8): shake         |  47 mm/s | 23 mm/s |
| … crossings in the pinch                                          |       14 |      81 |
| That drape lifted out of its heap (24): shake, 4 s after          |  70 mm/s | 44 mm/s |
| … crossings                                                       |       17 |      29 |
| Small heaps (16): speed after 10 s, mean                          |  11 mm/s |  2 mm/s |
| Satin shirt pulled three times (12): crossings, mean              |     45.7 |    24.1 |
| Satin maxi in twice the usual breeze (12): crossings, mean        |      1.5 |     7.5 |

The change before last ("Vertices stuck in a tangle are pushed clear", below) had made big drops worse at
first: it was tested on small heaps only. Now `e2e/demo.e2e.ts` drops the drape and measures it
(0.36 → 0.01 m/s, 1.5 to 2 s after letting go).

The maxi's mean comes from one run of 12 that tangled for a moment (134 crossings, 7 at the end); its hem
hangs 9 cm above the floor and nothing holds it, so this change shouldn't touch it.

**Not solved:** the layers inside a heap cross each other while it lies there; up close, some creases are
sharper than real fabric's and layers cut through each other in places. A pinch still shakes a little,
half as much as before. A lifted cloth shakes for a second or two while it comes undone.

Tried and dropped: slower, speed-capped or velocity-free pushes and giving up on a tangle after a while
(calm heaps, but pulled shirts ended with two to four times the crossings); edge–edge contacts (+50 % GPU
time, no calmer); resting around the hand after a lift too (tangles that reach out of the resting part
can't close and are pushed forever: 60 mm/s).

## A turning capsule carries the cloth around (Dec 30, 2026)

Measured in Cloth (its page, M1 Pro, Chrome) on the turning dress form, two runs each, before
(96c250e) and after. Lag: the most the front neckline (the skirt's hem) falls behind the form.

| Garment                        | Lag before |  After | Worst edge before |     After |
| ------------------------------ | ---------: | -----: | ----------------: | --------: |
| Chiffon maxi, strongest breeze |     73–77° |    48° |         1.84–1.96 | 1.45–1.47 |
| Chiffon maxi, default breeze   |     72–73° | 36–39° |         1.66–1.67 | 1.33–1.37 |
| Satin slip                     |     54–55° |    39° |         1.46–1.47 |      1.28 |
| Satin skirt                    |     39–41° | 31–33° |         1.40–1.43 | 1.22–1.28 |

Median 120 fps before and after. To watch: 31 crossings for a moment on the satin skirt in one run of
two, and one deep narrow fold down the slip's back that wasn't there before.

## Vertices stuck in a tangle are pushed clear (Dec 30, 2026)

A vertex in a crossing for more than 20 substeps in a row keeps each untangling push for 10 substeps,
contacts off. Heaps and pulled garments are chaotic, so one run says nothing: these are averages over
variations of each scene that weren't used to choose the version, before (e60d7bf) and after. M1 Pro,
Chrome, on the GPU.

| Scene                                                        |   Before |    After |
| ------------------------------------------------------------ | -------: | -------: |
| Heap on the floor (16), speed after 10 s, mean               |  56 mm/s |  12 mm/s |
| … the fastest of them                                        | 191 mm/s |  54 mm/s |
| … crossing edges                                             |     10.9 |      1.1 |
| … GPU time per frame of 10 substeps                          |   6.6 ms |   5.4 ms |
| Satin shirt pulled three times (20), crossing edges, mean    |       48 |       34 |
| … shirts that end with more than 30                          |        7 |        1 |
| Satin maxi in twice the usual breeze (16), crossings, mean   |     17.8 |      2.3 |
| Free skirt, 2.5 m/s wind (36, CPU), crossings, mean over 3 s |      2.5 |      2.2 |
| … at its worst moment                                        |      6.3 |      8.6 |
| Hanging square of 1,681 / 6,561 vertices, clock per frame    | 2.6, 8.6 | 2.6, 8.6 |

**Not solved:** a shirt still passes through itself during the pull (up to about 200 crossing edges
either way), 8 of 20 still end with some, and some heaps still stir. A free skirt pokes through itself
slightly more at its worst moment; with its inside sheltered (`innerWind` 0.2), it doesn't (3.5 → 3.1).

Tried and dropped: holding every push, not only stuck vertices' (for 5 substeps, a free skirt in gusts
pokes through itself two to five times more; for 10, one heap of 16 flew apart at 768 mm/s); keeping the direction
only while still crossed (no gain: what helps is going past the crossing).

## Self-collision on finer meshes (Dec 30, 2026)

`e2e/timing.e2e.ts`: a square hanging from its top edge in a 3 m/s wind, clock time per 60 Hz frame (10
substeps) over 240 frames, M1 Pro, Chrome. Before (7dbea13) and after, one after the other.

| Vertices | No self-collision |  Before |   After |
| -------: | ----------------: | ------: | ------: |
|      441 |            1.5 ms |  1.9 ms |  1.8 ms |
|    1,681 |            1.7 ms |  3.0 ms |  2.7 ms |
|    6,561 |            1.9 ms | 11.8 ms |  9.2 ms |
|   25,921 |            3.4 ms | 69.5 ms | 71.0 ms |

**Nothing gained at 26,000 vertices.** There the time is still in the search and in untangling.

Cloth's garments, clock time per 120 Hz frame, eight variations of each scene, both measured with an
unmerged change to untangling on top: the satin maxi in twice the usual breeze 3.5 → 2.8 ms, the
satin shirt pulled three times 7.3 → 5.7 ms. Crossings at the end vary as much between runs as
between versions.

## Fewer substeps when the GPU can't keep up (Dec 30, 2026)

A page that draws as fast as it can while a 1.2 m cloth lands in a heap on the floor, 10 s. M1 Pro,
Chrome, frames of real length, never more than two ahead of the GPU. Before (584e8a5) and after, two
runs of each; averages from second 8 to second 10, crossings at the end.

| Vertices |        |     fps | Substeps | GPU per frame |   Speed¹ | Crossing edges |
| -------: | ------ | ------: | -------: | ------------: | -------: | -------------: |
|    2,401 | before |  44, 26 | 13.6, 20 |     21, 37 ms |  97, 85% |       114, 161 |
|          | after  | 116, 58 | 5.7, 9.5 |      7, 16 ms | 100, 88% |         59, 66 |
|    4,225 | before |  17, 18 |   20, 20 |     55, 53 ms |  58, 60% |       824, 466 |
|          | after  |  35, 33 |   10, 10 |     27, 29 ms |  56, 53% |       731, 610 |
|    6,561 | before |  12, 13 |   20, 20 |     78, 75 ms |  41, 43% |       975, 971 |
|          | after  |  27, 28 |   10, 10 |     35, 34 ms |  45, 47% |      1366, 680 |

¹ Simulated time over real time.

About twice the frames for the same speed of motion. Longer substeps instead of fewer kept real time
but let 2 to 3.5 times as many edges through each other. The browser tests (22) pass; none of them
is slow enough to reach the limit.

Without `timestamp-query`, the time comes from when the queue reports the work done. The same test on
a device made without the feature, against one with it, 8 s:

| Vertices | Page              | With timestamps     | Without            |
| -------: | ----------------- | ------------------- | ------------------ |
|    2,401 | as fast as it can | 46–57 fps, 71–90 %¹ | 54–74 fps, 77–96 % |
|    4,225 | as fast as it can | 30–34 fps, 50–56 %  | 28–35 fps, 46–54 % |
|      625 | held to 30 fps    | 19–20 substeps      | 18 substeps        |
|    1,089 | held to 30 fps    | 17–19 substeps      | 16–18 substeps     |

¹ Simulated time over real time. The queue's answer takes a while to arrive, so it reads a little
long: a page held to 30 fps loses up to a tenth of its speed on a heap. The demo's flag, skirt and
drape held to 30 fps keep all 20 substeps either way. **Not tried on an iPhone yet.**

## Layers that come to rest: reciprocal self-contacts (Dec 30, 2026)

Reported from an iPhone 15 Pro (Safari and Chrome): once cloth lands on the floor it never stops
jiggling. Each self-contact pushed its vertex but nothing pushed the triangle back, so contacts kept
feeding motion in. Before (e75bf2e) and after, on the GPU, M1 Pro, Chrome, 60 Hz frames (120 Hz for
the maxi), read back every frame; mean speed of the vertices along their path over the last second.
Two runs of each gave the same numbers.

| Scene                                              |           Before |           After |
| -------------------------------------------------- | ---------------: | --------------: |
| Cloth's satin maxi on the dress form, after 4 s    |          43 mm/s |         20 mm/s |
| the same, after 8 s                                |          34 mm/s |        5.0 mm/s |
| the same, after 14 s                               |          44 mm/s |        1.5 mm/s |
| a sheet lying on another on the floor, after 4 s   |           0 mm/s |       0.15 mm/s |
| a 60 cm square in a heap on the floor, after 10 s  | 112 and 27 mm/s¹ | 60 and 43 mm/s¹ |
| GPU time per frame, maxi (5 substeps)              |       3.5–3.9 ms |      3.6–4.0 ms |
| GPU time per frame, heap (10 substeps), after 10 s |       6.1–9.9 ms |      6.8–7.2 ms |

¹ Two starting shapes. **A heap still doesn't come to rest.** What drives it, on the CPU: two or three
crossings between an edge and a triangle one mesh edge away, where a crease is tighter than the
triangles, that untangling pushes on every substep and can't undo. Motion fades with the distance to
them.

A dropped sheet now gives more on impact: at 1.3 m/s the layers come within 1.45 mm of each other
(3 mm of thickness) before they part, against about 2.5 mm before. Nothing crosses.

Contacts now use `atomicAdd` and `atomicMax` on the GPU. **Not tried on an iPhone yet.**

## Decision gate, with self-collision (Dec 14, 2026)

Measured by the Cloth session on its `veil-gate` branch (21a53be): Veil c21f22c inside Cloth, next
to Jolt and NeDO. M1 Pro, Chrome, pixel ratio 2. Cloth's adapter caps bending at ρgh³ (the guide's
"folds finer than a triangle"); chiffon has drag 0.5 and lift 0.25, lace lift 0.3. All 52 of
Cloth's physics e2e tests pass on Veil.

- Frame rate: 112–120 fps. GPU step 2.4–5.2 ms, worst 7.1 ms (satin shirt in the breeze). Hoodie
  4.7–5.1 ms (17–21 ms before the seam exemption and the cost work).
- Crossing edges, at rest / in the breeze / after a quick pull:

  | Garment                               | Crossings                                                   |
  | ------------------------------------- | ----------------------------------------------------------- |
  | Jersey tee, cotton tee XL, fitted tee | 0 / 0 / 0                                                   |
  | Cotton shirt                          | 4 / 4 / 1 (collar; fix on Cloth's side in flight)           |
  | Chiffon shirt XS                      | 1 / 12 / 1 (210 in the breeze at drag 1.2)                  |
  | Chiffon maxi                          | 0 / 0 / 0 (57 at drag 1.2)                                  |
  | Hoodie                                | 32 / 30 / 33, all at the hood seam (exempt from untangling) |

- Cloth's verdict: at least as good as Jolt and NeDO everywhere, better at folds, sway, settling
  and staying whole after a pull, at Jolt's frame rate. Known gaps: the hood seam's junctions, the
  shirt collar, presets tuned by eye on one machine, no phone tested yet.

## Chiffon in a breeze: drag for sheer fabrics (Dec 14, 2026)

Cloth's chiffon maxi on the hanger (2,332 vertices, 50 g/m², bending floored at ρgh³), 3 s still,
then its gate breeze (about 0.85 m/s, gustiness 0.75, direction changing every 2 s) for 6 s, on the
CPU reference. Mean and largest horizontal shift of the vertices below 0.6 m over the last 4 s:

| Variant                                                            | Mean  | Largest |
| ------------------------------------------------------------------ | ----- | ------- |
| chiffon, drag 1.2 (Cloth's preset)                                 | 60 cm | 83 cm   |
| chiffon, drag 0.5                                                  | 34 cm | 58 cm   |
| same maxi at 90 g/m², drag 1 (satin's weight, same bending length) | 34 cm | 57 cm   |

The "stiff panel" Cloth saw is the wind pulling a light membrane taut, not bending. The guide's
wind chapter now says sheer fabrics take a lower drag.

## Satin crumpling under a grab: bending finer than the mesh (Dec 14, 2026)

Cloth's gate repro: satin slip on the hanger (1,900 vertices, 2.5 cm median edge, 90 g/m², bending
10⁻⁶ N·m), grabbed 15 cm above the hem and dragged 29 cm right and up in 170 ms, then held. Replayed
on the CPU reference from Cloth's recorded `grab`/`moveGrab` calls, rendered flat-shaded:

| Variant (held)                                   | Look under the hand                         | Crossings | Worst edge |
| ------------------------------------------------ | ------------------------------------------- | --------- | ---------- |
| grab radius 0, 10⁻⁶ N·m                          | a fold, faceted                             | 2         | 1.13       |
| radius 0.05, 10⁻⁶ N·m                            | crumpled, creases one triangle wide         | 9         | 1.25       |
| radius 0.05, patch pull ∝ falloff⁴ (softer edge) | same as above                               | 14        | 1.17       |
| radius 0, 10⁻⁵ N·m                               | a few clean diagonal folds                  | 0         | 1.18       |
| radius 0.05, 10⁻⁵ N·m                            | clean folds, a little gathering at the hand | 9         | 1.30       |

No edge is squashed below 60 % in any run: the lump is out-of-plane buckling, not compression.
Satin's bending length is 1.0 cm against 2.5 cm edges; at 10⁻⁵ N·m it is 2.25 cm. Crossings are 0
1.5 s after release (2 for the first). The patch's shape is not the cause; the guide's "folds finer
than a triangle" section has the rule ($B \gtrsim \rho g h^3$).

## Seam crossings exempt from untangling (Dec 13, 2026)

**Device:** Apple M1 Pro, macOS 15, Chrome 159, WebGPU.

Cloth's gate on untangling (veil-gate b42403e) found the hoodie on the hanger at 17–21 ms of GPU
per frame (4–6 without untangling) and an edge of its hood stretched to 3.26 in the breeze. Its
rest shape crosses itself at 36 edge–triangle pairs, all within two edges of each other where the
hood, the front panels and the body meet at the neckline. Untangling pushed about 20 vertices there
every substep, against the stretch constraints, without ever undoing them. The other tops' crossings
at rest are far apart (collar through panels, sleeves through body): mesh flaws.

With those exempt (`restTangled`), on Cloth's gate dumps (`harness.timeCloth` and
`harness.stretchCloth`, the gate's breeze, 6 s):

| Garment                          | Untangling off | Before (all untangled) | With the exemption |
| -------------------------------- | -------------: | ---------------------: | -----------------: |
| hoodie, GPU per frame            |        4.92 ms |               13.57 ms |            8.59 ms |
| hoodie, worst edge stretch       |           1.28 |                   1.50 |               1.28 |
| hoodie, vertices untangled (CPU) |              – |       about 20/substep |      0 (2.5 s run) |
| chiffon shirt, crossings at 6 s  |            248 |                     71 |                 71 |
| chiffon shirt, worst stretch     |           1.42 |                   1.93 |               1.93 |

The chiffon shirt is unchanged (its crossings at rest are far apart, so still undone); its stretch
with untangling is its collar pulled back out of the panels it was meshed through. The hoodie's
remaining 3.7 ms is the pass's cost on a layered garment (see the untangling cost below).

## Untangling (Dec 13, 2026)

**Device:** Apple M1 Pro, macOS 15, Chrome 159, WebGPU.

- **Tangled sheets** (a 5 cm patch of one 30 cm sheet pulled 3 cm through another, no gravity;
  `test/untangle.test.ts`, `e2e/agreement.e2e.ts`): 52 crossing edges at the start; 0 from 1/6 s on,
  on the CPU and the GPU, within 0.07 mm of each other after 1 s. With `untangle: false`, 52 for
  good.
- **Cloth's exported garments** (the meshes before Cloth's clearance fixes, CPU, 3 s on the
  hanger):

  | Garment, thickness  | Crossings before / with untangling | Peak stretch before / with |
  | ------------------- | ---------------------------------: | -------------------------: |
  | hoodie, 4 mm        |                           200 / 18 |                4.35 / 3.83 |
  | hoodie, 2 mm        |                             – / 12 |                   – / 1.94 |
  | chiffon shirt, 4 mm |                             92 / 3 |                2.17 / 2.01 |
  | chiffon shirt, 2 mm |                           178 / 14 |                1.80 / 1.91 |

- **Skirt in a breeze:** at 3 m/s it ends the second with 0 crossing edges on both CPU and GPU
  (the test allows up to 40); the CPU unit test's worst count at 2.5 m/s went from 14 to 7. The quarter-second agreement through self-contact is 0.27 mm mean (was 0.08 mm) and 1.2
  cm at the worst vertex (was 1.4 mm): a hem vertex pushed apart on one side and held by contact on
  the other. The tolerance on the worst vertex is now 2 cm.
- **Cost** (`e2e/timing.e2e.ts`, clock per frame with self-collision, the hanging square in wind):

  | Cloth     | Vertices | Without untangling (ms) | With (ms) |
  | --------- | -------: | ----------------------: | --------: |
  | 20 × 20   |      441 |                    1.71 |      1.81 |
  | 40 × 40   |    1,681 |                    2.20 |      2.94 |
  | 80 × 80   |    6,561 |                    4.96 |      11.1 |
  | 160 × 160 |   25,921 |                    38.1 |      66.6 |

  Few vertices take part in a crossing (none in this scene), but the pass is latency-bound at one
  thread per vertex: dropping the work after the plane test brings it to 44 ms at 26k vertices,
  while fewer full tests, a smaller kernel or a cached loop order did not help. Spreading each
  vertex's candidates over a workgroup, as the candidate search does, is the next step (milestone 6).

## GPU time from timestamp queries (Dec 13, 2026)

**Device:** Apple M1 Pro, macOS 15, Chrome 159, WebGPU.

`FrameStats.gpuMs`, averaged over 240 frames (`e2e/timing.e2e.ts`), next to the clock's time per
frame over the same frames:

| Cloth     | Vertices | Clock, without / with self-collision (ms) | `gpuMs`, without / with (ms) |
| --------- | -------: | ----------------------------------------: | ---------------------------: |
| 20 × 20   |      441 |                               1.55 / 1.85 |                  2.16 / 1.97 |
| 40 × 40   |    1,681 |                               1.72 / 2.33 |                  2.42 / 2.03 |
| 80 × 80   |    6,561 |                               1.97 / 5.29 |                  1.70 / 5.18 |
| 160 × 160 |   25,921 |                               3.44 / 40.2 |                  5.70 / 33.2 |

The two agree in order but not in detail: at small sizes the pass lasts longer than the clock's
share per frame, as consecutive frames overlap on the GPU, and Chrome rounds timestamps to 0.1 ms.
Read `gpuMs` as how long the solver occupies the GPU in a frame, a live figure for the overlay
(`gpu` under `?debug` in the demo), and the clock over many frames as the cost.

## Soft grab, a patch around the hand (Dec 13, 2026)

**Device:** Apple M1 Pro, macOS 15, Chrome 159, WebGPU.

- How far the fabric one cell from the hand lags behind it (CPU, `test/collisions.test.ts`; a 50 cm
  square of 2 cm cells hanging from its corners, its middle pulled 15 cm):

  | Held by              | Without the leash | With the leash |
  | -------------------- | ----------------: | -------------: |
  | one vertex           |            1.2 cm |         1.8 cm |
  | a patch, radius 5 cm |            0.0 cm |         0.5 cm |

  The learning site's pinch explorer: 1.9 cm and 0.5 cm.

- Let go mid-swing, a corner held by a 20 cm patch flies on at 0.94 m/s with the leash off. With the
  leash on, a hand that drags fabric further than it reaches from its pins leaves the leash to pull
  it back on release (the corner at −1.1 m/s, against +0.5 for one vertex held), so the leash
  takes over from the hand only as far as each held vertex is free.
- GPU against CPU, the towel on the rail dragged by a 8 cm patch, 20 frames: largest difference
  1.9 mm, mean 0.10 mm (the hard drag: 1.3 mm, 0.03 mm).
- **Chaos in the 3 m/s skirt.** Writing the leash as `x − r(1 − L/d)` instead of `a + r·L/d`,
  equal in exact arithmetic, moved the GPU's crossing edges at 1 s from 0 to about 50 at every
  frame sampled, while the CPU stayed at 16 to 23. Veil keeps the old form, exact for free
  vertices. Crossing counts in that scene are only good to a factor of a few.
- Checked by eye: the pinch explorer, and the demo's drag (a rounded fold under the hand, 5 cm
  patch).

## Sheltered insides, `innerWind` (Dec 13, 2026)

**Device:** Apple M1 Pro, macOS 15, Chrome 159, WebGPU.

- GPU against CPU, a flag with `innerWind` 0.3 in a gusty 4 m/s wind, 6 frames: largest difference
  2.5 µm (`e2e/agreement.e2e.ts`).
- The demo's skirt (`innerWind` 0.2) in its 1.2 m/s breeze, 1 s: 0 crossing edges on the CPU and
  on the GPU; mean heights 0.14 mm apart.
- How far a skirt's hem blows downwind (CPU, `test/physics.test.ts` and the learning site's model):
  the demo's skirt at 13.8 cm open, 9.5 sheltered at 0.2, 5.8 at 0; the learning site's small
  skirts, 1.5 m/s, 11.4 and 7.4 cm.
- **The cost, in strong wind.** Crossing edges of the demo's skirt over 2 s (CPU, mean and worst):

  | `innerWind` | 1.2 m/s | 2 m/s  | 3 m/s   |
  | ----------- | ------- | ------ | ------- |
  | 1           | 0, 0    | 10, 20 | 19, 35  |
  | 0.5         | 0, 5    | 26, 44 | 89, 163 |
  | 0.2         | 0, 2    | 49, 70 | 65, 117 |

  With its inside sheltered, nothing holds a free skirt's front out: in strong gusts the front
  crumples onto the back and its hem folds under, tighter than a triangle (47 of 63 crossing edges
  at 3 m/s were in the three bottom rows of the upwind side). The 3 m/s self-collision tests run
  with `innerWind` 1, as they were measured for milestone 4. A garment around a body, or in a
  breeze, is unaffected.

- The 1 s, 3 m/s skirt test compares mean heights within 2 cm (was 1): reordering the skirt's
  triangle corners (same triangles) moved one frame of that chaotic second from 0.2 to 1.4 cm apart.
- Checked by eye: the learning site's shelter explorer (the right skirt blows back less) and the demo's skirt.

## Milestone 4: self-collision (Dec 13, 2026)

**Device:** Apple M1 Pro, macOS 15, Chrome 159, WebGPU.

### Does it keep layers apart

Crossing edges (an edge passing through a triangle it doesn't touch, the count Cloth's gate uses):

| Scene                                              | Without | CPU with | GPU with |
| -------------------------------------------------- | ------: | -------: | -------: |
| Skirt, 1,392 vertices, 3 m/s gusty wind, after 1 s |     496 |       20 |        5 |
| Skirt, 760 vertices, 2.5 m/s gusty, worst over 1 s |     385 |      ≤14 |          |
| Learning site's small skirts, worst over 1.5 s     |      86 |        4 |          |

What remains are pokes of a millimeter at the hems, gone within a substep or two: an edge slipping
past a hem's edge, which points against triangles can't see. A sheet dropped on another rests on it
at 5.8 mm, two thicknesses above the floor (`test/selfCollision.test.ts`). Folds tighter than a
triangle can still cross (a strip crumpling onto a floor at 2 m/s: no better than without).

### GPU against the CPU reference (`e2e/agreement.e2e.ts`)

| Scene                           | Horizon | Largest difference | Mean difference |
| ------------------------------- | ------- | ------------------ | --------------- |
| Skirt in gusty wind, in contact | 0.25 s  | 1.4 mm             | 0.08 mm         |

Earlier scenes unchanged (they run with self-collision on now). Over 1 s the skirt diverges like any
chaotic motion with contact branches (mean 1.5 cm), so the test compares crossing counts instead.

### Frame cost (`e2e/timing.e2e.ts`)

Square cloth hanging in a gusty 3 m/s wind, 60 Hz frames:

| Cloth     | Vertices | Without (ms) | With (ms) | Dispatches without / with |
| --------- | -------: | -----------: | --------: | ------------------------: |
| 20 × 20   |      441 |         1.56 |      1.80 |                 291 / 313 |
| 40 × 40   |    1,681 |         1.73 |      2.30 |                 301 / 337 |
| 80 × 80   |    6,561 |         1.96 |      5.24 |                 301 / 359 |
| 160 × 160 |   25,921 |         3.44 |      40.0 |                 301 / 389 |

The skirt demo scene: 1.9 ms without, 3.0 ms with. The search looks up to 3 cm ahead whatever the
mesh, so on fine meshes each vertex scans many more triangles (about 760 at 6 mm): garment meshes
of a few thousand vertices are fine, very fine meshes need work (milestone 6). The first version of
the candidate search ran one thread per vertex over all 27 cells and took 4.3 ms on the skirt;
splitting it over 32 threads per vertex brought it to 3.0.

### Demo and learning site, checked by eye

The new skirt scene (`?scene=skirt`) leans and folds in a 1.2 m/s breeze without passing through
itself, at 112 fps; the panel's self-collision checkbox shows the difference. The learning site's
chapter 11 explorer runs both small skirts on the CPU in the page (about 17 ms per frame in node).

## Bending per region and extra bending passes (Dec 13, 2026)

**Device:** Apple M1 Pro, macOS 15, Chrome 159, WebGPU.

- GPU against CPU, flag in gusty wind with 3 bending passes and 20× bending, 0.1 s: within 2.4 µm.
- CPU (`test/regions.test.ts`), 12 cm strip: 3× `bendScale` droops 7.0 cm against 9.1 cm; a mask on
  half an arch keeps 101 % of that half's bend while the other half keeps 1.6 %; 4 bending passes
  take 1e-3 N·m on 1 cm triangles from 8.5 to 6.0 cm droop.
- Reach, 12 cm strip, 140 g/m²: 1 and 2 cm triangles agree within millimeters up to 1e-4 N·m.

## Milestone 3: collisions and interaction (Dec 13, 2026)

**Device:** Apple M1 Pro, macOS 15, Chrome 159, WebGPU.

### GPU against the CPU reference (`e2e/agreement.e2e.ts`)

| Scene                                      | Horizon | Largest difference | Mean difference |
| ------------------------------------------ | ------- | ------------------ | --------------- |
| Drape: cloth lands on a ball (plus floor)  | 0.35 s  | 3.8 mm             | 0.11 mm         |
| Towel on a rail, a corner dragged by 27 cm | 0.33 s  | 1.3 mm             | 0.03 mm         |

Earlier scenes unchanged (square and flag within 5 µm). Contact is a branch (in or out, stick or
slide), so rounding can send the odd vertex down the other one; the cloth as a whole agrees to a
tenth of a millimeter. The tests bound the mean at 0.5 mm and the largest at 1 cm.

### Physics (CPU reference, `test/collisions.test.ts`)

- Floor: a dropped cloth rests at exactly its thickness (3 mm), never below.
- Ball: never entered while draping.
- Slope at 25° (learning site explorer): slides at friction 0.44, holds at 0.47; Coulomb's limit
  is tan 25° = 0.466.
- Long-range attachments: a 60 cm square let go level, held by two corners, ends stretched 20 % near
  its corners without them, 2.9 % with them (learning site explorer); hung by its top edge, the hem
  sags under 2 mm at 600 substeps/s.
- Grab: the held vertex follows its target; let go, it keeps its velocity; a pin moved by a grab
  stays where it was left.

### Demo, checked by eye

Square, flag, drape and the new towel-over-a-rail scene render on WebGPU (fps 110–120 in the e2e,
headed Chrome; 175–181 dispatches per frame at 120 Hz). The drape settles over the ball in four hanging
corners with soft folds; where folds meet, the cloth crosses itself (no self-collision until
milestone 4). The towel hangs in two layers over the rail and holds. Dragging the hanging square's
hem with the mouse lifts it, and it drops back when let go (`e2e/demo.e2e.ts`).

## Milestone 2: the core solver (Dec 13, 2026)

**Device:** Apple M1 Pro, macOS 15, Chrome 159, WebGPU.

### GPU against the CPU reference (`e2e/agreement.e2e.ts`)

| Scene                           | Horizon | Largest difference | Mean difference |
| ------------------------------- | ------: | -----------------: | --------------: |
| Square, two corners pinned      |   0.1 s |             3.2 µm |          1.2 µm |
| Square, two corners pinned      |     2 s |             8.5 µm |          6.9 µm |
| Flag in gusty wind (4 m/s, 0.6) |   0.1 s |             2.7 µm |          0.8 µm |

Both run the same passes in the same order on the same float32 data; only rounding differs (the
GPU may fuse multiply-adds and has its own `sin`).

### Frame cost (`e2e/timing.e2e.ts`)

A 60 Hz frame (10 substeps) of a square cloth hanging from its top edge in a gusty 3 m/s wind; GPU
time per frame measured over 240 frames. "One dispatch per kind" solves every stretch constraint
in one dispatch and every bending constraint in another: neighbors race so the result is wrong, but
the timing is the floor a Jacobi solver (no colors) could reach.

| Cloth     | Vertices | Dispatches/frame | Colored (ms) | One dispatch per kind (ms) |
| --------- | -------: | ---------------: | -----------: | -------------------------: |
| 20 × 20   |      441 |              281 |         1.23 |                       0.25 |
| 40 × 40   |    1,681 |              291 |         1.33 |                       0.28 |
| 80 × 80   |    6,561 |              291 |         1.53 |                       0.46 |
| 160 × 160 |   25,921 |              291 |         2.95 |                       1.73 |

About 4 µs per dispatch. **Decision:** keep graph coloring. Jacobi could save at most about 1 ms
per frame at garment sizes, and converges more slowly. Bending needs 17–18 colors on a grid against
8 for stretch; a better coloring order could save about 0.5 ms. Revisit on phones (milestone 6).

### Physics (CPU reference, `test/physics.test.ts`)

Measured on a 1 m square, 20 × 20 cells, default material:

- Hanging from its top edge: at rest within 5 s (mean speed 0.08 mm/s); edges stretched 0.4% on
  average, 3.1% at most (next to the pins).
- Convergence (without long-range attachments): the hem sags 2.8 cm at 300 substeps/s, 0.8 cm at
  600, 0.2 cm at 1200. With them (milestone 3) it sags under 2 mm at 600.
- Hanging from two corners: each second's peak energy below the last; 0.5 cm/s after 10 s.
- Bias against straight grain (shear 1 N/m): the bias hem hangs 5.9 cm lower.
- Wind 4 m/s, gustiness 0.6: the hem streams out about 1 m downwind and keeps moving; 8 s after the
  wind stops, 1.3 cm/s.

**Known limit (bending):** a 12 cm strip held flat over 2 cm droops alike with 2 cm and 1 cm
triangles up to a bending stiffness of about 3·10⁻⁵ N·m; stiffer, finer meshes droop more, and
with 5 mm triangles it hangs at any stiffness. One Gauss–Seidel pass per substep can't carry a
bending moment along many stiff hinges. Ten times the substeps narrows the gap. Fine for the target
fabrics (satin, silk, chiffon, jersey: 10⁻⁷ to 10⁻⁵ N·m) at garment resolutions.

### Bending calibration

The Discrete Shells hinge weight `3|e|²/(A₁+A₂)` gave three times the plate's bending energy on
rolled cylinders (equilateral meshes, every orientation). Veil now uses `|e|²/(A₁+A₂)`, so the
bending stiffness is the plate's N·m (`src/model/bending.test.ts`). Regular grids remain
anisotropic: exact along the grid lines, 1.5 times stiffer along the diagonals.

### Demo, checked by eye

Hanging square, flag in the wind and drape scenes render with fps above 20 under the e2e (headed
Chrome, other GPU work on the machine). Screenshots in `test-report/` (not committed).

## Milestone 1: scaffold (Dec 13, 2026)

Apple M1 Pro, Chrome: free fall agrees GPU against CPU within 1e-4 m after 60 frames; every demo
scene renders.
