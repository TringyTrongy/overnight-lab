// The computer drivers on the real cars and circuits. Everything runs headless and is deterministic, so the numbers do not flicker.
import { describe, expect, it } from 'vitest';
import { AiDriver } from '../src/ai/driver';
import { storedLines, solveLines } from '../src/ai/lines';
import { carById, defaultSetup } from '../src/cars';
import { loopDelta } from '../src/core/math';
import { defaultAssists, defaultEnvironment, PHYS_DT, type Assists, type GridEntry, type RaceConfig } from '../src/core/types';
import { Vehicle } from '../src/physics/vehicle';
import { RaceWorld } from '../src/physics/world';
import { createRaceSession } from '../src/race/create';
import { TRACKS } from '../src/track/library';
import { TrackModel } from '../src/track/model';

const aids: Assists = { ...defaultAssists(), abs: 'factory', tc: 'factory', stability: false, racingLine: 'off' };
const tracks = new Map<string, TrackModel>();
const trackOf = (id: string) => { let t = tracks.get(id); if (!t) tracks.set(id, (t = new TrackModel(TRACKS.find(d => d.id === id)!, { terrain: false }))); return t; };
async function linesFor(t: TrackModel, carId: string, wet: number) {
  const spec = carById(carId), setup = defaultSetup(spec); if (wet > 0.25) setup.compound = 'wet';
  return { spec, setup, lines: (await storedLines(t, spec, setup, { wetness: wet })) ?? solveLines(t, { spec, setup, options: { wetness: wet } }) };
}

interface Solo { laps: number[]; off: number; hits: number; spins: number; predicted: number; end: number[]; msPerSecond: number }
/** One car alone, from a flying start. */
async function solo(trackId: string, carId: string, o: { skill?: number; wet?: number; laps?: number; seed?: number; seconds?: number } = {}): Promise<Solo> {
  const t = trackOf(trackId), wet = o.wet ?? 0, { spec, setup, lines } = await linesFor(t, carId, wet), L = lines.ideal;
  const w = new RaceWorld(t, { ...defaultEnvironment(), wetness: wet, rain: wet * 0.5 }, { seed: 5 }), v = new Vehicle(spec, setup, aids), d = new AiDriver({ skill: o.skill ?? 1, aggression: 0.5, seed: o.seed ?? 1, line: L, defend: lines.defend, attack: lines.attack }); w.add(v);
  w.teleport(0, t.length - 60, L.lat[L.n - 1], L.speed[L.n - 20] * 0.8);
  let s0 = v.state.s, dist = s0 - t.length, time = 0, mark = 0, lap = 0, off = 0, hits = 0, spins = 0, spinning = false, cpu = 0; const laps: number[] = [], want = o.laps ?? 1, cap = o.seconds ?? L.lapTime * (want + 1) * 1.6;
  while (laps.length < want && time < cap) {
    w.env.wetness = wet; const a = performance.now(); d.drive(v, 0, w, PHYS_DT); cpu += performance.now() - a; w.step(); time += PHYS_DT;
    dist += loopDelta(s0, v.state.s, t.length); s0 = v.state.s; if (dist >= lap * t.length) { if (lap > 0) laps.push(time - mark); mark = time; lap++; }
    for (const e of w.events) { if (e.type === 'offtrack' && e.on) off++; if (e.type === 'hit') hits++; } w.events.length = 0;
    const b = Math.abs(d.hands.beta); if (b > 0.5 && v.state.speed > 3) { if (!spinning) spins++; spinning = true; } else if (b < 0.15) spinning = false;
  }
  return { laps, off, hits, spins, predicted: L.lapTime, end: [v.state.pos.x, v.state.pos.z, v.state.speed, v.controls.steer], msPerSecond: cpu / time };
}

interface Race { finished: number; passes: number; done: number; hard: number; worst: number; off: number; order: string; seconds: number }
/** A race with the slowest driver on pole and the quickest at the back. */
async function race(trackId: string, carId: string, o: { cars: number; laps: number; wet?: number; seed?: number }): Promise<Race> {
  const t = trackOf(trackId), wet = o.wet ?? 0, { spec, setup, lines } = await linesFor(t, carId, wet);
  const entries: GridEntry[] = Array.from({ length: o.cars }, (_, i) => ({ name: `Car ${i}`, carId, setup, number: i + 1, ai: { skill: 0.6 + (0.35 * i) / (o.cars - 1), aggression: 0.2 + 0.7 * ((i * 0.37) % 1), seed: 11 + i * 7 } }));
  const config: RaceConfig = { kind: 'race', track: trackId, laps: o.laps, entries, env: { ...defaultEnvironment(), wetness: wet, rain: wet * 0.55, windX: 0, windZ: 0 }, rules: { trackLimits: true, penalties: true, jumpStart: true, mandatoryPit: false, flags: true }, assists: { ...aids }, timeScale: 1, seed: o.seed ?? 1 };
  const drivers: AiDriver[] = [], s = createRaceSession(config, t, { ai: r => (drivers[r.index] = new AiDriver({ skill: r.skill, aggression: r.aggression, seed: r.seed, line: lines.ideal, defend: lines.defend, attack: lines.attack })) as never, line: () => lines.ideal });
  const cap = lines.ideal.lapTime * (o.laps + 2) * 1.8 + 60, out: Race = { finished: 0, passes: 0, done: 0, hard: 0, worst: 0, off: 0, order: '', seconds: 0 };
  while (!s.complete && s.clock < cap) {
    s.step(); for (const e of s.drainEvents()) {
      if (e.type === 'hit' && e.other !== null) { const dv = e.impulse / spec.mass; out.worst = Math.max(out.worst, dv); if (dv > 0.6) out.hard++; }
      if (e.type === 'offtrack' && e.on) out.off++; if (e.type === 'position' && e.to < e.from && s.time > 15) out.passes += e.from - e.to;
    }
  }
  const r = s.result(); out.finished = r.rows.filter(q => q.status === 'finished').length; out.order = r.rows.map(q => q.entry).join(','); out.seconds = s.time; out.done = drivers.reduce((a, d) => a + (d.craft?.ends.done ?? 0), 0); return out;
}

describe('a driver alone', () => {
  it('is deterministic: the same seed drives the same lap, another seed does not', async () => {
    const o = { seconds: 25, skill: 0.6 }, a = await solo('thistledown', 'vespera-tramontane-gt', o), b = await solo('thistledown', 'vespera-tramontane-gt', o), c = await solo('thistledown', 'vespera-tramontane-gt', { ...o, seed: 2 });
    expect(b.end).toEqual(a.end); expect(c.end).not.toEqual(a.end);
  }, 60_000);

  // Prediction = the solver's lap, which has no driver in it. The limits leave little above what docs/ai-driver.md reports
  for (const [track, car, gap] of [['saltmarrow', 'tamarin-kite', 0.02], ['zafraan', 'lumen-arc', 0.05], ['varnholt', 'brannock-bulwark-gt', 0.04], ['arvenna', 'meridian-nightjar', 0.075], ['thistledown', 'dunmore-stallard', 0.05], ['kestrelquay', 'oriole-or12', 0.075]] as const)
    it(`${car} at ${track}: a clean lap close to the predicted time`, async () => {
      const r = await solo(track, car); expect(r.laps).toHaveLength(1); expect(r.spins).toBe(0); expect(r.hits).toBe(0); expect(r.off).toBe(0);
      expect(r.laps[0] / r.predicted - 1).toBeLessThan(gap); expect(r.laps[0] / r.predicted - 1).toBeGreaterThan(-0.03);
    }, 60_000);

  it('gets quicker with skill, step by step, and stays on the road at every level', async () => {
    const t: number[] = []; for (const skill of [0, 0.35, 0.7, 1]) { const r = await solo('saltmarrow', 'vespera-tramontane-gt', { skill }); expect(r.spins + r.hits).toBe(0); expect(r.laps).toHaveLength(1); t.push(r.laps[0]); }
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeLessThan(t[i - 1] - 0.5); expect(t[0] / t[3]).toBeGreaterThan(1.05); expect(t[0] / t[3]).toBeLessThan(1.35);
  }, 90_000);

  it('drives slower in the wet, and still on the road', async () => {
    for (const car of ['vespera-tramontane', 'meridian-nightjar']) {
      const dry = await solo('saltmarrow', car), damp = await solo('saltmarrow', car, { wet: 0.35 }), wet = await solo('saltmarrow', car, { wet: 0.8 });
      for (const r of [damp, wet]) { expect(r.laps).toHaveLength(1); expect(r.spins).toBe(0); expect(r.hits).toBe(0); expect(r.off).toBe(0); }
      expect(damp.laps[0]).toBeGreaterThan(dry.laps[0] * 1.02); expect(wet.laps[0]).toBeGreaterThan(damp.laps[0] * 1.02); expect(wet.laps[0]).toBeLessThan(dry.laps[0] * 1.5);
    }
  }, 120_000);

  it('thinks cheaply: under 15 ms of work per second of driving, on a busy machine', async () => {
    const r = await solo('zafraan', 'brannock-bulwark-gt', { seconds: 30, laps: 9 }); expect(r.msPerSecond).toBeLessThan(15);
  }, 60_000);
});

describe('a driver among others', () => {
  it('does not ram a car parked on the racing line, and gets past it', async () => {
    for (const car of ['tamarin-kite', 'vespera-tramontane-gt', 'oriole-or12']) {
      const t = trackOf('saltmarrow'), { spec, setup, lines } = await linesFor(t, car, 0), L = lines.ideal, at = 200, i = Math.round(at / L.ds) % L.n;
      const w = new RaceWorld(t, defaultEnvironment(), { seed: 5 }), v = new Vehicle(spec, setup, aids), p = new Vehicle(spec, setup, aids), d = new AiDriver({ skill: 0.8, aggression: 0.6, seed: 4, line: L, defend: lines.defend }); w.add(v); w.add(p);
      w.teleport(1, at, L.lat[i], 0); w.teleport(0, t.length - 250, L.lat[L.n - Math.round(250 / L.ds)], 45); p.controls.brake = 1; let hits = 0, past = false;
      for (let k = 0; k < 40 / PHYS_DT && !past; k++) { p.controls.brake = 1; p.controls.throttle = 0; d.drive(v, 0, w, PHYS_DT); w.step(); for (const e of w.events) if (e.type === 'hit') hits++; w.events.length = 0; past = v.state.s > at + 40 && v.state.s < 1000; }
      expect(hits, car).toBe(0); expect(past, car).toBe(true);
    }
  }, 90_000);

  it('passes slower cars in a GT race with the quickest at the back, without crashing into them', async () => {
    const r = await race('saltmarrow', 'brannock-bulwark-gt', { cars: 8, laps: 3 });
    expect(r.finished).toBe(8); expect(r.done).toBeGreaterThanOrEqual(1); expect(r.passes).toBeGreaterThanOrEqual(1); expect(r.hard / 8).toBeLessThan(0.5);
  }, 180_000);

  it('gets a full grid through the first lap', async () => {
    for (const [track, car] of [['arvenna', 'vespera-tramontane-gt'], ['kestrelquay', 'corvane-sabrine']]) { const r = await race(track, car, { cars: 12, laps: 1 }); expect(r.finished).toBe(12); expect(r.hard / 12).toBeLessThan(0.5); expect(r.worst).toBeLessThan(6); }
  }, 180_000);

  it('races in the rain', async () => {
    const r = await race('saltmarrow', 'vespera-tramontane-gt', { cars: 8, laps: 1, wet: 0.6 }); expect(r.finished).toBe(8); expect(r.hard / 8).toBeLessThan(0.5);
  }, 120_000);

  it('runs the same race twice', async () => {
    const a = await race('thistledown', 'linnet-fj4', { cars: 6, laps: 1 }), b = await race('thistledown', 'linnet-fj4', { cars: 6, laps: 1 }); expect(b).toEqual(a);
  }, 120_000);
});
