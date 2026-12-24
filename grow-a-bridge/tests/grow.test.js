import test from 'node:test';
import assert from 'node:assert/strict';
import { KE, Solver, energy, stress } from '../src/solve.js';
import { Bridge, NX, NY, cliffs } from '../src/grow.js';
import { corners, outlines } from '../src/trace.js';

const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} is not within ${e} of ${b}`);

test('one cell: the fast arithmetic matches the plain table, and moving it whole costs nothing', () => {
  const s = new Solver(1, 1, new Uint8Array(8), 1), order = [0, 1, 4, 5, 6, 7, 2, 3]; s.stiffness(new Float64Array([1]));
  for (let c = 0; c < 8; c++) { const x = new Float64Array(8), y = new Float64Array(8); x[order[c]] = 1; s.times(s.grids[0], x, y); for (let r = 0; r < 8; r++) near(y[order[r]], KE[r * 8 + c], 1e-14); }
  near(energy(new Float64Array(8).fill(1), 0, 0, 1), 0, 1e-14);
});

test('a plank fixed at one end bends as beam theory says', () => {
  const nx = 64, ny = 8, held = new Uint8Array(2 * (nx + 1) * (ny + 1)); for (let j = 0; j <= ny; j++) held[2 * j] = held[2 * j + 1] = 1;
  const s = new Solver(nx, ny, held), f = new Float64Array(held.length), u = new Float64Array(held.length); s.stiffness(new Float64Array(nx * ny).fill(1)); for (let j = 0; j <= ny; j++) f[2 * (nx * (ny + 1) + j) + 1] = 1 / (ny + 1);
  s.solve(f, u, { close: 1e-9, most: 200 }); const I = ny ** 3 / 12, theory = nx ** 3 / 3 / I + nx / ((5 / 6) * ny * (1 / 2.6)); near(u[2 * (nx * (ny + 1) + 4) + 1] / theory, 1, 0.02);
  near(stress(u, 4, 0, ny)[0], ((nx - 4.5) * 3.5) / I, 0.1); assert.ok(stress(u, 4, 7, ny)[0] < -4); // stretched on top, squeezed below
});

test('the slope used to move wood is right: it matches nudging one cell', () => {
  const b = new Bridge({ wood: 0.3 }); for (let k = 0; k < 4; k++) b.step(); const at = 62 * NY + 32, h = 1e-4; b.bend(1e-9); const slope = -0.5 * 3 * b.x[at] ** 2 * (1 - 1e-4) * (energy(b.u[0], 62, 32, NY) + energy(b.u[1], 62, 32, NY)), was = b.x[at];
  b.x[at] = was + h; const up = b.bend(1e-10); b.x[at] = was - h; const down = b.bend(1e-10); near((up - down) / (2 * h) / slope, 1, 0.02);
});

for (const [deck, wide, wood] of [[26, 96, 0.16], [12, 96, 0.2], [40, 76, 0.12]]) test(`grows across a gap of ${wide} with the path at ${deck}, uses exactly the wood it was given and beats a plank`, () => {
  const b = new Bridge({ deck, wide, wood }), plank = b.plank(); for (let k = 0; k < 45; k++) b.step(); near(b.used(), wood, 0.004); assert.ok(b.give < plank * 0.75, `${b.give} against ${plank}`);
  for (let i = 0; i < NX; i++) for (let q = 0; q < 2; q++) if (b.kind[i * NY + deck + q] !== 1) assert.equal(b.x[i * NY + deck + q], 1); // nobody falls through the path
  for (let a = 0; a < b.x.length; a++) if (b.kind[a] === 1) assert.equal(b.x[a], 0);
});

test('a bad cut makes it sag, and it heals to within a tenth of where it was', () => {
  const b = new Bridge({ wood: 0.16 }), n = () => b.give; for (let k = 0; k < 50; k++) b.step(); const was = n(); b.cut(38, 46, 4); b.cut(42, 42, 4); b.cut(34, 50, 4); b.bend(); assert.ok(n() > was * 1.5, `only ${n() / was}`); for (let k = 0; k < 45; k++) b.step(); assert.ok(n() < was * 1.1, `${n() / was}`); near(b.used(), 0.16, 0.004);
});

test('the outlines are closed loops that stay in the picture', () => {
  const b = new Bridge({}); for (let k = 0; k < 20; k++) b.step(); const l = outlines(corners(b.x, b.kind, b.deck)); assert.ok(l.length > 0 && l.length < 60); for (const p of l) for (const [x, y] of p) assert.ok(x > -2 && x < NX + 2 && y > -2 && y < NY + 2);
  const c = cliffs(26, 96); assert.ok(c.left.every((v, j) => v < c.right[j]));
});
