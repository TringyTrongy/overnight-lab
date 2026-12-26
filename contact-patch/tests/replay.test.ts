import { describe, expect, it } from 'vitest';
import { Snap, defaultEnvironment, type SimEvent } from '../src/core/types';
import { makeSnapshot } from '../src/core/snapshot';
import { Rng } from '../src/core/rng';
import { TrackModel } from '../src/track/model';
import { REPLAY_BYTES_PER_CAR_FRAME, Replay, ReplayPlayer, exportReplay, findHighlights, importReplay, replayBlob, type ReplayMeta } from '../src/race/replay';
import { CodecError, crc32 } from '../src/race/codec';
import { FakeDriver, longTrack, quatAngle } from './data-fixtures';

const track = new TrackModel(longTrack(), { terrain: false }), S = Snap.SIZE;
const meta = (n: number): ReplayMeta => ({ track: 'test-long', trackLength: track.length, cars: Array.from({ length: n }, (_, i) => ({ name: `Driver ${i}`, carId: 'c', paint: '#112233', number: i + 1, human: i === 0 })) });
function run(cars: number, seconds: number, o: { maxBytes?: number; dt?: number; slide?: number } = {}) {
  const dt = o.dt ?? 1 / 120, D = Array.from({ length: cars }, (_, i) => new FakeDriver(track, { seed: i + 1, pace: 1 - i * 0.01, start: -10 - i * 8 })), r = new Replay(meta(cars), o), s = new Float32Array(cars * S), truth: { t: number; s: Float32Array }[] = []; if (o.slide) D[1].slideAt = o.slide;
  for (let k = 0; k * dt <= seconds; k++) { const t = k * dt; D.forEach((d, i) => { if (k) d.step(dt); d.snap(s, i * S); }); r.record(t, s); if (k % 7 === 0) truth.push({ t, s: s.slice() }); if (k % 60 === 0) r.environment(t, { ...defaultEnvironment(), rain: t / seconds }); } return { r, truth };
}
describe('replay', () => {
  const { r, truth } = run(4, 70, { slide: 900 });
  it('matches what happened, at and between frames', () => {
    const o = new Float32Array(4 * S); let e = 0, a = 0, w = 0; for (const q of truth) { if (q.t > r.end) continue; r.sample(q.t, o); for (let i = 0; i < 4; i++) { const k = i * S; e = Math.max(e, Math.hypot(o[k] - q.s[k], o[k + 1] - q.s[k + 1], o[k + 2] - q.s[k + 2])); if (i !== 1) a = Math.max(a, quatAngle(o, k, q.s, k)); w = Math.max(w, Math.abs(o[k + Snap.WHEELS] - q.s[k + Snap.WHEELS])); } }
    console.log('replay error mm', (e * 1000).toFixed(2), 'deg', a.toFixed(4), 'travel mm', (w * 1000).toFixed(2)); expect(e).toBeLessThan(0.01); expect(a).toBeLessThan(0.1); expect(w).toBeLessThan(0.003);
  });
  it('stored frames keep every field', () => {
    const one = new Replay(meta(1)), s = makeSnapshot(), o = makeSnapshot(), g = new Rng(4);
    for (let k = 0; k < 200; k++) {
      let q = [g.gauss(), g.gauss(), g.gauss(), g.gauss()]; const l = Math.hypot(...q); q = q.map(v => v / l); s.set([g.range(-3000, 3000), g.range(-50, 200), g.range(-3000, 3000), ...q, g.range(-90, 90), g.range(-5, 5), g.range(-90, 90), g.range(800, 18000), g.int(-1, 8), g.next(), g.next(), g.range(-1, 1), g.range(0, track.length), g.range(-30, 30), g.next(), g.int(0, 1), g.next()]);
      for (let w = 0; w < 4; w++) s.set([g.range(-0.1, 0.1), g.range(0, 400), g.range(-0.6, 0.6), g.range(0, 7), g.range(0, 40), g.range(0, 20000), g.int(-1, 9), g.range(-100, 330)], 20 + w * 8);
      one.record(k * 0.05, s); one.sample(k * 0.05, o); expect(quatAngle(o, 0, s, 0)).toBeLessThan(0.03); for (const [at, tol] of [[0, 0.001], [1, 0.001], [2, 0.001], [7, 0.003], [8, 0.003], [9, 0.003], [10, 0.6], [11, 0], [12, 0.003], [13, 0.003], [14, 1e-4], [15, 0.001], [16, 0.005], [17, 0.003], [18, 0], [19, 0.003]]) expect(Math.abs(o[at] - s[at])).toBeLessThanOrEqual(tol);
      for (let w = 0; w < 4; w++) [2e-5, 0.004, 1e-4, 0.02, 0.1, 51, 0, 0.01].forEach((tol, i) => expect(Math.abs(o[20 + w * 8 + i] - s[20 + w * 8 + i])).toBeLessThanOrEqual(tol));
    }
  });
  it('seeking gives exactly the frame that playing gives', () => {
    const p = new ReplayPlayer(r), seen: { t: number; s: Float32Array }[] = []; for (let k = 0; k < 900; k++) { p.advance(1 / 60); if (k % 13 === 0) seen.push({ t: p.time, s: p.snaps.slice() }); }
    const g = new Rng(2), q = new ReplayPlayer(r); g.shuffle(seen); for (const f of seen) { q.seek(f.t); expect(q.snaps).toEqual(f.s); }
    const n = 20000, o = new Float32Array(4 * S), t0 = performance.now(); for (let k = 0; k < n; k++) r.sample(g.range(0, 70), o); const us = ((performance.now() - t0) * 1000) / n; console.log('random seek us', us.toFixed(1)); expect(us).toBeLessThan(500);
  });
  it('plays backwards, pauses, stops at the ends and starts over', () => {
    const p = new ReplayPlayer(r); p.seek(20); const a = p.snaps.slice(); p.advance(0.5); p.set({ speed: -2 }); p.advance(0.25); expect(p.time).toBeCloseTo(20, 6); for (let i = 0; i < a.length; i++) expect(Math.abs(p.snaps[i] - a[i])).toBeLessThan(0.01); p.set({ playing: false }); p.advance(1); expect(p.time).toBeCloseTo(20, 6);
    p.set({ playing: true, speed: -16 }); p.advance(10); expect(p.time).toBe(0); expect(p.playing).toBe(false); p.set({ playing: true, speed: 1 }); p.seek(1e9); p.advance(0.1); expect(p.playing).toBe(false); p.set({ playing: true }); expect(p.time).toBe(0); p.seek(NaN); expect(p.time).toBe(0); p.set({ focus: -1 }); expect(p.focus).toBe(3);
  });
  it('events come once each, only when running forward', () => {
    const e = new Replay(meta(2)), s = new Float32Array(2 * S); s[6] = s[S + 6] = 1; for (let k = 0; k <= 300; k++) e.record(k / 30, s); for (let k = 1; k < 10; k++) e.event(k, { type: 'shift', car: 0, gear: k }); for (let k = 0; k < 100; k++) e.event(5 + k * 0.002, { type: 'scrape', car: 1, strength: 1, x: 0, y: 0, z: 0 });
    const p = new ReplayPlayer(e), got: SimEvent[] = []; for (let k = 0; k < 700; k++) got.push(...p.advance(1 / 60)); expect(got.filter(x => x.type === 'shift').length).toBe(9); expect(got.filter(x => x.type === 'scrape').length).toBeLessThanOrEqual(3); p.set({ playing: true, speed: -1 }); p.seek(5); expect(p.advance(2).length).toBe(0);
  });
  it('a car that is reset cuts instead of sliding across the map', () => { const e = new Replay(meta(1)), s = makeSnapshot(), o = makeSnapshot(); s[6] = 1; e.record(0, s); s[0] = 500; e.record(1 / 30, s); e.sample(0.016, o); expect(o[0]).toBe(0); e.sample(0.018, o); expect(o[0]).toBe(500); });
  it('a 12 car, 20 minute race fits in 60 MB, and memory stays bounded after that', () => {
    const n = 12, s = new Float32Array(n * S); for (let i = 0; i < n; i++) s[i * S + 6] = 1; const f = new Replay(meta(n)); for (let k = 0; k < 20 * 60 * 30; k++) { s[0] = k * 0.1; s[7] = 3; f.record(k / 30, s); } console.log('12 cars 20 min MB', (f.bytes / 1048576).toFixed(1), 'record', REPLAY_BYTES_PER_CAR_FRAME); expect(f.bytes).toBeLessThan(60 * 1048576); expect(f.frames).toBe(36000);
    const small = new Replay(meta(n), { maxBytes: 4 * 1048576 }); let peak = 0; for (let k = 0; k < 15 * 60 * 30; k++) { s[0] = k * 0.1; small.record(k / 30, s); peak = Math.max(peak, small.bytes); } expect(peak).toBeLessThanOrEqual(4 * 1048576); expect(small.duration).toBeGreaterThan(200); expect(small.end).toBeCloseTo(900, 0);
    const o = new Float32Array(n * S); for (let t = small.start; t < small.end; t += 3.7) { small.sample(t, o); expect(Math.abs(o[0] - t * 3)).toBeLessThan(0.02); }
  });
  it('coarser old footage still follows the drive', () => { const z = run(2, 120, { maxBytes: 420_000 }), o = new Float32Array(2 * S); let e = 0, c = 0; for (const q of z.truth) if (q.t >= z.r.start && q.t <= z.r.end) { z.r.sample(q.t, o); e = Math.max(e, Math.hypot(o[0] - q.s[0], o[2] - q.s[2])); c++; } console.log('thinned footage error mm', (e * 1000).toFixed(1), 'kept s', z.r.duration.toFixed(0)); expect(c).toBeGreaterThan(200); expect(e).toBeLessThan(0.1); });
});
describe('highlights', () => {
  it('finds overtakes, contact, fastest lap, close finish and slides, and ignores pit stops', () => {
    const { r } = run(4, 80, { slide: 900 }), p = (t: number, car: number, from: number, to: number) => r.event(t, { type: 'position', car, from, to }); r.event(1, { type: 'go' });
    p(30, 0, 2, 1); p(30, 1, 1, 2); r.event(40, { type: 'pit', car: 2, phase: 'enter' }); p(41, 3, 4, 3); p(41, 2, 3, 4); r.event(50, { type: 'hit', car: 0, other: 3, impulse: 4000, x: 0, y: 0, z: 0, nx: 1, nz: 0 }); r.event(50.2, { type: 'hit', car: 3, other: 0, impulse: 9000, x: 0, y: 0, z: 0, nx: 1, nz: 0 }); r.event(51, { type: 'hit', car: 1, other: 2, impulse: 80, x: 0, y: 0, z: 0, nx: 1, nz: 0 });
    r.event(60, { type: 'lap', car: 1, lap: 1, time: 58.123, valid: true, personalBest: true, sessionBest: true }); r.event(70, { type: 'finish', car: 0, position: 1, time: 69 }); r.event(70.21, { type: 'finish', car: 1, position: 2, time: 69.21 }); r.event(70.51, { type: 'finish', car: 2, position: 3, time: 69.51 });
    const h = findHighlights(r), L = h.map(x => x.label); console.log(L.join(' | ')); expect(h.filter(x => x.kind === 'overtake').map(x => x.label)).toEqual(['You pass Driver 1 for P1']); expect(h.filter(x => x.kind === 'contact').length).toBe(1); expect(L).toContain('Fastest lap: Driver 1, 0:58.123'); expect(L).toContain('You win by 0.210 s from Driver 1'); expect(L).toContain('0.300 s between Driver 1 and Driver 2 at the line'); expect(h.some(x => (x.kind === 'slide' || x.kind === 'spin') && x.cars[0] === 1)).toBe(true); expect(h.every((x, i) => i === 0 || x.t >= h[i - 1].t)).toBe(true);
  });
});
describe('replay files', () => {
  it('round trip exactly, packed well', async () => {
    const { r } = run(3, 60); r.event(3, { type: 'go' }); r.event(9, { type: 'lap', car: 1, lap: 1, time: 5, valid: true, personalBest: true, sessionBest: true }); const b = await exportReplay(r), q = await importReplay(b); expect(q.meta).toEqual(r.meta); expect(q.events).toEqual(r.events); expect(q.duration).toBe(r.duration);
    const x = new Float32Array(3 * S), y = new Float32Array(3 * S); for (let t = 0; t < 60; t += 0.77) { r.sample(t, x); q.sample(t, y); expect(y).toEqual(x); } const e = defaultEnvironment(); expect(q.envAt(30, e).rain).toBeCloseTo(0.5, 2);
    console.log(`replay file ${(b.length / 1024).toFixed(0)} KB of ${(r.bytes / 1024).toFixed(0)} KB; 12 cars 20 min about ${((b.length / 3 / 60) * 12 * 1200 / 1048576).toFixed(1)} MB`); expect(b.length).toBeLessThan(r.bytes * 0.7); expect((await importReplay(await replayBlob(r))).frames).toBe(r.frames);
  });
  it('refuses damaged and hostile files', async () => {
    const { r } = run(2, 5), b = await exportReplay(r), g = new Rng(3), seal = (x: Uint8Array) => { new DataView(x.buffer).setUint32(x.length - 4, crc32(x, 0, x.length - 4)); return x; };
    await expect(importReplay(new Uint8Array(0))).rejects.toThrow(CodecError); await expect(importReplay(new Uint8Array(100))).rejects.toThrow(/not a replay/);
    for (let k = 0; k < 80; k++) { const c = b.slice(); c[g.int(0, c.length - 1)] ^= 1 << g.int(0, 7); await expect(importReplay(c)).rejects.toThrow(CodecError); }
    let ok = 0; for (let k = 0; k < 120; k++) { const c = b.slice(0, k % 3 ? undefined : g.int(24, b.length)); for (let i = 0; i < 3; i++) c[g.int(4, c.length - 5)] = g.int(0, 255); try { const q = await importReplay(seal(c)); const o = new Float32Array(q.carCount * S); q.sample(2, o); expect(o.every(Number.isFinite)).toBe(true); findHighlights(q); ok++; } catch (e) { expect(e).toBeInstanceOf(CodecError); } }
    const big = b.slice(); new DataView(big.buffer).setUint32(8, 0xffffffff); await expect(importReplay(seal(big))).rejects.toThrow(CodecError); console.log('hostile files read as harmless', ok);
  });
});
