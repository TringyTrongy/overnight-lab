// Hands and feet: turns a planned path and speed into steering, throttle and brake, by working the tyres.
// Steering picks the front slip angle that gives the side force the car needs, measured from where the front axle is really going,
// so a sliding rear turns the wheel into the slide by itself. The feet ask each axle for no more than it has left after cornering.
import { clamp, clamp01, G } from '../core/math';
import { COMPOUNDS } from '../physics/tyre-compounds';
import { aidLevel } from '../physics/assists';
import type { TyreOutput } from '../physics/tyre';
import type { WheelState } from '../core/types';
import type { Vehicle } from '../physics/vehicle';
import { envAt, envV, gripLeft, type Envelope } from './ggv';
import { SlipCurve, type Plan } from './grip';

/** How this driver works the pedals right now. The driver class changes these with skill and mood. */
export interface Feet {
  /** Share of the traction and of the braking grip to ask for. */
  drive: number; brake: number;
  /** Extra speed error allowed before correcting, m/s: positive = brakes late. */
  bias: number;
  /** Most throttle to use. */
  maxThrottle: number;
  /** Highest acceleration allowed because of other cars, m/s^2, and share of the planned speed to use. */
  limit: number; share: number;
}

export class CarControl {
  // ── what the driver class reads
  /** Metres right of the path, its rate, body slip (positive = sliding right), and slip at each axle as a share of the peak. */
  err = 0; errRate = 0; beta = 0; front = 0; rear = 0;
  /** Target speed here, speed over the ground. */
  want = 0; speed = 0; wide = 0;
  steer = 0; throttle = 0; brake = 0;
  readonly feet: Feet = { drive: 0.96, brake: 0.97, bias: 0, maxThrottle: 1, limit: 99, share: 1 };
  private readonly curve: SlipCurve; private readonly lf: number; private readonly lr: number; private readonly L: number; private stiff = 1;
  /** How eagerly a sliding rear is gathered up, 1/s. */
  catch = 7;
  private capF = 0; private capR = 0; private ease = 1; private bEase = 1; private readonly gearF = new Float64Array(4);

  constructor(v: Vehicle) { const s = v.spec; this.curve = new SlipCurve(s.tyres.front); this.L = s.wheelbase; this.lr = s.frontWeight * s.wheelbase; this.lf = this.L - this.lr; }
  reset(): void { this.steer = this.throttle = this.brake = 0; this.ease = this.bEase = 1; this.capF = this.capR = 0; }

  /** `u` is the car's place in the plan, in nodes. `latErr` its offset from the planned path. */
  step(v: Vehicle, P: Plan, u: number, latErr: number, E: Envelope, level: number, dt: number): void {
    const s = v.state, q = s.quat, V = s.vel, O = s.angVel, W = s.wheels, T = v.tyreOut, spec = v.spec, m = v.mass, R = P.road;
    const fx = 1 - 2 * (q.y * q.y + q.z * q.z), fz = 2 * (q.x * q.z - q.w * q.y), fl = Math.sqrt(fx * fx + fz * fz) + 1e-9, gx = fx / fl, gz = fz / fl; // nose, flat on the ground; right = (-gz, gx)
    const vx = V.x * gx + V.z * gz, vy = -V.x * gz + V.z * gx, r = -O.y, sp = Math.sqrt(V.x * V.x + V.z * V.z), vs = Math.max(3, sp); this.speed = sp;
    this.beta = sp > 3 ? Math.atan2(vy, Math.abs(vx)) : 0;

    // ── where the path goes from here
    const inv = 1 / R.ds, last = P.count - 2, at = (u < 0 ? 0 : u > last ? last : u), j = at | 0, f = at - j; let hx = P.dx[j] + (P.dx[j + 1] - P.dx[j]) * f, hz = P.dz[j] + (P.dz[j + 1] - P.dz[j]) * f;
    const cross = sp > 1 ? (V.z * hx - V.x * hz) : 0; // speed to the right of the path
    this.err = latErr; this.errRate = cross;
    const u1 = Math.min(last, at + vs * 0.05 * inv), u2 = Math.min(last, u1 + Math.max(1, vs * 0.06 * inv)), j1 = u1 | 0, j2 = u2 | 0, k1 = -(P.k[j1] + (P.k[j1 + 1] - P.k[j1]) * (u1 - j1)), k2 = -(P.k[j2] + (P.k[j2 + 1] - P.k[j2]) * (u2 - j2)); // right positive
    const node = (P.i0 + j) % R.n, cb = R.cosB[node], sb = R.sinB[node], sq = vs * vs, N = Math.max(1, G * cb + sq * (P.kv[j] + k1 * sb)), aLat = envAt(E, E.lat, vs, N) * level;

    // ── side force the car needs, and how fast it should turn
    const w = 2.3, eLim = 0.5 * aLat, fb = clamp(-w * w * clamp(latErr, -2.5, 2.5) - 2 * w * cross, -eLim, eLim), ay = clamp(sq * k1 + fb, -1.08 * aLat - G, 1.08 * aLat + G), need = ay * cb - G * sb;
    const rRef = ay / vs, rDot = ((k2 - k1) * vs * vs * R.ds) / Math.max(1e-3, (u2 - u1) * R.ds * R.ds) , rs = 0.5 * (W[2].slipAngle + W[3].slipAngle), rn = axleSlip(W[2], W[3]), over = rn > 1.02 ? rs * (1 - 1.02 / rn) : 0; // how far the rear is past its best angle (positive = sliding right)
    let rGoal = rRef + this.catch * over; if (rGoal * rRef < 0) rGoal = 0; const yaw = clamp(rDot + 9 * (rGoal - r), -14, 14);
    // ── what the tyres hold: capacity per axle, slow enough not to chase every bump
    let cF = 0, cR = 0, fF = 0, fR = 0, xF = 0, pk = 0, lF = 0; const wetStiff = COMPOUNDS[v.setup.compound].stiff;
    for (let i = 0; i < 4; i++) { const a = W[i], o = T[i], c = o.muY * a.load; if (i < 2) { cF += c; fF += a.fy; xF += Math.abs(a.fx); lF += a.load; pk += a.load * (a.load > 50 ? this.curve.peak(a.load, o.muY, wetStiff) : 0.1); } else { cR += c; fR += a.fy; } }
    const ka = Math.min(1, dt / 0.02); this.capF += (cF - this.capF) * (this.capF === 0 ? 1 : ka); this.capR += (cR - this.capR) * (this.capR === 0 ? 1 : ka); pk = lF > 10 ? pk / lF : 0.1;
    this.front = axleSlip(W[0], W[1]); this.rear = axleSlip(W[2], W[3]); // by load: a wheel in the air says nothing
    // Rear side force: what balance asks for, but no more than the rear is really giving once it slides
    let back = (m * need * this.lf) / this.L; if (this.rear > 0.85) { const t = clamp01((this.rear - 0.85) / 0.3); if (Math.abs(fR) < Math.abs(back) || fR * back < 0) back += (fR - back) * t; }
    const F = (back * this.lr + spec.inertia.y * yaw) / this.lf, cap = Math.max(200, this.capF), y = Math.min(0.985, Math.abs(F) / cap), xl = Math.min(0.9, xF / cap), tot = Math.min(1, Math.sqrt(y * y + xl * xl)), n = this.curve.slip(tot) * (tot > 1e-3 ? y / tot : 1);
    const bf = Math.atan2(vy + r * this.lf, Math.max(2, Math.abs(vx))); let d = bf + Math.atan(pk * n) * (F < 0 ? -1 : 1);
    if (sp < 9) { const d0 = Math.atan(this.L * clamp(ay / sq, -0.3, 0.3)), t = clamp01((sp - 4) / 5); d = d0 + (d - d0) * t; }
    const st = clamp(d / spec.steerLock, -1, 1); this.steer += (st - this.steer) * Math.min(1, dt / 0.012);

    // ── speed
    // Running wide with the tyres at work: ease off until the car comes back to its path
    const out = Math.sign(need) * latErr * -1, outRate = Math.sign(need) * cross * -1, wide = Math.abs(need) > 0.55 * aLat ? 1 - clamp(0.035 * (out - 0.35) + 0.03 * outRate, 0, 0.16) : 1, eased = wide * this.feet.share;
    this.wide = Math.abs(need) > 0.5 * aLat ? out : 0; const F1 = this.feet, D = v.drivetrain, u3 = Math.min(last, at + vs * 0.04 * inv), j3 = u3 | 0, v0 = (P.v[j3] + (P.v[j3 + 1] - P.v[j3]) * (u3 - j3)) * eased, step = Math.max(1, vs * 0.08 * inv), u4 = Math.min(last, u3 + step), j4 = u4 | 0, v1 = (P.v[j4] + (P.v[j4 + 1] - P.v[j4]) * (u4 - j4)) * eased; this.want = v0;
    const slope = (v1 * v1 - v0 * v0) / (2 * Math.max(0.5, (u4 - u3) * R.ds)), dv = v0 + F1.bias - vs, ax = Math.min(F1.limit, clamp(slope, -60, 30) + (dv < 0 ? 5 : 3.5) * dv), use = Math.min(1, Math.abs(need) / (aLat + 1e-3)), res = envV(E, E.drag, vs) + E.roll * N + E.scrub * Math.abs(need) * use + G * R.grade[node], push = m * (ax + res);
    // Fore-aft grip left at each wheel after cornering
    let drv = 0, drvMin = 1e9, slipD = 0, bF = 0, bR = 0; const first = spec.drive === 'RWD' ? 2 : 0, lastW = spec.drive === 'FWD' ? 1 : 3, rf = spec.tyres.front.radius, rr = spec.tyres.rear.radius, G4 = this.gearF;
    for (let i = 0; i < 4; i++) { const a = W[i], o = T[i], c = o.muX * a.load, y1 = Math.min(1, Math.abs(a.fy) / (o.muY * a.load + 1)), left = c * Math.sqrt(1 - 0.97 * y1 * y1); G4[i] += (left - G4[i]) * ka; if (i >= first && i <= lastW) { drv += G4[i]; if (G4[i] < drvMin) drvMin = G4[i]; } if (i < 2) bF += G4[i]; else bR += G4[i]; }
    let th = 0, br = 0; const ratio = D.ratio(D.gear), rad = spec.drive === 'FWD' ? rf : rr;
    if (push > 0 || ratio === 0) { this.bEase += (1 - this.bEase) * Math.min(1, dt * 2);
      // Traction: what the driven tyres have left, and what the whole car can put down in this corner. A slide closes the throttle, gently opened again
      const lim = Math.min(drv, m * envAt(E, E.drive, vs, N) * level * Math.max(0.12, gripLeft(E.leftDrive, use)) * 1.06) * F1.drive; slipD = first === 2 ? this.rear : lastW === 1 ? this.front : Math.max(this.front, this.rear); const over = slipD - 0.92, cut = over > 0 ? Math.max(0.2, 1 - 1.5 * over) : 1; this.ease = clamp(this.ease + (over > 0.1 ? -Math.min(0.6, over) * 5 : slipD < 0.8 ? 2.5 : 0) * dt, 0.45, 1.4);
      const want = Math.min(push, lim * this.ease * cut), full = D.fullTorque(Math.max(D.rpm, spec.engine.idle)), fr = spec.engine.friction, te = (want * rad) / (Math.max(0.5, Math.abs(ratio)) * spec.gearbox.efficiency); th = clamp01((te + fr) / (full + fr)); if (want >= push && dv > 1.5 && ax < F1.limit && te >= full) th = 1;
    } else {
      this.ease += (1 - this.ease) * Math.min(1, dt * 3); const eng = D.engagement * spec.engine.friction * Math.abs(ratio) * (0.35 + 0.65 * Math.min(1, D.rpm / spec.engine.limiter)) / rad, bt = v.phys.brakeTorque, bias = v.phys.brakeBias, ask = -push - eng;
      if (ask > 0) {
        let p = (ask * (bias * rf + (1 - bias) * rr)) / bt; const tight = clamp(Math.max((vs - v0 - 0.4) * 0.28, F1.limit < -2 ? 0.35 : 0), 0, 0.65), abs = aidLevel(v.assists.abs, spec.assistsBuiltIn.abs) > 0, slipB = Math.max(alongSlip(W[0], T[0], W[1], T[1]), this.rear + 0.14 * use), over = slipB - (abs ? 1 : 0.9), cut = over > 0 ? Math.max(0.35, 1 - (abs ? 0.8 : 1.6) * over) : 1; // a foot that comes up as the wheels start to lock and goes straight back
        this.bEase = clamp(this.bEase + (over > 0.1 ? -Math.min(0.5, over) * 3 : slipB < 0.78 && this.brake > p * 0.9 ? 6 * (0.78 - slipB) : 0) * dt, 0.7, 1.4);
        const pF = (Math.max(bF, tight * cF) * rf) / (bias * bt), pR = (Math.max(0, Math.max(bR, tight * 0.8 * cR) - eng) * rr) / ((1 - bias) * bt); p = Math.min(p, F1.brake * this.bEase * cut * Math.min(pF, pR * (abs ? 1.25 : 1))); br = clamp01(p);
      } else th = clamp01((-ask * rad) / (Math.max(0.5, Math.abs(ratio)) * spec.gearbox.efficiency) / (D.fullTorque(D.rpm) + spec.engine.friction));
    }
    if (th > F1.maxThrottle) th = F1.maxThrottle;
    this.throttle += clamp(th - this.throttle, -dt / 0.05, dt / 0.09); this.brake += clamp(br - this.brake, -dt / 0.06, dt / 0.06); if (br > 0.02) this.throttle = Math.min(this.throttle, th); if (th > 0.05 && br === 0) this.brake = Math.min(this.brake, 0.5) * 0.9;
  }
}
/** A locked or spinning wheel counts as this much slip, so a light inner wheel does not take over. */
const CLIP = 1.6;
const axleSlip = (a: { slip: number; load: number }, b: { slip: number; load: number }): number => (Math.min(4, a.slip) * a.load + Math.min(4, b.slip) * b.load) / (a.load + b.load + 1);
/** Slip of an axle that is owed to braking: counted less when most of it is cornering. */
function alongSlip(a: WheelState, p: TyreOutput, b: WheelState, q: TyreOutput): number {
  const xa = Math.abs(a.fx) / (p.muX * a.load + 1), ya = Math.abs(a.fy) / (p.muY * a.load + 1), xb = Math.abs(b.fx) / (q.muX * b.load + 1), yb = Math.abs(b.fy) / (q.muY * b.load + 1);
  return ((Math.min(CLIP, a.slip) * a.load * xa) / Math.sqrt(xa * xa + ya * ya + 1e-6) + (Math.min(CLIP, b.slip) * b.load * xb) / Math.sqrt(xb * xb + yb * yb + 1e-6)) / (a.load + b.load + 1);
}
