import test from 'node:test';
import assert from 'node:assert/strict';
import { Ring, CARS, ROAD, DT, YOU, patient } from '../src/ring.js';
import { Judge } from '../src/judge.js';

export function dice(s) { return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const drive = (ring, seconds, each = () => {}) => { for (let t = 0; t < seconds; t += DT) { each(t); ring.step(); } };
const seeds = [1, 2, 3, 4, 5, 6];

test('a jam forms by itself from evenly spaced cars', () => {
  for (const seed of seeds) {
    const ring = new Ring({ rand: dice(seed) });
    assert.ok(ring.spread() < 0.01);
    drive(ring, 175);
    assert.ok(ring.spread() > 2.5 && Math.min(...ring.v) < 2.2, `seed ${seed}: ${ring.spread()}`);
  }
});

test('the jam rolls backwards at about 20 km/h, as on real roads', () => {
  const ring = new Ring({ rand: dice(1) });
  drive(ring, 200);
  const turn = () => { let s = 0, c = 0; ring.x.forEach((x, i) => { const w = Math.max(0, 6 - ring.v[i]), q = (2 * Math.PI * x) / ROAD; s += w * Math.sin(q); c += w * Math.cos(q); }); return Math.atan2(s, c); };
  let total = 0, before = turn();
  for (let k = 0; k < 60; k++) { drive(ring, 1); const now = turn(); let d = now - before; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); total += d; before = now; }
  const kmh = ((total / (2 * Math.PI)) * ROAD * 3.6) / 60;
  assert.ok(kmh < -15 && kmh > -24, `${kmh} km/h`);
});

const until = (ring, seconds, each) => { const judge = new Judge(); judge.begin(); let gone = null; drive(ring, seconds, (t) => { each?.(t); judge.watch(ring, DT); if (judge.calm && gone === null) gone = judge.took; }); return gone; };

test('one patient car makes it disappear, and one more hurried car does not', () => {
  for (const seed of seeds) {
    const a = new Ring({ rand: dice(seed) }); drive(a, 175); a.driver = 'robot';
    const gone = until(a, 200);
    assert.ok(gone !== null, `seed ${seed}: still there`);
    drive(a, 200); assert.ok(a.spread() < 1.6, `seed ${seed}: it came back, ${a.spread()}`);
    const b = new Ring({ rand: dice(seed) }); drive(b, 175);
    assert.equal(until(b, 200), null, `seed ${seed}`);
  }
});

test('a person with half a second of delay and one pedal can do it too', () => {
  for (const seed of seeds) {
    const ring = new Ring({ rand: dice(seed) }); drive(ring, 175); ring.driver = 'you';
    let next = 0;
    const gone = until(ring, 200, (t) => { if (t >= next) { ring.pedal = ring.v[YOU] < 6.4; next = t + 1; } }); // the page runs at twice real speed
    assert.ok(gone !== null, `seed ${seed}`);
  }
});

test('nobody ever touches the car ahead, however badly you drive', () => {
  for (const style of ['floor it', 'park', 'random', 'people', 'robot']) {
    const rand = dice(9), ring = new Ring({ rand: dice(3) });
    ring.driver = ['people', 'robot'].includes(style) ? style : 'you';
    let next = 0;
    drive(ring, 500, (t) => {
      if (style === 'floor it') ring.pedal = true;
      if (style === 'random' && t >= next) { ring.pedal = rand() < 0.5; next = t + rand() * 6; }
      for (let i = 0; i < CARS; i++) assert.ok(ring.gap(i) > 0.05 && ring.gap(i) < ROAD, `${style}, car ${i}: ${ring.gap(i)} at ${t}`);
    });
  }
});

test('the patient car follows the rule from the experiment', () => {
  assert.equal(patient(4, 5, 5, 7), 0); // too close: stop
  assert.equal(patient(5.25, 5, 5, 7), 5); // close: match the car ahead
  assert.equal(patient(6, 5, 5, 7), 7); // room: hold the steady speed
  assert.ok(patient(8, 7, 2, 7) === 0); // closing fast needs a longer gap
});
