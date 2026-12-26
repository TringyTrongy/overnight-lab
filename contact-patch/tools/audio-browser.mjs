// node tools/audio-browser.mjs [--build]   Loads dev/audio-lab.html in headless Chromium and checks that the worklet runs.
// Without a flag it uses the running dev server; with --build it makes a production build in a temporary folder, serves that for the length of the test and deletes it.
import { launch } from './browser.mjs';
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), built = process.argv.includes('--build'); let url = 'http://localhost:5173/dev/audio-lab.html', server, dir, code = 0;
if (built) {
  const { build } = await import('vite'); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-audio-')); await build({ root, logLevel: 'warn', build: { outDir: dir, emptyOutDir: true, rolldownOptions: { input: path.join(root, 'dev/audio-lab.html') } } });
  const list = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? walk(path.join(d, f.name)) : list.push(path.relative(dir, path.join(d, f.name)) + ' ' + fs.statSync(path.join(d, f.name)).size); })(dir); console.log('build:', list.join(', '));
  const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }; server = http.createServer((q, r) => { const f = path.join(dir, path.normalize(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404).end(); return; } r.writeHead(200, { 'content-type': type[path.extname(f)] ?? 'application/octet-stream' }).end(fs.readFileSync(f)); }); await new Promise(r => server.listen(0, '127.0.0.1', r)); url = `http://127.0.0.1:${server.address().port}/dev/audio-lab.html`;
}
const b = await launch(); try {
  const p = await b.newPage(); p.on('console', m => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}]`, m.text().slice(0, 400)); }); p.on('pageerror', e => { code = 1; console.log('[pageerror]', String(e.stack || e).slice(0, 800)); });
  await p.goto(url, { waitUntil: 'load' }); await p.waitForFunction('window.__ready===true', null, { timeout: 40000 });
  const run = async (name, js) => { try { console.log(name, JSON.stringify(await p.evaluate(js), (_, v) => (typeof v === 'number' ? Number(v.toPrecision(4)) : v))); } catch (e) { code = 1; console.log(name, 'FAILED', e.message.slice(0, 400)); } };
  await run('offline, player only     ', 'lab.offline(4,false,"low")'); await run('offline, 6 opponents, pan ', 'lab.offline(4,true,"low")'); await run('offline, 6 opponents, HRTF', 'lab.offline(4,true,"high")'); await run('offline, no frames sent   ', 'lab.offline(2,false,"low",true)'); await run('mixer cost in this browser, % of real time, player / with 6 opponents', '[lab.cost(false), lab.cost(true)]'); await run('live context', 'lab.live()');
} finally { await b.close(); server?.close(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); } process.exit(code);
