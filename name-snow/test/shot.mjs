// node test/shot.mjs '[{"out":"/tmp/a.png","w":1280,"h":720,"name":"Viswes"}]'
import { createRequire } from 'module'; const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright'); import { serve } from './serve.mjs';
const port = await serve(), b = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const { out, w = 1280, h = 720, name = 'Snow', y = 'red', scale = 1, js } of JSON.parse(process.argv[2])) {
  const T = Date.now(), p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale }); p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('console', m => m.type() === 'error' && console.log(m.text().slice(0, 900)));
  await p.goto(`http://localhost:${port}/?n=${encodeURIComponent(name)}&y=${y}`); await p.waitForFunction(() => window.snow); await p.evaluate(async ({ name, js }) => { snow.freeze = true; snow.tier(0); await snow.whole(name); snow.still(); if (js) await eval(js); snow.view.zoom = snow.view.want; snow.step(.001); }, { name, js }); console.log(out, await p.evaluate(() => JSON.stringify(snow.info())), Date.now() - T, 'ms'); await p.screenshot({ path: out, timeout: 60000 }); await p.close();
}
await b.close(); process.exit(0);
