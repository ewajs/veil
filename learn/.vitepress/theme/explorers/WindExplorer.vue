<script setup lang="ts">
// A flag in the wind on Veil's CPU solver, seen from the front and from above.
import { ref } from 'vue';
import { flag } from '../../learn/scenes';
import { useClothSim } from '../useClothSim';

const canvas = ref<HTMLCanvasElement | null>(null);
const speed = ref(5);
const gustiness = ref(0.6);
const lift = ref(0.5);

const sim = useClothSim(
  canvas,
  () => ({
    cloths: [{ spec: flag(18, 12, { lift: lift.value }), color: [200, 83, 107] }],
    prepare: (world) => world.setWind(wind()),
  }),
  [
    { view: 'front', frame: { x: [-0.1, 1.4], y: [0.6, 2] }, label: 'front' },
    { view: 'top', frame: { x: [-0.1, 1.4], y: [-0.7, 0.7] }, label: 'from above' },
  ],
);

/** Blowing along +x (away from the pole), a little towards the viewer. */
function wind() {
  return { velocity: [speed.value, 0, 0.15 * speed.value] as const, gustiness: gustiness.value };
}
const blow = () => sim.world()?.setWind(wind());
</script>

<template>
  <section class="explorer" aria-label="Explore: a flag in the wind">
    <h4>Explore: a flag in the wind</h4>
    <div class="explorer-controls">
      <label>
        Wind speed
        <input v-model.number="speed" type="range" min="0" max="12" step="0.5" @input="blow" />
        <output>{{ speed.toFixed(1) }} m/s</output>
      </label>
      <label>
        Gustiness
        <input v-model.number="gustiness" type="range" min="0" max="1" step="0.05" @input="blow" />
        <output>{{ gustiness.toFixed(2) }}</output>
      </label>
      <label>
        Lift coefficient
        <input
          v-model.number="lift"
          type="range"
          min="0"
          max="1.5"
          step="0.1"
          @change="sim.restart()"
        />
        <output>{{ lift.toFixed(1) }}</output>
      </label>
    </div>
    <canvas ref="canvas" width="1400" height="660" />
    <p class="explorer-note">
      A 1.2 × 0.8 m flag held at its pole (Veil's CPU solver, 18 × 12 cells). Each triangle feels
      drag along the wind and lift across it, from its own area, its own tilt and how fast the air
      moves past it. Gusts travel down the flag, so different parts are pushed at different times
      and it ripples. With gustiness 0 a steady wind just holds it out; set the speed to 0 and still
      air brakes it as it falls.
    </p>
  </section>
</template>
