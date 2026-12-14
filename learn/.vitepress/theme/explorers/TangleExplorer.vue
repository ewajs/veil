<script setup lang="ts">
// Two sheets, a patch of the upper one already pulled through the lower one, with or without
// untangling; counts the crossing edges and when they came apart. Veil's CPU solver.
import { ref } from 'vue';
import { tangleCrossings, tangleSheets } from '../../learn/tangle';
import { useClothSim } from '../useClothSim';

const canvas = ref<HTMLCanvasElement | null>(null);
const untangle = ref(true);
const count = ref(0);
const apart = ref<number | null>(null);
let specs = tangleSheets();
const sim = useClothSim(
  canvas,
  () => {
    specs = tangleSheets();
    apart.value = null;
    count.value = tangleCrossings(
      specs,
      specs.map((s) => s.positions),
    );
    return {
      cloths: [
        { spec: specs[0], color: [74, 136, 200] },
        { spec: specs[1], color: [200, 83, 107] },
      ],
      options: { gravity: [0, 0, 0], untangle: untangle.value },
    };
  },
  [
    { view: 'oblique', frame: { x: [-0.2, 0.2], y: [0.9, 1.08] }, label: 'From above' },
    { view: 'front', frame: { x: [-0.14, 0.14], y: [0.95, 1.03] }, label: 'Edge on' },
  ],
  (s) => {
    const p = [0, 1].map((i) => s.positions(i));
    if (!p[0] || !p[1]) return;
    count.value = tangleCrossings(specs, p as Float32Array[]);
    if (count.value === 0 && apart.value === null) apart.value = s.time.value;
  },
);
</script>

<template>
  <section class="explorer" aria-label="Explore: untangling layers that crossed">
    <h4>Explore: a patch pulled through another sheet</h4>
    <div class="explorer-controls">
      <label>
        <input v-model="untangle" type="checkbox" @change="sim.restart()" />
        Untangling
      </label>
      <button type="button" class="explorer-button" @click="sim.restart()">
        Pull it through again
      </button>
    </div>
    <canvas ref="canvas" width="1200" height="520" />
    <div class="explorer-readout">
      <span
        >Edges through the other sheet: <b>{{ count }}</b></span
      >
      <span v-if="apart !== null"
        >apart after <b>{{ (apart * 1000).toFixed(0) }} ms</b></span
      >
    </div>
    <p class="explorer-note">
      Two sheets 8 mm apart, held all around, without gravity. A patch in the middle of the red one
      starts pulled 3 cm down through the blue one, as if a hand had yanked it through too fast for
      self-collision to catch. Self-collision alone keeps every point on the side it was on, so the
      patch stays below and the crossing never comes undone: turn untangling off to see it. With
      untangling, the points around the crossing are pushed to shrink the line where the sheets cut
      each other, a millimeter per substep, and the patch comes back up through the hole it made.
    </p>
  </section>
</template>
