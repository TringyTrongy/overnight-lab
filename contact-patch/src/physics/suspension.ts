// One suspension corner: spring, digressive damper, bump and droop stops. All rates are at the wheel.
import { G } from '../core/math';
import type { AxleSuspension } from '../core/types';

/** Damper speed at which the valves open, m/s, and the share of the slow rate left above it. */
const KNEE = 0.14, FAST = 0.42;

export class Axle {
  /** N/m, N s/m. */
  spring = 0; bump = 0; rebound = 0; arb = 0; stop = 0;
  /** Spring preload = sprung load of one wheel at rest, N. */
  preload = 0;
  up = 0; down = 0;                 // travel from static to the stops, m
  /** Vertical link force per newton of side force at a wheel (roll centre height / half track). */
  jackLat = 0;
  /** Vertical link force on the body per newton of forward tyre force, when pulling back and when driving. */
  jackBrake = 0; jackDrive = 0;

  set(a: AxleSuspension, spring: number, bump: number, rebound: number, arb: number, ride: number, track: number): void {
    this.spring = spring; this.bump = bump; this.rebound = rebound; this.arb = arb; this.stop = a.bumpStop;
    this.up = Math.max(0.012, a.travelBump + ride); this.down = Math.max(0.012, a.travelDroop - ride); // travel is measured from static, so a lowered car has less bump travel left
    this.jackLat = a.rollCentre / (track / 2);
  }
  /** Force pushing the body up and the wheel down, N. x: travel (bump +), v: its rate, other: travel of the opposite wheel. */
  force(x: number, v: number, other: number): number {
    let s = this.preload + this.spring * x; if (s < 0) s = 0;          // a coil spring cannot pull
    const a = v < 0 ? -v : v, c = v < 0 ? this.rebound : this.bump, d = a < KNEE ? c * a : c * (KNEE + FAST * (a - KNEE));
    let f = s + (v < 0 ? -d : d) + this.arb * 0.5 * (x - other);
    if (x > this.up) { const e = x - this.up; f += this.stop * e * (1 + 25 * (e < 0.06 ? e : 0.06)) + (v > 0 ? 0.6 * this.bump * v : 0); } // rubber gets harder as it is squeezed
    else if (x < -this.down) f += this.stop * (x + this.down);
    return f;
  }
}

/** Undamped ride frequency in Hz of a corner carrying `sprungLoad` N on `spring` N/m. */
export const rideFrequency = (spring: number, sprungLoad: number) => Math.sqrt((spring * G) / sprungLoad) / (2 * Math.PI);
