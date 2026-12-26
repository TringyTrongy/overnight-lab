// node dev/car-shot.mjs <w>x<h> "<query>" <out.jpg|png> ["<query>" <out> ...]   Several pictures of the car viewer in one browser, read straight from the canvas.
import { launch } from '../tools/browser.mjs';
import fs from 'node:fs'; import path from 'node:path';
const [size, ...rest] = process.argv.slice(2), [w, h] = size.split('x').map(Number), b = await launch(); let code = 0;
try {
  const p = await b.newPage({ viewport: { width: w, height: h } }); p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning' || m.text().includes('built in')) console.log(`[${m.type()}]`, m.text().slice(0, 1500)); }); p.on('pageerror', e => console.log('[pageerror]', String(e.stack || e).slice(0, 900)));
  for (let i = 0; i < rest.length; i += 2) { const t = Date.now(); await p.goto(`http://localhost:5173/dev/car-view.html?still=1&${rest[i]}`, { waitUntil: 'load', timeout: 60000 }); await p.waitForFunction('window.__ready===true', null, { timeout: 120000 }); const out = rest[i + 1], r = await p.evaluate(t => [window.__snap(t), window.__stats], out.endsWith('png') ? 'image/png' : 'image/jpeg'); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, Buffer.from(r[0].split(',')[1], 'base64')); console.log(out, JSON.stringify(r[1]), Date.now() - t, 'ms'); }
} catch (e) { code = 1; console.log('[fail]', String(e.message).slice(0, 600)); } finally { await b.close(); } process.exit(code);
