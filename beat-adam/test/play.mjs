// Plays the game in real Chromium and photographs it.
// node test/play.mjs '[{"out":"/tmp/a.png","w":1200,"h":675,"q":"?m=7","at":-1}]'   at: race seconds, -1 for the start screen, "end" for the result
import { createRequire } from 'module'; const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright'); import { serve } from './serve.mjs';
const port = await serve(), b = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const { out, w = 1200, h = 675, q = '?m=7', at = -1, js } of JSON.parse(process.argv[2])) {
  const T = Date.now(), p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: w < 600, isMobile: w < 600 }); p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('console', m => /error/.test(m.type()) && !/404/.test(m.text()) && console.log(m.text().slice(0, 600)));
  await p.goto(`http://localhost:${port}/${q}${q ? '&' : '?'}bot&fast`); await p.evaluate(() => { game.freeze = true; }); await p.waitForFunction(() => game.mode === 'ready', null, { timeout: 60000 }); console.log('built in', Date.now() - T, 'ms');
  const r = await p.evaluate(async ({ at, js }) => { const ends = Object.fromEntries(Object.entries(game.crew).map(([k, c]) => [k, c.end])); let vmax = 0; if (at !== -1) { game.start(); for (let i = 0; i < 4000 && game.mode === 'race' && (at === 'end' || game.t < at); i++) { game.step(1 / 60); vmax = Math.max(vmax, game.me.v); } if (at === 'end') for (let i = 0; i < 260; i++) game.step(1 / 60); } if (js) eval(js); await new Promise(r => setTimeout(r, 60)); game.setTier(1); game.step(1e-4); game.draw(); game.draw(); return { ends, t: game.t, you: game.me.done, v: game.me.v, vmax, start: game.race.start }; }, { at, js }); console.log(JSON.stringify(r));
  await p.waitForTimeout(300); try { await p.screenshot({ path: out, timeout: 25000 }); } catch { console.log('no picture', out); } console.log(out, Date.now() - T, 'ms'); await p.close();
}
await b.close(); process.exit(0);
