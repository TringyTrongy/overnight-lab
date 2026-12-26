// Tyre: Magic Formula forces with similarity-based combined slip, deflection-state transients that work at standstill,
// three-zone heat, pressure, wear and water. Equations and tuning notes: docs/physics-tyre.md
import { clamp, clamp01 } from '../core/math';
import type { CarSpec, CompoundId, SurfaceId, TyreSpec } from '../core/types';
import { atanPos, sinHump } from './tyre-math';
import { COMPOUNDS, LOOSE, WET_EXTRA, type CompoundProps } from './tyre-compounds';

export interface TyreInput {
  load: number;        // N, vertical
  vx: number;          // m/s, hub velocity along the wheel plane (forward), in the contact plane
  vy: number;          // m/s, hub velocity to the wheel's right, in the contact plane
  omega: number;       // rad/s
  camber: number;      // rad relative to the ground, positive = top leans to the car's RIGHT (so fy from camber is positive to the right)
  grip: number;        // surface multiplier from GroundSample.grip
  wetness: number;     // 0..1
  surface: SurfaceId;
}
export interface TyreOutput {
  fx: number; fy: number; mz: number;   // N, N, N m about up (positive turns the wheel LEFT). fx forward, fy to the right
  slipRatio: number; slipAngle: number; slip: number; slideSpeed: number;
  rollingResistance: number;            // N m, magnitude, always opposes rolling
  /** N per rad/s, >= 0: how much fx rises within this step if the wheel spins faster. For implicit spin updates, see stepWheelSpin. */
  dFxdOmega: number;
  /** Peak friction coefficients right now (load, heat, pressure, wear, water and surface included). */
  muX: number; muY: number;
}
export const makeTyreOutput = (): TyreOutput => ({ fx: 0, fy: 0, mz: 0, slipRatio: 0, slipAngle: 0, slip: 0, slideSpeed: 0, rollingResistance: 0, dFxdOmega: 0, muX: 0, muY: 0 });
export const makeTyreInput = (): TyreInput => ({ load: 0, vx: 0, vy: 0, omega: 0, camber: 0, grip: 1, wetness: 0, surface: 0 });

/**
 * One implicit step of wheel spin. `resist` is every torque that only opposes rotation (brake + rolling resistance + bearing), N m >= 0:
 * it can stop and hold the wheel but never turn it. Returns the new omega. Stable for any inertia.
 */
export function stepWheelSpin(omega: number, drive: number, resist: number, inertia: number, radius: number, o: TyreOutput, dt: number): number {
  const I = inertia + dt * radius * o.dFxdOmega, w = omega + (dt * (drive - radius * o.fx)) / I, d = (dt * resist) / I;
  return w > d ? w - d : w < -d ? w + d : 0;
}

/** Peak position of sin(C atan(x - E (x - atan x))) in x. */
function peakX(C: number, E: number): number {
  const target = Math.tan(Math.PI / (2 * C)); let lo = 0, hi = 1000;
  for (let k = 0; k < 60; k++) { const x = (lo + hi) / 2; if (x * (1 - E) + E * Math.atan(x) < target) lo = x; else hi = x; }
  return (lo + hi) / 2;
}
/** Cornering stiffness per newton of load, 1/rad, at `load` on one tyre. */
const stiffness = (s: TyreSpec, load: number): number => { const x = load / s.fz0 / s.pKy2; return (2 * s.pKy1) / (s.pKy2 * (1 + x * x)); };
/** Extra steering a car needs per unit of lateral acceleration in normal cornering, rad s^2/m, at low speed: axle stiffness, and what load transfer and body roll add (fitted to runs of tools/feel-turn.mjs). */
export function understeerGradient(spec: CarSpec): number {
  const g = 9.81, f = spec.tyres.front, r = spec.tyres.rear; return 1 / (g * stiffness(f, 0.5 * g * spec.mass * spec.frontWeight)) - 1 / (g * stiffness(r, 0.5 * g * spec.mass * (1 - spec.frontWeight))) + 0.048 / (f.pKy1 + r.pKy1);
}
/** Slip angle, rad, where a new tyre at its nominal load, best temperature and pressure grips most. */
export function peakSlipAngle(s: TyreSpec): number { const x = 1 / s.pKy2; return Math.atan((peakX(s.pCy, s.pEy) * s.pCy * s.pDy1 * s.pKy2 * (1 + x * x)) / (2 * s.pKy1)); }
const LOOSE_C = 1.12, LOOSE_E = 0, LOOSE_X = peakX(LOOSE_C, LOOSE_E), LOOSE_SLIP = 1.9;
const COLD_REF = 293.15, ATM = 101.325;
const CAMBER_OPT = 0.055;                 // rad of lean into the corner that gives the most grip
const TAU_X = 0.004, TAU_Y = 0.025;       // s, low-speed carcass damping = stiffness * TAU
/** Metres of sliding at full nominal force that finish a reference medium tyre in its window. */
export const WEAR_DISTANCE = 2800;

/** Hot gauge pressure (kPa) of a tyre filled to `cold` kPa at 20 °C. */
export const hotPressure = (cold: number, temp: number) => ((cold + ATM) * (temp + 273.15)) / COLD_REF - ATM;
/** Cold gauge pressure that reaches `hot` kPa at `temp` °C. */
export const coldPressure = (hot: number, temp: number) => ((hot + ATM) * COLD_REF) / (temp + 273.15) - ATM;

export class Tyre {
  readonly spec: TyreSpec; readonly compound: CompoundId; readonly side: -1 | 1;
  tempIn: number; tempMid: number; tempOut: number; tempCore: number; pressure: number; wear = 0;
  /** 0..1 torn surface from pushing a cold tyre. Cleans up once warm. */
  grain = 0;
  /** Contact share of each zone, sums to 1. */
  wIn = 1 / 3; wMid = 1 / 3; wOut = 1 / 3;
  /** Carcass deflection at the contact patch relative to the rim, m. The memory of the transient model. */
  ux = 0; uy = 0;
  private readonly cp: CompoundProps; private cold: number; private lat = 0; // fy / load of the last step
  private readonly tOpt: number; private readonly tWin: number;
  private readonly xx: number; private readonly xy: number; private readonly ky0: number;

  constructor(spec: TyreSpec, compound: CompoundId, side: -1 | 1) {
    this.spec = spec; this.compound = compound; this.side = side; this.cp = COMPOUNDS[compound];
    this.tOpt = spec.optimalTemp + this.cp.tempShift; this.tWin = spec.tempWindow * this.cp.window;
    this.xx = peakX(spec.pCx, spec.pEx); this.xy = peakX(spec.pCy, spec.pEy);
    this.ky0 = this.kyPerLoad(1);
    // A new tyre starts at its best temperature and pressure until reset() says otherwise
    this.tempIn = this.tempMid = this.tempOut = this.tempCore = this.tOpt; this.pressure = spec.optimalPressure; this.cold = coldPressure(spec.optimalPressure, this.tOpt);
  }
  /** Temperature this compound works best at, °C. */
  get optimalTemp(): number { return this.tOpt; }
  get tempWindow(): number { return this.tWin; }

  /** Fits a fresh tyre at `temp` °C, inflated to `pressureCold` kPa at 20 °C. `pressure` shows the hot value straight away. */
  reset(temp: number, pressureCold: number): void {
    this.tempIn = this.tempMid = this.tempOut = this.tempCore = temp; this.cold = pressureCold; this.pressure = hotPressure(pressureCold, temp);
    this.wear = 0; this.grain = 0; this.settle();
  }
  /** Forgets the carcass deflection. Call after teleporting the car. */
  settle(): void { this.ux = 0; this.uy = 0; this.lat = 0; this.wIn = this.wMid = this.wOut = 1 / 3; }

  /** Cornering stiffness per newton of load at q = load / fz0, no camber. Same as MF's pKy1 fz0 sin(2 atan(q / pKy2)) / load. */
  private kyPerLoad(q: number): number { const s = this.spec, x = q / s.pKy2; return (2 * s.pKy1) / (s.pKy2 * (1 + x * x)); }
  /** Grip against temperature: 1 at the optimum, 0.97 at the edge of the window, 0.6 at worst. */
  private tempGrip(surface: number): number {
    const x = (0.65 * surface + 0.35 * this.tempCore - this.tOpt) / this.tWin;
    return 0.6 + 0.4 / (1 + (x > 0 ? 0.11 : 0.081) * x * x);
  }
  /** Splits the contact over the zones: camber and side force move it sideways, pressure moves it to or from the middle. */
  private zones(camber: number, fyPerLoad: number): void {
    const mid = clamp(0.36 + 0.35 * (this.pressure / this.spec.optimalPressure - 1), 0.12, 0.65), h = (1 - mid) / 2;
    const shift = clamp(this.side * (2.0 * camber - 0.07 * fyPerLoad), -0.92 * h, 0.92 * h);
    this.wMid = mid; this.wOut = h + shift; this.wIn = h - shift;
  }
  /** Everything that scales peak grip apart from surface.grip and load. */
  private condition(): number {
    const dp = this.pressure / this.spec.optimalPressure - 1, pg = Math.max(0.8, 1 - 0.6 * dp * dp);
    const w = this.wear, c = w > 0.78 ? (w - 0.78) / 0.22 : 0;
    const th = this.wIn * this.tempGrip(this.tempIn) + this.wMid * this.tempGrip(this.tempMid) + this.wOut * this.tempGrip(this.tempOut);
    return this.cp.mu * th * pg * (1 - 0.05 * w - 0.2 * c * c) * (1 - 0.045 * this.grain);
  }
  /** Fraction of the contact patch still touching the road through standing water. */
  private touching(wetness: number, speed: number, q: number): number {
    if (wetness <= 0.45) return 1;
    // Classic hydroplaning speed V = 1.76 sqrt(p[kPa]) m/s for a bald tyre, raised by tread and load
    const d = (wetness - 0.45) / 0.55, depth = d * d * (2 - d), tread = 1 + (this.cp.tread - 1) * (1 - 0.7 * this.wear);
    const r = speed / (1.76 * Math.sqrt(Math.max(30, this.pressure)) * tread * Math.sqrt(Math.sqrt(Math.max(0.05, q)))), r4 = r * r * r * r;
    return 1 - (0.85 * depth * r4) / (1 + r4);
  }

  /** Forces of one contact patch. Writes to `o`, advances the carcass deflection by dt. */
  step(i: TyreInput, o: TyreOutput, dt: number): void {
    const sp = this.spec, cp = this.cp, R = sp.radius, Fz = i.load, vx = i.vx, vy = i.vy, av = Math.abs(vx), cam = i.camber;
    const vsx = i.omega * R - vx, slide = Math.sqrt(vsx * vsx + vy * vy); // drive slip velocity (forward positive), sliding speed
    o.slideSpeed = slide;
    if (!(Fz > 1)) {
      this.ux *= 0.9; this.uy *= 0.9;
      o.fx = o.fy = o.mz = o.slipRatio = o.slipAngle = o.slip = o.rollingResistance = o.dFxdOmega = o.muX = o.muY = 0; return;
    }
    const q = Fz / sp.fz0, dfz = q - 1, loose = LOOSE[i.surface] === 1, wet = clamp01(i.wetness);
    this.zones(cam, this.lat);

    // Peak grip
    let g = i.grip * this.condition() * (1 - WET_EXTRA[i.surface] * wet), touch = 1;
    if (loose) g *= cp.loose;
    else { g *= cp.wetA + wet * (cp.wetB + wet * cp.wetC); if (wet > 0.45) { touch = this.touching(wet, Math.sqrt(vx * vx + vy * vy), q); g *= touch; } }
    if (g < 0.02) g = 0.02;
    const mx0 = Math.max(0.35 * sp.pDx1, sp.pDx1 + sp.pDx2 * dfz), my0 = Math.max(0.35 * sp.pDy1, sp.pDy1 + sp.pDy2 * dfz), muX = mx0 * g, muY = my0 * g;

    // Slip stiffness per newton of load: a cold or over-inflated tyre is stiffer, an aquaplaning one floats
    const st = cp.stiff * clamp(1 - 0.0012 * (this.tempCore - this.tOpt) + 0.25 * (this.pressure / sp.optimalPressure - 1), 0.8, 1.2) * (0.4 + 0.6 * touch);
    const kx = Math.max(0.4 * sp.pKx1, sp.pKx1 + sp.pKx2 * dfz) * st, ky = this.kyPerLoad(q) * Math.max(0.5, 1 - sp.pKy3 * cam * cam) * st;

    // Slip at peak force. The Magic Formula peaks where B * slip = X, and B = K / (C D)
    let Cx = sp.pCx, Ex = sp.pEx, Xx = this.xx, Cy = sp.pCy, Ey = sp.pEy, Xy = this.xy, kp: number, ap: number;
    if (loose) { kp = (LOOSE_SLIP * Xx * Cx * mx0) / kx; ap = (LOOSE_SLIP * Xy * Cy * my0) / ky; Cx = Cy = LOOSE_C; Ex = Ey = LOOSE_E; Xx = Xy = LOOSE_X; }
    else { kp = (Xx * Cx * muX) / kx; ap = (Xy * Cy * muY) / ky; }

    // Carcass deflection: du/dt = slip velocity - |vx| u / sigma, solved implicitly. At speed u / sigma relaxes to the usual slip over
    // sigma metres; at vx = 0 it is a spring, which is what holds a parked car.
    const sx = sp.relaxLong * clamp((kx * q) / sp.pKx1, 0.35, 3), sy = sp.relaxLat * clamp((ky * q) / this.ky0, 0.35, 3);
    const rx = 1 / (1 + (dt * av) / sx), thrust = (sp.pVy * cam) / ky;
    let ux = (this.ux + dt * vsx) * rx, uy = (this.uy + dt * (vy - av * thrust)) / (1 + (dt * av) / sy);
    const fv = 1 / (1 + 0.1 * av * av), fade = fv * fv; // extra carcass damping, gone above about 10 m/s
    let kap = (ux + TAU_X * fade * vsx) / sx, tan = (uy + TAU_Y * fade * vy) / sy;
    let a = kap / kp, b = tan / ap, n = Math.sqrt(a * a + b * b);
    // Once the patch slides, the deflection cannot keep growing. Slow sliding stays at the peak, fast sliding goes down the curve.
    const cap = 1 + slide;
    if (n > cap) { const f = cap / n; ux *= f; uy *= f; kap *= f; tan *= f; a *= f; b *= f; n = cap; }
    this.ux = ux; this.uy = uy;

    // Direction: normalised slip near the peak, true sliding direction far beyond it
    const n2 = n * n, m = (0.5 * n2) / (n2 + 9), wx = 1 + m * (kp / ap - 1), wy = 1 + m * (ap / kp - 1);
    let ex = a * wx, ey = b * wy; const el = Math.sqrt(ex * ex + ey * ey); if (el > 1e-12) { ex /= el; ey /= el; } else { ex = 0; ey = 0; }
    const X = Xx * n, Y = Xy * n;
    const Sx = sinHump(Cx * atanPos(X - Ex * (X - atanPos(X)))), Sy = sinHump(Cy * atanPos(Y - Ey * (Y - atanPos(Y))));
    // Leaning into the corner helps a little, leaning out or too far hurts
    const into = (-b * cam) / Math.sqrt(n2 + 0.1), cg = Math.max(0.7, 1 - sp.pDy3 * (cam * cam - 2 * CAMBER_OPT * into));
    const fx = ex * muX * Fz * Sx, fy = -ey * muY * cg * Fz * Sy;
    o.fx = fx; o.fy = fy; this.lat = fy / Fz;
    // Aligning moment: the side force acts `trail` metres behind the centre, and the trail vanishes as the patch starts to slide
    o.mz = (sp.trail * Math.sqrt(q) * fy * vx) / ((1 + n2 * (2.1 + 5.2 * n2)) * Math.sqrt(vx * vx + vy * vy + 0.25));
    o.slipRatio = kap; o.slipAngle = tan < 0 ? -atanPos(-tan) : atanPos(tan); o.slip = n; o.muX = muX; o.muY = muY;
    o.dFxdOmega = ((Math.abs(kap) > 1e-7 ? fx / kap : (muX * Fz * Xx * Cx) / kp) * R * (dt * rx + TAU_X * fade)) / sx;
    o.rollingResistance = 0.0105 * (1 + av * av * 6e-5) * clamp(1.4 - 0.4 * (this.pressure / sp.optimalPressure), 0.8, 1.4) * Fz * R;
  }

  /** Heat, pressure and wear from the last step's forces. Fine at any rate from 500 Hz down to about 10 Hz (pass the matching dt). */
  heat(i: TyreInput, o: TyreOutput, airTemp: number, trackTemp: number, wearScale: number, dt: number): void {
    const sp = this.spec, R = sp.radius, Fz = Math.max(0, i.load), wet = clamp01(i.wetness), v = Math.sqrt(i.vx * i.vx + i.vy * i.vy), roll = Math.abs(i.omega) * R;
    const P = Math.max(0, o.fx * (i.omega * R - i.vx) - o.fy * i.vy);  // W turned into heat by sliding
    const area = 2 * Math.PI * R * sp.width, gain = sp.heatGain ?? 1, hard = LOOSE[i.surface] === 1 ? 0.35 : 1;
    // Heat capacities: 3 mm of tread that follows the corner, and the carcass behind it. 1.87 MJ/(m^3 K) for rubber
    const cs = area * 0.003 * 1.87e6 / 3, cc = Math.max(4000, sp.mass * 420);
    const wind = 0.45 * v + 0.55 * roll, hAir = (10 + 1.6 * wind) * (1 + 2.5 * wet) * (area / 3);
    const hRoad = Fz > 0 && roll + v > 0.3 ? (0.014 * Fz * (1 + 4 * wet) * hard) * clamp01(0.4 + roll / 40) : 0.002 * Fz;
    const hCore = 95 * area / 3, tw = airTemp * (1 - 0.6 * wet) + trackTemp * 0.6 * wet;
    // The road and the debris carry off about half of the sliding heat. Crowded zones run hotter: friction and flexing grow with
    // local pressure faster than the contact that cools them.
    const q = 0.5 * P * gain * hard, flex = gain * o.rollingResistance * Math.abs(i.omega), core0 = this.tempCore, wi = this.wIn, wm = this.wMid, wo = this.wOut;
    const hot = (q + 0.3 * flex) / (wi * wi + wm * wm + wo * wo), base = hAir * tw + hCore * core0, h0 = hRoad / 6, h1 = hRoad / 2;
    let h = h0 + h1 * wi; const T0 = (cs * this.tempIn + dt * (hot * wi * wi + base + h * trackTemp)) / (cs + dt * (hAir + h + hCore));
    h = h0 + h1 * wm; const T1 = (cs * this.tempMid + dt * (hot * wm * wm + base + h * trackTemp)) / (cs + dt * (hAir + h + hCore));
    h = h0 + h1 * wo; const T2 = (cs * this.tempOut + dt * (hot * wo * wo + base + h * trackTemp)) / (cs + dt * (hAir + h + hCore));
    const toCore = hCore * (T0 + T1 + T2 - 3 * core0); this.tempIn = T0; this.tempMid = T1; this.tempOut = T2;
    // Neighbouring zones share heat
    const mix = clamp01(0.02 * dt), a = (this.tempIn - this.tempMid) * mix, b = (this.tempOut - this.tempMid) * mix; this.tempIn -= a; this.tempOut -= b; this.tempMid += a + b;
    const side = (8 + 0.45 * wind) * (1 + wet) * area;
    this.tempCore = core0 + (dt * (toCore + 0.45 * flex - side * (core0 - airTemp))) / cc;
    this.pressure = hotPressure(this.cold, this.tempCore);

    // Wear: energy, counted as metres of sliding at the tyre's nominal force. Long smoky slides cost less per metre than cornering
    const slideForce = P / (sp.pDy1 * sp.fz0) / (1 + o.slideSpeed / 15), mean = this.wIn * this.tempIn + this.wMid * this.tempMid + this.wOut * this.tempOut;
    const x = (mean - this.tOpt) / this.tWin, heat = x > 1 ? Math.min(2.5, 1 + 0.4 * (x - 1)) : 1 + 0.5 * this.grain;
    const water = 1 + (this.cp.dryWear - 1) * (1 - Math.min(1, wet * 3)) - 0.6 * wet;
    this.wear = Math.min(1, this.wear + (dt * wearScale * sp.wearRate * this.cp.wear * heat * water * slideForce) / WEAR_DISTANCE);
    // Graining: a cold tyre under load tears, a warm one wipes itself clean
    const push = dt * 0.05 * slideForce, coldness = clamp01(-x - 1.2);
    this.grain = clamp01(this.grain + push * wearScale * coldness * (1 - this.grain) - push * (1 - coldness) * this.grain);
  }
}
