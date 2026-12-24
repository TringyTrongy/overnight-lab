import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine.js';
import { ENGINES, note, rate } from '../src/engines.js';

const FS = 48000;
const get = (id) => ENGINES.find((e) => e.id === id).bangs;
function sound(bangs, rpm, seconds = 2, set = () => {}) {
  const e = new Engine(FS, 7);
  e.bangs = bangs; e.rpm = rpm;
  const n = FS * seconds, left = new Float32Array(n), right = new Float32Array(n);
  e.render(new Float32Array(FS / 2), new Float32Array(FS / 2), rpm);
  set(e);
  e.render(left, right, rpm);
  return { left, right, e };
}
/** How strong one frequency is, allowing for the engine's slight wander. */
function strength(x, hz) {
  let best = 0;
  for (let f = hz * 0.98; f <= hz * 1.02; f += 0.4) {
    let c = 0, s = 0;
    for (let i = 0; i < x.length; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length), a = (2 * Math.PI * f * i) / FS; c += x[i] * w * Math.cos(a); s += x[i] * w * Math.sin(a); }
    best = Math.max(best, Math.hypot(c, s));
  }
  return best;
}
const db = (a, b) => 20 * Math.log10(a / b);

test('every engine fires inside its two turns, in order, with the right gaps', () => {
  for (const { id, bangs } of ENGINES) {
    const a = bangs.map((b) => b[0]);
    assert.deepEqual(a, [...a].sort((x, y) => x - y), id);
    assert.ok(a.at(-1) < 720 && a[0] >= 0, id);
  }
  const gaps = (id, pipe) => { const a = get(id).filter((b) => b[1] === pipe).map((b) => b[0]); return a.map((v, i) => (i + 1 < a.length ? a[i + 1] : a[0] + 720) - v); };
  assert.deepEqual(gaps('crossv8', 0), [270, 180, 90, 180]);
  assert.deepEqual([...gaps('crossv8', 1)].sort(), [180, 180, 270, 90]);
  assert.deepEqual(gaps('flatv8', 0), [180, 180, 180, 180]);
  assert.deepEqual(gaps('vtwin', 0), [315, 405]);
});

test('the V8 burble is there: a crossplane pipe carries the slow beats that a flat-plane one lacks', () => {
  const rpm = 3000, half = rpm / 120; // one beat every two turns
  const cross = sound(get('crossv8'), rpm).left, flat = sound(get('flatv8'), rpm).left;
  const slow = (x) => Math.max(strength(x, half * 3), strength(x, half * 5));
  const main = (x) => Math.max(strength(x, half * 4), strength(x, half * 8));
  const a = db(slow(cross), main(cross)), b = db(slow(flat), main(flat));
  assert.ok(a > -8, `crossplane ${a.toFixed(1)} dB`);
  assert.ok(b < -18, `flat-plane ${b.toFixed(1)} dB`);
});

test('slowed right down, you hear separate bangs at the right moments', () => {
  const { left } = sound([[0, 0], [270, 0]], 60, 4);
  const hits = [];
  for (let i = 0, quiet = 0; i < left.length; i++) { if (Math.abs(left[i]) > 0.3) { if (quiet > FS * 0.12) hits.push(i / FS); quiet = 0; } else quiet++; }
  const gaps = hits.slice(1).map((v, i) => v - hits[i]);
  assert.ok(gaps.length >= 2, `${hits.length} hits`);
  for (const g of gaps) assert.ok(Math.min(Math.abs(g - 0.75), Math.abs(g - 1.25)) < 0.05, `gap ${g}`); // 270 and 450 degrees at one turn a second
});

test('it stays finite, centred and about equally loud, whatever you build', () => {
  const own = [[0, 0], [15, 0], [30, 0], [45, 1]];
  for (const bangs of [...ENGINES.map((e) => e.bangs), own]) for (const rpm of [60, 900, 8500]) {
    const { left, right } = sound(bangs, rpm, rpm < 100 ? 2.5 : 1); // at 60 rpm one lap takes two seconds
    let sum = 0, peak = 0;
    for (const x of [left, right]) for (const v of x) { assert.ok(Number.isFinite(v)); sum += v; peak = Math.max(peak, Math.abs(v)); }
    assert.ok(Math.abs(sum / left.length / 2) < 0.03, 'centred');
    assert.ok(peak > 0.12 && peak < 0.99, `peak ${peak} with ${bangs.length} at ${rpm}`);
  }
});

test('notes are named correctly', () => {
  assert.equal(note(440), 'A4'); assert.equal(note(261.6), 'C4'); assert.equal(note(98), 'G2');
  assert.equal(rate(get('crossv8'), 6000), 400);
});
