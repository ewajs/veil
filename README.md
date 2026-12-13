# Veil

Real-time cloth simulation for the web: XPBD (extended position-based dynamics) on WebGPU.

Veil takes a triangle mesh, a fabric, what holds it and what it hits, and every frame gives back
where each point of the fabric is, as GPU buffers a renderer can draw from directly. It knows
nothing about garments or rendering engines.

- **Demo:** <https://ezequielwajs.com/veil/>
- **Learn how it works, from zero:** <https://ezequielwajs.com/veil/learn/>
- **API reference:** <https://ezequielwajs.com/veil/api/>

Status: early. Milestone 1 (scaffold and plumbing: free fall on the GPU, checked against a CPU
reference) is in progress; see the milestones in [CLAUDE.md](CLAUDE.md).

## Use

```ts
import { createWorld, createGrid } from '@ewajs/veil';

const world = await createWorld({ device }); // the GPUDevice your renderer uses
const mesh = createGrid({ width: 1, height: 1, columns: 40, rows: 40 });
const cloth = world.addCloth({ ...mesh, pinned: new Uint32Array([0, 40]) });

function frame(dt: number) {
  world.step(dt);
  const out = world.output(cloth); // packed float32x3 positions and normals on the GPU
  // copy out.positions / out.normals (from out.byteOffset) into your mesh's vertex buffers
}
```

`createCpuWorld()` runs the same algorithm on the CPU, for tests and anywhere without WebGPU.

## Development

Node 22.12 or later (`.nvmrc` says 24).

```sh
npm install
npm run dev          # the demo at http://localhost:5491/veil/ (?debug for diagnostics)
npm run learn:dev    # the learning site at http://localhost:5492/veil/learn/
npm run check        # format, lint, types, unit tests, every build (what CI runs)
npm run test:e2e     # browser tests: real Chrome with WebGPU, on a machine with a GPU
```

## License

MIT. See [LICENSE](LICENSE).
