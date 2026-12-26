/** Seeded random numbers. Nothing in physics, AI, track or race code may call Math.random(). */
export class Rng {
  private s: number;
  constructor(seed: number | string = 1) {
    if (typeof seed === 'string') { let h = 2166136261; for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619); seed = h; }
    this.s = seed >>> 0 || 1;
  }
  /** [0,1) */
  next(): number { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(a: number, bInclusive: number) { return Math.floor(this.range(a, bInclusive + 1)); }
  gauss() { return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(2 * Math.PI * this.next()); }
  pick<T>(a: readonly T[]): T { return a[Math.floor(this.next() * a.length)]; }
  shuffle<T>(a: T[]): T[] { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  get state() { return this.s; } set state(v: number) { this.s = v >>> 0; }
}
/** Smooth 2D value noise in [-1,1], pure function of its inputs. */
export function noise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const h = (a: number, b: number) => { let n = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(seed + 1, 1274126177); n = Math.imul(n ^ (n >>> 13), 1103515245); return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1; };
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm2(x: number, y: number, octaves: number, seed = 0): number {
  let s = 0, a = 1, n = 0; for (let i = 0; i < octaves; i++) { s += a * noise2(x, y, seed + i * 17); n += a; a *= 0.5; const nx = x * 1.62 - y * 1.18; y = x * 1.18 + y * 1.62; x = nx; } return s / n;
}
