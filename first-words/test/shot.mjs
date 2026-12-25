// node test/shot.mjs '[{"out":"/tmp/a.png","w":1280,"h":760,"rounds":2500}]'
import { createRequire } from 'module'; const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright'); import { serve } from './serve.mjs';
const port = await serve(), b = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--no-sandbox'] });
for (const { out, w = 1280, h = 760, rounds = 1500, scale = 1, full = false, js } of JSON.parse(process.argv[2])) {
  const T = Date.now(), p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale }); p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('console', m => m.type() === 'error' && console.log(m.text().slice(0, 900)));
  await p.goto(`http://localhost:${port}/`); await p.waitForFunction(r => window.fw?.info().rounds > r, rounds, { timeout: 60000 }); if (js) await p.evaluate(js); await p.waitForTimeout(3500); await p.evaluate(() => { fw.freeze = true; fw.W.postMessage({ type: 'pause', value: true }); }); await p.waitForTimeout(800); console.log(out, await p.evaluate(() => JSON.stringify({ ...fw.info(), text: undefined })), Date.now() - T, 'ms'); await p.screenshot({ path: out, fullPage: full }); await p.close();
}
await b.close(); process.exit(0);
