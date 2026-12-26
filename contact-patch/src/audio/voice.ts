// Turns a car's data sheet into the numbers the engine synthesiser needs. Pure data: it crosses to the worklet by postMessage.
import type { CarSpec } from '../core/types.ts';
import { clamp } from './dsp/util.ts';

export type Layout = 'I3' | 'I4' | 'I5' | 'I6' | 'F4' | 'F6' | 'V6' | 'V8X' | 'V8F' | 'V10' | 'V12' | 'EV';
export interface Formant { f: number; q: number; g: number }
export interface VoiceSpec {
  layout: Layout; kind: 'ice' | 'electric'; cyl: number; idle: number; limiter: number;
  /** Per firing event in order: position in the 720 degree cycle (0..1), exhaust bank, extra header length as seconds of delay, strength. */
  at: number[]; bank: number[]; lag: number[]; amp: number[];
  /** Round-trip times (s) and end reflections of the header and of the tailpipe. */
  headerRT: number; headerR: number; pipeRT: number; pipeR: number;
  /** Share of each bank that reaches the other through the crossover. */
  cross: number;
  /** Exhaust pulse: rise and fall in crank degrees at full load. */
  rise: number; fall: number;
  /** Wave steepening (saturation) at full load, treble lift of the open pipe, gas noise, low end lift, muffler corner frequency at no load and full load (Hz). */
  drive: number; edge: number; gas: number; bass: number; mufLo: number; mufHi: number;
  formants: Formant[];
  intake: { level: number; rt: number; f: number };
  mech: number; crackle: number; limiterHz: number;
  turbo: { level: number; f: number; valve: number } | null;
  gear: { level: number; teeth: number[]; ratios: number[]; finalTeeth: number };
  ev: { pairs: number; gearOrder: number; carrier: number } | null;
  /** Roofless car: the wind and the exhaust reach the driver directly. */
  open: boolean; race: boolean; shift: 'h' | 'sequential' | 'direct';
  /** How readily the tyres sing: road rubber 1, slicks about 0.35. */
  squeal: number;
  wheelbase: number; wheelLoad: number; wheelRadius: number;
  /** Output gains found by `calibrate`, so that every car is equally loud flat out. */
  level: number; liteLevel: number; seed: number;
}

export const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** The data sheet has only a cylinder count, so the layout follows from where the engine sits and how high it revs. */
export function layoutOf(c: CarSpec): Layout {
  const e = c.engine; if (e.kind === 'electric') return 'EV';
  switch (e.cylinders) {
    case 3: return 'I3'; case 4: return 'I4'; case 5: return 'I5';
    // A six behind the rear axle (tail-heavy coupe or GT) is a flat six; prototypes and single-seaters use a V6; the rest are straight sixes.
    case 6: return c.class === 'proto' || c.class === 'formula' ? 'V6' : c.frontWeight < 0.44 ? 'F6' : 'I6';
    case 8: return e.limiter > 7900 || c.class === 'proto' || c.class === 'formula' ? 'V8F' : 'V8X';
    case 10: return 'V10'; case 12: return 'V12';
  }
  return e.cylinders < 4 ? 'I3' : e.cylinders < 8 ? 'I5' : 'V10';
}

const BANKS: Record<Layout, number[]> = {
  I3: [0], I4: [0], I5: [0], I6: [0, 1], F4: [0, 1], F6: [0, 1], V6: [0, 1],
  V8X: [0, 1, 1, 0, 1, 0, 0, 1],       // cross-plane: each bank fires unevenly, hence the burble
  V8F: [0, 1], V10: [0, 1], V12: [0, 1], EV: [0],
};
/** Header length differences between cylinders, in units of `spread` seconds. Unequal lengths feed the half orders. */
const LAGS: Record<Layout, number[]> = {
  I3: [0, .5, 1], I4: [0, 1, .2, .8], I5: [0, .8, .3, 1, .5], I6: [0, .1, .5, .6, .9, 1], F4: [0, 1, .4, .9], F6: [0, .15, .6, .5, 1, .9],
  V6: [0, .2, .5, .4, .8, 1], V8X: [0, .9, .3, 1, .1, .7, .5, .8], V8F: [0, .2, .4, .1, .6, .3, .5, .2], V10: [0, .1, .3, .2, .4, .3, .2, .4, .1, .3], V12: [0], EV: [0],
};
interface Base { headerRT: number; pipeRT: number; pipeR: number; cross: number; spread: number; uneven: number; rise: number; fall: number; bass: number; formants: Formant[]; intakeF: number }
const BASE: Record<Layout, Base> = {
  I3: { headerRT: .0021, pipeRT: .0105, pipeR: .6, cross: 0, spread: 5e-4, uneven: .06, rise: 10, fall: 34, bass: .9, formants: [{ f: 310, q: 1.6, g: 1.2 }, { f: 1250, q: 2, g: .6 }], intakeF: 330 },
  I4: { headerRT: .0020, pipeRT: .0112, pipeR: .62, cross: 0, spread: 6e-4, uneven: .06, rise: 8.5, fall: 30, bass: .7, formants: [{ f: 420, q: 1.8, g: 1.1 }, { f: 1650, q: 2.4, g: .8 }], intakeF: 380 },
  I5: { headerRT: .0021, pipeRT: .0098, pipeR: .6, cross: 0, spread: 5e-4, uneven: .07, rise: 8, fall: 28, bass: .7, formants: [{ f: 360, q: 1.7, g: 1.2 }, { f: 1100, q: 2, g: .9 }], intakeF: 340 },
  I6: { headerRT: .0024, pipeRT: .0090, pipeR: .55, cross: 0.75, spread: 2.5e-4, uneven: .035, rise: 7, fall: 26, bass: .65, formants: [{ f: 540, q: 2, g: .8 }, { f: 1900, q: 2.6, g: .7 }], intakeF: 430 },
  F4: { headerRT: .0024, pipeRT: .0110, pipeR: .6, cross: .4, spread: 2.4e-3, uneven: .1, rise: 10, fall: 34, bass: 1, formants: [{ f: 240, q: 1.6, g: 1.3 }, { f: 900, q: 2, g: .6 }], intakeF: 300 },
  F6: { headerRT: .0017, pipeRT: .0056, pipeR: .5, cross: 0.5, spread: 4e-4, uneven: .05, rise: 5.5, fall: 22, bass: .45, formants: [{ f: 760, q: 2, g: 1 }, { f: 2350, q: 2.6, g: 1.2 }], intakeF: 520 },
  V6: { headerRT: .0016, pipeRT: .0050, pipeR: .5, cross: 0.5, spread: 3e-4, uneven: .06, rise: 7, fall: 24, bass: .7, formants: [{ f: 390, q: 1.8, g: 1.3 }, { f: 1450, q: 2.2, g: .8 }], intakeF: 400 },
  V8X: { headerRT: .0030, pipeRT: .0078, pipeR: .6, cross: .12, spread: 7e-4, uneven: .06, rise: 8, fall: 32, bass: 1.1, formants: [{ f: 165, q: 1.4, g: 1.1 }, { f: 620, q: 1.8, g: .9 }, { f: 2100, q: 2, g: .6 }], intakeF: 290 },
  V8F: { headerRT: .0019, pipeRT: .0052, pipeR: .5, cross: 0.45, spread: 2e-4, uneven: .04, rise: 6, fall: 22, bass: .5, formants: [{ f: 680, q: 2.2, g: 1.3 }, { f: 2600, q: 2.6, g: .9 }], intakeF: 480 },
  V10: { headerRT: .00125, pipeRT: .0026, pipeR: .42, cross: 0.5, spread: 1.2e-4, uneven: .035, rise: 6, fall: 18, bass: .35, formants: [{ f: 1150, q: 1.4, g: .7 }, { f: 3300, q: 2, g: .9 }], intakeF: 700 },
  V12: { headerRT: .0014, pipeRT: .0034, pipeR: .42, cross: 0.55, spread: 1e-4, uneven: .025, rise: 6, fall: 18, bass: .4, formants: [{ f: 980, q: 1.5, g: .7 }, { f: 2900, q: 2, g: .8 }], intakeF: 640 },
  EV: { headerRT: .002, pipeRT: .006, pipeR: 0, cross: 0, spread: 0, uneven: 0, rise: 20, fall: 20, bass: 0, formants: [], intakeF: 400 },
};
const CLASS = {
  club: { drive: .55, edge: 0.9, gas: .22, mufLo: 1100, mufHi: 3400, intake: .55, mech: .5, crackle: .1, gear: .03, limiterHz: 11 },
  sport: { drive: .9, edge: 1.5, gas: .26, mufLo: 1500, mufHi: 5200, intake: .6, mech: .4, crackle: .4, gear: .05, limiterHz: 13 },
  gt: { drive: 1.5, edge: 2.4, gas: .34, mufLo: 3400, mufHi: 8500, intake: .7, mech: .45, crackle: .9, gear: .30, limiterHz: 17 },
  proto: { drive: 1.3, edge: 1.7, gas: .36, mufLo: 3000, mufHi: 7000, intake: .75, mech: .5, crackle: .7, gear: .38, limiterHz: 19 },
  formula: { drive: 1.7, edge: 1.6, gas: .30, mufLo: 6500, mufHi: 13000, intake: .85, mech: .45, crackle: .6, gear: .26, limiterHz: 24 },
} as const;

export function voiceFor(c: CarSpec): VoiceSpec {
  const layout = layoutOf(c), b = BASE[layout], k = CLASS[c.class] ?? CLASS.sport, e = c.engine, ev = layout === 'EV';
  const seed = hash(c.id), r = (n: number) => ((Math.imul(seed ^ (n * 2654435761), 1597334677) >>> 8) & 0xffff) / 65535 * 2 - 1; // fixed, small differences between cars that share a layout
  const cyl = ev ? 0 : Math.max(1, Math.round(e.cylinders)), at: number[] = [], bank: number[] = [], lag: number[] = [], amp: number[] = [];
  for (let i = 0; i < cyl; i++) {
    at.push(i / cyl); bank.push(BANKS[layout][i % BANKS[layout].length]); lag.push(LAGS[layout][i % LAGS[layout].length] * b.spread); amp.push(1 + b.uneven * r(20 + i));
  }
  const size = 1 + .1 * r(1), race = c.class === 'gt' || c.class === 'proto' || c.class === 'formula', turbo = !ev && e.turboLag > 0, g = c.gearbox, n = g.ratios.length;
  return {
    layout, kind: ev ? 'electric' : 'ice', cyl, idle: ev ? 0 : e.idle, limiter: e.limiter, at, bank, lag, amp,
    headerRT: b.headerRT * size, headerR: race ? .22 : .30, pipeRT: b.pipeRT * (race ? .8 : 1) * size, pipeR: b.pipeR * (race ? .7 : .85), cross: b.cross,
    rise: b.rise, fall: b.fall, drive: k.drive * (turbo ? .8 : 1), edge: k.edge * (turbo ? .7 : 1), gas: k.gas * (turbo ? 1.2 : 1), bass: b.bass,
    mufLo: k.mufLo, mufHi: k.mufHi * (turbo ? .65 : 1), formants: b.formants.map((x, i) => ({ f: x.f * (1 + .08 * r(5 + i)), q: x.q, g: x.g })),
    intake: { level: k.intake * (turbo ? .55 : 1), rt: .0026 * size, f: b.intakeF * (1 + .06 * r(3)) },
    mech: k.mech, crackle: k.crackle * (turbo ? 1.2 : 1), limiterHz: k.limiterHz,
    turbo: turbo ? { level: race ? .5 : .35, f: race ? 9500 : 8200, valve: race ? .5 : .8 } : null,
    gear: { level: ev ? (race ? .4 : .12) : k.gear, teeth: g.ratios.map((_, i) => Math.round(14 + (n > 1 ? i / (n - 1) : 1) * 15)), ratios: g.ratios.slice(), finalTeeth: 13 },
    ev: ev ? { pairs: race ? 5 : 4, gearOrder: race ? 17 : 23, carrier: race ? 11200 : 8600 } : null,
    open: c.body.style === 'formula' || c.body.style === 'roadster', race, shift: g.kind, squeal: c.tyres.compounds.includes('road') ? 1 : .35,
    wheelbase: c.wheelbase, wheelLoad: (c.mass * 9.81) / 4, wheelRadius: clamp(c.tyres.rear.radius, .2, .5), level: 1, liteLevel: 1, seed,
  };
}
