// node test/shot.mjs '[{"out":"/tmp/a.png","w":1200,"h":675,"ex":"hello","glaze":"celadon","t":0.4}]'
import { createRequire } from 'module'; const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright'); import { serve } from './serve.mjs';
const port = await serve(), b = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const { out, w = 1200, h = 675, ex = 'hello', glaze = 'celadon', t = -1, scale = 1, js } of JSON.parse(process.argv[2])) {
  const T = Date.now(), p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale, hasTouch: w < 600 }); p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('console', m => m.type() === 'error' && console.log(m.text().slice(0, 900)));
  await p.goto(`http://localhost:${port}/?glaze=${glaze}`); await p.waitForFunction(() => window.pot?.info().n); console.log(out, await p.evaluate(async ({ ex, t, js }) => { pot.freeze = true; document.querySelector('#stage').style.transition = 'none'; pot.tier(0); await pot.load(ex, false); pot.at(t); if (js) await eval(js); pot.studio.h = Math.max(62, pot.studio.top); for (let i = 0; i < 3; i++) pot.step(.6); return JSON.stringify(pot.info()); }, { ex, t, js }), Date.now() - T, 'ms'); await p.screenshot({ path: out, timeout: 60000 }); await p.close();
}
await b.close(); process.exit(0);
