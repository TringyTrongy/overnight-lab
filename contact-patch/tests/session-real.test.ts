// The session with the real cars and world. The drivers here only follow a lane at a steady speed: the real ones have their own tests.
import { describe, expect, it } from 'vitest';
import { CARS } from '../src/cars';
import { clamp } from '../src/core/math';
import type { SimEvent } from '../src/core/types';
import { createRaceSession } from '../src/race/create';
import type { AiLike, AiRequest, RaceSession } from '../src/race/session';
import { TrackModel } from '../src/track/model';
import { testOval } from './fixtures';
import { ai, config, of } from './race-mocks';
const track = new TrackModel(testOval(), { terrain: false });
const driver = (v: number) => (o: AiRequest): AiLike => { const p = { x: 0, y: 0, z: 0 }, lat = (o.index % 2) * 4 - 2; let ease = 1; return { drive(self) {
  const st = self.state, q = st.quat, c = self.controls, look = Math.max(8, st.speed * 0.7), fx = 1 - 2 * (q.y * q.y + q.z * q.z), fz = 2 * (q.x * q.z - q.w * q.y); track.pointAt(st.s + look, lat, p); const dx = p.x - st.pos.x, dz = p.z - st.pos.z;
  c.steer = clamp(Math.atan((self.spec.wheelbase * 2 * (dz * fx - dx * fz)) / (dx * dx + dz * dz)) / self.spec.steerLock, -1, 1); const e = v + o.index * 0.2 - st.speed; let slip = 0; for (const w of st.wheels) if (w.slipRatio > 0) slip = Math.max(slip, w.slip); ease = slip > 1 ? Math.max(0.04, ease * 0.98) : Math.min(1, ease + 0.002); c.throttle = clamp(0.2 + e * 0.3, 0, 0.8) * ease; c.brake = clamp(-e * 0.2 - 0.2, 0, 0.6); c.clutch = 0; c.handbrake = 0;
} }; };
const go = (s: RaceSession, sec: number, until: () => boolean, log: SimEvent[] = []) => { for (let i = 0; i < sec * 500; i++) { s.step(); if (i % 10 === 0) { log.push(...s.drainEvents()); if (until()) break; } } log.push(...s.drainEvents()); return log; };
const field = (ids: string[]) => ids.map((id, i) => ai(i, { carId: id, setup: undefined }));

describe('session with real cars', () => {
  it('every car on the roster starts, stops in its box by itself and finishes, without a fine', () => {
    const rows: string[] = []; for (const spec of CARS) { // one at a time: these drivers do not see each other
      const s = createRaceSession(config({ entries: field([spec.id]), laps: 2 }), track, { ai: driver(25) }), log: SimEvent[] = [], e = s.entries[0]; go(s, 12, () => s.phase === 'green', log); const crept = e.speed; go(s, 12, () => false, log); s.requestPit({ fuel: 3, compound: spec.tyres.compounds[0], changeTyres: true, repair: false }, 0); let err = 99, tail = 0;
      go(s, 260, () => { const st = e.vehicle.state; if (e.pit.state === 'box') err = Math.abs(((st.s - track.pit!.boxS[e.pit.box] + track.length * 1.5) % track.length) - track.length / 2); if (e.pit.auto && track.inPitStraight(st.s)) tail = Math.max(tail, e.speed); return s.complete; }, log);
      rows.push(`${spec.id.padEnd(26)} box ${err.toFixed(2)} m, crept ${crept.toFixed(3)} m/s, top lane speed ${tail.toFixed(1)}, ${e.status} ${e.retireReason} ${of(log, 'penalty').map(p => p.seconds + ' ' + p.reason).join('; ')} | ${of(log, 'pit').map(p => p.phase).join(' ')}`);
      if (process.env.SHOW) console.log(rows.at(-1)); expect.soft(e.status, rows.at(-1)).toBe('finished'); expect.soft(e.pits, spec.id).toBe(1); expect.soft(err, spec.id).toBeLessThan(1); expect.soft(e.penalty, spec.id).toBe(0); expect.soft(crept).toBeLessThan(0.3);
    }
  });
  it('six real cars stop on the same lap: separate boxes, nobody jams, nobody is hurt in the lane', () => {
    const gt = CARS.filter(c => c.class === 'gt').map(c => c.id), s = createRaceSession(config({ entries: field(Array.from({ length: 6 }, (_, i) => gt[i % gt.length])), laps: 9 }), track, { ai: driver(25) }), log: SimEvent[] = []; go(s, 40, () => false, log); for (const e of s.entries) s.requestPit({ fuel: 8 + e.index * 2, compound: 'medium', changeTyres: true, repair: false }, e.index);
    let hits = 0; const judge = s.rules.hit.bind(s.rules); s.rules.hit = h => { judge(h); if (s.entries[h.car].pit.auto && (h.other === null || s.entries[h.other].pit.auto)) hits++; }; const l = go(s, 200, () => s.entries.every(e => e.pits > 0 && !e.pit.auto)); if (process.env.SHOW) console.log(hits, s.entries.map(e => [e.pits, e.penalty, e.status, e.pit.state].join(' ')), of(l, 'pit').map(p => p.car + p.phase).join(' ')); expect(s.entries.map(e => e.pits)).toEqual([1, 1, 1, 1, 1, 1]); expect(hits).toBe(0); expect(s.entries.every(e => e.penalty === 0 && e.status === 'running')).toBe(true);
  });
  it('restart gives the same race with the same cars', () => { const s = createRaceSession(config({ entries: field([CARS[0].id, CARS[7].id]), laps: 1 }), track, { ai: driver(27) }), a = go(s, 90, () => s.complete), ra = s.result(); s.restart(); const b = go(s, 90, () => s.complete); expect(s.result()).toEqual(ra); expect(b).toEqual(a); expect(ra.rows[0].status).toBe('finished'); });
});
