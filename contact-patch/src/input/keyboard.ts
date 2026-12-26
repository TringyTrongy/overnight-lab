import { clamp, clamp01, smoothstep } from './util';

/** What the helpers know about the car. The app passes the real one (`carFeel(spec)` in src/cars), otherwise a middling one is assumed. */
export interface CarFeel {
  steerLock: number; steerRatio: number; wheelbase: number;
  /** CG to the front and rear axle, m. */ front?: number; rear?: number;
  /** Slip angles where the tyres grip best, rad. */ peakFront?: number; peakRear?: number;
  /** Cornering the tyres allow, m/s^2: grip + aero v^2. */ grip?: number; aero?: number;
}
export const DEFAULT_CAR: CarFeel = { steerLock: 0.52, steerRatio: 14, wheelbase: 2.6 };

/** Slip angle, rad, a little past where a front tyre peaks: more lock than this only scrubs. */
const PEAK_SLIP = 0.165;
/**
 * The most lock worth using at a speed, as a fraction of full lock: the angle that carves the tightest turn the tyres allow plus the slip they need.
 * `help` 0 lifts the limit, 1 applies it fully.
 */
export function steerAuthority(speed: number, car: CarFeel, help: number): number {
  const v2 = Math.max(speed * speed, 1), need = Math.atan((car.wheelbase * ((car.grip ?? 13) + (car.aero ?? 0) * v2)) / v2) + (car.peakFront === undefined ? PEAK_SLIP : car.peakFront * 1.1);
  return Math.pow(clamp(need / car.steerLock, 0.12, 1), clamp01(help));
}
/**
 * How the car is moving, as a driver feels it through the seat: right positive. `slide` rad from the nose to the direction of travel, `yaw` rad/s.
 * Without `yaw` the helpers fall back to what the speed alone tells.
 */
export interface Motion { slide: number; yaw: number | null }

/** Moves x toward `to` for dt seconds at a speed that depends on where x is. Knots split the way into straight pieces, so the result does not depend on how dt is cut up. */
function ramp(x: number, to: number, dt: number, knots: readonly number[], rates: readonly number[]): number {
  for (let guard = 0; guard < 8 && dt > 0 && x !== to; guard++) {
    const up = to > x;
    let seg = 0; while (seg < knots.length && (up ? x >= knots[seg] : x > knots[seg])) seg++;
    const edge = up ? Math.min(to, seg < knots.length ? knots[seg] : Infinity) : Math.max(to, seg > 0 ? knots[seg - 1] : -Infinity);
    const need = Math.abs(edge - x) / rates[seg];
    if (need >= dt) return x + (up ? dt : -dt) * rates[seg];
    x = edge; dt -= need;
  }
  return x;
}

/** A held key stops this far up to the best slip angle: past it the front only scrubs. */
const EDGE = 0.95;
const NONE: readonly number[] = [];
const THROTTLE_KNOTS = [0.35], THROTTLE_UP = [7, 2.6], THROTTLE_DOWN = [9];
// A firm stamp to most of the pressure, then a slower squeeze to the end so a short press never locks the wheels.
const BRAKE_KNOTS = [0.3, 0.75], BRAKE_UP = [8, 4, 1.1], BRAKE_DOWN = [10];
const CLUTCH_UP = [9], CLUTCH_DOWN = [5];

export interface KeyboardWish { left: boolean; right: boolean; throttle: boolean; brake: boolean; clutch: boolean; handbrake: boolean }

/** Turns on/off keys into the movements of a careful driver's hands and feet. */
export class KeyboardDriver {
  steer = 0; throttle = 0; brake = 0; clutch = 0; handbrake = 0;
  reset(): void { this.steer = this.throttle = this.brake = this.clutch = this.handbrake = 0; }
  /**
   * `slide`: angle, rad, between where the car points and where it goes, positive when it moves to the right of its nose. `yaw`: how fast it turns to the right.
   * With both known, a held key turns the front wheels to just short of their best slip angle, measured from where the front axle is really going.
   * So holding a key is the tightest turn the car can make, in any grip, and the lock comes off by itself when the tail steps out.
   */
  step(dt: number, speed: number, k: KeyboardWish, car: CarFeel, help: number, slide = 0, yaw: number | null = null): void {
    const v = Math.abs(speed), auth = steerAuthority(v, car, help);
    // Catching a slide needs more lock on that side than any corner does.
    const s = v > 4 ? clamp(slide, -0.7, 0.7) / car.steerLock : 0;
    let maxR = clamp01(auth + Math.max(0, s)), maxL = clamp01(auth + Math.max(0, -s)), rest = Math.max(0, Math.abs(s) - 0.052 / car.steerLock) * Math.sign(s) * help * 0.6;
    if (yaw !== null && v > 5) {
      const L = car.wheelbase, a = car.front ?? L * 0.5, b = car.rear ?? L * 0.5, peak = car.peakFront ?? 0.13, tan = Math.tan(clamp(slide, -1.2, 1.2)), front = Math.atan(tan + (yaw * a) / v), tail = Math.atan(tan - (yaw * b) / v) / (car.peakRear ?? 0.13), w = clamp01((v - 5) / 6) * help; // direction the front axle moves in; how far the rear is gone
      // A car can be turned faster than its tyres can bend its path. The nose then runs ahead and the tail follows with a swing, so the lock is eased before that.
      const most = ((car.grip ?? 9) + (car.aero ?? 0) * v * v) / v, ease = (turn: number, gone: number) => EDGE * peak * (1 - 1.4 * clamp01((turn / most - 0.9) * 1.6 * clamp01((gone - 0.2) * 1.6)));
      maxR += (clamp((front + ease(yaw, -tail)) / car.steerLock, -1, 1) - maxR) * w; maxL += (clamp((ease(-yaw, tail) - front) / car.steerLock, -1, 1) - maxL) * w;
      const slip = Math.abs(tail), much = 0.09 + 0.7 * smoothstep(0.75, 1.25, slip); rest = (clamp(front, -much, much) / car.steerLock) * w * Math.max(1, smoothstep(0.3, 1, slip));
    }
    const want = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    // With help on, letting go lets the wheels follow the car, as a real steering wheel would when you loosen your grip, so the turn ends at once and slides are met.
    const target = want > 0 ? maxR : want < 0 ? -maxL : clamp(rest, -1, 1);
    // Time from straight to the limit: quick when parking, calmer at speed. At speed the first quarter comes slowly, so a tap is a small correction and not a lane change.
    const fast = clamp01(v / 40), tIn = 0.26 + 0.16 * fast, tOut = 0.16 + 0.06 * fast, size = Math.max(auth, 0.12), against = want !== 0 && Math.sign(target) !== Math.sign(this.steer) && this.steer !== 0;
    this.steer = this.moveSteer(this.steer, target, dt, [size * 0.25, size * 0.7], [(size * (1.3 - 0.7 * fast)) / tIn, (size * 1.3) / tIn, (size * 0.9) / tIn], (Math.max(Math.abs(this.steer) * 0.6, size) / tOut) * (against ? 1.6 : 1));
    this.throttle = ramp(this.throttle, k.throttle ? 1 : 0, dt, k.throttle ? THROTTLE_KNOTS : NONE, k.throttle ? THROTTLE_UP : THROTTLE_DOWN);
    this.brake = ramp(this.brake, k.brake ? 1 : 0, dt, k.brake ? BRAKE_KNOTS : NONE, k.brake ? BRAKE_UP : BRAKE_DOWN);
    this.clutch = ramp(this.clutch, k.clutch ? 1 : 0, dt, NONE, k.clutch ? CLUTCH_UP : CLUTCH_DOWN);
    this.handbrake = ramp(this.handbrake, k.handbrake ? 1 : 0, dt, NONE, [12]);
  }
  private moveSteer(x: number, to: number, dt: number, knots: readonly number[], rateIn: readonly number[], rateOut: number): number {
    // Coming back through the middle runs at the return rate, then winds on lock with whatever time is left.
    if (x !== 0 && (to === 0 || Math.sign(to) !== Math.sign(x) || Math.abs(to) < Math.abs(x))) {
      const stop = Math.sign(to) === Math.sign(x) ? to : 0, need = Math.abs(x - stop) / rateOut;
      if (need >= dt) return x + Math.sign(stop - x) * rateOut * dt;
      x = stop; dt -= need;
    }
    return to < 0 ? -ramp(-x, -to, dt, knots, rateIn) : ramp(x, to, dt, knots, rateIn);
  }
}

/** Inner and outer dead zone, then a power curve that keeps the centre fine. */
export function stickCurve(x: number, dead: number, gamma: number): number {
  const a = Math.abs(x), t = clamp01((a - dead) / (0.97 - dead));
  return Math.sign(x) * Math.pow(t, gamma);
}
