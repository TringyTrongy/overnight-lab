// Findings of the review of 25 December in saved data, codes, keyboard and force feedback: cases that failed before their fix, with their neighbours that did not.
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackDef } from '../src/core/types';
import { InputManager } from '../src/input/index';
import type { FfbInput } from '../src/input/index';
import { UNTESTED_CAP } from '../src/input/ffb/limiter';
import { TM_FULL } from '../src/input/ffb/thrustmaster';
import { CodecError } from '../src/race/codec';
import { exportReplay, importReplay, Replay } from '../src/race/replay';
import { DataStore } from '../src/race/store';
import { decodeTrack, encodeTrack } from '../src/track/share';
import { TrackError, validateTrack } from '../src/track/validate';
import { makeSnapshot } from '../src/core/snapshot';
import { testOval } from './fixtures';
import { MockHid, t248, tmCollections, wakeWheel, World } from './input-mocks';
let live: InputManager | null = null; afterEach(() => { live?.dispose(); live = null; });

describe('untrusted data', () => {
  it('a replay file with absurd times is refused instead of freezing the page', async () => {
    const r = new Replay({ track: 'x', trackLength: 1000, cars: [{ name: 'A', carId: 'a', paint: '#123456', number: 1, human: true }] }, {}), s = makeSnapshot(); r.record(0, s); r.record(1, s);
    const real = r.parts().chunks[0]; for (const [a, b] of [[0, 1e12], [1e17, 2e17], [-1e9, 0]]) { real.t[0] = a; real.t[1] = b; await expect(importReplay(await exportReplay(r))).rejects.toThrow(CodecError); } real.t[0] = 0; real.t[1] = 1; expect((await importReplay(await exportReplay(r))).frames).toBe(2);
  });
  it('replay events keep only what they should hold', async () => {
    const r = new Replay({ track: 'x', trackLength: 1000, cars: [{ name: 'A', carId: 'a', paint: '#123456', number: 1, human: true }] }, {}), s = makeSnapshot(); for (let i = 0; i < 60; i++) r.record(i / 30, s);
    r.event(0.5, { type: 'retire', car: 0, reason: { evil: 1 } } as never); r.event(0.6, { type: 'lap', car: 0, lap: 1, time: 'x', valid: true, sessionBest: true, personalBest: true } as never); r.event(0.7, { type: 'retire', car: 0, reason: '<b>Engine</b>\u202e' }); r.event(0.8, { type: 'flag', flag: 'purple', car: null, sector: 99 } as never);
    const e = (await importReplay(await exportReplay(r))).events; expect(e.map(x => x.e)).toEqual([{ type: 'retire', car: 0, reason: 'bEngine/b' }]);
  });
  it('a circuit code thousands of kilometres long is refused before anything is built', () => {
    const o = testOval(), points = Array.from({ length: 800 }, (_, i) => ({ x: i % 2 ? 7900 : -7900, z: (i % 40) * 390 - 7800, y: 0, wl: 5, wr: 5, bank: 0 })), d: TrackDef = { ...o, points };
    expect(() => decodeTrack(encodeTrack(d))).toThrow(TrackError); expect(validateTrack(d).some(i => i.level === 'error')).toBe(true); expect(decodeTrack(encodeTrack(o)).points.length).toBe(o.points.length);
  });
  it('a browser that throws at the mere mention of a database still gets a store', async () => {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB'); Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } });
    try { const s = await DataStore.open(); expect(s.persistent).toBe(false); expect(s.problem).toMatch(/does not let the game save/); } finally { if (had) Object.defineProperty(globalThis, 'indexedDB', had); else delete (globalThis as { indexedDB?: unknown }).indexedDB; }
  });
  it('a career save that cannot be read is set aside, not written over', async () => {
    const s = await DataStore.open({ factory: null }); await s.saveDoc('career', { version: 2, future: true }); let f = () => {}; await s.bindCareer({ load: () => false, serialize: () => ({ fresh: 1 }), subscribe: g => { f = g; return () => {}; } });
    f(); await Promise.resolve(); await s.flush(); expect(await s.doc('career')).toEqual({ fresh: 1 }); expect(await s.doc('career-unreadable')).toEqual({ version: 2, future: true });
  });
});

describe('keyboard', () => {
  it('a bound Ctrl key does not block the other keys, an unbound one still does', () => {
    const w = new World(), m = live = new InputManager(w.env()); w.key('keydown', 'KeyW', { ctrlKey: true }); m.poll(0.1, 10); expect(m.throttle).toBe(0);
    m.load({ v: 1, keys: { clutch: [{ t: 'key', code: 'ControlLeft' }] } }); m.poll(0.016, 10); w.key('keydown', 'ControlLeft', { ctrlKey: true }); w.key('keydown', 'KeyW', { ctrlKey: true }); m.poll(0.1, 10); expect(m.throttle).toBeGreaterThan(0.3); expect(m.value('clutch')).toBeGreaterThan(0.3);
  });
  it('a key let go while Cmd was held does not stay down', () => {
    const w = new World(), m = live = new InputManager(w.env()); w.key('keydown', 'KeyW'); w.key('keydown', 'MetaLeft', { metaKey: true }); /* macOS sends no keyup for W now */ w.key('keyup', 'MetaLeft'); m.poll(0.016, 10); m.poll(0.5, 10); m.poll(0.5, 10); expect(m.throttle).toBe(0);
  });
});

describe('force feedback', () => {
  const F: FfbInput = { steerTorque: 25, speed: 30, roadShake: 0, kerb: 0, slipFront: 0.3, impact: 0, engineRpm: 5000, paused: false };
  const rig = async () => { const w = new World(), hid = new MockHid(0x44f, 0xb696, tmCollections()), pad = t248(); hid.clock = () => w.t; wakeWheel(pad); w.pads = [pad]; w.picked = w.hidDevices = [hid]; const m = live = new InputManager(w.env()); m.load({ options: { ffbEnabled: true }, ffb: { auto: true, wheels: { '044f:b696': { tested: true, sign: 1 } } } }); return { w, hid, pad, m, force: () => { for (let i = hid.sent.length - 1; i >= 0; i--) { const s = hid.sent[i]; if (s.id === 0x60 && s.data[0] === 0 && (s.data[2] === 0x0a || s.data[2] === 0x6a)) return ((s.data[3] | (s.data[4] << 8)) << 16 >> 16) / TM_FULL; } return 0; } }; };
  const feed = (m: InputManager, w: World, ms: number) => { let n = 0; return w.run(ms, () => { if (n++ % 16 === 0) { m.poll(0.016, 30); m.ffb.update(F, 0.016); } }); };
  it('stays light when the game cannot see the wheel turn', async () => {
    const { w, m, force } = await rig(); await feed(m, w, 4500); expect(force()).toBeGreaterThan(0.4); w.pads = []; await feed(m, w, 300); expect(Math.abs(force())).toBeLessThanOrEqual(UNTESTED_CAP + 1e-3);
  });
  it('a write that the wheel never answers ends in a stop, not in a wheel that keeps pulling', async () => {
    const { w, hid, m, force } = await rig(); await feed(m, w, 4500); expect(force()).toBeGreaterThan(0.4); hid.hold = true; await feed(m, w, 1000); expect(force()).toBe(0); expect(m.ffb.status).toBe('error'); expect(w.timers.size).toBe(0);
  });
  it('two reasons to reconnect at the same moment make one connection', async () => {
    const w = new World(), hid = new MockHid(0x44f, 0xb696, tmCollections()), base = w.env(); let calls = 0; hid.clock = () => w.t;
    // The browser answers the second question only after the first connection is up
    const m = live = new InputManager({ ...base, hid: { ...base.hid!, getDevices: async () => { const n = 400 * calls++; for (let i = 0; i < n; i++) await Promise.resolve(); return [hid]; } } });
    m.load({ options: { ffbEnabled: true }, ffb: { auto: true, wheels: { '044f:b696': { tested: true, sign: 1 } } } }); w.hidBus.fire('connect', { device: hid }); expect(calls).toBe(2);
    await w.run(1000); expect(m.ffb.status).toBe('force'); expect(hid.sent.filter(s => s.id === 0x60 && s.data[0] === 1 && s.data[1] === 4)).toHaveLength(1); expect(w.timers.size).toBe(1);
  });
});
