// Garage settings: what each slider is called, how far it goes, and what it does to the car in real units.
import { clamp } from '../core/math';
import type { CarSetup, CarSpec, CompoundId, TyreSpec } from '../core/types';
import { coldPressureFor } from './tyres';

const DEG = Math.PI / 180;
/** A setup turned into the numbers the vehicle uses. */
export interface PhysicalSetup {
  compound: CompoundId; fuel: number; pressureFront: number; pressureRear: number;
  springFront: number; springRear: number;                 // N/m at the wheel
  bumpFront: number; reboundFront: number; bumpRear: number; reboundRear: number; // N s/m at the wheel
  arbFront: number; arbRear: number;                       // N/m at the wheel
  rideFront: number; rideRear: number;                     // m of change from the reference height, + = higher
  camberFront: number; camberRear: number; toeFront: number; toeRear: number; // rad
  cd: number; clFront: number; clRear: number;
  final: number; diffPower: number; diffCoast: number; diffPreload: number;
  brakeBias: number; brakeTorque: number;                  // front share, N m at full pedal
}
export type SetupKey = keyof CarSetup;
export type SetupGroup = 'tyres' | 'suspension' | 'alignment' | 'aero' | 'drivetrain' | 'brakes';
export const SETUP_GROUPS: { id: SetupGroup; label: string }[] = [
  { id: 'tyres', label: 'Tyres and fuel' }, { id: 'suspension', label: 'Suspension' }, { id: 'alignment', label: 'Alignment' },
  { id: 'aero', label: 'Aero' }, { id: 'drivetrain', label: 'Drivetrain' }, { id: 'brakes', label: 'Brakes' },
];
export interface SetupField {
  key: SetupKey; group: SetupGroup; label: string;
  /** Unit of the value from setupValue(), '' for a plain number. */
  unit: string; digits: number;
  /** Words for the two ends of the slider. */
  low: string; high: string;
  /** What moving it does, in plain words. */
  help: string;
}
export const SETUP_FIELDS: SetupField[] = [
  { key: 'compound', group: 'tyres', label: 'Compound', unit: '', digits: 0, low: '', high: '', help: 'Softer rubber grips more, warms faster and wears faster. Wets are for standing water.' },
  { key: 'fuel', group: 'tyres', label: 'Fuel', unit: 'kg', digits: 0, low: 'Light', high: 'Heavy', help: 'Every kilogram costs grip and speed until it is burnt.' },
  { key: 'pressureFront', group: 'tyres', label: 'Front pressure (cold)', unit: 'kPa', digits: 0, low: 'Low', high: 'High', help: 'Aim for the best hot pressure. Too high wears the middle, too low the edges.' },
  { key: 'pressureRear', group: 'tyres', label: 'Rear pressure (cold)', unit: 'kPa', digits: 0, low: 'Low', high: 'High', help: 'Aim for the best hot pressure. Too high wears the middle, too low the edges.' },
  { key: 'springFront', group: 'suspension', label: 'Front springs', unit: 'N/mm', digits: 0, low: 'Soft', high: 'Stiff', help: 'Stiffer: quicker response, more understeer, less grip over bumps.' },
  { key: 'springRear', group: 'suspension', label: 'Rear springs', unit: 'N/mm', digits: 0, low: 'Soft', high: 'Stiff', help: 'Stiffer: more rotation, less traction out of slow corners.' },
  { key: 'damperFront', group: 'suspension', label: 'Front dampers', unit: 'kN s/m', digits: 1, low: 'Soft', high: 'Stiff', help: 'Stiffer: sharper into the corner, harsher over kerbs.' },
  { key: 'damperRear', group: 'suspension', label: 'Rear dampers', unit: 'kN s/m', digits: 1, low: 'Soft', high: 'Stiff', help: 'Stiffer: steadier under braking, livelier on the throttle.' },
  { key: 'arbFront', group: 'suspension', label: 'Front anti-roll bar', unit: 'N/mm', digits: 0, low: 'Soft', high: 'Stiff', help: 'Stiffer: less roll, more understeer.' },
  { key: 'arbRear', group: 'suspension', label: 'Rear anti-roll bar', unit: 'N/mm', digits: 0, low: 'Soft', high: 'Stiff', help: 'Stiffer: less roll, more oversteer.' },
  { key: 'rideFront', group: 'suspension', label: 'Front ride height', unit: 'mm', digits: 0, low: 'Low', high: 'High', help: 'Lower: less weight transfer and more downforce, until the floor touches or stalls.' },
  { key: 'rideRear', group: 'suspension', label: 'Rear ride height', unit: 'mm', digits: 0, low: 'Low', high: 'High', help: 'Lower: more rear downforce. A nose-down rake shifts balance forward.' },
  { key: 'camberFront', group: 'alignment', label: 'Front camber', unit: '°', digits: 1, low: 'More negative', high: 'Less negative', help: 'Negative camber helps the outside tyre in corners and costs braking and tyre life.' },
  { key: 'camberRear', group: 'alignment', label: 'Rear camber', unit: '°', digits: 1, low: 'More negative', high: 'Less negative', help: 'Negative camber helps the outside tyre in corners and costs traction and tyre life.' },
  { key: 'toeFront', group: 'alignment', label: 'Front toe', unit: '°', digits: 2, low: 'Out', high: 'In', help: 'Toe-out sharpens turn-in. Toe-in calms the car on straights.' },
  { key: 'toeRear', group: 'alignment', label: 'Rear toe', unit: '°', digits: 2, low: 'Out', high: 'In', help: 'Toe-in steadies the rear under power. Toe-out makes it nervous.' },
  { key: 'wingFront', group: 'aero', label: 'Front downforce', unit: 'kg at 200 km/h', digits: 0, low: 'Less', high: 'More', help: 'More front grip in fast corners, a little more drag.' },
  { key: 'wingRear', group: 'aero', label: 'Rear downforce', unit: 'kg at 200 km/h', digits: 0, low: 'Less', high: 'More', help: 'More rear grip in fast corners, less top speed.' },
  { key: 'finalDrive', group: 'drivetrain', label: 'Final drive', unit: ':1', digits: 2, low: 'Short', high: 'Tall', help: 'Short: stronger acceleration. Tall: higher top speed.' },
  { key: 'diffPower', group: 'drivetrain', label: 'Diff lock on power', unit: '%', digits: 0, low: 'Open', high: 'Locked', help: 'More lock: better traction, more push on entry to the throttle, then a sharper slide.' },
  { key: 'diffCoast', group: 'drivetrain', label: 'Diff lock off power', unit: '%', digits: 0, low: 'Open', high: 'Locked', help: 'More lock: steadier when you lift or brake, slower to turn in.' },
  { key: 'diffPreload', group: 'drivetrain', label: 'Diff preload', unit: 'N m', digits: 0, low: 'Low', high: 'High', help: 'Lock that is always there. Smooths the change from coast to power.' },
  { key: 'brakeBias', group: 'brakes', label: 'Brake balance (front)', unit: '%', digits: 1, low: 'Rear', high: 'Front', help: 'Forward is safe but locks the fronts. Rearward turns in better and can spin the car.' },
  { key: 'brakePressure', group: 'brakes', label: 'Brake force', unit: '%', digits: 0, low: 'Low', high: 'High', help: 'How hard a full pedal pushes. Lower it if you lock wheels all the time.' },
];

const pressureLimits = (t: TyreSpec): [number, number] => { const c = coldPressureFor(t); return [Math.round(c - 45), Math.round(c + 45)]; };
/** Slider range of a field for this car, in the units CarSetup stores. `step` is one click. */
export function setupLimits(spec: CarSpec, key: SetupKey): { min: number; max: number; step: number } {
  if (key === 'fuel') return { min: 0, max: spec.fuelCapacity, step: 1 };
  if (key === 'pressureFront' || key === 'pressureRear') { const [min, max] = pressureLimits(key === 'pressureFront' ? spec.tyres.front : spec.tyres.rear); return { min, max, step: 1 }; }
  if (key === 'compound') return { min: 0, max: spec.tyres.compounds.length - 1, step: 1 };
  return { min: -1, max: 1, step: 0.1 };
}
export function defaultSetup(spec: CarSpec): CarSetup {
  return {
    compound: spec.tyres.compounds.includes('medium') ? 'medium' : spec.tyres.compounds[0], fuel: Math.round(spec.fuelCapacity * (spec.engine.kind === 'electric' ? 1 : 0.4)),
    pressureFront: Math.round(coldPressureFor(spec.tyres.front)), pressureRear: Math.round(coldPressureFor(spec.tyres.rear)),
    springFront: 0, springRear: 0, damperFront: 0, damperRear: 0, arbFront: 0, arbRear: 0, rideFront: 0, rideRear: 0, camberFront: 0, camberRear: 0, toeFront: 0, toeRear: 0,
    wingFront: 0, wingRear: 0, finalDrive: 0, diffPower: 0, diffCoast: 0, diffPreload: 0, brakeBias: 0, brakePressure: 0,
  };
}
/** Forces every value into its range, for setups that come from a file or another player. Returns a new object. */
export function clampSetup(spec: CarSpec, s: CarSetup): CarSetup {
  const o = { ...defaultSetup(spec) } as CarSetup & Record<string, number | string>;
  for (const f of SETUP_FIELDS) {
    const v = s[f.key]; if (f.key === 'compound') { if (spec.tyres.compounds.includes(v as CompoundId)) o.compound = v as CompoundId; continue; }
    if (typeof v !== 'number' || !Number.isFinite(v)) continue; const l = setupLimits(spec, f.key); (o as Record<string, number | string>)[f.key] = clamp(v, l.min, l.max);
  }
  return o;
}

export function applySetup(spec: CarSpec, setup: CarSetup): PhysicalSetup {
  const s = clampSetup(spec, setup), F = spec.suspension.front, R = spec.suspension.rear, A = spec.aero, ride = Math.min(0.025, 0.22 * A.refRideHeight), race = spec.class === 'gt' || spec.class === 'proto' || spec.class === 'formula';
  const spr = (v: number) => 1 + 0.35 * v, dmp = (v: number) => 1 + 0.4 * v, cam = race ? 1.2 : 1.5;
  // Bars never vanish completely, and a car whose baseline bar is tiny still gets a useful range
  const arb = (base: number, spring: number, v: number) => Math.max(0, base + v * Math.max(0.65 * base, 0.12 * spring));
  return {
    compound: s.compound, fuel: s.fuel, pressureFront: s.pressureFront, pressureRear: s.pressureRear,
    springFront: F.spring * spr(s.springFront), springRear: R.spring * spr(s.springRear),
    bumpFront: F.bump * dmp(s.damperFront), reboundFront: F.rebound * dmp(s.damperFront), bumpRear: R.bump * dmp(s.damperRear), reboundRear: R.rebound * dmp(s.damperRear),
    arbFront: arb(F.arb, F.spring, s.arbFront), arbRear: arb(R.arb, R.spring, s.arbRear), rideFront: ride * s.rideFront, rideRear: ride * s.rideRear,
    camberFront: F.camber + cam * DEG * s.camberFront, camberRear: R.camber + cam * DEG * s.camberRear, toeFront: F.toe + 0.2 * DEG * s.toeFront, toeRear: R.toe + 0.2 * DEG * s.toeRear,
    cd: A.cd + A.wing.cd * (0.3 * s.wingFront + 0.7 * s.wingRear), clFront: A.clFront + A.wing.clFront * s.wingFront, clRear: A.clRear + A.wing.clRear * s.wingRear,
    final: spec.gearbox.final * (1 - 0.12 * s.finalDrive),
    diffPower: clamp(spec.diff.power + 0.3 * s.diffPower, 0, 0.95), diffCoast: clamp(spec.diff.coast + 0.3 * s.diffCoast, 0, 0.95), diffPreload: Math.max(0, spec.diff.preload * (1 + 0.95 * s.diffPreload)),
    brakeBias: clamp(spec.brakes.bias + 0.06 * s.brakeBias, 0.3, 0.9), brakeTorque: spec.brakes.maxTorque * (1 + 0.2 * s.brakePressure),
  };
}
/** The slider position in real units, to show beside it. */
export function setupValue(spec: CarSpec, setup: CarSetup, key: SetupKey): number | string {
  const p = applySetup(spec, setup), kg = (cl: number) => (0.5 * 1.2 * spec.aero.area * cl * (200 / 3.6) ** 2) / 9.80665;
  switch (key) {
    case 'compound': return p.compound; case 'fuel': return p.fuel; case 'pressureFront': return p.pressureFront; case 'pressureRear': return p.pressureRear;
    case 'springFront': return p.springFront / 1000; case 'springRear': return p.springRear / 1000; case 'damperFront': return p.reboundFront / 1000; case 'damperRear': return p.reboundRear / 1000;
    case 'arbFront': return p.arbFront / 1000; case 'arbRear': return p.arbRear / 1000;
    case 'rideFront': return (spec.aero.refRideHeight + p.rideFront) * 1000; case 'rideRear': return (spec.aero.refRideHeight + p.rideRear) * 1000;
    case 'camberFront': return p.camberFront / DEG; case 'camberRear': return p.camberRear / DEG; case 'toeFront': return p.toeFront / DEG; case 'toeRear': return p.toeRear / DEG;
    case 'wingFront': return kg(p.clFront); case 'wingRear': return kg(p.clRear); case 'finalDrive': return p.final;
    case 'diffPower': return p.diffPower * 100; case 'diffCoast': return p.diffCoast * 100; case 'diffPreload': return p.diffPreload;
    case 'brakeBias': return p.brakeBias * 100; case 'brakePressure': return (p.brakeTorque / spec.brakes.maxTorque) * 100;
  }
}
