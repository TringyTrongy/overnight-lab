import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { squeeze } from '../src/squeeze.js';
import { SAMPLES } from '../src/samples.js';
import { webPage } from '../src/export.js';

const run = (frames, w, h, count, opt) => { const it = squeeze(frames, w, h, count, opt); let r, last = 0; while (!(r = it.next()).done) { assert.ok(r.value.done >= last && r.value.done <= 1, 'progress only goes up'); last = r.value.done; } return r.value; };
// error once neighbouring dots blend, on a 0 to 255 scale
const error = (raw, { index, film }, w, h, count) => { let s = 0, m = 0; const n = w * h; for (let t = 0; t < count; t += 3) for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) for (let c = 0; c < 3; c++) { let e = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const i = (y + a) * w + x + b; e += raw[(t * n + i) * 3 + c] - film[(t * 256 + index[i]) * 3 + c]; } s += (e / 9) ** 2; m++; } return Math.sqrt(s / m); };

for (const [name, limit] of [['lamp', 7], ['globe', 14]]) test(`${name}: one picture and 256 colours stay close to the clip`, () => {
  const w = 160, h = 120, count = 32, raw = SAMPLES[name](w, h, count), out = run(raw, w, h, count);
  assert.equal(out.index.length, w * h); assert.equal(out.film.length, count * 768);
  const e = error(raw, out, w, h, count); assert.ok(e < limit, `error ${e.toFixed(1)}`);
});

test('a clip with few colours is kept exactly', () => {
  const w = 24, h = 16, count = 12, raw = new Uint8Array(w * h * count * 3); // four squares that blink out of step
  for (let t = 0; t < count; t++) for (let i = 0; i < w * h; i++) { const q = ((i % w) >= 12 ? 1 : 0) + (i >= w * 8 ? 2 : 0), on = (t + q * 3) % 12 < 6; raw.set(on ? [200, 40 * q, 30] : [10, 20, 60 + 40 * q], (t * w * h + i) * 3); }
  const { index, film } = run(raw, w, h, count, { dither: 0 });
  for (let t = 0; t < count; t++) for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) assert.equal(film[(t * 256 + index[i]) * 3 + c], raw[(t * w * h + i) * 3 + c]);
});

test('very short, tiny and black clips do not break it', () => { for (const [w, h, count] of [[16, 16, 8], [16, 40, 9]]) { const out = run(new Uint8Array(w * h * count * 3), w, h, count); assert.ok(out.film.every((v) => v === 0)); } });

test('the baked samples are whole', () => { for (const name of Object.keys(SAMPLES)) { const b = readFileSync(new URL(`../samples/${name}.bin`, import.meta.url)); const [w, h, count] = [0, 2, 4].map((o) => b.readUInt16LE(o)); assert.equal(b.length, 6 + w * h + count * 768); } });

test('the saved web page carries the clip and valid code', () => {
  const index = Uint8Array.from({ length: 64 }, (_, i) => i * 4), film = Uint8Array.from({ length: 9 * 768 }, (_, i) => i & 255), html = webPage({ w: 8, h: 8, count: 9, index, film, loop: false, fps: 16 }), code = html.match(/<script>([\s\S]*)<\/script>/)[1];
  new Function(code); const [p, f] = [...html.matchAll(/get\("([^"]+)"\)/g)].map((m) => Buffer.from(m[1], 'base64'));
  assert.deepEqual([...p], [...index]); assert.deepEqual([...f], [...film]);
});
