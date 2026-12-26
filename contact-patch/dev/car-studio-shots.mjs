// node dev/car-studio-shots.mjs <w>x<h> "<query>" <out.png> ["<query>" <out> ...]   Pictures from dev/car-studio.html in one page load.
import { launch } from '../tools/browser.mjs'; import fs from 'node:fs'; import path from 'node:path';
const [size, ...a] = process.argv.slice(2), [w, h] = size.split('x').map(Number), b = await launch(); let code = 0;
try {
  const p = await b.newPage({ viewport: { width: w, height: h } }); p.on('console', m => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}]`, m.text().slice(0, 500)); }); p.on('pageerror', e => console.log('[pageerror]', String(e.stack || e).slice(0, 600)));
  await p.goto(`http://localhost:5173/dev/car-studio.html?${a[0]}`, { waitUntil: 'load', timeout: 120000 }); await p.waitForFunction('window.__ready===true', null, { timeout: 240000 });
  for (let i = 0; i < a.length; i += 2) { const s = await p.evaluate(q => window.show(q), a[i]); fs.mkdirSync(path.dirname(a[i + 1]), { recursive: true }); await p.screenshot({ path: a[i + 1], timeout: 120000, type: a[i + 1].endsWith('png') ? 'png' : 'jpeg', ...(a[i + 1].endsWith('png') ? {} : { quality: 90 }) }); console.log(a[i + 1], JSON.stringify(s)); }
} catch (e) { code = 1; console.log('[fail]', e.message.slice(0, 400)); } finally { await b.close(); } process.exit(code);
