// Adds ?v=<commit> to every local module, style and worker address, so a visitor
// never runs a mix of old and new files after a deploy. Run by the Pages workflow.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
// node .github/stamp.mjs <commit> <folder> [folder...]
const [, , sha = 'dev', ...folders] = process.argv, v = sha.slice(0, 8);
const list = (d) => { try { return readdirSync(d).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`); } catch { return []; } };
for (const dir of folders) {
  for (const f of [...list(`${dir}/src`), ...list(`${dir}/src/scenes`)]) writeFileSync(f, readFileSync(f, 'utf8').replace(/(from\s+|new URL\()'(\.[^']+\.js)'/g, `$1'$2?v=${v}'`));
  writeFileSync(`${dir}/index.html`, readFileSync(`${dir}/index.html`, 'utf8').replace(/(href|src)="(style\.css|src\/main\.js)"/g, `$1="$2?v=${v}"`));
}
