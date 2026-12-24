// Squeezes the built-in samples ahead of time so the page has something to show at once.
import { writeFileSync } from 'node:fs';
import { SAMPLES } from '../src/samples.js';
import { squeeze } from '../src/squeeze.js';
const w = 320, h = 240, count = 48;
for (const name of Object.keys(SAMPLES)) {
  const it = squeeze(SAMPLES[name](w, h, count), w, h, count, { rounds: 14 }); let r; while (!(r = it.next()).done);
  const { index, film } = r.value, head = new Uint8Array(new Uint16Array([w, h, count]).buffer);
  writeFileSync(new URL(`../samples/${name}.bin`, import.meta.url), Buffer.concat([head, index, film])); console.log(name, 6 + index.length + film.length, 'bytes');
}
