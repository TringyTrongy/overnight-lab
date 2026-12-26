// Findings of the review of 25 December: cases that failed before their fix, with their neighbours that did not.
import { describe, expect, it } from 'vitest';
import { CARS } from '../src/cars';
import { mod } from '../src/core/math';
import type { SimEvent } from '../src/core/types';
import { createRaceSession } from '../src/race/create';
import type { RaceSession } from '../src/race/session';
import { ai, car, config, human, of, put, run, session, setupOf, track } from './race-mocks';

const green = (s: RaceSession) => { s.playerInput.brake = 1; run(s, 15, q => q.phase === 'green'); s.playerInput.brake = 0; };
const fines = (l: SimEvent[], c: number) => of(l, 'penalty').filter(p => p.car === c);

describe('fair to the player', () => {
  it('being pushed off the road by another car is not a track limits offence', () => {
    const s = session(config({ entries: [human(), ai(1)], laps: 9 })); green(s); run(s, 20); s.drainEvents();
    const t = s.track, at = 700, out = t.wr[t.index(at)] + 4; put(s, 1, 100); put(s, 0, at, 2, 40); run(s, 0.1);
    s.world.events.push({ type: 'hit', car: 1, other: 0, impulse: 6000, x: 0, y: 0, z: 0 } as SimEvent); s.step();
    put(s, 0, at + 10, out, 40, false); car(s, 0).rail = 40; run(s, 0.5); put(s, 0, at + 40, 0, 40, false); const l = run(s, 1);
    expect(of(l, 'offtrack').some(e => !e.on)).toBe(true); expect(s.entries[0].rules.warnings).toBe(0); expect(fines(l, 0)).toHaveLength(0);
  });
  it('running wide at the pit entry and coming back is not a visit to the pit lane', () => {
    const s = session(config({ entries: [human()], laps: 9 })), t = s.track, p = t.pit!; green(s); s.playerInput.throttle = 1;
    let q = p.sEntry; while ((t.pitOffset(q)! * p.sign) - (p.sign > 0 ? t.wr : t.wl)[t.index(q)] < 1) q += 2; q = mod(q + 24, t.length);
    put(s, 0, q, t.pitOffset(q)!, 40); run(s, 0.1); expect(s.entries[0].pit.state).toBe('lane');
    put(s, 0, mod(q + 5, t.length), 0, 45); car(s, 0).rail = 45; const l = run(s, 8);
    expect(fines(l, 0)).toHaveLength(0); expect(s.entries[0].pit.state).toBe('none'); expect(s.entries[0].pit.limiter).toBe(false);
  });
  it('a dry tank that just reaches the box is refuelled, not retired', () => {
    const s = session(config({ entries: [human(), ai(1)], laps: 9 })), t = s.track, b = t.pit!.boxS[3]; green(s); run(s, 10); s.requestPit({ fuel: 20, compound: 'soft', changeTyres: false, repair: false });
    put(s, 0, b - 1, t.pitOffset(b)! + t.pit!.sign * 3, 3); car(s, 0).state.fuel = 0; s.playerInput.brake = 0.5; run(s, 3); expect(s.entries[0].status).toBe('running'); expect(s.entries[0].pit.state).toBe('box'); run(s, 20); expect(car(s, 0).state.fuel).toBeCloseTo(20, 3);
  });
  it('a car reset before the start stays in its grid slot', () => {
    const s = session(config({ entries: [human(), ai(1)] })); run(s, 0.5); const st = car(s, 0).state, a = [st.s, st.lat]; s.resetToTrack(); run(s, 0.1); expect([st.s, st.lat]).toEqual(a);
  });
});

describe('cutting out a large part of the lap', () => {
  const cut = (after: (s: RaceSession) => void) => { // 380 m of road skipped in two seconds on the grass
    const s = session(config({ entries: [human()], laps: 9 })); green(s); run(s, 20); s.drainEvents(); put(s, 0, 300, 0, 35); car(s, 0).rail = 35; run(s, 0.2); const off = s.track.wr[s.track.index(300)] + 6, st = car(s, 0).state; car(s, 0).rail = 8;
    for (let k = 0; k < 500; k++) { st.lat = off; s.step(); } st.s += 380; for (let k = 0; k < 500; k++) { st.lat = off; s.step(); } after(s); run(s, 9); return s.entries[0];
  };
  it('costs more than it gave, however slowly the car came back', () => { const e = cut(s => { car(s, 0).state.lat = 0; }); expect(e.penalty).toBeGreaterThan(380 / 35 - 2); expect(e.penalty).toBeLessThan(25); });
  it('is not washed clean by lifting for three seconds', () => { const e = cut(s => { car(s, 0).state.lat = 0; car(s, 0).rail = 34; s.playerInput.throttle = 0; s.playerInput.brake = 0.2; }); expect(e.penalty).toBeGreaterThan(380 / 35 - 2); });
  it('nor by a reset to the track', () => { const e = cut(s => { car(s, 0).rail = null; s.resetToTrack(); }); expect(e.penalty).toBeGreaterThan(380 / 35 - 2 - 4); });
  it('a slow trip over the grass that skips nothing stays free', () => { const s = session(config({ entries: [human()], laps: 9 })); green(s); run(s, 20); put(s, 0, 300, 0, 35); car(s, 0).rail = 8; const st = car(s, 0).state; for (let k = 0; k < 2500; k++) { st.lat = s.track.wr[s.track.index(st.s)] + 6; s.step(); } s.resetToTrack(); run(s, 9); expect(s.entries[0].penalty).toBe(0); });
});

describe('classification', () => {
  it('a time penalty counts at once when rivals are about to finish within it', () => {
    const s = session(config({ entries: [human(), ai(1), ai(2)], laps: 1 }), { speeds: i => 30 - i * 0.05 }); green(s); car(s, 0).rail = 30.3; s.penalise(0, 20, 'x'); run(s, 200, q => q.entries[0].status === 'finished');
    expect(s.entries[1].status).toBe('running'); const early = s.result().rows.map(r => r.entry); run(s, 100, q => q.complete); expect(s.result().rows.map(r => r.entry)).toEqual([1, 2, 0]); expect(early).toEqual([1, 2, 0]);
  });
});

describe('start with real cars', () => {
  const t = track();
  for (const spec of CARS.filter((c, i, a) => a.findIndex(q => q.class === c.class) === i)) for (const [what, th, br] of [['revving against the brake', 1, 1], ['hands off', 0, 0], ['a light foot on the brake', 0.3, 0.3]] as const) it(`${spec.id}: ${what} is no jump start`, () => {
    const s = createRaceSession(config({ entries: [human({ carId: spec.id, setup: undefined })] }), t, { ai: () => ({ drive() {} }) }); s.playerInput.throttle = th; s.playerInput.brake = br; const l = run(s, 15, q => q.phase === 'green'); expect(fines(l, 0)).toHaveLength(0); expect(s.entries[0].rules.jumped).toBe(false);
  });
});
void setupOf;
