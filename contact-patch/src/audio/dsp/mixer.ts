// The whole sound of one frame of the game, from numbers to samples. The worklet wraps this class; the tests run it as it is.
import { BLOCK, F, MIX_KEYS, OUT_FOCUS, OUT_NEAR, OUT_OPP, OUT_UI, SL, SLOTS, type CameraMix, type Shot, type ToMixer } from '../protocol.ts';
import type { VoiceSpec } from '../voice.ts';
import { Chassis, LiteTyre } from './chassis.ts';
import { EvCore, IceCore, LiteCore, makeEngineInput, Whine, type FullCore } from './engine.ts';
import { Shots } from './shots.ts';
import { clamp, Delay, pole, Svf } from './util.ts';

const C = 343;
/** Index of each camera mix value, the volume group it follows, and whether the car's own level applies. */
const M = Object.fromEntries(MIX_KEYS.map((k, i) => [k, i])) as Record<keyof CameraMix, number>;
const BUS = MIX_KEYS.map(k => (k === 'tyre' ? 2 : k === 'wind' || k === 'roof' || k === 'outside' ? 3 : 1));
const OWN = MIX_KEYS.map(k => k === 'exhaust' || k === 'intake' || k === 'cabin');
/** Sound travelling from a car to the listener: delay (which gives the Doppler shift), distance gain and air absorption. */
export class Flight {
  private line: Delay; private fs: number; private dt: number; private d = 10; private v = 0; private vT = 0; private s = 0; private sT = 0; private dT = 10; private age = 0; private g = 0; private gT = 0; private lp: Svf; private f = 8000; private fT = 8000; private readonly max: number;
  private tmp = new Float64Array(BLOCK);
  /** 0..1 fade used to hide jumps. */
  private mute = 0; private want = 1;
  constructor(fs: number, block: number) { this.fs = fs; this.dt = block / fs; this.max = 380; this.line = new Delay(Math.ceil((this.max / (C - 130)) * fs) + 8); this.lp = new Svf(fs, 8000, .6); }
  set(dist: number, rvel: number, svel: number, gain: number, lp: number) { this.sT = clamp(svel, -130, 130); this.dT = clamp(dist, .5, this.max - 5); this.vT = clamp(rvel, -130, 130); this.age = 0; this.gT = gain; this.fT = lp; }
  get silent() { return this.mute < 1e-3 && this.want === 0; }
  fade(on: boolean) { this.want = on ? 1 : 0; }
  /** Call only while silent. */
  jump() { this.d = this.dT; this.v = this.vT; this.s = this.sT; this.g = this.gT; this.f = this.fT; this.line.reset(); this.lp.reset(); this.mute = 0; }
  /** Keeps the line filled while nobody listens, so that switching over starts mid-sound. */
  feed(x: Float64Array, n: number) { for (let s = 0; s < n; s++) this.line.write(x[s]); this.d = this.dT; this.v = this.vT; this.s = this.sT; this.g = this.gT; this.f = this.fT; this.mute = this.want; }
  run(x: Float64Array, o: Float32Array, n: number) {
    const dt = this.dt; this.age += dt; const target = clamp(this.dT + this.vT * this.age, .5, this.max - 1);
    const far = Math.abs(target - this.d) > 25; const m0 = this.mute; this.mute = clamp(m0 + (this.want && !far ? 1 : -1) * dt / .012, 0, 1); if (far && this.mute === 0) { this.d = target; this.v = this.vT; this.s = this.sT; this.g = this.gT; this.f = this.fT; }
    // The sound left the car a moment ago, when it stood elsewhere: distance then = distance now - s * delay, so delay = d / (c + s).
    const c0 = C + this.s, kV = pole(.035, dt); this.v += (this.vT - this.v) * kV; this.s += (this.sT - this.s) * kV; const d0 = this.d; if (!far) this.d = clamp(d0 + this.v * dt + (target - d0) * pole(.25, dt), .5, this.max - 1);
    const g0 = this.g * m0; this.g += (this.gT - this.g) * pole(.05, dt); this.f += (this.fT - this.f) * pole(.06, dt); this.lp.set(this.f, .6);
    const g1 = this.g * this.mute, dg = (g1 - g0) / n, p0 = d0 / c0 * this.fs, dp = (this.d / (C + this.s) * this.fs - p0) / n, L = this.line, lp = this.lp;
    const t = this.tmp, b = L.buf, m = L.mask; let w = L.w;
    for (let s = 0; s < n; s++) { w = (w + 1) & m; b[w] = x[s]; const p = p0 + dp * (s + 1), i = p | 0, a = b[(w - i) & m]; t[s] = a + (b[(w - i - 1) & m] - a) * (p - i); }
    L.w = w; lp.lowBlock(t, t, n); for (let s = 0; s < n; s++) o[s] = t[s] * (g0 + dg * (s + 1));
  }
}

class Slot {
  car = -1; want = -1; readonly core: LiteCore; readonly tyre: LiteTyre; readonly flight: Flight; idle = true;
  constructor(fs: number, i: number) { this.core = new LiteCore(fs, BLOCK, 31 + i * 7); this.tyre = new LiteTyre(fs, BLOCK, 50 + i); this.flight = new Flight(fs, BLOCK); this.flight.fade(false); }
}

/** Four-line feedback delay network: the hard surfaces around the track. */
class Space {
  private b: Float32Array[]; private n: number[]; private z = [0, 0, 0, 0]; private w = 0; private mask: number;
  constructor(fs: number) { let m = 16; while (m < .0533 * fs + 2) m *= 2; this.mask = m - 1; this.n = [.0237, .0311, .0419, .0533].map(t => Math.round(t * fs)); this.b = this.n.map(() => new Float32Array(m)); }
  /** Adds its answer to the pair (P, Q). */
  block(P: Float64Array, Q: Float64Array, n: number, wet: number) {
    const [a, b, c, d] = this.b, [na, nb, nc, nd] = this.n, m = this.mask, g = .72; let [z0, z1, z2, z3] = this.z, w = this.w;
    for (let s = 0; s < n; s++) {
      z0 += (a[(w - na) & m] - z0) * .45; z1 += (b[(w - nb) & m] - z1) * .45; z2 += (c[(w - nc) & m] - z2) * .42; z3 += (d[(w - nd) & m] - z3) * .4;
      const x = (P[s] + Q[s]) * .5 + 1e-20, h = (z0 + z1 + z2 + z3) * .5; a[w] = x + (z0 - h) * g; b[w] = x + (z1 - h) * g; c[w] = x + (z2 - h) * g; d[w] = x + (z3 - h) * g; w = (w + 1) & m; P[s] += (z0 - z2) * wet; Q[s] += (z1 - z3) * wet;
    }
    const z = this.z; z[0] = z0; z[1] = z1; z[2] = z2; z[3] = z3; this.w = w;
  }
}

export class Mixer {
  readonly fs: number; private dt: number; private voices: VoiceSpec[] = []; private f = new Float32Array(F.SIZE); private shots: Shots;
  private ice: IceCore; private ev: EvCore; private core: FullCore; private whine: Whine; private chassis: Chassis; private input = makeEngineInput();
  private car = -1; private slots: Slot[] = []; private flight: Flight; private space: Space;
  private mute = 0; private play = 0; private since = 9; private fresh = false; private spatial = 0; private level = 0;
  private mix = new Float64Array(MIX_KEYS.length); private mix0 = new Float64Array(MIX_KEYS.length); private gain = new Float64Array(MIX_KEYS.length); private slope = new Float64Array(MIX_KEYS.length); private vol = new Float64Array(6); private vol0 = new Float64Array(6); private volT = new Float64Array([.8, .8, .8, .8, .8, .8]); private started = false;
  private exF: Svf[]; private tyF: Svf[]; private wiF: Svf[]; private ouF: Svf[]; private cab: Svf[]; private a: Float64Array; private b: Float64Array; private uL: Float64Array; private uR: Float64Array; private mono: Float64Array; private scratch: Float64Array[];
  /** Counters for tests: voices rendering in the last block. */
  active = 0;
  constructor(fs: number) {
    this.fs = fs; this.dt = BLOCK / fs; const v = () => new Float64Array(BLOCK), two = (f: number) => [new Svf(fs, f, .65), new Svf(fs, f, .65)];
    this.shots = new Shots(fs); this.ice = new IceCore(fs, BLOCK, 17); this.ev = new EvCore(fs, BLOCK, 17); this.core = this.ice; this.whine = new Whine(fs, BLOCK, 17); this.chassis = new Chassis(fs, BLOCK);
    for (let i = 0; i < SLOTS; i++) this.slots.push(new Slot(fs, i)); this.flight = new Flight(fs, BLOCK); this.space = new Space(fs);
    this.exF = two(9000); this.tyF = two(9000); this.wiF = two(9000); this.ouF = two(9000); this.cab = [new Svf(fs, 54, 2.2), new Svf(fs, 118, 3), new Svf(fs, 207, 3)]; this.a = v(); this.b = v(); this.uL = v(); this.uR = v(); this.mono = v(); this.scratch = [v(), v(), v(), v(), v()];
  }
  message(m: ToMixer) {
    if (m.t === 'frame') { if (m.f.length === F.SIZE) { const g = this.f; g.set(m.f); for (let i = 0; i < g.length; i++) if (!Number.isFinite(g[i])) g[i] = 0; /* one bad number would stay in the filters for good */ this.fresh = true; this.since = 0; for (let i = 0; i < 6; i++) this.volT[i] = m.f[F.VOL + i]; } if (m.shots) for (const s of m.shots) this.shots.play(s); }
    else if (m.t === 'cars') { this.voices = m.voices; this.car = -1; for (const s of this.slots) s.car = -1; this.mute = 0; }
    else if (m.t === 'shot') this.shots.play(m.shot);
    else if (m.t === 'vol') this.volT.set(m.v);
    else { this.f[F.PLAY] = 0; }
  }
  private take(blocks: number, jump: boolean) {
    const f = this.f, i = this.input; i.rpm = f[F.RPM]; i.throttle = clamp(f[F.THR], 0, 1); i.boost = f[F.BOOST]; i.limiter = f[F.LIM]; i.gear = f[F.GEAR]; i.speed = f[F.SPEED]; i.pit = f[F.PIT]; i.damage = f[F.DAMAGE];
    this.core.set(i, blocks, jump); this.whine.set(i, blocks, jump); this.chassis.set(f, 0, blocks, jump); this.flight.set(f[F.DIST], f[F.RVEL], f[F.SVEL], f[F.FGAIN], airLp(f[F.DIST]) * (.45 + .55 * f[F.REAR]));
  }
  /** Renders one block of BLOCK samples into outs[output][channel]. Missing channels are skipped. */
  render(outs: Float32Array[][]) {
    const n = BLOCK, f = this.f, dt = this.dt; this.since += dt; for (const o of outs) for (const c of o) c.fill(0);
    const playing = f[F.PLAY] > .5 && this.since < .4, p0 = this.play; this.play = clamp(p0 + (playing ? dt / .05 : -dt / .07), 0, 1);
    this.vol0.set(this.vol); for (let i = 0; i < 6; i++) this.vol[i] = this.started ? this.vol[i] + (this.volT[i] - this.vol[i]) * pole(.03, dt) : this.volT[i]; this.started = true;
    const master0 = this.vol0[0] * p0, master1 = this.vol[0] * this.play, L = this.a, R = this.b, uL = this.uL, uR = this.uR; L.fill(0); R.fill(0); uL.fill(0); uR.fill(0); this.active = 0;
    this.shots.add(n, L, R, uL, uR);
    const near = outs[OUT_NEAR], world = p0 > 0 || this.play > 0;
    if (world) this.world(outs, near, L, R, master0, master1);
    const ui = outs[OUT_UI]; if (ui?.length) { const g0 = this.vol0[0] * this.vol0[5], dg = (this.vol[0] * this.vol[5] - g0) / n; for (let s = 0; s < n; s++) { const g = g0 + dg * s; ui[0][s] = uL[s] * g; if (ui[1]) ui[1][s] = uR[s] * g; } }
    this.fresh = false;
  }
  private world(outs: Float32Array[][], near: Float32Array[], fxL: Float64Array, fxR: Float64Array, m0: number, m1: number) {
    const n = BLOCK, k = 1 / n, f = this.f, dt = this.dt, V = this.vol, V0 = this.vol0, blocks = Math.round(clamp((f[F.DT] || 1 / 60) * 1.15 / dt, 1, 60));
    // ── the followed car. Changing car, or coming back after a pause, happens behind a 12 ms fade.
    const want = f[F.CAR] | 0, spec = this.voices[want], quiet = m0 === 0; let swap = want !== this.car || !spec; if (swap && (this.mute === 0 || quiet)) {
      this.car = spec ? want : -1; if (spec) { this.core = spec.kind === 'electric' ? this.ev : this.ice; this.core.configure(spec); this.whine.configure(spec); this.take(1, true); this.flight.fade(true); this.flight.jump(); this.mix.fill(-1); swap = false; this.level = spec.level; this.mute = 0; }
    } else if (this.fresh && !swap) this.take(blocks, quiet);
    const c0 = this.mute; this.mute = clamp(c0 + (swap ? -1 : 1) * dt / .012, 0, 1);
    const v = this.voices[this.car];
    if (v) {
      const mix = this.mix, mix0 = this.mix0, first = mix[0] < 0, kM = first ? 1 : pole(.05, dt); if (!first) mix0.set(mix); for (let i = 0; i < mix.length; i++) mix[i] += (f[F.MIX + i] - mix[i]) * kM; if (first) mix0.set(mix);
      const sp0 = this.spatial; this.spatial += (f[F.SPATIAL] - sp0) * (first ? 1 : pole(.04, dt)); 
      const { core, whine, chassis: ch } = this; core.render(n); whine.render(n); ch.render(n, f, v); this.active++;
      const [e0, e1] = this.exF, [t0, t1] = this.tyF, [w0, w1] = this.wiF, [o0, o1] = this.ouF, [b0, b1, b2] = this.cab;
      e0.set(mix[M.exhaustLp], .65); e1.set(mix[M.exhaustLp], .65); t0.set(mix[M.tyreLp], .65); t1.set(mix[M.tyreLp], .65); w0.set(mix[M.windLp], .65); w1.set(mix[M.windLp], .65); o0.set(mix[M.outsideLp], .65); o1.set(mix[M.outsideLp], .65);
      const lv = this.level, near0 = c0 * (1 - sp0) * m0, near1 = this.mute * (1 - this.spatial) * m1, G = this.gain, D = this.slope;
      for (let i = 0; i < mix.length; i++) {
        const bus = BUS[i], own = OWN[i] ? lv : 1, a = mix0[i] * V0[bus] * own * (i === M.outside ? m0 : i === M.roof ? c0 * m0 : near0), b = mix[i] * V[bus] * own * (i === M.outside ? m1 : i === M.roof ? this.mute * m1 : near1); G[i] = a; D[i] = (b - a) * k;
      }
      const gE = G[M.exhaust], dE = D[M.exhaust], gI = G[M.intake], dI = D[M.intake], gG = G[M.gear], dG = D[M.gear], gC = G[M.cabin], dC = D[M.cabin], gT = G[M.tyre], dT = D[M.tyre], gW = G[M.wind], dW = D[M.wind], gR = G[M.roof], dR = D[M.roof], gO = G[M.outside], dO = D[M.outside], width = mix[M.width], wet = mix[M.space], sp = this.space;
      const mono = this.mono, eng = V[1] * lv, ty = V[2], L = near[0], R = near[1] ?? near[0], stereo = near.length > 1;
      const [P, Q, U, W, Z] = this.scratch, xl = core.exL, xr = core.exR, inn = core.inn, wh = whine.out; P.fill(0); Q.fill(0); U.fill(0);
      for (let s = 0; s < n; s++) { const m = (xl[s] + xr[s]) * .5, d = (xl[s] - xr[s]) * .5 * width, i = inn[s], g = wh[s]; W[s] = m + d; Z[s] = m - d; mono[s] = (m + .3 * i) * eng + g * .5 * V[1] + (ch.tyL[s] + ch.tyR[s]) * .35 * ty; U[s] = i * (gI + dI * s) + g * (gG + dG * s); }
      e0.lowAdd(W, P, n, gE, dE); e1.lowAdd(Z, Q, n, gE, dE);
      if (gC + gC + dC * n > 1e-5) { for (let s = 0; s < n; s++) W[s] = (W[s] + Z[s]) * .5 + .4 * inn[s]; b0.bandAdd(W, U, n, gC * 1.5, dC * 1.5); b1.bandAdd(W, U, n, gC, dC); b2.bandAdd(W, U, n, gC * .8, dC * .8); }
      t0.lowAdd(ch.tyL, P, n, gT, dT); t1.lowAdd(ch.tyR, Q, n, gT, dT); for (let s = 0; s < n; s++) { W[s] = fxL[s] + ch.fxL[s]; Z[s] = fxR[s] + ch.fxR[s]; } o0.lowAdd(W, P, n, gO, dO); o1.lowAdd(Z, Q, n, gO, dO);
      for (let s = 0; s < n; s++) { P[s] += U[s]; Q[s] += U[s]; } sp.block(P, Q, n, wet);
      w0.lowAdd(ch.wiL, P, n, gW, dW); w1.lowAdd(ch.wiR, Q, n, gW, dW);
      for (let s = 0; s < n; s++) { const rG = gR + dR * s, l = P[s] + ch.roL[s] * rG, r = Q[s] + ch.roR[s] * rG; if (stereo) { L[s] += l; R[s] += r; } else L[s] += (l + r) * .5; }
      const o = outs[OUT_FOCUS]?.[0];
      if (o && (sp0 > 1e-4 || this.spatial > 1e-4)) { this.flight.run(mono, o, n); const a = sp0 * c0 * m0, d = (this.spatial * this.mute * m1 - a) * k; for (let s = 0; s < n; s++) o[s] *= a + d * s; } else this.flight.feed(mono, n);
    } else { const oG = V[3] * m1, L = near[0], R = near[1] ?? near[0]; for (let s = 0; s < n; s++) { L[s] += fxL[s] * oG; if (near[1]) R[s] += fxR[s] * oG; } }
    // ── opponents
    for (let i = 0; i < SLOTS; i++) {
      const S = this.slots[i], q = F.SLOTS + i * F.SSTRIDE, id = f[q + SL.CAR] | 0, vs = id >= 0 ? this.voices[id] : undefined, out = outs[OUT_OPP + i]?.[0];
      if (S.car !== id) { S.flight.fade(false); if (S.car < 0 || S.flight.silent || quiet) { S.car = vs ? id : -1; if (vs) { S.core.configure(vs); this.feed(S, q, 1, true); S.flight.fade(true); S.flight.jump(); } } }
      else if (this.fresh && vs) this.feed(S, q, blocks, quiet);
      const cv = this.voices[S.car]; if (!cv || !out) continue; this.active++;
      S.core.render(n); const x = S.core.out, g0 = cv.liteLevel; for (let s = 0; s < n; s++) x[s] *= g0;
      S.tyre.add(x, n, Math.abs(f[q + SL.SPEED]), f[q + SL.SKID], f[q + SL.SURF], f[q + SL.WET], cv.squeal, 1);
      S.flight.run(x, out, n); const a = V0[4] * m0, d = (V[4] * m1 - a) * k; for (let s = 0; s < n; s++) out[s] *= a + d * s;
    }
  }
  private feed(S: Slot, q: number, blocks: number, jump: boolean) {
    const f = this.f, d = f[q + SL.DIST]; S.core.set(f[q + SL.RPM], clamp(f[q + SL.THR], 0, 1), f[q + SL.BOOST], f[q + SL.LIM], blocks, jump); S.flight.set(d, f[q + SL.RVEL], f[q + SL.SVEL], f[q + SL.GAIN], airLp(d) * (.45 + .55 * f[q + SL.REAR]));
  }
}
/** Air and ground take the treble out with distance: about 16 kHz beside the car, 5 kHz at 150 m, 2 kHz at 350 m. */
export const airLp = (d: number) => 900 + 15500 * Math.exp(-d / 130);
