// Small synchronous codec shared by ghost codes, career codes and stored files: an adaptive binary range coder,
// integer and text models, CRC32 and URL-safe base64. No DOM, no allocation proportional to anything an attacker controls
// beyond the length of the text they already sent.

export class CodecError extends Error { constructor(m: string) { super(m); this.name = 'CodecError'; } }

// ─── CRC32
const CRC = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; CRC[i] = c >>> 0; }
export function crc32(b: Uint8Array, from = 0, to = b.length, seed = 0): number { let c = ~seed; for (let i = from; i < to; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }

// ─── URL-safe base64 without padding
const A64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', D64 = new Int16Array(128).fill(-1); for (let i = 0; i < 64; i++) D64[A64.charCodeAt(i)] = i;
export function toBase64Url(b: Uint8Array): string {
  const parts: string[] = []; let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = b.length - i, v = (b[i] << 16) | ((n > 1 ? b[i + 1] : 0) << 8) | (n > 2 ? b[i + 2] : 0);
    s += A64[v >> 18] + A64[(v >> 12) & 63]; if (n > 1) s += A64[(v >> 6) & 63]; if (n > 2) s += A64[v & 63];
    if (s.length > 4096) { parts.push(s); s = ''; }
  }
  return parts.join('') + s;
}
export function fromBase64Url(t: string): Uint8Array {
  if (t.length % 4 === 1) throw new CodecError('The code is cut short');
  const o = new Uint8Array(Math.floor((t.length * 3) / 4)); let k = 0, acc = 0, bits = 0;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i), v = c < 128 ? D64[c] : -1; if (v < 0) throw new CodecError('The code contains characters that do not belong'); acc = ((acc << 6) | v) & 0xffffff; bits += 6; if (bits >= 8) { bits -= 8; o[k++] = (acc >> bits) & 255; } }
  return o;
}

// ─── Binary arithmetic coder, 32 bit, carry-free. Probabilities are 16 bit, P(bit = 1).
export class RangeEncoder {
  private x1 = 0; private x2 = 0xffffffff; private buf: Uint8Array; private k = 0;
  constructor(hint = 4096) { this.buf = new Uint8Array(hint); }
  private out(b: number) { if (this.k === this.buf.length) { const n = new Uint8Array(this.buf.length * 2); n.set(this.buf); this.buf = n; } this.buf[this.k++] = b; }
  bit(p: number, y: number): void {
    const r = (this.x2 - this.x1) >>> 0, m = (this.x1 + (r >>> 16) * p + (((r & 0xffff) * p) >>> 16)) >>> 0;
    if (y) this.x2 = m; else this.x1 = (m + 1) >>> 0;
    while (((this.x1 ^ this.x2) & 0xff000000) === 0) { this.out(this.x2 >>> 24); this.x1 = (this.x1 << 8) >>> 0; this.x2 = ((this.x2 << 8) | 255) >>> 0; }
  }
  finish(): Uint8Array { for (let i = 0; i < 4; i++) { this.out(this.x1 >>> 24); this.x1 = (this.x1 << 8) >>> 0; } return this.buf.slice(0, this.k); }
}
export class RangeDecoder {
  private x1 = 0; private x2 = 0xffffffff; private x = 0; private b: Uint8Array; private k: number; private end: number; over = 0;
  constructor(b: Uint8Array, from = 0, to = b.length) { this.b = b; this.k = from; this.end = to; for (let i = 0; i < 4; i++) this.x = ((this.x << 8) | this.next()) >>> 0; }
  private next(): number { if (this.k < this.end) return this.b[this.k++]; this.over++; return 0; }
  bit(p: number): number {
    const r = (this.x2 - this.x1) >>> 0, m = (this.x1 + (r >>> 16) * p + (((r & 0xffff) * p) >>> 16)) >>> 0; let y: number;
    if (this.x <= m) { y = 1; this.x2 = m; } else { y = 0; this.x1 = (m + 1) >>> 0; }
    while (((this.x1 ^ this.x2) & 0xff000000) === 0) { this.x1 = (this.x1 << 8) >>> 0; this.x2 = ((this.x2 << 8) | 255) >>> 0; this.x = ((this.x << 8) | this.next()) >>> 0; }
    // A code that runs dry is damaged: stop instead of decoding zeros for a long time.
    if (this.over > 64) throw new CodecError('The code is cut short');
    return y;
  }
}

/** Adaptive bit probabilities: the mean of a fast and a slow estimate. */
class Bits {
  private f: Uint16Array; private s: Uint16Array;
  constructor(n: number) { this.f = new Uint16Array(n).fill(32768); this.s = new Uint16Array(n).fill(32768); }
  p(i: number): number { const v = (this.f[i] + this.s[i]) >>> 1; return v < 48 ? 48 : v > 65488 ? 65488 : v; }
  up(i: number, y: number): void { if (y) { this.f[i] += (65535 - this.f[i]) >> 4; this.s[i] += (65535 - this.s[i]) >> 7; } else { this.f[i] -= this.f[i] >> 4; this.s[i] -= this.s[i] >> 7; } }
}
export type Coder = { e: RangeEncoder; d: null } | { e: null; d: RangeDecoder };
function code(c: Coder, m: Bits, i: number, y: number): number { const p = m.p(i); if (c.e) c.e.bit(p, y); else y = c.d!.bit(p); m.up(i, y); return y; }

/** Signed integers, |v| < 2^30, cheap when small. Symmetric: `run` encodes v, or decodes and ignores it. */
export class IntModel {
  private size = new Bits(13 * 32); private sign = new Bits(3 * 32); private top = new Bits(32 * 8); private a = 0; private b = 0; private sg = 0;
  run(c: Coder, v: number): number {
    const ctx = Math.min(12, (2 * this.a + this.b + 1) / 3 | 0) * 32, mag = Math.abs(v); let nb = mag === 0 ? 0 : 32 - Math.clz32(mag), t = 1;
    for (let k = 4; k >= 0; k--) t = (t << 1) | code(c, this.size, ctx + (t & 31), (nb >> k) & 1);
    nb = Math.min(30, t & 31); this.b = this.a; this.a = nb; if (nb === 0) return 0;
    const neg = code(c, this.sign, this.sg * 32 + nb, v < 0 ? 1 : 0); this.sg = neg + 1;
    let m = 1;
    for (let k = nb - 2, q = 1; k >= 0; k--) { const y = (mag >> k) & 1; let r: number; if (q < 8) { r = code(c, this.top, nb * 8 + q, y); q = (q << 1) | r; } else if (c.e) { c.e.bit(32768, y); r = y; } else r = c.d!.bit(32768); m = (m << 1) | r; }
    return neg ? -m : m;
  }
}

// ─── Text (order-1 byte model): JSON shrinks to about a third
export function packText(text: string): Uint8Array {
  const src = new TextEncoder().encode(text), e = new RangeEncoder(src.length), c: Coder = { e, d: null }, m = new Bits(65536); let p = 0;
  for (const b of src) { let t = 1; for (let k = 7; k >= 0; k--) t = (t << 1) | code(c, m, p * 256 + t, (b >> k) & 1); p = b; }
  const body = e.finish(), o = new Uint8Array(body.length + 4); new DataView(o.buffer).setUint32(0, src.length); o.set(body, 4); return o;
}
export function unpackText(b: Uint8Array, maxLength: number): string {
  if (b.length < 5) throw new CodecError('The code is cut short');
  const n = new DataView(b.buffer, b.byteOffset, b.length).getUint32(0); if (n > maxLength) throw new CodecError('The code is too large');
  const o = new Uint8Array(n), c: Coder = { e: null, d: new RangeDecoder(b, 4) }, m = new Bits(65536); let p = 0;
  for (let i = 0; i < n; i++) { let t = 1; for (let k = 7; k >= 0; k--) t = (t << 1) | code(c, m, p * 256 + t, 0); p = t & 255; o[i] = p; }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(o); } catch { throw new CodecError('The code is damaged'); }
}

// ─── Envelope: PREFIX.base64url(payload + crc32)
export function wrapCode(prefix: string, body: Uint8Array): string { const o = new Uint8Array(body.length + 4); o.set(body); new DataView(o.buffer).setUint32(body.length, crc32(body)); return `${prefix}.${toBase64Url(o)}`; }
/** Checks prefix, length and checksum. `family` is the prefix without its version digit, for a clear message about newer codes. */
export function unwrapCode(prefix: string, family: string, what: string, code: unknown, maxChars: number): Uint8Array {
  if (typeof code !== 'string') throw new CodecError(`That is not a ${what} code`);
  if (code.length > maxChars * 1.1 + 64) throw new CodecError('The code is too large');
  const t = code.replace(/\s+/g, ''), dot = t.indexOf('.');
  if (dot < 0 || !t.startsWith(family)) throw new CodecError(`That is not a ${what} code`);
  if (t.slice(0, dot) !== prefix) throw new CodecError(/^\d{1,3}$/.test(t.slice(family.length, dot)) ? `This ${what} code was made by another version of the game` : `That is not a ${what} code`);
  if (t.length > maxChars) throw new CodecError('The code is too large');
  const b = fromBase64Url(t.slice(dot + 1)); if (b.length < 6) throw new CodecError('The code is cut short');
  const n = b.length - 4; if (new DataView(b.buffer).getUint32(n) !== crc32(b, 0, n)) throw new CodecError('The code is damaged: a part is missing or was changed');
  return b.subarray(0, n);
}
