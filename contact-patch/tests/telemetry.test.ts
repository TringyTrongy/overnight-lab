import { describe, expect, it } from 'vitest';
import { TELEMETRY_DS, type LapRecord, type LapTelemetry } from '../src/core/types';
import { TrackModel } from '../src/track/model';
import { CHANNELS, LapRecorder, SessionTelemetry, bestLap, channelAt, cornerTable, deltaTime, gg, makeLapTelemetry, packTelemetry, telemetrySamples, toCsv, toReference, unpackTelemetry } from '../src/race/telemetry';
import { FakeDriver, longTrack, makeCarState } from './data-fixtures';

const rec = (time: number, o: Partial<LapRecord> = {}): LapRecord => ({ id: 'l', trackId: 't', carId: 'c', driver: 'A', time, sectors: [], valid: true, date: 0, ...o });
const L = 1003;
/** Point car whose position is a known function of time: s(t) = v t + a t²/2 */
function known(v: number, a: number, dt: number, laps = 1, start = -5): LapTelemetry[] {
  const out: LapTelemetry[] = [], r = new LapRecorder(L, x => out.push(makeLapTelemetry(x, rec(x.time)))), c = makeCarState();
  for (let k = 0; out.length < laps; k++) { const t = k * dt, d = start + v * t + (a * t * t) / 2; c.s = ((d % L) + L) % L; c.vel.x = v + a * t; c.throttle = (d % 100) / 100; c.gear = 3; r.push(t, c); } return out;
}
/** Time at which distance d is reached. */
const when = (d: number, v: number, a: number, start = -5) => { const x = d - start; return a === 0 ? x / v : (-v + Math.sqrt(v * v + 2 * a * x)) / a; };

describe('lap recorder', () => {
  it('samples are taken at the exact distance, at any step size', () => {
    for (const dt of [1 / 500, 1 / 60, 0.07]) { const [l] = known(30, 0.8, dt), t0 = when(0, 30, 0.8); expect(l.n).toBe(telemetrySamples(L)); let e = 0, ev = 0; for (let k = 0; k < l.n; k++) { const t = when(k * TELEMETRY_DS, 30, 0.8); e = Math.max(e, Math.abs(l.channels.time[k] - (t - t0))); ev = Math.max(ev, Math.abs(l.channels.speed[k] - (30 + 0.8 * t))); }
      // linear interpolation inside one step: a dt² / 8 metres at most
      expect(e).toBeLessThan((2 * 0.8 * dt * dt) / 8 / 30 + 2e-5); expect(ev).toBeLessThan(1e-3); expect(l.record.time).toBeCloseTo(when(L, 30, 0.8) - t0, 4); expect(l.channels.gear.every(g => g === 3)).toBe(true); }
  });
  it('steps longer than the sample distance fill every sample', () => { const [l] = known(200, 0, 0.09); for (let k = 0; k < l.n; k++) expect(l.channels.time[k]).toBeCloseTo((k * TELEMETRY_DS) / 200, 4); });
  it('laps follow each other without a gap', () => { const a = known(40, 0, 1 / 100, 4); for (const l of a) { expect(l.record.time).toBeCloseTo(L / 40, 4); expect(l.channels.time[0]).toBe(0); expect(l.channels.time[l.n - 1]).toBeCloseTo(((l.n - 1) * 5) / 40, 4); } });
  it('a race lap counts from the green light', () => { let got = null as LapTelemetry | null; const r = new LapRecorder(L, x => (got = makeLapTelemetry(x, rec(x.time)))), c = makeCarState(); r.start(3); for (let t = 0; !got; t += 0.01) { const d = -20 + Math.max(0, t - 3) * 20; c.s = (d + L) % L; r.push(t, c); } expect(got!.record.time).toBeCloseTo((L + 20) / 20, 3); expect(got!.channels.time[0]).toBeCloseTo(1, 3); });
  it('spinning backwards leaves earlier samples alone; a jump spoils the lap; a lap begun half way is not reported', () => {
    const out: LapTelemetry[] = [], r = new LapRecorder(L, x => out.push(makeLapTelemetry(x, rec(x.time)))), c = makeCarState(); let t = 0, d = -5; const go = (v: number, to: number) => { while (v > 0 ? d < to : d > to) { d += v * 0.01; t += 0.01; c.s = ((d % L) + L) % L; r.push(t, c); } };
    go(20, 400); const at = t; go(-10, 380); go(20, L + 10); expect(out.length).toBe(1); const T = out[0].channels.time; for (let k = 1; k < T.length; k++) expect(T[k]).toBeGreaterThan(T[k - 1]); expect(T[79]).toBeLessThan(at); expect(T[82] - T[79]).toBeGreaterThan(3);
    go(20, L + 100); d += 60; go(20, 2 * L + 5); expect(out.length).toBe(1); go(20, 3 * L + 5); expect(out.length).toBe(2); const h = new LapRecorder(L, () => { throw new Error('partial lap'); }); for (let s = 300; s < L + 20; s++) { c.s = s % L; h.push(s / 30, c); }
  });
  it('a session keeps the best lap and stays bounded', () => { let k = 0; const times = [30, 25, 28, 40, 41, 42, 43], s = new SessionTelemetry(L, 2, [0], (_, raw) => rec(times[k++ % 7], { id: String(k) }), () => 3), c = makeCarState(); for (let t = 0; k < 7; t += 0.05) { c.s = (t * 40) % L; s.push(t, 0, c); s.push(t, 1, c); } expect(s.of(0).length).toBe(3); expect(bestLap(s.of(0))!.record.time).toBe(25); expect(s.of(1).length).toBe(0); expect(s.of(0).at(-1)!.record.time).toBe(43); });
});
describe('comparing laps', () => {
  it('delta is exact on known laps', () => { const [a] = known(40, 0, 1 / 500), [b] = known(41, 0, 1 / 500), d = deltaTime(a, b); for (let k = 0; k < a.n; k++) expect(d[k]).toBeCloseTo(k * 5 * (1 / 40 - 1 / 41), 4); expect(channelAt(a, 'time', L, L) - channelAt(b, 'time', L, L)).toBeCloseTo(L / 40 - L / 41, 4); expect(channelAt(a, 'time', 1001.5, L)).toBeCloseTo(1001.5 / 40, 3); });
  const track = new TrackModel(longTrack(), { terrain: false });
  const drive = (pace: number, mu: number, seed: number) => { let out = null as LapTelemetry | null; const d = new FakeDriver(track, { pace, mu, seed }), r = new LapRecorder(track.length, x => (out = makeLapTelemetry(x, rec(x.time, { driver: `P${pace}` })))); while (!out) { d.step(1 / 500); r.push(d.t, d.car); } return out as LapTelemetry; };
  const a = drive(1, 1.5, 1), b = drive(1, 1.7, 2);
  it('corner table adds up to the lap time difference', () => {
    const t = cornerTable(a, track, b); expect(t.length).toBe(track.corners.length); const sum = t.reduce((q, c) => q + c.delta! + c.deltaExit!, 0), tot = t.reduce((q, c) => q + c.time, 0); expect(sum).toBeCloseTo(a.record.time - b.record.time, 2); expect(tot).toBeCloseTo(a.record.time, 2); expect(a.record.time).toBeGreaterThan(b.record.time);
    for (const c of t) { expect(c.minSpeed).toBeLessThanOrEqual(c.entrySpeed + 1e-6); expect(c.minSpeed).toBeLessThanOrEqual(c.exitSpeed + 1e-6); }
    console.log(t.slice(0, 5).map(c => `${c.name} in ${(c.entrySpeed * 3.6).toFixed(0)} min ${(c.minSpeed * 3.6).toFixed(0)} out ${(c.exitSpeed * 3.6).toFixed(0)} brake ${c.brakeBefore?.toFixed(0)} m d ${c.delta!.toFixed(3)} + ${c.deltaExit!.toFixed(3)}`).join('\n'));
  });
  it('finds the braking point to a couple of metres', () => {
    const c0 = track.corners[2], at = c0.s0 - 80, l: LapTelemetry = { ...a, channels: { ...a.channels, brake: new Float32Array(a.n), speed: new Float32Array(a.n).fill(60) } }; for (let k = 0; k < a.n; k++) { const s = k * 5; if (s >= at && s < c0.apex) l.channels.brake[k] = s > at + 30 && s < at + 45 ? 0 : 0.8; if (s >= c0.s0 && s <= c0.s1) l.channels.speed[k] = 30; }
    const r = cornerTable(l, track)[2]; expect(Math.abs(r.brakeAt! - at)).toBeLessThan(6); expect(Math.abs(r.brakeBefore! - 80)).toBeLessThan(6); expect(r.minSpeed).toBe(30); expect(r.delta).toBeNull(); expect(cornerTable({ ...l, channels: { ...l.channels, brake: new Float32Array(a.n) } }, track)[2].brakeAt).toBeNull();
  });
  it('g-g cloud and CSV', () => { const g = gg(a); expect(g.maxLat).toBeGreaterThan(1); expect(g.maxBrake).toBeGreaterThan(0.8); expect(Math.max(...g.edge.map(e => e.g))).toBeGreaterThanOrEqual(g.maxLat); const csv = toCsv({ ...a, record: rec(a.record.time, { driver: '=HYPERLINK("x"),y' }) }), rows = csv.trimEnd().split('\r\n'); expect(rows.length).toBe(a.n + 7); expect(rows[0]).toBe('Driver,"\'=HYPERLINK(""x""),y"'); expect(rows[7].split(',').length).toBe(CHANNELS.length + 1); expect(Number(rows[7 + 40].split(',')[2])).toBeCloseTo(a.channels.speed[40] * 3.6, 0); });
  it('stores and reads back, refusing nonsense', () => { const p = packTelemetry(a); expect(unpackTelemetry(p, a.record)).toEqual(a); for (const bad of [null, 5, {}, { ...p, n: 9 }, { ...p, ds: 1 }, { ...p, data: [] }, { ...p, data: p.data.slice().fill(NaN) }, { ...p, data: p.data.map((v, i) => (i < p.n ? -v : v)) }]) expect(unpackTelemetry(bad, a.record)).toBeNull(); expect(toReference(a).lapTime).toBe(a.record.time); });
});
