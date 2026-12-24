// Renders a short video of the scenes with their live palette underneath.
// node tools/clip.mjs out.mp4   (needs ffmpeg and a TTF of Departure Mono in FONT)
import { spawn } from 'node:child_process';
import { compile, shade } from '../src/picture.js';
import { makeEnv } from '../src/light.js';
import { flat, describe } from '../src/numbers.js';
import { scenes } from '../src/scenes/index.js';
import { menu } from '../src/scenes/menu.js';

const out = process.argv[2] || 'clip.mp4', FONT = process.env.FONT, FPS = 30, W = 1080, H = 1350, S = 3, PW = 360, PH = 296, TOP = 176;
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// scene, seconds, what the clock, weather and flat colours do over 0..1
const SHOTS = [
  { scene: 'ghats', s: 10, hour: (t) => 4.9 + 15.6 * t, rain: () => 0 },
  { scene: 'street', s: 6.5, hour: (t) => 18.2 + 2.6 * t, rain: () => 1 },
  { scene: 'tarn', s: 7.5, hour: (t) => 21.8 + t, rain: () => 0, flat: (t) => smooth(0.5, 0.56, t) * smooth(0.86, 0.8, t) },
  { scene: 'coast', s: 7, hour: (t) => 18.0 + 4 * smooth(0, 0.6, t), rain: () => 0 },
];
const LINES = [
  [0, 4.6, 'This picture', 'never changes.'], [4.9, 9.8, 'Only its 256', 'colours do.'],
  [10.2, 16.2, 'The rain was', 'always there.'], [16.7, 20.0, 'So was', 'the aurora.'], [20.4, 23.6, 'Same picture,', 'flat colours.'],
  [24.3, 30.8, 'Standstill', 'tringytrongy.github.io/overnight-lab/standstill'],
];
const esc = (s) => s.replace(/[:,']/g, (c) => '\\' + c);
const draw = LINES.flatMap(([a, b, l1, l2]) => [[l1, 24, 66], [l2, l2.length > 15 ? 112 : 96, l2.length > 15 ? 33 : 66]].map(([t, y, size]) => `drawtext=fontfile=${FONT}:text='${esc(t)}':x=36:y=${y}:fontsize=${size}:fontcolor=0xf3ead8:enable='between(t,${a},${b})'`)).join(',');
const total = SHOTS.reduce((s, q) => s + q.s, 0);
const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', `${FPS}`, '-i', '-', '-vf', draw, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-tune', 'animation', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
let clock = 20;
for (const q of SHOTS) {
  const sc = scenes[q.scene], art = compile(sc.paint(PW, PH, menu[q.scene].seed), 256, sc.mood), nums = flat(describe(art.entries, shade, makeEnv, sc.mood)), pal = new Uint8ClampedArray(1024), n = Math.round(q.s * FPS);
  for (let f = 0; f < n; f++) {
    const t = f / n, k = q.flat ? q.flat(t) : 0, fade = smooth(0, 0.35, f / FPS) * smooth(0, 0.35, (n - f) / FPS);
    clock += 1 / FPS;
    shade(art.entries, makeEnv({ hour: q.hour(t) % 24, rain: q.rain(t), time: clock, mood: sc.mood }), pal);
    for (let i = 0; i < 1024; i++) pal[i] = (pal[i] + (nums[i] - pal[i]) * k) * fade;
    const buf = Buffer.alloc(W * H * 3); for (let i = 0; i < buf.length; i += 3) { buf[i] = 14; buf[i + 1] = 16; buf[i + 2] = 32; }
    const row = Buffer.alloc(W * 3);
    for (let y = 0; y < PH; y++) {
      for (let x = 0; x < PW; x++) { const c = art.index[y * PW + x] * 4; for (let s = 0; s < S; s++) { const o = (x * S + s) * 3; row[o] = pal[c]; row[o + 1] = pal[c + 1]; row[o + 2] = pal[c + 2]; } }
      for (let s = 0; s < S; s++) row.copy(buf, (TOP + y * S + s) * W * 3);
    }
    const cell = 32, x0 = 28, y0 = TOP + PH * S + 14;
    for (let i = 0; i < 256; i++) for (let y = 0; y < cell - 3; y++) for (let x = 0; x < cell - 3; x++) { const o = ((y0 + (i >> 5) * cell + y) * W + x0 + (i & 31) * cell + x) * 3; buf[o] = pal[i * 4]; buf[o + 1] = pal[i * 4 + 1]; buf[o + 2] = pal[i * 4 + 2]; }
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
  }
}
ff.stdin.end(); await new Promise((r) => ff.on('close', r)); console.log(out, `${total}s`);
