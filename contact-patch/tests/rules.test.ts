import { describe, expect, it } from 'vitest';
import { mod } from '../src/core/math';
import type { SimEvent } from '../src/core/types';
import { RULES } from '../src/race/rules';
import type { RaceSession } from '../src/race/session';
import { ai, car, config, human, of, put, run, session } from './race-mocks';
const green = (s: RaceSession) => run(s, 15, q => q.phase === 'green');
const hold = (s: RaceSession) => Object.assign(s.playerInput, { brake: 1 });
/** Holds a railed car at a sideways position for some seconds. */
const at = (s: RaceSession, i: number, lat: number, sec: number, log: SimEvent[]) => { const v = car(s, i); for (let k = 0; k < sec * 500; k++) { v.state.lat = lat; s.step(); } log.push(...s.drainEvents()); };
const penalties = (l: SimEvent[], car = 0) => of(l, 'penalty').filter(p => p.car === car);

describe('stewards', () => {
  it('jump start costs time, a held car does not jump', () => {
    const s = session(config({ entries: [human(), ai(1)] })); s.playerInput.throttle = 1; const l = green(s); expect(penalties(l)).toMatchObject([{ seconds: RULES.jumpPenalty, reason: 'Jump start' }]); expect(s.entries[0].penalty).toBe(5); expect(penalties(l, 1)).toHaveLength(0);
    const q = session(config({ entries: [human()] })); hold(q); expect(penalties(green(q))).toHaveLength(0); const o = session(config({ entries: [human()], rules: { ...config().rules, jumpStart: false } })); o.playerInput.throttle = 1; expect(penalties(green(o))).toHaveLength(0); expect(o.entries[0].speed).toBeLessThan(0.5);
  });
  it('track limits: line and kerb are legal, beyond is not; three warnings, then penalties', () => {
    const s = session(config({ entries: [human()], laps: 40 })), l: SimEvent[] = []; hold(s); green(s); const v = car(s, 0); v.rail = 30; at(s, 0, 0, 16, l); const T = s.track;
    while (mod(v.state.s, T.length) < 150 || mod(v.state.s, T.length) > 160) s.step(); at(s, 0, 6.5, 0.5, l); expect(of(l, 'offtrack')).toHaveLength(0); expect(s.timing.cars[0].valid).toBe(true);
    for (let k = 0; k < 4; k++) { at(s, 0, -8.6, 0.6, l); expect(s.timing.cars[0].valid).toBe(false); at(s, 0, 0, 8, l); }
    expect(of(l, 'offtrack').map(o => o.on)).toEqual([true, false, true, false, true, false, true, false]); const p = penalties(l).filter(x => x.reason.startsWith('Track limits')); expect(p.map(x => x.seconds)).toEqual([0, 0, 0, 5]); expect(s.entries[0].penalty).toBeGreaterThanOrEqual(5);
  });
  it('cutting a corner: give the time back or pay', () => {
    for (const lift of [false, true]) {
      const s = session(config({ entries: [human()], laps: 40 })), l: SimEvent[] = []; hold(s); green(s); const v = car(s, 0), t = s.track; v.rail = 40; at(s, 0, 0, 16, l); const c = t.corners[0], inside = c.dir > 0 ? -1 : 1; while (Math.abs(v.state.s - c.apex) > 40) s.step(); s.playerInput.brake = 0; s.playerInput.throttle = 1;
      at(s, 0, inside * 14, 1.5, l); expect(s.entries[0].rules.gain).toBeGreaterThan(RULES.cutMetres); if (lift) s.playerInput.throttle = 0; at(s, 0, 0, 7, l); const p = penalties(l); expect(p[0]).toMatchObject({ seconds: 0 }); expect(p[0].reason).toContain('Corner cut');
      if (lift) { expect(p[1].reason).toContain('given back'); expect(s.entries[0].penalty).toBe(0); } else { expect(p[1].reason).toBe('Corner cutting'); expect(s.entries[0].penalty).toBeGreaterThanOrEqual(3); }
    }
  });
  it('penalties change the classification, without moving anyone across laps', () => {
    const s = session(config({ entries: [ai(0), ai(1), ai(2)], laps: 2 }), { speeds: i => [34, 33.8, 20][i] }); run(s, 60); s.penalise(0, 10, 'Test'); run(s, 300, q => q.complete); const r = s.result(); expect(r.rows.map(x => x.entry)).toEqual([1, 0, 2]); expect(r.rows[1].penalty).toBe(10); expect(r.rows[1].time).toBeCloseTo(s.entries[0].finishTime + 10, 9);
    const q = session(config({ entries: [ai(0), ai(1), ai(2)], laps: 2 }), { speeds: i => [34, 33.8, 14][i] }); run(q, 60); q.penalise(0, 500, 'Test'); run(q, 400, x => x.complete); expect(q.result().rows.map(x => x.entry)).toEqual([1, 0, 2]); expect(q.result().rows[2].laps).toBe(1);
  });
  it('blames the car behind for running into the one ahead', () => {
    const s = session(config({ entries: [human(), ai(1)], laps: 20 })); hold(s); green(s); car(s, 0).rail = 40; car(s, 1).rail = 30; run(s, 14); const L = s.track.length;
    const hit = (imp: number) => { const a = car(s, 0).state, b = car(s, 1).state; b.s = mod(a.s + 4.6, L); s.timing.teleport(1, b.s); s.step(); (s.world.events as SimEvent[]).push({ type: 'hit', car: 1, other: 0, impulse: imp, x: 0, y: 0, z: 0, nx: 1, nz: 0 }); s.step(); return s.drainEvents().slice(); };
    expect(penalties(hit(300))).toHaveLength(0); expect(penalties(hit(4000))).toMatchObject([{ seconds: 0 }]); expect(penalties(hit(4000))).toHaveLength(0); run(s, 4.5); expect(penalties(hit(4000))).toHaveLength(1); run(s, 4.5); expect(penalties(hit(4000))).toMatchObject([{ seconds: 5 }]); expect(s.entries[1].penalty).toBe(0);
  });
  it('yellow flag for a stopped car, green when it is gone; stuck computer cars are reset, then retire and are parked', () => {
    const s = session(config({ entries: [ai(0), ai(1)], laps: 30 })); green(s); run(s, 10); put(s, 1, 400, 0, 0); s.entries[1].ai = { drive() {} }; car(s, 1).rail = 0; const l = run(s, 60, q => q.entries[1].removed); const f = of(l, 'flag'); expect(f.some(x => x.flag === 'yellow' && x.car === 1 && x.sector === s.sectorOf(400))).toBe(true); expect(of(l, 'retire')).toMatchObject([{ car: 1, reason: 'Stuck' }]);
    const e = s.entries[1], st = car(s, 1).state; expect(e.removed).toBe(true); expect(Math.abs(st.lat)).toBeGreaterThan(s.track.wr[s.track.index(st.s)] + 3); const m = run(s, 4); expect(of(m, 'flag').some(x => x.flag === 'green' && x.sector !== null)).toBe(true); expect((s.world as unknown as { removed: Set<number> }).removed.has(1)).toBe(true); expect(s.result().rows[1]).toMatchObject({ entry: 1, status: 'retired' });
  });
  it('retires a car without fuel', () => { const s = session(config({ entries: [ai(0), ai(1, { setup: { compound: 'medium', fuel: 0.5 } as never })], laps: 30 }), { vehicle: v => (v.fuelRate = 0.002) }); const l = run(s, 120, q => q.entries[1].status === 'retired'); expect(of(l, 'retire')).toMatchObject([{ car: 1, reason: 'Out of fuel' }]); });
  it('reset to track: a clear place behind, the lap is gone, and it takes time', () => {
    const s = session(config({ entries: [human(), ai(1)], laps: 9 })); hold(s); green(s); run(s, 10); put(s, 0, 500, 12, 20); put(s, 1, 497, 0, 0); s.entries[1].ai = { drive() {} }; run(s, 0.1); const p0 = s.timing.cars[0].progress; s.resetToTrack(); const st = car(s, 0).state; expect(Math.abs(st.lat)).toBeLessThan(0.5); expect(st.s).toBeLessThan(490); expect(st.s).toBeGreaterThan(440); expect(s.timing.cars[0].progress).toBeLessThan(p0); expect(s.timing.cars[0].valid).toBe(false);
    s.playerInput.brake = 0; s.playerInput.throttle = 1; run(s, RULES.resetHold - 0.2); expect(st.speed).toBeLessThan(0.1); run(s, 2); expect(st.speed).toBeGreaterThan(5);
  });
  it('wrong way is noticed and cleared', () => { const s = session(config({ entries: [human()], laps: 9 })); hold(s); green(s); car(s, 0).rail = -10; run(s, 1.5); expect(s.entries[0].rules.wrongWay).toBe(true); car(s, 0).rail = 20; run(s, 0.2); expect(s.entries[0].rules.wrongWay).toBe(false); });
});
