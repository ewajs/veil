<script setup lang="ts">
// A cloth lying on a slope: it holds or slides depending on friction, on Veil's CPU solver.
import { computed, ref } from 'vue';
import { clothOnSlope, slid, slope, slopeBoard } from '../../learn/contact';
import { useClothSim } from '../useClothSim';

const ANGLE_DEG = 25;
const ANGLE = (ANGLE_DEG * Math.PI) / 180;
/** How far down the slope the board is drawn; past it, the cloth is dropped again. */
const BOARD = 1.1;
const canvas = ref<HTMLCanvasElement | null>(null);
const friction = ref(0.3);
const distance = ref(0);
const threshold = Math.tan(ANGLE);
const verdict = computed(() => (friction.value >= threshold ? 'holds' : 'slides'));

let spec = clothOnSlope(ANGLE, friction.value);
const sim = useClothSim(
  canvas,
  () => {
    spec = clothOnSlope(ANGLE, friction.value);
    return {
      cloths: [{ spec, color: [200, 83, 107] }],
      props: [slopeBoard(ANGLE, BOARD, [185, 180, 170])],
      prepare: (world) => world.addCollider(slope(ANGLE, friction.value)),
    };
  },
  [{ view: 'oblique', frame: { x: [-0.45, 1.0], y: [0.35, 1.2] } }],
  (s) => {
    const p = s.positions(0);
    if (!p) return;
    distance.value = slid(spec, p, ANGLE);
    if (distance.value > BOARD - 0.4) s.restart();
  },
);
</script>

<template>
  <section class="explorer" aria-label="Explore: friction on a slope">
    <h4>Explore: friction on a slope</h4>
    <div class="explorer-controls">
      <label>
        Friction
        <input
          v-model.number="friction"
          type="range"
          min="0"
          max="1"
          step="0.01"
          @change="sim.restart()"
        />
        <output>{{ friction.toFixed(2) }}</output>
      </label>
      <button type="button" class="explorer-button" @click="sim.restart()">Drop again</button>
    </div>
    <canvas ref="canvas" width="1200" height="700" />
    <div class="explorer-readout">
      <span
        >Slid: <b>{{ (distance * 100).toFixed(1) }} cm</b></span
      >
      <span
        >Coulomb says it <b>{{ verdict }}</b> (holds from {{ threshold.toFixed(2) }})</span
      >
    </div>
    <p class="explorer-note">
      A 30 cm square laid on a board tilted {{ ANGLE_DEG }}°. The friction shown is what the cloth
      and the board have together. A block on a slope holds when friction is at least the slope's
      tangent, here tan {{ ANGLE_DEG }}° = {{ threshold.toFixed(2) }}, and the cloth does the same:
      at 0.44 it slides, at 0.47 it stays. Below that it slides faster the less friction there is
      (the air holds it back a little too).
    </p>
  </section>
</template>
