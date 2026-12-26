// A small map that is drawn once and then copied; only the dots move.
import type { TrackModel } from '../../track/model';
import { mod } from '../../core/math';
export class MapShape {
  readonly track: TrackModel; readonly px: Float32Array; readonly py: Float32Array; readonly step: number; private readonly base: HTMLCanvasElement; private k = 0;
  readonly w: number; readonly hgt: number;
  /** Fits the circuit into at most w x maxH; `hgt` becomes only as tall as it needs to be. */
  constructor(track: TrackModel, w: number, maxH: number, pad = 16) {
    this.track = track; this.w = w; let hgt = maxH; const b = track.bounds, bw = b.maxX - b.minX || 1, bh = b.maxZ - b.minZ || 1, iw = w - 2 * pad, ih = hgt - 2 * pad;
    // Turn the circuit on its side when that shows it larger
    const s0 = Math.min(iw / bw, ih / bh), s1 = Math.min(iw / bh, ih / bw), turn = s1 > s0 * 1.12, s = turn ? s1 : s0, tight = Math.ceil((turn ? bw : bh) * s) + 2 * pad, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, n = track.n; this.hgt = hgt = Math.min(maxH, tight);
    this.px = new Float32Array(n); this.py = new Float32Array(n); this.step = Math.max(1, Math.round(4 / track.ds));
    for (let i = 0; i < n; i++) { const x = (track.x[i] - cx) * s, y = (track.z[i] - cz) * s; this.px[i] = w / 2 + (turn ? y : x); this.py[i] = hgt / 2 + (turn ? -x : y); }
    this.base = document.createElement('canvas');
  }
  index(s: number): number { return Math.floor(mod(s, this.track.length) / this.track.ds) % this.track.n; }
  /** Traces the road from s0 to s1 into the current path. */
  path(g: CanvasRenderingContext2D, s0 = 0, s1 = this.track.length): void {
    const n = this.track.n, ds = this.track.ds, a = Math.floor(s0 / ds), b = Math.ceil(s1 / ds); let i = a; g.moveTo(this.px[mod(i, n)], this.py[mod(i, n)]);
    for (i += this.step; i < b; i += this.step) g.lineTo(this.px[mod(i, n)], this.py[mod(i, n)]); g.lineTo(this.px[mod(b, n)], this.py[mod(b, n)]);
  }
  /** Short line across the road, `r` units each way. */
  tick(g: CanvasRenderingContext2D, s: number, r: number): void { const i = this.index(s), n = this.track.n, j = (i + 2) % n, dx = this.px[j] - this.px[i], dy = this.py[j] - this.py[i], l = Math.hypot(dx, dy) || 1; g.moveTo(this.px[i] - (dy / l) * r, this.py[i] + (dx / l) * r); g.lineTo(this.px[i] + (dy / l) * r, this.py[i] - (dx / l) * r); }
  blit(g: CanvasRenderingContext2D, k: number): void {
    if (k !== this.k) {
      this.k = k; const c = this.base; c.width = Math.round(this.w * k); c.height = Math.round(this.hgt * k); const q = c.getContext('2d')!; q.setTransform(k, 0, 0, k, 0, 0); q.lineJoin = q.lineCap = 'round';
      q.strokeStyle = 'rgba(8,9,10,.85)'; q.lineWidth = 11; q.beginPath(); this.path(q); q.closePath(); q.stroke(); q.strokeStyle = '#8d9296'; q.lineWidth = 5; q.beginPath(); this.path(q); q.closePath(); q.stroke();
      q.lineCap = 'butt'; q.strokeStyle = '#d9d6ce'; q.lineWidth = 2; q.beginPath(); this.tick(q, this.track.sectors[1], 7); this.tick(q, this.track.sectors[2], 7); q.stroke(); q.strokeStyle = '#f1eee6'; q.lineWidth = 4; q.beginPath(); this.tick(q, 0, 10); q.stroke();
    }
    g.drawImage(this.base, 0, 0, this.w, this.hgt);
  }
}
