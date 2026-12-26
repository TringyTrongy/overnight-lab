// What every body style is given and what it hands back.
import { Rng } from '../../core/rng';
import type { CarSpec } from '../../core/types';
import { MB, cl, type P3 } from './geom';
import type { Skin } from './skin';
import type { RimKind, WheelSpec } from './wheels';

export interface Lamp { p: P3; n: P3; ch: number; size: number; pow: number }
/** Everything the cockpit needs to know. `side`: +1 driver on the right, -1 left, 0 centre. */
export interface CockpitSpec {
  /** `eye` is the driver's, where the helmet sits. `view`, if given, is where the cockpit camera goes. */
  eye: P3; view?: P3; wheel: P3; wheelTilt: number; wheelR: number; wheelKind: 'round' | 'flat' | 'gt' | 'formula' | 'yoke';
  dash: { p: P3; tilt: number; w: number; h: number; onWheel: boolean };
  shoulder: P3; seat: P3; seatTilt: number;
}
/** Wiper blades: vertex positions at evenly spaced angles, and what the glass needs to know to stay clear behind them. */
export interface Wiper { poses: Float32Array[]; norms: Float32Array[]; idx: number[]; blades: P3[]; y0: number; sinr: number; th0: number; th1: number; side: 1 | -1 }
export interface Built {
  paint: MB; trim: MB; glass: MB; inner: MB; mirror: MB; head: MB; wiper?: Wiper;
  lamps: Lamp[]; exhausts: P3[]; hood: P3; bumper: P3; mirrorEye: P3; headlights: P3[]; cockpit: CockpitSpec; skin: Skin;
  wheelF: WheelSpec; wheelR: WheelSpec; charts: { x0: number; x1: number; y0: number; y1: number; w: number };
  /** Where numbers and names go. */
  liveryAt: { doorX: number; doorY: number; hoodX: number; hoodW: number; roofX: number; sideY: number; decalX?: number; rearY?: number };
}
/** Dimensions every style works from. y is measured from the ground. */
export interface Dim {
  spec: CarSpec; lod: 0 | 1 | 2; L: number; W: number; H: number;
  /** Nose, front axle, rear axle, tail. */
  xN: number; xF: number; xR: number; xT: number;
  Rf: number; Rr: number; wf: number; wr: number; tf: number; tr: number; yf: number; yr: number;
  /** Maps 0 nose, 1 front axle, 2 rear axle, 3 tail to x. */
  X: (s: number) => number; v: Rng; pick: <T>(a: readonly T[], salt: string) => T; accent: number; grid: number;
}
const G = 9.81;
export const wheelSag = (s: CarSpec, front: boolean) => { const t = front ? s.tyres.front : s.tyres.rear, share = front ? s.frontWeight : 1 - s.frontWeight; return cl((s.mass * G * share) / 2 / (t.verticalRate || 2.5e5), 0, 0.03); };
const OVER: Record<string, number> = { hatch: 0.55, roadster: 0.5, coupe: 0.48, gt: 0.53, proto: 0.52, formula: 0.55, ev: 0.5 };
export function dims(spec: CarSpec, lod: 0 | 1 | 2): Dim {
  const b = spec.body, a = (1 - spec.frontWeight) * spec.wheelbase, xF = a, xR = a - spec.wheelbase, L = Math.max(b.length, spec.wheelbase + 0.9), over = L - spec.wheelbase;
  // the collision box says where the body sits, if it agrees with the length; otherwise use the style's usual overhangs
  let xN = spec.boxCentre.x + spec.halfExtents.x, xT = spec.boxCentre.x - spec.halfExtents.x; const fo = xN - xF, ok = Math.abs(xN - xT - L) < 0.35 && fo > over * 0.33 && fo < over * 0.72;
  if (!ok) { xN = xF + over * OVER[b.style]; } else xN += (L - (xN - xT)) / 2; xT = xN - L;
  const f = spec.tyres.front, r = spec.tyres.rear, id = spec.id;
  const X = (s: number) => (s < 1 ? xN + (xF - xN) * s : s < 2 ? xF + (xR - xF) * (s - 1) : xR + (xT - xR) * (s - 2));
  return { spec, lod, L, W: b.width, H: b.height, xN, xF, xR, xT, Rf: f.radius, Rr: r.radius, wf: f.width, wr: r.width, tf: spec.trackFront / 2, tr: spec.trackRear / 2, yf: f.radius - wheelSag(spec, true), yr: r.radius - wheelSag(spec, false), X, v: new Rng(id), pick: (q, salt) => q[Math.floor(new Rng(id + '/' + salt).next() * q.length)], accent: parseHex(b.accent, 0xd23b2a), grid: [0.062, 0.115, 0.27][lod] };
}
export const parseHex = (c: string | undefined, d: number) => { const m = /^#?([0-9a-f]{6})$/i.exec(c ?? ''); if (m) return parseInt(m[1], 16); const s = /^#?([0-9a-f]{3})$/i.exec(c ?? ''); return s ? parseInt([...s[1]].map(q => q + q).join(''), 16) : d; };
export function wheelSpec(d: Dim, front: boolean, kind: RimKind, o: { rim: number; slick: boolean; color: number; lip?: number; nut?: number; caliper?: number; open?: boolean }): WheelSpec {
  const R = front ? d.Rf : d.Rr, w = front ? d.wf : d.wr, rim = Math.min(o.rim, R - 0.062); return { R, w, rim, kind, slick: o.slick, color: o.color, lip: o.lip ?? o.color, nut: o.nut ?? 0xb0332a, caliper: o.caliper ?? d.accent, discR: Math.min(rim - 0.032, front ? 0.19 : 0.178), open: o.open };
}
export const emptyBuilt = () => ({ paint: new MB(), trim: new MB(), glass: new MB(), inner: new MB(), mirror: new MB(), head: new MB(), lamps: [] as Lamp[], exhausts: [] as P3[], headlights: [] as P3[], wiper: undefined as Wiper | undefined });
