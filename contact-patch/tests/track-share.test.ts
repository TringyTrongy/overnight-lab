import { describe, expect, it } from 'vitest';
import type { TrackDef } from '../src/core/types';
import { Rng } from '../src/core/rng';
import { TRACKS } from '../src/track/library';
import { TrackModel } from '../src/track/model';
import { decodeTrack, encodeTrack } from '../src/track/share';
import { TrackError, sanitizeTrack, trackOk, validateTrack } from '../src/track/validate';
import { testOval } from './fixtures';

const copy = (d: TrackDef): TrackDef => JSON.parse(JSON.stringify(d)), codes = (d: unknown, level = 'error') => validateTrack(d).filter(i => i.level === level).map(i => i.code);
describe('share codes', () => {
  it.each(TRACKS.map(d => [d.name, d] as const))('%s comes back exactly, in a short link-safe code', (_n, def) => { const c = encodeTrack(def); expect(c).toMatch(/^CP1\.[A-Za-z0-9_-]+$/); expect(c.length).toBeLessThan(2600); expect(decodeTrack(c)).toEqual(def); expect(encodeTrack(decodeTrack(c))).toBe(c); });
  it('rounds other circuits by millimetres and is stable afterwards', () => { const d = testOval({ name: 'Ünïcode 赛道 🏁', author: "O'Neil", defaultEnv: { rain: 0.456, windX: -3.2 } }), a = decodeTrack(encodeTrack(d)); expect(a.name).toBe(d.name); expect(a.author).toBe(d.author); a.points.forEach((p, i) => { expect(Math.abs(p.x - d.points[i].x)).toBeLessThan(0.0011); expect(Math.abs(p.y - d.points[i].y)).toBeLessThan(0.0011); }); expect(a.pit!.speedLimit).toBeCloseTo(60 / 3.6, 9); expect(a.defaultEnv).toEqual({ rain: 0.46, windX: -3.2 }); expect(decodeTrack(encodeTrack(a))).toEqual(a); });
  it('is found inside a link and survives line breaks', () => { const c = encodeTrack(TRACKS[0]); expect(decodeTrack(`https://example.org/#track=${c}&x=1`)).toEqual(TRACKS[0]); expect(decodeTrack(' ' + c.slice(0, 90) + '\n' + c.slice(90) + '\n')).toEqual(TRACKS[0]); });
  it('rejects every single damaged letter, cuts, and foreign text', () => {
    const c = encodeTrack(TRACKS[0]), r = new Rng(5); for (let k = 0; k < 400; k++) { const i = r.int(4, c.length - 2), ch = r.pick('ABCDwxyz0189-_'.split('')); if (c[i] === ch) continue; expect(() => decodeTrack(c.slice(0, i) + ch + c.slice(i + 1))).toThrow(TrackError); }
    for (const cut of [5, 40, c.length - 1, c.length - 7]) expect(() => decodeTrack(c.slice(0, cut))).toThrow(TrackError);
    for (const s of ['', 'hello', 'CP1.', 'CP2.' + c.slice(4), 'CP1.!!!!', '{"points":[]}']) expect(() => decodeTrack(s)).toThrow(TrackError); expect(() => decodeTrack('CP2.' + c.slice(4))).toThrow(/newer/); for (const v of [null, undefined, 5, {}, []]) expect(() => decodeTrack(v as unknown as string)).toThrow(TrackError);
  });
  it('random bytes with a correct checksum still cannot break anything', () => {
    const B = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', r = new Rng(9); let read = 0;
    for (let k = 0; k < 600; k++) {
      const body = Array.from({ length: r.int(1, 300) }, () => r.int(0, 255)); let h = 0xffffffff; for (const b of body) { h ^= b; for (let q = 0; q < 8; q++) h = h & 1 ? (h >>> 1) ^ 0xedb88320 : h >>> 1; } h = ~h >>> 0; const d = [h & 255, (h >>> 8) & 255, (h >>> 16) & 255, h >>> 24, ...body]; let s = 'CP1.';
      for (let i = 0; i < d.length; i += 3) { const v = (d[i] << 16) | ((d[i + 1] ?? 0) << 8) | (d[i + 2] ?? 0), n = Math.min(4, d.length - i + 1); for (let q = 0; q < n; q++) s += B[(v >> (18 - 6 * q)) & 63]; }
      try { const t = decodeTrack(s); read++; expect(Array.isArray(validateTrack(t))).toBe(true); } catch (e) { expect(e).toBeInstanceOf(TrackError); }
    } expect(read).toBeLessThan(600);
  });
});
describe('sanitizeTrack', () => {
  it('leaves good circuits alone', () => { for (const d of TRACKS) expect(sanitizeTrack(d)).toEqual(d); });
  it('clamps numbers, drops strange fields and bad entries', () => {
    const d = copy(TRACKS[1]) as unknown as Record<string, any>; d.evil = '<script>'; d.points[0].wl = 1e9; d.points[1].bank = -400; d.kerbs = [{ from: 1, to: 2, side: 'X' }, { from: 'a' }, null, { from: 1e6, to: 3, side: 'L', type: 'spikes', width: 99 }]; d.name = 'a\u0000b\u202e' + 'x'.repeat(500); d.theme = 'moon'; d.terrain = 'none'; d.scenery = { density: Infinity }; d.id = '../../ETC'; d.pit.boxes = 1e9;
    const t = sanitizeTrack(d); expect('evil' in t).toBe(false); expect(t.points[0].wl).toBe(14); expect(t.points[1].bank).toBe(-20); expect(t.kerbs).toHaveLength(1); expect(t.kerbs[0].type).toBe('flat'); expect(t.kerbs[0].width).toBe(3); expect(t.name.length).toBeLessThanOrEqual(40); expect(t.name).not.toMatch(/[\u0000\u202e]/); expect(t.theme).toBe('forest'); expect(t.id).toBe('etc'); expect(t.pit!.boxes).toBe(24); expect(t.scenery.density).toBe(0.7);
  });
  it('never crashes on mangled input: a clean circuit or a TrackError, and validateTrack always answers', () => {
    const r = new Rng(77), junk = [null, undefined, NaN, Infinity, -1, 1e300, -0, '', 'x', '9', true, [], {}, [[]], { length: 5 }, () => 1, Symbol.iterator, 10n];
    const mangle = (v: any, depth: number): any => { if (r.next() < 0.02) return r.pick(junk); if (Array.isArray(v)) { const a = v.map(e => mangle(e, depth + 1)); if (r.next() < 0.05) a.splice(r.int(0, a.length), r.int(0, 4)); return a; } if (v && typeof v === 'object') { const o: any = {}; for (const k of Object.keys(v)) if (r.next() > 0.01) o[k] = mangle(v[k], depth + 1); return o; } if (typeof v === 'number' && r.next() < 0.03) return v * r.range(-4, 4); return v; };
    let ok = 0; for (let k = 0; k < 160; k++) { const d = mangle(r.pick([testOval(), TRACKS[0]]), 0); try { const t = sanitizeTrack(d); ok++; if (k % 4 === 0) { try { new TrackModel(t, { terrain: false, ds: 4 }); } catch (e) { throw new Error('model failed on clean input: ' + e); } } } catch (e) { expect(e).toBeInstanceOf(TrackError); } if (k % 3 === 0) for (const i of validateTrack(d)) { expect(typeof i.message).toBe('string'); expect(['error', 'warning']).toContain(i.level); } } expect(ok).toBeGreaterThan(5);
    for (const j of junk) { expect(() => sanitizeTrack(j)).toThrow(TrackError); expect(trackOk(validateTrack(j))).toBe(false); }
  });
});
describe('validateTrack finds', () => {
  const oval = () => testOval();
  it('nothing wrong with a plain circuit', () => { expect(codes(oval())).toEqual([]); });
  it('a road that crosses itself', () => { const d = oval(); d.points = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return { x: 400 * Math.sin(a), z: 220 * Math.sin(2 * a), y: 0, wl: 5, wr: 5, bank: 0 }; }); expect(codes(d)).toContain('crossing'); });
  it('two straights too close', () => { const d = oval(); d.points.forEach(p => { if (Math.abs(p.x) < 100) p.z *= 0.16; }); expect(codes(d)).toContain('gap'); });
  it('a hairpin that is too tight', () => { const d = oval(); d.points[8].x -= 40; d.points[9].x += 45; expect(codes(d)).toContain('radius'); });
  it('a wall of a hill', () => { const d = oval(); d.points[3].y += 40; expect(codes(d)).toContain('grade'); });
  it('odd widths', () => { const d = oval(); d.points[3].wl = 1; expect(codes(d)).toContain('width'); });
  it('places outside the circuit', () => { const d = oval(); d.kerbs = [{ from: 900, to: 2, side: 'L', type: 'flat', width: 1 }]; expect(codes(d)).toContain('range'); });
  it('a pit lane that does not fit', () => { const d = oval(); d.pit!.to = 1.6; expect(codes(d)).toContain('pit'); const e = oval(); e.pit!.to = 12; expect(codes(e, 'warning')).toContain('pit'); });
  it('a start line in a corner', () => { const d = oval(); d.startU = 10; expect(codes(d)).toContain('grid'); });
  it('laps that are too short or too long', () => { const s = oval(); s.points.forEach(p => { p.x *= 0.3; p.z *= 0.3; }); expect(codes(s)).toContain('length'); const l = oval(); l.points.forEach(p => { p.x *= 12; p.z *= 12; }); expect(codes(l)).toContain('length'); });
  it('points on top of each other and missing positions', () => { const d = oval(); d.points[4] = { ...d.points[5] }; expect(codes(d)).toEqual(['points']); const e = oval(); e.points[4].x = NaN; expect(codes(e)).toEqual(['shape']); });
  it('sector lines in one place', () => { const d = oval(); d.sectors = [8, 8]; expect(codes(d)).toContain('sectors'); });
});
