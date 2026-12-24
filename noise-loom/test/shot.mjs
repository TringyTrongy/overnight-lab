// node test/shot.mjs '[{"out":"/tmp/a.png","w":1200,"h":675,"q":"?ex=cat","rounds":1500,"t":1}]'
import { createRequire } from 'module'; const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright'); import { serve } from './serve.mjs';
const port = await serve(), b = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const { out, w = 1200, h = 675, q = '', rounds = 1200, t, scale = 1, js } of JSON.parse(process.argv[2])) {
  const T = Date.now(), p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale, hasTouch: w < 600 }); p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('console', m => m.type() === 'error' && console.log(m.text().slice(0, 500)));
  await p.goto(`http://localhost:${port}/${q}`); await p.evaluate(() => { nl.tier(2); }); await p.waitForFunction(r => nl.info().rounds >= r, rounds, { timeout: 60000 });
  console.log(out, await p.evaluate(({ t, js }) => { nl.freeze = true; nl.tier(0); if (t !== undefined) nl.setTime(t); if (js) eval(js); for (let i = 0; i < 40; i++) nl.step(.05); const i = { ...nl.info() }; delete i.out; return JSON.stringify(i); }, { t, js }), Date.now() - T, 'ms'); await p.screenshot({ path: out, timeout: 40000 }); await p.close();
}
await b.close(); process.exit(0);
