// Short struck, clicked and beeped sounds: sums of dying resonances plus a burst of filtered noise.
import type { Shot, ShotKind } from '../protocol.ts';
import { db, Noise, sinT, Svf } from './util.ts';

interface Hit { /** s after the trigger */ at: number; modes: [f: number, amp: number, decay: number][]; noise?: [f: number, q: number, amp: number, decay: number]; /** Held tone instead of a strike, s */ hold?: number }
const RECIPES: Record<ShotKind, Hit[]> = {
  armco: [{ at: 0, modes: [[86, .9, .10], [212, .55, .20], [463, .42, .26], [891, .30, .22], [1530, .20, .16], [2440, .12, .10]], noise: [1500, .5, .8, .05] }, { at: .038, modes: [[233, .22, .18], [677, .20, .20], [1240, .12, .14]], noise: [2600, .7, .25, .04] }],
  tyrewall: [{ at: 0, modes: [[52, 1.1, .12], [93, .5, .08]], noise: [260, .6, .9, .07] }],
  concrete: [{ at: 0, modes: [[70, 1, .07], [148, .5, .05], [820, .12, .03]], noise: [1100, .4, 1.2, .045] }, { at: .021, modes: [], noise: [2900, .6, .4, .09] }],
  fence: [{ at: 0, modes: [[118, .4, .08], [1170, .16, .20], [1893, .14, .24], [3120, .10, .18]], noise: [2300, .8, .5, .08] }, { at: .045, modes: [[1310, .11, .18], [2210, .10, .16]] }, { at: .11, modes: [[1240, .07, .14], [2050, .06, .12]] }],
  car: [{ at: 0, modes: [[74, .9, .08], [167, .55, .07], [391, .28, .06], [734, .16, .05]], noise: [900, .45, 1, .05] }, { at: .016, modes: [[1420, .08, .05]], noise: [2400, .8, .35, .07] }],
  bottom: [{ at: 0, modes: [[61, .8, .06], [138, .4, .05]], noise: [1900, .6, .5, .06] }],
  shiftH: [{ at: 0, modes: [[142, .5, .025], [388, .22, .018]], noise: [1300, .8, .35, .012] }, { at: .055, modes: [[118, .6, .03], [297, .28, .022], [1010, .10, .012]], noise: [900, .8, .3, .014] }],
  shiftSeq: [{ at: 0, modes: [[96, .75, .03], [241, .45, .022], [735, .28, .016], [1880, .14, .010]], noise: [2100, .7, .55, .012] }, { at: .024, modes: [[178, .3, .02], [1240, .12, .012]], noise: [3400, .9, .22, .02] }],
  shiftDirect: [{ at: 0, modes: [[131, .28, .018], [512, .10, .010]], noise: [1700, .9, .12, .008] }],
  light: [{ at: 0, modes: [[660, .34, .02], [1320, .07, .015]], hold: .11 }],
  go: [{ at: 0, modes: [[1320, .32, .05], [2640, .06, .03]], hold: .38 }],
  // UI: relays, detents and stamps on a pit wall. Dry, no reverb, nothing longer than a sixth of a second.
  move: [{ at: 0, modes: [[1850, .16, .004], [3900, .08, .002]], noise: [4200, 1, .16, .002] }],
  select: [{ at: 0, modes: [[1240, .22, .006], [2980, .12, .003]], noise: [3500, .9, .28, .003] }, { at: .028, modes: [[860, .20, .007], [2100, .08, .004]], noise: [2600, .9, .20, .003] }],
  back: [{ at: 0, modes: [[760, .24, .008], [1710, .10, .004]], noise: [2000, .9, .24, .004] }],
  error: [{ at: 0, modes: [[176, .55, .022], [352, .20, .014]], noise: [700, .8, .3, .008] }, { at: .085, modes: [[166, .55, .024], [332, .20, .014]], noise: [700, .8, .3, .008] }],
  confirm: [{ at: 0, modes: [[980, .22, .006], [2400, .10, .003]], noise: [3000, .9, .26, .003] }, { at: .042, modes: [[196, .45, .02], [590, .22, .012], [1475, .16, .008]], noise: [1800, .8, .34, .006] }],
  buy: [{ at: 0, modes: [[1500, .12, .004]], noise: [3800, 1, .18, .002] }, { at: .024, modes: [[1500, .13, .004]], noise: [3800, 1, .2, .002] }, { at: .048, modes: [[1500, .14, .004]], noise: [3800, 1, .22, .002] }, { at: .095, modes: [[148, .7, .024], [410, .26, .014], [1180, .12, .008]], noise: [1200, .7, .4, .010] }],
};
const MODES = 6;
class Voice {
  on = false; wait = 0; age = 0; n = 0; env = 0; hold = 0; gl = 0; gr = 0; ui = false; peak = 0;
  ph = new Float64Array(MODES); inc = new Float64Array(MODES); a = new Float64Array(MODES); k = new Float64Array(MODES); na = 0; nk = 0; bp: Svf;
  constructor(fs: number) { this.bp = new Svf(fs, 1000, 1); }
}
export class Shots {
  private fs: number; private pool: Voice[] = []; private nz = new Noise(99);
  constructor(fs: number) { this.fs = fs; for (let i = 0; i < 24; i++) this.pool.push(new Voice(fs)); }
  play(s: Shot) {
    for (const h of RECIPES[s.kind]) {
      let v: Voice | null = null; for (const c of this.pool) if (!c.on) { v = c; break; }
      if (!v) continue;                                                        // all 24 busy: the new one is masked anyway
      const fs = this.fs, a = Math.cos((s.pan + 1) * Math.PI / 4) * Math.SQRT2, b = Math.sin((s.pan + 1) * Math.PI / 4) * Math.SQRT2;
      v.on = true; v.wait = Math.round(h.at * fs); v.age = 0; v.n = h.modes.length; v.hold = Math.round((h.hold ?? 0) * fs); v.gl = a * s.gain; v.gr = b * s.gain; v.ui = s.ui; v.bp.reset(); v.na = 0; v.nk = 0;
      for (let i = 0; i < v.n; i++) { const m = h.modes[i], f = m[0] * s.pitch; v.ph[i] = 0; v.inc[i] = f / fs; v.a[i] = f < fs * .45 ? m[1] : 0; v.k[i] = Math.exp(-1 / (m[2] * fs)); }
      if (h.noise) { v.bp.set(h.noise[0] * s.pitch, h.noise[1]); v.na = h.noise[2]; v.nk = Math.exp(-1 / (h.noise[3] * fs)); }
    }
  }
  /** Adds world shots to (L, R) and UI shots to (uL, uR). */
  add(n: number, L: Float64Array, R: Float64Array, uL: Float64Array, uR: Float64Array) {
    const at = 1 / (.0006 * this.fs), rel = 1 / (.006 * this.fs);
    for (const v of this.pool) {
      if (!v.on) continue; const l = v.ui ? uL : L, r = v.ui ? uR : R; let s = 0; if (v.wait >= n) { v.wait -= n; continue; } s = v.wait; v.wait = 0;
      let top = 0;
      for (; s < n; s++) {
        const e = v.age * at; let y = 0; const held = v.hold > 0;
        for (let i = 0; i < v.n; i++) { y += sinT(v.ph[i]) * v.a[i]; v.ph[i] += v.inc[i]; if (!held) v.a[i] *= v.k[i]; }
        if (held) v.hold--;
        if (v.na > 1e-5) { y += v.bp.band(this.nz.next()) * v.na * 1.4; v.na *= v.nk; }
        if (e < 1) y *= e * e * (3 - 2 * e); v.age++; l[s] += y * v.gl; r[s] += y * v.gr;
      }
      for (let i = 0; i < v.n; i++) if (v.a[i] > top) top = v.a[i]; if (v.hold <= 0 && top < db(-80) && v.na < db(-80)) v.on = false;
    }
  }
}
