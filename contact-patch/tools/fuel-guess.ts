// Fuel used per lap against the figure shown before anything is measured.   node tools/line-run.mjs tools/fuel-guess.ts [trackId ...]
import { linesFor } from '../src/app/lines';
import { LiveRun } from '../src/app/run';
import { Follower } from '../src/app/follower';
import { CARS } from '../src/cars/index';
import { defaultAssists, type RaceConfig } from '../src/core/types';
import { createRaceSession } from '../src/race/create';
import { TRACKS } from '../src/track/library';
import { TrackModel } from '../src/track/model';
const ids = process.argv.slice(3), t0 = Date.now();
for (const def of TRACKS.filter(t => !ids.length || ids.includes(t.id))) { const track = new TrackModel(def, { terrain: false }); for (const car of CARS) {
  if (Date.now() - t0 > 80000) break;
  const c: RaceConfig = { kind: 'timetrial', track: def.id, laps: 0, entries: [{ name: 'A', carId: car.id, number: 1, ai: null }], env: {}, rules: { trackLimits: false, penalties: false, jumpStart: false, mandatoryPit: false, flags: false }, assists: defaultAssists(), timeScale: 0, seed: 1 };
  const l = await linesFor(track, c.entries, { wetness: 0 }), r = new LiveRun(createRaceSession(c, track, { ai: () => null as never, line: i => l[i].ideal }), { lapId: () => ({ id: 'x', date: 0 }) }), e = r.ses.entries[0]; r.stand = new Follower({ track, line: l[0].ideal, pace: 0.92 });
  const g = r.ses.fuelGuess(e); r.ses.begin(); for (let k = 0; k < 400 && !(e.fuelPerLap > 0); k++) r.skip(1); console.log(def.id.padEnd(14), car.id.padEnd(26), 'guess', g.toFixed(2), 'used', e.fuelPerLap.toFixed(2), 'ratio', (g / e.fuelPerLap).toFixed(2));
} }
