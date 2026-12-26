// Everything the followed car makes that is not powertrain: tyres on each surface, kerbs, wind, rain, scrapes. Stereo.
import { F } from '../protocol.ts';
import type { VoiceSpec } from '../voice.ts';
import { clamp, Noise, pole, Ramp, sinT, sstep, Svf } from './util.ts';

/** Surface ids as in core/types Surface: asphalt, concrete, kerb, grass, gravel, sand, paint, run-off, snow, dirt. */
//                  As    Co    Ke    Gr    Gv    Sa    Pa    Ru    Sn    Di
const ROLL =      [1.00, 1.15, 1.10, 0.25, 0.30, 0.25, 0.80, 1.25, 0.20, 0.40];  // hiss of tread on the surface
const ROLL_F =    [ 860, 1050,  900,  420,  700,  520,  760,  980,  380,  520];
const RUMBLE =    [0.18, 0.26, 0.30, 0.95, 1.10, 0.90, 0.14, 0.34, 0.60, 0.85];  // low-frequency shake
const SOFT =      [0.00, 0.00, 0.00, 1.00, 0.15, 0.80, 0.00, 0.00, 1.00, 0.70];  // swish
const GRAIN =     [0.00, 0.00, 0.00, 0.02, 1.00, 0.35, 0.00, 0.01, 0.10, 0.45];  // stones per metre, relative
const SQUEAL =    [1.00, 0.90, 0.70, 0.00, 0.00, 0.00, 1.10, 0.85, 0.00, 0.00];
const SQUEAL_F =  [1.00, 1.08, 0.94, 1, 1, 1, 1.12, 0.92, 1, 1];
export const KERB_PERIOD = 0.62; // m, as in track/model kerbHeight

class Wheel { ph = 0; g = 0; f = 700; jit = 0; amp = 0 }

export class Chassis {
  readonly tyL: Float64Array; readonly tyR: Float64Array; readonly wiL: Float64Array; readonly wiR: Float64Array; readonly roL: Float64Array; readonly roR: Float64Array; readonly fxL: Float64Array; readonly fxR: Float64Array;
  private fs: number; private dt: number; private nz: Noise; private wh = [new Wheel(), new Wheel(), new Wheel(), new Wheel()];
  // Per side: smoothed levels at the start of the block.
  private g = new Float64Array(24); private t = new Float64Array(24);
  private roll: Svf[]; private scrub: Svf[]; private rum: Svf[]; private soft: Svf[]; private stone: Svf[]; private stone2: Svf[]; private wet: Svf[]; private kb: Svf[]; private kb2: Svf[]; private wLo: Svf[]; private wHi: Svf[]; private rainF: Svf[]; private rainH: Svf[]; private scr: Svf[]; private crowd: Svf[]; private sqF: Svf[];
  private speed: Ramp; private air: Ramp; private sEst = 0; private sTrue = 0; private sAge = 0; private gust = 0; private gust2 = 0; private grind = 0; private cheer = 0; private crowdPan = 0; private grain = [0, 0];
  private n1: Float64Array; private n2: Float64Array; private b: Float64Array; private c: Float64Array;
  constructor(fs: number, block: number, seed = 5) {
    this.fs = fs; this.dt = block / fs; this.nz = new Noise(seed); const a = () => new Float64Array(block);
    this.tyL = a(); this.tyR = a(); this.wiL = a(); this.wiR = a(); this.roL = a(); this.roR = a(); this.fxL = a(); this.fxR = a(); this.n1 = a(); this.n2 = a(); this.b = a(); this.c = a();
    const two = (f: number, q: number) => [new Svf(fs, f, q), new Svf(fs, f * 1.06, q)];
    this.roll = two(860, .55); this.scrub = two(420, .8); this.rum = two(70, .8); this.soft = two(1500, .5); this.stone = two(1900, 3); this.stone2 = two(4300, 3.5); this.wet = two(5200, .6); this.kb = two(78, 1.8); this.kb2 = two(460, 1.1);
    this.wLo = two(300, .6); this.wHi = two(1300, .7); this.rainF = two(1900, 1.6); this.rainH = two(4800, .5); this.scr = [new Svf(fs, 1340, 7), new Svf(fs, 2790, 8), new Svf(fs, 4370, 8), new Svf(fs, 620, 3)]; this.crowd = [new Svf(fs, 520, 1.6), new Svf(fs, 1130, 2)]; this.sqF = two(3200, .6);
    this.speed = new Ramp(this.dt, .02); this.air = new Ramp(this.dt, .06);
  }
  /** Reads the frame once, when it arrives. */
  set(f: Float32Array, at: number, blocks: number, jump: boolean) {
    const v = Math.abs(f[at + F.SPEED]); if (jump) { this.speed.jump(v); this.air.jump(f[at + F.AIR]); this.sEst = f[at + F.S]; } else { this.speed.to(v, blocks); this.air.to(f[at + F.AIR], blocks); }
    this.sTrue = f[at + F.S]; this.sAge = 0; if (Math.abs(this.sEst - this.sTrue) > 8) this.sEst = this.sTrue; this.crowdPan = f[at + F.CROWD_PAN];
  }
  /** `f` holds the newest frame. */
  render(n: number, f: Float32Array, v: VoiceSpec) {
    const fs = this.fs, dt = this.dt, nz = this.nz, t = this.t, g = this.g, sp = this.speed.tick(), air = this.air.tick(), wetness = f[F.WET], rain = f[F.RAIN], move = sstep(.4, 5, sp), v1 = clamp(sp / 60, 0, 1.7), kUp = pole(.018, dt), kDn = pole(.045, dt);
    t.fill(0); let fr0 = 0, fr1 = 0, sc0 = 0, sc1 = 0; const grain = this.grain; grain[0] = grain[1] = 0;
    for (let i = 0; i < 4; i++) {
      const k = F.WHEELS + i * F.WSTRIDE, side = i & 1, surf = f[k + 3], w = this.wh[i]; let sq = 0;
      if (surf >= 0) {
        const s = Math.min(9, surf | 0), slip = f[k], slide = f[k + 1], ld = clamp(f[k + 2], 0, 3), spin = clamp(f[k + 4], 0, 2), dry = 1 - .8 * wetness, over = slip - 1, sl = clamp(slide / 9, 0, 1.4);
        t[side] += ROLL[s] * .32 * Math.pow(v1, 1.35) * Math.sqrt(ld) * move * (.4 + .6 * Math.min(1, spin)); if (side) fr1 += ROLL_F[s] * .5; else fr0 += ROLL_F[s] * .5;
        // Scrub starts before the limit; squeal comes in at it.
        const hard = SQUEAL[s] > 0 ? 1 : 0, scr = hard * sstep(.45, 1.35, slip) * (.25 + .75 * Math.min(1, sl * 1.6)) * Math.pow(ld, .8) * move; t[2 + side] += scr * (.55 + .5 * (1 - v.squeal)) * (.5 + .5 * dry); if (side) sc1 = Math.max(sc1, sl); else sc0 = Math.max(sc0, sl);
        t[4 + side] += RUMBLE[s] * .5 * Math.pow(v1, .9) * ld * move; t[6 + side] += SOFT[s] * .5 * (Math.pow(v1, 1.1) + .6 * sl) * move * Math.min(1.5, ld); grain[side] += GRAIN[s] * (sp * 9 + slide * 45);
        t[8 + side] += GRAIN[s] * .5 * move * (.4 + .6 * Math.min(1, ld)); t[10 + side] += hard * wetness * (.35 * v1 * v1 + .25 * v1 + .35 * sl) * move;
        if (s === 2) t[(i < 2 ? 12 : 14) + side] = (.35 + .65 * v1) * Math.min(1.6, ld) * move * sstep(1.5, 9, sp);
        const lock = spin < .3 ? 1 : 0, lim = sstep(.82, 1.35, slip) * sstep(.6, 3.5, slide); sq = SQUEAL[s] * v.squeal * dry * dry * lim * Math.pow(ld, .9) * (1 + .3 * lock);
        const target = (620 + 26 * ((i * 7) % 4) + 260 * (1 - v.squeal)) * SQUEAL_F[s] * (1 + .22 * clamp(over, -.2, 1.6) + .12 * lock) * (1.12 - .12 * ld) * (1 + .10 * sl); w.f += (target - w.f) * pole(.05, dt);
      }
      w.jit += (nz.next() - w.jit) * .05; w.amp = sq;
    }
    this.roll[0].set((fr0 || 800) * (.75 + .45 * v1), .55); this.roll[1].set((fr1 || 800) * (.78 + .45 * v1), .55); this.scrub[0].set(260 + 420 * sc0, .75); this.scrub[1].set(270 + 430 * sc1, .75);
    // Wind: loudness follows the square of airspeed, its colour moves up with it; slow gusts keep it alive.
    this.gust += (nz.next() - this.gust) * pole(.5, dt); this.gust2 += (this.gust - this.gust2) * pole(.3, dt); const a1 = clamp(air / 80, 0, 1.3), gu = 1 + 2.2 * this.gust2;
    t[16] = a1 * a1 * gu * (v.open ? 1.25 : 1); t[17] = a1 * a1 * a1 * gu * .8; for (let c = 0; c < 2; c++) { this.wLo[c].set(150 + 9 * air + c * 25, .55); this.wHi[c].set(700 + 17 * air + c * 90, .6); }
    t[18] = rain; t[19] = clamp(f[F.SCRAPE], 0, 1); t[20] = f[F.CROWD];
    for (let i = 0; i < 24; i++) t[i] = g[i] + (t[i] - g[i]) * (i === 19 ? (t[i] > g[i] ? pole(.006, dt) : pole(.09, dt)) : i === 20 ? pole(.3, dt) : t[i] > g[i] ? kUp : kDn);

    // Where the kerb ribs are: integrate speed, and pull gently toward the car's real track position.
    this.sAge += dt; const s0 = this.sEst, want = this.sTrue + sp * this.sAge; this.sEst += sp * dt + (want - this.sEst - sp * dt) * pole(.08, dt); if (this.sEst < s0 && s0 - this.sEst < 1) this.sEst = s0;
    const half = v.wheelbase / 2 / KERB_PERIOD, u0 = s0 / KERB_PERIOD + 1000, du = (this.sEst - s0) / KERB_PERIOD / n, k = 1 / n;
    const tyOn = g[0] + g[1] + t[0] + t[1] + g[4] + g[5] + t[4] + t[5] > 1e-5, kbOn = g[12] + g[13] + g[14] + g[15] + t[12] + t[13] + t[14] + t[15] > 1e-5, wetOn = g[10] + g[11] + t[10] + t[11] > 1e-5, softOn = g[6] + g[7] + t[6] + t[7] > 1e-5, stOn = g[8] + g[9] + t[8] + t[9] > 1e-5, scOn = g[2] + g[3] + t[2] + t[3] > 1e-5;
    const N1 = this.n1, N2 = this.n2, B = this.b, C = this.c, kA = pole(.03, dt);
    for (let c = 0; c < 2; c++) {
      const o = c ? this.tyR : this.tyL, w1 = this.wh[c], w2 = this.wh[c + 2], pG = grain[c] / fs, sqOn = w1.g + w2.g + w1.amp + w2.amp > 1e-5;
      o.fill(0, 0, n); if (!tyOn && !kbOn && !sqOn && !stOn) continue;
      nz.fill(N1, n); nz.fill(N2, n);
      const add = (f: Svf, x: Float64Array, i: number, m: number, low = false) => { const a = g[i + c] * m, d = (t[i + c] - g[i + c]) * m * k; if (low) f.lowAdd(x, o, n, a, d); else f.bandAdd(x, o, n, a, d); };
      add(this.roll[c], N1, 0, .55); add(this.rum[c], N2, 4, 1.5, true);
      if (scOn) add(this.scrub[c], N2, 2, 1.1); if (softOn) add(this.soft[c], N1, 6, .5); if (wetOn) add(this.wet[c], N2, 10, .9);
      if (stOn) { for (let s = 0; s < n; s++) B[s] = (nz.uni() < pG ? nz.next() * 9 : 0) + N2[s] * .05; add(this.stone[c], B, 8, 1); add(this.stone2[c], B, 8, .8); }
      if (kbOn) {
        const kf = g[12 + c], kfd = (t[12 + c] - kf) * k, kr = g[14 + c], krd = (t[14 + c] - kr) * k;
        for (let s = 0; s < n; s++) { const u = u0 + du * s, z = (kf + kfd * s) * rib(u + half) + (kr + krd * s) * rib(u - half); B[s] = z; C[s] = z * (.55 + .45 * N1[s]); }
        this.kb[c].bandAdd(B, o, n, 1.5); this.kb2[c].bandAdd(C, o, n, .7);
      }
      const q1 = w1.g, q2 = w2.g; w1.g += (w1.amp - q1) * kA; w2.g += (w2.amp - q2) * kA;
      if (sqOn) {
        // Stick-slip: a tone whose own edge sharpens as it grows, roughened by noise.
        const d1 = (w1.g - q1) * k, d2 = (w2.g - q2) * k, i1 = (w1.f * (1 + .5 * w1.jit)) / fs, i2 = (w2.f * (1 + .5 * w2.jit)) / fs; let p1 = w1.ph + 8, p2 = w2.ph + 8;
        for (let s = 0; s < n; s++) { p1 += i1; p2 += i2; const a = sinT(p1), b = sinT(p2); const a2 = a * a, b2 = b * b; B[s] = ((a * (1 + .35 * a2) + .32 * (a2 - .5)) * (q1 + d1 * s) + (b * (1 + .35 * b2) + .32 * (b2 - .5)) * (q2 + d2 * s)) * .16 * (1 + .35 * N2[s]); }
        w1.ph = p1 - Math.floor(p1); w2.ph = p2 - Math.floor(p2); this.sqF[c].lowAdd(B, o, n, 1);
      }
    }
    const L = this.wiL, R = this.wiR; this.grind += (nz.next() - this.grind) * .3; this.cheer += (nz.next() - this.cheer) * .004; L.fill(0, 0, n); R.fill(0, 0, n);
    if (g[16] + t[16] > 1e-5) {
      const w0 = g[16] * 1.5, wd = (t[16] * 1.5 - w0) * k, h0 = g[17] * .55, hd = (t[17] * .55 - h0) * k; nz.fill(N1, n); nz.fill(N2, n);
      for (let s = 0; s < n; s++) { const x = N1[s], y = N2[s]; B[s] = x * .8 + y * .2; C[s] = y * .8 + x * .2; }
      this.wLo[0].lowAdd(B, L, n, w0, wd); this.wLo[1].lowAdd(C, R, n, w0, wd); this.wHi[0].bandAdd(N1, L, n, h0, hd); this.wHi[1].bandAdd(N2, R, n, h0, hd);
    }
    const rl = this.roL, rr = this.roR; rl.fill(0, 0, n); rr.fill(0, 0, n);
    if (g[18] + t[18] > 1e-4) {
      const pr = (260 * t[18] + 40) / fs, ra = g[18], rd = (t[18] - ra) * k; nz.fill(N1, n); nz.fill(N2, n);
      for (let s = 0; s < n; s++) { B[s] = nz.uni() < pr ? 5 * N2[s] : 0; C[s] = nz.uni() < pr ? 5 * N1[s] : 0; }
      this.rainF[0].bandAdd(B, rl, n, ra, rd); this.rainF[1].bandAdd(C, rr, n, ra, rd); this.rainH[0].bandAdd(N1, rl, n, ra * .16, rd * .16); this.rainH[1].bandAdd(N2, rr, n, ra * .16, rd * .16);
    }
    const fl = this.fxL, fr = this.fxR, x0 = g[19], xd = (t[19] - x0) * k, c0 = g[20], cd = (t[20] - c0) * k; fl.fill(0, 0, n); fr.fill(0, 0, n);
    if (x0 + t[19] > 1e-4) { // metal on metal
      const am = .7 + 1.2 * Math.abs(this.grind); nz.fill(N1, n); for (let s = 0; s < n; s++) B[s] = N1[s] * (x0 + xd * s) * am; const [m1, m2, m3, m4] = this.scr; m1.bandAdd(B, fl, n, .8); m2.bandAdd(B, fl, n, .64); m3.bandAdd(B, fl, n, .4); m4.bandAdd(B, fl, n, .8); for (let s = 0; s < n; s++) fr[s] = fl[s] * .9;
    }
    if (c0 + t[20] > 1e-4) { // a murmur, not voices
      const pl = Math.min(1, 1 - this.crowdPan), pr = Math.min(1, 1 + this.crowdPan), ch = 1 + 3 * this.cheer; nz.fill(N1, n); for (let s = 0; s < n; s++) { B[s] = N1[s] * (c0 + cd * s) * ch; C[s] = 0; } this.crowd[0].bandAdd(B, C, n, 1); this.crowd[1].bandAdd(B, C, n, .7); for (let s = 0; s < n; s++) { fl[s] += C[s] * pl; fr[s] += C[s] * pr; }
    }
    g.set(t);
  }
}
/** One thump per kerb rib. */
function rib(u: number) { const c = .5 + .5 * sinT(u); const q = c * c; return q * q - .27; }

/** Opponent tyres: one noise band and one squeal tone, added to the opponent's mono signal. */
export class LiteTyre {
  private nz: Noise; private bp: Svf; private r0 = 0; private q0 = 0; private p = 0; private dt: number; private fs: number; private jit = 0; private f = 700; private buf: Float64Array;
  constructor(fs: number, block: number, seed: number) { this.fs = fs; this.dt = block / fs; this.nz = new Noise(seed + 21); this.bp = new Svf(fs, 900, .6); this.buf = new Float64Array(block); }
  add(o: Float64Array, n: number, speed: number, skid: number, surf: number, wet: number, squeal: number, gain: number) {
    const s = surf < 0 ? 0 : Math.min(9, surf | 0), v1 = clamp(speed / 60, 0, 1.6), k = pole(.03, this.dt), rT = (surf < 0 ? 0 : (ROLL[s] + SOFT[s] + GRAIN[s]) * .22 * Math.pow(v1, 1.4) * (1 + wet) + .18 * sstep(.6, 1.4, skid) * v1) * gain, qT = SQUEAL[s] * squeal * sstep(.9, 1.5, skid) * (1 - .8 * wet) * .16 * sstep(3, 12, speed) * gain;
    const r1 = this.r0 + (rT - this.r0) * k, q1 = this.q0 + (qT - this.q0) * k, dr = (r1 - this.r0) / n, dq = (q1 - this.q0) / n; if (r1 + q1 + this.r0 + this.q0 < 1e-6) return;
    this.nz.fill(this.buf, n); this.bp.set(ROLL_F[s] * (.8 + .5 * v1) * (1 + .8 * wet), .6); this.jit += (this.nz.next() - this.jit) * .06; this.f += (640 * SQUEAL_F[s] * (1 + .2 * clamp(skid - 1, 0, 1.5)) - this.f) * k; const inc = this.f * (1 + .4 * this.jit) / this.fs; let p = this.p;
    this.bp.bandAdd(this.buf, o, n, this.r0, dr); if (q1 + this.q0 > 1e-6) for (let i = 0; i < n; i++) { p += inc; const a = sinT(p); o[i] += (a + .3 * (a * a - .5)) * (this.q0 + dq * i) * (1 + .3 * this.buf[i]); }
    this.p = p - Math.floor(p); this.r0 = r1; this.q0 = q1;
  }
}
