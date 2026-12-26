// node tools/shot.mjs <path> <out.png> [--w 1280] [--h 720] [--wait ms] [--until "js expr"] [--eval "js"] [--timeout ms]
// Opens http://localhost:5173/<path>, waits for window.__ready (or --until), runs --eval, saves a screenshot, prints console errors.
import { launch } from './browser.mjs';
import path from 'node:path'; import fs from 'node:fs';
const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; };
const [url, out] = a; const timeout = Number(opt('timeout', 45000));
const b = await launch(); let code = 0;
try {
  const p = await b.newPage({ viewport: { width: Number(opt('w', 1280)), height: Number(opt('h', 720)) } });
  p.on('console', m => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}]`, m.text().slice(0, 600)); });
  p.on('pageerror', e => { code = 1; console.log('[pageerror]', String(e.stack || e).slice(0, 900)); });
  await p.goto('http://localhost:5173/' + url.replace(/^\//, ''), { waitUntil: 'load', timeout });
  await p.waitForFunction(opt('until', 'window.__ready===true'), null, { timeout }).catch(e => { code = 1; console.log('[not ready]', e.message.split('\n')[0]); });
  if (opt('eval')) console.log('eval:', JSON.stringify(await p.evaluate(opt('eval'))));
  await p.waitForTimeout(Number(opt('wait', 200)));
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  await p.screenshot({ path: out, timeout }); console.log('saved', out);
} catch (e) { code = 1; console.log('[fail]', e.message.slice(0, 500)); } finally { await b.close(); }
process.exit(code);
