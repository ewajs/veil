<script setup lang="ts">
// A hanging chain solved by PBD or XPBD: how much it stretches depends on the method, the substeps
// and the iterations.
import { computed, ref } from 'vue';
import LinePlot from '../LinePlot.vue';
import { restStretch, simulateChain, type ChainMethod } from '../../learn/chain';

const LINKS = 20;
const DURATION = 4;

const method = ref<ChainMethod>('xpbd');
const substeps = ref(10);
const iterations = ref(1);
const pbdStiffness = ref(1);
/** log₁₀ of each link's stiffness in N/m (XPBD). */
const stiffnessLog = ref(2);

const compliance = computed(() => 1 / 10 ** stiffnessLog.value);
const run = computed(() =>
  simulateChain({
    method: method.value,
    links: LINKS,
    substeps: substeps.value,
    iterations: iterations.value,
    stiffness: pbdStiffness.value,
    compliance: compliance.value,
    duration: DURATION,
  }),
);
const ideal = computed(() => restStretch(LINKS, compliance.value));
const series = computed(() => {
  const s = [{ label: 'Simulated', points: run.value.stretch, color: 'var(--vp-c-brand-1)' }];
  if (method.value === 'xpbd') {
    s.push({
      label: 'What the stiffness asks for',
      points: [
        [0, ideal.value],
        [DURATION, ideal.value],
      ],
      color: 'var(--vp-c-text-3)',
      dashed: true,
    } as (typeof s)[number]);
  }
  return s;
});
</script>

<template>
  <section class="explorer" aria-label="Explore: a hanging chain">
    <h4>Explore: a hanging chain of {{ LINKS }} links</h4>
    <div class="explorer-controls">
      <label><input v-model="method" type="radio" value="pbd" /> PBD</label>
      <label><input v-model="method" type="radio" value="xpbd" /> XPBD</label>
      <label>
        Substeps per frame
        <input v-model.number="substeps" type="range" min="1" max="40" step="1" />
        <output>{{ substeps }}</output>
      </label>
      <label>
        Iterations per substep
        <input v-model.number="iterations" type="range" min="1" max="20" step="1" />
        <output>{{ iterations }}</output>
      </label>
      <label v-if="method === 'pbd'">
        Stiffness (per iteration)
        <input v-model.number="pbdStiffness" type="range" min="0.05" max="1" step="0.05" />
        <output>{{ pbdStiffness.toFixed(2) }}</output>
      </label>
      <label v-else>
        Link stiffness
        <input v-model.number="stiffnessLog" type="range" min="0" max="5" step="0.1" />
        <output>{{ Math.round(10 ** stiffnessLog).toLocaleString('en') }} N/m</output>
      </label>
    </div>
    <LinePlot x-label="Time (s)" y-label="Stretch (%)" :y-min="0" :series="series" />
    <div class="explorer-readout">
      <span
        >Stretch after {{ DURATION }} s: <b>{{ run.finalStretch.toFixed(2) }}%</b></span
      >
      <span v-if="method === 'xpbd'"
        >the stiffness asks for: <b>{{ ideal.toFixed(2) }}%</b></span
      >
      <span
        >work per frame: <b>{{ substeps * iterations }}</b> passes over the chain</span
      >
    </div>
    <p class="explorer-note">
      Twenty 10 g masses 5 cm apart, hanging from the top one, released at rest length. Try PBD at
      stiffness 1 with 1 substep and change the iterations: the chain gets stiffer although you
      didn't touch its stiffness. Then XPBD with a soft link (100 N/m): the simulation lands on the
      dashed line whatever the substeps. Finally, a very stiff link (100,000 N/m): compare 2
      substeps × 10 iterations with 20 substeps × 1 iteration. Same work, very different stretch.
    </p>
  </section>
</template>
