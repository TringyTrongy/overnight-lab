// Breed a car without the page: node tools/breed.mjs brick 3 16
//                                                    start, seed, generations
// Ends with a long run of the start and the final shape, the figure to trust.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { readFileSync } from 'node:fs';
import { Tunnel } from '../src/sim/tunnel.js';
import { Breeder } from '../src/sim/evolve.js';
import { START } from '../src/sim/car.js';

if (isMainThread) {
  const [, , start = 'brick', seed = 3, generations = 16] = process.argv;
  const crew = Array.from({ length: Math.min(16, availableParallelism()) }, () => new Worker(new URL(import.meta.url)));
  const measure = (designs, settle, average) => new Promise((ok) => {
    const drag = [];
    let left = designs.length;
    crew.forEach((w) => { w.removeAllListeners('message'); w.on('message', (m) => { drag[m.i] = m.drag; if (!--left) ok(drag); }); });
    designs.forEach((genes, i) => crew[i % crew.length].postMessage({ i, genes, settle, average }));
  });
  const breeder = new Breeder(START[start], { seed: +seed });
  for (let g = 1; g <= +generations; g++) {
    const litter = breeder.litter(), drag = await measure(litter, 2200, 1600);
    const order = breeder.learn(litter, drag);
    console.log(`generation ${g}: best ${drag[order[0]].toFixed(3)}, middle ${drag[order[8]].toFixed(3)}`);
  }
  const [a, b] = await measure([START[start], breeder.mean], 6000, 20000);
  console.log(`long run: ${start} ${a.toFixed(3)}, final ${b.toFixed(3)}, change ${((b / a - 1) * 100).toFixed(1)}%`);
  console.log('final shape', JSON.stringify(breeder.mean.map((v) => +v.toFixed(3))));
  process.exit();
} else {
  const module = new WebAssembly.Module(readFileSync(new URL('../src/sim/flow.wasm', import.meta.url)));
  const tunnels = new Map();
  parentPort.on('message', ({ i, genes, settle, average }) => {
    let t = tunnels.get(i);
    if (!t) { tunnels.set(i, (t = new Tunnel(module))); t.load(genes); t.flow.reset(); t.run(2000); }
    t.load(genes);
    t.run(settle);
    let { drag } = t.run(average);
    if (!(Math.abs(drag) < 40)) { t.flow.reset(); drag = 99; }
    parentPort.postMessage({ i, drag });
  });
}
