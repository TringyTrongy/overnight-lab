// Works out the built-in tunes ahead of time, so the page opens at once. Writes src/hung.js.
import { writeFileSync } from 'node:fs';
import { plan } from '../src/plan.js';
import { TUNES } from '../src/tunes.js';
const SEEDS = { jingle: 1, carol: 7, joy: 26, elise: 22 }; // the tidiest of the first sixty tries
const out = Object.entries(TUNES).map(([k, t]) => { const r = plan(t.notes, { seed: SEEDS[k] }); return `  ${k}: { size: ${r.size}, tilts: [${r.tilts.map((v) => +v.toFixed(4)).join(', ')}] },`; });
writeFileSync(new URL('../src/hung.js', import.meta.url), `// Made by tools/hang.mjs: how far each bar is tilted, for the built-in tunes.\nexport const HUNG = {\n${out.join('\n')}\n};\n`);
