// node --import ./tools/drive-ts.mjs tools/clip-sound.mjs <scene dir> <out.wav>   Plays the recorded frames of tools/clip.mjs through the game's own sound mixer.
import fs from 'node:fs'; import path from 'node:path';
import { Rig, rms, peak, toDb } from '../src/audio/offline.ts'; import { carById } from '../src/cars/index.ts'; import { wav } from './audio-spectrogram.mjs';
const [dir, out] = process.argv.slice(2), d = JSON.parse(fs.readFileSync(path.join(dir, 'sound.json'), 'utf8')), r = new Rig(d.cars.map(carById)), SUB = 3; r.follow = false; let last = null;
for (let i = 0; i < d.frames.length; i++) {
  const a = d.frames[i], b = d.frames[Math.min(i + 1, d.frames.length - 1)], same = b.camera === a.camera && b.focus === a.focus, m = a.m, L = r.listener;
  r.camera = a.camera; r.focus = a.focus; Object.assign(r.env, a.env);
  for (let k = 0; k < SUB; k++) {
    const t = k / SUB, q = (x, y) => x + (same ? (y - x) * t : 0); for (let j = 0; j < a.snaps.length; j++) r.snaps[j] = j % 52 === 11 || (j % 52 >= 20 && (j % 52 - 20) % 8 === 6) ? a.snaps[j] : a.snaps[j] + (b.snaps[j] - a.snaps[j]) * t;
    const p = [q(m[12], b.m[12]), q(m[13], b.m[13]), q(m[14], b.m[14])], dt = 1 / d.fps, cut = !last || last.camera !== a.camera || last.focus !== a.focus;
    L.vel.x = same ? (b.m[12] - m[12]) / dt : 0; L.vel.y = same ? (b.m[13] - m[13]) / dt : 0; L.vel.z = same ? (b.m[14] - m[14]) / dt : 0; if (Math.hypot(L.vel.x, L.vel.y, L.vel.z) > 130 || cut) { L.vel.x = L.vel.y = L.vel.z = 0; }
    [L.pos.x, L.pos.y, L.pos.z] = p; L.forward.x = -m[8]; L.forward.y = -m[9]; L.forward.z = -m[10]; L.up.x = m[4]; L.up.y = m[5]; L.up.z = m[6];
    r.events = k === 0 ? a.events : []; r.frame(1 / d.fps / SUB); last = a;
  }
}
fs.writeFileSync(out, wav(r.L, r.R, r.fs)); console.log(out, (r.L.length / r.fs).toFixed(2), 's rms', toDb(rms(r.L)).toFixed(1), 'peak', toDb(peak(r.L)).toFixed(1));
