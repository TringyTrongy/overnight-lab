import type { CarState, DriverControls } from '../core/types';
import type { ActionId, InputApi, InputDevice } from './index';
import { ACTIONS, actionInfo, GEARS, REPEATING, type ActionInfo } from './actions';
import { Calibration } from './calibrate';
import { type DeviceInfo, identify, KEYBOARD_MAP, type Platform } from './devices';
import { FfbEngine } from './ffb/engine';
import { actuatorOf } from './ffb/rumble';
import type { HidApi } from './ffb/hid';
import { type CarFeel, DEFAULT_CAR, KeyboardDriver, type KeyboardWish, steerAuthority, stickCurve } from './keyboard';
import { PadState, type Profile } from './padstate';
import { type ActionMap, axisSigned, cloneMap, hatOctant, MAX_SOURCES, overlaps, readMap, sameSource, type Source, sourceLabel } from './sources';
import { approach, clamp, clamp01, fin, lag } from './util';

export type InputOptions = InputApi['options'];
export const DEFAULT_OPTIONS: Readonly<InputOptions> = { steeringRange: 540, steerLinearity: 1, steerDeadzone: 0, pedalDeadzone: 0.03, brakeGamma: 1.3, keyboardAssist: 0.85, ffbEnabled: false, ffbGain: 0.5, ffbMinForce: 0.04, ffbDamping: 0.2, ffbRoad: 0.5, rumble: 0.7 };
const LIMITS: Readonly<Record<Exclude<keyof InputOptions, 'ffbEnabled'>, readonly [number, number]>> = { steeringRange: [180, 1080], steerLinearity: [0.5, 3], steerDeadzone: [0, 0.3], pedalDeadzone: [0, 0.3], brakeGamma: [0.5, 3], keyboardAssist: [0, 1], ffbGain: [0, 1], ffbMinForce: [0, 0.2], ffbDamping: [0, 1], ffbRoad: [0, 1], rumble: [0, 1] };

type Listener = (e: any) => void;
interface Target { addEventListener(t: string, f: Listener, o?: unknown): void; removeEventListener(t: string, f: Listener, o?: unknown): void }
/** The browser, or a stand-in for tests. */
export interface InputEnv {
  window: Target | null; document: (Target & { hidden?: boolean; activeElement?: unknown }) | null;
  getGamepads(): ArrayLike<Gamepad | null>; hid: HidApi | null; platform: Platform; now(): number;
  every(ms: number, f: () => void): unknown; cancel(t: unknown): void;
}
export function browserEnv(): InputEnv {
  const g = globalThis as any, nav = g.navigator, ua = `${nav?.userAgentData?.platform ?? ''} ${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`;
  return {
    window: g.window ?? null, document: g.document ?? null, hid: nav?.hid ?? null,
    getGamepads: () => { try { return nav?.getGamepads?.() ?? []; } catch { return []; } },
    platform: /win/i.test(ua) && !/darwin/i.test(ua) ? 'windows' : /mac|iphone|ipad/i.test(ua) ? 'mac' : /linux|android|cros/i.test(ua) ? 'linux' : 'other',
    now: () => performance.now(), every: (ms, f) => setInterval(f, ms), cancel: t => clearInterval(t as number),
  };
}

const some = (x: unknown, lo: number, hi: number): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, lo, hi) : undefined);
/** Typing belongs to the field, not the car. Sliders, tick boxes and buttons are not text. */
export function isTextField(el: unknown): boolean {
  const e = el as { tagName?: string; type?: string; isContentEditable?: boolean } | null; if (!e) return false;
  const tag = (e.tagName ?? '').toUpperCase();
  return e.isContentEditable === true || tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !/^(range|checkbox|radio|button|submit|reset|color|file|image)$/i.test(e.type ?? 'text'));
}
const isControl = (el: unknown): boolean => /^(INPUT|BUTTON|A|SUMMARY)$/.test(((el as { tagName?: string } | null)?.tagName ?? '').toUpperCase());

interface Capture { action: ActionId; done: (r: { device: string; label: string; conflicts: ActionId[] } | null) => void; base: Map<PadState, { axes: Float32Array; buttons: Float32Array }>; left: number }

export class InputManager implements InputApi {
  readonly devices: InputDevice[] = []; lastUsed: 'keyboard' | 'gamepad' | 'wheel' = 'keyboard';
  readonly options: InputOptions = { ...DEFAULT_OPTIONS };
  readonly ffb: FfbEngine;
  /** Actions that the last capture now shares with others in the same group. */
  lastConflicts: ActionId[] = [];
  private readonly env: InputEnv; private readonly pads: PadState[] = []; private readonly keyboard: InputDevice; private keys: ActionMap = cloneMap(KEYBOARD_MAP);
  private readonly profiles = new Map<string, Profile>();
  private readonly down = new Set<string>(); private readonly tapped = new Set<string>();
  private readonly val: Record<string, number> = {}; private readonly now_: Record<string, boolean> = {}; private readonly edge: Record<string, boolean> = {}; private readonly ignore: Record<string, boolean> = {}; private readonly wait: Record<string, number> = {};
  private readonly kb = new KeyboardDriver(); private readonly wish: KeyboardWish = { left: false, right: false, throttle: false, brake: false, clutch: false, handbrake: false };
  private car: CarFeel = { ...DEFAULT_CAR }; private stick = 0; private owner: PadState | 'keys' = 'keys'; private readonly steerRef = new Map<PadState, number>();
  private steer = 0; throttle = 0; brake = 0; private clutch = 0; private handbrake = 0; private up = false; private dn = false; private gear: number | null = null; private hPattern = false;
  private readonly view = { yaw: 0, pitch: 0, back: false }; private focused = true; private immersive = false; private hidden = false; private capture: Capture | null = null; private cal: Calibration | null = null;

  constructor(env: InputEnv = browserEnv()) {
    this.env = env; this.keyboard = { id: 'keyboard', name: 'Keyboard', kind: 'keyboard', index: -1, axes: [], buttons: [], ffb: 'none', connected: true }; this.devices.push(this.keyboard);
    for (const a of ACTIONS) { this.val[a.id] = 0; this.now_[a.id] = this.edge[a.id] = this.ignore[a.id] = false; this.wait[a.id] = 0; }
    this.ffb = new FfbEngine({
      hid: env.hid, now: () => env.now(), every: (ms, f) => env.every(ms, f), cancel: t => env.cancel(t), options: () => this.options,
      wheelAngle: (v, p) => this.wheelAngle(v, p), wheelRange: () => this.wheelRange(this.wheelPad()), rotation: (v, p) => this.wheelPad(v, p)?.profile.rotation ?? 900,
      rumblePad: () => this.rumblePad(), pedals: () => this,
    });
    const w = env.window, d = env.document;
    w?.addEventListener('keydown', this.onKeyDown); w?.addEventListener('keyup', this.onKeyUp); w?.addEventListener('blur', this.onBlur); w?.addEventListener('focus', this.onFocus);
    w?.addEventListener('pagehide', this.onHide); w?.addEventListener('beforeunload', this.onHide); d?.addEventListener('visibilitychange', this.onVisible); d?.addEventListener('freeze', this.onHide);
  }

  // ─── Browser events
  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.capture) { e.preventDefault(); if (!e.repeat) this.captureKey(e.code); return; }
    if (isTextField(e.target) || e.ctrlKey && !/^Control/.test(e.code) && !this.usesMod('Control') || e.metaKey || e.altKey && !/^Alt/.test(e.code) && !this.usesMod('Alt')) return;
    const code = e.code; if (!code) return;
    // Arrows and Space must not scroll the page, but a focused button or slider still gets them.
    if (/^(Arrow|Space|Page|Tab$)/.test(code) && this.usesKey(code) && !isControl(e.target)) e.preventDefault();
    if (e.repeat) return;
    if (!this.down.has(code)) this.tapped.add(code);
    this.down.add(code);
  };
  /** macOS reports no key up for anything let go while Cmd is held, so letting go of Cmd lets go of everything. */
  private readonly onKeyUp = (e: KeyboardEvent): void => { if (/^(Meta|OS)/.test(e.code)) { this.down.clear(); return; } this.down.delete(e.code); };
  private readonly onBlur = (): void => { this.down.clear(); this.tapped.clear(); this.focused = false; this.sleepCheck(); };
  private readonly onFocus = (): void => { this.focused = true; this.sleepCheck(); };
  private readonly onVisible = (): void => { this.hidden = !!this.env.document?.hidden; if (this.hidden) { this.down.clear(); this.tapped.clear(); } this.sleepCheck(this.hidden); };
  private readonly onHide = (): void => { this.down.clear(); this.tapped.clear(); this.ffb.stop(); };
  private get asleep(): boolean { return this.hidden || (!this.focused && !this.immersive); }
  private wasAsleep = false;
  private sleepCheck(now = false): void { if (this.wasAsleep && !this.asleep) this.hush(); this.wasAsleep = this.asleep; this.ffb.block(this.asleep, now); }
  /** In a headset the window often loses focus to the VR software. Tell the input so the wheel and pads keep working. Hiding the page still stops everything. */
  setImmersive(on: boolean): void { this.immersive = on; this.sleepCheck(); }
  /** Ctrl or Alt as a driving key, a clutch for example: then the other keys must work while it is held. */
  private usesMod(name: 'Control' | 'Alt'): boolean { return this.usesKey(`${name}Left`) || this.usesKey(`${name}Right`); }
  private usesKey(code: string): boolean { for (const a in this.keys) for (const s of this.keys[a as ActionId]!) if (s.t === 'key' && s.code === code) return true; return false; }

  // ─── Devices
  private scan(): void {
    const list = this.env.getGamepads(); let changed = false;
    for (const p of this.pads) p.connected = false;
    for (let i = 0; i < list.length; i++) {
      const g = list[i]; if (!g || g.connected === false) continue;
      let p = this.pads.find(q => q.index === g.index && q.id === g.id && !q.connected);
      if (!p) { p = this.addPad(g); changed = true; }
      p.read(g); if (p.fixInversion()) changed = true;
    }
    for (let i = this.pads.length - 1; i >= 0; i--) if (!this.pads[i].connected) { this.lost(this.pads[i]); this.pads.splice(i, 1); changed = true; }
    if (changed) this.listDevices();
    for (let i = 0; i < this.pads.length; i++) {
      const p = this.pads[i], d = this.devices[i + 1];
      for (let k = 0; k < p.nAxes; k++) d.axes[k] = p.axes[k]; for (let k = 0; k < p.nButtons; k++) d.buttons[k] = p.buttons[k];
      d.axes.length = p.nAxes; d.buttons.length = p.nButtons;
      d.ffb = p.info.kind === 'wheel' && this.ffb.status === 'force' ? 'force' : actuatorOf(p.pad) ? 'rumble' : 'none';
    }
  }
  private addPad(g: Gamepad): PadState {
    const info = identify(g.id, g.mapping, g.axes.length, g.buttons.length, this.env.platform);
    // Two identical devices get their own settings, in the order they appear.
    let key = info.key; if (key !== 'std') for (let n = 2; this.pads.some(p => p.connected && p.profileKey === key); n++) key = `${info.key}#${n}`;
    let prof = this.profiles.get(key); if (!prof) this.profiles.set(key, prof = fresh(info)); else fill(prof, info);
    const p = new PadState(g.id, g.index, info, key, prof); this.pads.push(p); return p;
  }
  private lost(p: PadState): void {
    if (this.owner === p) { this.owner = 'keys'; this.kb.steer = this.steer; }
    this.steerRef.delete(p); if (this.cal?.pad === p) this.cal = null; this.capture?.base.delete(p);
    if (GEARS.some(([a]) => p.profile.map[a]?.length)) { this.hPattern = false; this.gear = null; }
  }
  private listDevices(): void {
    this.devices.length = 1;
    for (const p of this.pads) this.devices.push({ id: `${p.profileKey}@${p.index}`, name: p.info.name, kind: p.info.kind, index: p.index, axes: [], buttons: [], ffb: 'none', connected: true });
  }
  private padOf(deviceId: string): PadState | undefined { return this.pads.find(p => `${p.profileKey}@${p.index}` === deviceId); }
  private wheelPad(vendor?: number, product?: number): PadState | null {
    const w = this.pads.filter(p => p.info.kind === 'wheel');
    return w.find(p => p.info.vendor === vendor && p.info.product === product) ?? w[0] ?? null;
  }
  private rumblePad(): Gamepad | null { if (this.lastUsed !== 'gamepad') return null; let best: PadState | null = null; for (const p of this.pads) if (p.info.kind === 'gamepad' && (!best || this.owner === p) && actuatorOf(p.pad)) best = p; return best?.pad ?? null; }
  private wheelAngle(v: number, p: number): number | null {
    const w = this.wheelPad(v, p), s = w?.profile.map.steer?.find(x => x.t === 'axis'); if (!w || !s || s.t !== 'axis' || !w.awake[s.i]) return null;
    // Read straight from the browser: the force loop runs faster than frames are drawn.
    const live = this.env.getGamepads()[w.index], raw = live?.axes[s.i];
    return raw === undefined || !Number.isFinite(raw) ? null : axisSigned(raw, s) * w.profile.rotation / 2;
  }
  /** Degrees lock to lock in use: never more than the hardware can turn. */
  private wheelRange(p: PadState | null): number { return Math.min(this.options.steeringRange, p?.profile.rotation || 900); }
  /** Tells the helpers how the car moves right now. Call it before `poll` with the player's car, so keyboard and stick can use the grip there is. Without it they go by speed alone. */
  sense(s: Pick<CarState, 'quat' | 'vel' | 'angVel' | 'speed'>): void {
    const q = s.quat, right = s.vel.x * 2 * (q.x * q.z + q.w * q.y) + s.vel.y * 2 * (q.y * q.z - q.w * q.x) + s.vel.z * (1 - 2 * (q.x * q.x + q.y * q.y)), up = s.angVel.x * 2 * (q.x * q.y - q.w * q.z) + s.angVel.y * (1 - 2 * (q.x * q.x + q.z * q.z)) + s.angVel.z * 2 * (q.y * q.z + q.w * q.x);
    this.motion.slide = Math.abs(s.speed) > 1.5 ? fin(Math.atan2(right, Math.abs(s.speed))) : 0; this.motion.yaw = s.speed > 1.5 ? -fin(up) : null; this.sensed = true;
  }
  private readonly motion: { slide: number; yaw: number | null } = { slide: 0, yaw: null }; private sensed = false;
  /** Lets the assists know the car. Also useful: `carRotation` gives the real car's lock to lock in degrees, to offer as the steering range. */
  setCar(c: Partial<CarFeel>): void { this.car = { steerLock: clamp(fin(c.steerLock, DEFAULT_CAR.steerLock), 0.1, 1.2), steerRatio: clamp(fin(c.steerRatio, DEFAULT_CAR.steerRatio), 3, 30), wheelbase: clamp(fin(c.wheelbase, DEFAULT_CAR.wheelbase), 1.5, 4.5), front: some(c.front, 0.5, 3), rear: some(c.rear, 0.5, 3), peakFront: some(c.peakFront, 0.04, 0.3), peakRear: some(c.peakRear, 0.04, 0.3), grip: some(c.grip, 3, 40), aero: some(c.aero, 0, 0.1) }; }
  get carRotation(): number { return Math.round((this.car.steerLock * this.car.steerRatio * 360) / Math.PI); }
  deviceInfo(deviceId: string): { calibrated: boolean; confidence: DeviceInfo['confidence']; rotation: number } | null { const p = this.padOf(deviceId); return p ? { calibrated: p.profile.calibrated, confidence: p.info.confidence, rotation: p.profile.rotation } : null; }
  /** How far the hardware turns from lock to lock, for wheels the game does not know or whose own panel limits them. */
  setDeviceRotation(deviceId: string, degrees: number): void { const p = this.padOf(deviceId); if (p && p.info.kind === 'wheel') { p.profile.rotation = clamp(fin(degrees, 900), 90, 2880); p.profile.custom = true; } }

  // ─── Once per frame
  /** `slide`: optional angle, rad, from the car's nose to where it is really going, positive to the right. Lets the keyboard and stick allow enough lock to catch a slide. */
  poll(dt: number, speed: number, slide?: number): void {
    const d = clamp(fin(dt), 0, 0.25), v = Math.abs(fin(speed)), sl = this.sensed ? this.motion.slide : fin(slide), yaw = this.sensed ? this.motion.yaw : null; this.sensed = false;
    this.scan(); this.cal?.poll();
    if (this.capture) this.captureStep(d);
    const off = this.asleep || !!this.capture;
    for (const a of ACTIONS) this.evaluate(a, d, off || (!!this.cal && a.group === 'drive'));
    if (this.tapped.size) this.lastUsed = 'keyboard';
    for (const p of this.pads) if (!off && p.activity > (p.info.kind === 'gamepad' ? 0.2 : 0.05)) this.lastUsed = p.info.kind === 'gamepad' ? 'gamepad' : 'wheel';
    this.drive(d, v, sl, yaw, off || !!this.cal); this.gears(off || !!this.cal); this.looking(d); this.tapped.clear();
  }
  private evaluate(a: ActionInfo, dt: number, off: boolean): void {
    const id = a.id; let v = 0;
    if (!off) {
      const ks = this.keys[id]; if (ks) for (const s of ks) if (s.t === 'key' && (this.down.has(s.code) || this.tapped.has(s.code))) v = 1;
      if (id !== 'steer') for (const p of this.pads) { const list = p.profile.map[id]; if (list) for (const s of list) v = Math.max(v, p.value(s, false)); }
    }
    const was = this.now_[id], on = v > (was ? 0.4 : 0.55);
    if (this.ignore[id]) { if (!on && !off) this.ignore[id] = false; this.val[id] = a.kind === 'analog' && !off ? v : 0; this.now_[id] = this.edge[id] = false; return; }
    this.val[id] = a.kind === 'button' ? (on ? 1 : 0) : v; this.now_[id] = on; this.edge[id] = on && !was;
    if (on && REPEATING.has(id)) { if (!was) this.wait[id] = 0.42; else if ((this.wait[id] -= dt) <= 0) { this.edge[id] = true; this.wait[id] = Math.max(0.02, this.wait[id] + 0.085); } }
  }
  /** Anything held now stays quiet until it is let go: after a capture, and when the window wakes up. */
  private hush(): void { for (const a of ACTIONS) { this.ignore[a.id] = true; this.now_[a.id] = this.edge[a.id] = false; } }

  private analogue(p: PadState, id: 'throttle' | 'brake' | 'clutch' | 'handbrake'): number {
    let best = 0; const list = p.profile.map[id]; if (!list) return 0;
    for (const s of list) {
      const x = p.value(s, false); if (s.t === 'hat' || (s.t === 'btn' && !p.analogue[s.i])) { if (x > 0.5) this.wish[id] = true; continue; }
      const dz = this.options.pedalDeadzone, t = clamp01((x - dz) / (0.98 - dz)); best = Math.max(best, id === 'brake' ? Math.pow(t, this.options.brakeGamma) : t);
    }
    return best;
  }
  private keyHeld(id: ActionId): boolean { const l = this.keys[id]; if (l) for (const s of l) if (s.t === 'key' && (this.down.has(s.code) || this.tapped.has(s.code))) return true; return false; }
  private drive(dt: number, v: number, slide: number, yaw: number | null, off: boolean): void {
    const w = this.wish, o = this.options; let t = 0, b = 0, c = 0, h = 0;
    w.left = w.right = w.throttle = w.brake = w.clutch = w.handbrake = false;
    if (!off) {
      w.left = this.keyHeld('steerLeft'); w.right = this.keyHeld('steerRight'); w.throttle = this.keyHeld('throttle'); w.brake = this.keyHeld('brake'); w.clutch = this.keyHeld('clutch'); w.handbrake = this.keyHeld('handbrake');
      for (const p of this.pads) { t = Math.max(t, this.analogue(p, 'throttle')); b = Math.max(b, this.analogue(p, 'brake')); c = Math.max(c, this.analogue(p, 'clutch')); h = Math.max(h, this.analogue(p, 'handbrake')); }
    }
    let target = 0, owner = this.owner;
    if (!off) for (const p of this.pads) {
      const wheel = p.info.kind === 'wheel', x = this.steerOf(p, wheel), ref = this.steerRef.get(p);
      if (ref === undefined) this.steerRef.set(p, x);
      // A stick takes over when it is pushed, a wheel when it is turned a few degrees from where it was left.
      else if (owner !== p && (wheel ? Math.abs(x - ref) * p.profile.rotation / 2 > 3 : Math.abs(x) > 0.2)) { if (owner !== 'keys') this.steerRef.set(owner, this.steerOf(owner, owner.info.kind === 'wheel')); owner = p; this.lastUsed = wheel ? 'wheel' : 'gamepad'; if (!wheel) this.stick = this.steer; }
      if (owner === p) target = x;
    }
    if (w.left || w.right) { if (owner !== 'keys') { this.kb.steer = this.steer; for (const p of this.pads) this.steerRef.set(p, this.steerOf(p, p.info.kind === 'wheel')); } owner = 'keys'; }
    this.owner = owner;
    this.kb.step(dt, v, w, this.car, o.keyboardAssist, slide, yaw);
    if (off && this.asleep) { this.kb.reset(); this.stick = 0; }
    if (owner === 'keys') this.steer = this.kb.steer;
    else if (off) this.steer = approach(this.steer, 0, dt * 3);
    else if (owner.info.kind === 'wheel') {
      const deg = target * owner.profile.rotation / 2, x = clamp(deg / (this.wheelRange(owner) / 2), -1, 1), dz = o.steerDeadzone, a = clamp01((Math.abs(x) - dz) / (1 - dz));
      this.steer = Math.sign(x) * Math.pow(a, o.steerLinearity);
    } else {
      // A thumb covers full lock in a blink, so the stick asks for a share of the useful lock and gets there at a human pace.
      const x = stickCurve(target, 0.08 + o.steerDeadzone, 1.5 * o.steerLinearity), extra = v > 4 ? clamp(slide, -0.7, 0.7) / this.car.steerLock : 0;
      const lim = clamp01(steerAuthority(v, this.car, 0.75) + Math.max(0, extra * Math.sign(x)));
      this.stick = approach(this.stick, x * lim, dt * (7 - 4 * clamp01(v / 60)) * Math.max(lim, 0.3)); this.steer = this.stick;
    }
    this.throttle = Math.max(t, this.kb.throttle); this.brake = Math.max(b, this.kb.brake); this.clutch = Math.max(c, this.kb.clutch); this.handbrake = Math.max(h, this.kb.handbrake);
    if (off) this.throttle = this.brake = this.clutch = this.handbrake = 0;
  }
  private steerOf(p: PadState, wheel: boolean): number {
    let x = 0; const m = p.profile.map;
    for (const s of m.steer ?? []) { const y = p.value(s, true); if (Math.abs(y) > Math.abs(x)) x = y; }
    if (!wheel || !m.steer?.length) for (const [id, sign] of [['steerLeft', -1], ['steerRight', 1]] as const) for (const s of m[id] ?? []) {
      const y = p.value(s, false); if (s.t !== 'axis') { if (y > 0.5) { if (sign < 0) this.wish.left = true; else this.wish.right = true; } } else if (y > Math.abs(x)) x = y * sign;
    }
    return x;
  }
  private gears(off: boolean): void {
    if (this.edge.shiftUp || this.edge.shiftDown) { this.up ||= this.edge.shiftUp; this.dn ||= this.edge.shiftDown; if (this.hPattern) { this.hPattern = false; this.gear = null; } this.ffb.pulse('shift', 0.6); }
    if (off) return;
    let g: number | null = null, lever = false;
    for (const [a, n] of GEARS) if (this.now_[a]) { g = n; lever = this.pads.some(p => p.profile.map[a]?.some(s => p.held(s))); }
    if (g !== null) { if (g !== this.gear) this.ffb.pulse('shift', 0.4); this.gear = g; this.hPattern = lever; }
    // A lever in no gate is neutral. Number keys have no gate, so their gear stays.
    else if (this.hPattern) this.gear = 0;
  }
  private looking(dt: number): void {
    const want = clamp(this.val.lookLeft - this.val.lookRight, -1, 1) * 1.45; let pitch = 0;
    if (!this.asleep) for (const p of this.pads) if (p.info.standard && p.info.kind === 'gamepad') { const y = stickCurve(p.axes[3], 0.15, 1.5); if (Math.abs(y) > Math.abs(pitch)) pitch = -y * 0.5; }
    this.view.yaw += (want - this.view.yaw) * lag(dt, 0.07); this.view.pitch += (pitch - this.view.pitch) * lag(dt, 0.07); this.view.back = this.now_.lookBack;
  }
  writeControls(c: DriverControls): void {
    c.steer = this.steer; c.throttle = this.throttle; c.brake = this.brake; c.clutch = this.clutch; c.handbrake = this.handbrake;
    if (this.up) c.shiftUp = true; if (this.dn) c.shiftDown = true; this.up = this.dn = false; c.gearSelect = this.gear;
  }
  /** Drops shifts asked for while a menu was open. */
  flushShifts(): void { this.up = this.dn = false; }
  pressed(a: ActionId): boolean { return this.edge[a] ?? false; }
  /** Uses up this frame's press, so that nobody who asks later sees it. */
  swallow(a: ActionId): void { this.edge[a] = false; }
  held(a: ActionId): boolean { return this.now_[a] ?? false; }
  /** Driving actions come back as the car gets them, after ramps, dead zones and curves. */
  value(a: ActionId): number { return a === 'steer' ? this.steer : a === 'throttle' || a === 'brake' || a === 'clutch' || a === 'handbrake' ? this[a] : this.val[a] ?? 0; }
  look(): { yaw: number; pitch: number; back: boolean } { return this.view; }

  // ─── Bindings
  private label(p: PadState, s: Source): string { return sourceLabel(s, p.info.style, p.info.names); }
  labelFor(a: ActionId): string {
    const key = this.keys[a]?.[0];
    if (this.lastUsed !== 'keyboard') for (const p of [...this.pads].sort((x, y) => Number(y === this.owner) - Number(x === this.owner))) { if ((p.info.kind === 'gamepad') !== (this.lastUsed === 'gamepad')) continue; const s = p.profile.map[a]?.[0]; if (s) return this.label(p, s); }
    return key ? sourceLabel(key, 'key') : '';
  }
  private *all(a: ActionId): Generator<{ device: string; label: string; list: Source[]; s: Source; prof: Profile | null }> {
    for (const s of this.keys[a] ?? []) yield { device: 'Keyboard', label: sourceLabel(s, 'key'), list: this.keys[a]!, s, prof: null };
    const seen = new Set<Profile>();
    for (const p of this.pads) { if (seen.has(p.profile)) continue; seen.add(p.profile); for (const s of p.profile.map[a] ?? []) yield { device: p.info.name, label: this.label(p, s), list: p.profile.map[a]!, s, prof: p.profile }; }
  }
  bindingsFor(a: ActionId): { device: string; label: string }[] { return [...this.all(a)].map(({ device, label }) => ({ device, label })); }
  /** Removes one entry, counted as `bindingsFor` lists them. */
  removeBinding(a: ActionId, index: number): void { const b = [...this.all(a)][index]; if (b) { b.list.splice(b.list.indexOf(b.s), 1); if (b.prof) b.prof.custom = true; } }
  clearBinding(a: ActionId): void { this.keys[a] = []; for (const p of this.pads) { p.profile.map[a] = []; p.profile.custom = true; } }
  /** Back to the defaults. What calibration measured is kept, because it describes the hardware and not a taste. */
  resetBindings(): void {
    this.keys = cloneMap(KEYBOARD_MAP);
    for (const [k, prof] of this.profiles) {
      const p = this.pads.find(q => q.profileKey === k); if (!p) { if (!prof.calibrated) this.profiles.delete(k); continue; }
      const m = cloneMap(p.info.map); if (prof.calibrated) for (const a of ['steer', 'throttle', 'brake', 'clutch'] as const) m[a] = prof.map[a];
      prof.map = m; prof.custom = prof.calibrated;
    }
  }
  /** Other actions of the same group that listen to something this action listens to. */
  conflictsFor(a: ActionId): { action: ActionId; label: string }[] {
    const g = actionInfo(a).group, out: { action: ActionId; label: string }[] = [], mine = [...this.all(a)];
    for (const o of ACTIONS) { if (o.id === a || o.group !== g) continue; for (const x of this.all(o.id)) if (mine.some(m => m.prof === x.prof && overlaps(m.s, x.s))) { out.push({ action: o.id, label: o.label }); break; } }
    return out;
  }

  /** Waits for the next key, button or axis movement and adds it to the action. Esc cancels. Resolves to null after 12 s with nothing. */
  startCapture(a: ActionId): Promise<{ device: string; label: string; conflicts: ActionId[] } | null> {
    this.cancelCapture(); this.scan(); this.lastConflicts = [];
    return new Promise(done => { const base: Capture['base'] = new Map(); for (const p of this.pads) base.set(p, { axes: p.axes.slice(), buttons: p.buttons.slice() }); this.capture = { action: a, done, base, left: 12 }; });
  }
  cancelCapture(): void { this.endCapture(null); }
  get capturing(): ActionId | null { return this.capture?.action ?? null; }
  private endCapture(r: { device: string; label: string } | null): void { const c = this.capture; if (!c) return; this.capture = null; this.hush(); this.lastConflicts = r ? this.conflictsFor(c.action).map(x => x.action) : []; c.done(r && { ...r, conflicts: this.lastConflicts }); }
  private bind(map: ActionMap, a: ActionId, s: Source): void { const l = (map[a] ?? []).filter(o => !sameSource(o, s)); l.push(s); if (l.length > MAX_SOURCES) l.shift(); map[a] = l; }
  private captureKey(code: string): void {
    const c = this.capture!; if (code === 'Escape' || !code) { this.cancelCapture(); return; }
    if (actionInfo(c.action).kind === 'axis') return; // a key cannot be a whole steering axis
    this.bind(this.keys, c.action, { t: 'key', code }); this.down.add(code); this.endCapture({ device: 'Keyboard', label: sourceLabel({ t: 'key', code }, 'key') });
  }
  private captureStep(dt: number): void {
    const c = this.capture!; c.left -= dt; if (c.left <= 0) { this.cancelCapture(); return; }
    const kind = actionInfo(c.action).kind;
    for (const p of this.pads) {
      let b = c.base.get(p); if (!b) { c.base.set(p, b = { axes: p.axes.slice(), buttons: p.buttons.slice() }); continue; }
      let s: Source | null = null;
      if (kind !== 'axis') for (let i = 0; i < p.nButtons && !s; i++) { if (p.buttons[i] < 0.3) b.buttons[i] = 0; else if (p.buttons[i] > 0.6 && b.buttons[i] < 0.3) s = { t: 'btn', i }; }
      for (let i = 0; i < p.nAxes && !s; i++) {
        // An axis that has only now sent its first value has not been moved by anyone.
        if (p.justWoke[i]) { b.axes[i] = p.axes[i]; continue; }
        const from = b.axes[i], to = p.axes[i], oct = hatOctant(to);
        if (Math.abs(from) > 1.05) { if (oct >= 0 && oct % 2 === 0 && kind !== 'axis') s = { t: 'hat', i, dir: (['up', 'right', 'down', 'left'] as const)[oct / 2] }; continue; }
        if (Math.abs(to) > 1.05 || Math.abs(to - from) < 0.5) continue;
        if (kind === 'axis') s = { t: 'axis', i, lo: -1, hi: 1, c: 0 };
        else { const lo = Math.abs(from) < 0.2 ? 0 : from > 0.8 ? 1 : from < -0.8 ? -1 : from; s = { t: 'axis', i, lo, hi: to > from ? 1 : -1 }; }
      }
      if (!s) continue;
      if (kind === 'axis') p.profile.map[c.action] = [s]; else this.bind(p.profile.map, c.action, s);
      p.profile.custom = true; this.endCapture({ device: p.info.name, label: this.label(p, s) }); return;
    }
  }

  // ─── Calibration
  readonly calibrate = ((m: InputManager) => ({
    start(deviceId: string): void { m.scan(); const p = m.padOf(deviceId); m.cal = p ? new Calibration(p) : null; m.ffb.stop(); },
    /** The sentence to show, or null when no calibration is running. */
    get step(): string | null { return m.cal?.prompt ?? null; },
    get stepId(): string | null { return m.cal?.stepId ?? null; },
    get progress(): number { return m.cal?.progress ?? 0; },
    next(): void { const c = m.cal; if (!c) return; m.scan(); c.poll(); if (c.next()) { c.apply(); m.cal = null; m.steerRef.clear(); if (c.pad.info.kind === 'wheel') m.owner = c.pad; m.hush(); } },
    cancel(): void { if (m.cal) { m.cal = null; m.hush(); } },
  }))(this);

  // ─── Settings
  setOptions(p: Partial<InputOptions>): void {
    for (const k in LIMITS) { const key = k as keyof typeof LIMITS, v = p[key]; if (typeof v === 'number' && Number.isFinite(v)) this.options[key] = clamp(v, LIMITS[key][0], LIMITS[key][1]); }
    if (typeof p.ffbEnabled === 'boolean') this.options.ffbEnabled = p.ffbEnabled;
    this.ffb.optionsChanged();
  }
  save(): unknown {
    const profiles: Record<string, unknown> = {}; for (const [k, p] of this.profiles) if (p.custom || p.calibrated) profiles[k] = { name: p.name, rotation: p.rotation, calibrated: p.calibrated, map: cloneMap(p.map) };
    return { v: 1, options: { ...this.options }, keys: cloneMap(this.keys), profiles, ffb: this.ffb.save() };
  }
  /** Takes anything. Whatever is damaged or unknown is left at its default. */
  load(data: unknown): void {
    this.cancelCapture(); this.cal = null;
    const s = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    Object.assign(this.options, DEFAULT_OPTIONS); if (s.options && typeof s.options === 'object') this.setOptions(s.options as Partial<InputOptions>); else this.ffb.optionsChanged();
    const keys = readMap(s.keys, true); this.keys = cloneMap(KEYBOARD_MAP); if (keys) Object.assign(this.keys, keys);
    this.profiles.clear();
    if (s.profiles && typeof s.profiles === 'object') for (const [k, raw] of Object.entries(s.profiles).slice(0, 40)) {
      if (!/^(std|name:[a-z0-9-]{0,40}|[0-9a-f]{4}:[0-9a-f]{4})(\/std)?(#\d{1,2})?$/.test(k) || !raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>, map = readMap(r.map, false); if (!map) continue;
      this.profiles.set(k, { name: typeof r.name === 'string' ? r.name.slice(0, 80) : 'Controller', map, rotation: clamp(fin(r.rotation), 0, 2880), calibrated: r.calibrated === true, custom: true });
    }
    // Devices already plugged in pick up their stored settings, with defaults for actions the save does not mention.
    for (const p of this.pads) { let prof = this.profiles.get(p.profileKey); if (!prof) this.profiles.set(p.profileKey, prof = fresh(p.info)); else fill(prof, p.info); p.profile = prof; }
    this.ffb.load(s.ffb); this.hush(); void this.ffb.resume();
  }
  /** Text to send back when a controller is mapped wrongly or force feedback fails: what the browser reports, no serial numbers. */
  async diagnostics(): Promise<string> {
    const n = (a: Float32Array, k: number) => [...a.slice(0, k)].map(v => v.toFixed(3)).join(' ');
    const pads = this.pads.map(p => `pad ${p.index} "${p.id}" mapping "${p.pad?.mapping ?? ''}" read as ${p.info.kind} ${p.info.name}, ${p.info.confidence}${p.profile.calibrated ? ', calibrated' : ''}\n  axes ${n(p.axes, p.nAxes)}\n  awake ${[...p.awake.slice(0, p.nAxes)].join('')}  buttons ${p.nButtons}, down ${[...p.buttons.slice(0, p.nButtons)].flatMap((v, i) => (v > 0.5 ? [i + 1] : [])).join(' ') || 'none'}\n  map ${JSON.stringify(p.profile.map)}`);
    return [`platform ${this.env.platform}`, ...(pads.length ? pads : ['no controller seen by the browser']), await this.ffb.diagnostics()].join('\n');
  }
  dispose(): void {
    this.cancelCapture(); this.ffb.dispose(); const w = this.env.window, d = this.env.document;
    w?.removeEventListener('keydown', this.onKeyDown); w?.removeEventListener('keyup', this.onKeyUp); w?.removeEventListener('blur', this.onBlur); w?.removeEventListener('focus', this.onFocus);
    w?.removeEventListener('pagehide', this.onHide); w?.removeEventListener('beforeunload', this.onHide); d?.removeEventListener('visibilitychange', this.onVisible); d?.removeEventListener('freeze', this.onHide);
  }
}
const fresh = (i: DeviceInfo): Profile => ({ name: i.name, map: cloneMap(i.map), rotation: i.rotation, calibrated: false, custom: false });
/** A stored profile may be older than an action. What it does not mention gets the default, what it lists as empty stays empty. */
function fill(p: Profile, i: DeviceInfo): void { for (const a in i.map) p.map[a as ActionId] ??= i.map[a as ActionId]!.map(s => ({ ...s })); if (!p.rotation) p.rotation = i.rotation; }
