import { Surface, type Environment, type KerbType, type Side, type SurfaceId, type ThemeId, type TrackDef, type WallType } from '../core/types';
import { LIMITS, TrackError, sanitizeTrack } from './validate';

/**
 * Circuits as short text codes that survive links and chat messages: "CP1." and then letters, digits, - and _.
 * Numbers are rounded (2 mm for positions), predicted from what came before, and packed with an adaptive binary range coder.
 * Everything is synchronous and uses only + - * / and square roots, so every browser reads the same circuit.
 */
const VERSION = 1, MARK = `CP${VERSION}.`, B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const THEMES: ThemeId[] = ['coast', 'teahills', 'desert', 'forest', 'alpine', 'city'], KERBS: KerbType[] = ['flat', 'ripple', 'sausage'], WALLS: WallType[] = ['armco', 'tyres', 'concrete', 'fence'], SIDES: Side[] = ['L', 'R'], SURF = Object.values(Surface) as SurfaceId[];
const ENV: (keyof Environment)[] = ['timeOfDay', 'airTemp', 'trackTemp', 'wetness', 'rain', 'cloud', 'windX', 'windZ', 'rubber'];
const MAX_CODE = 60000;

// ───────────────────────────── Range coder with adaptive bits
interface Coder { bit(p: Uint16Array, i: number, b: number): number }
class Enc implements Coder {
  readonly out: number[] = []; private low = 0; private range = 0xffffffff; private cache = -1; private pending = 0;
  bit(p: Uint16Array, i: number, b: number): number { const bound = Math.floor(this.range / 4096) * p[i]; if (b) { this.low += bound; this.range -= bound; p[i] -= p[i] >> 4; } else { this.range = bound; p[i] += (4096 - p[i]) >> 4; } while (this.range < 0x1000000) { this.range = this.range * 256; this.shift(); } return b; }
  private shift() {
    if (this.low < 0xff000000 || this.low >= 0x100000000) { const c = this.low >= 0x100000000 ? 1 : 0; if (this.cache >= 0) this.out.push((this.cache + c) & 255); for (; this.pending > 0; this.pending--) this.out.push((255 + c) & 255); this.cache = Math.floor(this.low / 0x1000000) & 255; } else this.pending++;
    this.low = (this.low % 0x1000000) * 256;
  }
  end(): number[] { for (let i = 0; i < 5; i++) this.shift(); while (this.out.length && this.out[this.out.length - 1] === 0) this.out.pop(); return this.out; } // missing bytes read as zero
}
class Dec implements Coder {
  private readonly d: Uint8Array; private at = 0; private code = 0; private range = 0xffffffff;
  constructor(d: Uint8Array) { this.d = d; for (let i = 0; i < 4; i++) this.code = this.code * 256 + this.next(); }
  private next() { return this.at < this.d.length ? this.d[this.at++] : 0; }
  bit(p: Uint16Array, i: number): number { const bound = Math.floor(this.range / 4096) * p[i]; let b = 0; if (this.code >= bound) { this.code -= bound; this.range -= bound; p[i] -= p[i] >> 4; b = 1; } else { this.range = bound; p[i] += (4096 - p[i]) >> 4; } while (this.range < 0x1000000) { this.range *= 256; this.code = this.code * 256 + this.next(); } return b; }
}
/** Reads and writes with the same calls: writing returns what was given, reading returns what was stored. */
class Codec {
  private readonly c: Coder; readonly reading: boolean; private readonly ctx = new Map<string, Uint16Array>(); private readonly flat = new Uint16Array(1);
  constructor(c: Coder, reading: boolean) { this.c = c; this.reading = reading; }
  private model(k: string, n: number) { let m = this.ctx.get(k); if (!m) this.ctx.set(k, (m = new Uint16Array(n).fill(2048))); return m; }
  /** Whole number of up to 40 bits, small ones short. */
  int(k: string, v: number): number {
    const m = this.model(k, 1 + 1 + 64 + 64 * 4); if (!this.c.bit(m, 0, v !== 0 ? 1 : 0)) return 0; const neg = this.c.bit(m, 1, v < 0 ? 1 : 0); let a = Math.abs(v), bits = 0; for (let q = a; q >= 1; q = Math.floor(q / 2)) bits++;
    let node = 1; for (let i = 5; i >= 0; i--) node = node * 2 + this.c.bit(m, 2 + node, (bits >> i) & 1); bits = node - 64; if (bits > 41) throw new TrackError('This track code is damaged.');
    let r = 1; for (let i = bits - 2; i >= 0; i--) { const b = Math.floor(a / 2 ** i) % 2, d = bits - 2 - i; let g: number; if (d < 2) g = this.c.bit(m, 66 + bits * 4 + (d === 0 ? 0 : 1 + (r & 1)), b); else { this.flat[0] = 2048; g = this.c.bit(this.flat, 0, b); } r = r * 2 + g; }
    a = r; return neg ? -a : a;
  }
  /** Number rounded to a step. */
  num(k: string, v: number, step: number): number { const q = this.int(k, this.reading ? 0 : Math.round(v / step)); return tidy(q * step); }
  count(k: string, v: number, max: number): number { const n = this.int(k, v); if (n < 0 || n > max) throw new TrackError('This track code is damaged.'); return n; }
  pick<T>(k: string, v: T, all: readonly T[]): T { const i = this.count(k, this.reading ? 0 : Math.max(0, all.indexOf(v)), all.length - 1); return all[i]; }
  text(v: string): string {
    const src = this.reading ? new Uint8Array(0) : new TextEncoder().encode(v), n = this.count('len', src.length, 800), out = new Uint8Array(n); let prev = 0;
    for (let i = 0; i < n; i++) { const kind = prev === 0 || prev === 32 ? 0 : 'aeiou'.includes(String.fromCharCode(prev | 32)) ? 1 : 2, m = this.model('t' + kind, 256); let node = 1; for (let b = 7; b >= 0; b--) node = node * 2 + this.c.bit(m, node, ((src[i] ?? 0) >> b) & 1); out[i] = prev = node - 256; }
    return this.reading ? new TextDecoder().decode(out) : v;
  }
}
/** Removes the dust of binary fractions: 0.30000000000000004 becomes 0.3. */
const tidy = (v: number) => Number(v.toFixed(4)) + 0;

function run(c: Codec, d: TrackDef): TrackDef {
  const many = <T,>(k: string, a: readonly T[], max: number, f: (e: T) => T): T[] => { const n = c.count(k, a.length, max), out: T[] = []; for (let i = 0; i < n; i++) out.push(f(a[i] ?? (BLANK as T))); return out; };
  const flag = (k: string, v: boolean) => c.count(k, v ? 1 : 0, 1) === 1;
  const id = c.text(d.id), name = c.text(d.name), blurb = c.text(d.blurb), location = c.text(d.location), author = c.text(d.author ?? ''), theme = c.pick('theme', d.theme, THEMES);
  // Points: the next step is guessed as the last one turned by the same angle again
  let ax = 0, az = 0, ay = 0, ux = 0, uz = 0, vx = 0, vz = 0, uy = 0, wl = 0, wr = 0, bk = 0, i = 0; const Q = 0.002;
  const points = many('n', d.points, LIMITS.points[1], p => {
    let gx = ux, gz = uz; const l0 = vx * vx + vz * vz, l1 = ux * ux + uz * uz;
    if (l0 > 0 && l1 > 0) { const s = 1 / Math.sqrt(l0 * l1), cs = (ux * vx + uz * vz) * s, sn = (uz * vx - ux * vz) * s; gx = Math.round(ux * cs - uz * sn); gz = Math.round(ux * sn + uz * cs); }
    const px = Math.round(p.x / Q), pz = Math.round(p.z / Q), py = Math.round(p.y / Q), a = i++ < 2 ? '0' : '';
    const nx = ax + gx + c.int('x' + a, px - ax - gx), nz = az + gz + c.int('z' + a, pz - az - gz), ny = ay + uy + c.int('y' + a, py - ay - uy);
    vx = ux; vz = uz; ux = nx - ax; uz = nz - az; uy = ny - ay; ax = nx; az = nz; ay = ny; if (i === 1) { ux = uz = uy = 0; }
    wl += c.int('wl', Math.round(p.wl / 0.01) - wl); const same = c.int('ws', Math.round(p.wr / 0.01) - wl); wr = wl + same; bk += c.int('b', Math.round(p.bank / 0.1) - bk);
    return { x: tidy(nx * Q), z: tidy(nz * Q), y: tidy(ny * Q), wl: tidy(wl * 0.01), wr: tidy(wr * 0.01), bank: tidy(bk * 0.1) };
  });
  let last = 0; const U = (v: number) => { const q = c.int('u', c.reading ? 0 : Math.round(v / 0.001) - last); last += q; return tidy(last * 0.001); }, side = (s: Side) => c.pick('side', s, SIDES);
  const def: TrackDef = {
    id, name, version: 1, blurb, location, theme, points, startU: U(d.startU), sectors: [U(d.sectors[0]), U(d.sectors[1])],
    kerbs: many('nk', d.kerbs, LIMITS.defs, k => ({ from: U(k.from), to: U(k.to), side: side(k.side), type: c.pick('kt', k.type, KERBS), width: c.num('kw', k.width, 0.05) })), autoKerbs: flag('ak', d.autoKerbs),
    runoff: many('nr', d.runoff, LIMITS.defs, r => ({ from: U(r.from), to: U(r.to), side: side(r.side), surface: c.pick('rs', r.surface, SURF), width: c.num('rw', r.width, 0.1) })),
    walls: many('nw', d.walls, LIMITS.defs, w => ({ from: U(w.from), to: U(w.to), side: side(w.side), offset: c.num('wo', w.offset, 0.1), type: c.pick('wt', w.type, WALLS) })),
    defaultWall: { offset: c.num('wo', d.defaultWall.offset, 0.1), type: c.pick('wt', d.defaultWall.type, WALLS) },
    terrain: { seed: c.int('seed', d.terrain.seed), amplitude: c.num('g', d.terrain.amplitude, 0.5), scale: c.num('g', d.terrain.scale, 1), base: c.num('g', d.terrain.base, 0.5) },
    scenery: { seed: c.int('seed', d.scenery.seed), density: c.num('g', d.scenery.density, 0.01), grandstands: many('ng', d.scenery.grandstands, 40, g => ({ u: U(g.u), side: side(g.side), length: c.num('gl', g.length, 1) })) },
  };
  if (flag('pit', !!d.pit)) { const p = d.pit ?? (BLANK as unknown as NonNullable<TrackDef['pit']>); def.pit = { side: side(p.side), from: U(p.from), to: U(p.to), offset: c.num('g', p.offset, 0.1), boxes: c.int('boxes', p.boxes), speedLimit: Math.round(c.num('g', p.speedLimit * 3.6, 1)) / 3.6 }; }
  if (flag('cn', !!d.corners)) def.corners = many('nc', d.corners ?? [], 100, k => ({ u: U(k.u), name: c.text(k.name) }));
  if (flag('env', !!d.defaultEnv)) { const e: Partial<Environment> = {}, s = d.defaultEnv ?? {}; for (const k of ENV) if (flag('e?', s[k] !== undefined)) e[k] = c.num('e' + k, s[k] ?? 0, 0.01); def.defaultEnv = e; }
  if (author) def.author = author;
  return def;
}
/** Stands in for list entries while reading. */
const BLANK: Record<string, unknown> = { x: 0, y: 0, z: 0, wl: 0, wr: 0, bank: 0, from: 0, to: 0, u: 0, width: 0, offset: 0, length: 0, boxes: 0, speedLimit: 0, name: '', side: 'L', type: '', surface: 0 };
const EMPTY: TrackDef = { id: '', name: '', version: 1, blurb: '', location: '', theme: 'coast', points: [], startU: 0, sectors: [0, 0], kerbs: [], autoKerbs: false, runoff: [], walls: [], defaultWall: { offset: 0, type: 'armco' }, terrain: { seed: 0, amplitude: 0, scale: 0, base: 0 }, scenery: { seed: 0, density: 0, grandstands: [] } };

function crc(d: ArrayLike<number>, from: number): number { let c = 0xffffffff; for (let i = from; i < d.length; i++) { c ^= d[i]; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; }

/** A circuit as a code. The circuit is cleaned first; throws a TrackError if there is nothing usable in it. */
export function encodeTrack(def: TrackDef): string {
  const e = new Enc(); run(new Codec(e, false), sanitizeTrack(def)); const body = e.end(), k = crc(body, 0), d = [k & 255, (k >>> 8) & 255, (k >>> 16) & 255, k >>> 24, ...body];
  let s = MARK; for (let i = 0; i < d.length; i += 3) { const v = (d[i] << 16) | ((d[i + 1] ?? 0) << 8) | (d[i + 2] ?? 0), n = Math.min(4, d.length - i + 1); for (let q = 0; q < n; q++) s += B64[(v >> (18 - 6 * q)) & 63]; } return s;
}
/** Reads a code, also from the middle of a link or message. Throws a TrackError in plain words when the code is damaged. The result is clean but may still fail validateTrack. */
export function decodeTrack(code: string): TrackDef {
  if (typeof code !== 'string') throw new TrackError('This is not a track code.');
  const at = /CP(\d{1,3})\.([\s\S]*)/.exec(code.length > MAX_CODE * 2 ? '' : code); if (!at) throw new TrackError(`This is not a track code. Codes start with ${MARK}`);
  if (Number(at[1]) !== VERSION) throw new TrackError('This track code was made by a newer version of the game.');
  const s = /^[A-Za-z0-9_\-\s]*/.exec(at[2])![0].trim().replace(/\s+/g, ''), broken = 'This track code is damaged or incomplete. Copy it again, from the first letter to the last.'; if (s.length < 12 || s.length > MAX_CODE || s.length % 4 === 1) throw new TrackError(broken);
  const d = new Uint8Array(Math.floor((s.length * 3) / 4)); let o = 0; for (let i = 0; i < s.length; i += 4) { let v = 0; for (let q = 0; q < 4; q++) v = v * 64 + (i + q < s.length ? B64.indexOf(s[i + q]) : 0); for (let q = 0; q < 3 && o < d.length; q++) d[o++] = (v >> (16 - 8 * q)) & 255; }
  if (crc(d, 4) !== (d[0] | (d[1] << 8) | (d[2] << 16) | (d[3] << 24)) >>> 0) throw new TrackError(broken);
  try { return sanitizeTrack(run(new Codec(new Dec(d.subarray(4)), true), EMPTY)); } catch (e) { throw e instanceof TrackError ? e : new TrackError(broken); }
}
