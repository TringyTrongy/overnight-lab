// Small DSP blocks shared by the worklet and the Node tests. No Web Audio, no DOM, no allocation while rendering.
// Files under src/audio import with .ts endings so that plain Node (type stripping) can run the same code offline.

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const sstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const db = (d: number) => Math.pow(10, d / 20);
/** One-pole coefficient: fraction of the way moved per tick of `dt` seconds with time constant `tau`. */
export const pole = (tau: number, dt: number) => (tau <= 0 ? 1 : 1 - Math.exp(-dt / tau));

const SN = 2048;
const SIN = new Float64Array(SN + 2);
for (let i = 0; i < SN + 2; i++) SIN[i] = Math.sin((i * 2 * Math.PI) / SN);
/** Sine of a phase in turns, phase >= 0. Error below -110 dB. */
export function sinT(p: number): number { const x = (p - Math.floor(p)) * SN, i = x | 0; return SIN[i] + (SIN[i + 1] - SIN[i]) * (x - i); }

/** exp(-x) for 0 <= x < 8, bent to reach exactly 0 at 8, so a pulse ends without a step. */
export const EXPN = 1024;
export const EXPT = new Float64Array(EXPN + 2);
for (let i = 0; i <= EXPN; i++) { const x = (i / EXPN) * 8; EXPT[i] = Math.exp(-x) * (1 - Math.pow(i / EXPN, 4)); }

/** White noise in [-1, 1), xorshift32. */
export class Noise {
  s: number;
  constructor(seed = 1) { this.s = (seed * 2654435761) | 0 || 1; }
  next(): number { let s = this.s; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; this.s = s; return s * 4.656612873077393e-10; }
  /** 0..1 */
  uni(): number { return this.next() * 0.5 + 0.5; }
  fill(o: Float64Array, n: number) { let s = this.s; for (let i = 0; i < n; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; o[i] = s * 4.656612873077393e-10; } this.s = s; }
}

/** Topology-preserving state variable filter: safe to sweep. After tick(), lp / bp / hp hold the outputs; bp has unity gain at the centre. */
export class Svf {
  lp = 0; bp = 0; hp = 0;
  private a = 0; private b = 0; private g = 0; private k = 1; private a1 = 0; private a2 = 0; private a3 = 0;
  readonly fs: number;
  constructor(fs: number, f = 1000, q = 0.707) { this.fs = fs; this.set(f, q); }
  set(f: number, q: number) {
    const g = Math.tan(Math.PI * clamp(f / this.fs, 0.0001, 0.47)), k = 1 / q;
    this.g = g; this.k = k; this.a1 = 1 / (1 + g * (g + k)); this.a2 = g * this.a1; this.a3 = g * this.a2;
  }
  tick(x: number) {
    const v3 = x - this.b, v1 = this.a1 * this.a + this.a2 * v3, v2 = this.b + this.a2 * this.a + this.a3 * v3;
    this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b;
    this.lp = v2; this.bp = v1 * this.k; this.hp = x - this.k * v1 - v2;
  }
  low(x: number) { this.tick(x); return this.lp; }
  band(x: number) { this.tick(x); return this.bp; }
  high(x: number) { this.tick(x); return this.hp; }
  /** Block versions of the above: state stays in locals, about three times quicker. x and o may be the same array. */
  lowBlock(x: Float64Array, o: Float64Array, n: number) { let a = this.a, b = this.b; const { a1, a2, a3 } = this; for (let s = 0; s < n; s++) { const v3 = x[s] - b, v1 = a1 * a + a2 * v3, v2 = b + a2 * a + a3 * v3; a = 2 * v1 - a; b = 2 * v2 - b; o[s] = v2; } this.a = a; this.b = b; }
  bandBlock(x: Float64Array, o: Float64Array, n: number) { let a = this.a, b = this.b; const { a1, a2, a3, k } = this; for (let s = 0; s < n; s++) { const v3 = x[s] - b, v1 = a1 * a + a2 * v3, v2 = b + a2 * a + a3 * v3; a = 2 * v1 - a; b = 2 * v2 - b; o[s] = v1 * k; } this.a = a; this.b = b; }
  /** o += gain * band(x), the gain running from g to g + d * n. */
  bandAdd(x: Float64Array, o: Float64Array, n: number, g: number, d = 0) { let a = this.a, b = this.b; const { a1, a2, a3, k } = this; g *= k; d *= k; for (let s = 0; s < n; s++) { const v3 = x[s] - b, v1 = a1 * a + a2 * v3, v2 = b + a2 * a + a3 * v3; a = 2 * v1 - a; b = 2 * v2 - b; o[s] += v1 * (g + d * s); } this.a = a; this.b = b; }
  lowAdd(x: Float64Array, o: Float64Array, n: number, g: number, d = 0) { let a = this.a, b = this.b; const { a1, a2, a3 } = this; for (let s = 0; s < n; s++) { const v3 = x[s] - b, v1 = a1 * a + a2 * v3, v2 = b + a2 * a + a3 * v3; a = 2 * v1 - a; b = 2 * v2 - b; o[s] += v2 * (g + d * s); } this.a = a; this.b = b; }
  reset() { this.a = this.b = this.lp = this.bp = this.hp = 0; }
}

/** A control value that arrives at frame rate: a straight ramp over about one frame, then a light one-pole. Advanced once per block. */
export class Ramp {
  /** Value at the start and the end of the current block. Interpolate between them. */
  v0 = 0; v = 0;
  private x = 0; private target = 0; private left = 0; private k: number;
  constructor(blockDt: number, tau = 0.006) { this.k = pole(tau, blockDt); }
  to(t: number, blocks: number) { this.target = t; this.left = Math.max(1, blocks); }
  jump(t: number) { this.target = this.x = this.v = this.v0 = t; this.left = 0; }
  tick(): number {
    this.v0 = this.v;
    if (this.left > 0) { this.x += (this.target - this.x) / this.left; if (--this.left <= 0) this.x = this.target; }
    this.v += (this.x - this.v) * this.k;
    return this.v;
  }
}

/** First-order antiderivative anti-aliased soft clipper, x - x^3/3 up to +-1, flat at +-2/3 beyond. */
export class SoftClip {
  private x1 = 0; private F1 = 0;
  tick(x: number): number {
    const a = x < 0 ? -x : x, F = a <= 1 ? x * x * (0.5 - (x * x) / 12) : (2 / 3) * a - 0.25, d = x - this.x1;
    let y: number;
    if (d > 1e-5 || d < -1e-5) y = (F - this.F1) / d;
    else { const m = clamp(0.5 * (x + this.x1), -1, 1); y = m - (m * m * m) / 3; }
    this.x1 = x; this.F1 = F; return y;
  }
  reset() { this.x1 = this.F1 = 0; }
}

export class DcBlock {
  private x1 = 0; private y1 = 0; private r: number;
  constructor(fs: number, f = 18) { this.r = Math.exp((-2 * Math.PI * f) / fs); }
  tick(x: number) { const y = x - this.x1 + this.r * this.y1; this.x1 = x; this.y1 = y; return y; }
  block(b: Float64Array, n: number) { let { x1, y1 } = this; const r = this.r; for (let s = 0; s < n; s++) { const x = b[s]; y1 = x - x1 + r * y1; x1 = x; b[s] = y1; } this.x1 = x1; this.y1 = y1; }
  reset() { this.x1 = this.y1 = 0; }
}

/** Fractional delay line, linear interpolation. Length is a power of two. */
export class Delay {
  readonly buf: Float32Array; readonly mask: number; w = 0;
  constructor(minLen: number) { let n = 16; while (n < minLen + 4) n *= 2; this.buf = new Float32Array(n); this.mask = n - 1; }
  read(d: number): number { const i = d | 0, f = d - i, b = this.buf, m = this.mask, p = this.w - i; const a = b[p & m]; return a + (b[(p - 1) & m] - a) * f; }
  write(x: number) { this.w = (this.w + 1) & this.mask; this.buf[this.w] = x; }
  reset() { this.buf.fill(0); }
}
