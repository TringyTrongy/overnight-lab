import test from 'node:test';
import assert from 'node:assert/strict';
import { PAPER, MILK, matrices, grows, range } from '../src/bike.js';
import { ride, step, ahead, helper, HALF, SAFE, pace, LONG } from '../src/ride.js';

const near = (a, b, d) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`);
const go = (o, f = () => 0, most = 900, every = 40) => { const r = ride(o); let w = 0, n = 0; while (r.down === null && r.s < most) { if (n++ % every === 0) w = f(r); step(r, w); } return r; };

test('the equations match the numbers printed in the 2007 paper', () => {
  const m = matrices(PAPER); near(m.M[0], 80.81722, 1e-9); near(m.M[1], 2.31941332208709, 1e-12); near(m.M[3], 0.29784188199686, 1e-12); near(m.K0[0], -80.95, 1e-9); near(m.K0[1], -2.59951685249872, 1e-12); near(m.K0[3], -0.80329488458618, 1e-12); near(m.K2[1], 76.59734589573222, 1e-9); near(m.K2[3], 2.65431523794604, 1e-12); near(m.C1[1], 33.86641391492494, 1e-9); near(m.C1[2], -0.85035641456978, 1e-12); near(m.C1[3], 1.6854039739756, 1e-12);
});
test('and so do the two speeds it stays up between', () => { const [lo, hi] = range(matrices(PAPER)); near(lo, 4.292, 0.012); near(hi, 6.024, 0.012); });
test('the milkman’s bicycle balances between 16 and 19 km/h', () => { const [lo, hi] = range(matrices(MILK)); near(lo, SAFE[0], 0.012); near(hi, SAFE[1], 0.012); assert.ok(Math.max(...grows(matrices(MILK), 4.95).map((z) => z[0])) < -0.05); });
test('knock it at the right speed and it gets back up by itself', () => { const r = ride({ v: 4.95 }); r.pp = 0.5; let most = 0; for (let i = 0; i < 240 * 9; i++) { r.s = r.e = r.th = 0; step(r); most = Math.max(most, Math.abs(r.p)); } assert.equal(r.down, null); assert.ok(most > 0.05 && Math.abs(r.p) < most * 0.3); });
test('knock it at a slow walk and it doesn’t', () => { const r = ride({ v: 2.5 }); r.pp = 0.5; for (let i = 0; i < 240 * 9; i++) { r.s = r.e = r.th = 0; r.v = 2.5; step(r); } assert.equal(r.why, 'fell'); });
test('it steers into the fall', () => { for (const k of [-0.4, 0.4]) { const r = ride(); r.pp = k; for (let i = 0; i < 70; i++) step(r); assert.equal(Math.sign(r.d), Math.sign(r.p)); assert.equal(Math.sign(r.p), Math.sign(k)); } });
test('with its handlebars locked it’s down in a few seconds', () => { for (let seed = 1; seed < 9; seed++) { const r = go({ seed, lock: true }); assert.equal(r.why, 'fell'); assert.ok(r.t < 5, `${r.t}`); } });
test('left alone it stays up, but leaves the path', () => { let up = 0; for (let seed = 1; seed < 13; seed++) { const r = go({ seed }); assert.ok(r.s > 35 && r.s < 200, `${r.s}`); up += r.why === 'field'; } assert.ok(up >= 11, `${up} of 12`); });
test('someone careful can take it a long way, and it does get harder', () => { for (let seed = 2; seed < 6; seed++) { const r = go({ seed }, helper); assert.ok(r.s > 400, `${r.s}`); } });
test('the dots tell the truth', () => { const r = go({ seed: 3 }, helper, 100), q = ahead(r, 0, 0, 2, 0.2), w = { ...r }; for (let i = 0; i < 480; i++) step(w, 0); near(q.s, w.s, 0.1); near(q.e, w.e, 0.06); assert.ok(q.points.length >= 9); });
test('blowing right sends it right', () => { const r = ride(); for (let i = 0; i < 300; i++) step(r, i < 100 ? 1 : 0); assert.ok(r.p > 0 || r.psi > 0); assert.ok(r.th > 0.02 && r.e > 0 && r.e < HALF * 3); });
test('the speed stays believable the whole way', () => { for (let s = 0; s < LONG; s += 3) assert.ok(pace(s) > 3.4 && pace(s) < 6.6); });
