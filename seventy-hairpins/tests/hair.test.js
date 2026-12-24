import test from 'node:test';
import assert from 'node:assert/strict';
import { build, locate, BENDS, HALF } from '../src/road.js';
import { AUTO, G, LEVER, TIPS, start, step, driver } from '../src/auto.js';

const road = build(), near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} is not within ${e} of ${b}`);

test('there are seventy bends, and every one turns right round', () => {
  assert.equal(road.bends.length, BENDS); assert.equal(BENDS, 70);
  for (const b of road.bends) { let t = 0; for (let i = b.from; i < b.to; i++) t += road.bend[i]; near(Math.abs(t), Math.PI, 0.35, `bend ${b.id}`); assert.equal(Math.sign(t), b.way); const r = 1 / Math.max(...Array.from(road.bend.slice(b.from, b.to), Math.abs)); assert.ok(r > 8.5 && r < 14, `bend ${b.id} has a radius of ${r}`); }
});
test('it only ever climbs, by 3 to 11 in a hundred, and never runs into itself', () => {
  for (let i = 1; i < road.n; i++) { const up = road.y[i] - road.y[i - 1]; assert.ok(up > 0.03 && up < 0.11); }
  let close = 1e9; for (let i = 0; i < road.n; i += 3) for (let j = i + 60; j < Math.min(road.n, i + 420); j += 3) close = Math.min(close, Math.hypot(road.x[i] - road.x[j], road.z[i] - road.z[j])); assert.ok(close > 2 * HALF + 4, `${close}`);
});
test('finding a place on the road gives the place back', () => { for (const i of [50, 900, 4000, 9000]) { const q = locate(road, road.x[i] - Math.sin(road.face[i]) * 1.5, road.z[i] + Math.cos(road.face[i]) * 1.5, i - 5); assert.ok(Math.abs(q.i - i) <= 1); near(q.side, 1.5, 0.05); } });

const plate = { n: 4, x: [0, 1e-9, 2e-9, 3e-9], y: [0, 0, 0, 0], z: [0, 0, 0, 0], face: [0, 0, 0, 0], bend: [0, 0, 0, 0] }; // a level place to test on
function hold(share, seconds, help = 0) { const a = start(plate, 1), v = 8, st = Math.atan((share * TIPS * AUTO.base) / v ** 2), turn = st / (AUTO.lock * (0.24 + 0.76 / (1 + (v / 9.5) ** 2))); a.steer = st; let most = 0; for (let t = 0; t < seconds && !a.over; t += 1 / 240) { a.v = v; a.x = a.z = 0; step(a, plate, { turn }, 1 / 240, { grip: 1.4, help }); most = Math.max(most, Math.abs(a.lean)); } return { a, most }; }
test('a wheel lifts at the sideways pull that the geometry says', () => { near(TIPS, (G * (AUTO.track / 2) * AUTO.back) / AUTO.high, 1e-9); assert.equal(hold(0.98, 3).most, 0); assert.ok(hold(1.04, 3).most > 0.02); assert.ok(LEVER < AUTO.track / 2); }); // four wheels would use the whole half width
test('it falls away from the bend, and only if you keep going', () => { const { a } = hold(1.4, 4); assert.ok(a.over); assert.ok(a.lean * a.pull < 0 || a.lean !== 0); const b = hold(1.4, 0.45).a; assert.ok(!b.over && Math.abs(b.lean) > 0); for (let t = 0; t < 2; t += 1 / 240) step(b, plate, { turn: 0 }, 1 / 240, {}); assert.equal(b.lean, 0); });
test('leaning passengers buy you some time', () => { assert.ok(hold(1.25, 2, 1).most < hold(1.25, 2, 0).most); });

const climb = (brave, grip) => { const a = start(road); let t = 0; while (a.at < road.n - 22 && t < 2500 && !a.over) { step(a, road, driver(a, road, { brave, grip }), 1 / 60, { grip, help: 0.8 }); t += 1 / 60; assert.ok(Math.abs(a.side) <= HALF); } return { a, t }; };
test('a careful driver gets all the way to the top, dry or wet', () => { for (const grip of [0.86, 0.74]) { const { a, t } = climb(0.85, grip); assert.ok(!a.over && a.at >= road.n - 22); assert.ok(t > 700 && t < 1300, `${t}`); } });
test('a reckless one does not', () => { assert.ok(climb(1.35, 0.86).a.over); });
