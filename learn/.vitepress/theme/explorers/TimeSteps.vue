<script setup lang="ts">
// Explicit against semi-implicit Euler on a mass on a spring: one gains energy, the other doesn't.
import { computed, ref } from 'vue';
import LinePlot from '../LinePlot.vue';
import { oscillate } from '../../learn/oscillator';

const step = ref(0.03);
const duration = 10;
const k = 4 * Math.PI ** 2; // one swing per second
const explicit = computed(() => oscillate('explicit', k, step.value, duration));
const semi = computed(() => oscillate('semi-implicit', k, step.value, duration));
const finalEnergy = (run: { energy: readonly (readonly [number, number])[] }) =>
  run.energy[run.energy.length - 1][1];
</script>

<template>
  <section class="explorer" aria-label="Explore: two ways to step a spring">
    <h4>Explore: two ways to step a spring</h4>
    <div class="explorer-controls">
      <label>
        Step
        <input v-model.number="step" type="range" min="0.002" max="0.08" step="0.002" />
        <output>{{ (step * 1000).toFixed(0) }} ms</output>
      </label>
    </div>
    <LinePlot
      x-label="Time (s)"
      y-label="Position (m)"
      :y-min="-3"
      :y-max="3"
      :series="[
        { label: 'Exact', points: explicit.exact, color: 'var(--vp-c-text-3)', dashed: true },
        { label: 'Explicit Euler', points: explicit.position, color: '#e8964a' },
        { label: 'Semi-implicit Euler', points: semi.position, color: 'var(--vp-c-brand-1)' },
      ]"
    />
    <div class="explorer-readout">
      <span
        >Energy after {{ duration }} s, explicit:
        <b>{{ (finalEnergy(explicit) * 100).toFixed(0) }}%</b></span
      >
      <span
        >semi-implicit: <b>{{ (finalEnergy(semi) * 100).toFixed(0) }}%</b></span
      >
    </div>
    <p class="explorer-note">
      A 1 kg mass on a spring that swings once per second, released from 1 m. The exact answer
      swings forever between +1 and −1. Make the step larger and watch explicit Euler spiral
      outwards.
    </p>
  </section>
</template>
