// What the wheels feel, boiled down to the numbers force feedback and vibration work with.
import { clamp01 } from '../core/math';
import { Surface, type CarState, type SimEvent } from '../core/types';
import type { FfbInput } from '../input/index';

/** How rough each surface is to a hand on the wheel, 0..1. Index = SurfaceId. */
const ROUGH = [0.08, 0.14, 0.12, 0.75, 1, 0.85, 0.06, 0.1, 0.5, 0.9];
export const makeFfbInput = (): FfbInput => ({ steerTorque: 0, speed: 0, roadShake: 0, kerb: 0, slipFront: 0, impact: 0, engineRpm: 0, paused: true });
/** Fills `o` from the car as it is now. The front wheels count most: they are the ones the rack is tied to. */
export function readFeel(c: CarState, events: readonly SimEvent[], car: number, mass: number, paused: boolean, o: FfbInput): FfbInput {
  let kerb = 0, rough = 0, slip = 0, bump = 0, weight = 0;
  for (let i = 0; i < 4; i++) {
    const w = c.wheels[i], k = i < 2 ? 1 : 0.35; if (!w.contact) continue; weight += k; rough += k * (ROUGH[w.surface] ?? 0.1); if (w.surface === Surface.Kerb) kerb += k * 0.7; bump = Math.max(bump, k * Math.abs(w.travelVel)); if (i < 2) slip = Math.max(slip, w.slip);
  }
  const v = Math.abs(c.speed), roll = clamp01(v / 6);
  o.steerTorque = c.steerTorque; o.speed = v; o.engineRpm = c.rpm; o.paused = paused; o.slipFront = slip; o.kerb = clamp01(kerb) * roll;
  // Suspension speed carries the real bumps; 0.5 m/s at a wheel is a hard knock
  o.roadShake = clamp01((weight ? rough / weight : 0) * 0.7 + bump * 0.8) * roll; o.impact = 0;
  for (const e of events) if (e.type === 'hit' && (e.car === car || e.other === car)) o.impact = Math.max(o.impact, clamp01(e.impulse / mass / 7)); else if (e.type === 'bottom' && e.car === car) o.impact = Math.max(o.impact, e.strength * 0.4);
  return o;
}
