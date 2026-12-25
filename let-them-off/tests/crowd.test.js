import test from 'node:test';
import assert from 'node:assert/strict';
import { crowd, run, step, WAITS } from '../src/crowd.js';
import { TRAINS, spread } from '../src/rounds.js';

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const times = (s, f = () => true) => s.all.filter((p) => p.kind === 'on' && f(p)).map((p) => p.got);

test('everyone fits, and nobody starts on top of anyone else', () => {
  for (const push of [0, 8, 34]) { const s = crowd({ push, seed: 3 }); assert.equal(s.all.length, 60); for (const a of s.all) for (const b of s.all) if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r); }
});
test('nobody walks through the side of the train', () => {
  const s = crowd({ push: 16, seed: 12 }); s.open = true;
  while (s.end === null && s.t < 100) { const was = s.all.map((p) => p.y); step(s); s.all.forEach((p, i) => { if ((was[i] > 0) !== (p.y > 0)) assert.ok(Math.abs(p.x) < 0.65, `someone went through the wall at ${p.x}`); }); }
  assert.ok(s.end);
});
test('people get off and on about as fast as they do in the experiments', () => {
  const s = run({ push: 0, seed: 16 }), off = 26 / s.offAt, on = 34 / (s.end - s.offAt); assert.ok(off > 1 && off < 3.2, `${off} a second off`); assert.ok(on > 1 && on < 3, `${on} a second on`);
});
test('the averages on the last screen are right', () => {
  for (const n of [0, 4, 34]) { const w = WAITS.find((r) => r.n === n), got = mean([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => mean(times(run({ push: n, seed }))))); assert.ok(Math.abs(got - w.all) < w.all * 0.18, `${n} pushing: ${got} against ${w.all}`); }
});
test('whoever pushes always gets in sooner than whoever waits, and more pushing never beats everyone waiting', () => {
  for (const r of WAITS) { if (r.push && r.wait) assert.ok(r.push < r.wait); if (r.n) assert.ok(r.all > WAITS[0].all); }
});
test('every train you can meet finishes, and shows what usually happens', () => {
  for (const [others, seed] of Object.entries(TRAINS)) for (const you of ['wait', 'push']) {
    const s = run({ push: +others, seed, you }, 130); assert.ok(s.end, `${others} ${you} never finished`); const near = WAITS.reduce((a, b) => (Math.abs(b.n - others) < Math.abs(a.n - others) ? b : a)), all = mean(times(s)); assert.ok(Math.abs(all - near.all) < near.all * 0.2, `${others} ${you}: ${all} against ${near.all}`);
    if (you === 'push' && others < 32) assert.ok(s.me.got < mean(times(s, (p) => !p.push)));
    if (you === 'wait' && others > 0) assert.ok(s.me.got > mean(times(s, (p) => p.push)));
  }
});
test('pushing spreads until everyone does it, whatever you choose, and only to trains that exist', () => {
  for (let k = 0; k < 64; k++) { let others = 0, i = 0; while (others < 32) { assert.ok(others in TRAINS, String(others)); others = spread(others + ((k >> i) & 1)); i++; assert.ok(i < 7); } assert.ok(others in TRAINS); }
});
test('the same train comes out the same twice', () => { assert.equal(run({ push: 4, seed: 5 }).end, run({ push: 4, seed: 5 }).end); });
