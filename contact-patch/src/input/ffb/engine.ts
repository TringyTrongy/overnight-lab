import type { FfbInput, InputApi } from '../index';
import { clamp, fin, hex4, lag } from '../util';
import { describeHid, type ForceDriver, type HidApi, type HidDevice } from './hid';
import { ForceLimiter, FRAME_TIMEOUT } from './limiter';
import { findPid, PidDriver } from './pid';
import { actuatorOf, RumbleMix, RumblePlayer } from './rumble';
import { ForceSignal, TorqueFeed, type SignalTuning, type WheelMotion } from './signal';
import { hasAnyOutput, ThrustmasterDriver, TM_MODELS, TM_VENDOR } from './thrustmaster';

/** What the engine needs from the input side and the browser. */
export interface FfbHost {
  readonly hid: HidApi | null; now(): number;
  every(ms: number, f: () => void): unknown; cancel(t: unknown): void;
  options(): InputApi['options'];
  /** Wheel angle in degrees, read fresh, or null when there is no wheel. */
  wheelAngle(vendor: number, product: number): number | null;
  /** Degrees lock to lock that the car uses, and what the hardware turns. */
  wheelRange(): number; rotation(vendor: number, product: number): number;
  rumblePad(): Gamepad | null; pedals(): { throttle: number; brake: number };
}
export type FfbStatus = InputApi['ffb']['status'];
/** Kept per wheel model between sessions. `sign` is -1 when the wheel pushes the other way round. */
export interface WheelMemory { tested: boolean; sign: 1 | -1 }

const FILTERS = [{ vendorId: TM_VENDOR }, { usagePage: 0x0f }, { usagePage: 0x01, usage: 0x04 }, { usagePage: 0x01, usage: 0x05 }, { usagePage: 0x02 }];
const QUIET: FfbInput = { steerTorque: 0, speed: 0, roadShake: 0, kerb: 0, slipFront: 0, impact: 0, engineRpm: 0, paused: false };

interface TestRun { phase: 'settle' | 'push' | 'rest'; t: number; dir: 1 | -1; level: number; from: number; moved: [number, number]; done: 0 | 1 | 2 }

export class FfbEngine {
  status: FfbStatus = 'off'; message = 'Force feedback is off.';
  /** Last force sent, -1..1, after every limit. For the dev page and a meter in the menus. */
  force = 0;
  readonly memory = new Map<string, WheelMemory>();
  /** The player connected a wheel before, so it may be picked up again without asking. */
  autoConnect = false;
  private readonly host: FfbHost; private driver: ForceDriver | null = null; private dev: HidDevice | null = null; private timer: unknown = null;
  private readonly signal = new ForceSignal(); private readonly feed = new TorqueFeed(); private readonly limiter = new ForceLimiter();
  private readonly mix = new RumbleMix(); private readonly player = new RumblePlayer(); private rumblePad: Gamepad | null = null;
  private readonly frame: FfbInput = { ...QUIET }; private sinceFrame = Infinity; private lastTick = 0; private blocked = false; private silent = true; private connecting = false; private dead = false;
  /** A knock can last one frame, and a fast screen draws frames faster than the wheel is written: keep the peak until it is used. */
  private impactSeen = true;
  private readonly motion: WheelMotion = { angle: 0, velocity: 0, range: 900 }; private hasMotion = false; private motionAt = 0; private trial: TestRun | null = null;
  private readonly tuning: SignalTuning = { gain: 0.5, minForce: 0, damping: 0.2, road: 0.5, refTorque: 14 };

  constructor(host: FfbHost) { this.host = host; host.hid?.addEventListener('connect', this.onConnect); host.hid?.addEventListener('disconnect', this.onDisconnect); }

  /** 0..1, how much of the force signal is being flattened. Show it as a meter: if it is often lit, turn the strength down. */
  get clip(): number { return this.driver ? this.signal.clip : 0; }
  get testing(): boolean { return !!this.trial; }
  get tested(): boolean { return !!this.mem?.tested; }
  get deviceText(): string { return this.dev ? describeHid(this.dev) : ''; }
  private get key(): string { return this.dev ? `${hex4(this.dev.vendorId)}:${hex4(this.dev.productId)}` : ''; }
  private get mem(): WheelMemory | undefined { return this.memory.get(this.key); }
  /** N m at the car's wheel that ask for full force at strength 1. */
  setTorqueReference(nm: number): void { this.tuning.refTorque = clamp(fin(nm, 14), 3, 60); }
  private say(s: FfbStatus, m: string): void { this.status = s; this.message = m; }

  // ─── Frames from the game
  /** Optional: call once per physics step with the steering torque for a finer signal than one value per frame. */
  sample(torque: number): void { this.feed.push(torque); }
  update(f: FfbInput, dt: number): void {
    const o = this.frame, d = clamp(fin(dt), 0, 0.25);
    o.steerTorque = fin(f.steerTorque); o.speed = fin(f.speed); o.roadShake = fin(f.roadShake); o.kerb = fin(f.kerb); o.slipFront = fin(f.slipFront); o.impact = Math.max(fin(f.impact), this.impactSeen ? 0 : o.impact); this.impactSeen = false; o.engineRpm = fin(f.engineRpm); o.paused = !!f.paused;
    this.sinceFrame = 0; this.feed.frame();
    this.rumble(o, d);
  }
  private rumble(f: FfbInput, dt: number): void {
    const pad = this.host.rumblePad(), a = actuatorOf(pad), gain = this.host.options().rumble;
    if (this.rumblePad && (!pad || pad.index !== this.rumblePad.index)) this.player.stop(actuatorOf(this.rumblePad));
    this.rumblePad = a ? pad : null;
    const on = !!a && gain > 0 && !this.blocked && !f.paused;
    if (on) { const p = this.host.pedals(); this.player.play(a, this.mix.step(f, gain, p.brake, p.throttle, dt), dt); } else if (a) { this.mix.reset(); this.player.play(a, this.mix.out, dt); }
    if (!this.driver && !this.connecting && (this.status === 'off' || this.status === 'rumble')) a && gain > 0 ? this.say('rumble', 'Vibration is on for this controller.') : this.say('off', 'Force feedback is off.');
  }
  /** A gear change or a knock that the regular numbers do not show. */
  pulse(kind: 'shift' | 'impact', strength: number): void { this.mix.pulse(kind, strength); if (this.driver) this.signal.pulse(kind === 'shift' ? fin(strength) * 0.2 : strength); }

  // ─── Connecting
  async connectWheel(): Promise<boolean> {
    const { hid } = this.host;
    if (!this.host.options().ffbEnabled) { this.say('off', 'Switch on experimental force feedback first, then connect the wheel.'); return false; }
    if (!hid) { this.say('unsupported', 'This browser cannot send forces to a wheel. Chrome or Edge on a computer can. Steering and pedals still work.'); return false; }
    if (this.connecting) return false;
    let list: HidDevice[];
    this.connecting = true; this.say('connecting', 'Pick your wheel in the browser’s list.');
    try { list = await hid.requestDevice({ filters: FILTERS }); } catch (e) { this.connecting = false; this.say('error', /permissions policy/i.test(text(e)) ? 'The page around the game does not allow force feedback. Open the game in a tab of its own to use it. Steering and pedals still work.' : `The browser did not open its device list: ${text(e)}`); return false; }
    this.connecting = false;
    if (!list.length) { this.say('off', 'No wheel was picked.'); return false; }
    return this.attach(list);
  }
  /** Picks up a wheel the player allowed in an earlier session. Asks nothing, and does nothing unless they had it running before. */
  async resume(): Promise<boolean> {
    const { hid } = this.host; if (!hid || !this.autoConnect || !this.host.options().ffbEnabled || this.driver || this.connecting) return false;
    try { const known = (await hid.getDevices()).filter(d => this.memory.has(`${hex4(d.vendorId)}:${hex4(d.productId)}`)); return known.length && !this.driver && !this.connecting ? await this.attach(known) : false; } catch { return false; }
  }
  private pick(d: HidDevice): ((now: () => number) => ForceDriver) | null {
    const pid = findPid(d.collections); if (pid) return now => new PidDriver(d, pid, this.host.options().ffbDamping, now);
    const tm = d.vendorId === TM_VENDOR ? TM_MODELS[d.productId] : undefined;
    // A device with no output report at all cannot be written to. A second face of the same wheel may have one.
    return tm && hasAnyOutput(d.collections) ? now => new ThrustmasterDriver(d, tm, this.host.rotation(d.vendorId, d.productId), now) : null;
  }
  private async attach(list: HidDevice[]): Promise<boolean> {
    if (this.connecting) return false;
    this.connecting = true;
    await this.drop();
    const dev = list.find(d => this.pick(d)) ?? list[0], make = this.pick(dev);
    this.dev = dev;
    if (!make) { this.connecting = false; this.say('unsupported', refusal(dev)); return false; }
    this.say('connecting', `Connecting to ${dev.productName || 'the wheel'}.`);
    const driver = make(() => this.host.now());
    try {
      if (!dev.opened) await dev.open();
      await driver.start();
    } catch (e) {
      try { await dev.close(); } catch { /* never opened */ }
      this.connecting = false;
      this.say('unsupported', `${dev.productName || 'The wheel'} did not accept force commands from the browser (${text(e)}). Steering and pedals still work. The device report on the diagnostics page shows why.`);
      return false;
    }
    this.connecting = false;
    // Switched off, unplugged or closed while the wheel was being set up.
    if (this.dead || !this.host.options().ffbEnabled || this.dev !== dev) { driver.stop(); void driver.close(); if (this.status === 'connecting') this.say('off', 'Force feedback is off.'); return false; }
    this.driver = driver; this.autoConnect = true; if (!this.mem) this.memory.set(this.key, { tested: false, sign: 1 });
    this.limiter.reset(); this.signal.reset(); this.feed.reset(); this.sinceFrame = Infinity; this.silent = false; this.hasMotion = false; this.lastTick = this.host.now();
    this.timer = this.host.every(driver.interval, () => this.tick());
    this.describe();
    return true;
  }
  private describe(): void {
    if (!this.driver) return;
    this.say('force', this.mem?.tested ? `${this.driver.name} connected. Experimental: strength builds up slowly after every start.`
      : `${this.driver.name} accepted the commands. Force stays very light until you run the test, which finds out which way your wheel pushes. Keep your hands clear of the spokes.`);
  }
  private readonly onConnect = (): void => { void this.resume(); };
  private readonly onDisconnect = (e: { device: HidDevice }): void => { if (e.device !== this.dev) return; this.halt(); this.driver = null; this.dev = null; this.trial = null; this.say('error', 'The wheel was unplugged. Plug it back in to carry on.'); };
  private halt(): void { if (this.timer !== null) this.host.cancel(this.timer); this.timer = null; this.force = 0; this.limiter.reset(); }
  private async drop(): Promise<void> { const d = this.driver; this.halt(); this.driver = null; this.trial = null; if (d) await d.close(); }
  /** Switching the experimental option off lets go of the wheel at once. */
  optionsChanged(): void { if (!this.host.options().ffbEnabled && (this.driver || this.status === 'connecting' || this.status === 'error' || this.status === 'unsupported')) { void this.drop(); this.say('off', 'Force feedback is off.'); } }

  // ─── The device clock
  tick(): void {
    const d = this.driver; if (!d) return;
    const now = this.host.now(), dt = clamp((now - this.lastTick) / 1000, 0, 0.05); this.lastTick = now;
    if (dt <= 0) return;
    this.sinceFrame += dt; this.watch(now);
    if (d.failures >= 5) { d.stop(); this.halt(); this.driver = null; void d.close(); this.say('error', 'The wheel stopped accepting commands, so force feedback was switched off. Connect it again to retry.'); return; }
    // Full strength needs the test and a wheel the game can see turning: without its angle neither the soft lock nor the runaway check works
    const mem = this.mem, tested = !!mem?.tested && this.hasMotion, o = this.host.options(), sign = mem?.sign ?? 1;
    let out: number;
    if (this.trial) {
      if (this.blocked) { this.trial = null; this.testOut = 0; this.describe(); out = 0; }
      else out = this.runTest(this.trial, dt);
    }
    else {
      const t = this.tuning; t.gain = o.ffbGain; t.minForce = o.ffbMinForce; t.damping = d instanceof PidDriver ? o.ffbDamping * 0.5 : o.ffbDamping; t.road = o.ffbRoad;
      const live = !this.blocked && !this.frame.paused && this.sinceFrame < FRAME_TIMEOUT;
      const want = live ? this.signal.step(this.frame, this.feed.fed ? this.feed.read(dt) : null, this.hasMotion ? this.motion : null, t, dt, tested) : 0;
      this.impactSeen = true;
      if (!live) { this.signal.reset(); this.feed.reset(); }
      const trips = this.limiter.trips;
      out = this.limiter.step(want, dt, tested, live, this.motion.velocity);
      if (this.limiter.trips > trips && this.limiter.trips >= 3) { this.fault('The wheel kept spinning by itself, so force feedback was switched off. Run the test again after connecting.'); return; }
    }
    this.force = out;
    if (out === 0 && (this.blocked || this.frame.paused || this.sinceFrame > 1) && !this.trial) { if (!this.silent) { this.silent = true; d.stop(); } return; }
    this.silent = false;
    d.setForce(out * sign);
  }
  private fault(m: string): void { const d = this.driver, mem = this.mem; if (mem) mem.tested = false; d?.stop(); this.halt(); this.driver = null; this.limiter.trips = 0; if (d) void d.close(); this.say('error', m); }
  private watch(now: number): void {
    const a = this.dev ? this.host.wheelAngle(this.dev.vendorId, this.dev.productId) : null;
    if (a === null || !Number.isFinite(a)) { this.hasMotion = false; this.motion.velocity = 0; return; }
    const m = this.motion, dt = (now - this.motionAt) / 1000; m.range = this.host.wheelRange();
    if (!this.hasMotion || dt > 0.25) { this.hasMotion = true; m.angle = a; m.velocity = 0; this.motionAt = now; return; }
    // The browser refreshes pads less often than this runs, so a value that has not changed is only believed after a while.
    if (a === m.angle && dt < 0.03) return;
    m.velocity += ((a - m.angle) / Math.max(dt, 0.001) - m.velocity) * lag(dt, 0.015); m.angle = a; this.motionAt = now;
  }

  // ─── The direction test
  /** Nudges the wheel right, then left, as gently as will move it, and learns whether the wheel obeys or does the opposite. */
  test(): void {
    if (this.driver) {
      if (this.blocked) return;
      this.testOut = 0;
      this.trial = { phase: 'settle', t: 0, dir: 1, level: 0.12, from: 0, moved: [0, 0], done: 0 }; this.limiter.reset(); this.message = 'Testing. Hold the wheel loosely: it nudges right, then left.'; return; }
    const a = actuatorOf(this.host.rumblePad()); if (a && !this.blocked) { this.player.stop(a); this.player.play(a, { strong: 0.7, weak: 0.7, left: 0, right: 0 }, 1); }
  }
  private runTest(r: TestRun, dt: number): number {
    r.t += dt; const a = this.hasMotion ? this.motion.angle : NaN;
    if (!Number.isFinite(a)) { this.trial = null; this.message = 'The test needs to see the wheel turn. Press a button on the wheel so the browser notices it, then test again.'; return 0; }
    if (r.phase === 'push') {
      const moved = a - r.from, fin1 = Math.abs(moved) > 5;
      if (fin1 || r.t > 0.45) {
        if (!fin1 && r.level < 0.3) { r.level += 0.07; r.t = 0; return this.easeTest(r.dir * r.level, dt); }
        r.moved[r.done === 0 ? 0 : 1] = moved * r.dir; r.done = r.done === 0 ? 1 : 2; r.phase = 'rest'; r.t = 0;
      }
      return this.easeTest(r.dir * r.level, dt);
    }
    const out = this.easeTest(0, dt);
    if (r.t > 0.5) {
      if (r.done === 2) { this.finishTest(r); return 0; }
      if (r.done === 1) r.dir = -1;
      r.phase = 'push'; r.t = 0; r.from = a;
    }
    return out;
  }
  private testOut = 0;
  private easeTest(x: number, dt: number): number { this.testOut += clamp(x - this.testOut, -dt * 2.5, dt * 2.5); if (x === 0 && Math.abs(this.testOut) < 0.004) this.testOut = 0; return this.testOut; }
  private finishTest(r: TestRun): void {
    this.trial = null; this.testOut = 0; const mem = this.mem; if (!mem) return; const [p, q] = r.moved, ok = Math.min(Math.abs(p), Math.abs(q)) > 2;
    if (!ok) { this.message = 'The commands were accepted but the wheel did not move enough to tell which way it pushes. Hold it more loosely and test again. If it never moves, this wheel does not take forces from the browser.'; return; }
    if (p * q < 0) { this.message = 'The wheel moved the same way both times, so the test told me nothing. Let go of it and test again.'; return; }
    if (p < 0) mem.sign = mem.sign === 1 ? -1 : 1;
    mem.tested = true; this.limiter.reset(); this.limiter.trips = 0; this.say('force', `The test worked${p < 0 ? ' and the direction was turned round to suit this wheel' : ''}. Force feedback is ready and builds up slowly after every start.`);
  }

  // ─── Stopping
  /** The page lost focus or was hidden. `now` skips the fade, for when there may be no later. */
  block(on: boolean, now = false): void {
    if (on === this.blocked && !now) return;
    this.blocked = on;
    if (on) { this.player.stop(actuatorOf(this.rumblePad)); this.mix.reset(); if (now) this.stop(); } else this.lastTick = this.host.now();
  }
  stop(): void {
    this.trial = null; this.testOut = 0; this.force = 0; this.limiter.reset(); this.signal.reset(); this.feed.reset(); this.sinceFrame = Infinity; this.silent = true;
    this.driver?.stop(); this.player.stop(actuatorOf(this.rumblePad)); this.mix.reset();
  }
  dispose(): void {
    this.dead = true; this.stop(); const d = this.driver; this.halt(); this.driver = null; if (d) void d.close();
    this.host.hid?.removeEventListener('connect', this.onConnect); this.host.hid?.removeEventListener('disconnect', this.onDisconnect);
  }

  /** Text about every device this page may see, to send back when something does not work. */
  async diagnostics(): Promise<string> {
    const lines = [`status ${this.status}: ${this.message}`, `driver ${this.driver?.name ?? 'none'}, last error ${JSON.stringify((this.driver as unknown as { w?: { lastError: string; sent: number } } | null)?.w?.lastError ?? '')}`];
    if (!this.host.hid) lines.push('no WebHID in this browser');
    else try { const l = new Set(await this.host.hid.getDevices()); if (this.dev) l.add(this.dev); for (const d of l) lines.push(describeHid(d), `  speaks the PID standard: ${findPid(d.collections) ? 'yes' : 'no'}, known Thrustmaster model: ${d.vendorId === TM_VENDOR && TM_MODELS[d.productId] ? 'yes' : 'no'}`); if (!l.size) lines.push('no device allowed yet'); } catch (e) { lines.push(`could not list devices: ${text(e)}`); }
    return lines.join('\n');
  }
  save(): unknown { const w: Record<string, WheelMemory> = {}; for (const [k, v] of this.memory) w[k] = { ...v }; return { auto: this.autoConnect, wheels: w }; }
  load(x: unknown): void {
    this.memory.clear(); this.autoConnect = false; if (!x || typeof x !== 'object') return; const s = x as { auto?: unknown; wheels?: unknown }; this.autoConnect = s.auto === true;
    if (s.wheels && typeof s.wheels === 'object') for (const [k, v] of Object.entries(s.wheels).slice(0, 16)) if (/^[0-9a-f]{4}:[0-9a-f]{4}$/.test(k) && v && typeof v === 'object') this.memory.set(k, { tested: (v as WheelMemory).tested === true, sign: (v as WheelMemory).sign === -1 ? -1 : 1 });
  }
}
const text = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 160) || 'no reason given';
function refusal(d: HidDevice): string {
  const name = d.productName || 'This device', rest = 'Steering and pedals still work.';
  if (d.vendorId === TM_VENDOR && d.productId === 0xb65d) return `${name} is in its start-up mode. Install Thrustmaster’s own driver, plug the wheel in again and retry. ${rest}`;
  if (d.vendorId === TM_VENDOR && (d.productId === 0xb677 || d.productId === 0xb67f)) return `The T150 and TMX use a different force protocol that is not built in. ${rest}`;
  if (d.vendorId === TM_VENDOR && TM_MODELS[d.productId]) return `${name} shows the browser no way to send it anything. ${rest}`;
  return `${name} does not offer a kind of force feedback this game can use from a browser. ${rest}`;
}
