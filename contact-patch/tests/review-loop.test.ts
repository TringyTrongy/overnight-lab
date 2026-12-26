import { beforeAll, describe, expect, it } from 'vitest';
import { loadLines, type RacingLines } from '../src/ai/lines';
import { Follower } from '../src/app/follower';
import { carById, defaultSetup } from '../src/cars/index';
import { PHYS_DT, Snap, defaultAssists, type RaceConfig } from '../src/core/types';
import { createRaceSession } from '../src/race/create';
import { trackById } from '../src/track/library';
import { TrackModel } from '../src/track/model';

import { LiveRun } from '../src/app/run';
import { Rng } from '../src/core/rng';
let track: TrackModel, lines: RacingLines; const CAR = 'tamarin-kite';
beforeAll(async () => { track = new TrackModel(trackById('thistledown')!, { terrain: false }); const c = carById(CAR); lines = await loadLines(track, c, defaultSetup(c)); });
const make = () => { const c: RaceConfig = { kind: 'timetrial', track: 'thistledown', laps: 0, entries: [{ name: 'D', carId: CAR, number: 1, ai: null }], env: {}, rules: { trackLimits: true, penalties: false, jumpStart: false, mandatoryPit: false, flags: false }, assists: defaultAssists(), timeScale: 0, seed: 3 }; const run = new LiveRun(createRaceSession(c, track, { ai: () => { throw new Error('nobody'); }, line: () => lines.ideal }), { lapId: () => ({ id: 'x', date: 0 }) }); run.stand = new Follower({ track, line: lines.ideal, pace: 0.8 }); run.skip(12); return run; };
/** Frame times of a screen, the way browsers hand them out: whole refreshes, now and then one missed. */
const frames = (hz: number, sec: number, miss: number): number[] => { const r = new Rng(5), o: number[] = []; let t = 0; while (t < sec) { const n = r.next() < miss ? 2 : 1, d = n / hz; o.push(d); t += d; } return o; };
describe('the picture against the clock', () => {
  it.each([[30, 0], [60, 0.03], [90, 0.03], [144, 0.05], [165, 0.05], [240, 0.05]])('%i Hz: the car moves as far as its speed says in every single frame, and time does not drift', (hz, miss) => {
    const run = make(), t0 = run.time, p = [run.snaps[0], run.snaps[1], run.snaps[2]]; let sum = 0, worst = 0;
    run.advance(1 / hz, () => 0); sum += 1 / hz; for (let k = 0; k < 3; k++) p[k] = run.snaps[k];
    for (const d of frames(hz, 6, miss)) { run.advance(d, () => 0); sum += d; const s = run.snaps, moved = Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2]), v = Math.hypot(s[Snap.VX], s[Snap.VY], s[Snap.VZ]); worst = Math.max(worst, Math.abs(moved - v * d) / Math.max(1, v)); for (let k = 0; k < 3; k++) p[k] = s[k]; expect(Math.abs(run.time - t0 - sum)).toBeLessThan(PHYS_DT * 1.01); }
    expect(worst * 1000, 'worst frame, ms of travel').toBeLessThan(1);
  });
  it('a long standstill costs game time once and never runs away', () => { const run = make(); let clock = 0; const now = () => (clock += 3); run.advance(0.25, now, 40); const after = run.steps; run.advance(1 / 60, () => 0); expect(run.steps - after).toBeLessThanOrEqual(9); });
});
