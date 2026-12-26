// What the keyboard and stick helpers need to know about a car: how far its wheels turn, and how much steering its tyres can use.
import { G } from '../core/math';
import type { CarSetup, CarSpec } from '../core/types';
import { peakSlipAngle, understeerGradient } from '../physics/tyre';
import { defaultSetup } from './setup';

export interface CarFeelData { steerLock: number; steerRatio: number; wheelbase: number; /** CG to the front and rear axle, m. */ front: number; rear: number; /** Slip angles of best grip, rad. */ peakFront: number; peakRear: number; /** Cornering at low speed, m/s^2, and what downforce adds, 1/m: a = grip + aero v^2. */ grip: number; aero: number; /** Understeer at low speed, rad s^2/m; it falls with the root of the load. */ under: number }
/** For `input.setCar(carFeel(spec, setup))`, once when a car is chosen. */
export function carFeel(spec: CarSpec, setup: CarSetup = defaultSetup(spec)): CarFeelData {
  const t = spec.tyres, mu = 0.93 * Math.min(t.front.pDy1, t.rear.pDy1) * (setup.compound === 'soft' ? 1.04 : setup.compound === 'hard' ? 0.965 : 1);
  return { under: understeerGradient(spec), steerLock: spec.steerLock, steerRatio: spec.steerRatio, wheelbase: spec.wheelbase, front: (1 - spec.frontWeight) * spec.wheelbase, rear: spec.frontWeight * spec.wheelbase, peakFront: peakSlipAngle(t.front), peakRear: peakSlipAngle(t.rear), grip: mu * G, aero: (mu * 0.6 * spec.aero.area * Math.max(0, spec.aero.clFront + spec.aero.clRear)) / (spec.mass + setup.fuel) };
}
