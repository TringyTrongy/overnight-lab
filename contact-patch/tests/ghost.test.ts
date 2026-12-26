import { describe, expect, it } from 'vitest';
import { makeSnapshot } from '../src/core/snapshot';
import { Snap } from '../src/core/types';
import { Rng } from '../src/core/rng';
import { mod } from '../src/core/math';
import { TrackModel } from '../src/track/model';
import { GHOST_HZ, GhostPlayer, GhostRecorder, decodeGhost, encodeGhost, ghostFrames, ghostToRecord, quantiseGhost, type Ghost } from '../src/race/ghost';
import { CodecError, codeToGhost, ghostToCode } from '../src/race/share-ghost';
import { crc32, packText, toBase64Url, unpackText, fromBase64Url } from '../src/race/codec';
import { FakeDriver, crossing, longTrack, quatAngle } from './data-fixtures';

const track = new TrackModel(longTrack(), { terrain: false });
/** Records one flying lap at 500 Hz and keeps the true states to compare with. */
function record(pace: number, dt = 1 / 500, hz = GHOST_HZ) {
  const d = new FakeDriver(track, { seed: 3, pace }), r = new GhostRecorder(track.length, hz), s = makeSnapshot(), truth: { t: number; s: Float32Array }[] = []; let t0 = NaN;
  for (;;) {
    const pt = d.t, pd = d.dist; d.step(dt); d.snap(s); r.push(d.t, s); if (!Number.isNaN(t0)) truth.push({ t: d.t - t0, s: s.slice() });
    if (pd < 0 && d.dist >= 0) { t0 = crossing(pt, pd, d.t, d.dist, 0); expect(r.line(t0)).toBeNull(); truth.push({ t: d.t - t0, s: s.slice() }); }
    if (pd < track.length && d.dist >= track.length) { const t1 = crossing(pt, pd, d.t, d.dist, track.length), lap = r.line(t1)!; return { lap, time: t1 - t0, truth: truth.filter(q => q.t <= t1 - t0) }; }
  }
}
const base = record(0.62), ghost = quantiseGhost(base.lap.frames, base.lap.n, track, { trackId: 'test-long', carId: 'club-1', driver: 'Asha', time: base.time, sectors: [40, 41, 42], valid: true, date: 1.7e12, paint: '#aa3300', number: 7 });

describe('ghost', () => {
  it('has one frame every thirtieth of a second plus the finish', () => { expect(base.time).toBeGreaterThan(90); expect(base.lap.n).toBe(ghostFrames(base.time)); });
  it('keyframes are within 1 cm and 0.1 degrees', () => {
    const p = new GhostPlayer(ghost, track), o = makeSnapshot(); let ep = 0, ea = 0;
    for (let i = 0; i < ghost.n; i++) { p.sample(Math.min(i / GHOST_HZ, base.time), o); const a = i * Snap.SIZE, f = base.lap.frames; ep = Math.max(ep, Math.hypot(o[0] - f[a], o[1] - f[a + 1], o[2] - f[a + 2])); ea = Math.max(ea, quatAngle(o, 0, f, a)); }
    console.log('ghost keyframe error mm', (ep * 1000).toFixed(2), 'deg', ea.toFixed(4)); expect(ep).toBeLessThan(0.01); expect(ea).toBeLessThan(0.1);
  });
  it('playback between frames follows the real drive', () => {
    const p = new GhostPlayer(ghost, track), o = makeSnapshot(); let ep = 0, ea = 0, ev = 0;
    for (const q of base.truth) { p.sample(q.t, o); ep = Math.max(ep, Math.hypot(o[0] - q.s[0], o[1] - q.s[1], o[2] - q.s[2])); ea = Math.max(ea, quatAngle(o, 0, q.s, 0)); ev = Math.max(ev, Math.abs(Math.hypot(o[7], o[9]) - Math.hypot(q.s[7], q.s[9]))); }
    console.log('ghost playback error mm', (ep * 1000).toFixed(2), 'deg', ea.toFixed(4), 'speed', ev.toFixed(3)); expect(ep).toBeLessThan(0.02); expect(ea).toBeLessThan(0.15); expect(ev).toBeLessThan(0.7);
  });
  it('moves smoothly: no jumps between display frames', () => {
    const p = new GhostPlayer(ghost, track), a = makeSnapshot(), b = makeSnapshot(), h = 1 / 240; for (let t = 0; t + h < base.time; t += h) { p.sample(t, a); p.sample(t + h, b); const d = Math.hypot(b[0] - a[0], b[2] - a[2]), v = Math.hypot(a[7], a[9]); expect(Math.abs(d - v * h)).toBeLessThan(0.02); }
  });
  it('wheels turn at the right speed', () => { const p = new GhostPlayer(ghost, track), a = makeSnapshot(), b = makeSnapshot(), k = Snap.WHEELS + Snap.W_SPIN, M = Math.PI * 128; p.sample(20, a); p.sample(20.1, b); expect(Math.abs(mod(b[k] - a[k], M) - 0.1 * (a[k + 6] + b[k + 6]) / 2)).toBeLessThan(0.6); });
  it('gives the same lap at 60 fps as at 500 Hz', () => { const l = record(0.62, 1 / 60), n = Math.min(l.lap.n, base.lap.n) - 1; expect(Math.abs(l.time - base.time)).toBeLessThan(0.15); let e = 0; for (let i = 0; i < n; i += 30) e = Math.max(e, Math.abs(mod(l.lap.frames[i * Snap.SIZE + Snap.S] - base.lap.frames[i * Snap.SIZE + Snap.S] + 100, track.length) - 100)); expect(e).toBeLessThan(4); });
  it('records lap after lap without a gap', () => {
    const d = new FakeDriver(track, { pace: 1, start: track.length - 20 }), r = new GhostRecorder(track.length), s = makeSnapshot(); let laps = 0, prevEnd: Float32Array | null = null;
    while (laps < 3) { const pt = d.t, pd = d.dist; d.step(1 / 100); d.snap(s); r.push(d.t, s); if (Math.floor(d.dist / track.length) > Math.floor(pd / track.length)) { const l = r.line(crossing(pt, pd, d.t, d.dist, Math.floor(d.dist / track.length) * track.length)); if (l) { laps++; if (prevEnd) expect(Math.hypot(l.frames[0] - prevEnd[0], l.frames[2] - prevEnd[2])).toBeLessThan(1e-3); prevEnd = l.frames.slice((l.n - 1) * Snap.SIZE); } } }
  });
  it('clamps and loops', () => { const p = new GhostPlayer(ghost, track), a = makeSnapshot(), b = makeSnapshot(); p.sample(-5, a); p.sample(0, b); expect([...a]).toEqual([...b]); p.sample(NaN, a); expect(a.every(Number.isFinite)).toBe(true); p.sample(base.time + 3, a, 0, true); p.sample(3, b); expect(a[0]).toBeCloseTo(b[0], 2); });
});
describe('ghost codes', () => {
  const code = ghostToCode(ghost), bytes = encodeGhost(ghost);
  it('is identical after a round trip and stays small', () => {
    const g = codeToGhost(code); expect(g.meta).toEqual(ghost.meta); expect(g.n).toBe(ghost.n); expect(g.data).toEqual(ghost.data); expect(ghostToRecord(g, 'x').time).toBe(base.time);
    const per2min = (code.length / base.time) * 120; console.log(`ghost code ${code.length} chars for ${base.time.toFixed(1)} s, ${(per2min / 1024).toFixed(1)} KB per 2 minutes`); expect(per2min).toBeLessThan(60 * 1024); expect(code).toMatch(/^CPG1\.[A-Za-z0-9_-]+$/);
  });
  it('survives line breaks and spaces from a chat window', () => { expect(codeToGhost('  ' + code.replace(/(.{76})/g, '$1\n') + ' \n').n).toBe(ghost.n); });
  it('says what is wrong', () => {
    expect(() => codeToGhost('')).toThrow(/not a ghost code/); expect(() => codeToGhost('hello')).toThrow(/not a ghost code/); expect(() => codeToGhost('CPG2.' + code.slice(5))).toThrow(/another version/); expect(() => codeToGhost(code.slice(0, 900))).toThrow(CodecError); expect(() => codeToGhost(code + 'AAAA')).toThrow(CodecError); expect(() => codeToGhost('CPG1.' + 'A'.repeat(3_000_000))).toThrow(/too large/); expect(() => codeToGhost(null as never)).toThrow(CodecError);
  });
  it('random damage is always refused, never a crash', () => {
    const r = new Rng(5); for (let k = 0; k < 600; k++) { const c = code.split(''); const i = r.int(5, c.length - 1), was = c[i]; let q = was; while (q === was) q = 'ABCDEFGHabcdefgh01234-_$%'[r.int(0, 24)]; c[i] = q; expect(() => codeToGhost(c.join(''))).toThrow(CodecError); }
    for (let k = 0; k < 300; k++) { let t = 'CPG1.'; const n = r.int(0, 400); for (let i = 0; i < n; i++) t += String.fromCharCode(r.int(32, 126)); expect(() => codeToGhost(t)).toThrow(CodecError); }
  });
  it('hostile payloads with a valid checksum are refused or give a harmless ghost, quickly', () => {
    const r = new Rng(9), seal = (b: Uint8Array) => { const o = new Uint8Array(b.length + 4); o.set(b); new DataView(o.buffer).setUint32(b.length, crc32(b)); return 'CPG1.' + toBase64Url(o); }; let ok = 0; const t0 = performance.now();
    for (let k = 0; k < 200; k++) {
      const b = bytes.slice(0, k % 3 === 0 ? r.int(1, bytes.length) : undefined), hits = r.int(1, 8); for (let i = 0; i < hits; i++) b[k % 2 ? r.int(0, Math.min(b.length - 1, 260)) : r.int(0, b.length - 1)] = r.int(0, 255);
      let g: Ghost; try { g = codeToGhost(seal(b)); } catch (e) { expect(e).toBeInstanceOf(CodecError); continue; } ok++; const p = new GhostPlayer(g, track), o = makeSnapshot(); for (let q = 0; q < 20; q++) { p.sample((q / 19) * g.meta.time, o); expect(o.every(Number.isFinite)).toBe(true); }
    }
    console.log('hostile codes accepted as harmless', ok, 'ms each', ((performance.now() - t0) / 200).toFixed(1));
    // A tiny code claiming a 15 minute lap
    const m = new TextEncoder().encode(JSON.stringify({ ...ghost.meta, time: 899 })), b = new Uint8Array(2 + m.length + 7 + 37 + 5), v = new DataView(b.buffer); v.setUint16(0, m.length); b.set(m, 2); v.setUint8(2 + m.length, 30); v.setUint16(3 + m.length, 26971); v.setFloat32(5 + m.length, 5000); expect(() => codeToGhost(seal(b))).toThrow(CodecError);
    for (let k = 0; k < 200; k++) { const z = new Uint8Array(r.int(0, 300)).map(() => r.int(0, 255)); expect(() => codeToGhost(seal(z))).toThrow(CodecError); expect(() => decodeGhost(z)).toThrow(CodecError); }
  });
  it('strips markup and control characters from names', () => { const g = { ...ghost, meta: { ...ghost.meta, driver: '<img src=x>\u202eevil\u0000', trackId: 'a'.repeat(500) } }, m = codeToGhost(ghostToCode(g)).meta; expect(m.driver).toBe('img src=xevil'); expect(m.trackId.length).toBe(80); });
});
describe('codec', () => {
  it('base64 and text round trip', () => { const r = new Rng(1); for (let n = 0; n < 70; n++) { const b = new Uint8Array(n).map(() => r.int(0, 255)); expect(fromBase64Url(toBase64Url(b))).toEqual(b); } const t = JSON.stringify({ a: 'Zoë ☂', b: Array.from({ length: 300 }, (_, i) => i * 7) }); expect(unpackText(packText(t), 1e5)).toBe(t); expect(() => unpackText(packText(t), 100)).toThrow(/too large/); });
});
