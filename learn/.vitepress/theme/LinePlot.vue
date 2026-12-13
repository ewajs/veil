<script setup lang="ts">
// A small SVG line plot for the explorers: axes with round ticks, one line per series, a legend.
import { computed } from 'vue';
import { niceTicks, type Point } from '../learn/plot';

/** One plotted line. */
export interface Series {
  readonly label: string;
  readonly points: readonly Point[];
  /** CSS color. */
  readonly color: string;
  readonly dashed?: boolean;
}

const props = withDefaults(
  defineProps<{
    series: readonly Series[];
    xLabel: string;
    yLabel: string;
    yMin?: number;
    yMax?: number;
    height?: number;
  }>(),
  { height: 240 },
);

const W = 640;
const M = { left: 52, right: 16, top: 14, bottom: 40 };
const H = computed(() => props.height);

const all = computed(() => props.series.flatMap((s) => s.points));
const xDomain = computed(() => {
  const xs = all.value.map((p) => p[0]);
  return [Math.min(...xs), Math.max(...xs)] as const;
});
const yDomain = computed(() => {
  const ys = all.value.map((p) => p[1]).filter(Number.isFinite);
  const lo = props.yMin ?? Math.min(...ys);
  const hi = props.yMax ?? Math.max(...ys);
  return hi - lo < 1e-9 ? ([lo - 1, hi + 1] as const) : ([lo, hi] as const);
});
// Rounded to 0.1 px so server-rendered and hydrated markup match exactly.
const round = (v: number) => Math.round(v * 10) / 10;
const sx = (v: number) =>
  round(
    M.left +
      ((v - xDomain.value[0]) / (xDomain.value[1] - xDomain.value[0] || 1)) *
        (W - M.left - M.right),
  );
const sy = (v: number) => {
  const [lo, hi] = yDomain.value;
  const clamped = Math.min(hi, Math.max(lo, v));
  return round(H.value - M.bottom - ((clamped - lo) / (hi - lo)) * (H.value - M.top - M.bottom));
};
const xTicks = computed(() => niceTicks(xDomain.value[0], xDomain.value[1], 6));
const yTicks = computed(() => niceTicks(yDomain.value[0], yDomain.value[1], 4));
const paths = computed(() =>
  props.series.map((s) => ({
    ...s,
    d: s.points
      .filter((p) => Number.isFinite(p[1]))
      .map((p, i) => `${i ? 'L' : 'M'}${sx(p[0])},${sy(p[1])}`)
      .join(''),
  })),
);
const fmt = (v: number) =>
  Math.abs(v) >= 1000 || (v !== 0 && Math.abs(v) < 0.01) ? v.toExponential(0) : String(v);
</script>

<template>
  <figure class="line-plot">
    <svg :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="`${yLabel} against ${xLabel}`">
      <g class="grid">
        <line
          v-for="t in yTicks"
          :key="`y${t}`"
          :x1="M.left"
          :x2="W - M.right"
          :y1="sy(t)"
          :y2="sy(t)"
        />
      </g>
      <g class="ticks">
        <text
          v-for="t in xTicks"
          :key="`x${t}`"
          :x="sx(t)"
          :y="H - M.bottom + 18"
          text-anchor="middle"
        >
          {{ fmt(t) }}
        </text>
        <text v-for="t in yTicks" :key="`yt${t}`" :x="M.left - 8" :y="sy(t) + 4" text-anchor="end">
          {{ fmt(t) }}
        </text>
        <text :x="(M.left + W - M.right) / 2" :y="H - 6" text-anchor="middle" class="axis-label">
          {{ xLabel }}
        </text>
        <text
          :x="14"
          :y="(M.top + H - M.bottom) / 2"
          text-anchor="middle"
          class="axis-label"
          :transform="`rotate(-90 14 ${(M.top + H - M.bottom) / 2})`"
        >
          {{ yLabel }}
        </text>
      </g>
      <path
        v-for="p in paths"
        :key="p.label"
        :d="p.d"
        fill="none"
        :stroke="p.color"
        stroke-width="2"
        :stroke-dasharray="p.dashed ? '5 4' : undefined"
        stroke-linejoin="round"
      />
    </svg>
    <figcaption v-if="series.length > 1" class="legend">
      <span v-for="s in series" :key="s.label">
        <i :style="{ background: s.color }" />{{ s.label }}
      </span>
    </figcaption>
  </figure>
</template>

<style scoped>
.line-plot {
  margin: 0;
}
.grid line {
  stroke: var(--vp-c-divider);
}
.ticks text {
  font-size: 12px;
  fill: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}
.axis-label {
  fill: var(--vp-c-text-1);
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin-top: 4px;
  font-size: 13px;
  color: var(--vp-c-text-2);
}
.legend i {
  display: inline-block;
  width: 14px;
  height: 3px;
  margin-right: 6px;
  vertical-align: middle;
  border-radius: 2px;
}
</style>
