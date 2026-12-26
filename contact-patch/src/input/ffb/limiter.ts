import { clamp, fin } from '../util';

/** No setting can go past these. */
export const HARD_CAP = 0.8;
export const UNTESTED_CAP = 0.25;
/** Full-scale changes per second. 24 means zero to the cap in about 35 ms: quick enough for kerbs, too slow for a jolt. */
export const MAX_RATE = 24;
export const UNTESTED_RATE = 5;
/** Force fades in over this long after every start, pause or fault. */
export const RAMP_UP = 2.5;
/** No frame for this long and the force fades, then goes to zero. */
export const FRAME_TIMEOUT = 0.15;

/** The last gate before the hardware. Whatever comes in, what goes out is finite, capped, and never jumps. */
export class ForceLimiter {
  out = 0; private level = 0; private fast = 0; private hold = 0; trips = 0;
  /** Back to silence, and the fade-in starts over. */
  reset(): void { this.out = 0; this.level = 0; this.fast = 0; }
  /** Start the fade-in again without dropping the force dead. */
  relax(): void { this.level = 0; }
  get rampedUp(): number { return this.level; }
  step(want: number, dt: number, tested: boolean, active: boolean, velocity = 0): number {
    const d = clamp(fin(dt), 0, 0.05), cap = tested ? HARD_CAP : UNTESTED_CAP, rate = tested ? MAX_RATE : UNTESTED_RATE;
    if (this.hold > 0) { this.hold -= d; active = false; }
    this.level = active ? Math.min(1, this.level + d / RAMP_UP) : Math.max(0, this.level - d * 8);
    const target = active ? clamp(fin(want), -1, 1) * cap * this.level * this.level * (3 - 2 * this.level) : 0;
    this.out = clamp(this.out + clamp(target - this.out, -rate * d, rate * d), -cap, cap);
    if (!Number.isFinite(this.out)) this.out = 0;
    // A wheel whipping round with the motor pushing it along is a runaway, whatever the reason: let go for a moment.
    const v = fin(velocity);
    this.fast = Math.abs(v) > 1400 && v * this.out > 0 && Math.abs(this.out) > 0.08 ? this.fast + d : 0;
    if (this.fast > 0.2) { this.fast = 0; this.hold = 1.5; this.level = 0; this.trips++; }
    return this.out;
  }
}
