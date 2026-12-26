// Runs the complete sound without a browser: page logic, mixer and master chain, in Node. For tests and tools only, never imported by the game.
import { Snap, type CarSpec, type Environment, type SimEvent } from '../core/types.ts';
import type { CameraMode } from '../render/types.ts';
import { Master } from './dsp/master.ts';
import { Mixer } from './dsp/mixer.ts';
import { BLOCK, OUT_FOCUS, OUT_OPP, OUT_UI, OUTPUTS, SLOTS, type ToMixer } from './protocol.ts';
import { AudioScene, type Listener } from './scene.ts';

type P = { id: string; class: CarSpec['class']; cyl: number; idle: number; limiter: number; frontWeight?: number; turbo?: number; style?: CarSpec['body']['style']; shift?: CarSpec['gearbox']['kind']; ratios?: number[]; final?: number; slick?: boolean; ev?: boolean };
/** Stand-in data sheets: only the fields that sound reads are meaningful. */
export const sampleCar = (p: P): CarSpec => ({
  id: p.id, name: p.id, class: p.class, mass: 1150, wheelbase: 2.55, frontWeight: p.frontWeight ?? .5,
  engine: { kind: p.ev ? 'electric' : 'ice', idle: p.idle, limiter: p.limiter, turboLag: p.turbo ?? 0, cylinders: p.cyl, rpm: [], torque: [], inertia: .1, friction: 40, fuelRate: .25 },
  gearbox: { kind: p.shift ?? 'sequential', ratios: p.ratios ?? [2.9, 2.05, 1.6, 1.3, 1.1, .95], final: p.final ?? 3.7, reverse: 3, shiftTime: .06, efficiency: .95 },
  tyres: { front: { radius: .32 }, rear: { radius: .32 }, compounds: p.slick ? ['soft', 'medium', 'hard', 'wet'] : ['road'] }, body: { style: p.style ?? 'coupe' },
}) as unknown as CarSpec;
export const SAMPLE_CARS: CarSpec[] = [
  sampleCar({ id: 'hatch-i4', class: 'club', cyl: 4, idle: 850, limiter: 7200, frontWeight: .62, style: 'hatch', shift: 'h', ratios: [3.2, 2.05, 1.45, 1.1, .9], final: 4.1 }),
  sampleCar({ id: 'coupe-i6', class: 'sport', cyl: 6, idle: 800, limiter: 7600, frontWeight: .5, shift: 'h' }),
  sampleCar({ id: 'coupe-f6', class: 'gt', cyl: 6, idle: 1100, limiter: 9000, frontWeight: .39, style: 'gt', slick: true }),
  sampleCar({ id: 'gt-v8', class: 'gt', cyl: 8, idle: 950, limiter: 7300, style: 'gt', slick: true }),
  sampleCar({ id: 'proto-v6t', class: 'proto', cyl: 6, idle: 1500, limiter: 8500, turbo: .4, style: 'proto', slick: true }),
  sampleCar({ id: 'formula-v10', class: 'formula', cyl: 10, idle: 3500, limiter: 18000, style: 'formula', slick: true, final: 7.4 }),
  sampleCar({ id: 'ev', class: 'sport', cyl: 0, idle: 0, limiter: 16000, style: 'ev', ev: true, shift: 'direct', ratios: [1], final: 9 }),
];
const ENV: Environment = { timeOfDay: 14, airTemp: 24, trackTemp: 34, wetness: 0, rain: 0, cloud: 0, windX: 0, windZ: 0, rubber: .6 };

export class Rig {
  readonly fs: number; readonly scene = new AudioScene(); readonly mixer: Mixer; readonly master: Master; readonly snaps: Float32Array; readonly cars: CarSpec[];
  env: Environment = { ...ENV }; camera: CameraMode = 'chase'; focus = 0; paused = false; events: SimEvent[] = [];
  listener: Listener = { pos: { x: -6, y: 2, z: 0 }, forward: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, vel: { x: 0, y: 0, z: 0 } };
  /** Recorded output, and per mixer output channel sums before the master. */
  L: number[] = []; R: number[] = []; pre: number[] = []; opp: number[] = []; ui: number[] = [];
  /** Listener stays 6 m behind the followed car. */
  follow = true; private outs: Float32Array[][]; private carry = 0; private oL = new Float32Array(BLOCK); private oR = new Float32Array(BLOCK); private mL = new Float32Array(BLOCK); private mR = new Float32Array(BLOCK);
  constructor(cars: CarSpec[], fs = 48000) {
    this.fs = fs; this.cars = cars; this.mixer = new Mixer(fs); this.master = new Master(fs); this.snaps = new Float32Array(cars.length * Snap.SIZE); this.outs = Array.from({ length: OUTPUTS }, (_, i) => (i === 0 || i === OUT_UI ? [new Float32Array(BLOCK), new Float32Array(BLOCK)] : [new Float32Array(BLOCK)]));
    this.send({ t: 'cars', voices: this.scene.setCars(cars) }); cars.forEach((_, i) => this.car(i, { rpm: 1000, x: i * 8 }));
  }
  send(m: ToMixer) { this.mixer.message(m); }
  car(i: number, o: { rpm?: number; throttle?: number; brake?: number; gear?: number; speed?: number; x?: number; z?: number; boost?: number; limiter?: boolean; slip?: number; slide?: number; surface?: number; s?: number; load?: number }) {
    const a = this.snaps, k = i * Snap.SIZE; a[k + Snap.QW] = 1; if (o.rpm !== undefined) a[k + Snap.RPM] = o.rpm; if (o.throttle !== undefined) a[k + Snap.THROTTLE] = o.throttle; if (o.brake !== undefined) a[k + Snap.BRAKE] = o.brake; if (o.gear !== undefined) a[k + Snap.GEAR] = o.gear;
    if (o.x !== undefined) a[k] = o.x; if (o.z !== undefined) a[k + 2] = o.z; if (o.speed !== undefined) a[k + Snap.VX] = o.speed; if (o.boost !== undefined) a[k + Snap.BOOST] = o.boost; if (o.limiter !== undefined) a[k + Snap.LIMITER] = o.limiter ? 1 : 0; if (o.s !== undefined) a[k + Snap.S] = o.s;
    for (let w = 0; w < 4; w++) { const q = k + Snap.WHEELS + w * Snap.WHEEL_STRIDE; a[q + Snap.W_LOAD] = (o.load ?? 1) * this.cars[i].mass * 9.81 / 4; a[q + Snap.W_OMEGA] = a[k + Snap.VX] / .32; if (o.slip !== undefined) a[q + Snap.W_SLIP] = o.slip; if (o.slide !== undefined) a[q + Snap.W_SLIDE] = o.slide; if (o.surface !== undefined) a[q + Snap.W_SURFACE] = o.surface; }
  }
  /** One game frame, then the audio blocks that fall inside it. */
  frame(dt = 1 / 60, send = true) {
    if (this.follow && this.focus >= 0) { const k = this.focus * Snap.SIZE; this.listener.pos.x = this.snaps[k] - 6; this.listener.pos.y = 2; this.listener.pos.z = this.snaps[k + 2]; this.listener.vel.x = this.snaps[k + Snap.VX]; }
    if (send) { const f = this.scene.update({ listener: this.listener, camera: this.camera, focus: this.focus, snaps: this.snaps, carCount: this.cars.length, events: this.events, env: this.env, dt, paused: this.paused }); this.send({ t: 'frame', f, shots: this.scene.shots.length ? this.scene.shots.slice() : null }); } this.events = [];
    this.carry += dt * this.fs; while (this.carry >= BLOCK) { this.carry -= BLOCK; this.block(); }
  }
  block() {
    const o = this.outs, l = this.mL, r = this.mR, d = this.scene.dirs; this.mixer.render(o);
    for (let s = 0; s < BLOCK; s++) { l[s] = o[0][0][s] + o[OUT_UI][0][s]; r[s] = o[0][1][s] + o[OUT_UI][1][s]; this.ui.push(o[OUT_UI][0][s]); }
    let sum = 0; for (let i = 0; i <= SLOTS; i++) { const b = o[i === 0 ? OUT_FOCUS : OUT_OPP + i - 1][0], p = (Math.max(-1, Math.min(1, d[i * 3])) + 1) * Math.PI / 4, a = Math.cos(p), c = Math.sin(p); for (let s = 0; s < BLOCK; s++) { l[s] += b[s] * a; r[s] += b[s] * c; } }
    for (let s = 0; s < BLOCK; s++) { sum = 0; for (let i = 0; i < SLOTS; i++) sum += o[OUT_OPP + i][0][s]; this.opp.push(sum); this.pre.push((l[s] + r[s]) / 2); }
    this.master.process(l, r, this.oL, this.oR, BLOCK); for (let s = 0; s < BLOCK; s++) { this.L.push(this.oL[s]); this.R.push(this.oR[s]); }
  }
  run(seconds: number, each?: (t: number, i: number) => void, dt = 1 / 60) { const n = Math.round(seconds / dt); for (let i = 0; i < n; i++) { each?.(i * dt, i); this.frame(dt); } }
  clear() { this.L = []; this.R = []; this.pre = []; this.opp = []; this.ui = []; }
}

/** Flat out through the gears from low revs, a second on the limiter, then a lift and engine braking. */
export function accelRun(r: Rig, opts: { seconds?: number; onFrame?: (t: number, rpm: number, gear: number) => void } = {}) {
  const c = r.cars[r.focus], e = c.engine, g = c.gearbox.ratios, R = .32, T = opts.seconds ?? 12, dt = 1 / 60, tEnd = T - 2.2; let v = 4, gear = 1, x = 0, cut = 0, boost = 0;
  r.run(T, t => {
    const flat = t < tEnd; let rpm = Math.max(e.idle, (v / R) * g[gear - 1] * c.gearbox.final * 60 / (2 * Math.PI)); const top = gear === g.length; let lim = false;
    if (flat) { if (rpm > e.limiter * .985 && !top && cut <= 0) { gear++; cut = .06; r.events.push({ type: 'shift', car: r.focus, gear }); } v += (cut > 0 ? 0 : (15 * g[gear - 1] / g[0]) * (e.kind === 'electric' ? 1.6 * (1 - .8 * rpm / e.limiter) : 1) * (12 / T) * 1.2 + 1.5) * dt; if (rpm >= e.limiter) { lim = true; rpm = e.limiter; v = Math.min(v, e.limiter / (g[gear - 1] * c.gearbox.final * 60 / (2 * Math.PI)) * R); } }
    else { v = Math.max(3, v - 9 * dt); if (rpm < e.limiter * .5 && gear > 1) { gear--; r.events.push({ type: 'shift', car: r.focus, gear }); } }
    cut -= dt; const thr = flat ? (cut > 0 ? 0 : 1) : 0; boost += ((thr && rpm > e.limiter * .3 ? 1 : 0) - boost) * (e.turboLag ? dt / .3 : 0); x += v * dt; r.car(r.focus, { rpm, throttle: thr, gear, speed: v, x, s: x, boost, limiter: lim, slip: .3, slide: .2, surface: 0 }); opts.onFrame?.(t, rpm, gear);
  }, dt);
}

// ── measuring
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) { const a = (-2 * Math.PI) / len, h = len >> 1; for (let k = 0; k < h; k++) { const c = Math.cos(a * k), s = Math.sin(a * k); for (let i = k; i < n; i += len) { const j = i + h, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } } }
}
/** Amplitude spectrum with a 4-term Blackman-Harris window: a sine of amplitude A reads A at its bin, sidelobes below -92 dB. */
export function spectrum(x: ArrayLike<number>, at: number, n: number): Float64Array {
  const re = new Float64Array(n), im = new Float64Array(n), w = 2 * Math.PI / n; for (let i = 0; i < n; i++) re[i] = x[at + i] * (.35875 - .48829 * Math.cos(w * i) + .14128 * Math.cos(2 * w * i) - .01168 * Math.cos(3 * w * i));
  fft(re, im); const o = new Float64Array(n / 2); for (let i = 0; i < n / 2; i++) o[i] = Math.hypot(re[i], im[i]) * 2 / n / .35875; return o;
}
/** Largest bin within +-tol Hz of f. */
export function peakNear(S: Float64Array, fs: number, f: number, tol: number): number { const b = fs / 2 / S.length; let m = 0; for (let i = Math.max(1, Math.floor((f - tol) / b)); i <= Math.min(S.length - 1, Math.ceil((f + tol) / b)); i++) if (S[i] > m) m = S[i]; return m; }
export const rms = (x: ArrayLike<number>, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
export const peak = (x: ArrayLike<number>, a = 0, b = x.length) => { let m = 0; for (let i = a; i < b; i++) { const v = Math.abs(x[i]); if (v > m) m = v; } return m; };
export const maxStep = (x: ArrayLike<number>, a = 1, b = x.length) => { let m = 0; for (let i = Math.max(1, a); i < b; i++) { const v = Math.abs(x[i] - x[i - 1]); if (v > m) m = v; } return m; };
export const mean = (x: ArrayLike<number>, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i]; return s / Math.max(1, b - a); };
export const toDb = (v: number) => 20 * Math.log10(Math.max(v, 1e-12));
