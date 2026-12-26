// Sport class: fast road cars.
import type { CarSpec } from '../core/types';
import { buildCar } from './build';
import { sportRoad } from './tyres';

/** Track-day tyre: road legal, stickier, a little stiffer. */
const TRACKDAY = { pDx1: 1.32, pDy1: 1.26, pKy1: 23.5, pKx1: 27 };

export const sabrine: CarSpec = buildCar({
  id: 'corvane-sabrine', name: 'Sabrine S', maker: 'Corvane', class: 'sport', year: 2025, price: 62000, rating: 400,
  blurb: 'Straight-six coupe, rear drive. Balanced on the throttle and happy to slide.',
  mass: 1660, wheelbase: 2.78, frontWeight: 0.525, cgHeight: 0.49, trackFront: 1.62, trackRear: 1.6, fuelCapacity: 48,
  steerLock: 0.6, steerRatio: 13.5, ackermann: 0.6, tyres: { front: sportRoad({ radius: 0.342, width: 0.265, fz0: 4300 }), rear: sportRoad({ radius: 0.35, width: 0.295, fz0: 4500 }), compounds: ['road', 'soft', 'medium', 'wet'] },
  front: { freq: 1.8, zetaBump: 0.3, zetaRebound: 0.55, travelBump: 0.07, travelDroop: 0.085, rollCentre: 0.06, anti: 0.2, camber: -1.8, toe: 0.04, camberGain: 0.35 },
  rear: { freq: 1.95, zetaBump: 0.3, zetaRebound: 0.55, travelBump: 0.075, travelDroop: 0.085, rollCentre: 0.1, anti: 0.4, camber: -1.9, toe: 0.12, camberGain: 0.4 },
  rollPerG: 2.0, rollFront: 0.61,
  aero: { area: 2.24, cd: 0.35, clFront: 0.02, clRear: 0.06, groundEffect: 2, refRideHeight: 0.12, wing: { cd: 0.015, clFront: 0.05, clRear: 0.08 }, yawLoss: 0.35 },
  engine: { kind: 'ice', rpm: [0, 1000, 1800, 2700, 3500, 5000, 5800, 6300, 6900, 7400], torque: [120, 280, 470, 590, 600, 595, 560, 520, 450, 350], idle: 800, limiter: 7200, inertia: 0.17, friction: 70, turboLag: 0.25, fuelRate: 0.26, cylinders: 6 },
  gears: { n: 7, first: 62, top: 302, spread: 0.3, final: 3.15, shiftTime: 0.12, efficiency: 0.92, kind: 'sequential' },
  drive: 'RWD', frontTorque: 0, diff: { preload: 70, power: 0.4, coast: 0.25 }, brakes: { maxTorque: 7600, bias: 0.745, discMass: 9, optimalTemp: 320 }, assistsBuiltIn: { abs: true, tc: true },
  body: { style: 'coupe', length: 4.56, width: 1.89, height: 1.38, defaultPaint: '#2b5fa8', accent: '#0f1114' },
});

export const arc: CarSpec = buildCar({
  id: 'lumen-arc', name: 'Arc Quad', maker: 'Lumen', class: 'sport', year: 2026, price: 71000, rating: 430,
  blurb: 'Electric saloon, motors on both axles. Silent, brutal out of slow corners, heavy into them.',
  mass: 2190, wheelbase: 2.94, frontWeight: 0.49, cgHeight: 0.45, trackFront: 1.68, trackRear: 1.67, fuelCapacity: 90,
  steerLock: 0.6, steerRatio: 13, ackermann: 0.6, tyres: { front: sportRoad({ radius: 0.352, width: 0.265, fz0: 5600 }), rear: sportRoad({ radius: 0.356, width: 0.305, fz0: 5700 }), compounds: ['road', 'soft', 'medium', 'wet'] },
  front: { freq: 1.75, zetaBump: 0.3, zetaRebound: 0.55, travelBump: 0.075, travelDroop: 0.09, rollCentre: 0.06, anti: 0.25, camber: -1.6, toe: 0.04, camberGain: 0.35 },
  rear: { freq: 1.9, zetaBump: 0.3, zetaRebound: 0.55, travelBump: 0.08, travelDroop: 0.09, rollCentre: 0.09, anti: 0.4, camber: -1.8, toe: 0.12, camberGain: 0.4 },
  rollPerG: 1.75, rollFront: 0.64,
  aero: { area: 2.36, cd: 0.25, clFront: 0.0, clRear: 0.03, groundEffect: 1.5, refRideHeight: 0.13, wing: { cd: 0.012, clFront: 0.04, clRear: 0.06 }, yawLoss: 0.3 },
  engine: { kind: 'electric', rpm: [0, 2000, 4500, 5600, 7000, 9000, 11000, 13000, 15000, 16500, 17500], torque: [920, 920, 915, 860, 690, 535, 432, 350, 284, 240, 205], idle: 0, limiter: 17000, inertia: 0.09, friction: 60, turboLag: 0, fuelRate: 1.12, cylinders: 0 },
  gears: { n: 1, first: 264, top: 264, spread: 0, final: 8.7, reverse: 1, shiftTime: 0.05, efficiency: 0.95, kind: 'direct' },
  drive: 'AWD', frontTorque: 0.4, diff: { preload: 20, power: 0.2, coast: 0.3 }, brakes: { maxTorque: 9800, bias: 0.7, discMass: 11, optimalTemp: 320 }, assistsBuiltIn: { abs: true, tc: true },
  body: { style: 'ev', length: 4.9, width: 1.95, height: 1.4, defaultPaint: '#c9ced1', accent: '#1b6f73' },
});

export const tramontane: CarSpec = buildCar({
  id: 'vespera-tramontane', name: 'Tramontane', maker: 'Vespera', class: 'sport', year: 2025, price: 185000, rating: 560,
  blurb: 'Mid-engined supercar. Enormous grip, little warning when it runs out.',
  mass: 1480, wheelbase: 2.67, frontWeight: 0.425, cgHeight: 0.43, trackFront: 1.67, trackRear: 1.62, fuelCapacity: 55,
  steerLock: 0.56, steerRatio: 12.5, ackermann: 0.5, tyres: { front: sportRoad({ radius: 0.334, width: 0.255, fz0: 3500 }, TRACKDAY), rear: sportRoad({ radius: 0.355, width: 0.325, fz0: 4900 }, TRACKDAY), compounds: ['road', 'soft', 'medium', 'wet'] },
  front: { freq: 2.05, zetaBump: 0.32, zetaRebound: 0.58, travelBump: 0.06, travelDroop: 0.075, rollCentre: 0.045, anti: 0.25, camber: -2.0, toe: 0.04, camberGain: 0.35 },
  rear: { freq: 2.2, zetaBump: 0.32, zetaRebound: 0.58, travelBump: 0.065, travelDroop: 0.075, rollCentre: 0.08, anti: 0.4, camber: -1.9, toe: 0.15, camberGain: 0.35 },
  rollPerG: 1.45, rollFront: 0.6,
  aero: { area: 2.12, cd: 0.37, clFront: 0.15, clRear: 0.31, groundEffect: 4, refRideHeight: 0.105, wing: { cd: 0.03, clFront: 0.07, clRear: 0.12 }, yawLoss: 0.4 },
  engine: { kind: 'ice', rpm: [0, 1000, 2000, 3000, 4500, 6000, 7000, 7600, 8200, 8600], torque: [150, 330, 560, 740, 770, 765, 715, 665, 590, 480], idle: 900, limiter: 8300, inertia: 0.15, friction: 80, turboLag: 0.3, fuelRate: 0.265, cylinders: 8 },
  gears: { n: 7, first: 72, top: 342, spread: 0.3, final: 3.6, shiftTime: 0.08, efficiency: 0.92, kind: 'sequential' },
  drive: 'RWD', frontTorque: 0, diff: { preload: 90, power: 0.4, coast: 0.45 }, brakes: { maxTorque: 7600, bias: 0.68, discMass: 9, optimalTemp: 420 }, assistsBuiltIn: { abs: true, tc: true },
  body: { style: 'coupe', length: 4.58, width: 1.96, height: 1.2, defaultPaint: '#e2571e', accent: '#101215' },
});
