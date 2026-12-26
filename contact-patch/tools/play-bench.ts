// CPU time of the played session per second of racing, without a page.   node tools/line-run.mjs tools/play-bench.ts [trackId]
import { AiDriver } from '../src/ai/driver';
import { linesFor } from '../src/app/lines';
import { LiveRun } from '../src/app/run';
import { Follower } from '../src/app/follower';
import { Snap, defaultAssists, type RaceConfig } from '../src/core/types';
import { createRaceSession } from '../src/race/create';
import type { AiLike } from '../src/race/session';
import { TRACKS } from '../src/track/library';
import { TrackModel } from '../src/track/model';
const id = process.argv.slice(3).find(a => TRACKS.some(t => t.id === a)) ?? 'arvenna', track = new TrackModel(TRACKS.find(t => t.id === id)!, { terrain: false }), cpu = () => process.cpuUsage().user / 1000;
for (const n of [1, 12]) {
  const c: RaceConfig = { kind: 'race', track: id, laps: 9, entries: Array.from({ length: n }, (_, i) => ({ name: 'D' + i, carId: 'brannock-bulwark-gt', number: i + 1, ai: i === n - 1 ? null : { skill: 0.7, aggression: 0.4, seed: i } })), env: {}, rules: { trackLimits: true, penalties: true, jumpStart: true, mandatoryPit: false, flags: true }, assists: defaultAssists(), timeScale: 1, seed: 3 };
  const lines = await linesFor(track, c.entries, { wetness: 0 }), run = (ai: boolean) => { const r = new LiveRun(createRaceSession(c, track, { ai: q => (ai ? new AiDriver({ ...q, line: lines[q.index].ideal, defend: lines[q.index].defend, attack: lines[q.index].attack }) as unknown as AiLike : new Follower({ track, line: lines[q.index].ideal, pace: 0.85 })) }), { lapId: () => ({ id: 'x', date: 0 }) }); r.stand = new Follower({ track, line: lines[n - 1].ideal, pace: 0.85 }); r.skip(15); const t = cpu(), k = 1200; for (let i = 0; i < k; i++) { r.advance(1 / 60, () => 0); r.refresh(r.takeEvents()); } return (cpu() - t) / k; };
  run(true); const a = run(true), b = run(false); console.log(`${id}, ${n} car${n > 1 ? 's' : ''}: ${a.toFixed(2)} ms per frame at 60 frames/s with the real drivers, ${b.toFixed(2)} ms with plain followers (${Snap.SIZE} floats a car)`);
}
