/**
 * Runs a small scene on Veil's CPU solver in real time and draws it on a canvas, for the guide's
 * cloth explorers. It only runs while the canvas is on screen, and restarts when asked (a slider
 * that changes the fabric rebuilds the scene).
 */
import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';
import { createCpuWorld, type CpuWorld } from '../../../src/cpu/CpuWorld';
import type { ClothHandle, ClothSpec, WorldOptions } from '../../../src/types';
import { drawMeshes, type Frame, type View } from '../learn/draw';

/** One cloth of a scene, with the color it is drawn in. */
export interface SimCloth {
  readonly spec: ClothSpec;
  readonly color: readonly [number, number, number];
}

/** What a scene is made of. */
export interface SimScene {
  readonly cloths: readonly SimCloth[];
  readonly options?: WorldOptions;
  /** Called on the fresh world before the first step (set the wind here). */
  readonly prepare?: (world: CpuWorld) => void;
}

/** One panel of the canvas: a view and the window of world space it shows. */
export interface SimPanel {
  readonly view: View;
  readonly frame: Frame;
  readonly label?: string;
}

/** What {@link useClothSim} gives back. */
export interface ClothSim {
  /** Simulated seconds since the last restart. */
  readonly time: Ref<number>;
  /** Rebuilds the scene from scratch. */
  restart(): void;
  /** The world, for wind changes and readouts (null before mount). */
  world(): CpuWorld | null;
  /** Current positions of cloth `i` of the scene. */
  positions(i: number): Float32Array | null;
}

/** Frame length the explorers step with, seconds. */
const FRAME = 1 / 60;

/**
 * Steps `scene()` every animation frame and draws it into `canvas`, one panel per entry of
 * `panels`, side by side. `onFrame` runs after each step (update readouts there).
 */
export function useClothSim(
  canvas: Ref<HTMLCanvasElement | null>,
  scene: () => SimScene,
  panels: readonly SimPanel[],
  onFrame?: (sim: ClothSim) => void,
): ClothSim {
  const time = ref(0);
  let world: CpuWorld | null = null;
  let handles: ClothHandle[] = [];
  let current: SimScene | null = null;
  let raf = 0;
  let visible = false;
  let observer: IntersectionObserver | null = null;

  const sim: ClothSim = {
    time,
    restart() {
      current = scene();
      world = createCpuWorld(current.options);
      handles = current.cloths.map((c) => world!.addCloth(c.spec));
      current.prepare?.(world);
      time.value = 0;
      draw();
    },
    world: () => world,
    positions: (i) => (world && handles[i] ? world.positions(handles[i]) : null),
  };

  function draw(): void {
    const el = canvas.value;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || !world || !current) return;
    const style = getComputedStyle(el);
    const background = style.getPropertyValue('--vp-c-bg').trim() || '#fff';
    const text = style.getPropertyValue('--vp-c-text-2').trim() || '#666';
    const width = el.width / panels.length;
    const meshes = current.cloths.map((c, i) => ({
      positions: world!.positions(handles[i]),
      triangles: c.spec.triangles,
      color: c.color,
    }));
    panels.forEach((panel, i) => {
      const left = i * width;
      drawMeshes(
        ctx,
        { left, width, height: el.height },
        panel.view,
        panel.frame,
        meshes,
        background,
      );
      if (panel.label) {
        ctx.fillStyle = text;
        ctx.font = `${Math.round(el.height / 22)}px sans-serif`;
        ctx.fillText(panel.label, left + 10, el.height / 14);
      }
    });
  }

  function loop(): void {
    raf = requestAnimationFrame(loop);
    if (!visible || !world) return;
    world.step(FRAME);
    time.value += FRAME;
    onFrame?.(sim);
    draw();
  }

  onMounted(() => {
    sim.restart();
    observer = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
    });
    if (canvas.value) observer.observe(canvas.value);
    raf = requestAnimationFrame(loop);
  });
  onBeforeUnmount(() => {
    cancelAnimationFrame(raf);
    observer?.disconnect();
  });
  return sim;
}
