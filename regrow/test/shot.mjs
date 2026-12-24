// Opens the page in real Chromium and photographs it.
// node test/shot.mjs '[{"out":"/tmp/a.png","w":1200,"h":675,"q":"?s=tree","ms":4000,"js":"..."}]'
import { createRequire } from 'module'; const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
import fs from 'fs';
const jobs = JSON.parse(process.argv[2]);
import { serve } from './serve.mjs'; const port = await serve();
const b = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--headless=new', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const { out, w = 1200, h = 675, q = '', ms = 3000, js = '', wait = 600, scale = 1, tier = 1 } of jobs) {
  const t0 = Date.now(), p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale, hasTouch: w < 600 });
  p.on('console', m => ['error', 'warning'].includes(m.type()) && !/404|ReadPixels/.test(m.text()) && console.log(m.type(), m.text().slice(0, 300))); p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('response', r => r.status() >= 400 && console.log(r.status(), r.url().replace(/.*\//, '')));
  await p.goto(`http://localhost:${port}/${q}${q ? '&' : '?'}tier=3`); await p.waitForTimeout(ms);
  if (js) { const r = await p.evaluate(js.endsWith('.js') ? fs.readFileSync(js, 'utf8') : js); if (r) console.log(r); await p.waitForTimeout(wait); }
  const info = await p.evaluate(() => { regrow.freeze = true; const i = { ...regrow.info() }; delete i.buf; return JSON.stringify(i); });
  await p.evaluate(t => { const s = regrow.stage; s.setTier(t); s.renderer.shadowMap.needsUpdate = true; s.slow = -999; s.render(performance.now()); const g = s.renderer.getContext(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); }, tier);
  try { await p.screenshot({ path: out, timeout: 25000 }); } catch (e) { console.log('no screenshot', out); } console.log(out, info, Date.now() - t0 + ' ms'); await p.close();
}
await b.close(); process.exit(0);
