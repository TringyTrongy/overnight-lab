import test from 'node:test';
import assert from 'node:assert/strict';
import { G, MOON, BALL, THICK, at, speed, bar, gap, kick, drop } from '../src/physics.js';
import { plan, hang, stops, length, LEAD, LAST, QUICK, LONGEST } from '../src/plan.js';
import { TUNES } from '../src/tunes.js';
import { HUNG } from '../src/hung.js';
import { pack, unpack, MOST } from '../src/link.js';

const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} is not within ${e} of ${b}`);
function plays(run, slow = 1, way = {}) {
  const f = drop(run, way); assert.equal(f.end, 'cup'); assert.equal(f.hits.length, run.bars.length);
  f.hits.forEach((h, i) => { assert.equal(h.bar, i); near(h.t, run.bars[i].due * slow, 1e-3, `bar ${i}`); assert.ok(h.hard > 0.3); }); return f;
}
const ready = (k) => hang(stops(TUNES[k].notes), HUNG[k].tilts, HUNG[k].size);
const made = (seed, count, wait) => { let x = seed * 7919 + 1, t = 0; const r = () => (x = (x * 16807) % 2147483647) / 2147483647, out = []; for (let i = 0; i < count; i++) { out.push({ t, note: 72 + Math.floor(r() * 17) }); t += wait(r); } return out; };

test('a fall takes as long as it should, and a bounce gives back the right share of speed', () => {
  near(at({ x: 0, y: 0 }, { x: 0, y: 0 }, 1).y, -G / 2, 1e-12); near(speed({ x: 1, y: 0 }, 2).y, -2 * G, 1e-12);
  const v = kick({ x: 1, y: -2 }, 0, 1, 0.5); near(v.x, 1, 1e-12); near(v.y, 1, 1e-12);
  const b = bar(0, 0, 0, 0.2); near(gap(b, { x: 0, y: 0.1 }).d, 0.1 - THICK / 2, 1e-12); near(gap(b, { x: 0.2, y: 0 }).d, 0.1, 1e-12);
});

test('dropping on a flat bar matches the textbook: height times bounce squared', () => {
  const run = { start: { x: 0, y: 1 }, bars: [{ ...bar(0, 0, 0, 1), bounce: 0.8 }], cup: { x: 9, y: -9, wide: 0.1 } }, f = drop(run, { most: 2 }), h = 1 - BALL - THICK / 2;
  near(f.hits[0].t, Math.sqrt((2 * h) / G), 1e-9); near(f.hits[1].t - f.hits[0].t, 2 * 0.8 * Math.sqrt((2 * h) / G), 1e-9);
});

for (const k of Object.keys(TUNES)) test(`${TUNES[k].name}: a ball that is only let go plays every note on time`, () => { plays(ready(k)); });

test('tunes nobody has checked: thirty made-up ones, slow, quick and uneven', () => {
  for (let i = 0; i < 30; i++) { const notes = made(i, 12 + ((i * 7) % 50), [(r) => 0.1 + r() * 0.15, (r) => 0.1 + r() * r() * 2, (r) => 0.15 + r() * 0.5][i % 3]), run = plan(notes); assert.ok(run, `tune ${i} did not fit`); plays(run); assert.equal(run.bars.filter((b) => b.note !== null).length, notes.length); }
});

test('the bars hit at the moments that were tapped', () => {
  const notes = made(3, 25, (r) => 0.12 + r() * 0.9), run = plan(notes), metal = run.bars.map((b, i) => [b, i]).filter(([b]) => b.note !== null), f = drop(run);
  metal.forEach(([b, i], k) => { near(f.hits[i].t - LEAD, notes[k].t - notes[0].t, 1e-3); assert.equal(b.note, notes[k].note); });
});

test('on the Moon the ball takes the same path, about two and a half times slower', () => {
  const run = ready('joy'), slow = Math.sqrt(G / MOON); near(slow, 2.461, 0.001); const a = drop(run), b = plays(run, slow, { g: MOON });
  a.hits.forEach((h, i) => { near(h.x, b.hits[i].x, 1e-4); near(h.y, b.hits[i].y, 1e-4); });
});

test('small errors grow at every bounce, by about a third', () => {
  let all = 0, n = 0; for (const k of Object.keys(TUNES)) { const run = ready(k), a = drop(run), b = drop(run, { nudge: 1e-11 }); const i = 28; assert.equal(b.hits[i].bar, i); all += Math.log(Math.hypot(a.hits[i].x - b.hits[i].x, a.hits[i].y - b.hits[i].y) / 1e-11) / i; n++; }
  const each = Math.exp(all / n); console.log('  grows by', each.toFixed(2), 'a bounce'); assert.ok(each > 1.2 && each < 1.5, String(each));
});

test('one millimetre is enough to ruin every built-in tune', () => { for (const k of Object.keys(TUNES)) { const run = ready(k), f = drop(run, { nudge: 0.001 }); assert.ok(!(f.hits.length === run.bars.length && f.hits.every((h, i) => h.bar === i && Math.abs(h.t - run.bars[i].due) < 0.06)), k); } });

test('two notes at once are played one after the other, and long waits land on felt', () => {
  const s = stops([{ t: 5, note: 72 }, { t: 5, note: 76 }, { t: 6.5, note: 79 }]); near(s[1].t, QUICK, 1e-12); const felt = s.filter((n) => n.note === null); assert.ok(felt.length >= 2);
  s.slice(1).forEach((n, i) => assert.ok(n.t - s[i].t <= LONGEST + 1e-9)); near(s.at(-1).t, 1.5, 1e-12); near(length(72) / length(84), Math.SQRT2, 1e-9);
});

test('a tune survives the trip through a link, and junk is turned away', () => {
  const notes = TUNES.jingle.notes, back = unpack(pack(notes)); assert.equal(back.length, notes.length); back.forEach((n, i) => { assert.equal(n.note, notes[i].note); near(n.t, notes[i].t, 0.0051); }); plays(plan(back));
  for (const bad of ['', 'ab', 'abcd', '<script>', 'a b c', 'abc'.repeat(MOST + 1)]) assert.equal(unpack(bad), null);
});
