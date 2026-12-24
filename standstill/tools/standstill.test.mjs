import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, inflateSync } from 'node:zlib';
import { indexedPNG } from '../src/save.js';
import { compile, shade } from '../src/picture.js';
import { makeEnv } from '../src/light.js';
import { scenes } from '../src/scenes/index.js';
import { menu } from '../src/scenes/menu.js';

test('Save PNG writes a real 8-bit indexed PNG', async () => {
  const w = 5, h = 3, index = Uint8Array.from({ length: 15 }, (_, i) => i * 17), pal = new Uint8ClampedArray(1024).map((_, i) => i & 255);
  const b = Buffer.from(await (await indexedPNG(w, h, index, pal)).arrayBuffer()), parts = {};
  assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  for (let i = 8; i < b.length;) { const n = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8); assert.equal(b.readUInt32BE(i + 8 + n), crc32(b.subarray(i + 4, i + 8 + n)), `${type} checksum`); parts[type] = b.subarray(i + 8, i + 8 + n); i += 12 + n; }
  assert.deepEqual([parts.IHDR.readUInt32BE(0), parts.IHDR.readUInt32BE(4), parts.IHDR[8], parts.IHDR[9]], [w, h, 8, 3]);
  assert.equal(parts.PLTE.length, 768);
  const raw = inflateSync(parts.IDAT); for (let y = 0; y < h; y++) assert.deepEqual([...raw.subarray(y * (w + 1) + 1, (y + 1) * (w + 1))], [...index.subarray(y * w, y * w + w)]);
});

const at = (art, mood, env) => shade(art.entries, makeEnv({ ...env, mood }), new Float32Array(1024));
const build = (name, w, h, seed, strip) => { const pic = scenes[name].paint(w, h, seed); if (strip) pic.overlays = undefined; return compile(pic, 256, scenes[name].mood); };

test('the page lists exactly the scenes that exist', () => assert.deepEqual(Object.keys(menu), Object.keys(scenes)));

for (const name of Object.keys(scenes)) {
  test(`${name}: fits in 256 colours, at any shape and seed`, () => {
    for (const [w, h, seed] of [[400, 225, menu[name].seed], [190, 330, 101], [420, 180, 31337], [320, 200, 999999]]) {
      const art = build(name, w, h, seed);
      assert.ok(art.entries.length <= 256, `${art.entries.length} colours`);
      assert.equal(art.index.length, w * h);
      assert.ok(art.index.every((i) => i < art.entries.length), 'every pixel points at a real colour');
      assert.equal(art.entries.reduce((s, e) => s + e.count, 0), w * h);
      for (const env of [{ hour: 0 }, { hour: 6, rain: 1 }, { hour: 12.3 }, { hour: 18.4 }, { hour: 23.9, rain: 0.5, flash: 1 }]) assert.ok(at(art, scenes[name].mood, { time: 7, ...env }).every(Number.isFinite), 'no broken colours');
    }
  });

  test(`${name}: the same seed paints the same picture`, () => {
    assert.deepEqual(build(name, 240, 160, 5).index, build(name, 240, 160, 5).index);
    assert.notDeepEqual(build(name, 240, 160, 5).index, build(name, 240, 160, 6).index);
  });

  test(`${name}: falling weather leaves no trace when it is dry`, () => {
    // Render with and without the weather painted in, and compare.
    const a = build(name, 320, 180, 5), b = build(name, 320, 180, 5, true);
    for (const hour of [7, 12.5, 18]) {
      const p = at(a, scenes[name].mood, { hour, time: 3 }), q = at(b, scenes[name].mood, { hour, time: 3 }); let sum = 0, n = 0;
      for (let i = 0; i < a.index.length; i++) { if (!['rain', 'snowfall'].includes(a.entries[a.index[i]].group)) continue; n++; for (let c = 0; c < 3; c++) sum += Math.abs(p[a.index[i] * 4 + c] - q[b.index[i] * 4 + c]); }
      assert.ok(n > 50, 'there is weather to test'); assert.ok(sum / n / 3 < 11, `average trace ${(sum / n / 3).toFixed(1)} of 255 at ${hour}`);
    }
  });
}
