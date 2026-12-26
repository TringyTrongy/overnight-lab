// Simulated people for judging how a car feels to drive: a keyboard, a gamepad and a wheel player. They never touch the car's controls:
// everything goes through the real InputManager with made-up browser events at 60 frames a second. What they model and what not: docs/feel.md
import { clamp, G, mod, quat, v3 } from '../src/core/math';
import { Rng } from '../src/core/rng';
import { defaultAssists, defaultEnvironment, PHYS_DT, type Assists, type CarSetup, type CarSpec, type Environment, type RacingLine } from '../src/core/types';
import { carFeel, defaultSetup, type CarFeelData } from '../src/cars';
import { InputManager } from '../src/input/index';
import { KeyboardDriver, steerAuthority } from '../src/input/keyboard';
import { peakSlipAngle } from '../src/physics/tyre';
import { Vehicle } from '../src/physics/vehicle';
import { RaceWorld } from '../src/physics/world';
import type { TrackModel } from '../src/track/model';
import { mockPad, press, T248, World, type MockPad } from './input-mocks';

export type Device = 'keyboard' | 'gamepad' | 'wheel';
export type Skill = 'beginner' | 'expert';
export const AIDS: Record<'full' | 'some' | 'off', Assists> = {
  full: { ...defaultAssists(), abs: 'on', tc: 'on', stability: true, steerHelp: 0.4, racingLine: 'full', damage: false },
  some: defaultAssists(),
  off: { ...defaultAssists(), abs: 'off', tc: 'off', stability: false, steerHelp: 0 },
};
/** pace: share of the grip the plan uses. see: s from the road to the brain. hand: s from the brain to the key, and how well the own wheel position is known. */
interface Person { pace: number; see: number; hand: number; foresee: number; look: number; wander: number; gainError: number; slideAt: number; notice: number; catchK: number; tick: number; noise: number; knows: number; calm: number; margin: number; /** m of error they do not bother about */ easy: number; /** s a car needs to answer, which they allow for */ ahead: number }
export const PEOPLE: Record<Skill, Person> = {
  beginner: { pace: 0.74, see: 0.13, hand: 0.075, foresee: 0.9, look: 1, wander: 0.5, gainError: 0.1, slideAt: 1.15, notice: 0.12, catchK: 0.8, tick: 0.11, noise: 0.05, knows: .3, calm: 1, margin: 0.7, easy: 0.35, ahead: 0.05 },
  expert: { pace: 0.8, see: 0.11, hand: 0.05, foresee: 1, look: 0.7, wander: 0.15, gainError: 0.04, slideAt: 0.95, notice: 0.03, catchK: 1.3, tick: 0.07, noise: 0.025, knows: 1, calm: 1.7, margin: 0.8, easy: 0, ahead: 0.1 },
};
/** Smoothly wandering number with standard deviation 1 and memory `tau` seconds. */
class Drift { x: number; readonly tau: number; readonly r: Rng; constructor(tau: number, r: Rng) { this.tau = tau; this.r = r; this.x = gauss(r); } next(dt: number): number { const a = Math.exp(-dt / this.tau); this.x = this.x * a + Math.sqrt(1 - a * a) * gauss(this.r); return this.x; } }
const gauss = (r: Rng) => { let a = 0; for (let i = 0; i < 6; i++) a += r.next(); return (a - 3) * 1.414; };

interface Seen { x: number; z: number; vx: number; vz: number; hx: number; hz: number; yaw: number; speed: number; slide: number; /** slip angle of the rear axle, rad */ beta: number; s: number; lat: number; steer: number; front: number; rear: number; /** how fast the path bends, right positive, rad/s: felt in the seat */ bend: number }
const SENSE = true;
const KEYS = { left: 'ArrowLeft', right: 'ArrowRight', throttle: 'ArrowUp', brake: 'ArrowDown' } as const;

export class Human {
  readonly device: Device; readonly p: Person; readonly rng: Rng; readonly desk = new World(); readonly input: InputManager;
  private readonly pad: MockPad | null; private readonly past: Seen[] = []; private readonly line: RacingLine; private readonly plan: Float32Array;
  private readonly keys = { left: false, right: false, throttle: false, brake: false }; private readonly due: { t: number; key: keyof typeof KEYS; on: boolean }[] = []; private readonly changed = { left: -9, right: -9, throttle: -9, brake: -9 };
  private t = 0; private think = 0; private want = 0; private hand = 0; private gas = 0; private stop = 0; private slideSince = -1;
  private readonly offset: Drift; private readonly gain: Drift; private readonly shake: Drift; private readonly foot: Drift; private readonly eye: Drift;
  /** `line` is the line they aim for, `plan` the speeds they mean to drive, per line sample. */
  constructor(device: Device, skill: Skill, seed: number, line: RacingLine, plan: Float32Array, spec: CarSpec, options: Partial<InputManager['options']> = {}) {
    this.device = device; this.p = PEOPLE[skill]; this.rng = new Rng(seed); this.line = line; this.plan = plan; this.input = new InputManager(this.desk.env({ hid: null })); this.input.setOptions(options); this.peak = peakSlipAngle(spec.tyres.rear); this.car = carFeel(spec); this.input.setCar(this.car);
    this.pad = device === 'gamepad' ? mockPad('Xbox Controller (STANDARD GAMEPAD Vendor: 045e Product: 02fd)', 0, 4, 17, 'standard') : device === 'wheel' ? mockPad(T248, 0, 10, 26) : null;
    if (this.pad) { this.desk.pads = [this.pad]; if (device === 'wheel') { this.pad.axes[1] = this.pad.axes[5] = this.pad.axes[6] = 1; this.pad.axes[9] = 9 / 7; } }
    this.offset = new Drift(4, this.rng); this.gain = new Drift(6, this.rng); this.shake = new Drift(0.15, this.rng); this.foot = new Drift(0.4, this.rng); this.eye = new Drift(1.5, this.rng);
  }
  private at(a: ArrayLike<number>, s: number, L: number): number { const q = mod(s, L) / this.line.ds, i = Math.floor(q) % this.line.n; return a[i] + (a[(i + 1) % this.line.n] - a[i]) * (q - Math.floor(q)); }
  /** What the finger is doing or about to do. */
  private held(k: keyof typeof KEYS): boolean { return this.due.findLast(d => d.key === k)?.on ?? this.keys[k]; }
  private key(k: keyof typeof KEYS, on: boolean): void { // a finger: decides now, lands a little later, and cannot flutter
    if (this.held(k) === on || this.t - this.changed[k] < 0.055) return;
    this.changed[k] = this.t; this.due.push({ t: this.t + this.p.hand * (0.8 + 0.5 * this.rng.next()), key: k, on });
  }
  private lift(k: keyof typeof KEYS, after: number): void { const d = this.due.findLast(q => q.key === k && q.on), t = d ? d.t : this.t + this.p.hand; this.due.push({ t: t + after * (0.85 + 0.3 * this.rng.next()) + 0.01, key: k, on: false }); }
  /** One drawn frame: looks at the car, moves the hands, polls the input and writes the car's controls. */
  frame(v: Vehicle, tr: TrackModel, dt: number): void {
    const s = v.state, q = s.quat, P = this.p, L = tr.length, spec = v.spec, slideAt = P.slideAt * this.peak; this.t += dt;
    const hx = 1 - 2 * (q.y * q.y + q.z * q.z), hz = 2 * (q.x * q.z - q.w * q.y), rx = 2 * (q.x * q.z + q.w * q.y), rz = 1 - 2 * (q.x * q.x + q.y * q.y), side = s.vel.x * rx + s.vel.z * rz, beta = Math.abs(s.speed) > 2 ? Math.atan2(side, Math.abs(s.speed)) : 0, tail = Math.abs(s.speed) > 3 ? Math.atan2(side + s.angVel.y * spec.frontWeight * spec.wheelbase, Math.abs(s.speed)) : 0;
    this.past.push({ x: s.pos.x, z: s.pos.z, vx: s.vel.x, vz: s.vel.z, hx, hz, yaw: -s.angVel.y, speed: s.speed, slide: beta, beta: tail, s: s.s, lat: s.lat, steer: this.input.value('steer'), front: 0.5 * (s.wheels[0].slip + s.wheels[1].slip), rear: Math.max(s.wheels[2].slip, s.wheels[3].slip), bend: (s.gLat * G) / Math.max(4, Math.abs(s.speed)) }); if (this.past.length > 40) this.past.shift();
    const ago = (sec: number) => this.past[Math.max(0, this.past.length - 1 - Math.round(sec / dt))], o = ago(P.see), now = ago(0.05); this.offset.next(dt); this.gain.next(dt); this.shake.next(dt); this.foot.next(dt); this.eye.next(dt);
    if ((this.think -= dt) <= 0) {
      this.think = this.device === 'keyboard' ? P.tick * (0.7 + 0.6 * this.rng.next()) : 0.03;
      // Where the car will be when the hands have moved, as far as this person can tell
      // They remember what they did with the wheel since, and have a rough idea of how the car answers (two axles with the grip their slip gives)
      const C = this.car, A = C.grip + C.aero * o.speed * o.speed, bite = (n: number) => Math.sin(1.45 * Math.atan(1.884 * n)), T = (P.see + P.hand) * P.foresee + P.ahead, vt = Math.max(3, Math.hypot(o.vx, o.vz)), us = this.car.under * Math.sqrt(this.car.grip / (this.car.grip + this.car.aero * vt * vt)), K = spec.wheelbase + us * vt * vt, top = (this.car.grip + this.car.aero * vt * vt) / (vt * vt);
      const held = this.held('right') ? 1 : this.held('left') ? -1 : 0, turnBy = (x: number, k: number, t: number, yaw: number, slide: number) => { this.twin.steer = x; this.twin.step(t, o.speed, { left: k < 0, right: k > 0, throttle: false, brake: false, clutch: false, handbrake: false }, this.car, this.input.options.keyboardAssist, slide, yaw); return this.twin.steer; };
      let r = o.yaw, sl = o.slide, x = o.x, z = o.z, dx = o.speed > 2 ? o.vx / Math.hypot(o.vx, o.vz) : o.hx, dz = o.speed > 2 ? o.vz / Math.hypot(o.vx, o.vz) : o.hz, est = now.steer;
      const vm = Math.max(7, vt); for (let q = 0; q < T; q += dt) { const w = q < P.see ? ago(Math.max(0.03, P.see - q)).steer : (est = this.device === 'keyboard' ? turnBy(est, held, dt, r, sl) : est);
        const front = bite((w * spec.steerLock - sl - (r * C.front) / vm) / C.peakFront), back = bite(-(sl - (r * C.rear) / vm) / C.peakRear), p = (A * (C.rear * front + C.front * back)) / (spec.wheelbase * vm); // two axles, each with the grip its slip gives
        r += ((A * (front - back)) / (0.95 * spec.wheelbase)) * dt; sl = clamp(sl + (p - r) * dt, -1, 1); const a = p * dt, c1 = Math.cos(a), s1 = Math.sin(a), ex = dx * c1 - dz * s1; dz = dx * s1 + dz * c1; dx = ex; x += dx * vt * dt; z += dz * vt * dt; }
      const sAt = o.s + vt * T, lineAt = (s: number) => { const i = tr.index(s), mid = (tr.wr[i] - tr.wl[i]) / 2, half = (tr.wr[i] + tr.wl[i]) / 2, room = half - 1.1, l = this.at(this.line.lat, s, L) - mid; return mid + clamp(l * (1 - P.margin / half) + P.wander * this.offset.x, -room, room); }; // they keep a little further from the edges than the ideal line
      // Eyes go between a point just ahead and one further down the road; each asks for a bend through it
      const bend = (ahead: number) => { const a = mod(sAt + ahead, L), p = tr.pointAt(a, lineAt(a), v3()), f = (p.x - x) * dx + (p.z - z) * dz, r = -(p.x - x) * dz + (p.z - z) * dx; return (2 * r) / Math.max(1, f * f + r * r); };
      const q0 = tr.pointAt(sAt, lineAt(mod(sAt, L)), v3()), q1 = tr.pointAt(sAt - 5, lineAt(mod(sAt - 5, L)), v3()), q2 = tr.pointAt(sAt + 5, lineAt(mod(sAt + 5, L)), v3()), ql = Math.hypot(q2.x - q1.x, q2.z - q1.z), off = -(x - q0.x) * (q2.z - q1.z) / ql + (z - q0.z) * (q2.x - q1.x) / ql, turnIn = (dx * (q2.z - q1.z) - dz * (q2.x - q1.x)) / ql; // m right of the line, and how far right the line points
      // What they know by heart (the bend they are about to drive) with calm corrections, against simply aiming at the road ahead
      const calm = Math.min(P.calm, vt / 16), known = -this.at(this.line.curvature, sAt + 0.1 * vt, L) * (1 + 0.5 * P.gainError * this.eye.x) + (2 * calm * turnIn) / vt - (calm * calm * (off - clamp(off, -P.easy, P.easy))) / (vt * vt), kap = clamp(P.knows * known + (1 - P.knows) * (0.5 * bend(4 + 0.6 * P.look * vt) + 0.5 * bend(5 + P.look * vt)), -0.95 * top, 0.95 * top), wide = -off * Math.sign(kap);
      let w = (Math.atan(spec.wheelbase * kap) + us * vt * vt * kap) * (1 + P.gainError * this.gain.x) + 0.02 * (vt * kap - o.yaw) + this.trim;
      // "It is not turning enough": they wind on a little more until it does
      const beat = this.device === 'keyboard' ? P.tick : 0.03; this.trim = clamp(this.trim * Math.exp(-beat / (this.slideSince < 0 ? 1.5 : 0.2)) + (this.slideSince < 0 ? 1 : 0) * (vt * kap - o.yaw) * (1.5 / Math.max(4, vt / K)) * beat, -0.06, 0.06);
      const bt = o.beta + clamp(o.bend - o.yaw, -3, 3) * (P.see + P.hand + 0.05) * P.foresee; // where the slide is going
      // Catching a slide: noticed late, answered with opposite lock (the car moves right of its nose: steer right)
      if (Math.abs(o.beta) > slideAt && o.speed > 5) { if (this.slideSince < 0) this.slideSince = this.t; } else this.slideSince = -1;
      const sliding = this.slideSince >= 0 && this.t - this.slideSince > P.notice; if (sliding) w += P.catchK * (bt - Math.sign(o.beta) * slideAt * 0.85);
      else w *= clamp(1 - (o.front - 1.6 - 3 * P.notice) * 0.4, 0.6, 1); // the wheel goes light and the tyres howl: more lock would not help
      this.want = clamp(w / spec.steerLock, -1, 1); const M = this.mind, ay = (vt * vt) / G; M.off = off; M.turnIn = turnIn * 57.3; M.known = known * ay; M.line = -this.at(this.line.curvature, sAt, L) * ay; M.bend = kap * ay; M.top = top * ay; M.yaw = (o.yaw * vt) / G; M.trim = this.trim * 57.3; M.want = this.want * spec.steerLock * 57.3; M.key = this.keys.right ? 1 : this.keys.left ? -1 : 0;
      // Feet: the speed they mean to have a moment from now, judged with a small error
      const grass = Math.abs(o.lat) > (o.lat > 0 ? tr.wr : tr.wl)[tr.index(o.s)] + 0.3, late = Math.abs(kap) * vt * vt > 4 ? clamp((wide - 0.8) * 0.05, 0, 0.15) : 0; // running wide: ease off
      const v1 = this.at(this.plan, sAt + 0.12 * vt, L) * (1 + 0.012 * this.eye.x) * (1 - late) * (grass ? 0.8 : 1), v2 = this.at(this.plan, sAt + 0.45 * vt, L), v3g = v2 * (1 - late), sp = o.speed + (ago(P.see).speed - ago(P.see + 0.1).speed) * (T / 0.1) * 0.8, over = sp - v1, slowing = v2 < v1 - 0.6;
      const need = (v2 * v2 - sp * sp) / (2 * 0.33 * vt + 2), push = Math.min(need, (v3g * v3g - sp * sp) / (2 * 0.33 * vt + 2)), full = 0.9 * G * Math.min(spec.tyres.front.pDx1, spec.tyres.rear.pDx1); // accelerations
      this.stop = need < -1.2 ? clamp(-need / full, 0, 0.85) * clamp(1 - (Math.max(o.front, o.rear) - 1.1 - 3 * P.notice) * 0.9, 0.25, 1) : 0; const pull = Math.min(full, (v.drivetrain.peakPower * 0.85) / (v.mass * Math.max(6, sp))), coast = 0.4 + 0.0006 * sp * sp; // what a full pedal would do, from experience
      this.gas = this.stop > 0 ? 0 : clamp((Math.max(push, 0) + coast + (v1 - sp) * 1.2) / pull, 0, 1); if (sliding) this.gas *= Math.max(0.15, 1 - (Math.abs(o.beta) - slideAt) * 6); this.gas *= clamp(1 - (o.rear - 1 - 2 * P.notice) * 1.2, 0.1, 1);
      // The tyres' grip is shared: the harder the car corners, the gentler the feet. Experts feel that well, beginners half of it
      const busy = Math.min(1, Math.max(Math.abs(kap), Math.abs(o.bend) / vt) / top), left = 1 - (0.3 + 0.7 * P.knows) * (1 - Math.sqrt(1 - 0.95 * busy * busy)); this.gas = Math.min(this.gas, (full * left + coast) / pull); this.stop = Math.min(this.stop, left);
      if (this.device === 'keyboard') {
        // Fingers. They have learned how the wheel on the screen answers the keys, so they know roughly where it will be when a finger lands
        let pick = 0, tap = 9;
        if (sliding) { const e = [-1, 0, 1].map(k => Math.abs(turnBy(est, k, P.tick, r, sl) - this.want)); pick = e[2] < e[1] && e[2] < e[0] ? 1 : e[0] < e[1] ? -1 : 0; }
        else {
          // Hands follow the angle they want on average: what the last dabs gave too much or too little is made up by the next
          this.debt = clamp(this.debt * Math.exp(-P.tick / 0.2) + (this.want - now.steer) * P.tick, -0.02, 0.02); let best = Infinity;
          for (const k of [0, -1, 1]) for (const hold of k === 0 ? [9] : [0.05, 0.08, 9]) { let u = est, sum = 0; for (let i = 0; i < 10; i++) { u = turnBy(u, i * 0.02 < hold ? k : 0, 0.02, r, sl); sum += u * 0.02; } const c = Math.abs(sum - this.want * 0.2 - this.debt) + (k !== 0 ? 0.008 : 0); if (c < best) { best = c; pick = k; tap = hold; } }
        }
        this.key('right', pick > 0); this.key('left', pick < 0); if (pick !== 0 && tap < P.tick * 1.3) this.lift(pick > 0 ? 'right' : 'left', tap); // a dab is one movement: down and up
        // Feet: a pedal is all or nothing here, so half throttle becomes tapping
        this.gasDebt = clamp(this.gasDebt * 0.8 + (this.gas - this.input.value('throttle')) * P.tick, -0.15, 0.15); this.stopDebt = clamp(this.stopDebt * 0.8 + (this.stop - this.input.value('brake')) * P.tick, -0.15, 0.15);
        const press = (want: number, have: number, debt: number, on: boolean) => want > 0.93 || (want > 0.04 && (want - have) * P.tick + debt > (on ? -0.012 : 0.012));
        this.key('brake', press(this.stop, this.input.value('brake'), this.stopDebt, this.keys.brake) && this.stop > 0); this.key('throttle', this.stop === 0 && press(this.gas, this.input.value('throttle'), this.gasDebt, this.keys.throttle));
      }
    }
    if (this.device === 'keyboard') { for (let i = 0; i < this.due.length; i++) if (this.due[i].t <= this.t) { const d = this.due.splice(i--, 1)[0]; this.keys[d.key] = d.on; this.desk.key(d.on ? 'keydown' : 'keyup', KEYS[d.key]); } }
    else this.analogue(v, dt);
    if (SENSE && 'sense' in this.input) this.input.sense(s); this.input.poll(dt, s.speed, SENSE ? undefined : beta); this.input.writeControls(v.controls);
  }
  /** What they were thinking at the last look, for tools/feel-trace.mjs: m, degrees and g. */
  readonly mind = { off: 0, turnIn: 0, known: 0, line: 0, bend: 0, top: 0, yaw: 0, trim: 0, want: 0, key: 0 };
  private trim = 0; private debt = 0; private gasDebt = 0; private stopDebt = 0; private readonly twin = new KeyboardDriver(); private a = 0; private b = 0; private readonly peak: number; private readonly car: CarFeelData;
  private analogue(v: Vehicle, dt: number): void {
    const P = this.p, pad = this.pad!, spec = v.spec, lagT = this.device === 'wheel' ? 0.07 : 0.055, near = 1 - Math.exp(-dt / lagT); this.a += (this.gas - this.a) * (1 - Math.exp(-dt / 0.08)); this.b += (this.stop - this.b) * (1 - Math.exp(-dt / 0.06));
    const gas = clamp(this.a * (1 + P.noise * this.foot.x), 0, 1), stop = clamp(this.b * (1 + P.noise * this.foot.x), 0, 1), back = (x: number) => (x > 0.01 ? 0.03 + 0.95 * x : 0); // knows the dead zone
    if (this.device === 'gamepad') {
      const lim = steerAuthority(v.state.speed, this.car, 0.75), x = clamp(this.want / lim, -1, 1), th = Math.sign(x) * (Math.abs(x) < 0.02 ? 0 : 0.08 + 0.89 * Math.pow(Math.abs(x), 1 / 1.5)); // the thumb has learned the stick's curve
      this.hand += (th - this.hand) * near; pad.axes[0] = clamp(this.hand + P.noise * this.shake.x * (0.3 + Math.abs(this.hand)), -1, 1); press(pad, 7, back(gas)); press(pad, 6, back(Math.pow(stop, 1 / 1.3)));
    } else {
      const range = Math.min(this.input.options.steeringRange, 900), deg = (this.want * range) / 2, step = (deg - this.hand) * near, m = (P.knows === 1 ? 1200 : 700) * dt; this.hand += clamp(step, -m, m); pad.axes[0] = clamp((this.hand + P.noise * 14 * this.shake.x) / 450, -1, 1) || 1e-4; pad.axes[5] = 1 - 2 * back(gas); pad.axes[1] = 1 - 2 * back(Math.pow(stop, 1 / 1.3));
    }
  }
}

export interface Drive { laps: number[]; spins: number; slides: number; offs: number; offTime: number; hits: number; resets: number; reversals: number; /** worst body slip, degrees */ worst: number; frontSlide: number; seconds: number; where: string[]; vehicle: Vehicle; aids: { abs: number; tc: number; sc: number }; steerWork: number }
export interface DriveOptions { assists: Assists; laps?: number; seed?: number; setup?: CarSetup; env?: Environment; maxSeconds?: number; options?: Partial<InputManager['options']>; guide?: boolean; onStep?: (v: Vehicle, t: number, h: Human) => void }
/** Standing start from pole, then `laps` whole laps after the first. */
export function driveLaps(tr: TrackModel, spec: CarSpec, line: RacingLine, plan: Float32Array, device: Device, skill: Skill, o: DriveOptions): Drive {
  const env = o.env ?? defaultEnvironment(), world = new RaceWorld(tr, env), v = new Vehicle(spec, o.setup ?? defaultSetup(spec), { ...o.assists }), slot = { pos: v3(), quat: quat(), s: 0, lat: 0 }, seed = o.seed ?? 1; world.add(v); tr.gridSlot(0, slot); world.teleport(0, slot.s, slot.lat, 0);
  if (o.guide !== false && 'guide' in v) (v as { guide: unknown }).guide = line;
  const feel = carFeel(spec), h = new Human(device, skill, seed, line, plan, spec, o.options), s = v.state, want = (o.laps ?? 1) + 1, r: Drive = { laps: [], spins: 0, slides: 0, offs: 0, offTime: 0, hits: 0, resets: 0, reversals: 0, worst: 0, frontSlide: 0, seconds: 0, where: [], vehicle: v, aids: { abs: 0, tc: 0, sc: 0 }, steerWork: 0 };
  let t = 0, next = 0, last = s.s, start = NaN, spun = false, sliding = false, still = 0, turned = 0, peak = 0, dir = 0, prev = 0; const F = 1 / 60, note = (w: string) => { if (r.where.length < 12) r.where.push(`${w}@${s.s.toFixed(0)} ${(s.speed * 3.6).toFixed(0)}kmh`); };
  while (t < (o.maxSeconds ?? 900) && r.laps.length < want) {
    if (t >= next) { h.frame(v, tr, F); next += F; const x = s.steer, big = 0.12 * steerAuthority(s.speed, feel, 0.85); if (dir >= 0 ? x > peak : x < peak) peak = x; else if (Math.abs(x - peak) > big) { dir = x > peak ? 1 : -1; peak = x; r.reversals++; } r.steerWork += Math.abs(x - prev); prev = x; }
    world.step(); t += PHYS_DT; o.onStep?.(v, t, h);
    if (s.absActive) r.aids.abs += PHYS_DT; if (s.tcActive) r.aids.tc += PHYS_DT; if (s.scActive) r.aids.sc += PHYS_DT;
    const q = s.quat, side = s.vel.x * 2 * (q.x * q.z + q.w * q.y) + s.vel.z * (1 - 2 * (q.x * q.x + q.y * q.y)), sp = Math.hypot(s.vel.x, s.vel.z), beta = sp > 3 ? Math.abs(Math.atan2(side, s.speed)) : 0; r.worst = Math.max(r.worst, beta * 57.3);
    if (beta > 1.05 && !spun) { spun = true; r.spins++; note('spin'); } else if (beta < 0.15 && sp > 5) spun = false; if (beta > 0.2 && !sliding) { sliding = true; r.slides++; } else if (beta < 0.08) sliding = false;
    if (0.5 * (s.wheels[0].slip + s.wheels[1].slip) > 1.6 && sp > 5) r.frontSlide += PHYS_DT; if (world.offTrack[0]) r.offTime += PHYS_DT;
    for (const e of world.events) { if (e.type === 'offtrack' && e.on) { r.offs++; note('off'); } if (e.type === 'hit' && e.impulse > 0.5 * v.mass) { r.hits++; note('hit'); } } world.events.length = 0;
    const i = tr.index(s.s), hd = (1 - 2 * (q.y * q.y + q.z * q.z)) * tr.tx[i] + 2 * (q.x * q.z - q.w * q.y) * tr.tz[i]; still = t > 5 && sp < 1.5 ? still + PHYS_DT : 0; turned = hd < 0.3 ? turned + PHYS_DT : 0;
    if (still > 3 || turned > 2.5 || Math.abs(s.lat) > 80) { r.resets++; note('reset'); world.resetToTrack(0); still = turned = 0; spun = sliding = false; last = s.s; start = NaN; world.events.length = 0; }
    if (last > tr.length * 0.75 && s.s < tr.length * 0.25) { if (start === start) r.laps.push(t - start); else if (r.laps.length === 0 && t < 30) { /* leaving the grid */ } else r.laps.push(NaN); start = t; } last = s.s;
  }
  r.seconds = t; return r;
}
