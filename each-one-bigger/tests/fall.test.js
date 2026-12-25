import test from 'node:test';
import assert from 'node:assert/strict';
import { run, line, step, tick, needed, height, angle, size, like, beside, weight, G, SMALL, TALLEST, THICK, HEAVY } from '../src/fall.js';
import { show, moment } from '../src/play.js';

test('one domino on its own falls as fast as the pendulum equation says', () => {
  const L = line(1.5, 1), p = L.d[0], top = Math.atan(THICK); p.a = top * 1.5; const a0 = p.a, e = (a) => (p.h / 2) * Math.cos(a) + (p.t / 2) * Math.sin(a); L.hi = 0;
  while (p.a < 1.4) step(L, tick(L) / 4); const want = Math.sqrt((2 * G * (e(a0) - e(p.a)) * 3) / (p.h * p.h + p.t * p.t)); assert.ok(Math.abs(p.w / want - 1) < 0.01, `${p.w} ${want}`);
});
test('it takes that much of a lean to tip one over', () => { for (const [k, over] of [[0.97, false], [1.03, true]]) { const L = line(1.5, 1), p = L.d[0]; L.hi = 0; p.a = Math.atan(THICK) * k; for (let i = 0; i < 40000; i++) step(L, tick(L)); assert.equal(p.a > 1, over); } });
test('31 dominoes growing by 1.5 get past the Burj Khalifa', () => { const R = run(1.5, { gap: 0.6 }); assert.equal(R.n, 31); assert.ok(R.all); assert.ok(height(R.n - 1, 1.5) > TALLEST && height(R.n - 2, 1.5) < TALLEST); });
test('too big a step stops it, and the domino it hits settles back upright', () => { const R = run(1.9, { gap: 0.6 }); assert.equal(R.down, 1); assert.ok(R.L.d[1].a < Math.atan(THICK)); });
test('a wider gap lets them grow by more', () => { let was = 0; for (const gap of [0.3, 0.5, 0.7, 0.9]) { let r = 1.1; while (run(+(r + 0.02).toFixed(2), { gap, n: 12 }).all) r += 0.02; assert.ok(r > was, `${gap} ${r}`); was = r; } });
test('a harder flick doesn’t help: later ones forget how the first was hit', () => { const n = 14, t = [1, 2].map((flick) => { const R = run(1.5, { gap: 0.6, n, flick }); return R.start[n - 1] - R.start[n - 2]; }); assert.ok(Math.abs(t[0] / t[1] - 1) < 0.01, t.join()); });
test('each one takes sqrt(growth) times longer than the last', () => { const S = run(1.5, { gap: 0.6 }).start; for (let i = 12; i < 28; i++) assert.ok(Math.abs((S[i + 1] - S[i]) / (S[i] - S[i - 1]) / Math.sqrt(1.5) - 1) < 0.02, `${i}`); });
test('smaller time steps give the same answer', () => { for (const [r, gap] of [[1.5, 0.6], [1.3, 0.4], [1.72, 0.95], [1.6, 0.5]]) { const a = run(r, { gap }), b = run(r, { gap, fine: 3 }); assert.equal(a.all, b.all, `${r} ${gap}`); if (a.all) assert.ok(Math.abs(a.t / b.t - 1) < 0.02, `${a.t} ${b.t}`); } });
test('every setting on the sliders ends one way or the other', () => { let all = 0, not = 0, best = 99; for (let g = 30; g <= 95; g += 5) for (let r = 110; r <= 200; r += 5) { const P = show(r / 100, g / 100); if (P.good) { all++; best = Math.min(best, P.n); } else { not++; assert.ok(P.down < P.n); } assert.ok(P.length > 0.5 && P.length < 60, `${r} ${g} ${P.length}`); } assert.ok(all > 60 && not > 60, `${all} ${not}`); assert.ok(best >= 23); });
test('what you watch runs forwards and ends with the last one down', () => { const P = show(1.5, 0.6); let t = -1, p = -1; for (let s = 0; s <= P.length; s += 0.03) { const m = moment(P, s); assert.ok(m.t >= t - 1e-9 && m.p >= p - 1e-9); t = m.t; p = m.p; } assert.ok(angle(P, P.n - 1, moment(P, P.length).t) > 1.1); });
test('names and weights', () => { assert.equal(size(0.006), '6 mm'); assert.equal(size(1151), '1,151 m'); assert.equal(like(1.7)[1], 'a person'); assert.equal(beside(767), 'nearly as tall as the Burj Khalifa'); assert.equal(beside(1151), 'taller than the Burj Khalifa'); assert.equal(beside(341), 'as tall as the Eiffel Tower'); assert.equal(weight(0.006), '9 mg'); assert.equal(needed(2), 19); assert.ok(HEAVY === 600 && SMALL === 0.006); });
