import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Flow } from '../src/sim/flow.js';
import { Tunnel } from '../src/sim/tunnel.js';
import { START } from '../src/sim/car.js';

const module = new WebAssembly.Module(readFileSync(new URL('../src/sim/flow.wasm', import.meta.url)));

test('an empty tunnel keeps blowing at the wind speed', () => {
  const f = new Flow(module, 128, 48, { speed: 0.1, viscosity: 0.01, soak: 0.12 });
  f.run(1500);
  for (let k = 0; k < f.n; k++) { const x = k % 128, y = (k / 128) | 0; if (x > 1 && x < 126 && y > 0 && y < 47) assert.ok(Math.abs(f.ux[k] - 0.1) < 2e-3 && Math.abs(f.uy[k]) < 2e-3); }
});

// Schaefer and Turek's laminar benchmark 2D-2: a cylinder in a channel at Re 100.
// Published: largest drag 3.22 to 3.24, Strouhal number 0.295 to 0.305.
test('the cylinder benchmark: vortices at the published rate, drag within 8%', () => {
  const D = 16, U = 0.06, s = D / 0.1, w = Math.round((2.2 * s) / 4) * 4, h = Math.round(0.41 * s), mean = (U * 2) / 3;
  const f = new Flow(module, w, h, { speed: U, viscosity: (mean * D) / 100, smagorinsky: 0, floor: 0, ceiling: 0, profile: (y) => { const t = (y + 0.5) / h; return 4 * t * (1 - t); } });
  f.setShape((x, y) => (x - 0.2 * s) ** 2 + (y - 0.2 * s) ** 2 < (D / 2) ** 2);
  f.reset();
  const q = 0.5 * mean * mean * D, T = Math.round((60 * D) / mean / 10), drag = [], lift = [];
  for (let i = 0; i < T; i++) { const r = f.run(10); if (i > T * 0.65) { drag.push(r.x / q); lift.push(r.y / q); } }
  const middle = lift.reduce((a, b) => a + b) / lift.length, ups = [];
  for (let i = 1; i < lift.length; i++) if (lift[i - 1] < middle && lift[i] >= middle) ups.push(i + (middle - lift[i - 1]) / (lift[i] - lift[i - 1]));
  const strouhal = D / mean / (((ups.at(-1) - ups[0]) * 10) / (ups.length - 1));
  assert.ok(strouhal > 0.285 && strouhal < 0.315, `Strouhal ${strouhal}`);
  assert.ok(Math.abs(Math.max(...drag) / 3.23 - 1) < 0.08, `drag ${Math.max(...drag)}`);
});

test('a brick drags more than a saloon, and a saloon more than the bare minimum', () => {
  const drag = (genes) => { const t = new Tunnel(module); t.load(genes); t.flow.reset(); t.run(4000); return t.run(5000).drag; };
  const brick = drag(START.brick), saloon = drag(START.saloon), bare = drag([0, 0, 0, 0, 0, 0, 0, 0, 0.17, 0.17]);
  assert.ok(brick > saloon * 1.2 && saloon > bare * 1.1, `${brick} ${saloon} ${bare}`);
});

test('swapping shapes in a running tunnel does not upset the air', () => {
  const t = new Tunnel(module);
  for (const k of ['pickup', 'brick', 'saloon', 'pickup']) { t.load(START[k]); const r = t.run(1200); assert.ok(r.drag > 0.3 && r.drag < 6, `${k} ${r.drag}`); }
});
