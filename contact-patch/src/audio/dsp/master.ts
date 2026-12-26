// Last stage: a slow, gentle compressor, then a look-ahead limiter that cannot be exceeded.
import { db, DcBlock, pole } from './util.ts';

export const CEILING = db(-1);
export class Master {
  private env = 0; private gain = 1; private red = 1; private hold = 0; private L: Float64Array; private R: Float64Array; private pk: Float64Array; private w = 0; private n: number; private lin = 1; private step = 0; private left = 0;
  private last: number; private dl: DcBlock; private dr: DcBlock; private kA: number; private kR: number; private kG: number; private kRel: number;
  readonly makeup = db(3);
  /** Gain reduction of the last block, dB, for meters and tests. */
  compDb = 0; limDb = 0;
  constructor(fs: number) {
    this.n = Math.round(fs * .0016); this.L = new Float64Array(this.n); this.R = new Float64Array(this.n); this.pk = new Float64Array(this.n).fill(1); this.dl = new DcBlock(fs, 16); this.dr = new DcBlock(fs, 16);
    this.kA = pole(.018, 1 / fs); this.kR = pole(.22, 1 / fs); this.kG = pole(.004, 1 / fs); this.kRel = pole(.09, 1 / fs); this.last = this.n;
  }
  /** Samples of delay added. */
  get latency() { return this.n; }
  process(inL: ArrayLike<number>, inR: ArrayLike<number>, outL: Float32Array | Float64Array, outR: Float32Array | Float64Array, n: number) {
    const N = this.n, T = db(-19), slope = 1 - 1 / 2.2; let minG = 1;
    for (let s = 0; s < n; s++) {
      const x = this.dl.tick(inL[s]), y = this.dr.tick(inR[s]), p = Math.max(x * x, y * y);
      this.env += (p - this.env) * (p > this.env ? this.kA : this.kR);
      // Soft knee around the threshold, worked on the mean square, refreshed every 16 samples.
      if ((s & 15) === 0) { const over = 10 * Math.log10(this.env + 1e-12) - 20 * Math.log10(T), k = 8, d = over <= -k / 2 ? 0 : over >= k / 2 ? over : (over + k / 2) ** 2 / (2 * k); this.lin = db(-d * slope); this.compDb = -d * slope; }
      this.gain += (this.lin - this.gain) * this.kG; const g = this.gain * this.makeup, a = x * g, b = y * g;
      // Limiter: the gain each sample needs, held as a minimum over the look-ahead window and then ramped by a moving average of the same length.
      const m = Math.max(a < 0 ? -a : a, b < 0 ? -b : b), need = m > CEILING ? CEILING / m : 1;
      if (need <= this.red) { this.red = need; this.hold = N; } else if (this.hold > 0) this.hold--; else this.red += (need - this.red) * this.kRel;
      const w = this.w; this.last += this.red - this.pk[w]; this.pk[w] = this.red; const lg = Math.min(1, this.last / N);
      const ox = this.L[w], oy = this.R[w]; this.L[w] = a; this.R[w] = b; this.w = w + 1 === N ? 0 : w + 1; if (lg < minG) minG = lg;
      const X = ox * lg, Y = oy * lg; outL[s] = X > CEILING ? CEILING : X >= -CEILING ? X : X < 0 ? -CEILING : 0; outR[s] = Y > CEILING ? CEILING : Y >= -CEILING ? Y : Y < 0 ? -CEILING : 0;
    }
    if (!(this.env < 1e12)) this.reset(); else this.limDb = 20 * Math.log10(minG);
  }
  /** Something that is no number came in: without this the sound would be gone until the page is loaded again. */
  private reset() { this.env = this.compDb = this.limDb = 0; this.gain = this.red = this.lin = 1; this.hold = 0; this.last = this.n; this.L.fill(0); this.R.fill(0); this.pk.fill(1); this.dl.reset(); this.dr.reset(); }
}
