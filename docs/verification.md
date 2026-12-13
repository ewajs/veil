# Verification

What was checked in a real browser and on which device, newest first. Unit tests run in CI; the
browser tests (`npm run test:e2e`) run locally in headed Chrome, because CI has no GPU.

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
- Convergence: the hem sags 2.8 cm at 300 substeps/s, 0.8 cm at 600, 0.2 cm at 1200. Long-range
  attachments (milestone 3) address the rest.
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
