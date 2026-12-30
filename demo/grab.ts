import * as THREE from 'three/webgpu';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { ClothHandle, GpuWorld } from '../src';

/** How close to the pointer's ray a vertex must be to be picked, meters. */
const PICK_RADIUS = 0.05;
/**
 * Radius of the patch a grab holds, meters along the fabric: two triangles of the demo's meshes, a
 * pinch rather than a single point (see `GrabOptions`).
 */
const GRAB_RADIUS = 0.05;

/**
 * Lets the user grab the cloth with the mouse (or a finger) and drag it. Picks the vertex nearest
 * the pointer's ray from the world's latest CPU readback (a frame or two old, plenty for picking),
 * then moves the grab target on a plane facing the camera through the grabbed point. Orbiting is
 * paused while dragging.
 */
export class PointerGrab {
  readonly #canvas: HTMLCanvasElement;
  readonly #camera: THREE.PerspectiveCamera;
  readonly #controls: OrbitControls;
  readonly #world: GpuWorld;
  readonly #cloth: () => ClothHandle | null;
  readonly #ray = new THREE.Raycaster();
  readonly #plane = new THREE.Plane();
  #dragging = false;
  readonly #listeners: [string, (e: PointerEvent) => void][];

  constructor(
    canvas: HTMLCanvasElement,
    camera: THREE.PerspectiveCamera,
    controls: OrbitControls,
    world: GpuWorld,
    cloth: () => ClothHandle | null,
  ) {
    this.#canvas = canvas;
    this.#camera = camera;
    this.#controls = controls;
    this.#world = world;
    this.#cloth = cloth;
    this.#listeners = [
      ['pointerdown', (e) => this.#down(e)],
      ['pointermove', (e) => this.#move(e)],
      ['pointerup', (e) => this.#up(e)],
      ['pointercancel', (e) => this.#up(e)],
    ];
    // Capture phase, so a grab starts before OrbitControls sees the pointer.
    for (const [type, fn] of this.#listeners)
      canvas.addEventListener(type, fn as EventListener, true);
  }

  /** Whether a vertex is being dragged. */
  get dragging(): boolean {
    return this.#dragging;
  }

  /** Keeps the readback fresh for picking. Call once per frame. */
  update(): void {
    const cloth = this.#cloth();
    if (cloth) this.#world.latestPositions(cloth);
  }

  /** Lets go and removes the listeners. */
  dispose(): void {
    this.#end();
    for (const [type, fn] of this.#listeners) {
      this.#canvas.removeEventListener(type, fn as EventListener, true);
    }
  }

  #aim(e: PointerEvent): void {
    const rect = this.#canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.#ray.setFromCamera(ndc, this.#camera);
  }

  #down(e: PointerEvent): void {
    if (e.button !== 0) return;
    const cloth = this.#cloth();
    const positions = cloth && this.#world.latestPositions(cloth);
    if (!cloth || !positions) return;
    this.#aim(e);
    const { origin, direction } = this.#ray.ray;
    const p = new THREE.Vector3();
    let best = -1;
    let bestDepth = Infinity;
    for (let v = 0; v < positions.length / 3; v++) {
      p.set(positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]);
      const depth = p.clone().sub(origin).dot(direction);
      if (depth <= 0 || depth >= bestDepth) continue;
      if (this.#ray.ray.distanceToPoint(p) < PICK_RADIUS) {
        best = v;
        bestDepth = depth;
      }
    }
    if (best < 0) return;
    p.set(positions[3 * best], positions[3 * best + 1], positions[3 * best + 2]);
    this.#plane.setFromNormalAndCoplanarPoint(
      this.#camera.getWorldDirection(new THREE.Vector3()),
      p,
    );
    this.#world.grab(cloth, best, [p.x, p.y, p.z], { radius: GRAB_RADIUS });
    this.#dragging = true;
    this.#controls.enabled = false;
    this.#canvas.setPointerCapture(e.pointerId);
    e.stopPropagation();
  }

  #move(e: PointerEvent): void {
    // A move with the button up isn't this drag's: the system cursor can send one while a browser
    // test drags with its own mouse, and following it would yank the cloth across the scene.
    if (!this.#dragging || (e.buttons & 1) === 0) return;
    this.#aim(e);
    const hit = this.#ray.ray.intersectPlane(this.#plane, new THREE.Vector3());
    if (hit) this.#world.moveGrab([hit.x, hit.y, hit.z]);
    e.stopPropagation();
  }

  #up(e: PointerEvent): void {
    if (!this.#dragging) return;
    this.#end();
    if (this.#canvas.hasPointerCapture(e.pointerId))
      this.#canvas.releasePointerCapture(e.pointerId);
  }

  #end(): void {
    if (!this.#dragging) return;
    this.#world.release();
    this.#dragging = false;
    this.#controls.enabled = true;
  }
}
