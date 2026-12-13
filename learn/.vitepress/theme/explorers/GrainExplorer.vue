<script setup lang="ts">
// Two cloths cut from the same fabric, one on the straight grain and one on the bias, hanging side
// by side on Veil's CPU solver.
import { computed, ref } from 'vue';
import { hangingCloth, hemHeight } from '../../learn/scenes';
import { useClothSim } from '../useClothSim';

const CELLS = 14;
const SIZE = 0.6;
const canvas = ref<HTMLCanvasElement | null>(null);
/** log₁₀ of the shear stiffness, N/m. */
const shearLog = ref(-0.5);
const shear = computed(() => 10 ** shearLog.value);
const hems = ref([0, 0]);

// Long-range attachments with 20% slack, so the bias cut is free to lengthen (chapter 10).
const specs = () => [
  {
    ...hangingCloth(CELLS, SIZE, -0.36, { shearCompliance: 1 / shear.value, damping: 1 }),
    attachments: 0.2,
  },
  {
    ...hangingCloth(CELLS, SIZE, 0.36, {
      shearCompliance: 1 / shear.value,
      damping: 1,
      grainAngle: Math.PI / 4,
    }),
    attachments: 0.2,
  },
];
let current = specs();
const sim = useClothSim(
  canvas,
  () => {
    current = specs();
    return {
      cloths: [
        { spec: current[0], color: [200, 83, 107] },
        { spec: current[1], color: [74, 136, 200] },
      ],
    };
  },
  [{ view: 'front', frame: { x: [-0.72, 0.72], y: [0.75, 1.55] } }],
  (s) => {
    hems.value = [0, 1].map((i) => {
      const p = s.positions(i);
      return p ? (0.9 - hemHeight(current[i], p)) * 100 : 0;
    });
  },
);
</script>

<template>
  <section class="explorer" aria-label="Explore: straight grain and bias">
    <h4>Explore: straight grain (left) and bias cut (right)</h4>
    <div class="explorer-controls">
      <label>
        Shear stiffness
        <input
          v-model.number="shearLog"
          type="range"
          min="-1"
          max="2"
          step="0.1"
          @change="sim.restart()"
        />
        <output>{{ shear < 1 ? shear.toFixed(2) : shear.toFixed(0) }} N/m</output>
      </label>
      <button type="button" class="explorer-button" @click="sim.restart()">Drop again</button>
    </div>
    <canvas ref="canvas" width="1200" height="667" />
    <div class="explorer-readout">
      <span
        >Hem drop, straight grain: <b>{{ hems[0].toFixed(1) }} cm</b></span
      >
      <span
        >bias: <b>{{ hems[1].toFixed(1) }} cm</b></span
      >
    </div>
    <p class="explorer-note">
      Two 60 cm squares of the same fabric, each hanging from its top edge. On the left the warp
      runs straight down; on the right it runs at 45°. Warp and weft are stiff (2,000 N/m), so the
      straight-grain cloth barely stretches. On the bias, gravity pulls across the threads and the
      cloth stretches by shearing: lower the shear stiffness and it hangs longer and narrows at the
      waist (about 5 cm longer at 0.3 N/m, 9 cm at 0.1). Raise it to 30 N/m or more and the two hang
      the same.
    </p>
  </section>
</template>
