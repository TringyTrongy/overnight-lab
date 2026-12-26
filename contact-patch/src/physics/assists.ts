// Driver aids. Each works through an actuator a real car has: brake pressure per wheel, engine torque, nothing else.
import { clamp } from '../core/math';
import type { CarSpec, WheelState } from '../core/types';
import type { TyreOutput } from './tyre';

export type AidLevel = 'off' | 'factory' | 'on';
/** What the car runs with: 'factory' only means something when the car was built with the system. */
export const aidLevel = (a: AidLevel, builtIn: boolean): 0 | 1 | 2 => (a === 'on' ? 2 : a === 'factory' && builtIn ? 1 : 0);

/** Slip a wheel owes to braking or driving: combined slip, counted less when most of it is cornering. */
const alongSlip = (s: WheelState, o: TyreOutput): number => { const a = Math.abs(s.fx) / (o.muX || 1), b = Math.abs(s.fy) / (o.muY || 1), l = Math.sqrt(a * a + b * b); return s.slip * (l > 1 ? 0.35 + (0.65 * a) / l : 1); };

export class DriverAids {
  /** Brake pressure share per wheel, 0..1. */
  readonly valve = new Float64Array(4).fill(1);
  /** Extra brake torque per wheel from stability control, as a share of full braking. */
  readonly esc = new Float64Array(4);
  /** Wheel torque traction control allows, N m, and the throttle share stability control leaves. */
  torque = Infinity; cut = 1;
  absActive = false; scActive = false;
  private pulse = 0;

  reset(): void { this.valve.fill(1); this.esc.fill(0); this.cut = 1; this.torque = Infinity; this.absActive = this.scActive = false; this.pulse = 0; this.ref = this.rate = this.rear = 0; }

  /**
   * Anti-lock brakes: each wheel's valve lets through the torque its tyre can take, a little more below the target slip and less above it.
   * Steering comes first: the more slip angle a tyre is given, the less braking it is asked for, so the car still turns with the pedal to the floor.
   * `line` is the brake torque per wheel the pedal asks for, N m. The factory system runs deeper into the slide, slower, and pulses.
   */
  abs(level: 0 | 1 | 2, speed: number, line: Float64Array, w: readonly WheelState[], o: readonly TyreOutput[], rF: number, rR: number, dt: number, peakF: number, peakR: number): void {
    const V = this.valve; this.absActive = false; if (level === 0) { V[0] = V[1] = V[2] = V[3] = 1; return; }
    let goal = 0.94; if (level === 1) { this.pulse += dt * 11; if (this.pulse > 1) this.pulse -= 1; goal = 1.25 + (this.pulse < 0.5 ? 0.3 : -0.3); }
    const k = level === 2 ? 1.1 : 0.8, a = Math.min(1, dt / (level === 2 ? 0.006 : 0.014)), free = speed < 2.5 ? (2.5 - speed) * 0.5 : 0; // below walking pace the wheels may stop
    for (let i = 0; i < 4; i++) {
      const s = w[i], q = o[i], l = q.muY * s.load, turn = (Math.abs(s.slipAngle) / (i < 2 ? peakF : peakR)) * (level === 2 ? 0.95 : 0.6), f = Math.max(Math.abs(s.fy) / (l > 1 ? l : 1), turn > 1 ? 1 : turn), cap = q.muX * s.load * (i < 2 ? rF : rR) * Math.sqrt(Math.max(0.05, 1 - 0.9 * f * f)), x = s.slipRatio < -0.004 ? (i > 1 ? s.slip : alongSlip(s, q)) : 0; // the rear gives way first, so the car stays behind its nose
      // Factory systems let the front slide a little and pulse, but hold the rear short of its peak
      const g = level === 1 && i > 1 ? 0.8 + (goal > 1.25 ? 0.05 : -0.05) : goal, ask = line[i], want = ask > 1 ? clamp((cap * (1 + clamp(k * (g - x), -0.92, 0.5))) / ask + free, 0.02, 1) : 1; V[i] += (want - V[i]) * a;
      if (i === 3 && line[2] > 1 && line[3] > 1) V[2] = V[3] = Math.min(V[2], V[3]); // both rear wheels follow the one with less grip
      if (V[i] < 0.97 && ask > 20 && s.load > 100) this.absActive = true;
    }
  }
  /**
   * Traction control: how much torque the driven wheels can take right now, N m summed over the wheels, or Infinity when idle.
   * Grip left after cornering, a little more while the tyres are below the target slip and less above it, through a short actuator lag.
   */
  tc(level: 0 | 1 | 2, first: number, last: number, w: readonly WheelState[], o: readonly TyreOutput[], rF: number, rR: number, dt: number): void {
    if (level === 0) { this.torque = Infinity; return; }
    let x = 0, sum = 0, cap = 0, roll = 0, turn = 0;
    for (let i = first; i <= last; i++) { const s = w[i], q = o[i], R = i < 2 ? rF : rR, m = q.muX * s.load, l = q.muY * s.load, f = s.fy / (l > 1 ? l : 1), k = s.slipRatio > 0.004 ? 0.25 * alongSlip(s, q) + 0.75 * s.slip : 0, c = m * R * Math.sqrt(Math.max(0.02, 1 - 1.06 * f * f)); cap += c; roll += q.rollingResistance; turn = Math.max(turn, Math.abs(s.slipAngle)); if (k > x) x = k; sum += k * c; }
    const side = clamp(turn * 14, 0, 1), goal = level === 2 ? 0.84 - 0.24 * side : 0.98 - 0.12 * side, e = goal - 0.6 * x - 0.4 * (cap > 1 ? sum / cap : 0); // going straight they use all the grip there is, in a turn the driven wheels keep some for the side; factory systems allow a little slide
    const want = Math.max(0.02 * cap, cap * (level === 2 ? 0.97 - 0.08 * side : 0.99) * (1 + clamp((e < 0 ? 2 : 0.7) * e, -0.95, 0.5))) + roll, a = Math.min(1, dt / (level === 2 ? 0.012 : 0.028));
    this.torque = this.torque < 1e9 ? this.torque + (want - this.torque) * a : want;
  }
  /**
   * Stability control: compares the car with what the steering asks for and brakes one wheel to pull it back. Right positive throughout.
   * `wanted` and `limit`: yaw rate the driver asks for and the most the tyres could hold, rad/s. `rear`: slip angle of the rear axle, `peak`: the angle
   * where its grip peaks. It leaves the car alone until the rear is really about to go: a car follows the wheel with a delay, and that is no slide.
   */
  stability(on: boolean, speed: number, wanted: number, limit: number, yaw: number, rear: number, peak: number, dt: number): void {
    const E = this.esc; this.scActive = false;
    this.cut = Math.min(1, this.cut + 2.5 * dt); let fl = 0, fr = 0, rl = 0, rr = 0;
    const ref = (this.ref += (clamp(wanted, -limit, limit) - this.ref) * Math.min(1, dt / 0.16)); this.rate += ((rear - this.rear) / dt - this.rate) * Math.min(1, dt / 0.03); this.rear = rear;
    if (on && speed > 6) {
      // Where the rear will be a moment from now, as a share of its best angle; and how much faster the car turns than asked
      const a = clamp((rear + 0.07 * this.rate) / peak, -4, 4), against = ref * yaw < 0 ? clamp((Math.abs(yaw - ref) - 0.12) * 5, 0, 1) : 0, slip = Math.abs(a) - 0.8 + 0.45 * against, dir = a < 0 ? 1 : -1, spin = yaw * dir - Math.max(0, ref * dir) - 0.1 - 0.6 / speed; // dir 1: the car turns right too much, its rear slides left. A car that turns against the wheel (one driven wheel on the grass pulls it round) is caught sooner
      if (slip > 0 && spin > -0.12) { // brake the outer front wheel, a little the outer rear
        const k = clamp(slip * 0.8 + Math.max(0, spin) * 0.7, 0, 0.8); if (dir > 0) { fl = k; rl = k * 0.2; } else { fr = k; rr = k * 0.2; }
        this.cut = Math.min(this.cut, 1 - 0.9 * Math.min(1, slip * 1.6));
      } else if (against > 0 && speed > 12) {
        // Turning against the wheel with grip in hand: two wheels on a kerb or on the grass drag the car off the road. Brake the other side and close the throttle a little
        const e = yaw - ref, k = clamp((Math.abs(e) - 0.12) * 1.6, 0, 0.35); if (e > 0) { fl = k; rl = k * 0.7; } else { fr = k; rr = k * 0.7; }
        this.cut = Math.min(this.cut, 1 - 2 * k);
      } else { const push = Math.abs(ref) - Math.abs(yaw) - 0.15 - 0.8 / speed; if (push > 0 && slip < -0.3) { const k = Math.min(0.2, push * 0.5); if (ref > 0) rr = k; else rl = k; this.cut = Math.min(this.cut, 1 - Math.min(0.5, push)); } } // pushing wide: brake the inner rear, ease the engine
      this.scActive = fl + fr + rl + rr > 0.03;
    }
    const a = Math.min(1, dt / 0.025); E[0] += (fl - E[0]) * a; E[1] += (fr - E[1]) * a; E[2] += (rl - E[2]) * a; E[3] += (rr - E[3]) * a;
  }
  private ref = 0; private rate = 0; private rear = 0;
}

/** Yaw rate a neutral-ish car would have, right positive: v * delta / (L + K v^2). `under`: K, from understeerGradient(). */
export const wantedYaw = (spec: CarSpec, delta: number, v: number, under: number) => (v * delta) / (spec.wheelbase + under * v * v);
