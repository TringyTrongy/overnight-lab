// Adds ?v=<commit> to every local module, style and worker address, so a visitor
// never runs a mix of old and new files after a deploy. Run by the Pages workflow.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const root = new URL('..', import.meta.url), v = (process.argv[2] || 'dev').slice(0, 8);
const edit = (path, fn) => { const u = new URL(path, root); writeFileSync(u, fn(readFileSync(u, 'utf8'))); };
const js = (d) => readdirSync(new URL(d, root)).filter((f) => f.endsWith('.js')).map((f) => d + f);
for (const f of [...js('src/'), ...js('src/scenes/')]) edit(f, (s) => s.replace(/(from\s+|new URL\()'(\.[^']+\.js)'/g, `$1'$2?v=${v}'`));
edit('index.html', (s) => s.replace(/(href|src)="(style\.css|src\/main\.js)"/g, `$1="$2?v=${v}"`));
