<script setup lang="ts">
// The colors Veil gives a grid's constraints: each color is one batch the GPU solves at once.
import { computed, ref } from 'vue';
import { colorGrid } from '../../learn/coloring';

const kind = ref<'stretch' | 'bend'>('stretch');
const cells = ref(8);
/** Show only one color (−1 for all). */
const only = ref(-1);
const grid = computed(() => colorGrid(cells.value, kind.value));

const SIZE = 480;
const PAD = 16;
const x = (v: number) => PAD + (grid.value.positions[v][0] + 0.5) * (SIZE - 2 * PAD);
const y = (v: number) => SIZE - PAD - (grid.value.positions[v][1] + 0.5) * (SIZE - 2 * PAD);
/** Evenly spaced hues, alternating lightness so neighbors in the list differ clearly. */
const color = (c: number) => `hsl(${(c * 137.5) % 360} 62% ${c % 2 ? 48 : 62}%)`;
const visible = (c: number) => only.value < 0 || only.value === c;
</script>

<template>
  <section class="explorer" aria-label="Explore: coloring constraints">
    <h4>Explore: coloring constraints</h4>
    <div class="explorer-controls">
      <label
        ><input v-model="kind" type="radio" value="stretch" @change="only = -1" /> Stretch (one per
        triangle)</label
      >
      <label
        ><input v-model="kind" type="radio" value="bend" @change="only = -1" /> Bending (one per
        inner edge)</label
      >
      <label>
        Cells
        <input v-model.number="cells" type="range" min="2" max="16" step="1" @input="only = -1" />
        <output>{{ cells }} × {{ cells }}</output>
      </label>
      <label>
        Show color
        <input v-model.number="only" type="range" min="-1" :max="grid.colors - 1" step="1" />
        <output>{{ only < 0 ? 'all' : only + 1 }}</output>
      </label>
    </div>
    <svg :viewBox="`0 0 ${SIZE} ${SIZE}`" role="img" aria-label="Grid colored by constraint batch">
      <template v-for="(c, i) in grid.constraints" :key="i">
        <polygon
          v-if="kind === 'stretch'"
          :points="c.vertices.map((v) => `${x(v)},${y(v)}`).join(' ')"
          :fill="visible(c.color) ? color(c.color) : 'transparent'"
          stroke="var(--vp-c-bg)"
          stroke-width="1"
        />
        <line
          v-else-if="visible(c.color)"
          :x1="x(c.vertices[0])"
          :y1="y(c.vertices[0])"
          :x2="x(c.vertices[1])"
          :y2="y(c.vertices[1])"
          :stroke="color(c.color)"
          stroke-width="5"
          stroke-linecap="round"
        />
      </template>
    </svg>
    <div class="explorer-readout">
      <span
        >Colors: <b>{{ grid.colors }}</b> (dispatches per substep for this kind)</span
      >
      <span
        >constraints: <b>{{ grid.constraints.length }}</b></span
      >
    </div>
    <p class="explorer-note">
      Step through the colors one at a time: inside a color, no two constraints touch the same
      vertex, so the GPU can solve all of them at once without two threads writing one vertex. Grow
      the grid: the number of constraints grows with the area, the number of colors hardly moves.
      That number, not the mesh size, is what a frame costs at these sizes.
    </p>
  </section>
</template>
