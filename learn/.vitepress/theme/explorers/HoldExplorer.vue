<script setup lang="ts">
// Two cloths hanging by their top corners, without and with long-range attachments; drag either
// with the pointer. Veil's CPU solver.
import { ref } from 'vue';
import { cornerHang, maxStretch } from '../../learn/holding';
import { useClothSim } from '../useClothSim';

const canvas = ref<HTMLCanvasElement | null>(null);
const stretch = ref([1, 1]);
let specs = [cornerHang(-0.36, false), cornerHang(0.36, true)];
const sim = useClothSim(
  canvas,
  () => {
    specs = [cornerHang(-0.36, false), cornerHang(0.36, true)];
    return {
      cloths: [
        { spec: specs[0], color: [200, 83, 107] },
        { spec: specs[1], color: [74, 136, 200] },
      ],
    };
  },
  [{ view: 'front', frame: { x: [-0.75, 0.75], y: [0.55, 1.6] } }],
  (s) => {
    stretch.value = [0, 1].map((i) => {
      const p = s.positions(i);
      return p ? maxStretch(specs[i], p) : 1;
    });
  },
  true,
);
const percent = (k: number) => ((k - 1) * 100).toFixed(1);
</script>

<template>
  <section class="explorer" aria-label="Explore: holding a cloth by two corners">
    <h4>Explore: without (left) and with long-range attachments (right)</h4>
    <div class="explorer-controls">
      <button type="button" class="explorer-button" @click="sim.restart()">Drop again</button>
    </div>
    <canvas ref="canvas" width="1200" height="840" />
    <div class="explorer-readout">
      <span
        >Most stretched edge, without: <b>{{ percent(stretch[0]) }} %</b></span
      >
      <span
        >with: <b>{{ percent(stretch[1]) }} %</b></span
      >
    </div>
    <p class="explorer-note">
      Two 60 cm squares of the same fabric, held by the two corners of their back edge and let go
      flat, so they swing down. All the weight hangs from two points, and with one pass of the
      constraints per substep the pull reaches the corners too slowly: the left one stretches like
      rubber as it falls, and still about 20 % near its corners once it hangs. The right one has
      long-range attachments, a leash from every point to its nearest pin, and stays within 3 %.
      Grab either cloth and drag it: the point you hold follows the pointer, and the cloth falls
      back when you let go.
    </p>
  </section>
</template>
