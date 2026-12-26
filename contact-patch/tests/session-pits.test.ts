import { describe, expect, it } from 'vitest';
import { loopDelta, mod } from '../src/core/math';
import type { SimEvent } from '../src/core/types';
import { makeLiveView, fillLiveView } from '../src/race/live';
import { RULES } from '../src/race/rules';
import type { RaceSession } from '../src/race/session';
import { ai, car, config, human, of, put, run, session, setupOf } from './race-mocks';
const green = (s: RaceSession) => run(s, 15, q => q.phase === 'green');
const phases = (l: SimEvent[], c: number) => of(l, 'pit').filter(p => p.car === c).map(p => p.phase);
const plan = { fuel: 20, compound: 'soft', changeTyres: true, repair: true };

describe('pit stops', () => {
  it('a computer car drives in, is served in its box, and rejoins', () => {
    const s = session(config({ entries: [ai(0), ai(1)], laps: 9 }), { speeds: () => 32 }); green(s); run(s, 20); const v = car(s, 0); v.state.damage.aero = 0.3; s.requestPit(plan, 0); let worst = 0, box = 99, fast = 0; const f0 = v.state.fuel, t = s.track;
    const l = run(s, 140, q => { const e = q.entries[0]; if (e.pit.auto && e.pit.state !== 'none') { const off = t.pitOffset(v.state.s)!; worst = Math.max(worst, Math.abs(v.state.lat - off)); if (t.inPitStraight(v.state.s)) fast = Math.max(fast, e.speed); } if (e.pit.state === 'box') box = Math.abs(loopDelta(t.pit!.boxS[e.pit.box], v.state.s, t.length)); return e.pits > 0 && e.pit.state === 'none'; });
    expect(phases(l, 0)).toEqual(['enter', 'box', 'leave', 'exit']); expect(box).toBeLessThan(0.7); expect(worst).toBeLessThan(5.5); expect(fast).toBeLessThan(t.pit!.speedLimit + 0.5); expect(v.fits).toEqual(['soft']); expect(s.entries[0].compound).toBe('soft'); expect(v.state.fuel).toBeCloseTo(f0 + 20, 5); expect(v.state.damage.aero).toBeCloseTo(0, 5); expect(s.entries[0].penalty).toBe(0); expect(s.entries[0].pit.auto).toBe(false);
    run(s, 25); expect(Math.abs(v.state.lat)).toBeLessThan(5); expect(s.entries[0].speed).toBeGreaterThan(25); expect(s.entries[0].status).toBe('running');
  });
  it('twelve cars stopping together share eight boxes without a jam or a fine', () => {
    const s = session(config({ entries: Array.from({ length: 12 }, (_, i) => ai(i)), laps: 12 }), { speeds: i => 31 + i * 0.1 }); green(s); run(s, 25); for (let i = 0; i < 12; i++) s.requestPit(plan, i); const used = new Set<string>(); let clash = 0;
    run(s, 400, q => { const now = q.entries.filter(e => e.pit.state === 'box').map(e => e.pit.box); if (new Set(now).size !== now.length) clash++; now.forEach(b => used.add(String(b))); return q.entries.every(e => e.pits > 0 && e.pit.state === 'none'); });
    expect(s.entries.map(e => e.pits)).toEqual(Array(12).fill(1)); expect(clash).toBe(0); expect(used.size).toBeGreaterThan(4); expect(s.entries.every(e => e.penalty === 0 && e.status === 'running')).toBe(true);
  });
  it('the player stops by hand anywhere at a box, and speeding is fined', () => {
    const s = session(config({ entries: [human()], laps: 9 })), t = s.track, p = t.pit!; s.playerInput.brake = 1; green(s); s.playerInput.brake = 0; const v = makeLiveView(s); const inLane = mod(p.sLaneStart - 10, t.length); s.autoLimiter = false; put(s, 0, inLane, t.pitOffset(inLane)!, 25); s.playerInput.throttle = 0.3; let l = run(s, 1.5); fillLiveView(s, v); expect(v.pit.state).toBe('lane'); expect(v.speedLimit).toBe(p.speedLimit); expect(of(l, 'penalty')).toMatchObject([{ reason: 'Speeding in the pit lane' }]);
    s.requestPit({ ...plan, fuel: 5 }); const b = p.boxS[3] + 2.2; put(s, 0, b, t.pitOffset(b)! + p.sign * 3, 0); s.playerInput.throttle = 0; s.playerInput.brake = 1; l = run(s, 1); fillLiveView(s, v); expect(v.pit.state).toBe('box'); expect(v.pit.serviceLeft).toBeGreaterThan(5); s.playerInput.brake = 0; s.playerInput.throttle = 1; run(s, 2); expect(s.entries[0].speed).toBeLessThan(0.1); l = run(s, 30, q => q.entries[0].pit.state === 'lane'); expect(phases(l, 0)).toEqual(['leave']); expect(s.entries[0].pits).toBe(1); run(s, 1); expect(s.entries[0].speed).toBeGreaterThan(1);
  });
  it('the player can leave the whole stop to the autopilot and keeps their own assists', () => {
    const s = session(config({ entries: [human()], laps: 9, assists: { ...config().assists, autoGears: false } })), t = s.track; s.playerInput.brake = 1; green(s); s.playerInput.brake = 0; s.autoPit = true; put(s, 0, mod(t.pit!.sEntry - 110, t.length), 0, 30); s.requestPit(plan); let gears = false; const l = run(s, 90, q => { gears ||= q.entries[0].pit.auto && car(q, 0).assists.autoGears; return q.entries[0].pits > 0 && !q.entries[0].pit.auto; }); expect(phases(l, 0)).toEqual(['enter', 'box', 'leave', 'exit']); expect(gears).toBe(true); expect(car(s, 0).assists.autoGears).toBe(false); expect(s.entries[0].penalty).toBe(0);
  });
  it('the limiter holds the limit with the throttle flat', () => { const s = session(config({ entries: [human()], laps: 9 })), t = s.track, p = t.pit!; s.playerInput.brake = 1; green(s); s.playerInput.brake = 0; put(s, 0, p.sLaneStart + 1, t.pitOffset(p.sLaneStart + 1)!, 10); s.playerInput.throttle = 1; let top = 0; run(s, 6, q => { top = Math.max(top, q.entries[0].speed); return !t.inPitStraight(car(q, 0).state.s); }); expect(top).toBeGreaterThan(p.speedLimit - 1.5); expect(top).toBeLessThan(p.speedLimit + 0.5); expect(s.entries[0].penalty).toBe(0); });
  it('worn tyres, low fuel and a mandatory stop bring computer cars in, spread over different laps', () => {
    const s = session(config({ entries: Array.from({ length: 6 }, (_, i) => ai(i, { setup: setupOf(40) })), laps: 14 }), { speeds: i => 36 + i * 0.2, vehicle: v => { v.wearRate = 0.095 / 1700; v.fuelRate = 0.002; } }); const l = run(s, 1200, q => q.complete), r = s.result(); expect(r.rows.every(x => x.status === 'finished' && x.pits >= 1 && x.pits <= 2)).toBe(true);
    const laps = of(l, 'pit').filter(p => p.phase === 'box').length; expect(laps).toBeGreaterThanOrEqual(6); expect(s.entries.every(e => e.wear() < 1)).toBe(true);
    const m = session(config({ entries: [ai(0), ai(1), human()], laps: 5, rules: { ...config().rules, mandatoryPit: true } }), { speeds: () => 33 }); green(m); car(m, 2).rail = 33; run(m, 500, q => q.complete); expect(m.entries.map(e => e.pits)).toEqual([1, 1, 0]); expect(m.entries[2].penalty).toBe(RULES.mandatoryPitPenalty); expect(m.entries[0].penalty).toBe(0);
  });
  it('rain sends the field in for wets, and a dry line brings them back to slicks', () => {
    const s = session(config({ entries: Array.from({ length: 4 }, (_, i) => ai(i)), laps: 22, weather: [{ t: 0, rain: 0, cloud: 0.4 }, { t: 60, rain: 0, cloud: 1 }, { t: 90, rain: 0.9, cloud: 1 }, { t: 260, rain: 0.8, cloud: 1 }, { t: 300, rain: 0, cloud: 0.2 }] }), { speeds: () => 38, vehicle: v => (v.wearRate = 0) }); const wetAt: number[] = [];
    run(s, 1500, q => { q.entries.forEach((e, i) => { if (e.compound === 'wet' && wetAt[i] === undefined) wetAt[i] = q.clock; }); return q.complete; }); expect(wetAt.filter(x => x > 60)).toHaveLength(4); expect(s.entries.every(e => e.status === 'finished')).toBe(true); expect(s.world.env.wetness).toBeLessThan(0.1); expect(s.entries.every(e => e.compound !== 'wet')).toBe(true);
  });
});
