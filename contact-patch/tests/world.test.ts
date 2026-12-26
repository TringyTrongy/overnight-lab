import { describe, expect, it } from 'vitest';
import { mod } from '../src/core/math';
import { Rng } from '../src/core/rng';
import { PHYS_DT, defaultEnvironment, type Environment } from '../src/core/types';
import { WAKE, dragLoss, wakeDeficit, wakeReach } from '../src/physics/draft';
import { WeatherModel, filmOfWetness, wetnessOfFilm } from '../src/physics/weather';
import { RaceWorld, type WorldOptions } from '../src/physics/world';
import { TrackModel } from '../src/track/model';
import { MockCar, flatOval, mockSpec } from './world-mock';

const track = new TrackModel(flatOval(), { terrain: false });
const make = (opts: WorldOptions = {}, env: Partial<Environment> = {}) => new RaceWorld<MockCar>(track, { ...defaultEnvironment(), ...env }, opts);
/** Drives a car along the centreline at constant speed: a train for the wake to act on. */
class RailCar extends MockCar { from = 0; lat = 0; v = 0; override step(dt: number, t: TrackModel) { this.from = mod(this.from + this.v * dt, t.length); const o = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 } }; t.poseAt(this.from, this.lat, o); this.place(t, o.pos, o.quat, this.v); } }

describe('slipstream', () => {
  it('follows the published shape: about a third less drag on the bumper, half of that at 30 m, little at 100 m', () => {
    const at = (g: number, off = 0, v = 70) => dragLoss(wakeDeficit(g, off, v) * v, v); console.log('drag loss at 1/5/10/20/40/80/140 m:', [1, 5, 10, 20, 40, 80, 140].map(g => at(g).toFixed(3)).join(' '), '| 10 m, 1 m to the side', at(10, 1).toFixed(3), '| 2.5 m', at(10, 2.5).toFixed(3));
    expect(at(1)).toBeGreaterThan(0.3); expect(at(1)).toBeLessThan(0.36); expect(at(30)).toBeGreaterThan(0.13); expect(at(30)).toBeLessThan(0.21); expect(at(120)).toBeLessThan(0.08); expect(at(200)).toBe(0); expect(at(10, 3)).toBeLessThan(at(10) * 0.05); expect(at(10, 1)).toBe(at(10, -1)); expect(at(5, 0, 5)).toBe(0); let p = 1; for (let g = 1; g < 160; g++) { expect(at(g)).toBeLessThanOrEqual(p); p = at(g); }
  });
  it('acts on the car behind, takes more front than rear downforce, and reaches round a corner', () => {
    for (const s0 of [track.length * 0.05, track.corners[0].apex]) { const w = make(), a = new RailCar(), b = new RailCar(); a.from = s0; b.from = s0 + 14; a.v = b.v = 60; w.add(a); w.add(b); for (let i = 0; i < 300; i++) w.step(); expect(a.draftDrag).toBeLessThan(0.76); expect(a.draftFront).toBeLessThan(a.draftRear - 0.05); expect(a.state.draft).toBeGreaterThan(0.5); expect(a.state.draft).toBeLessThanOrEqual(1); expect(b.draftDrag).toBeGreaterThan(0.95); expect(b.state.draft).toBe(0); }
  });
  it('fades when the follower pulls out, and ghosts give none', () => { const w = make(), a = new RailCar(), b = new RailCar(); a.from = 100; b.from = 112; a.v = b.v = 60; w.add(a); w.add(b); for (let i = 0; i < 300; i++) w.step(); a.lat = 3; for (let i = 0; i < 400; i++) w.step(); expect(a.draftDrag).toBeGreaterThan(0.99); a.lat = 0; w.setGhost(1, true); for (let i = 0; i < 400; i++) w.step(); expect(a.draftDrag).toBeGreaterThan(0.99); });
  it('downforce comes back sooner than drag, and sooner behind a car that throws its wake up', () => { for (const A of [2, 5.4]) { let p = 1.01; for (let g = 0; g < 160; g += 5) { const r = wakeReach(g, A); expect(r).toBeLessThan(p); expect(r).toBeGreaterThan(0); p = r; } } expect(wakeReach(0, 5.4)).toBe(1); expect(wakeReach(25, 5.4)).toBeCloseTo(0.5, 2); expect(wakeReach(25, 2)).toBeGreaterThan(wakeReach(25, 5.4)); expect(wakeReach(25, -1)).toBe(1); });
  it('lies where the leader drove: a leader that swaps sides leaves its hole in the old place for a moment', () => {
    const w = make(), a = new RailCar(), b = new RailCar(); a.from = 100; b.from = 130; a.v = b.v = 60; w.add(a); w.add(b); for (let i = 0; i < 400; i++) w.step(); const before = a.draftDrag; expect(before).toBeLessThan(0.88);
    b.lat = 3.5; for (let i = 0; i < 60; i++) w.step(); expect(a.draftDrag).toBeLessThan(before + 0.03); /* 0.12 s: it has not reached that place yet */ for (let i = 0; i < 700; i++) w.step(); expect(a.draftDrag).toBeGreaterThan(before + 0.08); a.lat = 3.5; for (let i = 0; i < 400; i++) w.step(); expect(a.draftDrag).toBeLessThan(0.88);
  });
  it('works across the start line', () => { const w = make(), a = new RailCar(), b = new RailCar(); a.from = track.length - 5; b.from = 7; w.add(a); w.add(b); a.v = b.v = 40; for (let i = 0; i < 20; i++) w.step(); expect(a.draftDrag).toBeLessThan(1); expect(b.draftDrag).toBeGreaterThan(0.9); });
});

describe('weather', () => {
  const sim = (env: Partial<Environment>, o: WorldOptions, minutes: number, perMin: number) => { const e = { ...defaultEnvironment(), ...env }, m = new WeatherModel(e, o), out: number[] = []; for (let k = 0; k <= minutes * 1500; k++) { if (k % 1500 === 0) out.push(e.wetness); m.step(0.04, (perMin / 60) * 0.04); } return { e, m, out }; };
  it('film and wetness convert both ways', () => { for (const w of [0, 0.1, 0.5, 0.9]) expect(wetnessOfFilm(filmOfWetness(w))).toBeCloseTo(w, 3); });
  it('a downpour floods the road, a shower dampens it, and it dries faster with traffic and warmth', () => {
    const heavy = sim({ cloud: 1, rain: 1 }, {}, 6, 6).out, light = sim({ cloud: 1, rain: 0.2 }, {}, 10, 6).out, dry = sim({ wetness: 0.9 }, {}, 25, 6).out, alone = sim({ wetness: 0.9 }, {}, 25, 0).out, cold = sim({ wetness: 0.9, trackTemp: 8, airTemp: 8, cloud: 1 }, {}, 25, 6).out, f = (a: number[]) => a.map(x => x.toFixed(2)).join(' ');
    console.log('per minute, downpour:', f(heavy)); console.log('rain 0.2:', f(light)); console.log('drying, 12 cars:', f(dry)); console.log('drying, alone:', f(alone)); console.log('drying, cold:', f(cold));
    expect(heavy[1]).toBeGreaterThan(0.6); expect(heavy[6]).toBeGreaterThan(0.85); expect(heavy[6]).toBeLessThanOrEqual(1); expect(light[10]).toBeGreaterThan(0.2); expect(light[10]).toBeLessThan(0.55);
    for (let i = 1; i < dry.length; i++) { expect(dry[i]).toBeLessThanOrEqual(dry[i - 1]); expect(heavy[Math.min(6, i)]).toBeGreaterThan(0); if (alone[i] > 0) expect(dry[i]).toBeLessThan(alone[i]); if (cold[i] > 0) expect(dry[i]).toBeLessThan(cold[i]); } const t = dry.findIndex(x => x < 0.1); expect(t).toBeGreaterThan(4); expect(t).toBeLessThan(15); expect(dry[25]).toBe(0);
  });
  it('keyframes interpolate, and the forecast looks ahead without changing anything', () => { const { e, m } = sim({}, { weather: [{ t: 60, rain: 0, cloud: 0.2 }, { t: 180, rain: 0.8, cloud: 1 }] }, 2, 6); expect(e.rain).toBeCloseTo(0.4, 2); expect(e.cloud).toBeCloseTo(0.6, 2); const o = { rain: 0, cloud: 0 }; m.forecast(600, o); expect(o.rain).toBeCloseTo(0.8); expect(e.rain).toBeCloseTo(0.4, 2); });
  it('constant weather keeps the starting temperatures; sun, night and rain move them', () => {
    const c = sim({}, {}, 20, 6).e; expect(Math.abs(c.trackTemp - 34)).toBeLessThan(1); expect(Math.abs(c.airTemp - 24)).toBeLessThan(1); const wet = sim({}, { weather: [{ t: 0, rain: 0, cloud: 0.25 }, { t: 60, rain: 1, cloud: 1 }] }, 10, 6).e; expect(wet.trackTemp).toBeLessThan(26); expect(wet.airTemp).toBeLessThan(24); const night = sim({ timeOfDay: 17 }, { timeScale: 24 }, 15, 6).e; expect(night.timeOfDay).toBeCloseTo(23, 1); console.log('after 10 min of rain', wet.trackTemp.toFixed(1), 'from 17:00 to 23:00', night.trackTemp.toFixed(1), 'air', night.airTemp.toFixed(1)); expect(night.trackTemp).toBeLessThan(28); expect(night.trackTemp).toBeGreaterThan(5);
  });
  it('rubber builds in the dry and washes off in the rain', () => { expect(sim({ rubber: 0.3 }, {}, 20, 8).e.rubber).toBeGreaterThan(0.36); expect(sim({ rubber: 0.8, rain: 1, cloud: 1 }, {}, 20, 8).e.rubber).toBeLessThan(0.5); });
  it('gusts stay around the mean wind and repeat for the same seed', () => { const e = { ...defaultEnvironment(), windX: 4, windZ: 0 }, m = new WeatherModel(e, { seed: 5 }), v: number[] = []; let jump = 0, p = 4; for (let i = 0; i < 20000; i++) { m.step(0.04, 0); const s = Math.hypot(e.windX, e.windZ); if (i) jump = Math.max(jump, Math.abs(s - p)); p = s; v.push(s); } const mean = v.reduce((a, b) => a + b) / v.length; expect(mean).toBeGreaterThan(3.6); expect(mean).toBeLessThan(4.4); expect(Math.max(...v)).toBeGreaterThan(4.6); expect(Math.min(...v)).toBeLessThan(3.4); expect(jump).toBeLessThan(0.15); expect(sim({}, { seed: 5 }, 3, 0).e).toEqual(sim({}, { seed: 5 }, 3, 0).e); expect(sim({}, { seed: 5 }, 3, 0).e.windX).not.toBe(sim({}, { seed: 6 }, 3, 0).e.windX); });
});

describe('RaceWorld', () => {
  const field = (n: number, seed = 1, opts: WorldOptions = {}) => { const w = make(opts), r = new Rng(seed); for (let i = 0; i < n; i++) { const c = new MockCar(mockSpec(r.range(800, 1500))); w.add(c); w.teleport(i, 60 - i * 9, i % 2 ? 2 : -2, 40 + r.range(-3, 3)); } return w; };
  it('is deterministic', () => { const go = () => { const w = field(12, 4, { seed: 9, weather: [{ t: 0, rain: 0, cloud: 0 }, { t: 5, rain: 1, cloud: 1 }] }); for (let i = 0; i < 4000; i++) w.step(); return JSON.stringify([w.vehicles.map(v => v.state), w.env, w.events, w.time]); }; expect(go()).toBe(go()); });
  it('ghost mode ends only when there is room', () => { const w = make(), a = new MockCar(), b = new MockCar(); w.add(a, { ghost: true }); w.add(b); w.teleport(0, 100, 0); w.teleport(1, 101, 0.3); for (let i = 0; i < 100; i++) w.step(); w.setGhost(0, false); for (let i = 0; i < 200; i++) w.step(); expect(w.isGhost(0)).toBe(true); expect(w.events.length).toBe(0); w.teleport(1, 130, 0); for (let i = 0; i < 30; i++) w.step(); expect(w.isGhost(0)).toBe(false); });
  it('removed cars are out of the way, and reset puts a car on a free piece of road', () => {
    const w = make(), a = new MockCar(), b = new MockCar(); w.add(a); w.add(b); w.teleport(0, 100, 0, 0); w.teleport(1, 92, 0, 30); w.remove(0); for (let i = 0; i < 200; i++) w.step(); expect(w.events.filter(e => e.type === 'hit').length).toBe(0); w.teleport(1, 100, 0, 0); const s = w.resetToTrack(0); expect(mod(100 - s, track.length)).toBeGreaterThan(6); expect(w.active[0]).toBe(1); expect(w.isGhost(0)).toBe(true);
    a.state.pos.x += 60; a.state.pos.z -= 40; w.resetToTrack(0); const i = track.index(a.state.s); expect(Math.abs(a.state.lat)).toBeLessThan(track.wr[i]);
  });
  it('reports leaving and rejoining the track once each, and leaves the pit lane alone', () => { const w = make(), a = new MockCar(); w.add(a); const at = (s: number, lat: number) => { w.teleport(0, s, lat); for (let i = 0; i < 60; i++) w.step(); }; at(700, 5.8); expect(w.events.length).toBe(0); at(700, 7.2); at(700, 7.4); at(700, 2); expect(w.events).toEqual([{ type: 'offtrack', car: 0, on: true }, { type: 'offtrack', car: 0, on: false }]); w.events.length = 0; at(track.pit!.boxS[2], track.pitOffset(track.pit!.boxS[2])!); expect(w.events.length).toBe(0); });
  it('costs little: collisions, slipstream and weather for 12 cars', () => {
    for (const [name, gap, lat] of [['spread out', 40, 2], ['in a pack', 7, 1.6], ['rubbing', 2.4, 0.9], ['against the wall', 9, 19.06]] as const) {
      const w = make(); for (let i = 0; i < 12; i++) { const c = new MockCar(); w.add(c); w.teleport(i, 1100 - i * gap, i % 2 ? lat : lat > 5 ? lat : -lat, 50); }
      const V = w.vehicles, saved = V.map(v => ({ p: { ...v.state.pos }, v: { ...v.state.vel }, s: v.state.s, lat: v.state.lat })); V.forEach((v, i) => { const o = saved[i], p = v.state.pos, u = v.state.vel, w = v.state.angVel; v.step = () => { p.x = o.p.x; p.y = o.p.y; p.z = o.p.z; u.x = o.v.x; u.y = o.v.y; u.z = o.v.z; w.x = w.y = w.z = 0; v.state.s = o.s; v.state.lat = o.lat; }; }); let best = 1e9, contacts = 0;
      for (let r = 0; r < 12; r++) { const t0 = process.cpuUsage().user; for (let i = 0; i < 2000; i++) { w.step(); contacts += w.collisions.contacts; } best = Math.min(best, (process.cpuUsage().user - t0) / 2000); w.events.length = 0; }
      console.log(`cost per step, ${name}: ${best.toFixed(1)} us, contacts per step ${(contacts / 24000).toFixed(1)}`); if (name === 'against the wall') expect(contacts).toBeGreaterThan(24000 * 12); expect(best).toBeLessThan(name === 'spread out' || name === 'in a pack' ? 25 : 400); // CPU time. Vitest runs modules several times slower than a bundle: tests/world-bench.ts has the real numbers, here the contact cases only guard against a blow-up
    }
  });
});
