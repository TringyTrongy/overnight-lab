// node dev/scenery-shots.mjs <outDir> track/name=query track/name=query ...   One page load per track, many pictures.
import { launch } from '../tools/browser.mjs'; import fs from 'node:fs';
const [dir, ...views] = process.argv.slice(2), W = Number(process.env.W || 960), H = Number(process.env.H || 540), extra = process.env.Q || ''; const by = new Map();
for (const v of views) { const i = v.indexOf('='), [t, n] = v.slice(0, i).split('/'); if (!by.has(t)) by.set(t, []); by.get(t).push([n, v.slice(i + 1)]); }
const b = await launch(); try {
  for (const [track, list] of by) try {
    fs.mkdirSync(`${dir}/${track}`, { recursive: true }); const p = await b.newPage({ viewport: { width: W, height: H } }); let n = 0; p.on('console', m => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('KHR_parallel') && n++ < 8) console.log(`[${m.type()}]`, m.text().slice(0, 1500)); }); p.on('pageerror', e => console.log('[pageerror]', String(e.stack || e).slice(0, 900)));
    await p.goto(`http://localhost:5173/dev/scenery-view.html?track=${track}&clean&frames=0&${extra}`, { waitUntil: 'load', timeout: 60000 }); await p.waitForFunction('window.__ready===true', null, { timeout: 150000 });
    for (const [name, q] of list) { console.log(track, name, JSON.stringify(await p.evaluate(s => window.show(s), 'clean&frames=2&' + extra + '&' + q))); await p.screenshot({ path: `${dir}/${track}/${name}.png`, timeout: 60000 }); } await p.close();
  } catch (e) { console.log('[fail]', track, e.message.slice(0, 600)); }
} finally { await b.close(); }
