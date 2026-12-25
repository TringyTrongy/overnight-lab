// node test/shot.mjs '[{"out":"/tmp/a.png","w":1200,"h":675,"say":"Never stop learning","yaw":0,"pitch":0}]'
import { createRequire } from 'module'; const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright'); import { serve } from './serve.mjs';
const port = await serve(), b = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const { out, w = 1200, h = 675, say, yaw = 0, pitch = 0, scale = 1, hash = '', js } of JSON.parse(process.argv[2])) {
  const T = Date.now(), p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale, hasTouch: w < 600 }); p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('console', m => m.type() === 'error' && console.log(m.text().slice(0, 900)));
  await p.goto(`http://localhost:${port}/${hash}`); await p.waitForFunction(() => window.wa?.info().n); console.log(out, await p.evaluate(async ({ say, yaw, pitch, js }) => { wa.freeze = true; wa.tier(0); let ms = 0; if (say) { const t = performance.now(); await wa.build(say); ms = performance.now() - t; } wa.view.u.move.value = 1; if (js) eval(js); wa.set(yaw, pitch); wa.step(.001); const i = wa.info(); return JSON.stringify({ n: i.n, K: i.K, covered: +i.covered.toFixed(3), ms: Math.round(ms) }); }, { say, yaw, pitch, js }), Date.now() - T, 'ms'); await p.screenshot({ path: out, timeout: 60000 }); await p.close();
}
await b.close(); process.exit(0);
