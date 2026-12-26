// Turns the numbers an engineer would quote (ride frequency, damping ratio, roll gradient, gear speeds) into a CarSpec,
// so that springs, bars, inertia and ratios of a car always fit its weight.
import type { AxleSuspension, CarSpec, TyreSpec } from '../core/types';
import { G } from '../core/math';

export interface AxleInput {
  /** Undamped natural frequency of the sprung mass on this axle, Hz. */
  freq: number;
  /** Damping ratios in slow bump and rebound. */
  zetaBump: number; zetaRebound: number;
  travelBump: number; travelDroop: number; bumpStop?: number;
  rollCentre: number; anti: number; camber: number /* deg */; toe: number /* deg */; camberGain: number /* deg per 10 mm */;
}
export interface BuildInput extends Omit<CarSpec, 'inertia' | 'suspension' | 'gearbox' | 'halfExtents' | 'boxCentre'> {
  /** Radii of gyration as a share of: width (roll), wheelbase (yaw), length (pitch). */
  gyration?: [number, number, number];
  front: AxleInput; rear: AxleInput;
  /** Body roll in degrees at 1 g and the front share of the roll stiffness. */
  rollPerG: number; rollFront: number;
  /** Speeds at the limiter in first and top gear, km/h; `spread` > 0 packs the high gears closer together. */
  gears: { n: number; first: number; top: number; spread: number; final: number; reverse?: number; shiftTime: number; efficiency: number; kind: CarSpec['gearbox']['kind'] };
}
const r3 = (v: number) => Math.round(v * 1000) / 1000, r2s = (v: number) => { const p = 10 ** (Math.floor(Math.log10(Math.abs(v) || 1)) - 2); return Math.round(v / p) * p; };
const D = Math.PI / 180;

export function buildCar(i: BuildInput): CarSpec {
  const { gyration = [0.36, 0.49, 0.29], front, rear, rollPerG, rollFront, gears, ...rest } = i, L = i.wheelbase, b = i.body;
  const axle = (a: AxleInput, share: number, t: TyreSpec, track: number, kPhi: number): AxleSuspension => {
    const corner = Math.max(40, (i.mass * share) / 2 - t.mass), w = 2 * Math.PI * a.freq, spring = r2s(corner * w * w), crit = 2 * Math.sqrt(spring * corner);
    return {
      spring, bump: r2s(a.zetaBump * crit), rebound: r2s(a.zetaRebound * crit), arb: Math.max(0, r2s((kPhi * 2) / (track * track) - spring)),
      travelBump: a.travelBump, travelDroop: a.travelDroop, bumpStop: a.bumpStop ?? r2s(spring * 6), rollCentre: a.rollCentre, antiDive: a.anti,
      camber: r3(a.camber * D), toe: Math.round(a.toe * D * 1e5) / 1e5, camberGain: r3((a.camberGain * D) / 0.01),
    };
  };
  const hr = front.rollCentre * i.frontWeight + rear.rollCentre * (1 - i.frontWeight), kRoll = (i.mass * G * (i.cgHeight - hr)) / (rollPerG * D);
  const f = axle(front, i.frontWeight, i.tyres.front, i.trackFront, kRoll * rollFront), r = axle(rear, 1 - i.frontWeight, i.tyres.rear, i.trackRear, kRoll * (1 - rollFront));
  // Gear speeds: geometric steps that shrink toward the top
  const R = i.drive === 'FWD' ? i.tyres.front.radius : i.tyres.rear.radius, wl = (i.engine.limiter * Math.PI) / 30, tot = (kmh: number) => (wl * R * 3.6) / kmh, n = gears.n, ratios: number[] = [];
  let acc = 0; const steps: number[] = []; for (let k = 0; k < n - 1; k++) { const s = 1 + gears.spread * (1 - (2 * k) / Math.max(1, n - 2)); steps.push(s); acc += s; }
  let q = 0; for (let k = 0; k < n; k++) { const v = gears.first * Math.pow(gears.top / gears.first, n > 1 ? q / acc : 0); ratios.push(r3(tot(n > 1 ? v : gears.top) / gears.final)); q += steps[k] ?? 0; }
  const m = i.mass, rad = (s: number, base: number) => r2s(m * (s * base) ** 2), floor = i.aero.refRideHeight, hy = (b.height - floor) / 2;
  return {
    ...rest, inertia: { x: rad(gyration[0], b.width), y: rad(gyration[1], L), z: rad(gyration[2], b.length) },
    halfExtents: { x: b.length / 2, y: hy, z: b.width / 2 },
    // Overhangs: the body box is centred between the axles, give or take the style
    boxCentre: { x: r3(L * (0.5 - i.frontWeight) + (b.style === 'formula' ? 0.05 : b.style === 'proto' ? 0.08 : 0)), y: Math.round((floor + hy - i.cgHeight) * 1e5) / 1e5, z: 0 },
    suspension: { front: f, rear: r },
    gearbox: { ratios, reverse: gears.reverse ?? r3(ratios[0] * 0.95), final: gears.final, shiftTime: gears.shiftTime, efficiency: gears.efficiency, kind: gears.kind },
  };
}
