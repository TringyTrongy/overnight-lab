// node tools/try.mjs clip.mp4 out.png [seconds] [width]   Squeezes a real video and shows original over result.
import { spawnSync, execFileSync } from 'node:child_process';
import { squeeze } from '../src/squeeze.js';
import { writeRGB } from '../../standstill/tools/png.mjs';
const [, , src, out, secs = 3, width = 240, dith = 0.85, bias = 40, rounds = 9] = process.argv, fps = 16;
const [iw, ih] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', src]).toString().split(',').map(Number);
const w = +width, h = Math.round((w * ih) / iw / 2) * 2;
const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', src, '-t', secs, '-vf', `fps=${fps},scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e9 }).stdout;
const count = Math.floor(raw.length / (w * h * 3)); let t0 = Date.now();
const it = squeeze(raw, w, h, count, { dither: +dith, bias: +bias, rounds: +rounds }); let r; while (!(r = it.next()).done);
const { index, film } = r.value; let se = 0; const n = w * h;
for (let t = 0; t < count; t++) for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const e = raw[(t * n + i) * 3 + c] - film[(t * 256 + index[i]) * 3 + c]; se += e * e; }
// error after a small blur, which is closer to what an eye at arm's length sees
let sb = 0, nb = 0; for (let t = 0; t < count; t += 4) for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) for (let c = 0; c < 3; c++) { let e = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const i = (y + a) * w + x + b; e += raw[(t * n + i) * 3 + c] - film[(t * 256 + index[i]) * 3 + c]; } sb += (e / 9) ** 2; nb++; }
console.log(`blurred ${Math.sqrt(sb / nb).toFixed(1)} `, `${w}x${h} x ${count} frames in ${Date.now() - t0}ms, rms error ${Math.sqrt(se / (n * count * 3)).toFixed(1)}`);
const show = [0, 0.33, 0.66, 0.99].map((f) => Math.floor(f * (count - 1))), pic = new Uint8Array(w * 4 * h * 2 * 3);
show.forEach((t, k) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { const i = y * w + x; pic[(y * w * 4 + k * w + x) * 3 + c] = raw[(t * n + i) * 3 + c]; pic[((y + h) * w * 4 + k * w + x) * 3 + c] = film[(t * 256 + index[i]) * 3 + c]; } });
writeRGB(out, w * 4, h * 2, pic);
