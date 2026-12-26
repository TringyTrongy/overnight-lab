// Racing cars: GT, prototype and single-seaters.
import type { CarSpec } from '../core/types';
import { buildCar } from './build';
import { formulaSlick, gtSlick, protoSlick } from './tyres';

/** Junior single-seater control tyre: hard-wearing, less grip than the top formula. */
const JUNIOR = { pDx1: 1.55, pDy1: 1.5, pKx1: 38, pKy1: 34, wearRate: 0.6, optimalTemp: 82, tempWindow: 20, mass: 11, inertia: 0.42 };

export const bulwark: CarSpec = buildCar({
  id: 'brannock-bulwark-gt', name: 'Bulwark GT', maker: 'Brannock', class: 'gt', year: 2025, price: 320000, rating: 690,
  blurb: 'Front-engined V8 racer. Long, stable, strong on the brakes, kind to its rear tyres.',
  mass: 1345, wheelbase: 2.83, frontWeight: 0.5, cgHeight: 0.42, trackFront: 1.69, trackRear: 1.67, fuelCapacity: 88,
  steerLock: 0.45, steerRatio: 13, ackermann: 0.35, tyres: { front: gtSlick({ radius: 0.345, width: 0.3, fz0: 4200 }), rear: gtSlick({ radius: 0.355, width: 0.31, fz0: 4200 }), compounds: ['soft', 'medium', 'hard', 'wet'] },
  front: { freq: 3.1, zetaBump: 0.38, zetaRebound: 0.65, travelBump: 0.04, travelDroop: 0.05, rollCentre: 0.035, anti: 0.25, camber: -3.2, toe: -0.05, camberGain: 0.25 },
  rear: { freq: 3.2, zetaBump: 0.38, zetaRebound: 0.65, travelBump: 0.045, travelDroop: 0.055, rollCentre: 0.07, anti: 0.35, camber: -2.4, toe: 0.15, camberGain: 0.25 },
  rollPerG: 0.58, rollFront: 0.61,
  aero: { area: 2.15, cd: 0.54, clFront: 0.72, clRear: 0.84, groundEffect: 7, refRideHeight: 0.07, wing: { cd: 0.05, clFront: 0.12, clRear: 0.2 }, yawLoss: 0.45 },
  engine: { kind: 'ice', rpm: [0, 1500, 2500, 3500, 4500, 5500, 6500, 7200, 7600, 8000], torque: [200, 420, 540, 610, 645, 650, 612, 555, 505, 430], idle: 1100, limiter: 7500, inertia: 0.14, friction: 85, turboLag: 0, fuelRate: 0.29, cylinders: 8 },
  gears: { n: 6, first: 98, top: 290, spread: 0.2, final: 3.3, shiftTime: 0.055, efficiency: 0.92, kind: 'sequential' },
  drive: 'RWD', frontTorque: 0, diff: { preload: 130, power: 0.45, coast: 0.6 }, brakes: { maxTorque: 9600, bias: 0.715, discMass: 10.5, optimalTemp: 480 }, assistsBuiltIn: { abs: true, tc: true },
  body: { style: 'gt', length: 4.75, width: 2.03, height: 1.22, defaultPaint: '#1c3f8f', accent: '#f0c419' },
});

export const tramontaneGt: CarSpec = buildCar({
  id: 'vespera-tramontane-gt', name: 'Tramontane GT', maker: 'Vespera', class: 'gt', year: 2025, price: 340000, rating: 695,
  blurb: 'Mid-engined turbo racer. Sharper turn-in and better traction than its rival, less mercy at the limit.',
  mass: 1325, wheelbase: 2.68, frontWeight: 0.435, cgHeight: 0.4, trackFront: 1.69, trackRear: 1.66, fuelCapacity: 88,
  steerLock: 0.45, steerRatio: 12.5, ackermann: 0.35, tyres: { front: gtSlick({ radius: 0.34, width: 0.3, fz0: 3700 }), rear: gtSlick({ radius: 0.355, width: 0.32, fz0: 4900 }), compounds: ['soft', 'medium', 'hard', 'wet'] },
  front: { freq: 3.2, zetaBump: 0.38, zetaRebound: 0.65, travelBump: 0.038, travelDroop: 0.05, rollCentre: 0.03, anti: 0.25, camber: -3.2, toe: -0.05, camberGain: 0.25 },
  rear: { freq: 3.2, zetaBump: 0.38, zetaRebound: 0.65, travelBump: 0.045, travelDroop: 0.055, rollCentre: 0.06, anti: 0.35, camber: -2.4, toe: 0.15, camberGain: 0.25 },
  rollPerG: 0.55, rollFront: 0.59,
  aero: { area: 2.1, cd: 0.53, clFront: 0.65, clRear: 0.93, groundEffect: 8, refRideHeight: 0.065, wing: { cd: 0.05, clFront: 0.12, clRear: 0.2 }, yawLoss: 0.5 },
  engine: { kind: 'ice', rpm: [0, 1500, 2500, 3500, 4500, 5500, 6300, 7000, 7500, 8000], torque: [170, 340, 520, 640, 680, 675, 625, 550, 490, 410], idle: 1200, limiter: 7600, inertia: 0.11, friction: 72, turboLag: 0.14, fuelRate: 0.275, cylinders: 6 },
  gears: { n: 6, first: 95, top: 292, spread: 0.2, final: 3.4, shiftTime: 0.05, efficiency: 0.92, kind: 'sequential' },
  drive: 'RWD', frontTorque: 0, diff: { preload: 130, power: 0.42, coast: 0.6 }, brakes: { maxTorque: 9400, bias: 0.68, discMass: 10.5, optimalTemp: 480 }, assistsBuiltIn: { abs: true, tc: true },
  body: { style: 'gt', length: 4.62, width: 2.04, height: 1.17, defaultPaint: '#c4261d', accent: '#f2f2ee' },
});

export const nightjar: CarSpec = buildCar({
  id: 'meridian-nightjar', name: 'Nightjar P1', maker: 'Meridian', class: 'proto', year: 2026, price: 780000, rating: 850,
  blurb: 'Closed prototype for long nights. Corners faster the faster you go.',
  mass: 1010, wheelbase: 3.05, frontWeight: 0.47, cgHeight: 0.32, trackFront: 1.62, trackRear: 1.6, fuelCapacity: 65,
  steerLock: 0.38, steerRatio: 11.5, ackermann: 0.25, tyres: { front: protoSlick({ radius: 0.34, width: 0.31, fz0: 4400 }), rear: protoSlick({ radius: 0.355, width: 0.33, fz0: 4900 }), compounds: ['soft', 'medium', 'hard', 'wet'] },
  front: { freq: 5.0, zetaBump: 0.42, zetaRebound: 0.68, travelBump: 0.03, travelDroop: 0.04, rollCentre: 0.02, anti: 0.3, camber: -2.6, toe: -0.05, camberGain: 0.2 },
  rear: { freq: 5.1, zetaBump: 0.42, zetaRebound: 0.68, travelBump: 0.035, travelDroop: 0.045, rollCentre: 0.04, anti: 0.4, camber: -1.8, toe: 0.12, camberGain: 0.2 },
  rollPerG: 0.21, rollFront: 0.57,
  aero: { area: 1.85, cd: 0.6, clFront: 1.14, clRear: 1.44, groundEffect: 11, refRideHeight: 0.055, wing: { cd: 0.055, clFront: 0.16, clRear: 0.26 }, yawLoss: 0.55 },
  engine: { kind: 'ice', rpm: [0, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 8600, 9000], torque: [180, 420, 600, 700, 730, 725, 690, 625, 565, 500], idle: 1500, limiter: 8500, inertia: 0.08, friction: 55, turboLag: 0.1, fuelRate: 0.25, cylinders: 6 },
  gears: { n: 7, first: 100, top: 338, spread: 0.2, final: 3.2, shiftTime: 0.035, efficiency: 0.93, kind: 'sequential' },
  drive: 'RWD', frontTorque: 0, diff: { preload: 120, power: 0.4, coast: 0.6 }, brakes: { maxTorque: 11200, bias: 0.665, discMass: 7, optimalTemp: 520 }, assistsBuiltIn: { abs: false, tc: true },
  body: { style: 'proto', length: 4.9, width: 1.95, height: 1.05, defaultPaint: '#0e6e5c', accent: '#f4b000' },
});

export const linnet: CarSpec = buildCar({
  id: 'linnet-fj4', name: 'FJ4', maker: 'Linnet', class: 'formula', year: 2025, price: 95000, rating: 540,
  blurb: 'Junior single-seater. Little power, no assists: every tenth is yours.',
  mass: 640, wheelbase: 2.8, frontWeight: 0.44, cgHeight: 0.31, trackFront: 1.54, trackRear: 1.5, fuelCapacity: 32,
  steerLock: 0.35, steerRatio: 11, ackermann: 0.25, tyres: { front: formulaSlick({ radius: 0.285, width: 0.2, fz0: 1800 }, JUNIOR), rear: formulaSlick({ radius: 0.29, width: 0.25, fz0: 2300 }, JUNIOR), compounds: ['soft', 'medium', 'wet'] },
  front: { freq: 4.4, zetaBump: 0.4, zetaRebound: 0.65, travelBump: 0.032, travelDroop: 0.045, rollCentre: 0.02, anti: 0.15, camber: -2.8, toe: -0.08, camberGain: 0.25 },
  rear: { freq: 4.3, zetaBump: 0.4, zetaRebound: 0.65, travelBump: 0.04, travelDroop: 0.05, rollCentre: 0.045, anti: 0.3, camber: -1.8, toe: 0.1, camberGain: 0.25 },
  rollPerG: 0.28, rollFront: 0.54,
  aero: { area: 1.2, cd: 0.68, clFront: 0.76, clRear: 1.0, groundEffect: 7, refRideHeight: 0.045, wing: { cd: 0.07, clFront: 0.16, clRear: 0.22 }, yawLoss: 0.4 },
  engine: { kind: 'ice', rpm: [0, 1500, 2500, 3500, 4500, 5500, 6200, 6800, 7200, 7600], torque: [70, 150, 210, 258, 270, 268, 252, 228, 200, 160], idle: 1200, limiter: 7100, inertia: 0.06, friction: 34, turboLag: 0.12, fuelRate: 0.27, cylinders: 4 },
  gears: { n: 6, first: 82, top: 246, spread: 0.2, final: 3.1, shiftTime: 0.05, efficiency: 0.92, kind: 'sequential' },
  drive: 'RWD', frontTorque: 0, diff: { preload: 55, power: 0.35, coast: 0.5 }, brakes: { maxTorque: 4300, bias: 0.66, discMass: 4.5, optimalTemp: 350 }, assistsBuiltIn: { abs: false, tc: false },
  body: { style: 'formula', length: 4.45, width: 1.78, height: 0.98, defaultPaint: '#e9e6df', accent: '#1d64b5' },
});

export const oriole: CarSpec = buildCar({
  id: 'oriole-or12', name: 'OR-12', maker: 'Oriole', class: 'formula', year: 2026, price: 2400000, rating: 1000,
  blurb: 'A thousand horsepower and more downforce than weight. Trust it, then trust it more.',
  mass: 785, wheelbase: 3.45, frontWeight: 0.455, cgHeight: 0.29, trackFront: 1.62, trackRear: 1.56, fuelCapacity: 95,
  steerLock: 0.36, steerRatio: 10.5, ackermann: 0.2, tyres: { front: formulaSlick({ radius: 0.345, width: 0.3, fz0: 4300 }, { mass: 18 }), rear: formulaSlick({ radius: 0.355, width: 0.38, fz0: 5000 }, { mass: 21 }), compounds: ['soft', 'medium', 'hard', 'wet'] },
  front: { freq: 6.3, zetaBump: 0.42, zetaRebound: 0.68, travelBump: 0.028, travelDroop: 0.035, rollCentre: 0.015, anti: 0.25, camber: -3.0, toe: -0.08, camberGain: 0.2 },
  rear: { freq: 6.3, zetaBump: 0.42, zetaRebound: 0.68, travelBump: 0.036, travelDroop: 0.045, rollCentre: 0.035, anti: 0.4, camber: -1.6, toe: 0.1, camberGain: 0.2 },
  rollPerG: 0.13, rollFront: 0.53,
  aero: { area: 1.5, cd: 0.83, clFront: 1.56, clRear: 2.04, groundEffect: 12, refRideHeight: 0.055, wing: { cd: 0.09, clFront: 0.22, clRear: 0.32 }, yawLoss: 0.55 },
  engine: { kind: 'ice', rpm: [0, 3000, 5000, 7000, 8500, 10000, 10800, 11500, 12200, 12800], torque: [180, 380, 560, 680, 712, 700, 665, 620, 560, 480], idle: 3000, limiter: 12000, inertia: 0.045, friction: 60, turboLag: 0.06, fuelRate: 0.19, cylinders: 6 },
  gears: { n: 8, first: 105, top: 352, spread: 0.15, final: 4.6, shiftTime: 0.025, efficiency: 0.94, kind: 'sequential' },
  drive: 'RWD', frontTorque: 0, diff: { preload: 110, power: 0.4, coast: 0.6 }, brakes: { maxTorque: 14500, bias: 0.655, discMass: 5.5, optimalTemp: 600 }, assistsBuiltIn: { abs: false, tc: false },
  body: { style: 'formula', length: 5.45, width: 1.95, height: 0.97, defaultPaint: '#16181d', accent: '#ff7a1a' },
});
