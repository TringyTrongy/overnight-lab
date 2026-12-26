// Club class: everyday cars you can learn on.
import type { CarSpec } from '../core/types';
import { buildCar } from './build';
import { clubRoad } from './tyres';

/** Seventies-pattern tyre: less grip, softer, slides progressively. */
const CLASSIC = { pDx1: 0.92, pDy1: 0.93, pKy1: 17, pKx1: 19 };
const CLASSIC_REAR = { ...CLASSIC, pDy1: 0.95, pKy1: 20 };

const kiteT = clubRoad({ radius: 0.315, width: 0.225, fz0: 3400 });
export const kite: CarSpec = buildCar({
  id: 'tamarin-kite', name: 'Kite R16', maker: 'Tamarin', class: 'club', year: 2024, price: 18000, rating: 210,
  blurb: 'Front-drive hot hatch. Tucks its nose in when you lift, forgives almost everything.',
  mass: 1240, wheelbase: 2.56, frontWeight: 0.62, cgHeight: 0.52, trackFront: 1.53, trackRear: 1.51, fuelCapacity: 34,
  steerLock: 0.62, steerRatio: 13.5, ackermann: 0.6, tyres: { front: kiteT, rear: kiteT, compounds: ['road', 'soft', 'wet'] },
  front: { freq: 1.65, zetaBump: 0.28, zetaRebound: 0.5, travelBump: 0.075, travelDroop: 0.09, rollCentre: 0.06, anti: 0.15, camber: -1.4, toe: 0, camberGain: 0.25 },
  rear: { freq: 1.85, zetaBump: 0.28, zetaRebound: 0.5, travelBump: 0.08, travelDroop: 0.09, rollCentre: 0.12, anti: 0.25, camber: -1.6, toe: 0.1, camberGain: 0.2 },
  rollPerG: 2.6, rollFront: 0.44,
  aero: { area: 2.18, cd: 0.33, clFront: -0.02, clRear: 0.02, groundEffect: 1, refRideHeight: 0.13, wing: { cd: 0.01, clFront: 0.03, clRear: 0.05 }, yawLoss: 0.3 },
  engine: { kind: 'ice', rpm: [0, 1000, 1600, 2000, 3000, 4500, 5400, 6000, 6500, 7000], torque: [80, 150, 235, 272, 280, 278, 262, 238, 208, 160], idle: 850, limiter: 6800, inertia: 0.14, friction: 46, turboLag: 0.28, fuelRate: 0.27, cylinders: 4 },
  gears: { n: 6, first: 55, top: 248, spread: 0.25, final: 3.9, shiftTime: 0.24, efficiency: 0.92, kind: 'h' },
  drive: 'FWD', frontTorque: 1, diff: { preload: 40, power: 0.28, coast: 0.12 }, brakes: { maxTorque: 5200, bias: 0.8, discMass: 6.5, optimalTemp: 260 }, assistsBuiltIn: { abs: true, tc: true },
  body: { style: 'hatch', length: 4.02, width: 1.76, height: 1.44, defaultPaint: '#d9a21b', accent: '#15181c' },
});

const wispT = clubRoad({ radius: 0.303, width: 0.205, fz0: 2800 });
export const wisp: CarSpec = buildCar({
  id: 'wrenfield-wisp', name: 'Wisp 20', maker: 'Wrenfield', class: 'club', year: 2022, price: 21000, rating: 215,
  blurb: 'Light rear-drive roadster with a proper gear lever. Slow in, fast out, big grin.',
  mass: 1080, wheelbase: 2.31, frontWeight: 0.51, cgHeight: 0.46, trackFront: 1.5, trackRear: 1.51, fuelCapacity: 32,
  steerLock: 0.62, steerRatio: 13, ackermann: 0.6, tyres: { front: wispT, rear: wispT, compounds: ['road', 'soft', 'wet'] },
  front: { freq: 1.65, zetaBump: 0.28, zetaRebound: 0.52, travelBump: 0.07, travelDroop: 0.085, rollCentre: 0.07, anti: 0.15, camber: -1.2, toe: 0.05, camberGain: 0.4 },
  rear: { freq: 1.8, zetaBump: 0.28, zetaRebound: 0.52, travelBump: 0.075, travelDroop: 0.085, rollCentre: 0.1, anti: 0.3, camber: -1.8, toe: 0.2, camberGain: 0.4 },
  rollPerG: 2.7, rollFront: 0.7,
  aero: { area: 1.86, cd: 0.36, clFront: -0.02, clRear: -0.01, groundEffect: 1, refRideHeight: 0.13, wing: { cd: 0.01, clFront: 0.03, clRear: 0.05 }, yawLoss: 0.3 },
  engine: { kind: 'ice', rpm: [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 7500, 8000], torque: [70, 135, 172, 192, 205, 203, 198, 185, 170, 140], idle: 850, limiter: 7600, inertia: 0.1, friction: 42, turboLag: 0, fuelRate: 0.27, cylinders: 4 },
  gears: { n: 6, first: 58, top: 232, spread: 0.2, final: 2.87, shiftTime: 0.24, efficiency: 0.92, kind: 'h' },
  drive: 'RWD', frontTorque: 0, diff: { preload: 45, power: 0.35, coast: 0.2 }, brakes: { maxTorque: 4200, bias: 0.77, discMass: 5.5, optimalTemp: 260 }, assistsBuiltIn: { abs: true, tc: true },
  body: { style: 'roadster', length: 3.92, width: 1.74, height: 1.23, defaultPaint: '#b8322a', accent: '#e8e4da' },
});

const stallF = clubRoad({ radius: 0.335, width: 0.225, fz0: 4200 }, CLASSIC);
export const stallard: CarSpec = buildCar({
  id: 'dunmore-stallard', name: 'Stallard 428', maker: 'Dunmore', class: 'club', year: 1970, price: 26000, rating: 235,
  blurb: 'Seven litres, four gears and no computers. The straight is easy. The corner is up to you.',
  mass: 1590, wheelbase: 2.74, frontWeight: 0.56, cgHeight: 0.55, trackFront: 1.53, trackRear: 1.51, fuelCapacity: 55,
  steerLock: 0.6, steerRatio: 17, ackermann: 0.5, tyres: { front: stallF, rear: clubRoad({ radius: 0.34, width: 0.255, fz0: 4000 }, CLASSIC_REAR), compounds: ['road', 'wet'] },
  front: { freq: 1.4, zetaBump: 0.24, zetaRebound: 0.42, travelBump: 0.085, travelDroop: 0.1, rollCentre: 0.05, anti: 0.1, camber: -0.8, toe: 0.08, camberGain: 0.35 },
  rear: { freq: 1.45, zetaBump: 0.24, zetaRebound: 0.42, travelBump: 0.09, travelDroop: 0.1, rollCentre: 0.24, anti: 0.35, camber: -0.4, toe: 0.12, camberGain: 0 },
  rollPerG: 4.2, rollFront: 0.66,
  aero: { area: 2.15, cd: 0.45, clFront: -0.12, clRear: -0.02, groundEffect: 0, refRideHeight: 0.15, wing: { cd: 0.01, clFront: 0.04, clRear: 0.05 }, yawLoss: 0.2 },
  engine: { kind: 'ice', rpm: [0, 800, 1500, 2500, 3200, 4000, 5000, 5500, 6000, 6400], torque: [180, 420, 520, 585, 600, 585, 530, 485, 420, 330], idle: 750, limiter: 6000, inertia: 0.3, friction: 95, turboLag: 0, fuelRate: 0.32, cylinders: 8 },
  gears: { n: 4, first: 82, top: 248, spread: 0.05, final: 3.25, shiftTime: 0.32, efficiency: 0.88, kind: 'h' },
  drive: 'RWD', frontTorque: 0, diff: { preload: 90, power: 0.3, coast: 0.3 }, brakes: { maxTorque: 6000, bias: 0.75, discMass: 7.5, optimalTemp: 240 }, assistsBuiltIn: { abs: false, tc: false },
  body: { style: 'coupe', length: 4.72, width: 1.84, height: 1.3, defaultPaint: '#1f4d3a', accent: '#e9e2cf' },
});
