<script setup lang="ts">
// Two small skirts in a breeze, without (left) and with self-collision (right), counting the edges
// that pass through each. Veil's CPU solver.
import { ref } from 'vue';
import { crossings, LAYERS_WIND, smallSkirt } from '../../learn/layers';
import { useClothSim } from '../useClothSim';

/** Frames between crossing counts (counting is slower than a step). */
const COUNT_EVERY = 6;

const canvas = ref<HTMLCanvasElement | null>(null);
const counts = ref([0, 0]);
let specs = [smallSkirt(-0.16, false), smallSkirt(0.16, true)];
let frame = 0;
const sim = useClothSim(
  canvas,
  () => {
    specs = [smallSkirt(-0.16, false), smallSkirt(0.16, true)];
    frame = 0;
    return {
      cloths: [
        { spec: specs[0], color: [200, 83, 107] },
        { spec: specs[1], color: [74, 136, 200] },
      ],
      prepare: (world) => world.setWind(LAYERS_WIND),
    };
  },
  [{ view: 'oblique', frame: { x: [-0.45, 0.5], y: [0.8, 1.42] } }],
  (s) => {
    if (frame++ % COUNT_EVERY !== 0) return;
    counts.value = [0, 1].map((i) => {
      const p = s.positions(i);
      return p ? crossings(specs[i], p) : 0;
    });
  },
  true,
);
</script>

<template>
  <section class="explorer" aria-label="Explore: a skirt with and without self-collision">
    <h4>Explore: without (left) and with self-collision (right)</h4>
    <div class="explorer-controls">
      <button type="button" class="explorer-button" @click="sim.restart()">Start again</button>
    </div>
    <canvas ref="canvas" width="1200" height="700" />
    <div class="explorer-readout">
      <span
        >Edges through the cloth, without: <b>{{ counts[0] }}</b></span
      >
      <span
        >with: <b>{{ counts[1] }}</b></span
      >
    </div>
    <p class="explorer-note">
      Two little skirts, tubes of fabric held at eight points of the waist, in a gusty breeze
      blowing to the right. The wind presses each skirt's front against its back. On the left,
      nothing stops them: the front passes through the back and the two layers end up tangled in
      each other. On the right, every point keeps its distance from the triangles of the other
      layer. The counts are the edges that pierce a triangle: a few brief ones on the right are
      pokes of a millimeter at the hem, gone a moment later. Grab either skirt and fold it onto
      itself.
    </p>
  </section>
</template>
