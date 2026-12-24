// Records a video of the page frame by frame, so it is smooth however slow the machine is.
// node test/clip.mjs out.mp4 width height scale fps [from] [to]   (frames are kept in out.mp4.frames, so a run can resume)
import { createRequire } from 'module'; const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
import { serve } from './serve.mjs'; import fs from 'fs'; import { execFileSync } from 'child_process';
const [out, W, H, SC, FPS] = process.argv.slice(2).map((v, i) => i ? +v : v), port = await serve(), dir = out + '.frames'; fs.mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SC }); p.on('pageerror', e => console.log(e.message));
// time in seconds: [when, what, ...args]. Slices are given as fractions of the picture.
const SCRIPT = JSON.parse(fs.readFileSync(process.env.SCRIPT || new URL('clip.json', import.meta.url)));
await p.goto(`http://localhost:${port}/?s=${SCRIPT.start}&tier=3&clean`); await p.waitForFunction(() => window.regrow?.info().steps > 0);
await p.evaluate(() => { regrow.freeze = true; regrow.touch(); regrow.setPause(true); regrow.stage.controls.autoRotate = true; regrow.stage.pace = () => {}; regrow.stage.renderer.shadowMap.autoUpdate = true; document.querySelector('#hint').style.display = 'none';
  regrow.stage.setTier(0); regrow.next = n => new Promise(r => { const f = e => { if (e.data.type === 'frame') { regrow.worker.removeEventListener('message', f); setTimeout(r); } }; regrow.worker.addEventListener('message', f); regrow.worker.postMessage({ type: 'step', n }); }); });
let t = 10000, acc = 0, cues = [...SCRIPT.cues], line = null; const N = SCRIPT.seconds * FPS; await p.evaluate(() => document.querySelector('#again').click()); await p.evaluate(() => { regrow.setPause(true); });
for (let f = 0; f < N; f++) {
  const s = f / FPS; t += 1000 / FPS;
  while (cues.length && cues[0][0] <= s) { const [, k, ...a] = cues.shift();
    if (k === 'slice') line = { a, s };
    if (k === 'bite') await p.evaluate(([x, y, r]) => { const h = regrow.stage.pick(x * innerWidth, y * innerHeight); if (h >= 0) regrow.send(regrow.stage.bite(h, r)); }, a);
    if (k === 'choose') { await p.evaluate(async k => { await regrow.choose(k); regrow.setPause(true); regrow.stage.controls.autoRotate = true; }, a[0]); await p.waitForTimeout(400); }
    if (k === 'spin') await p.evaluate(v => { regrow.stage.controls.autoRotateSpeed = v; }, a[0]); }
  if (line) { const k = Math.min(1, (s - line.s) / .3), [x0, y0, x1, y1] = line.a; await p.evaluate(([x0, y0, x1, y1, k]) => { const w = innerWidth, h = innerHeight; regrow.trail(x0 * w, y0 * h, (x0 + (x1 - x0) * k) * w, (y0 + (y1 - y0) * k) * h, k < 1); if (k >= 1) regrow.send(regrow.stage.slice(x0 * w, y0 * h, x1 * w, y1 * h)); }, [x0, y0, x1, y1, k]); if (k >= 1) line = null; }
  acc += (SCRIPT.rate || 24) / FPS; const n = Math.floor(acc); acc -= n; if (n) await p.evaluate(n => regrow.next(n), n);
  await p.evaluate(t => { regrow.draw(t); }, t); await p.screenshot({ path: `${dir}/${String(f).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 95, timeout: 60000 });
  if (f % 30 === 0) console.log(f, '/', N);
}
await b.close(); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', FPS, '-i', `${dir}/%05d.jpg`, '-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]); process.exit(0);
