<script setup lang="ts">
// Two small skirts in a breeze: the left one's inside catches all the wind, the right one's only
// the share set by the slider (innerWind). Veil's CPU solver.
import { ref } from 'vue';
import { hemDrift, SHELTER_WIND, smallSkirt } from '../../learn/layers';
import { useClothSim } from '../useClothSim';

/** Where the two skirts hang, meters along x. */
const CENTERS = [-0.16, 0.16];
/** Frames over which the readout averages the drift (about a second). */
const AVERAGE_FRAMES = 60;

const canvas = ref<HTMLCanvasElement | null>(null);
const innerWind = ref(0.2);
const drifts = ref([0, 0]);
let history: number[][] = [[], []];
const sim = useClothSim(
  canvas,
  () => {
    history = [[], []];
    return {
      cloths: [
        { spec: smallSkirt(CENTERS[0], true, 1), color: [200, 83, 107] },
        { spec: smallSkirt(CENTERS[1], true, innerWind.value), color: [74, 136, 200] },
      ],
      prepare: (world) => world.setWind(SHELTER_WIND),
    };
  },
  [{ view: 'oblique', frame: { x: [-0.45, 0.6], y: [0.8, 1.42] } }],
  (s) => {
    drifts.value = [0, 1].map((i) => {
      const p = s.positions(i);
      if (!p) return 0;
      const h = history[i];
      h.push(hemDrift(p, CENTERS[i]));
      if (h.length > AVERAGE_FRAMES) h.shift();
      return h.reduce((a, b) => a + b, 0) / h.length;
    });
  },
  true,
);
</script>

<template>
  <section class="explorer" aria-label="Explore: a skirt whose inside is sheltered">
    <h4>Explore: an open inside (left) and a sheltered one (right)</h4>
    <div class="explorer-controls">
      <label>
        Inside wind, right skirt
        <input
          v-model.number="innerWind"
          type="range"
          min="0"
          max="1"
          step="0.05"
          @change="sim.restart()"
        />
        <output>{{ innerWind.toFixed(2) }}</output>
      </label>
      <button type="button" class="explorer-button" @click="sim.restart()">Start again</button>
    </div>
    <canvas ref="canvas" width="1200" height="700" />
    <div class="explorer-readout">
      <span
        >Hem blown downwind, left: <b>{{ (drifts[0] * 100).toFixed(1) }} cm</b></span
      >
      <span
        >right: <b>{{ (drifts[1] * 100).toFixed(1) }} cm</b></span
      >
    </div>
    <p class="explorer-note">
      Two little skirts with self-collision on, held at eight points of the waist, in a breeze
      blowing to the right. The left one's inside catches the wind as fully as its outside, as if
      the air passed through the front to reach the back. The right one's inside catches only the
      share on the slider. The readout is how far each hem has gone downwind, averaged over the last
      second. At 1 the two skirts behave alike; towards 0 the right one blows back less, and its
      back hangs behind its front instead of sailing.
    </p>
  </section>
</template>
