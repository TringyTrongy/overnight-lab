// node dev/effects-shots.mjs WxH "page params" name="scene params" ...   One page load, many pictures: shots/effects/<name>.png
import { launch } from '../tools/browser.mjs';
import fs from 'node:fs';
const [size, page, ...scenes] = process.argv.slice(2), [w, h] = size.split('x').map(Number), b = await launch();
try {
  const p = await b.newPage({ viewport: { width: w, height: h } }); p.setDefaultTimeout(400000); p.on('console', m => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}]`, m.text().slice(0, 500)); }); p.on('pageerror', e => console.log('[pageerror]', String(e.stack || e).slice(0, 700)));
  const t0 = Date.now(); await p.goto(`http://localhost:5173/dev/effects-real.html?wait&${page}`, { timeout: 400000 }); await p.waitForFunction('window.__ready===true'); console.log('loaded', Date.now() - t0, 'ms'); fs.mkdirSync('shots/effects', { recursive: true });
  for (const s of scenes) { const i = s.indexOf('='), t = Date.now(), url = await p.evaluate(q => { const info = window.scene(q); return [info, document.getElementById('c').toDataURL('image/png')]; }, s.slice(i + 1)); fs.writeFileSync(`shots/effects/${s.slice(0, i)}.png`, Buffer.from(url[1].split(',')[1], 'base64')); console.log(s.slice(0, i), Date.now() - t, 'ms\n  ' + url[0].join('\n  ')); }
} catch (e) { console.log('[fail]', e.message.slice(0, 400)); } finally { await b.close(); }
