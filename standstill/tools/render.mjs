// node tools/render.mjs <scene> [--seed 7] [--size 640x360] [--hours 6.3,12,18.2,22] [--rain 0] [--scale 1] [--out file.png] [--raw]
// Renders frames of a scene as one PNG contact sheet, exactly as the page would show them.
import { writeRGB } from './png.mjs';
import { compile, shade } from '../src/picture.js';
import { makeEnv } from '../src/light.js';
import { scenes } from '../src/scenes/index.js';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const name = process.argv[2] || 'ghats';
const [W, H] = arg('size', '640x360').split('x').map(Number);
const hours = arg('hours', '6.3,12,18.2,22').split(',').map(Number), rain = +arg('rain', 0), S = +arg('scale', 1), t0 = +arg('time', 4);
const cols = +arg('cols', Math.min(2, hours.length));
let t = Date.now();
const sc = scenes[name], pic = sc.paint(W, H, +arg('seed', sc.seed ?? 7));
const tp = Date.now() - t; t = Date.now();
const art = compile(pic, +arg('max', 256), sc.mood);
console.log(`${name}: painted ${tp}ms, compiled ${Date.now() - t}ms, slots ${art.painted} -> ${art.entries.length}`);
if (process.argv.includes('--groups')) { const g = {}, s = {}; art.entries.forEach((e) => { g[e.group] = (g[e.group] || 0) + 1; }); pic.slots.forEach((e) => { s[e.group] = (s[e.group] || 0) + 1; }); console.log(g, s); }
const crop = arg('crop', `0,0,${W},${H}`).split(',').map(Number);
const cw = crop[2], ch = crop[3], rows = Math.ceil(hours.length / cols);
const out = new Uint8Array(cw * S * cols * ch * S * rows * 3), pal = new Uint8ClampedArray(1024);
hours.forEach((hour, k) => {
  shade(art.entries, makeEnv({ hour, rain, time: t0 + (process.argv.includes('--anim') ? k * 0.12 : 0), mood: sc.mood, flash: +arg('flash', 0) }), pal);
  const ox = (k % cols) * cw * S, oy = Math.floor(k / cols) * ch * S;
  for (let y = 0; y < ch * S; y++) for (let x = 0; x < cw * S; x++) {
    const i = art.index[(((y / S) | 0) + crop[1]) * W + ((x / S) | 0) + crop[0]] * 4, o = ((oy + y) * cw * S * cols + ox + x) * 3;
    out[o] = pal[i]; out[o + 1] = pal[i + 1]; out[o + 2] = pal[i + 2];
  }
});
writeRGB(arg('out', '/tmp/out.png'), cw * S * cols, ch * S * rows, out);
