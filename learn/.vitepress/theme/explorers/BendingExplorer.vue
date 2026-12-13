<script setup lang="ts">
// A strip sticking out over an edge: how far it droops shows its bending stiffness. Also shows the
// limit of one iteration per substep: on a fine mesh, very stiff bending comes out softer.
import { computed, ref } from 'vue';
import { cantileverStrip, lowestPoint, STRIP } from '../../learn/scenes';
import { useClothSim } from '../useClothSim';

const canvas = ref<HTMLCanvasElement | null>(null);
/** log₁₀ of the bending stiffness, N·m. */
const bendingLog = ref(-4);
const cells = ref(12);
const droop = ref(0);

/** Areal density used here, kg/m² (the default fabric). */
const DENSITY = 0.1;
const free = STRIP.length - STRIP.clamp;
/**
 * Bending length `(B / (ρ g))^(1/3)`: the fabric's own scale. A strip much longer than it hangs
 * nearly straight down; much shorter, it barely droops.
 */
const bendingLength = computed(() => Math.cbrt(10 ** bendingLog.value / (DENSITY * 9.81)) * 100);

const sim = useClothSim(
  canvas,
  () => ({
    cloths: [
      {
        spec: cantileverStrip(cells.value, {
          bendCompliance: 1 / 10 ** bendingLog.value,
          damping: 3,
        }),
        color: [200, 83, 107],
      },
    ],
  }),
  // The strip lies along +x, so looking down −z shows it from the side.
  [{ view: 'front', frame: { x: [-0.04, 0.17], y: [0.875, 1.015] } }],
  (s) => {
    const p = s.positions(0);
    if (p) droop.value = (1 - lowestPoint(p)) * 100;
  },
);
</script>

<template>
  <section class="explorer" aria-label="Explore: bending stiffness">
    <h4>Explore: a strip over an edge</h4>
    <div class="explorer-controls">
      <label>
        Bending stiffness
        <input
          v-model.number="bendingLog"
          type="range"
          min="-7"
          max="-3"
          step="0.25"
          @change="sim.restart()"
        />
        <output
          >10<sup>{{ bendingLog }}</sup> N·m</output
        >
      </label>
      <label>
        Mesh cells along the strip
        <select v-model.number="cells" @change="sim.restart()">
          <option :value="6">6 (2 cm triangles)</option>
          <option :value="12">12 (1 cm)</option>
          <option :value="24">24 (5 mm)</option>
        </select>
      </label>
    </div>
    <canvas ref="canvas" width="1200" height="800" />
    <div class="explorer-readout">
      <span
        >Tip droop: <b>{{ droop.toFixed(1) }} cm</b> of {{ (free * 100).toFixed(0) }} cm</span
      >
      <span
        >bending length: <b>{{ bendingLength.toFixed(1) }} cm</b></span
      >
    </div>
    <p class="explorer-note">
      A 12 cm strip of 100 g/m² fabric, held flat over its first 2 cm, seen from the side. Satin is
      around 10<sup>−6</sup> N·m, cotton 10<sup>−5</sup>, denim 10<sup>−4</sup>. A strip much longer
      than its bending length hangs nearly straight down; one about as long sticks out. Compare the
      6 and 12 cell meshes: up to about 3·10<sup>−5</sup> N·m they droop alike, which is what the
      hinge weight is for. Stiffer than that, the finer mesh droops more, and the 5 mm mesh hangs
      whatever you choose: with one iteration per substep, a fine mesh can only be so stiff against
      bending (the chapter explains why).
    </p>
  </section>
</template>
