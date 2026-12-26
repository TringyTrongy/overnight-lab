// Engine, clutch, gearbox and differentials.
// The rotating parts are the engine and four wheels. Clutch, diff locks and brakes are friction constraints between them, solved together
// as impulses with their torque limits (projected Gauss-Seidel). That never oscillates, whatever the gear, and lets everything stick or slip.
import { clamp, clamp01, lookup, smoothstep } from '../core/math';
import type { CarSpec } from '../core/types';
import type { PhysicalSetup } from '../cars/setup';

const RPM = 30 / Math.PI;

export class Drivetrain {
  readonly spec: CarSpec;
  /** Engine speed, rad/s. */
  we = 0;
  gear = 0;
  /** Seconds left of the running shift, 0 = none. */
  shift = 0; private target = 0; private shiftLen = 0; private queued = 0;
  boost = 0; limiter = false; stalled = false;
  /** 0 open .. 1 closed: what the clutch does after pedal, automatic and shift. */
  engagement = 1;
  /** Torque through the clutch and at the crank last step, N m. */
  clutchTorque = 0; engineTorque = 0;
  /** kg burnt last step (kWh for electric cars). */
  burn = 0;
  /** Set when a shift was refused: over-rev protection, or a lever pushed without the clutch. */
  refused = false; justShifted = false;
  /** Traction control holds torque back; and the throttle after every limit. */
  held = false; opened = 0;
  power = 1;                         // engine damage multiplier
  overRev = 0;                       // how far past the limiter the engine was dragged this step, 0..
  readonly peakTorque: number; readonly peakPower: number; private readonly capacity: number; private readonly electric: boolean; private readonly single: boolean;
  /** Best upshift rpm per gear (index = gear - 1). */
  readonly shiftUpRpm: Float64Array;
  private final: number; private readonly pre: number; private readonly pow: number; private readonly coast: number;
  private accel = 0; private lastRoad = 0; private readonly radius: number;            // wheel acceleration rad/s^2 at road speed
  private locked = true; private starter = 0; private autoWait = 0;
  /** Share of gearbox torque and speed per wheel. */
  readonly share = new Float64Array(4); private readonly fShare: number;
  private readonly frontDriven: boolean; private readonly rearDriven: boolean;

  constructor(spec: CarSpec, p: PhysicalSetup) {
    this.spec = spec; const e = spec.engine; this.electric = e.kind === 'electric'; this.radius = (spec.drive === 'FWD' ? spec.tyres.front : spec.tyres.rear).radius; this.single = spec.gearbox.ratios.length === 1;
    let t = 0, pw = 0; for (let i = 0; i < e.rpm.length; i++) { t = Math.max(t, e.torque[i]); pw = Math.max(pw, (e.torque[i] * e.rpm[i]) / RPM); }
    this.peakTorque = t; this.peakPower = pw; this.capacity = this.electric ? t * 4 : t * 1.7;
    this.final = p.final; this.pre = p.diffPreload; this.pow = p.diffPower; this.coast = p.diffCoast;
    const f = spec.drive === 'FWD' ? 1 : spec.drive === 'RWD' ? 0 : clamp(spec.frontTorque, 0.05, 0.95); this.fShare = f; this.frontDriven = f > 0; this.rearDriven = f < 1;
    this.share[0] = this.share[1] = f / 2; this.share[2] = this.share[3] = (1 - f) / 2;
    const R = spec.gearbox.ratios, n = R.length; this.shiftUpRpm = new Float64Array(n);
    for (let g = 0; g < n; g++) {
      let at = e.limiter * 0.985; if (g < n - 1) for (let r = e.limiter * 0.5; r < at; r += 25) if (lookup(e.rpm, e.torque, r) * R[g] < lookup(e.rpm, e.torque, (r * R[g + 1]) / R[g]) * R[g + 1]) { at = r; break; }
      this.shiftUpRpm[g] = at;
    }
  }
  get rpm(): number { return this.we * RPM; }
  get shifting(): boolean { return this.shift > 0; }
  /** Overall ratio engine : wheel in gear g, negative in reverse, 0 in neutral. */
  ratio(g: number): number { const G = this.spec.gearbox; return g > 0 ? G.ratios[g - 1] * this.final : g < 0 ? -G.reverse * this.final * (this.single ? G.ratios[0] : 1) : 0; }
  /** Full-throttle torque at the crank, boost up. */
  fullTorque(rpm: number): number { return lookup(this.spec.engine.rpm, this.spec.engine.torque, rpm) * this.power; }

  reset(gear: number, wheelSpeed: number): void {
    this.gear = this.target = gear; this.shift = this.shiftLen = 0; this.queued = 0; this.engineTorque = this.burn = this.starter = this.overRev = 0; this.held = this.refused = this.justShifted = false; this.opened = 0; this.boost = 0; this.limiter = false; this.stalled = false; this.locked = true; this.autoWait = 0; this.clutchTorque = 0; this.engagement = 1; this.accel = 0; this.lastRoad = wheelSpeed * this.radius;
    this.we = Math.max(this.spec.engine.idle / RPM, wheelSpeed * this.ratio(gear)); if (this.electric) this.we = Math.abs(wheelSpeed * this.ratio(gear)); if (gear !== 0 && Math.abs(wheelSpeed * this.ratio(gear)) < this.spec.engine.idle * 1.2 / RPM) this.locked = this.electric;
  }

  /** Average speed of the driven wheels as the gearbox sees it. */
  private outSpeed(w: Float64Array): number { const s = this.share; return s[0] * w[0] + s[1] * w[1] + s[2] * w[2] + s[3] * w[3]; }

  /** Asks for a gear. Returns false when refused. */
  select(g: number, w: Float64Array): boolean {
    const n = this.spec.gearbox.ratios.length; if (g > n || g < -1 || g === (this.shift > 0 ? this.target : this.gear)) return false;
    const ws = this.outSpeed(w); this.refused = false;
    if (this.shift > 0) { this.queued = g; return true; }
    if (g > 0 && this.spec.gearbox.kind !== 'h' && Math.abs(ws * this.ratio(g)) * RPM > this.spec.engine.limiter * 1.03) { this.refused = true; return false; } // over-rev protection
    if ((g < 0 && ws > 3) || (g > 0 && ws < -3)) { this.refused = true; return false; }
    this.target = g; this.shiftLen = this.shift = Math.max(0.004, this.gear === 0 || g === 0 ? this.spec.gearbox.shiftTime * 0.5 : this.spec.gearbox.shiftTime); return true;
  }
  private relative(d: 1 | -1, w: Float64Array): void {
    const g = this.shift > 0 ? this.target : this.gear, n = this.spec.gearbox.ratios.length; let t = g + d;
    if (t === 0) { if (Math.abs(this.outSpeed(w)) > 8) { this.refused = true; return; } t = d > 0 ? 1 : -1; } // the lever passes neutral, which has its own gate (gearSelect 0)
    if (t >= -1 && t <= n) this.select(t, w);
  }

  /**
   * One step. `w` wheel speeds and `inv` inverse inertias (implicit tyre term included), `torque` = tyre and other external wheel torque,
   * `brake` = braking torque capacity, all per wheel. Updates w and we.
   */
  step(dt: number, w: Float64Array, inv: Float64Array, torque: Float64Array, brake: Float64Array, throttle: number, pedal: number, up: boolean, down: boolean, sel: number | null, auto: boolean, autoClutch: boolean, braking: number, vRoad: number, cut: number, maxWheelTorque: number, tank: boolean, handbrake: number): void {
    const S = this.spec, E = S.engine, idle = E.idle, lim = E.limiter, sh = this.share; let rpm = this.we * RPM;
    this.justShifted = false; this.refused = false;
    this.accel += (((vRoad - this.lastRoad) / (dt * this.radius)) - this.accel) * Math.min(1, dt / 0.04); this.lastRoad = vRoad;
    // ── gear requests
    if (up) this.relative(1, w); if (down) this.relative(-1, w);
    if (sel !== null && sel !== undefined && this.shift <= 0 && sel !== this.gear) {
      const sync = Math.abs(rpm - Math.abs(this.outSpeed(w) * this.ratio(sel)) * 1) < 0.07 * lim;
      if (autoClutch || pedal > 0.45 || sel === 0 || sync || S.gearbox.kind !== 'h') this.select(sel, w); else this.refused = true;
    }
    if (this.autoWait > 0) this.autoWait -= dt;
    if (auto && sel === null && this.gear > 0 && this.shift <= 0 && this.autoWait <= 0) this.autoShift(w, throttle, braking, vRoad);
    // ── shift in progress: open the clutch, swap at half time, close it again
    let shiftOpen = 1, blip = false;
    if (this.shift > 0) {
      const before = this.shift / this.shiftLen; this.shift -= dt; const after = Math.max(0, this.shift / this.shiftLen);
      if (before > 0.5 && after <= 0.5) { this.gear = this.target; this.justShifted = true; this.locked = false; }
      shiftOpen = after > 0.5 ? 0 : 1 - after * 2; shiftOpen *= shiftOpen; blip = this.target !== 0 && (autoClutch || S.gearbox.kind !== 'h');
      if (this.shift <= 0) { this.shift = 0; this.locked = Math.abs(this.outSpeed(w) * this.ratio(this.gear)) * RPM > idle * 1.25; if (this.queued) { const q = this.queued; this.queued = 0; this.select(q, w); } }
    }
    const G = this.ratio(this.gear), road = Math.abs(this.outSpeed(w) * G) * RPM;

    // ── engine
    if (rpm > lim * (this.electric ? 1.02 : 1)) this.limiter = true; else if (rpm < lim * 0.982) this.limiter = false;
    this.overRev = rpm > lim * 1.06 ? rpm / lim - 1 : 0;
    let th = this.shift > 0 && blip ? 0 : clamp01(throttle) * cut; if (!tank || this.stalled) th = 0;
    const fr = E.friction * (this.electric ? smoothstep(100, 1500, rpm) * (th > 0.03 ? Math.max(0, 1 - th * 8) : 1) * Math.min(1, 6000 / Math.max(1, rpm) + 0.25) : 0.35 + 0.65 * (rpm / lim));
    let full = lookup(E.rpm, E.torque, rpm) * this.power;
    if (this.electric) { if (rpm > lim * 0.985) full *= Math.max(0, 1 - (rpm / lim - 0.985) / 0.015); }
    else if (this.limiter) th = 0;
    if (E.turboLag > 0) {
      const spool = smoothstep(0.12 * lim, 0.36 * lim, rpm), goal = th * spool, tau = goal > this.boost ? E.turboLag * (1.5 - 0.9 * Math.min(1, rpm / lim)) : 0.12 + 0.6 * E.turboLag;
      this.boost += (goal - this.boost) * Math.min(1, dt / tau); full *= 1 - 0.5 * spool * (1 - Math.min(1, this.boost / Math.max(0.02, goal))); // the curve is the settled torque; what is missing is the boost still to come
    }
    if (!this.electric && !this.stalled && tank) { const e = (idle * 1.03 - rpm) / idle; if (e > 0) th = Math.max(th, Math.min(0.45, 4 * e)); }
    // Traction control: throttle that gives the torque the driven wheels can take, engine inertia included
    this.held = false; if (maxWheelTorque < 1e9 && G !== 0 && th > 0) { const lim2 = (maxWheelTorque / (Math.abs(G) * S.gearbox.efficiency) + fr + E.inertia * this.accel * Math.abs(G)) / (full + fr); if (lim2 < th) { this.held = lim2 < th * 0.97; th = lim2; } }
    let Te = th * (full + fr) - (rpm > 0 ? fr : 0);
    if (this.shift > 0 && blip && G !== 0) { // rev match: ignition cut and blip steer the engine toward the next gear's speed
      const goal = Math.max(idle, Math.abs(this.outSpeed(w) * this.ratio(this.target)) * RPM), d = ((goal - rpm) / RPM) * E.inertia / Math.max(dt, 0.012); Te = clamp(d, -fr - 0.5 * this.peakTorque, 0.9 * this.peakTorque);
    }
    this.engineTorque = Te; this.opened = this.shift > 0 && blip ? 0 : th; const ind = th * (full + fr);
    this.burn = tank ? (this.electric ? Math.max(-0.6 * this.peakPower, Te * this.we * (Te > 0 ? 1 : 0.65)) : Math.max(0, ind * this.we) + 9000 * (this.stalled ? 0 : 1)) * E.fuelRate * dt / 3.6e6 : 0;
    const Td = Te > 0 && G !== 0 ? Te * S.gearbox.efficiency : Te;

    // ── clutch
    let hold = 1 - clamp01((pedal - 0.25) / 0.5); hold *= hold * (3 - 2 * hold); let open = hold * shiftOpen;
    if (this.electric) open = this.gear === 0 ? 0 : 1;
    else if (autoClutch) {
      if (handbrake > 0.4) open = 0;
      if (this.locked && road < idle * 1.12) this.locked = false;
      if (!this.locked && this.shift <= 0 && road > idle * 1.25 && Math.abs(rpm - road) < 60) this.locked = true;
      if (!this.locked && !(this.shift > 0 && road > idle * 1.6)) { // pulling away: closes with rising revs, lets go near idle
        const hi = idle + (lim - idle) * (0.17 + 0.48 * clamp01(throttle)); open *= smoothstep(idle * 1.02, hi, rpm);
      }
    } else if (!this.stalled && this.gear !== 0 && open > 0.4 && rpm < idle * 0.4) { this.stalled = true; this.starter = 0; }
    if (this.stalled) { if (autoClutch || pedal > 0.5 || this.gear === 0) { this.starter += dt; if (this.starter > 0.6) { this.stalled = false; this.we = Math.max(this.we, idle / RPM); } } else this.starter = 0; }
    if (this.gear === 0) open = 0;
    this.engagement = open;

    // ── solve
    const ie = 1 / E.inertia, w0 = w; let we = this.we + Td * ie * dt; if (we < 0 && !this.electric) we = 0;
    let a = w0[0] + torque[0] * inv[0] * dt, b = w0[1] + torque[1] * inv[1] * dt, c = w0[2] + torque[2] * inv[2] * dt, d = w0[3] + torque[3] * inv[3] * dt;
    const s0 = sh[0], s2 = sh[2], i0 = inv[0], i1 = inv[1], i2 = inv[2], i3 = inv[3], kc = ie + G * G * (s0 * s0 * (i0 + i1) + s2 * s2 * (i2 + i3)), capC = this.capacity * open * dt;
    const b0 = brake[0] * dt, b1 = brake[1] * dt, b2 = brake[2] * dt, b3 = brake[3] * dt, awd = this.frontDriven && this.rearDriven, fs = this.fShare;
    let jc = 0, jf = 0, jr = 0, jm = 0, j0 = 0, j1 = 0, j2 = 0, j3 = 0, x: number, y: number;
    for (let it = 0; it < 5; it++) {
      if (capC > 0) { x = jc + (we - G * (s0 * (a + b) + s2 * (c + d))) / kc; x = x > capC ? capC : x < -capC ? -capC : x; y = x - jc; jc = x; we -= y * ie; y *= G; a += y * s0 * i0; b += y * s0 * i1; c += y * s2 * i2; d += y * s2 * i3; }
      // Gearbox torque sets how hard the ramps press the diff plates together
      const tg = Math.abs(jc * G), ramp = jc > 0 ? this.pow : this.coast;
      if (this.rearDriven) { const m = 0.5 * (this.pre * dt + ramp * tg * (1 - fs)); x = jr + (c - d) / (i2 + i3); x = x > m ? m : x < -m ? -m : x; y = x - jr; jr = x; c -= y * i2; d += y * i3; }
      if (this.frontDriven) { const m = 0.5 * (this.pre * dt + (awd ? 0.5 : 1) * ramp * tg * fs); x = jf + (a - b) / (i0 + i1); x = x > m ? m : x < -m ? -m : x; y = x - jf; jf = x; a -= y * i0; b += y * i1; }
      if (awd) { const m = 0.5 * (this.pre * dt + 0.3 * tg), k = 0.25 * (i0 + i1 + i2 + i3); x = jm + (0.5 * (a + b) - 0.5 * (c + d)) / k; x = x > m ? m : x < -m ? -m : x; y = (x - jm) * 0.5; jm = x; a -= y * i0; b -= y * i1; c += y * i2; d += y * i3; }
      x = j0 - a / i0; x = x > b0 ? b0 : x < -b0 ? -b0 : x; a += (x - j0) * i0; j0 = x;
      x = j1 - b / i1; x = x > b1 ? b1 : x < -b1 ? -b1 : x; b += (x - j1) * i1; j1 = x;
      x = j2 - c / i2; x = x > b2 ? b2 : x < -b2 ? -b2 : x; c += (x - j2) * i2; j2 = x;
      x = j3 - d / i3; x = x > b3 ? b3 : x < -b3 ? -b3 : x; d += (x - j3) * i3; j3 = x;
    }
    w0[0] = a; w0[1] = b; w0[2] = c; w0[3] = d; this.we = !this.electric && we < 0 ? 0 : we; this.clutchTorque = jc / dt;
  }

  private autoShift(w: Float64Array, throttle: number, braking: number, vRoad: number): void {
    const R = this.spec.gearbox.ratios, n = R.length, g = this.gear; if (n === 1) return;
    const rad = this.radius, rpm = this.rpm, road = (Math.max(0, vRoad) / rad) * R[g - 1] * this.final * RPM, up = this.shiftUpRpm[g - 1];
    // Judge by road speed, so wheelspin does not trigger an upshift
    if (g < n && rpm > up && road > 0.86 * up && braking < 0.05) { if (this.select(g + 1, w)) this.autoWait = this.spec.gearbox.shiftTime + 0.12; return; }
    if (g < n && throttle < 0.25 && braking < 0.02 && rpm > up * 0.94) { if (this.select(g + 1, w)) this.autoWait = 0.6; return; }
    if (g > 1) {
      const low = (road * R[g - 2]) / R[g - 1], top = this.shiftUpRpm[g - 2], use = braking > 0.05 ? 0.86 : 0.42 + 0.42 * clamp01((throttle - 0.25) / 0.6);
      if (low < use * top && rpm * R[g - 2] / R[g - 1] < 1.02 * this.spec.engine.limiter) { if (this.select(g - 1, w)) this.autoWait = this.spec.gearbox.shiftTime + (braking > 0.05 ? 0.03 : 0.25); }
    }
  }
}
