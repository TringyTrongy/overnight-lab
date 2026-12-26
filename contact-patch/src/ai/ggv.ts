// The performance envelope of a car: how hard it can corner, brake and accelerate at each speed and each "weight".
// Built from the car's own data and the real tyre model, then corrected by factors measured on the real Vehicle (ggv-calibration.ts).
import { clamp, G, lookup } from '../core/math';
import { Surface, type CarSetup, type CarSpec, type TyreSpec } from '../core/types';
import { applySetup } from '../cars/setup';
import { airDensity, groundEffect } from '../physics/aero';
import { Tyre, makeTyreOutput, type TyreInput } from '../physics/tyre';
import { CALIBRATION, type GgvCalibration } from './ggv-calibration';

export interface EnvelopeConditions {
  /** Multiplies tyre grip everywhere (rubber, worn tyres, a driver who keeps something in hand). Default 1. */
  grip?: number;
  /** 0 dry .. 1 standing water. */
  wetness?: number;
  /** kg of fuel on board. Default: setup.fuel. */
  fuel?: number;
  /** °C, for the density of the air. Default 24. */
  airTemp?: number;
  /** Replaces the measured correction. `null` = theory only. */
  calibration?: GgvCalibration | null;
}

/**
 * Limits as accelerations of the car (force / mass, m/s^2), on a grid of speed v and apparent weight n.
 * n is the acceleration that presses the car into the road without downforce: 9.81 on the flat, more in a dip or on banking, less over a crest.
 */
export interface Envelope {
  mass: number;
  /** Speeds above this are never planned. */
  vMax: number;
  nv: number; dv: number; nn: number; n0: number; dn: number;
  lat: Float64Array; brake: Float64Array; drive: Float64Array;   // tyre limits, [iv * nn + in]
  engine: Float64Array;                                           // full-throttle acceleration from the engine, by speed (no drag)
  drag: Float64Array;                                             // aerodynamic drag / mass, by speed
  roll: number;                                                   // rolling drag, fraction of load
  /** Deceleration by cornering at the limit, as a share of the lateral acceleration. */
  scrub: number;
  /** Friction ellipse exponents: (ax/axMax)^e + (ay/ayMax)^e = 1, braking and driving. */
  expBrake: number; expDrive: number;
  /** Share of braking or drive grip left at a share x of lateral grip, tabulated over sqrt(1 - x). Fill with tabulateEllipse(). */
  leftBrake: Float64Array; leftDrive: Float64Array;
}
const NE = 512;
export function tabulateEllipse(e: Envelope): void { for (let i = 0; i <= NE; i++) { const x = 1 - (i / NE) ** 2; e.leftBrake[i] = Math.max(0, 1 - x ** e.expBrake) ** (1 / e.expBrake); e.leftDrive[i] = Math.max(0, 1 - x ** e.expDrive) ** (1 / e.expDrive); } e.leftBrake[NE + 1] = e.leftBrake[NE]; e.leftDrive[NE + 1] = e.leftDrive[NE]; }
/** Reads one of those tables. x in 0..1. */
export function gripLeft(t: Float64Array, x: number): number { const q = Math.sqrt(1 - x) * NE, i = q | 0; return t[i] + (t[i + 1] - t[i]) * (q - i); }

const NV = 28, DV = 4.5, NN = 15, N0 = 1, DN = 2.5;
const blank = (mass: number): Envelope => ({
  mass, vMax: (NV - 1) * DV, nv: NV, dv: DV, nn: NN, n0: N0, dn: DN, lat: new Float64Array(NV * NN), brake: new Float64Array(NV * NN), drive: new Float64Array(NV * NN),
  engine: new Float64Array(NV), drag: new Float64Array(NV), roll: 0, scrub: 0, expBrake: 2, expDrive: 2, leftBrake: new Float64Array(NE + 2), leftDrive: new Float64Array(NE + 2),
});

/** Table lookup in (v, n), bilinear, clamped. */
export function envAt(e: Envelope, t: Float64Array, v: number, n: number): number {
  let a = v / e.dv, b = (n - e.n0) / e.dn; const am = e.nv - 1.000001, bm = e.nn - 1.000001;
  a = a < 0 ? 0 : a > am ? am : a; b = b < 0 ? 0 : b > bm ? bm : b;
  const i = a | 0, j = b | 0, k = i * e.nn + j; a -= i; b -= j;
  return (t[k] * (1 - b) + t[k + 1] * b) * (1 - a) + (t[k + e.nn] * (1 - b) + t[k + e.nn + 1] * b) * a;
}
/** Table lookup in v, linear, clamped. */
export function envV(e: Envelope, t: Float64Array, v: number): number { let a = v / e.dv; const m = e.nv - 1.000001; a = a < 0 ? 0 : a > m ? m : a; const i = a | 0; a -= i; return t[i] * (1 - a) + t[i + 1] * a; }

/** A block on four identical, load-insensitive tyres. For tests and quick estimates. */
export function pointMassEnvelope(o: { mu: number; accel?: number; vMax?: number; downforce?: number /* m/s^2 per (m/s)^2 */; drag?: number }): Envelope {
  const e = blank(1000); e.vMax = Math.min(e.vMax, o.vMax ?? 100);
  for (let i = 0; i < NV; i++) {
    const v = i * DV; e.engine[i] = o.accel ?? 5; e.drag[i] = (o.drag ?? 0) * v * v;
    for (let j = 0; j < NN; j++) { const a = o.mu * (N0 + j * DN + (o.downforce ?? 0) * v * v), k = i * NN + j; e.lat[k] = a; e.brake[k] = a; e.drive[k] = a; }
  }
  tabulateEllipse(e); return e;
}

// ─────────────────────────────── Peak tyre forces, read off the real tyre model
interface PeakTable { fz: Float64Array; outer: Float64Array; inner: Float64Array; brake: Float64Array; drive: Float64Array; alpha: number }
const LOADS = [0.02, 0.15, 0.35, 0.6, 0.85, 1.1, 1.4, 1.8, 2.3, 3, 4, 5.5];
const V_REF = 40;
function peakTable(spec: TyreSpec, setup: CarSetup, camber: number, wetness: number): PeakTable {
  const n = LOADS.length, T: PeakTable = { fz: Float64Array.from(LOADS, q => q * spec.fz0), outer: new Float64Array(n), inner: new Float64Array(n), brake: new Float64Array(n), drive: new Float64Array(n), alpha: 0.1 };
  const tyre = new Tyre(spec, setup.compound, 1), out = makeTyreOutput(), inp: TyreInput = { load: 0, vx: V_REF, vy: 0, omega: 0, camber: 0, grip: 1, wetness, surface: Surface.Asphalt };
  const force = (load: number, cam: number, alpha: number, kappa: number, axis: 0 | 1): number => {
    tyre.settle(); inp.load = load; inp.camber = cam; inp.vy = V_REF * Math.tan(alpha); inp.omega = V_REF * (1 + kappa) / spec.radius;
    let last = 1e9, f = 0; for (let q = 0; q < 60; q++) { tyre.step(inp, out, 0.02); f = axis ? out.fy : out.fx; if (q > 3 && Math.abs(f - last) < 1e-5 * load) break; last = f; }
    return Math.abs(f);
  };
  // Peak of a one-humped curve: coarse scan, then golden section
  const peak = (f: (x: number) => number, hi: number): [number, number] => {
    let bi = 1, bf = -1; const N = 14, x = (i: number) => hi * (i / N) ** 1.4; for (let i = 1; i <= N; i++) { const q = f(x(i)); if (q > bf) { bf = q; bi = i; } }
    let a = x(bi - 1), b = x(Math.min(N, bi + 1)); const g = 0.6180339887; let c = b - g * (b - a), d = a + g * (b - a), fc = f(c), fd = f(d);
    for (let q = 0; q < 9; q++) if (fc > fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = f(d); }
    return fc > fd ? [Math.max(fc, bf), c] : [Math.max(fd, bf), d];
  };
  let aw = 0, as = 0;
  for (let i = 0; i < n; i++) {
    const fz = T.fz[i];
    // Sliding to the right (left-hand corner): the outer wheel is the right one, its top leans left when camber is negative
    const [o, al] = peak(a => force(fz, camber, a, 0, 1), 0.4); T.outer[i] = o; T.inner[i] = peak(a => force(fz, -camber, a, 0, 1), 0.4)[0];
    T.brake[i] = peak(k => force(fz, camber, 0, -k, 0), 0.4)[0]; T.drive[i] = peak(k => force(fz, camber, 0, k, 0), 0.4)[0];
    if (LOADS[i] > 0.5 && LOADS[i] < 2) { aw++; as += al; }
  }
  T.alpha = as / aw; return T;
}
/** Force for a load, proportional below the first entry. */
const pf = (t: PeakTable, y: Float64Array, fz: number) => (fz <= 0 ? 0 : fz < t.fz[0] ? (y[0] * fz) / t.fz[0] : lookup(t.fz, y, fz));

// ─────────────────────────────── From a car and a setup
/** Share of rear side grip a car can use while braking into a corner. A rear axle at its very limit there means a spin, so nobody drives closer than this. */
const REAR_RESERVE = 0.93;

const rollStiffness = (t: number, spring: number, arb: number) => 0.5 * t * t * (spring + arb);

export function buildEnvelope(spec: CarSpec, setup: CarSetup, cond: EnvelopeConditions = {}): Envelope {
  const cal = cond.calibration === undefined ? CALIBRATION[spec.id] ?? null : cond.calibration;
  const m = spec.mass + (cond.fuel ?? setup.fuel), e = blank(m), grip = cond.grip ?? 1, wet = clamp(cond.wetness ?? 0, 0, 1), A = spec.aero, L = spec.wheelbase, h = spec.cgHeight, wf = spec.frontWeight;
  const P = applySetup(spec, setup), rho = airDensity(cond.airTemp ?? 24), cd = P.cd, gear = P.final;
  const F = peakTable(spec.tyres.front, setup, P.camberFront, wet), R = peakTable(spec.tyres.rear, setup, P.camberRear, wet);
  const kf = rollStiffness(spec.trackFront, P.springFront, P.arbFront), kr = rollStiffness(spec.trackRear, P.springRear, P.arbRear), share = kf / (kf + kr);
  const rcF = spec.suspension.front.rollCentre, rcR = spec.suspension.rear.rollCentre, arm = h - (wf * rcF + (1 - wf) * rcR);
  const bias = P.brakeBias, abs = spec.assistsBuiltIn.abs, tmax = P.brakeTorque;
  const rf = spec.tyres.front.radius, rr = spec.tyres.rear.radius, front = spec.drive === 'FWD' ? 1 : spec.drive === 'RWD' ? 0 : spec.frontTorque;

  // Engine: best gear at each speed, spinning parts as extra mass, and the time lost in each shift spread over the gear it ends
  const E = spec.engine, B = spec.gearbox, fd = gear, rd = front > 0.5 ? rf : rr, wheelI = 2 * spec.tyres.front.inertia / (rf * rf) + 2 * spec.tyres.rear.inertia / (rr * rr);
  const inGear = (v: number, g: number, launch: boolean): number => {
    const ratio = B.ratios[g] * fd; let rpm = (v / rd) * ratio * 60 / (2 * Math.PI); if (rpm > E.limiter) return 0; if (launch) rpm = Math.max(rpm, Math.min(E.limiter * 0.5, 4500)); if (rpm < E.idle && !launch) return 0;
    return (lookup(E.rpm, E.torque, rpm) * ratio * B.efficiency / rd) * (m / (m + wheelI + (E.inertia * ratio * ratio) / (rd * rd)));
  };
  const best = (v: number): [number, number] => { let a = 0, bg = 0; for (let g = 0; g < B.ratios.length; g++) { const f = inGear(v, g, g === 0); if (f > a) { a = f; bg = g; } } return [a / m, bg]; };
  const dragA = (v: number) => (0.5 * rho * A.area * cd * v * v) / m;
  { // Full-throttle run to find the time spent in each gear
    const tg = new Float64Array(B.ratios.length); let v = 3; for (let q = 0; q < 6000; q++) { const [a, g] = best(v), net = a - dragA(v) - 0.12; if (net < 0.02) { tg[g] += 30; break; } v += net * 0.02; tg[g] += 0.02; }
    const cut = B.kind === 'direct' ? 0 : B.shiftTime; for (let i = 0; i < NV; i++) { const [a, g] = best(i * DV); e.engine[i] = a * (g > 0 ? 1 - Math.min(0.5, cut / Math.max(tg[g], cut * 2)) : 1); }
  }
  const axleLat = (t: PeakTable, load: number, dF: number) => { let o = load / 2 + dF, i = load / 2 - dF; if (i < 0) { o += i; i = 0; } return pf(t, t.outer, o) + pf(t, t.inner, i); };
  for (let i = 0; i < NV; i++) {
    const v = i * DV, q = 0.5 * rho * A.area * v * v; let dfF = 0, dfR = 0; e.drag[i] = dragA(v);
    for (let r = 0; r < 12; r++) { // downforce presses the car lower, which changes the downforce
      const f = q * P.clFront * (P.clFront > 0 ? groundEffect(A.refRideHeight + P.rideFront - dfF / (2 * P.springFront), A.refRideHeight, A.groundEffect) : 1), b = q * P.clRear * (P.clRear > 0 ? groundEffect(A.refRideHeight + P.rideRear - dfR / (2 * P.springRear), A.refRideHeight, A.groundEffect) : 1); dfF += 0.5 * (f - dfF); dfR += 0.5 * (b - dfR);
    }
    for (let j = 0; j < NN; j++) {
      const n = N0 + j * DN, zf = Math.max(0, m * n * wf + dfF), zr = Math.max(0, m * n * (1 - wf) + dfR), k = i * NN + j;
      // Cornering: the first axle to run out of grip sets the limit
      let lo = 0, hi = 80;
      for (let r = 0; r < 18; r++) {
        const a = (lo + hi) / 2, dF = (m * a * (wf * rcF + arm * share)) / spec.trackFront, dR = (m * a * ((1 - wf) * rcR + arm * (1 - share))) / spec.trackRear;
        if (axleLat(F, zf, dF) * grip >= m * a * wf && axleLat(R, zr, dR) * grip >= m * a * (1 - wf)) lo = a; else hi = a;
      }
      e.lat[k] = lo;
      // Braking and driving with fore-aft weight transfer
      lo = 0; hi = 90;
      for (let r = 0; r < 18; r++) {
        const a = (lo + hi) / 2, d = (m * a * h) / L, tr = Math.min(d, zr), pF = 2 * pf(F, F.brake, (zf + tr) / 2) * grip, pR = 2 * pf(R, R.brake, (zr - tr) / 2) * grip;
        const cap = abs ? Math.min(pF, (bias * tmax) / rf) + Math.min(pR, ((1 - bias) * tmax) / rr) : Math.min(pF / bias, pR / (1 - bias), tmax / rf);
        if (cap >= m * a) lo = a; else hi = a;
      }
      e.brake[k] = lo; lo = 0; hi = 60;
      for (let r = 0; r < 18; r++) {
        const a = (lo + hi) / 2, d = Math.min((m * a * h) / L, zf), pF = 2 * pf(F, F.drive, (zf - d) / 2) * grip, pR = 2 * pf(R, R.drive, (zr + d) / 2) * grip;
        const cap = front <= 0 ? pR : front >= 1 ? pF : Math.min(pF / front, pR / (1 - front));
        if (cap >= m * a) lo = a; else hi = a;
      }
      e.drive[k] = lo;
    }
  }
  e.roll = 0.012; e.scrub = 0.5 * (F.alpha + R.alpha) * 0.8;
  { // How braking and driving share grip with cornering: both axles must hold while weight moves between them. One ellipse exponent each, fitted at half effort.
    const v = 28, n = G , q = 0.5 * rho * A.area * v * v, zf0 = m * n * wf + q * P.clFront, zr0 = m * n * (1 - wf) + q * P.clRear;
    const fit = (ax: number, axMax: number, brake: boolean): number => {
      const d = (m * ax * h) / L * (brake ? 1 : -1), zf = Math.max(1, zf0 + d), zr = Math.max(1, zr0 - d), X = m * ax, xf = brake ? X * bias : X * front, xr = brake ? X * (1 - bias) : X * (1 - front);
      const left = (t: PeakTable, y: Float64Array, z: number, x: number) => { const u = x / (2 * pf(t, y, z / 2) * grip); return u >= 1 ? 0 : Math.sqrt(1 - u * u); }, lf = left(F, brake ? F.brake : F.drive, zf, xf), lr = left(R, brake ? R.brake : R.drive, zr, xr);
      const solve = (f: number, r: number, zf: number, zr: number) => { let lo = 0, hi = 80; for (let k = 0; k < 24; k++) { const a = (lo + hi) / 2, dF = (m * a * (wf * rcF + arm * share)) / spec.trackFront, dR = (m * a * ((1 - wf) * rcR + arm * (1 - share))) / spec.trackRear; if (axleLat(F, zf, dF) * grip * f >= m * a * wf && axleLat(R, zr, dR) * grip * r >= m * a * (1 - wf)) lo = a; else hi = a; } return lo; }; // f, r: grip shares left at the axles
      const y = Math.min(0.98, solve(lf, brake ? lr * REAR_RESERVE : lr, zf, zr) / solve(1, 1, zf0, zr0)), x = ax / axMax; let a = 1, b = 4; for (let k = 0; k < 30; k++) { const e = (a + b) / 2; if (x ** e + y ** e > 1) a = e; else b = e; } return (a + b) / 2;
    };
    const am = envAt(e, e.brake, v, n), dm = envAt(e, e.drive, v, n); e.expBrake = fit(0.5 * am, am, true); e.expDrive = fit(0.5 * dm, dm, false);
  }
  const top = B.ratios[B.ratios.length - 1] * fd; e.vMax = Math.min(e.vMax, (E.limiter * 2 * Math.PI / 60 / top) * rd * 1.02);
  if (cal) applyCalibration(e, cal);
  tabulateEllipse(e); return e;
}

export function applyCalibration(e: Envelope, c: GgvCalibration): void {
  for (let i = 0; i < e.nv; i++) {
    const v = i * e.dv, a = lookup(c.v, c.lat, v), b = lookup(c.v, c.brake, v), d = lookup(c.v, c.drive, v); e.engine[i] *= lookup(c.v, c.engine, v); e.drag[i] *= c.drag;
    for (let j = 0; j < e.nn; j++) { const k = i * e.nn + j; e.lat[k] *= a; e.brake[k] *= b; e.drive[k] *= d; }
  }
  e.scrub = c.scrub;
}
