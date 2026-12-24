import test from 'node:test';
import assert from 'node:assert/strict';
import { N, SHAPES, bites, flat, middle, pack, reach, rim, road, unpack, wheel, where } from '../src/wheel.js';

const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, wanted ${b}`);
const made = Object.fromEntries(Object.entries(SHAPES).map(([k, s]) => [k, wheel(s.points, s.axle)]));

test('a round wheel gets a flat road', () => {
  const r = wheel(Array.from({ length: 200 }, (_, i) => [Math.cos((i / 100) * Math.PI), Math.sin((i / 100) * Math.PI)]));
  const t = road(r); assert.ok(Math.max(...t.y) - Math.min(...t.y) < 0.001); near(t.long, 2 * Math.PI, 0.001, 'one turn');
});

test('a square wheel gets the famous road of upside-down hanging chains', () => {
  // for a square of half-side a, each hump is y = -a cosh(x / a), measured from its top
  const r = made.square, t = road(r), a = Math.min(...r);
  const tops = t.y.map((y, i) => [y, i]).filter(([y], i) => i > 0 && i < N && y > t.y[i - 1] - 1e-9 && y >= t.y[i + 1] - 1e-9 && y > -a - 0.001), [, top] = tops[0];
  for (let i = 0; i <= N; i++) { const x = t.x[i] - t.x[top]; if (Math.abs(x) < a * 0.87) near(t.y[i], -a * Math.cosh(x / a), 0.002, `at ${x.toFixed(2)}`); }
});

test('the rim and the road are the same length, so nothing slips', () => {
  for (const [k, r] of Object.entries(made)) {
    const t = road(r), pts = rim(r, 0); let a = 0, b = 0;
    for (let i = 0; i < N; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % N]; a += Math.hypot(x1 - x0, y1 - y0); b += Math.hypot(t.x[i + 1] - t.x[i], t.y[i + 1] - t.y[i]); }
    near(b / a, 1, 0.01, k);
  }
});

test('the rim always touches the road straight below the axle, and the axle never moves up or down', () => {
  for (const [k, r] of Object.entries(made)) { const t = road(r); for (let j = 0; j < 97; j++) { const x = (j / 97) * t.long * 2.7, w = where(t, x); near(w.y, -reach(r, w.turn), 0.002, k); } }
});

test('two wheels one lap apart are always turned the same way, so a cart can ride on both', () => {
  const t = road(made.heart); for (let x = 0; x < 9; x += 0.37) near(where(t, x + t.long).turn - where(t, x).turn, 2 * Math.PI, 1e-9, 'turn');
});

test('it admits when a wheel would cut into its own road: triangles do, squares and flowers do not', () => {
  assert.equal(bites(made.square).share, 0); assert.equal(bites(made.flower).share, 0); assert.equal(bites(made.egg).share, 0); assert.ok(bites(made.triangle).share > 0.1);
});

test('on a flat road a square wheel bobs by 41%', () => {
  const h = Array.from({ length: 360 }, (_, i) => flat(made.square, (i / 180) * Math.PI).height); near(Math.max(...h) / Math.min(...h), Math.SQRT2, 0.01, 'bob');
});

test('a scribble that folds back on itself still makes a usable wheel', () => {
  const r = wheel([[0, 0], [5, 0], [5, 4], [2, 4], [2, 2], [3, 2], [3, 3], [1, 3], [1, 6], [-1, 6]]); assert.equal(r.length, N); assert.ok(r.every((v) => v > 0 && Number.isFinite(v)));
  near(middle([[0, 0], [2, 0], [2, 2], [0, 2]])[0], 1, 1e-9, 'middle');
});

test('a wheel survives being put in a link', () => {
  for (const [k, r] of Object.entries(made)) { const b = unpack(pack(r)); r.forEach((v, i) => near(b[i], v, 0.13, `${k} ${i}`)); }
  assert.equal(unpack('nonsense'), null); assert.equal(pack(made.star).length, 240);
});
