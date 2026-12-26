import { describe, expect, it } from 'vitest';
import { DEG, G } from '../src/core/math';
import { Rng } from '../src/core/rng';
import { Surface, type CompoundId, type TyreSpec } from '../src/core/types';
import { SURFACE_PROPS } from '../src/track/model';
import { coldPressureFor, TYRE_PRESETS, clubRoad, gtSlick } from '../src/cars/tyres';
import { atanPos, sinHump } from '../src/physics/tyre-math';
import { hotPressure, makeTyreInput, makeTyreOutput, stepWheelSpin, Tyre, type TyreInput, type TyreOutput } from '../src/physics/tyre';

const DT = 0.002, gt = TYRE_PRESETS.gt.front, i = makeTyreInput(), o = makeTyreOutput();
const set = (over: Partial<TyreInput>) => Object.assign(i, makeTyreInput(), { load: gt.fz0 }, over);
/** Steady forces: holds the input until the carcass has settled. */
function steady(t: Tyre, over: Partial<TyreInput>, n = 300): TyreOutput { set(over); t.settle(); for (let k = 0; k < n; k++) t.step(i, o, DT); return o; }
function sweep(t: Tyre, axis: 'x' | 'y', over: Partial<TyreInput> = {}, max = axis === 'x' ? 1 : 0.7) {
  const R = t.spec.radius, v = 40; let f = 0, at = 0, mz = 0, mzAt = 0, end = 0;
  for (let k = 1; k <= 350; k++) {
    const u = (k / 350) ** 2 * max; // slip ratio or tan(slip angle)
    steady(t, { load: t.spec.fz0, vx: v, vy: axis === 'y' ? v * u : 0, omega: (axis === 'x' ? v * (1 + u) : v) / R, ...over }, 120);
    const F = axis === 'x' ? o.fx : -o.fy; if (F > f) { f = F; at = u; } if (-o.mz > mz) { mz = -o.mz; mzAt = u; } end = F;
  }
  const load = over.load ?? t.spec.fz0; return { mu: f / load, at, mz, mzAt, end: end / load };
}

describe('steady forces', () => {
  it('polynomial trig matches Math', () => {
    for (let x = 0; x < 60; x += 0.013) expect(Math.abs(atanPos(x) - Math.atan(x))).toBeLessThan(3e-8);
    for (let x = 0; x < Math.PI; x += 0.003) expect(Math.abs(sinHump(x) - Math.sin(x))).toBeLessThan(2e-8);
  });
  const bands: Record<keyof typeof TYRE_PRESETS, { mu: [number, number]; sa: [number, number] }> = {
    club: { mu: [1.0, 1.1], sa: [8, 11] }, sport: { mu: [1.15, 1.2], sa: [7, 9.5] }, gt: { mu: [1.45, 1.55], sa: [5, 7.5] }, proto: { mu: [1.6, 1.7], sa: [5, 7] }, formula: { mu: [1.75, 1.9], sa: [4.5, 6.5] },
  };
  for (const k of Object.keys(bands) as (keyof typeof bands)[]) it(`${k}: peak grip and the slip where it comes`, () => {
    for (const s of [TYRE_PRESETS[k].front, TYRE_PRESETS[k].rear]) {
      const t = new Tyre(s, k === 'club' || k === 'sport' ? 'road' : 'medium', 1), y = sweep(t, 'y'), x = sweep(t, 'x'), a = Math.atan(y.at) / DEG;
      expect(y.mu).toBeGreaterThan(bands[k].mu[0]); expect(y.mu).toBeLessThan(bands[k].mu[1]);
      expect(a).toBeGreaterThan(bands[k].sa[0]); expect(a).toBeLessThan(bands[k].sa[1]);
      expect(x.at).toBeGreaterThan(0.07); expect(x.at).toBeLessThan(0.16);
      expect(x.end / x.mu).toBeGreaterThan(0.7); expect(x.end / x.mu).toBeLessThan(0.9);   // sliding still grips, but less
      expect(y.end / y.mu).toBeGreaterThan(0.75); expect(y.end / y.mu).toBeLessThan(0.97);
      expect(o.muX * 0 + x.mu).toBeCloseTo(s.pDx1, 2);
    }
  });
  it('friction falls with load while force still rises', () => {
    const t = new Tyre(gt, 'medium', 1); let mu = 9, F = 0;
    for (const q of [0.25, 0.5, 1, 1.5, 2, 3]) { const r = sweep(t, 'y', { load: q * gt.fz0 }); expect(r.mu).toBeLessThan(mu); expect(r.mu * q).toBeGreaterThan(F); mu = r.mu; F = r.mu * q; }
  });
  it('signs: sliding right pushes left, spinning faster pushes forward, aligning turns toward the slide, lean pulls to its side', () => {
    const t = new Tyre(gt, 'medium', 1), R = gt.radius;
    let r = steady(t, { vx: 30, vy: 1, omega: 30 / R }); expect(r.fy).toBeLessThan(-1000); expect(r.mz).toBeLessThan(0); expect(r.slipAngle).toBeCloseTo(Math.atan(1 / 30), 3); expect(Math.abs(r.fx)).toBeLessThan(1);
    r = steady(t, { vx: 30, omega: 31 / R }); expect(r.fx).toBeGreaterThan(1000); expect(r.slipRatio).toBeCloseTo(1 / 30, 3);
    r = steady(t, { vx: 30, omega: 29 / R }); expect(r.fx).toBeLessThan(-1000);
    r = steady(t, { vx: 30, omega: 30 / R, camber: 0.05 }); expect(r.fy).toBeGreaterThan(50);
    // Reversing: still opposes the slide, and the trail swaps ends
    r = steady(t, { vx: -10, vy: 0.4, omega: -10 / R }); expect(r.fy).toBeLessThan(-500); expect(r.mz).toBeGreaterThan(0);
    r = steady(t, { vx: -10, omega: -11 / R }); expect(r.fx).toBeLessThan(-1000);
  });
  it('mirrors exactly between left and right', () => {
    const a = new Tyre(gt, 'soft', 1), b = new Tyre(gt, 'soft', -1), p = makeTyreOutput(), rng = new Rng(5);
    a.reset(70, 130); b.reset(70, 130); const j = makeTyreInput();
    for (let k = 0; k < 4000; k++) {
      if (k % 40 === 0) set({ load: rng.range(500, 9000), vx: rng.range(5, 70), vy: rng.range(-8, 8), omega: rng.range(5, 220), camber: rng.range(-0.1, 0.1) });
      Object.assign(j, i); j.vy = -i.vy; j.camber = -i.camber;
      a.step(i, o, DT); b.step(j, p, DT); a.heat(i, o, 20, 30, 1, DT); b.heat(j, p, 20, 30, 1, DT);
      expect(p.fx).toBeCloseTo(o.fx, 6); expect(p.fy).toBeCloseTo(-o.fy, 6); expect(p.mz).toBeCloseTo(-o.mz, 6);
    }
    expect(b.tempOut).toBeCloseTo(a.tempOut, 8); expect(b.wear).toBeCloseTo(a.wear, 12);
  });
  it('aligning moment peaks early and is mostly gone at the limit', () => {
    for (const p of Object.values(TYRE_PRESETS)) {
      const t = new Tyre(p.front, 'medium', 1), r = sweep(t, 'y'); expect(r.mzAt / r.at).toBeGreaterThan(0.2); expect(r.mzAt / r.at).toBeLessThan(0.6);
      steady(t, { load: p.front.fz0, vx: 40, vy: 40 * r.at, omega: 40 / p.front.radius }); expect(-o.mz / r.mz).toBeLessThan(0.4);
      steady(t, { load: p.front.fz0, vx: 40, vy: 40 * r.at * 2, omega: 40 / p.front.radius }); expect(-o.mz / r.mz).toBeLessThan(0.05); expect(o.mz).toBeLessThanOrEqual(0);
    }
  });
  it('leaning into the corner helps a little, leaning out costs', () => {
    const t = new Tyre(gt, 'medium', 1), flat = sweep(t, 'y').mu, into = sweep(t, 'y', { camber: -0.05 }).mu, out = sweep(t, 'y', { camber: 0.05 }).mu; // sliding right, force left, so left lean is into the corner
    expect(into / flat).toBeGreaterThan(1.005); expect(into / flat).toBeLessThan(1.04); expect(out).toBeLessThan(flat); expect(sweep(t, 'y', { camber: -0.16 }).mu).toBeLessThan(into);
  });
  it('gravel and grass: flatter, peak much later', () => {
    const t = new Tyre(gt, 'medium', 1), road = sweep(t, 'y', {}, 1.2);
    for (const s of [Surface.Grass, Surface.Gravel, Surface.Dirt]) { const r = sweep(t, 'y', { surface: s, grip: SURFACE_PROPS[s].grip }, 1.2); expect(r.at).toBeGreaterThan(road.at * 1.5); expect(r.mu).toBeLessThan(road.mu * 0.5); expect(r.end / r.mu).toBeGreaterThan(0.96); }
  });
});

describe('combined slip', () => {
  it('stays inside the friction ellipse and never makes energy, over a dense random sweep', () => {
    const rng = new Rng(11), names: CompoundId[] = ['road', 'soft', 'medium', 'hard', 'wet']; let worst = 0, near = 0;
    for (const p of Object.values(TYRE_PRESETS)) for (const c of names) {
      const t = new Tyre(p.rear, c, 1);
      for (let k = 0; k < 2500; k++) {
        const vx = rng.range(-5, 90), s = Math.floor(rng.range(0, 10)) as TyreInput['surface'];
        steady(t, { load: rng.range(50, 14000), vx, vy: rng.range(-1, 1) ** 3 * 25, omega: (vx + rng.range(-1, 1) ** 3 * 40) / p.rear.radius, wetness: rng.range(0, 1), surface: s, grip: SURFACE_PROPS[s].grip }, 60);
        const e = Math.hypot(o.fx / (o.muX * i.load), o.fy / (o.muY * i.load)); worst = Math.max(worst, e); if (e > 0.95) near++;
        const power = o.fx * (i.omega * p.rear.radius - i.vx) - o.fy * i.vy; expect(power).toBeGreaterThanOrEqual(-1e-6);
        expect(Number.isFinite(o.fx + o.fy + o.mz + o.dFxdOmega)).toBe(true); expect(o.dFxdOmega).toBeGreaterThanOrEqual(0);
      }
    }
    expect(worst).toBeLessThanOrEqual(1 + 1e-6); expect(near).toBeGreaterThan(5000);
  });
  it('braking takes away side force smoothly', () => {
    const t = new Tyre(gt, 'medium', 1), v = 40, vy = v * Math.tan(5 * DEG); let last = Infinity, prev = 0;
    for (let k = 0; k <= 400; k++) { const sr = -k / 400; steady(t, { vx: v, vy, omega: (v * (1 + sr)) / gt.radius }, 100); const fy = -o.fy; expect(fy).toBeLessThanOrEqual(last + 1e-6); if (k) expect(Math.abs(fy - prev)).toBeLessThan(0.03 * gt.fz0); last = prev = fy; }
    // Locked wheel: the force points against the slide
    expect(Math.atan2(-o.fy, -o.fx) / DEG).toBeGreaterThan(4); expect(Math.atan2(-o.fy, -o.fx) / DEG).toBeLessThan(8);
  });
  it('is smooth: small changes of slip give small changes of force', () => {
    const t = new Tyre(gt, 'medium', 1), d = 1e-4; let worst = 0; const rng = new Rng(3);
    for (let k = 0; k < 3000; k++) { const vx = 40, vy = rng.range(-20, 20), w = rng.range(0, 90) / gt.radius; steady(t, { vx, vy, omega: w }, 80); const fx = o.fx, fy = o.fy; steady(t, { vx, vy: vy + d * vx, omega: w }, 80); worst = Math.max(worst, Math.hypot(o.fx - fx, o.fy - fy) / d); }
    expect(worst).toBeLessThan(gt.fz0 * 40); // no steeper anywhere than the cornering stiffness at zero slip
  });
});

describe('transient', () => {
  it('side force builds over about one relaxation length whatever the speed', () => {
    for (const v of [5, 20, 60]) {
      const t = new Tyre(gt, 'medium', 1), dt = 1e-4; steady(t, { vx: v, vy: v * 0.01, omega: v / gt.radius }, 5000); const full = -o.fy; t.settle(); let d = 0; do { t.step(i, o, dt); d += v * dt; } while (-o.fy < 0.632 * full);
      expect(d).toBeGreaterThan(gt.relaxLat * 0.7); expect(d).toBeLessThan(gt.relaxLat * 1.2);
    }
  });

  /** One corner of a car on a slope: free body of mass m, one wheel, gravity pulling along x and y. */
  function corner(s: TyreSpec, opt: { gx: number; gy: number; brake: number; v0?: number; vy0?: number; time: number; inertia?: number; drive?: (t: number) => number; each?: (t: number, vx: number, vy: number, w: number) => void }) {
    const t = new Tyre(s, 'medium', 1), m = s.fz0 / G, I = opt.inertia ?? 1; let vx = opt.v0 ?? 0, vy = opt.vy0 ?? 0, w = vx / s.radius, x = 0, y = 0;
    for (let k = 0; k < opt.time / DT; k++) {
      set({ load: s.fz0, vx, vy, omega: w }); t.step(i, o, DT);
      w = stepWheelSpin(w, opt.drive?.(k * DT) ?? 0, opt.brake + o.rollingResistance, I, s.radius, o, DT);
      vx += DT * (o.fx / m + opt.gx); vy += DT * (o.fy / m + opt.gy); x += vx * DT; y += vy * DT; opt.each?.(k * DT, vx, vy, w);
    }
    return { vx, vy, w, x, y };
  }
  it('a parked car on a 20 % slope holds: no creep, no jitter, in any direction', () => {
    for (const p of Object.values(TYRE_PRESETS)) for (const a of [0, 0.7, 1.57, 2.4, 3.14]) {
      let creep = 0, jitter = 0, lx = 0, ly = 0; const g = G * 0.196;
      const r = corner(p.rear, { gx: -g * Math.cos(a), gy: g * Math.sin(a), brake: 3000, time: 20, each: (t, vx, vy) => { if (t > 5) { creep = Math.max(creep, Math.hypot(vx, vy)); jitter = Math.max(jitter, Math.hypot(vx - lx, vy - ly) / DT); } lx = vx; ly = vy; } });
      expect(creep).toBeLessThan(1e-5); expect(jitter).toBeLessThan(1e-2); expect(Math.hypot(r.x, r.y)).toBeLessThan(0.03); expect(r.w).toBe(0);
    }
  });
  it('comes to rest from a hard stop and stays there', () => {
    const at: number[] = []; const r = corner(gt, { gx: 0, gy: 0, brake: 4000, v0: 15, vy0: 1.5, time: 12, each: (t, vx, vy) => { if (t > 6) at.push(Math.hypot(vx, vy)); } });
    expect(Math.max(...at)).toBeLessThan(1e-4); expect(r.x).toBeGreaterThan(7.5); expect(r.x).toBeLessThan(11);
  });
  it('slides down a slope steeper than its grip', () => { const r = corner(gt, { gx: 0, gy: G * 2, brake: 4000, time: 3 }); expect(r.vy).toBeGreaterThan(5); });
  it('wheel spin stays stable with light wheels, big torque and any speed', () => {
    for (const I of [0.5, 1, 2]) for (const v0 of [0, 0.02, 1, 15, 80]) {
      let flips = 0, last = 0, lw = v0 / gt.radius; // steady small drive torque: the slip must settle without ringing
      const r = corner(gt, { gx: 0, gy: 0, brake: 0, v0, time: 3, inertia: I, drive: () => 300, each: (t, _vx, _vy, w) => { if (t > 1.5) { const a = w - lw; if (a * last < -1e-9) flips++; last = a; } lw = w; } });
      expect(flips).toBeLessThan(3); expect(Math.abs(r.w * gt.radius - r.vx)).toBeLessThan(0.02 * Math.max(1, r.vx));
      const b = corner(gt, { gx: 0, gy: 0, brake: 0, v0, time: 2, inertia: I, drive: () => 5000 }); expect(b.w * gt.radius).toBeGreaterThan(b.vx * 1.2); expect(b.vx - v0).toBeGreaterThan(18); expect(b.vx - v0).toBeLessThan(1.56 * G * 2);
    }
  });
  it('over a whole random drive the tyre only ever takes energy out', () => {
    const rng = new Rng(9), t = new Tyre(gt, 'medium', 1); let E = 0, low = 0;
    for (let k = 0; k < 60000; k++) { if (k % 50 === 0) { const vx = rng.range(-2, 30); set({ vx, vy: rng.range(-3, 3), omega: (vx + rng.range(-4, 4)) / gt.radius, load: 4200 }); } t.step(i, o, DT); E += DT * (o.fx * (i.omega * gt.radius - i.vx) - o.fy * i.vy); low = Math.min(low, E); }
    expect(low).toBeGreaterThan(-300); expect(E).toBeGreaterThan(1e6);
  });
  it('leaves the ground and lands without a spike', () => { const t = new Tyre(gt, 'medium', 1); steady(t, { vx: 40, vy: 3, omega: 118 }); i.load = 0; t.step(i, o, DT); expect(o.fy).toBe(0); expect(o.slip).toBe(0); i.load = 9000; t.step(i, o, DT); expect(Math.abs(o.fy)).toBeLessThan(9000 * 1.6); });
});

/** Repeating 28 s of right and left corners, straights and braking for a LEFT-hand tyre. `use` is slip as a share of the slip at peak. */
function drive(t: Tyre, minutes: number, use: number, V: number, o2: { wet?: number; wear?: number; air?: number; road?: number } = {}) {
  const s = t.spec, H = 0.005, wet = o2.wet ?? 0; t.settle(); set({ load: s.fz0, vx: V, vy: V * 0.3, omega: V / s.radius, wetness: wet });
  const probe = new Tyre(s, t.compound, -1), pk = sweep(probe, 'y', { wetness: wet }).at, pkx = sweep(probe, 'x', { wetness: wet }).at; let sum = 0, n = 0, lo = 1e9, hi = -1e9, T = 0;
  for (; T < minutes * 60 && t.wear < 1; T += H) {
    const p = T % 28; let load = s.fz0, vx = V * 1.4, al = -0.1, ka = 0.2, cam = 0.045;
    if (p < 5) { load *= 1.45; vx = V; al = -1; ka = 0; cam = 0; } else if (p < 11) { /* straight */ } else if (p < 13) { load *= 1.2; ka = -0.85; } else if (p < 18) { load *= 0.55; vx = V; al = 1; ka = 0; cam = 0.09; } else if (p >= 26) { load *= 1.2; ka = -0.85; }
    set({ load, vx, vy: al * use * pk * vx, omega: (vx * (1 + ka * use * pkx)) / s.radius, camber: cam, wetness: wet });
    t.step(i, o, H); t.heat(i, o, o2.air ?? 24, o2.road ?? 34, o2.wear ?? 1, H);
    if (T > minutes * 60 - 28) { const q = (t.tempIn + t.tempMid + t.tempOut) / 3; sum += q; n++; lo = Math.min(lo, q); hi = Math.max(hi, q); }
  }
  return { minutes: T / 60, mean: sum / n, lo, hi };
}
const SPEED = { club: 28, sport: 33, gt: 42, proto: 50, formula: 52 } as const;

describe('heat, pressure, wear', () => {
  for (const k of Object.keys(SPEED) as (keyof typeof SPEED)[]) it(`${k}: a cornering cycle settles near the working window`, () => {
    const s = TYRE_PRESETS[k].front, t = new Tyre(s, k === 'club' || k === 'sport' ? 'road' : 'medium', -1); t.reset(25, coldPressureFor(s));
    const r = drive(t, 14, 0.8, SPEED[k], { wear: 0 }), core = t.tempCore; drive(t, 3, 0.8, SPEED[k], { wear: 0 });
    expect(Math.abs(t.tempCore - core)).toBeLessThan(2);                                   // steady
    expect(Math.abs(r.mean - s.optimalTemp)).toBeLessThan(s.tempWindow); expect(r.hi - r.lo).toBeGreaterThan(8); expect(r.hi - r.lo).toBeLessThan(45);
    expect(Math.abs(t.pressure / s.optimalPressure - 1)).toBeLessThan(0.1);
  });
  it('harder driving is hotter, and hot or cold tyres grip less', () => {
    const temps = [0.4, 0.8, 1.1].map(u => { const t = new Tyre(gt, 'medium', -1); t.reset(60, coldPressureFor(gt)); return drive(t, 10, u, 42, { wear: 0 }).mean; });
    expect(temps[1]).toBeGreaterThan(temps[0] + 8); expect(temps[2]).toBeGreaterThan(temps[1] + 5);
    const mu = (T: number) => { const t = new Tyre(gt, 'medium', 1); t.tempIn = t.tempMid = t.tempOut = t.tempCore = T; return sweep(t, 'y').mu / gt.pDy1; };
    expect(mu(88)).toBeCloseTo(1, 2); expect(mu(88 - 17)).toBeGreaterThan(0.95); expect(mu(88 + 17)).toBeGreaterThan(0.94); expect(mu(25)).toBeGreaterThan(0.7); expect(mu(25)).toBeLessThan(0.88); expect(mu(140)).toBeLessThan(0.88);
  });
  it('camber heats the inside edge, high pressure the middle', () => {
    const t = new Tyre(gt, 'medium', 1), run = (camber: number) => { t.reset(80, coldPressureFor(gt)); set({ vx: 50, vy: 1, omega: 51 / gt.radius, camber }); for (let k = 0; k < 20000; k++) { t.step(i, o, DT); t.heat(i, o, 24, 34, 0, DT); } return t.tempIn - t.tempOut; };
    expect(run(-0.06)).toBeGreaterThan(5); expect(run(0.06)).toBeLessThan(-5);
    const mid = (cold: number) => { t.reset(80, cold); set({ vx: 50, vy: 1, omega: 51 / gt.radius }); for (let k = 0; k < 20000; k++) { t.step(i, o, DT); t.heat(i, o, 24, 34, 0, DT); } return t.tempMid - (t.tempIn + t.tempOut) / 2; };
    expect(mid(190)).toBeGreaterThan(mid(90) + 3);
  });
  it('pressure follows the gas law and costs grip when wrong', () => {
    expect(hotPressure(140, 20)).toBeCloseTo(140, 6); expect(hotPressure(140, 90)).toBeCloseTo(241.325 * (363.15 / 293.15) - 101.325, 3);
    const mu = (f: number) => { const t = new Tyre(gt, 'medium', 1); t.pressure = gt.optimalPressure * f; return sweep(t, 'y').mu; }; expect(mu(0.75)).toBeLessThan(mu(1)); expect(mu(1.25)).toBeLessThan(mu(1)); expect(mu(1.1) / mu(1)).toBeGreaterThan(0.99);
  });
  it('parks and cools to the air without going below it', () => { const t = new Tyre(gt, 'medium', 1); t.reset(100, 130); set({ vx: 0 }); for (let k = 0; k < 72000; k++) { t.step(i, o, 0.1); t.heat(i, o, 20, 20, 1, 0.1); } expect(t.tempCore).toBeGreaterThan(19.9); expect(t.tempCore).toBeLessThan(25); expect(t.wear).toBeLessThan(1e-9); });
  it('heat() gives the same answer at 500 Hz and at 50 Hz', () => {
    const run = (every: number) => { const t = new Tyre(gt, 'medium', -1); t.reset(60, 130); for (let k = 0; k < 30000; k++) { set({ vx: 45, vy: Math.sin(k / 700) * 4, omega: 46 / gt.radius }); t.step(i, o, DT); if (k % every === every - 1) t.heat(i, o, 24, 34, 1, DT * every); } return t; };
    const a = run(1), b = run(10); expect(Math.abs(a.tempMid - b.tempMid)).toBeLessThan(0.5); expect(b.wear / a.wear).toBeCloseTo(1, 1);
  });
  it('race tyres last as long as they should', () => {
    const life = (c: CompoundId) => { const t = new Tyre(gt, c, -1); t.reset(75, coldPressureFor(gt)); return drive(t, 90, 0.8, 42).minutes; }, m = life('medium'), s = life('soft'), h = life('hard');
    expect(m).toBeGreaterThan(22); expect(m).toBeLessThan(36); expect(s / m).toBeGreaterThan(0.38); expect(s / m).toBeLessThan(0.62); expect(h).toBeGreaterThan(m * 1.3);
    const t = new Tyre(gt, 'soft', -1); t.reset(75, coldPressureFor(gt)); drive(t, 2, 1.4, 42); expect(t.wear).toBeLessThan(0.45); // a 2 minute lap of heavy overdriving on softs
    const z = new Tyre(gt, 'medium', 1); set({ vx: 60, omega: 0 }); for (let k = 0; k < 1500; k++) { z.step(i, o, DT); z.heat(i, o, 24, 34, 1, DT); } expect(z.wear).toBeLessThan(0.08); expect(z.wear).toBeGreaterThan(0.005); // 3 s locked at 60 m/s
  });
  it('wear costs little at first and a lot at the end', () => { const mu = (w: number) => { const t = new Tyre(gt, 'medium', 1); t.wear = w; return sweep(t, 'y').mu / gt.pDy1; }; expect(mu(0.5)).toBeGreaterThan(0.96); expect(mu(0.75)).toBeGreaterThan(0.95); expect(mu(1)).toBeLessThan(0.8); expect(mu(1)).toBeGreaterThan(0.65); });
  it('pushing a cold tyre grains it, warmth cleans it', () => { const t = new Tyre(gt, 'medium', -1); t.reset(20, 130); drive(t, 1.5, 1, 30, { air: 2, road: 2 }); const g = t.grain; expect(g).toBeGreaterThan(0.05); t.tempCore = t.tempIn = t.tempMid = t.tempOut = 90; drive(t, 6, 0.9, 45); expect(t.grain).toBeLessThan(g * 0.6); });
});

describe('water', () => {
  const mu = (c: CompoundId, wetness: number, v = 20, s = gt, load = s.fz0) => { const t = new Tyre(s, c, 1); let best = 0; for (let k = 1; k < 60; k++) { steady(t, { load, vx: v, vy: v * k * 0.004, omega: v / s.radius, wetness }, 100); best = Math.max(best, -o.fy / load); } return best; };
  it('slicks win in the dry, wets in the wet, and they cross when damp', () => {
    expect(mu('medium', 0)).toBeGreaterThan(mu('wet', 0) * 1.2); expect(mu('soft', 0)).toBeGreaterThan(mu('medium', 0)); expect(mu('medium', 0)).toBeGreaterThan(mu('hard', 0));
    expect(mu('wet', 0.4)).toBeGreaterThan(mu('wet', 0)); expect(mu('medium', 0.05)).toBeGreaterThan(mu('wet', 0.05)); expect(mu('wet', 0.35)).toBeGreaterThan(mu('soft', 0.35) * 1.1); expect(mu('wet', 0.9)).toBeGreaterThan(mu('soft', 0.9) * 1.4);
    expect(mu('soft', 1)).toBeGreaterThan(mu('hard', 1)); expect(mu('road', 0.8)).toBeGreaterThan(mu('medium', 0.8)); let last = 9; for (let w = 0; w <= 1; w += 0.1) { const m = mu('medium', w); expect(m).toBeLessThan(last); last = m; }
  });
  it('aquaplaning: worse with speed, better with load, pressure and tread', () => {
    expect(mu('medium', 1, 45)).toBeLessThan(mu('medium', 1, 12) * 0.5); expect(mu('wet', 1, 45)).toBeGreaterThan(mu('medium', 1, 45) * 2.5); expect(mu('wet', 0.4, 60)).toBeCloseTo(mu('wet', 0.4, 20), 2);
    const f = (p: number, load: number) => { const t = new Tyre(gt, 'medium', 1); t.pressure = p; steady(t, { load, vx: 28, vy: 3, omega: 28 / gt.radius, wetness: 1 }); return o.muY; }; expect(f(200, 4200)).toBeGreaterThan(f(165, 4200) * 1.03); expect(f(185, 6500) / f(185, 3000)).toBeGreaterThan(1.02);
  });
  it('water cools', () => { const a = new Tyre(gt, 'medium', -1), b = new Tyre(gt, 'medium', -1); for (const t of [a, b]) t.reset(90, 130); drive(a, 4, 0.8, 38, { wear: 0 }); drive(b, 4, 0.8, 38, { wear: 0, wet: 0.7, road: 20 }); expect(b.tempCore).toBeLessThan(a.tempCore - 25); });
});

it('is quick and repeatable', () => {
  const run = () => { const t = new Tyre(gt, 'medium', 1), r = new Rng(2); let h = 0; for (let k = 0; k < 200000; k++) { if (k % 100 === 0) set({ vx: r.range(0, 80), vy: r.range(-5, 5), omega: r.range(0, 240) }); t.step(i, o, DT); h += o.fx * 1e-3 + o.fy * 1e-4; } return h; };
  run(); const t0 = performance.now(), a = run(), us = ((performance.now() - t0) * 1000) / 200000; expect(run()).toBe(a); expect(us).toBeLessThan(3); // the target is 0.6 in a bundle; the test runner wraps every import and the machine is shared
});
it('presets are complete', () => { for (const s of [...Object.values(TYRE_PRESETS).flatMap(p => [p.front, p.rear]), clubRoad({ radius: 0.3, width: 0.18, fz0: 2600 }), gtSlick({ radius: 0.33, width: 0.28, fz0: 4000 }, { wearRate: 2 })]) for (const [k, v] of Object.entries(s)) expect(Number.isFinite(v), k).toBe(true); });
