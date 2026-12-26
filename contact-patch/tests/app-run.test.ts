// The played session without a page: real cars, real circuit, everything that listens to it.
import { beforeAll, describe, expect, it } from 'vitest';
import { loadLines, type RacingLines } from '../src/ai/lines';
import { Follower } from '../src/app/follower';
import { readFeel, makeFfbInput } from '../src/app/feel';
import { ghostReference, LiveRun, type FinishedLap } from '../src/app/run';
import { carById, defaultSetup } from '../src/cars/index';
import { PHYS_DT, Snap, Surface, defaultAssists, type RaceConfig } from '../src/core/types';
import { createRaceSession } from '../src/race/create';
import { GhostPlayer, quantiseGhost } from '../src/race/ghost';
import { ReplayPlayer } from '../src/race/replay';
import { trackById } from '../src/track/library';
import { TrackModel } from '../src/track/model';

const CAR = 'tamarin-kite'; let track: TrackModel, lines: RacingLines;
beforeAll(async () => { track = new TrackModel(trackById('thistledown')!, { terrain: false }); const c = carById(CAR); lines = await loadLines(track, c, defaultSetup(c)); });
const config = (kind: RaceConfig['kind'], n: number, laps = 1): RaceConfig => ({ kind, track: 'thistledown', laps, entries: Array.from({ length: n }, (_, i) => ({ name: 'Driver ' + i, carId: CAR, number: i + 1, ai: i === n - 1 ? null : { skill: 0.6, aggression: 0.3, seed: i } })), env: {}, rules: { trackLimits: true, penalties: true, jumpStart: true, mandatoryPit: false, flags: true }, assists: defaultAssists(), timeScale: 1, seed: 3 });
const make = (c: RaceConfig, laps: FinishedLap[] = [], pace = 0.85) => { let id = 0; const ses = createRaceSession(c, track, { ai: r => new Follower({ track: r.track, line: lines.ideal, pace: 0.8 + r.index * 0.01 }), line: () => lines.ideal }), run = new LiveRun(ses, { lapId: () => ({ id: 'l' + id++, date: 0 }), onLap: l => laps.push({ ...l, frames: l.frames && { frames: l.frames.frames.slice(), n: l.frames.n } }) }); run.stand = new Follower({ track, line: lines.ideal, pace }); return run; };

describe('time trial', () => {
  it('records laps, telemetry and a ghost that comes back where the car was', () => {
    const laps: FinishedLap[] = [], run = make(config('timetrial', 1), laps); while (laps.length < 2 && run.ses.clock < 240) run.skip(1);
    expect(laps.length).toBe(2); const [a] = laps; expect(a.record.valid).toBe(true); expect(a.record.sectors.reduce((x, y) => x + y, 0)).toBeCloseTo(a.record.time, 3); expect(a.telemetry!.n).toBeGreaterThan(300); expect(a.frames).not.toBeNull();
    const g = quantiseGhost(a.frames!.frames, a.frames!.n, track, { trackId: 'thistledown', carId: CAR, driver: 'x', time: a.record.time, sectors: a.record.sectors, valid: true, date: 0 }), p = new GhostPlayer(g, track), ref = ghostReference(p, track.length, a.record.time), T = a.telemetry!.channels.time;
    let worst = 0; for (let i = 5; i < ref.n - 2; i++) worst = Math.max(worst, Math.abs(ref.times[i] - T[i])); expect(worst).toBeLessThan(0.03);
    run.setGhost(g, a.record, a.telemetry); run.advance(0.02, () => 0); expect(run.carCount).toBe(2); expect(Number.isFinite(run.snaps[Snap.SIZE])).toBe(true); expect(run.refresh(run.takeEvents()).delta).not.toBeNull();
  });
  it('forgets the lap in progress when the car is put back on the road', () => { const laps: FinishedLap[] = [], run = make(config('timetrial', 1), laps); run.skip(25); run.resetToTrack(); const t = run.ses.clock; while (run.ses.timing.cars[0].laps < 1 && run.ses.clock < t + 120) run.skip(1); expect(laps.every(l => !l.record.valid || l.frames === null)).toBe(true); });
});
describe('race', () => {
  it('finishes, keeps one result object, and the replay shows the same race', () => {
    const run = make(config('race', 4)); let first: unknown = null; while (!run.ses.complete && run.ses.clock < 200) { run.skip(1); first ??= run.result; }
    expect(run.ses.complete).toBe(true); expect(run.result).toBe(first); expect(run.result!.rows.every(r => r.status === 'finished')).toBe(true);
    expect(run.telemetry.of(0).length).toBe(1); expect(run.telemetry.of(3).length).toBe(1);
    const p = new ReplayPlayer(run.replay); expect(p.duration).toBeGreaterThan(60); p.seek(p.duration); expect(Math.hypot(p.snaps[0] - run.ses.entries[0].vehicle.state.pos.x, p.snaps[2] - run.ses.entries[0].vehicle.state.pos.z)).toBeLessThan(3); expect(run.replay.events.some(e => e.e.type === 'go')).toBe(true);
    run.restart(); expect(run.result).toBeNull(); expect(run.ses.clock).toBe(0); expect(run.replay.frames).toBe(0); run.advance(0.1, () => 0); expect(run.view.phase).toBe('grid');
  });
});
describe('pit stop and fuel', () => {
  it('leaves the pit lane to the computer that drives it, also when a stand-in drives the car', () => {
    const run = make(config('race', 1, 4)); run.ses.autoPit = true; run.skip(20); const me = run.ses.entries[0]; run.stand = new Follower({ track, line: lines.ideal, pace: 0.85 }); run.ses.requestPit({ fuel: 2, compound: 'road', changeTyres: true, repair: false });
    let box = false; while (me.pits === 0 && run.ses.clock < 260) { run.skip(1); box ||= me.pit.state === 'box'; } expect(box).toBe(true); expect(me.pits).toBe(1); expect(me.penalty).toBe(0);
  });
  it('has a fuel figure from the start, close to what is then measured', () => {
    const run = make(config('timetrial', 1)), v = run.refresh([]), first = v.fuelLaps!, tank = v.car.fuel; expect(v.fuelGuessed).toBe(true); expect(first).toBeGreaterThan(1); while (run.refresh([]).fuelGuessed && run.ses.clock < 200) run.skip(1); expect(run.view.fuelGuessed).toBe(false); run.skip(60); run.refresh([]);
    const real = tank / (run.view.car.fuel / run.view.fuelLaps!); expect(first / real).toBeGreaterThan(0.7); expect(first / real).toBeLessThan(1.5);
  });
});
describe('the loop', () => {
  it('draws between steps and gives up time when the machine is slow', () => {
    const run = make(config('timetrial', 1)); expect(run.advance(1 / 60, () => 0)).toBe(8); const t = run.time; run.advance(0.0005, () => 0); expect(run.time - t).toBeCloseTo(0.0005, 6);
    let clock = 0; const n = run.advance(0.25, () => (clock += 30)); expect(n).toBeLessThan(20); expect(run.advance(1 / 60, () => 0)).toBeLessThanOrEqual(9); expect(run.ses.clock).toBeCloseTo(run.steps * PHYS_DT, 9);
  });
  it('a kerb and a knock reach the hands', () => { const run = make(config('timetrial', 1)); run.skip(1); const s = run.playerState, o = makeFfbInput(); for (const w of s.wheels) w.surface = Surface.Asphalt; readFeel(s, [], 0, 1000, false, o); expect(o.kerb).toBe(0); s.wheels[0].surface = Surface.Kerb; readFeel(s, [{ type: 'hit', car: 0, other: null, impulse: 5000, x: 0, y: 0, z: 0, nx: 1, nz: 0 }], 0, 1000, false, o); expect(o.kerb).toBeGreaterThan(0.5); expect(o.impact).toBeGreaterThan(0.5); });
});
