/**
 * Runs a small scene on Veil's CPU solver in real time and draws it on a canvas, for the guide's
 * cloth explorers. It only runs while the canvas is on screen, and restarts when asked (a slider
 * that changes the fabric rebuilds the scene).
 */
import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';
import { createCpuWorld, type CpuWorld } from '../../../src/cpu/CpuWorld';
import type { ClothHandle, ClothSpec, WorldOptions } from '../../../src/types';
import {
  drawMeshes,
  project,
  screenMap,
  unproject,
  type Drawable,
  type Frame,
  type View,
} from '../learn/draw';

/** One cloth of a scene, with the color it is drawn in. */
export interface SimCloth {
  readonly spec: ClothSpec;
  readonly color: readonly [number, number, number];
}

/** What a scene is made of. */
export interface SimScene {
  readonly cloths: readonly SimCloth[];
  readonly options?: WorldOptions;
  /** Called on the fresh world before the first step (set the wind or add colliders here). */
  readonly prepare?: (world: CpuWorld) => void;
  /** Still meshes drawn beneath the cloths (a slope, a floor). */
  readonly props?: readonly Drawable[];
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
  /** The world's handle of cloth `i` of the scene (null before mount). */
  handle(i: number): ClothHandle | null;
}

/** Frame length the explorers step with, seconds. */
const FRAME = 1 / 60;
/** How near the pointer a vertex must be to grab it, in canvas pixels. */
const PICK_PIXELS = 24;

/**
 * Steps `scene()` every animation frame and draws it into `canvas`, one panel per entry of
 * `panels`, side by side. `onFrame` runs after each step (update readouts there). With `grabbable`,
 * the pointer can grab a vertex near it and drag it (with `world.grab`, as the demo does).
 */
export function useClothSim(
  canvas: Ref<HTMLCanvasElement | null>,
  scene: () => SimScene,
  panels: readonly SimPanel[],
  onFrame?: (sim: ClothSim) => void,
  grabbable = false,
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
      dragging = null;
      current = scene();
      world = createCpuWorld(current.options);
      handles = current.cloths.map((c) => world!.addCloth(c.spec));
      current.prepare?.(world);
      time.value = 0;
      draw();
    },
    world: () => world,
    positions: (i) => (world && handles[i] ? world.positions(handles[i]) : null),
    handle: (i) => handles[i] ?? null,
  };

  /** The panel under canvas pixel `px`, its pixel map, and the pixel's view coordinates. */
  function panelAt(px: number, py: number) {
    const el = canvas.value!;
    const width = el.width / panels.length;
    const i = Math.min(panels.length - 1, Math.max(0, Math.floor(px / width)));
    const map = screenMap({ left: i * width, width, height: el.height }, panels[i].frame);
    return { panel: panels[i], map, view: map.fromPixels(px, py) };
  }

  /** Canvas pixels of a pointer event. */
  function pixels(e: PointerEvent): [number, number] {
    const el = canvas.value!;
    const rect = el.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) / rect.width) * el.width,
      ((e.clientY - rect.top) / rect.height) * el.height,
    ];
  }

  let dragging: {
    view: View;
    map: ReturnType<typeof screenMap>;
    depth: [number, number, number];
  } | null = null;

  function onDown(e: PointerEvent): void {
    if (!world || !current) return;
    const [px, py] = pixels(e);
    const { panel, map } = panelAt(px, py);
    let best: { cloth: ClothHandle; vertex: number; d: number } | null = null;
    handles.forEach((h, c) => {
      const p = world!.positions(h);
      for (let v = 0; v < p.length / 3; v++) {
        const [sx, sy] = project(panel.view, p[3 * v], p[3 * v + 1], p[3 * v + 2]);
        const [qx, qy] = map.toPixels(sx, sy);
        const d = Math.hypot(qx - px, qy - py);
        if (d < PICK_PIXELS && (!best || d < best.d)) best = { cloth: handles[c], vertex: v, d };
      }
    });
    if (!best) return;
    const { cloth, vertex } = best;
    const p = world.positions(cloth);
    const at: [number, number, number] = [p[3 * vertex], p[3 * vertex + 1], p[3 * vertex + 2]];
    world.grab(cloth, vertex, at);
    dragging = { view: panel.view, map, depth: at };
    canvas.value!.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function onMove(e: PointerEvent): void {
    if (!dragging || !world) return;
    const [px, py] = pixels(e);
    const [sx, sy] = dragging.map.fromPixels(px, py);
    world.moveGrab(unproject(dragging.view, sx, sy, dragging.depth));
  }

  function onUp(): void {
    if (!dragging) return;
    world?.release();
    dragging = null;
  }

  function draw(): void {
    const el = canvas.value;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || !world || !current) return;
    const style = getComputedStyle(el);
    const background = style.getPropertyValue('--vp-c-bg').trim() || '#fff';
    const text = style.getPropertyValue('--vp-c-text-2').trim() || '#666';
    const width = el.width / panels.length;
    const meshes: Drawable[] = current.cloths.map((c, i) => ({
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
        current!.props,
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
    const el = canvas.value;
    if (el) {
      observer.observe(el);
      if (grabbable) {
        el.style.touchAction = 'none';
        el.style.cursor = 'grab';
        el.addEventListener('pointerdown', onDown);
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onUp);
      }
    }
    raf = requestAnimationFrame(loop);
  });
  onBeforeUnmount(() => {
    cancelAnimationFrame(raf);
    observer?.disconnect();
    const el = canvas.value;
    el?.removeEventListener('pointerdown', onDown);
    el?.removeEventListener('pointermove', onMove);
    el?.removeEventListener('pointerup', onUp);
    el?.removeEventListener('pointercancel', onUp);
  });
  return sim;
}
