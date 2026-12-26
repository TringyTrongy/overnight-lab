import { describe, expect, it } from 'vitest';
import { PHYS_DT } from '../src/core/types';
import { fillLiveView, makeLiveView } from '../src/race/live';
import { DRIVER_NAMES, makeField, pickDrivers, TEAM_NAMES, uniqueCodes } from '../src/race/names';
import { ai, car, config, human, of, put, run, session, track } from './race-mocks';
const many = (n: number) => Array.from({ length: n }, (_, i) => ai(i));

describe('RaceSession', () => {
  it('runs a race from lights to results', () => {
    const s = session(config({ entries: many(6), laps: 3 }), { speeds: i => 26 + i * 0.8 }), log = run(s, 400, q => q.complete);
    expect(of(log, 'lights').map(e => e.count)).toEqual([1, 2, 3, 4, 5]); expect(of(log, 'go')).toHaveLength(1); expect(of(log, 'flag').filter(f => f.flag === 'chequered')).toHaveLength(1); expect(of(log, 'flag').filter(f => f.flag === 'white')).toHaveLength(6);
    expect(s.phase).toBe('finished'); const r = s.result(); expect(r.rows).toHaveLength(6); expect(r.rows.map(x => x.status)).toEqual(Array(6).fill('finished')); expect(r.rows.map(x => x.entry)).toEqual([5, 4, 3, 2, 1, 0]); expect(r.rows.map(x => x.position)).toEqual([1, 2, 3, 4, 5, 6]);
    for (let i = 1; i < 6; i++) if (r.rows[i].laps === r.rows[i - 1].laps) expect(r.rows[i].time).toBeGreaterThan(r.rows[i - 1].time); expect(of(log, 'finish').map(f => f.position)).toEqual([1, 2, 3, 4, 5, 6]); expect(of(log, 'position').length).toBeGreaterThan(5); expect(r.fastestLap!.entry).toBe(5); expect(s.entries.every(e => e.penalty === 0)).toBe(true);
    const winner = r.rows[0], laps = of(log, 'lap').filter(l => l.car === 5); expect(winner.time).toBeCloseTo(laps.reduce((a, l) => a + l.time, 0), 6);
  });
  it('ends when the leader is home: lapped cars finish the lap they are on', () => {
    const s = session(config({ entries: many(3), laps: 4 }), { speeds: i => [36, 34, 20][i] }), log = run(s, 500, q => q.complete), r = s.result(); expect(r.rows[2]).toMatchObject({ entry: 2, status: 'finished', position: 3 }); expect(r.rows[2].laps).toBeLessThan(4); expect(s.entries[2].lapsDown).toBe(4 - r.rows[2].laps); expect(of(log, 'flag').some(f => f.flag === 'blue' && f.car === 2)).toBe(true);
  });
  it('positions and gaps are right with cars at known speeds and a lapped car', () => {
    const s = session(config({ entries: many(4), laps: 50 })); run(s, 12, q => q.phase === 'green'); [40, 40, 40, 25].forEach((v, i) => (car(s, i).rail = v)); run(s, 130); s.step();
    expect([...s.order]).toEqual([0, 1, 2, 3]); expect(s.entries[1].gapAhead).toBeCloseTo(8 / 40, 2); expect(s.entries[2].gapLeader).toBeCloseTo(16 / 40, 2); const d = s.timing.cars[0].progress - s.timing.cars[3].progress; expect(s.entries[3].lapsDown).toBe(Math.floor(d / s.track.length)); expect(s.entries[3].lapsDown).toBeGreaterThanOrEqual(1);
    const v = makeLiveView(s, 3); expect(v.standings[3]).toMatchObject({ car: 3, position: 4, lapsDown: s.entries[3].lapsDown }); expect(v.standings[1].gapAhead).toBeCloseTo(0.2, 2);
  });
  it('is deterministic, and restart() repeats the race exactly', () => {
    const c = config({ entries: many(5), laps: 2, seed: 9 }), sp = { speeds: (i: number) => 25 + i }, a = session(c, sp), b = session(c, sp), la = run(a, 200, q => q.complete), lb = run(b, 200, q => q.complete); expect(lb).toEqual(la); expect(b.result()).toEqual(a.result()); a.restart(); expect(a.phase).toBe('grid'); const lc = run(a, 200, q => q.complete); expect(lc).toEqual(la); expect(session(config({ seed: 10 })).phase).toBe('grid');
    const g1 = of(la, 'go'); expect(g1).toHaveLength(1); const other = session({ ...c, seed: 10 }, sp); run(other, 20, q => q.phase === 'green'); expect(other.greenAt).not.toBe(a.greenAt);
  });
  it('time trial starts rolling before the line and restarts at once', () => {
    const s = session(config({ kind: 'timetrial', entries: [human()] })); expect(s.phase).toBe('green'); expect(s.entries[0].vehicle.state.speed).toBeGreaterThan(15); expect(s.timing.cars[0].progress).toBeLessThan(-100); s.playerInput.throttle = 0.3; car(s, 0).rail = 40; let log = run(s, 70); const laps = of(log, 'lap'); expect(laps.length).toBeGreaterThanOrEqual(1); expect(laps[0].time).toBeCloseTo(s.track.length / 40, 4); expect(laps[0].valid).toBe(true); expect(s.result().rows[0].laps).toBe(laps.length);
    s.restart(); expect(s.clock).toBe(0); expect(s.timing.cars[0].laps).toBe(0); expect(s.timing.sessionBest).toBeNaN(); expect(s.phase).toBe('green'); log = run(s, 1); expect(of(log, 'lights')).toHaveLength(0);
  });
  it('practice has no flag and times laps from the first crossing', () => { const s = session(config({ kind: 'practice', entries: [human(), ai(1)] })); car(s, 0).rail = 45; const log = run(s, 120), l = of(log, 'lap').filter(e => e.car === 0); expect(l[0].time).toBeCloseTo(s.track.length / 45, 4); expect(s.phase).toBe('green'); expect(s.entries[0].position).toBe(1); });
  it('waits on the grid until begin() when asked', () => { const s = session(config(), { opts: { waitForBegin: true, gridTime: 1 } }); run(s, 5); expect(s.phase).toBe('grid'); s.begin(); run(s, 1.1); expect(s.phase).toBe('lights'); });
  it('fills the live view without making new objects', () => {
    const s = session(config({ entries: [human(), ai(1)], laps: 5 }), { vehicle: v => (v.fuelRate = 0.001) }), v = makeLiveView(s); run(s, 12, q => q.phase === 'green'); expect(v.player).toBe(0); car(s, 0).rail = 40; run(s, 100); const rows = v.standings, r0 = rows[0], sec = v.sectors; fillLiveView(s, v); expect(v.standings).toBe(rows); expect(v.sectors).toBe(sec); expect(rows).toContain(r0);
    expect(v.lap).toBe(s.timing.cars[0].laps + 1); expect(v.lapsTotal).toBe(5); expect(v.bestLap).not.toBeNull(); expect(v.delta).not.toBeNull(); expect(Math.abs(v.deltaTrend)).toBeLessThan(2); expect(v.lapTime).toBeGreaterThan(0); expect(v.flag).toBe('green');
  });
  it('costs little per step with 12 cars', () => {
    const s = session(config({ entries: many(12), laps: 99 })), w = s.world as unknown as { step(): void }; run(s, 12, q => q.phase === 'green'); s.entries.forEach((_, i) => (car(s, i).rail = 30 + i)); run(s, 10); const full = w.step.bind(w); let inside = 0; for (const e of s.entries) e.ai = { drive() {} };
    const N = 2000, time = (f: () => void) => { const t = performance.now(); for (let i = 0; i < N; i++) f(); return ((performance.now() - t) * 1000) / N; };
    // Short batches, best of many: other work on the machine can only add time, never take it away
    let all = 1e9; inside = 1e9; for (let k = 0; k < 60; k++) { all = Math.min(all, time(() => s.step())); inside = Math.min(inside, time(full)); s.drainEvents(); } const best = all - inside; console.log('session us per step', best.toFixed(2)); expect(best).toBeLessThan(8);
  });
});
describe('names', () => {
  it('are many, different and seeded', () => { expect(DRIVER_NAMES.length).toBeGreaterThanOrEqual(60); expect(new Set(DRIVER_NAMES.map(d => d.name)).size).toBe(DRIVER_NAMES.length); for (const d of DRIVER_NAMES) expect(d.short).toMatch(/^[A-Z]{3}$/); expect(new Set(TEAM_NAMES).size).toBe(TEAM_NAMES.length); expect(pickDrivers(12, 5)).toEqual(pickDrivers(12, 5)); expect(pickDrivers(12, 5)).not.toEqual(pickDrivers(12, 6)); });
  it('give unique codes', () => { const c = uniqueCodes(['Ann Marlow', 'Bob Marlow', 'Cy Marlow', 'Di Marlow', 'Ed Mar', 'X', '李雷']); expect(new Set(c).size).toBe(7); for (const x of c) expect(x).toHaveLength(3); });
  it('make a full field', () => { const f = makeField({ count: 11, seed: 3, carIds: ['a', 'b'], skill: 0.8, aggression: 0.5, avoidNumbers: [7] }); expect(new Set(f.map(e => e.number)).size).toBe(11); expect(f.every(e => e.number !== 7 && e.ai!.skill <= 1)).toBe(true); });
});
void put; void PHYS_DT; void track;
