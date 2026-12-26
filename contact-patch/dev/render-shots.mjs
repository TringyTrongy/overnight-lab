// Many pictures of one circuit in one page load: node dev/render-shots.mjs [WxH] "base query" name="query" ... Saves to shots/render/<name>.png and prints the counts.
import { launch } from '../tools/browser.mjs';
import fs from 'node:fs';
let a = process.argv.slice(2), [w, h] = [1280, 720]; if (/^\d+x\d+$/.test(a[0])) [w, h] = a.shift().split('x').map(Number); const base = a.shift(), b = await launch(); fs.mkdirSync('shots/render', { recursive: true });
try {
  const p = await b.newPage({ viewport: { width: w, height: h } }); p.on('console', m => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}]`, m.text().slice(0, 700)); }); p.on('pageerror', e => console.log('[pageerror]', String(e.stack || e).slice(0, 900)));
  const t0 = Date.now(); await p.goto(`http://localhost:5173/dev/render-scene.html?${base}&${a[0].slice(a[0].indexOf('=') + 1)}`, { waitUntil: 'load', timeout: 120000 }); await p.waitForFunction('window.__ready===true', null, { timeout: 240000 }); console.log('loaded', Date.now() - t0, 'ms');
  for (const [i, x] of a.entries()) { const k = x.indexOf('='), name = x.slice(0, k), qs = x.slice(k + 1), t = Date.now(); const q = /(?:^|&)q=(\w+)/.exec(qs)?.[1]; const s = i ? await p.evaluate(([u, q]) => (q && window.preset(q), window.show(u)), [`${base}&${qs}`, q]) : await p.evaluate('window.S'); await p.screenshot({ path: `shots/render/${name}.png`, timeout: 120000 }); console.log(name, Date.now() - t, 'ms', JSON.stringify(s)); }
} catch (e) { console.log('[fail]', e.message.slice(0, 600)); process.exitCode = 1; } finally { await b.close(); }
