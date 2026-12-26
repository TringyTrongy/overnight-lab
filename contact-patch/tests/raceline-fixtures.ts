import type { AxleSuspension, CarSetup, CarSpec, TrackDef, TyreSpec } from '../src/core/types';
import { testOval } from './fixtures';
type P = [x: number, z: number, y?: number, w?: number, bank?: number];
export const circuit = (id: string, pts: P[], over: Partial<TrackDef> = {}): TrackDef => ({ ...testOval(), id, points: pts.map(([x, z, y = 0, w = 6, bank = 0]) => ({ x, z, y, wl: w, wr: w, bank })), startU: 0.1, sectors: [pts.length / 3, (pts.length * 2) / 3], pit: undefined, autoKerbs: true, ...over });
/** Circle driven to the left (towards -Z from +X). */
export const circle = (R: number, bank = 0, w = 6): TrackDef => circuit('circle', Array.from({ length: 24 }, (_, i) => [R * Math.cos((-i * Math.PI) / 12), R * Math.sin((-i * Math.PI) / 12), 0, w, bank] as P), { autoKerbs: false });
/** Rounded shape from straight edges and corner radii: exact arcs sampled densely. Vertices in driving order. */
export function rounded(id: string, V: [x: number, z: number, r: number][], w = 6, over: Partial<TrackDef> = {}): TrackDef {
  const pts: P[] = [], n = V.length;
  const straight = (ax: number, az: number, bx: number, bz: number) => { const L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(L / 35)); for (let i = 1; i < m; i++) pts.push([ax + ((bx - ax) * i) / m, az + ((bz - az) * i) / m, 0, w]); };
  const ends = V.map(([x, z, r], i) => { const a = V[(i + n - 1) % n], b = V[(i + 1) % n], ux = x - a[0], uz = z - a[1], vx = b[0] - x, vz = b[1] - z, lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz), cr = (ux * vz - uz * vx) / (lu * lv), th = Math.atan2(cr, (ux * vx + uz * vz) / (lu * lv)), t = r * Math.tan(Math.abs(th) / 2); return { inx: x - (ux / lu) * t, inz: z - (uz / lu) * t, outx: x + (vx / lv) * t, outz: z + (vz / lv) * t, th, r, dx: ux / lu, dz: uz / lu }; });
  for (let i = 0; i < n; i++) {
    const c = ends[i], sg = Math.sign(c.th), cx = c.inx - sg * c.dz * c.r, cz = c.inz + sg * c.dx * c.r, m = Math.max(3, Math.ceil((Math.abs(c.th) * c.r) / 9)); // turn towards +90 degrees when sg > 0
    for (let q = 0; q <= m; q++) { const a = (c.th * q) / m, rx = c.inx - cx, rz = c.inz - cz; pts.push([cx + rx * Math.cos(a) - rz * Math.sin(a), cz + rx * Math.sin(a) + rz * Math.cos(a), 0, w]); }
    const b = ends[(i + 1) % n]; straight(c.outx, c.outz, b.inx, b.inz);
  }
  return circuit(id, pts, over);
}
/** About 5 km with a hairpin, a chicane, fast bends and hills. */
export const bigCircuit = (): TrackDef => { const d = rounded('big', [[0, 0, 60], [1150, 60, 90], [1230, 420, 30], [900, 380, 45], [820, 620, 60], [1050, 760, 14], [560, 900, 120], [420, 620, 70], [250, 780, 40], [60, 700, 35], [-160, 860, 60], [-420, 420, 160], [-250, 200, 25], [-300, -40, 50]], 6); d.points.forEach((p, i) => { p.y = 9 * Math.sin((i / d.points.length) * 6 * Math.PI); }); return d; };

const tyre = (o: Partial<TyreSpec> = {}): TyreSpec => ({ radius: 0.33, width: 0.26, mass: 20, inertia: 1.2, verticalRate: 250000, verticalDamping: 400, fz0: 3500, pDx1: 1.35, pDx2: -0.1, pDy1: 1.3, pDy2: -0.12, pDy3: 0, pCx: 1.6, pCy: 1.4, pEx: 0, pEy: 0, pKx1: 22, pKx2: 0, pKy1: 22, pKy2: 1.6, pKy3: 0, pVy: 0, trail: 0.03, relaxLong: 0.1, relaxLat: 0.4, optimalTemp: 90, tempWindow: 25, optimalPressure: 190, wearRate: 1, ...o });
const axle = (spring: number, arb: number): AxleSuspension => ({ spring, bump: 3000, rebound: 5000, arb, travelBump: 0.07, travelDroop: 0.08, bumpStop: 2e5, rollCentre: 0.06, antiDive: 0.2, camber: -0.03, toe: 0, camberGain: 0.5 });
export const testCar = (o: { downforce?: number; mass?: number } = {}): CarSpec => ({
  id: 'line-test', name: 'Line test', maker: '', class: 'gt', blurb: '', year: 2026, price: 0, mass: o.mass ?? 1300, inertia: { x: 500, y: 1900, z: 1700 }, halfExtents: { x: 2.2, y: 0.6, z: 0.95 }, boxCentre: { x: 0, y: 0.1, z: 0 },
  wheelbase: 2.6, frontWeight: 0.47, cgHeight: 0.42, trackFront: 1.62, trackRear: 1.6, fuelCapacity: 80, steerLock: 0.5, steerRatio: 13, ackermann: 0.5, tyres: { front: tyre(), rear: tyre({ fz0: 4000 }), compounds: ['medium', 'wet'] }, suspension: { front: axle(90000, 40000), rear: axle(90000, 25000) },
  aero: { area: 2, cd: 0.5, clFront: o.downforce ?? 0.7, clRear: (o.downforce ?? 0.7) * 1.3, groundEffect: 0, refRideHeight: 0.07, wing: { cd: 0.06, clFront: 0.2, clRear: 0.3 }, yawLoss: 0.2 },
  engine: { kind: 'ice', rpm: [1000, 3000, 5000, 7000, 8500], torque: [300, 420, 500, 480, 420], idle: 1000, limiter: 8500, inertia: 0.12, friction: 60, turboLag: 0, fuelRate: 0.28, cylinders: 8 },
  gearbox: { ratios: [3.0, 2.2, 1.7, 1.38, 1.15, 0.98], reverse: 3, final: 3.4, shiftTime: 0.06, efficiency: 0.93, kind: 'sequential' }, drive: 'RWD', frontTorque: 0, diff: { preload: 60, power: 0.4, coast: 0.3 }, brakes: { maxTorque: 14000, bias: 0.6, discMass: 9, optimalTemp: 450 }, assistsBuiltIn: { abs: true, tc: true },
  body: { style: 'gt', length: 4.6, width: 1.95, height: 1.25, defaultPaint: '#888', accent: '#fff' }, rating: 500 });
export const testSetup = (o: Partial<CarSetup> = {}): CarSetup => ({ compound: 'medium', fuel: 40, pressureFront: 160, pressureRear: 160, springFront: 0, springRear: 0, damperFront: 0, damperRear: 0, arbFront: 0, arbRear: 0, rideFront: 0, rideRear: 0, camberFront: 0, camberRear: 0, toeFront: 0, toeRear: 0, wingFront: 0, wingRear: 0, finalDrive: 0, diffPower: 0, diffCoast: 0, diffPreload: 0, brakeBias: 0, brakePressure: 0, ...o });
