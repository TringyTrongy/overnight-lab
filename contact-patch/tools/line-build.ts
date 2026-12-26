// Solves and stores the lines of the built-in circuits for every car, and prints predicted lap times.
// node tools/line-run.mjs tools/line-build.ts [trackId ...] [--check] [--table]
//   --check  only says which files are out of date    --table  lap time of every car on every circuit, from the stored lines
import fs from 'node:fs';
import { CARS, defaultSetup } from '../src/cars';
import type { CarClassId } from '../src/core/types';
import { buildEnvelope } from '../src/ai/ggv';
import { packOffsets, solveLines, unpackOffsets, type StoredLines } from '../src/ai/lines';
import { lineHash, PathEvaluator } from '../src/ai/raceline';
import { TRACKS } from '../src/track/library';
import { TrackModel } from '../src/track/model';

const args = process.argv.slice(3), check = args.includes('--check'), table = args.includes('--table'), ids = args.filter(a => !a.startsWith('--')), dir = 'src/data/lines', file = (id: string) => `${dir}/${id}.json`;
const read = (id: string): StoredLines | null => (fs.existsSync(file(id)) ? JSON.parse(fs.readFileSync(file(id), 'utf8')) : null);
/** The quickest car of a class in its default setup stands for the class. */
const rep = (k: CarClassId) => CARS.filter(c => c.class === k).sort((a, b) => b.rating - a.rating)[0];
const mmss = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
if (check) { let bad = 0; for (const d of TRACKS) { const f = read(d.id), ok = f?.hash === lineHash(d) && CARS.every(c => f.cars?.[c.id] && f.classes[c.class]); if (!ok) { bad++; console.log(`${d.id}: ${f ? 'out of date' : 'missing'}`); } } console.log(bad ? `${bad} to rebuild` : 'All stored lines match'); process.exitCode = bad ? 1 : 0; }
else if (table) {
  console.log(`| Circuit | Length | ${CARS.map(c => c.name).join(' | ')} |\n|---|---|${CARS.map(() => '---').join('|')}|`);
  for (const d of TRACKS) { const f = read(d.id); if (!f || (ids.length && !ids.includes(d.id))) continue; const t = new TrackModel(d, { terrain: false }); console.log(`| ${d.name} | ${(t.length / 1000).toFixed(2)} km | ${CARS.map(c => { const s = f.cars[c.id]; return s ? mmss(new PathEvaluator(t, buildEnvelope(c, defaultSetup(c)), f.n).lapTime(unpackOffsets(s.ideal, f.n))) : '-'; }).join(' | ')} |`); }
} else for (const d of TRACKS) {
  if (ids.length && !ids.includes(d.id)) continue; const t = new TrackModel(d, { terrain: false }), out: StoredLines = { hash: lineHash(d), n: 0, cars: {}, classes: {} };
  for (const c of CARS) {
    const first = rep(c.class) === c, l = solveLines(t, { spec: c, setup: defaultSetup(c), options: { tolerance: 4e-4, maxIterations: 60 }, all: first }); out.n = l.ideal.n; out.cars[c.id] = { lapTime: Math.round(l.ideal.lapTime * 1000) / 1000, ideal: packOffsets(l.ideal.lat) };
    if (first) out.classes[c.class] = { car: c.id, defend: packOffsets(l.defend.lat), attack: packOffsets(l.attack.lat) }; console.log(d.id.padEnd(13), c.id.padEnd(22), mmss(l.ideal.lapTime), first ? `defend +${(l.defend.lapTime - l.ideal.lapTime).toFixed(2)} attack +${(l.attack.lapTime - l.ideal.lapTime).toFixed(2)}` : '');
  }
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file(d.id), JSON.stringify(out, null, 1) + '\n');
}
