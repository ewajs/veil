<script setup lang="ts">
// A hand pinches the left sheet as one vertex, then the right one as a patch (world.grab with a
// radius), pulling each towards the viewer. Veil's CPU solver.
import { ref } from 'vue';
import { PinchHand, pinchSheet, tentLag } from '../../learn/pinch';
import { useClothSim } from '../useClothSim';

const canvas = ref<HTMLCanvasElement | null>(null);
const radius = ref(0.05);
const lags = ref([0, 0]);
let hand: PinchHand | null = null;
const sim = useClothSim(
  canvas,
  () => ({
    cloths: [
      { spec: pinchSheet(-0.2), color: [200, 83, 107] },
      { spec: pinchSheet(0.2), color: [74, 136, 200] },
    ],
    prepare: (world) => {
      hand = new PinchHand(world, [sim.handle(0)!, sim.handle(1)!], radius.value);
    },
  }),
  [{ view: 'oblique', frame: { x: [-0.5, 0.55], y: [0.9, 1.45] } }],
  (s) => {
    const sheet = PinchHand.sheetAt(s.time.value);
    if (sheet >= 0) {
      const p = s.positions(sheet);
      if (p) lags.value[sheet] = tentLag(p);
    }
    hand?.update(s.time.value);
  },
);
</script>

<template>
  <section class="explorer" aria-label="Explore: pinching one point or a patch">
    <h4>Explore: one vertex held (left) and a patch (right)</h4>
    <div class="explorer-controls">
      <label>
        Patch radius, right sheet
        <input
          v-model.number="radius"
          type="range"
          min="0"
          max="0.1"
          step="0.01"
          @change="sim.restart()"
        />
        <output>{{ (radius * 100).toFixed(0) }} cm</output>
      </label>
    </div>
    <canvas ref="canvas" width="1200" height="640" />
    <div class="explorer-readout">
      <span
        >Fabric beside the hand lags behind it, left:
        <b>{{ (lags[0] * 100).toFixed(1) }} cm</b></span
      >
      <span
        >right: <b>{{ (lags[1] * 100).toFixed(1) }} cm</b></span
      >
    </div>
    <p class="explorer-note">
      Two 30 cm sheets of 2 cm triangles, hanging from their top corners. A hand takes the middle of
      the left one and pulls it 12 cm towards you, holds it, lets go; then the same on the right. On
      the left the hand holds one vertex: the fabric around it is pulled into a sharp point. On the
      right it holds every vertex within the radius, each where it sat relative to the hand, firmly
      near the middle and softly towards the edge, as fingers would. The readout is how far the four
      vertices next to the hand trail behind it.
    </p>
  </section>
</template>
