import { afterEach, describe, expect, it } from 'vitest';
import { InputManager } from '../src/input/index';
import type { FfbInput } from '../src/input/index';
import { ForceLimiter, HARD_CAP, MAX_RATE, UNTESTED_CAP } from '../src/input/ffb/limiter';
import { ForceSignal, minForce, softClip, softLock, TorqueFeed } from '../src/input/ffb/signal';
import { constantMessage, damperMessage, effectMessage, findPid, operationMessage, Pid, ReportLayout } from '../src/input/ffb/pid';
import { TM_FULL, TM_MODELS, tmMessages } from '../src/input/ffb/thrustmaster';
import { describeHid } from '../src/input/ffb/hid';
import { MockHid, mockPad, pidCollections, press, t248, tmCollections, wakeWheel, World, type MockPad } from './input-mocks';

const F = (o: Partial<FfbInput> = {}): FfbInput => ({ steerTorque: 0, speed: 30, roadShake: 0, kerb: 0, slipFront: 0.3, impact: 0, engineRpm: 5000, paused: false, ...o });
const TUNE = { gain: 0.5, minForce: 0.04, damping: 0.2, road: 0.5, refTorque: 14 };
const hex = (a: Iterable<number>, n = 99) => [...a].slice(0, n).map(x => x.toString(16).padStart(2, '0')).join(' ');
const s16 = (d: number[], i: number) => ((d[i] | (d[i + 1] << 8)) << 16) >> 16;
let live: InputManager | null = null; afterEach(() => { live?.dispose(); live = null; });

/** A wheel with weight: the force it is sent turns it, so tests can close the loop. */
class Rig {
  w = new World(); pad: MockPad = t248(); hid: MockHid; m: InputManager; f = F(); angle = 0; vel = 0; reverse = 1; hold = 1; feeding = true;
  constructor(kind: 'tm' | 'pid' = 'tm') {
    this.hid = kind === 'tm' ? new MockHid(0x44f, 0xb696, tmCollections()) : new MockHid(0x44f, 0xb696, pidCollections()); this.hid.clock = () => this.w.t; this.w.pads = [this.pad]; wakeWheel(this.pad); this.w.picked = [this.hid]; this.kind = kind;
    this.m = live = new InputManager(this.w.env()); this.m.poll(0.016, 0); this.m.setOptions({ ffbEnabled: true });
  }
  kind: 'tm' | 'pid';
  /** Last force the device was told, -1..1. */
  get force(): number { for (let i = this.hid.sent.length - 1; i >= 0; i--) { const s = this.hid.sent[i]; if (this.kind === 'tm' ? s.id === 0x60 && s.data[0] === 0 && (s.data[2] === 0x0a || s.data[2] === 0x6a) : s.id === 5 && !s.feature) return this.kind === 'tm' ? s16(s.data, 3) / TM_FULL : s16(s.data, 1) / 10000; } return 0; }
  async run(ms: number): Promise<void> {
    let n = 0; await this.w.run(ms, () => {
      this.vel += ((this.force * this.reverse * 9000 - this.vel * 6) * this.hold) * 0.001; if (!this.hold) this.vel = 0; this.angle = Math.max(-450, Math.min(450, this.angle + this.vel * 0.001)); this.pad.axes[0] = this.angle / 450 || 0.0001;
      if (n++ % 16 === 0) { this.m.poll(0.016, this.f.speed); if (this.feeding) this.m.ffb.update(this.f, 0.016); }
    });
  }
  async ready(): Promise<void> { expect(await this.m.ffb.connectWheel()).toBe(true); this.m.ffb.test(); await this.run(5000); expect(this.m.ffb.tested, this.m.ffb.message).toBe(true); this.angle = this.vel = 0; }
}

describe('Thrustmaster messages', () => {
  const m = TM_MODELS[0xb696];
  it('match the published captures byte for byte', () => {
    expect(hex(tmMessages.setLevel(m, 1, 0x1605 / TM_FULL), 6)).toBe('00 01 0a 05 16 00');
    expect(hex(tmMessages.setLevel(m, 1, 1), 5)).toBe('00 01 0a fd 3f'); expect(hex(tmMessages.setLevel(m, 1, -1), 5)).toBe('00 01 0a 03 c0');
    expect(hex(tmMessages.upload(m, 1, 0, 6135), 25)).toBe('00 01 6a 00 00 00 00 00 00 00 00 00 00 00 4f f7 17 00 00 00 00 00 ff ff 00');
    expect(hex(tmMessages.play(m, 1), 7)).toBe('00 01 89 41 01 00 00'); expect(hex(tmMessages.stop(m, 1), 5)).toBe('00 01 89 00 00');
    expect(hex(tmMessages.gain(m, 0xbf / 255), 3)).toBe('02 bf 00'); expect(tmMessages.autocentreOff(m).map(b => hex(b, 4))).toEqual(['08 04 01 00', '08 03 00 00']);
    expect(hex(tmMessages.range(m, 900), 5)).toBe('08 11 f0 d2 00'); expect(hex(tmMessages.range(m, 5000), 4)).toBe('08 11 f0 d2'); expect(hex(tmMessages.range(TM_MODELS[0xb66e], 1080), 4)).toBe('08 11 20 fd');
    expect(tmMessages.open(m).map(b => hex(b, 2))).toEqual(['01 04', '01 05']); expect(tmMessages.close(m).map(b => hex(b, 2))).toEqual(['01 05', '01 00']); expect(tmMessages.open(TM_MODELS[0xb66e]).map(b => hex(b, 2))).toEqual(['01 05']);
  });
  it('are always whole reports and never hold a wild force', () => {
    for (const x of [NaN, Infinity, -Infinity, 1e9]) { const b = [...tmMessages.setLevel(m, 1, x)]; expect(b.length).toBe(63); expect(Math.abs(s16(b, 3))).toBeLessThanOrEqual(TM_FULL); } expect(tmMessages.play(TM_MODELS[0xb66d], 1).length).toBe(31);
  });
});

describe('PID messages', () => {
  const r = findPid(pidCollections())!;
  it('are laid out from the descriptor', () => {
    expect([r.setEffect, r.setCondition!, r.setConstant, r.operation, r.control!, r.gain!, r.create!, r.load!].map(l => [l.id, l.bytes, l.feature])).toEqual([[1, 17, false], [3, 14, false], [5, 3, false], [10, 3, false], [12, 1, false], [13, 1, false], [5, 3, true], [6, 4, true]]);
    expect(hex(constantMessage(r, 3, 1))).toBe('03 10 27'); expect(hex(constantMessage(r, 3, -0.5))).toBe('03 78 ec'); expect(hex(operationMessage(r, 3, Pid.Start))).toBe('03 01 01'); expect(hex(operationMessage(r, 3, Pid.Stop))).toBe('03 03 00');
  });
  it('describe a constant force along the steering axis', () => { // index, type 1, 1000 ms, repeat 0, sample 0, gain full, no trigger, X on + direction on, quarter turn, second axis 0, offsets 0
    expect(hex(effectMessage(r, 3, Pid.Constant, 1000))).toBe('03 01 e8 03 00 00 00 00 ff 00 05 40 00 00 00 00 00'); expect(effectMessage(r, 4, Pid.Damper, 1000)[1]).toBe(4);
  });
  it('describe a damper', () => { const b = [...damperMessage(r, 4, 0.5)!]; expect(b[0]).toBe(4); expect(s16(b, 4)).toBe(5000); expect(s16(b, 6)).toBe(5000); expect(s16(b, 8)).toBe(5000); });
  it('cope with choices written as single bits, ranges and sloppy maximums', () => {
    const l = new ReportLayout({ reportId: 9, items: [{ isRange: true, usageMinimum: 0xf0097, usageMaximum: 0xf009c, usages: [], reportSize: 1, reportCount: 8, logicalMinimum: 0, logicalMaximum: 1 }, { usages: [0xf0050], reportSize: 16, reportCount: 1, logicalMinimum: 0, logicalMaximum: -1 }] }, false), b = l.buffer(); l.choose(b, Pid.Reset); l.put(b, Pid.Duration, 70000); expect(hex(b)).toBe('08 ff ff');
  });
  it('is not claimed for a wheel without the reports', () => { expect(findPid(tmCollections())).toBeNull(); expect(findPid([])).toBeNull(); });
});

describe('signal and limits', () => {
  it('stays finite and inside the caps whatever comes in', () => {
    const sig = new ForceSignal(), lim = new ForceLimiter(), odd = [0, 1, -1, NaN, Infinity, -Infinity, 1e12, -1e12, undefined as any, 'x' as any]; let seed = 7; const pick = () => odd[(seed = (seed * 48271) % 2147483647) % odd.length]; let last = 0;
    for (let i = 0; i < 20000; i++) { const dt = pick(), y = sig.step(F({ steerTorque: pick(), speed: pick(), roadShake: pick(), kerb: pick(), slipFront: pick(), impact: pick() }), i % 3 ? null : pick(), { angle: pick(), velocity: pick(), range: pick() }, { gain: pick(), minForce: pick(), damping: pick(), road: 0.5, refTorque: 14 }, 0.004, i % 2 === 0); expect(Math.abs(y)).toBeLessThanOrEqual(1); lim.step(pick(), 0.004, true, true, pick()); expect(Math.abs(lim.out - last)).toBeLessThanOrEqual(MAX_RATE * 0.004 + 1e-9); last = lim.out; expect(Math.abs(last)).toBeLessThanOrEqual(HARD_CAP); lim.step(1, dt, true, true); last = lim.out; expect(Math.abs(last)).toBeLessThanOrEqual(HARD_CAP); }
  });
  it('builds up slowly, and stays very light before the test', () => { const l = new ForceLimiter(); for (let i = 0; i < 50; i++) l.step(1, 0.004, true, true); expect(l.out).toBeLessThan(0.05); for (let i = 0; i < 800; i++) l.step(1, 0.004, true, true); expect(l.out).toBeCloseTo(HARD_CAP, 3); const u = new ForceLimiter(); for (let i = 0; i < 2000; i++) u.step(1, 0.004, false, true); expect(u.out).toBeCloseTo(UNTESTED_CAP, 3); });
  it('lets go of a wheel that spins by itself', () => { const l = new ForceLimiter(); for (let i = 0; i < 1000; i++) l.step(1, 0.004, true, true); for (let i = 0; i < 80; i++) l.step(1, 0.004, true, true, 2000); expect(l.trips).toBe(1); expect(l.out).toBeLessThan(0.1); });
  it('keeps the sign of the torque and shows clipping', () => { const s = new ForceSignal(); let y = 0; for (let i = 0; i < 100; i++) y = s.step(F({ steerTorque: 6 }), null, null, TUNE, 0.004, false); expect(y).toBeGreaterThan(0.15); expect(s.clip).toBe(0); for (let i = 0; i < 100; i++) y = s.step(F({ steerTorque: -80 }), null, null, TUNE, 0.004, false); expect(y).toBeLessThan(-0.9); expect(s.clip).toBeGreaterThan(0.8); });
  it('bends instead of hitting a wall, and lifts small forces smoothly through zero', () => { expect(softClip(0.5)).toBe(0.5); expect(softClip(1.2)).toBeLessThan(1); expect(softClip(1.2)).toBeGreaterThan(softClip(1)); expect(minForce(0, 0.1)).toBe(0); expect(minForce(0.1, 0.1)).toBeCloseTo(0.19, 2); expect(minForce(1, 0.1)).toBeCloseTo(1, 5); expect(minForce(0.001, 0.1)).toBeLessThan(0.01); });
  it('pushes back past the lock, harder the further it goes', () => { expect(softLock(269, 100, 540)).toBe(0); expect(softLock(275, 0, 540)).toBeLessThan(-0.3); expect(softLock(290, 0, 540)).toBe(-1); expect(softLock(-290, 0, 540)).toBe(1); expect(softLock(NaN, 0, 540) + 0).toBe(0); });
  it('uses nothing that depends on the wheel position until the direction is known', () => { const a = new ForceSignal(), b = new ForceSignal(); expect(a.step(F(), null, { angle: 400, velocity: 0, range: 540 }, TUNE, 0.01, false)).toBe(0); expect(b.step(F(), null, { angle: 400, velocity: 0, range: 540 }, TUNE, 0.01, true)).toBeLessThan(-0.9); });
  it('plays 500 Hz bursts back smoothly at the device rate', () => {
    const q = new TorqueFeed(); let k = 0, worst = 0, prev = 0; for (let ms = 0; ms < 2000; ms += 4) { if (ms % 16 === 0) { for (let i = 0; i < 8; i++) q.push(10 * Math.sin(2 * Math.PI * 3 * k++ / 500)); q.frame(); } const y = q.read(0.004); if (ms > 200) worst = Math.max(worst, Math.abs(y - prev)); prev = y; } expect(worst).toBeLessThan(10 * 2 * Math.PI * 3 * 0.004 * 1.5); // steps no bigger than the sine itself needs, plus half for the clock being caught up
    for (let i = 0; i < 10; i++) q.frame(); expect(q.fed).toBe(false); // the game stopped sending samples
    q.push(NaN); expect(Number.isFinite(q.read(0.1))).toBe(true);
  });
});

describe('engine', () => {
  it('does nothing until it is switched on and a wheel is picked', async () => { const r = new Rig(); r.m.setOptions({ ffbEnabled: false }); expect(await r.m.ffb.connectWheel()).toBe(false); expect(r.hid.sent.length).toBe(0); expect(r.m.ffb.message).toMatch(/Switch on/); await r.run(200); expect(r.hid.sent.length).toBe(0); });
  it('says so when the browser has no WebHID or the wheel refuses', async () => {
    const w = new World(), m = live = new InputManager(w.env({ hid: null })); m.setOptions({ ffbEnabled: true }); expect(await m.ffb.connectWheel()).toBe(false); expect(m.ffb.status).toBe('unsupported'); m.dispose();
    const r = new Rig(); r.hid.refuse = true; expect(await r.m.ffb.connectWheel()).toBe(false); expect(r.m.ffb.status).toBe('unsupported'); expect(r.m.ffb.message).toMatch(/did not accept/); expect(r.hid.opened).toBe(false); r.w.picked = [new MockHid(0x44f, 0xb677, tmCollections())]; await r.m.ffb.connectWheel(); expect(r.m.ffb.message).toMatch(/T150/); r.w.picked = []; await r.m.ffb.connectWheel(); expect(r.m.ffb.status).toBe('off');
  });
  it('wakes the T248 with zero force first, then stays light until tested', async () => {
    const r = new Rig(); r.hold = 0; expect(await r.m.ffb.connectWheel()).toBe(true); const at60 = r.hid.sent.filter(s => s.id === 0x60).map(s => hex(s.data, 3)); expect(at60).toEqual(['01 04 00', '01 05 00', '00 01 6a', '02 ff 00', '08 04 01', '08 03 00', '08 11 f0', '00 01 89']); expect(r.hid.sent.slice(0, 2).map(s => [s.id, hex(s.data, 3)])).toEqual([[0x42, '01 00 00'], [0x0a, '04 90 03']]);
    expect(r.m.ffb.status).toBe('force'); r.f = F({ steerTorque: 60 }); await r.run(5000); expect(r.force).toBeCloseTo(UNTESTED_CAP, 2);
  });
  for (const kind of ['tm', 'pid'] as const) it(`finds the direction of a wheel that pushes the wrong way (${kind})`, async () => {
    const r = new Rig(kind); r.reverse = -1; await r.ready(); expect(r.m.ffb.message).toMatch(/turned round/); r.hold = 0; r.f = F({ steerTorque: 10 }); await r.run(3500); expect(r.force).toBeLessThan(-0.15); expect(r.m.ffb.force).toBeGreaterThan(0.15);
    const saved = JSON.parse(JSON.stringify(r.m.save())); const w = new World(), m2 = new InputManager(w.env()); m2.load(saved); expect(m2.ffb.memory.get('044f:b696')).toEqual({ tested: true, sign: -1 }); m2.dispose();
  });
  it('admits when the wheel did not move', async () => { const r = new Rig(); r.hold = 0; await r.m.ffb.connectWheel(); r.m.ffb.test(); let peak = 0; for (let i = 0; i < 80; i++) { await r.run(50); peak = Math.max(peak, Math.abs(r.force)); } expect(r.m.ffb.tested).toBe(false); expect(r.m.ffb.message).toMatch(/did not move enough/); expect(peak).toBeLessThan(0.36); });
  it('holds the wheel at the soft lock and never swings it up', async () => { const r = new Rig(); await r.ready(); r.m.setOptions({ steeringRange: 360 }); await r.run(3000); r.angle = 230; r.vel = 0; await r.run(1500); expect(r.angle).toBeLessThan(190); r.f = F({ speed: 0 }); await r.run(4000); expect(Math.abs(r.angle)).toBeLessThan(185); expect(Math.abs(r.vel)).toBeLessThan(40); });
  it('fades out when frames stop, and when paused', async () => {
    const r = new Rig(); await r.ready(); r.hold = 0; r.f = F({ steerTorque: 25 }); await r.run(4000); expect(r.force).toBeGreaterThan(0.4); r.feeding = false; await r.run(130); expect(r.force).toBeGreaterThan(0.4); await r.run(120); expect(r.force).toBe(0); await r.run(1000); expect(hex(r.hid.sent.at(-1)!.data, 4)).toBe('00 01 89 00'); const n = r.hid.sent.length; await r.run(1000); expect(r.hid.sent.length).toBe(n);
    r.feeding = true; await r.run(100); expect(Math.abs(r.force)).toBeLessThan(0.05); await r.run(4000); expect(r.force).toBeGreaterThan(0.4); r.f = F({ steerTorque: 25, paused: true }); await r.run(100); expect(r.force).toBe(0);
  });
  it('stops at once on page hide, and on losing focus, unplugging, switching off and errors', async () => {
    let r = new Rig(); const strong = async () => { r = new Rig(); await r.ready(); r.hold = 0; r.f = F({ steerTorque: 25 }); await r.run(4000); expect(r.force).toBeGreaterThan(0.4); };
    await strong(); r.w.win.fire('pagehide'); expect(r.hid.sent.slice(-2).map(s => hex(s.data, 5))).toEqual(['00 01 0a 00 00', '00 01 89 00 00']); live!.dispose();
    await strong(); r.w.doc.hidden = true; r.w.doc.fire('visibilitychange'); expect(r.force).toBe(0); live!.dispose();
    await strong(); r.w.win.fire('blur'); await r.run(80); expect(r.force).toBe(0); live!.dispose();
    await strong(); r.w.hidBus.fire('disconnect', { device: r.hid }); const n = r.hid.sent.length; await r.run(200); expect(r.hid.sent.length).toBe(n); expect(r.m.ffb.status).toBe('error'); live!.dispose();
    await strong(); r.m.setOptions({ ffbEnabled: false }); await r.run(5); expect(r.force).toBe(0); expect(r.m.ffb.status).toBe('off'); expect(hex(r.hid.sent.at(-1)!.data, 3)).toBe('01 00 00'); live!.dispose();
    await strong(); r.hid.refuse = true; await r.run(200); expect(r.m.ffb.status).toBe('error'); expect(r.w.timers.size).toBe(0);
  });
  it('never queues: one write under way, newest value next', async () => { const r = new Rig(); await r.ready(); r.f = F({ steerTorque: 20 }); await r.run(500); r.hid.hold = true; r.hid.maxInFlight = 0; const n = r.hid.sent.length; await r.run(300); expect(r.hid.sent.length - n).toBeLessThanOrEqual(2); r.hid.release(); await r.run(200); expect(r.hid.sent.length - n).toBeGreaterThan(10); });
  it('respects the pace of each kind of wheel and renews the short effects', async () => {
    for (const kind of ['tm', 'pid'] as const) { const r = new Rig(kind); await r.ready(); const t0 = r.w.t; r.f = F({ steerTorque: 5 }); await r.run(2000); const s = r.hid.sent.filter(x => x.t > t0), forces = s.filter(x => (kind === 'tm' ? x.data[2] === 0x0a : x.id === 5 && !x.feature)).length, starts = s.filter(x => (kind === 'tm' ? x.data[2] === 0x89 : x.id === 10)); expect(forces).toBeLessThanOrEqual(kind === 'tm' ? 251 : 501); expect(forces).toBeGreaterThan(200); for (let i = 1; i < starts.length; i++) expect(starts[i].t - starts[i - 1].t).toBeLessThan(600); expect(starts.length).toBeGreaterThan(3); r.m.dispose(); }
  });
  it('sets a PID wheel up in order, in the slot the wheel hands out', async () => { const r = new Rig('pid'); expect(await r.m.ffb.connectWheel()).toBe(true); expect(r.hid.sent.slice(0, 7).map(s => `${s.feature ? 'f' : 'o'}${s.id} ${hex(s.data, 2)}`)).toEqual(['o12 04', 'o12 01', 'f5 01 00', 'o13 ff', 'o1 03 01', 'o5 03 00', 'o10 03 01']); });
  it('picks a known wheel up again by itself, but only one that ran before', async () => {
    const r = new Rig(); r.w.hidDevices = [r.hid]; await r.m.ffb.resume(); expect(r.hid.sent.length).toBe(0); await r.ready(); const s = JSON.parse(JSON.stringify(r.m.save())); r.m.dispose(); r.hid.opened = false; const m2 = live = new InputManager(r.w.env()); m2.load(s); for (let i = 0; i < 80; i++) await Promise.resolve(); expect(m2.ffb.status).toBe('force'); s.options.ffbEnabled = false; const m3 = new InputManager(r.w.env()); m3.load(s); await r.w.run(50); expect(m3.ffb.status).toBe('off'); m3.dispose();
  });
  it('writes a device report that can be sent back', async () => { const r = new Rig('pid'); r.w.hidDevices = [r.hid]; await r.m.ffb.connectWheel(); const t = await r.m.diagnostics(); expect(t).toContain('read as wheel Thrustmaster T248'); expect(t).toContain('0x044f:0xb696'); expect(t).toContain('speaks the PID standard: yes'); expect(describeHid(r.hid)).toContain('output report 0x05: 3 bytes'); });
});

describe('rumble', () => {
  it('maps driving to the motors, ends by itself, and is silent when off', async () => {
    const w = new World(), p = mockPad('Xbox pad (XInput STANDARD GAMEPAD)', 0, 4, 17, 'standard'), log: [string, any][] = []; p.vibrationActuator = { effects: ['dual-rumble', 'trigger-rumble'], playEffect: async (t: string, o: any) => { log.push([t, o]); return 'complete'; }, reset: async () => { log.push(['reset', {}]); } }; w.pads = [p]; const m = live = new InputManager(w.env()); m.poll(0.016, 30); press(p, 7); m.poll(0.016, 30);
    for (let i = 0; i < 30; i++) m.ffb.update(F({ kerb: 1 }), 0.016); expect(m.ffb.status).toBe('rumble'); expect(log.length).toBeLessThan(12); expect(log[0][0]).toBe('trigger-rumble'); expect(log[0][1].strongMagnitude).toBeGreaterThan(0.3); expect(log[0][1].duration).toBeLessThanOrEqual(150);
    for (let i = 0; i < 10; i++) m.ffb.update(F({ kerb: 1, paused: true }), 0.016); expect(log.at(-1)![0]).toBe('reset'); const n = log.length; m.setOptions({ rumble: 0 }); for (let i = 0; i < 10; i++) m.ffb.update(F({ kerb: 1, impact: NaN }), 0.016); expect(log.length).toBe(n); expect(m.ffb.status).toBe('off');
  });
});
