import { beforeAll, describe, expect, it } from 'vitest';
import { G, loopDelta, mod } from '../src/core/math';
import { Rng } from '../src/core/rng';
import type { RacingLine } from '../src/core/types';
import { BoxQP, CyclicBand } from '../src/ai/banded';
import { buildEnvelope, envAt, pointMassEnvelope } from '../src/ai/ggv';
import { LapSim, PathGrid } from '../src/ai/lapsim';
import { alternativeLines, brakingDistance, brakingPoints, lineBounds, lineHash, nextBraking, nodesFor, overtakingZones, PathEvaluator, pitPath, solveRacingLine, speedProfile, type LineOptions } from '../src/ai/raceline';
import { TrackModel } from '../src/track/model';
import { testOval } from './fixtures';
import { bigCircuit, circle, rounded, testCar, testSetup } from './raceline-fixtures';

const car = testCar(), setup = testSetup(), T = (d: Parameters<typeof lineHash>[0]) => new TrackModel(d, { terrain: false });
const maxStep = (l: RacingLine) => { let m = 0; for (let i = 0; i < l.n; i++) m = Math.max(m, Math.abs(l.curvature[(i + 1) % l.n] - l.curvature[i]) / l.ds); return m; };

describe('lap simulator: known answers', () => {
  it('holds sqrt(mu g R) on a flat circle', () => {
    for (const [R, mu] of [[60, 1.1], [150, 1.5]]) {
      const t = T(circle(R)), P = new PathEvaluator(t, pointMassEnvelope({ mu })), time = P.lapTime(new Float64Array(P.path.n)), v = Math.sqrt(mu * G * R);
      for (const q of P.sim.v) expect(Math.abs(q / v - 1)).toBeLessThan(0.004);
      expect(time).toBeCloseTo((2 * Math.PI * R) / v, 1);
    }
  });
  it('gains the textbook speed from banking: v^2 = g R (mu + tan b) / (1 - mu tan b)', () => {
    const b = Math.tan(12 * Math.PI / 180), t = T(circle(100, -12)), P = new PathEvaluator(t, pointMassEnvelope({ mu: 1 })); P.lapTime(new Float64Array(P.path.n)); // left-hand circle: the right side must be high
    const v = Math.sqrt((G * 100 * (1 + b)) / (1 - b)); expect(P.sim.v[10] / v).toBeGreaterThan(0.99); expect(P.sim.v[10] / v).toBeLessThan(1.01);
  });
  it('adds downforce: v^2 (k - mu c) = mu g', () => { const c = 0.002, t = T(circle(90)), P = new PathEvaluator(t, pointMassEnvelope({ mu: 1.4, downforce: c })); P.lapTime(new Float64Array(P.path.n)); expect(P.sim.v[5] / Math.sqrt((1.4 * G) / (1 / 90 - 1.4 * c))).toBeCloseTo(1, 1.8); });
  it('accelerates and brakes by v^2 = v0^2 + 2 a s on a straight', () => {
    const t = T(rounded('sq', [[0, 0, 30], [600, 0, 30], [600, 600, 30], [0, 600, 30]])), P = new PathEvaluator(t, pointMassEnvelope({ mu: 1.2, accel: 4 })); P.lapTime(new Float64Array(P.path.n)); const { v } = P.sim, ds = P.path.ds; let up = 0, down = 0;
    for (let i = 0; i < v.length; i++) { const j = (i + 1) % v.length; if (Math.abs(P.path.k[i]) + Math.abs(P.path.k[j]) > 1.2e-3) continue; const a = (v[j] ** 2 - v[i] ** 2) / (2 * P.path.l[i]); if (a > 3.98 && a < 4.001) up++; else if (Math.abs(a + 1.2 * G) < 0.08) down++; } // the spline road ripples a little before its corners, and turning costs braking
    expect(up * ds).toBeGreaterThan(900); expect(down * ds).toBeGreaterThan(250);
  });
  it('has an exact gradient', () => {
    const t = T(bigCircuit()), n = nodesFor(t), P = new PathGrid(t, n), S = new LapSim(P, buildEnvelope(car, setup)), e = Float64Array.from({ length: n }, (_, i) => 2 * Math.sin(i * 0.05)), g = new Float64Array(n), J = new Float64Array(3 * n); P.set(e); S.run(); S.gradient(g, J); let bad = 0, all = 0;
    for (let c = 20; c < n; c += 71) { const f = (q: number) => { const a = e.slice(); for (let r = -8; r <= 8; r++) a[mod(c + r, n)] += q * Math.exp((-r * r) / 12); P.set(a); return S.run(); }; let an = 0; for (let r = -8; r <= 8; r++) an += g[mod(c + r, n)] * Math.exp((-r * r) / 12); const fd = (f(1e-4) - f(-1e-4)) / 2e-4; all++; if (Math.abs(fd - an) > 0.02 * Math.abs(fd) + 2e-5) bad++; }
    expect(all).toBeGreaterThan(20); expect(bad).toBeLessThanOrEqual(1); // a sample may sit right on a switch between limits
  });
});

describe('banded solver', () => {
  const n = 60, p = 3, r = new Rng(5), H = new CyclicBand(n, p); for (let i = 0; i < n; i++) { H.addRow(i, [r.next() - 0.5, r.next() - 0.5, r.next() - 0.5, r.next() - 0.5], 4, 3); H.a[i * 4] += 0.05; }
  const g = Float64Array.from({ length: n }, () => r.next() - 0.5);
  it('solves a cyclic system', () => { H.factor(); const x = g.slice(), y = new Float64Array(n); H.solve(x); H.mul(x, y); for (let i = 0; i < n; i++) expect(y[i]).toBeCloseTo(g[i], 9); });
  it('meets the optimality conditions of a box-constrained problem', () => {
    const lo = new Float64Array(n).fill(-0.4), hi = new Float64Array(n).fill(0.3), x = new Float64Array(n), y = new Float64Array(n); new BoxQP(n).solve(H, g, lo, hi, x, 1e-10); H.mul(x, y); let at = 0;
    for (let i = 0; i < n; i++) { const q = y[i] + g[i]; expect(x[i]).toBeGreaterThanOrEqual(-0.4); expect(x[i]).toBeLessThanOrEqual(0.3); if (x[i] < -0.4 + 1e-5) { at++; expect(q).toBeGreaterThan(-1e-5); } else if (x[i] > 0.3 - 1e-5) { at++; expect(q).toBeLessThan(1e-5); } else expect(Math.abs(q)).toBeLessThan(1e-4); }
    expect(at).toBeGreaterThan(5);
  });
});

describe('line optimiser', () => {
  const square = T(rounded('sq', [[0, 0, 40], [700, 0, 40], [700, 700, 40], [0, 700, 40]], 6, { autoKerbs: false }));
  it('opens a 90 degree corner to the radius geometry allows', () => {
    // A car that cannot accelerate drives at one speed, so the best line has the largest possible smallest radius: R = r + h (1 + c) / (1 - c), c = cos 45
    const h = 6 - car.body.width / 2 - 0.25, c = Math.SQRT1_2, R = 40 + (h * (1 + c)) / (1 - c), l = solveRacingLine(square, car, setup, { envelope: pointMassEnvelope({ mu: 1.2, accel: 0.02 }) });
    const got = 1 / Math.max(...l.curvature.map(Math.abs)); expect(got).toBeGreaterThan(0.93 * R); expect(got).toBeLessThan(1.02 * R);
  });
  it('takes a late apex when the car brakes harder than it accelerates, and a symmetric one when both are equal', () => {
    // Late apex = the slowest, tightest part comes before the point where the line is closest to the inside
    const gap = (accel: number) => { const l = solveRacingLine(square, car, setup, { envelope: pointMassEnvelope({ mu: 1.2, accel }) }); return square.corners.map(k => { let a = 0, b = 0, close = -1e9, slow = 1e9; for (let i = -14; i <= 14; i++) { const q = mod(Math.round(k.apex / l.ds) + i, l.n), x = -k.dir * l.lat[q]; if (x > close + 1e-3) { close = x; a = i; } if (l.speed[q] < slow) { slow = l.speed[q]; b = i; } } return (a - b) * l.ds; }); };
    for (const q of gap(5)) expect(q).toBeGreaterThan(5); for (const q of gap(1.2 * G)) expect(Math.abs(q)).toBeLessThan(3.6);
  });

  describe('on a 5 km circuit', () => {
    const t = T(bigCircuit()), env = buildEnvelope(car, setup), history: NonNullable<LineOptions['history']> = []; let line: RacingLine, ms = 0;
    beforeAll(() => { solveRacingLine(square, car, setup); const cpu = (process as unknown as { threadCpuUsage(): { user: number; system: number } }).threadCpuUsage, a = cpu.call(process); line = solveRacingLine(t, car, setup, { history }); const u = cpu.call(process); ms = (u.user + u.system - a.user - a.system) / 1000; });
    const time = (lat: ArrayLike<number>) => new PathEvaluator(t, env, lat.length).lapTime(lat);
    it('stays within the limits', () => { const b = lineBounds(t, line.n, car.body.width); for (let i = 0; i < line.n; i++) { expect(line.lat[i]).toBeGreaterThan(b.lo[i] - 1e-4); expect(line.lat[i]).toBeLessThan(b.hi[i] + 1e-4); } });
    it('beats the centreline and the minimum curvature line', () => { const mc = solveRacingLine(t, car, setup, { goal: 'curvature' }); expect(mc.lapTime).toBeLessThan(0.93 * time(new Float64Array(line.n))); expect(line.lapTime).toBeLessThan(mc.lapTime - 1); });
    it('only ever gets faster while it works', () => { for (const st of ['coarse', 'fine']) { const h = history.filter(q => q.stage === st); expect(h.length).toBeGreaterThan(6); for (let i = 1; i < h.length; i++) expect(h[i].lapTime).toBeLessThanOrEqual(h[i - 1].lapTime + 1e-9); expect(h[h.length - 2].lapTime - h[h.length - 1].lapTime).toBeLessThan(0.01); } });
    it('cannot be improved by nudging it anywhere', () => {
      const b = lineBounds(t, line.n, car.body.width), E = new PathEvaluator(t, env, line.n), T0 = E.lapTime(line.lat); let best = 0;
      for (const w of [6, 14, 30]) for (let c = 0; c < line.n; c += w) for (const a of [-0.3, 0.3]) { const e = Float64Array.from(line.lat); for (let r = -3 * w; r <= 3 * w; r++) { const i = mod(c + r, line.n); e[i] = Math.min(b.hi[i], Math.max(b.lo[i], e[i] + a * Math.exp((-r * r) / (w * w)))); } best = Math.max(best, T0 - E.lapTime(e)); }
      expect(best).toBeLessThan(0.02);
    });
    it('has smooth curvature', () => { expect(maxStep(line)).toBeLessThan(0.012); });
    it('is deterministic', () => { const again = solveRacingLine(t, car, setup); expect(again.lapTime).toBe(line.lapTime); expect(again.lat).toEqual(line.lat); });
    it('takes under 4 s of processor time', () => { expect(ms).toBeLessThan(4000); });
    it('speed profile reproduces the solver and follows conditions', () => {
      const q = { ...line, speed: new Float32Array(line.n), curvature: new Float32Array(line.n), lapTime: 0 }; speedProfile(t, car, setup, q); expect(q.lapTime).toBeCloseTo(line.lapTime, 3);
      speedProfile(t, car, setup, q, { fuel: 80 }); const heavy = q.lapTime; speedProfile(t, car, setup, q, { wetness: 0.4 }); const wet = q.lapTime; speedProfile(t, car, setup, q, { grip: 0.9 }); const low = q.lapTime;
      expect(heavy).toBeGreaterThan(line.lapTime + 0.3); expect(heavy).toBeLessThan(line.lapTime + 5); expect(low).toBeGreaterThan(line.lapTime + 2); expect(wet).toBeGreaterThan(low);
    });
    it('finds braking points that match the speeds', () => {
      const p = brakingPoints(line); expect(p.length).toBeGreaterThan(6); for (const q of p) { expect(q.vIn - q.vMin).toBeGreaterThanOrEqual(3); expect(line.speed[Math.round(q.s / line.ds) % line.n]).toBeCloseTo(q.vIn, 3); }
      const n = nextBraking(p, p[2].s - 50, t.length)!; expect(n.distance).toBeLessThanOrEqual(50.001); const inside = nextBraking(p, p[2].s + 5, t.length)!; expect(inside.point).toBe(p[2]); expect(inside.distance).toBeCloseTo(-5, 6);
      const d = brakingDistance(env, 60, 20), a = envAt(env, env.brake, 40, G); expect(d).toBeGreaterThan((0.8 * (3600 - 400)) / (2 * a)); expect(d).toBeLessThan((1.2 * (3600 - 400)) / (2 * a));
    });
    it('offers an inside and an outside line for racing', () => {
      const z = overtakingZones(t, line), alt = alternativeLines(t, car, setup, line), b = lineBounds(t, line.n, car.body.width); expect(z.length).toBeGreaterThan(4); let apart = 0;
      const share = (l: RacingLine, s: number, dir: number) => { const i = mod(Math.round(s / l.ds), l.n), q = (l.lat[i] - b.lo[i]) / (b.hi[i] - b.lo[i]); return dir > 0 ? q : 1 - q; }; // 0 = inside edge
      for (const q of z) { const s = q.sBrake + 0.75 * (q.sApex - q.sBrake), a = share(alt.defend, s, q.dir), c = share(alt.attack, s, q.dir); expect(a).toBeLessThan(0.62); if (c - a > 0.25) apart++; }
      expect(apart / z.length).toBeGreaterThan(0.7);
      for (const l of [alt.defend, alt.attack]) { expect(l.n).toBe(line.n); expect(l.lapTime).toBeGreaterThan(line.lapTime); expect(l.lapTime).toBeLessThan(line.lapTime * 1.08); expect(maxStep(l)).toBeLessThan(0.02); }
    });
    it('can be stopped from the progress callback', () => { let n = 0, last = 0; expect(() => solveRacingLine(t, car, setup, { onProgress: p => { expect(p).toBeGreaterThanOrEqual(last); last = p; if (++n > 5) throw new Error('stop'); } })).toThrow('stop'); });
  });
});

describe('pit path', () => {
  const t = T(testOval()), line = solveRacingLine(t, car, setup), p = pitPath(t, line, { spec: car, setup, box: 3 })!, at = (s: number) => mod(Math.round(s / line.ds), line.n);
  it('follows the lane, keeps to the limit and stops at the box', () => {
    const pit = t.pit!; for (let s = pit.sLaneStart + 5; s < pit.sLaneEnd - 5; s += 4) { expect(p.line.speed[at(s)]).toBeLessThanOrEqual(pit.speedLimit + 1e-3); if (Math.abs(loopDelta(p.box!.s, s, t.length)) > 20) expect(p.line.lat[at(s)]).toBeCloseTo(t.pitOffset(at(s) * line.ds)!, 1); }
    expect(p.line.speed[at(p.box!.s)]).toBeLessThan(2); expect(Math.abs(p.line.lat[at(p.box!.s)] - p.box!.lat)).toBeLessThan(0.3); expect(p.line.lapTime).toBeGreaterThan(line.lapTime + 5);
  });
  it('meets the racing line again', () => { for (let s = p.sJoin + 5; mod(p.sLeave - s, t.length) > 10; s += 10) expect(p.line.lat[at(s)]).toBeCloseTo(line.lat[at(s)], 5); expect(maxStep(p.line)).toBeLessThan(0.03); });
  it('is null without a pit lane', () => expect(pitPath(T(testOval({ pit: undefined })))).toBeNull());
});

it('fingerprint changes with the road, not with the scenery', () => { const a = testOval(), h = lineHash(a), b = testOval(); b.points[3].x += 0.5; expect(lineHash(b)).not.toBe(h); expect(lineHash({ ...a, name: 'x', theme: 'city' })).toBe(h); });
