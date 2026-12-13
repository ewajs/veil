<script setup lang="ts">
// Energy of a cloth swinging from two corners, for several damping settings.
import { computed, ref } from 'vue';
import LinePlot from '../LinePlot.vue';
import { swingEnergy } from '../../learn/energy';

const SECONDS = 6;
const damping = ref(0.3);
const air = ref(true);
const run = computed(() =>
  swingEnergy(
    { damping: damping.value, drag: air.value ? 1 : 0, lift: air.value ? 0.5 : 0 },
    SECONDS,
  ),
);
const toMilli = (pts: readonly (readonly [number, number])[]) =>
  pts.map(([t, e]) => [t, e * 1000] as const);
</script>

<template>
  <section class="explorer" aria-label="Explore: a swinging cloth comes to rest">
    <h4>Explore: a swinging cloth comes to rest</h4>
    <div class="explorer-controls">
      <label>
        Damping
        <input v-model.number="damping" type="range" min="0" max="3" step="0.05" />
        <output>{{ damping.toFixed(2) }} /s</output>
      </label>
      <label><input v-model="air" type="checkbox" /> Air drag</label>
    </div>
    <LinePlot
      x-label="Time (s)"
      y-label="Energy (mJ)"
      :y-min="0"
      :series="[
        {
          label: 'Total (motion + height)',
          points: toMilli(run.total),
          color: 'var(--vp-c-brand-1)',
        },
        { label: 'Motion only', points: toMilli(run.kinetic), color: '#4a88c8' },
      ]"
    />
    <div class="explorer-readout">
      <span
        >Mean speed after {{ SECONDS }} s: <b>{{ (run.finalSpeed * 100).toFixed(1) }} cm/s</b></span
      >
    </div>
    <p class="explorer-note">
      A 60 cm square dropped from flat, hanging by its two top corners (Veil's CPU solver, 10 × 10
      cells). The total starts high and only ever goes down: the solver never creates energy. Set
      damping to 0 and turn off the air: it still goes down, because the constraints' own damping
      and the small steps lose a little each swing, but it takes much longer to settle.
    </p>
  </section>
</template>
