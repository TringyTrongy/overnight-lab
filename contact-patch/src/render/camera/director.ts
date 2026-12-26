import type { TrackModel } from '../../track/model';
import { Snap } from '../../core/types';
import { loopDelta, mod } from '../../core/math';
import { Rng } from '../../core/rng';
import { coverage, generateTvCameras, type TvCam } from './tv';

const S = Snap;
export type ShotKind = 'track' | 'heli' | 'onboard';
export interface Shot { kind: ShotKind; cam: TvCam | null; /** Session time of the cut. */ start: number; minLen: number; maxLen: number }
export const MIN_SHOT = 3.2, MAX_SHOT = 12;

/**
 * Picks the shot and, when allowed, the story. Cuts when the car leaves a camera's view, or when a shot has run its course and a better
 * one is ready; never sooner than MIN_SHOT unless the picture is lost. Depends only on snapshots and session time.
 */
export class Director {
  readonly track: TrackModel; readonly shot: Shot = { kind: 'track', cam: null, start: -1e9, minLen: MIN_SHOT, maxLen: MAX_SHOT };
  /** Car on screen, and the one it is fighting (or -1). */
  subject = 0; rival = -1; cuts = 0;
  private list: TvCam[] | null = null; private readonly recent = [-1, -1, -1]; private sinceSpecial = 0; private rng: Rng;
  constructor(track: TrackModel) { this.track = track; this.rng = new Rng(track.def.id + '/director'); }
  /** Built on first use: a race watched from the cockpit never pays for it. */
  get cams(): TvCam[] { return (this.list ??= generateTvCameras(this.track)); }
  reset(): void { this.shot.cam = null; this.shot.start = -1e9; this.recent.fill(-1); this.sinceSpecial = 0; this.rng = new Rng(this.track.def.id + '/director'); }

  /** Nearest rival within a second or so, or -1. */
  findRival(sn: Float32Array, n: number, c: number): number {
    const L = this.track.length, a = c * S.SIZE; let best = -1, bd = 26; const v = Math.hypot(sn[a + S.VX], sn[a + S.VZ]), reach = Math.max(9, Math.min(26, v * 0.55));
    for (let i = 0; i < n; i++) { if (i === c) continue; const b = i * S.SIZE; if (Math.abs(loopDelta(sn[a + S.S], sn[b + S.S], L)) > 40) continue; const d = Math.hypot(sn[a] - sn[b], sn[a + 2] - sn[b + 2]); if (d < reach && d < bd) { bd = d; best = i; } }
    return best;
  }
  /** Closest fight in the field: smallest gap in seconds between moving cars; keeps the present one unless another is clearly better. */
  private story(sn: Float32Array, n: number, focus: number): number {
    const L = this.track.length; let best = focus, bs = 0;
    for (let i = 0; i < n; i++) {
      const a = i * S.SIZE, v = Math.hypot(sn[a + S.VX], sn[a + S.VZ]); if (v < 12) continue; let score = 0;
      for (let j = 0; j < n; j++) { if (j === i) continue; const d = loopDelta(sn[a + S.S], sn[j * S.SIZE + S.S], L); if (d <= 0) continue; const g = d / v; if (g < 1.4) score += 1.5 - g; }
      if (i === this.subject) score *= 1.35; if (i === focus) score += 0.25; if (score > bs) { bs = score; best = i; }
    }
    return best;
  }
  private rate(c: TvCam, s: number, v: number, x: number, z: number): number {
    const left = coverage(c, s, this.track.length); if (left < 0) return -1; const secs = left / Math.max(v, 6); if (v > 6 && secs < 2.6) return -1;
    const d = Math.hypot(c.x - x, c.z - z), ahead = loopDelta(s, c.s, this.track.length); if (d > 340) return -1;
    let p = Math.min(secs, 7) * 0.8 - (v > 6 && secs < MIN_SHOT + 0.6 ? 2.5 : 0) + (ahead > 0 ? 1.4 : 0) - Math.max(0, d - 170) * 0.012 - Math.max(0, 28 - d) * 0.05;
    if (this.recent.includes(c.id)) p -= 4; const last = this.recent[0] >= 0 ? this.cams[this.recent[0]] : null; if (last) { if (last.kind !== c.kind) p += 0.9; if (last.side === c.side) p += 0.6; } return p;
  }
  private best(s: number, v: number, x: number, z: number): TvCam | null { let b: TvCam | null = null, bp = -1; for (const c of this.cams) { const p = this.rate(c, s, v, x, z); if (p > bp) { bp = p; b = c; } } return b; }
  private cut(t: number, kind: ShotKind, cam: TvCam | null, min: number, max: number): void {
    const h = this.shot; h.kind = kind; h.cam = cam; h.start = t; h.minLen = min; h.maxLen = max; this.cuts++; this.recent[2] = this.recent[1]; this.recent[1] = this.recent[0]; this.recent[0] = cam ? cam.id : -1; this.sinceSpecial = kind === 'track' ? this.sinceSpecial + 1 : 0;
  }
  /** Returns true on the frame of a cut. */
  update(time: number, sn: Float32Array, n: number, focus: number, battles: boolean): boolean {
    const h = this.shot, L = this.track.length; if (time < h.start) this.reset(); let c = battles && this.subject < n ? this.subject : focus; const before = c;
    const age = time - h.start, first = h.start < -1e8; if (battles && (first || age > h.minLen)) c = this.story(sn, n, focus);
    const at = c * S.SIZE, s = mod(sn[at + S.S], L), v = Math.hypot(sn[at + S.VX], sn[at + S.VZ]), x = sn[at], z = sn[at + 2];
    const changed = c !== this.subject || (!battles && c !== before);
    // Out of the picture?
    const left = h.kind === 'track' && h.cam ? Math.max(coverage(h.cam, s, L), coverage(h.cam, s + v * 0.4 + 2, L)) : 1e3, lost = first || (h.kind === 'track' && (!h.cam || left < 0 || left < v * 0.12)), far = changed && !first && Math.hypot(sn[this.subject * S.SIZE] - x, sn[this.subject * S.SIZE + 2] - z) > 60;
    let cut = lost || (far && (!battles || age > h.minLen)) || age > h.maxLen;
    // Early relief: the car is leaving and someone else already has it coming
    if (!cut && h.kind === 'track' && h.cam && age > h.minLen + 1 && v > 6 && loopDelta(s, h.cam.s, L) < -75) cut = true;
    if (cut && !lost && !far && age < h.minLen) cut = false;
    if (!cut) { if (!battles || !far) this.subject = c; this.rival = this.findRival(sn, n, this.subject); return false; }
    this.subject = c; this.rival = this.findRival(sn, n, c); let cam = this.best(s + v * 0.35, v, x, z);
    const special = v > 18 && this.sinceSpecial >= 4 && this.rng.next() < 0.45;
    if (special) this.cut(time, this.rng.next() < (this.rival >= 0 ? 0.75 : 0.45) ? 'heli' : 'onboard', null, 4.2, 6.5);
    else if (cam) this.cut(time, 'track', cam, MIN_SHOT + 2.2 * this.rng.next(), MAX_SHOT);
    else { if (h.kind === 'heli' && age < 9 && !first) { h.maxLen = age + 1.5; return false; } this.cut(time, 'heli', null, 3.2, 5); }
    return true;
  }
}
