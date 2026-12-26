import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { Timing, type TimingSink } from '../src/race/timing';
const L = 3127.37, DT = 0.002, TR = { length: L, sectors: [0, 901.3, 2100.7] };
type Lap = { car: number; lap: number; time: number; valid: boolean; pb: boolean; sb: boolean; at: number };
function rig(n = 1, start: number | number[] = L - 6) {
  const laps: Lap[] = [], sectors: { car: number; k: number; time: number; delta: number | null }[] = []; let missed = 0;
  const sink: TimingSink = { onLap: (car, lap, time, valid, pb, sb, at) => laps.push({ car, lap, time, valid, pb, sb, at }), onSector: (car, k, time, delta) => sectors.push({ car, k, time, delta }), onMissed: () => { missed++; } };
  const t = new Timing(TR, n, sink); t.reset(); const s = Array.from({ length: n }, (_, i) => (Array.isArray(start) ? start[i] : start)); s.forEach((x, i) => t.place(i, x)); let k = 0;
  return { t, laps, sectors, s, missed: () => missed, now: () => k * DT, step(v: number | number[]) { k++; for (let i = 0; i < n; i++) { const u = Array.isArray(v) ? v[i] : v; s[i] = (((s[i] + u * DT) % L) + L) % L; t.step(i, s[i], k * DT, DT, Math.abs(u) * DT); } }, jump(i: number, to: number) { s[i] = to; } };
}
describe('Timing', () => {
  it('measures a lap at constant speed to far under half a millisecond, whatever the speed', () => {
    for (const v of [23.71, 61.337, 93.9]) { const r = rig(); while (r.laps.length < 3) r.step(v); for (const l of r.laps) expect(Math.abs(l.time - L / v)).toBeLessThan(1e-6); expect(r.laps.map(l => l.lap)).toEqual([1, 2, 3]); }
  });
  it('stays exact with changing speed and adds up sectors', () => {
    const r = rig(); let t = 0; while (r.laps.length < 2) { r.step(50 + 20 * Math.sin(t)); t += DT; }
    // reference: integrate the same speed finely and find the crossings
    let x = -6, q = 0; const cross: number[] = []; for (let i = 0; cross.length < 3; i++) { const v = 50 + 20 * Math.sin(i * DT), nx = x + v * DT, goal = cross.length * L; if (nx >= goal) cross.push(q + (goal - x) / v); x = nx; q += DT; }
    expect(Math.abs(r.laps[0].time - (cross[1] - cross[0]))).toBeLessThan(5e-4); expect(Math.abs(r.laps[1].time - (cross[2] - cross[1]))).toBeLessThan(5e-4);
    expect(r.sectors.map(s => s.k)).toEqual([0, 1, 2, 0, 1, 2]); expect(r.sectors[0].time + r.sectors[1].time + r.sectors[2].time).toBeCloseTo(r.laps[0].time, 9); expect(r.sectors[0].delta).toBeNull(); expect(r.sectors[3].delta).not.toBeNull();
  });
  it('gives no false laps when reversing, jittering or spinning over the line', () => {
    const r = rig(), g = new Rng(3); for (let i = 0; i < 40000; i++) r.step(g.range(-30, 30)); for (let i = 0; i < 3000; i++) r.step(i % 2 ? 80 : -80); expect(r.laps).toHaveLength(0);
    r.t.place(0, r.s[0] = L - 1); for (let k = 0; k < 6; k++) { for (let i = 0; i < 500; i++) r.step(20); for (let i = 0; i < 500; i++) r.step(-20); } expect(r.laps).toHaveLength(0);
  });
  it('does not count a lap driven backwards, and a race makes you drive the road again', () => {
    const r = rig(); for (let i = 0; i < 60 / DT; i++) r.step(-70); expect(r.laps).toHaveLength(0); expect(r.t.cars[0].progress).toBeLessThan(-L);
    const p = rig(); p.t.loose = true; for (let i = 0; i < 600; i++) p.step(60); while (p.t.cars[0].progress > -L * 0.45) p.step(-60); const at = p.s[0]; for (let i = 0; i < 3000; i++) p.step(-60); expect(at).toBeGreaterThan(0); while (!p.laps.length) p.step(60); expect(p.laps[0].valid).toBe(false); while (p.laps.length < 2) p.step(60); expect(p.laps[1].valid).toBe(true); expect(p.laps[1].time).toBeCloseTo(L / 60, 6);
  });
  it('throws out a lap that skips a large part of the circuit and forgives a small jump', () => {
    const r = rig(); while (!(r.s[0] > 500 && r.s[0] < 600)) r.step(50); r.jump(0, 1700); while (r.missed() === 0) r.step(50); expect(r.laps).toHaveLength(0); expect(r.t.cars[0].laps).toBe(0); while (!r.laps.length) r.step(50); expect(r.laps[0].lap).toBe(1); expect(r.laps[0].valid).toBe(false); while (r.laps.length < 2) r.step(50); expect(r.laps[1].time).toBeCloseTo(L / 50, 6);
    const q = rig(); while (!(q.s[0] > 500 && q.s[0] < 600)) q.step(50); q.jump(0, 700); while (!q.laps.length) q.step(50); expect(q.t.cars[0].laps).toBe(1);
  });
  it('knows gaps, also around the line, close together and more than a lap apart', () => {
    const r = rig(3, [L - 6, L - 206, L - 206]); for (let i = 0; i < 150 / DT; i++) r.step([50, 50, 30]); expect(r.t.gap(0, 1, r.now())).toBeCloseTo(4, 3);
    const lead = r.t.cars[0].progress, c = r.t.cars[2].progress; expect(lead - c).toBeGreaterThan(L); expect(r.t.gap(0, 2, r.now())).toBeCloseTo((lead - c) / 50, 2);
    const q = rig(2, [L - 6, L - 8]); for (let i = 0; i < 20 / DT; i++) q.step(40); expect(q.t.gap(0, 1, q.now())).toBeCloseTo(0.05, 4); expect(q.t.gap(1, 0, q.now())).toBeNaN();
  });
  it('shows a live delta against the best lap and against an outside lap', () => {
    const r = rig(); while (!r.laps.length) r.step(50); expect(r.t.delta(0, r.now())).toBeCloseTo(0, 3); while (r.t.cars[0].progress < L + 1000) r.step(40); expect(r.t.delta(0, r.now())).toBeCloseTo(1000 / 40 - 1000 / 50, 2);
    const n = 300, ds = L / n; r.t.setReference(0, { ds, n, times: Float32Array.from({ length: n }, (_, i) => (i * ds) / 45), lapTime: L / 45 }); const x = r.t.cars[0].progress - L; expect(r.t.delta(0, r.now())).toBeCloseTo(x / 40 - x / 45, 2); while (r.t.cars[0].progress < 2 * L - 2) r.step(40); expect(r.t.delta(0, r.now())).toBeCloseTo((L - 2) / 40 - (L - 2) / 45 - 1000 * 0, 1);
  });
  it('gives personal and session bests to valid laps only', () => {
    const r = rig(2, [L - 6, L - 6]); const v = [50, 40]; while (r.laps.length < 2) r.step(v); r.t.invalidate(0); while (r.laps.filter(l => l.car === 0).length < 2) r.step([60, 40]); const a = r.laps.filter(l => l.car === 0); expect(a[0]).toMatchObject({ pb: true, sb: true }); expect(a[1]).toMatchObject({ valid: false, pb: false, sb: false }); expect(r.t.sessionBest).toBeCloseTo(L / 50, 6); expect(r.laps.find(l => l.car === 1)).toMatchObject({ pb: true, sb: false });
  });
});
