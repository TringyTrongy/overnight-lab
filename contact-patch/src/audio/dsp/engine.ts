// The powertrain, sample by sample. Every combustion is a pressure pulse placed on the crank angle; the pulses run through
// a header and a tailpipe (delay lines with reflecting ends), saturate, and radiate. Nothing is looped or sampled.
import { type VoiceSpec } from '../voice.ts';
import { clamp, DcBlock, Delay, EXPN, EXPT, Noise, pole, Ramp, sinT, SoftClip, sstep, Svf } from './util.ts';

export interface EngineInput { rpm: number; throttle: number; boost: number; limiter: number; gear: number; /** m/s */ speed: number; /** 0..1, pit limiter stutter */ pit: number; damage: number }
export const makeEngineInput = (): EngineInput => ({ rpm: 0, throttle: 0, boost: 0, limiter: 0, gear: 0, speed: 0, pit: 0, damage: 0 });

/** What happens on the crank: decides how strong each combustion is (load, limiter cuts, pit stutter, crackle). Shared by both voices. */
class Firing {
  cyc = 0; next = 0;
  readonly amp = new Float64Array(16); readonly late = new Float64Array(16); readonly pop = new Float64Array(16);
  /** Seconds since the throttle closed. */
  lift = 9; private cutPh = 0; private pitCount = 0; private wasCut = false; popEnv = 0;
  readonly rnd: Noise;
  constructor(seed: number) { this.rnd = new Noise(seed); }
  /** Called when cylinder event `i` fires. */
  fire(v: VoiceSpec, i: number, load: number, rpmN: number, lim: boolean, pit: number, damage: number, variation: number) {
    const r = this.rnd, over = 1 - load, gap = 120 / Math.max(300, rpmN * v.limiter) / v.cyl; // s between combustions: pops are counted per second, or a ten would hiss instead of crackle
    let a = v.amp[i] * (.36 + .64 * load) * (1 + variation * (.05 + .16 * over * (1 - rpmN)) * r.next());
    let pop = 0;
    const cut = lim && this.cutPh < .5;
    if (cut) { a = .05; if (v.crackle > 0 && r.uni() < 45 * v.crackle * gap) pop = 1.1; }
    else if (this.wasCut) pop = .35 + .5 * v.crackle;                         // unburnt fuel lights when the spark returns
    this.wasCut = cut;
    if (pit > .5) { this.pitCount = (this.pitCount + 1) % 7; if (this.pitCount >= 4) a *= .12; else a *= 1.15; }
    if (damage > .35 && r.uni() < (damage - .35) * .25) a *= .15;             // misfire
    if (load < .12 && rpmN > .42 && this.lift < 2.2 && r.uni() < 95 * v.crackle * gap * Math.exp(-this.lift / .7) * (rpmN - .3)) pop = Math.max(pop, 1.1 + 1.3 * r.uni());
    this.amp[i] = a + pop; this.pop[i] = pop; this.late[i] = variation * (.0006 + .0016 * over) * r.uni();
    if (pop > this.popEnv) this.popEnv = pop;
  }
  block(v: VoiceSpec, load: number, dt: number) {
    this.lift = load > .25 ? 0 : this.lift + dt;
    this.cutPh += v.limiterHz * dt; if (this.cutPh >= 1) this.cutPh -= 1;
  }
  reset() { this.amp.fill(0); this.pop.fill(0); this.popEnv = 0; this.lift = 9; }
}

/**
 * Full-detail combustion engine: two exhaust banks, intake and valve gear. Writes exL, exR, inn.
 * Runs at the output rate: the pulses are band-limited by their rise time and the clipper is antiderivative anti-aliased,
 * which measured better than needed (tests/audio-engine), so oversampling would only cost time.
 */
export class IceCore {
  readonly exL: Float64Array; readonly exR: Float64Array; readonly inn: Float64Array;
  readonly fire: Firing;
  /** 1 = natural variation from cycle to cycle, 0 = none (used to measure aliasing). Also scales gas noise. */
  variation = 1;
  private v!: VoiceSpec; private readonly fs: number;
  private rpm: Ramp; private load: Ramp; private lim = 0; private pit = 0; private damage = 0;
  private hd = [new Delay(1024), new Delay(1024)]; private pd = [new Delay(2048), new Delay(2048)]; private idl = new Delay(1024);
  private z = new Float64Array(12);
  private dc: DcBlock[]; private muf: Svf[]; private form: Svf[][] = [[], []]; private low: Svf[]; private inBp: Svf; private mechBp: Svf; private gasLp: Svf[];
  private nz: Noise; private blockDt: number; private r: Float64Array[]; private n1: Float64Array; private n2: Float64Array; private g1: Float64Array; private g2: Float64Array; private me: Float64Array;
  constructor(fs: number, block: number, seed: number) {
    this.fs = fs; this.blockDt = block / fs; this.fire = new Firing(seed); this.nz = new Noise(seed + 77); const a = () => new Float64Array(block);
    this.exL = a(); this.exR = a(); this.inn = a(); this.r = [a(), a()]; this.n1 = a(); this.n2 = a(); this.g1 = a(); this.g2 = a(); this.me = a();
    this.rpm = new Ramp(this.blockDt, .008); this.load = new Ramp(this.blockDt, .010);
    const two = (f: number, q: number) => [new Svf(fs, f, q), new Svf(fs, f, q)];
    this.dc = [new DcBlock(fs), new DcBlock(fs), new DcBlock(fs)]; this.muf = two(5000, .6); this.low = two(90, .7); this.gasLp = two(4500, .6);
    this.inBp = new Svf(fs, 400, 1.1); this.mechBp = new Svf(fs, 3600, .9);
  }
  configure(v: VoiceSpec) {
    this.v = v; this.form = [0, 1].map(() => v.formants.map(f => new Svf(this.fs, f.f, f.q)));
    this.inBp.set(v.intake.f, 1.1); this.reset();
  }
  reset() {
    this.fire.reset(); for (const d of [...this.hd, ...this.pd, this.idl]) d.reset(); for (const d of [...this.dc, ...this.muf, ...this.low, ...this.gasLp, this.inBp, this.mechBp]) d.reset(); this.z.fill(0);
  }
  set(i: EngineInput, blocks: number, jump: boolean) {
    const rpm = clamp(i.rpm, 0, this.v.limiter * 1.15);
    if (jump) { this.rpm.jump(rpm); this.load.jump(i.throttle); } else { this.rpm.to(rpm, blocks); this.load.to(i.throttle, blocks); }
    this.lim = i.limiter; this.pit = i.pit; this.damage = i.damage;
  }
  render(n: number) {
    const v = this.v, fs = this.fs, F = this.fire, cyl = v.cyl, at = v.at, lag = v.lag, bank = v.bank, amp = F.amp, late = F.late, z = this.z, vary = this.variation;
    this.rpm.tick(); this.load.tick(); F.block(v, this.load.v, this.blockDt);
    const r0 = this.rpm.v0, rs = (this.rpm.v - r0) / n, load = this.load.v, rpm = this.rpm.v, rN = clamp(rpm / v.limiter, 0, 1.1), lim = this.lim > .5;
    // Pulse shape in fractions of a 720 degree cycle. The rise never gets shorter than 0.1 ms, which bounds the bandwidth.
    const cps = Math.max(rpm, 60) / 120, rise = Math.max((v.rise * (2.3 - 1.3 * load)) / 720, 1e-4 * cps), fall = (v.fall * (1.6 - .6 * load)) / 720;
    const iRise = 1 / rise, kFall = EXPN / 8 / fall, len = Math.min(rise + 7.99 * fall, .98);
    const run = sstep(v.idle * .25, v.idle * .7, rpm), press = run * (.30 + .70 * rN);
    const gas = v.gas * (.10 + .90 * load) * (.25 + .75 * rN) * vary, drive = .35 + v.drive * (.25 + .75 * load) * (.4 + .6 * rN), iDrive = 1 / Math.pow(drive, .55);
    const inLev = v.intake.level * run * (.06 + .94 * Math.pow(load, 1.2)) * (.35 + .65 * rN), mechLev = v.mech * run * (.15 + .85 * rN * rN) * .10 * vary, half = .5 / cyl;
    const n1 = this.n1, n2 = this.n2, g1 = this.g1, g2 = this.g2, me = this.me, R0 = this.r[0], R1 = this.r[1], inn = this.inn; this.nz.fill(n1, n); this.nz.fill(n2, n); this.gasLp[0].lowBlock(n1, g1, n); this.gasLp[1].lowBlock(n2, g2, n);
    // Delay lines: integer taps at a fixed car geometry, read and written through locals.
    const hb0 = this.hd[0].buf, hb1 = this.hd[1].buf, hm = this.hd[0].mask, pb0 = this.pd[0].buf, pb1 = this.pd[1].buf, pm = this.pd[0].mask, ib = this.idl.buf, im = this.idl.mask;
    const hT = Math.round(v.headerRT * fs), pT = Math.round(v.pipeRT * fs), pT1 = Math.round(v.pipeRT * 1.03 * fs), iT = Math.round(v.intake.rt * fs); let w = this.hd[0].w;
    const hR = v.headerR, pR = v.pipeR, kH = .72, kP = pole(1 / (2 * Math.PI * 1500), 1 / fs), kI = .5, cross = v.cross, inc0 = r0 / 120 / fs, incS = rs / 120 / fs, popK = Math.exp(-1 / (.006 * fs));
    let h0 = z[0], h1 = z[1], p0 = z[2], p1 = z[3], ilp = z[4], x0_ = z[5], F0 = z[6], x1_ = z[7], F1 = z[8], cyc = F.cyc, nx = F.next, popEnv = F.popEnv;
    for (let s = 0; s < n; s++) {
      cyc += inc0 + incS * s; if (cyc >= 1) { cyc -= 1; nx = 0; }
      while (nx < cyl && cyc >= at[nx]) { F.fire(v, nx, load, rN, lim, this.pit, this.damage, vary); if (F.popEnv > popEnv) popEnv = F.popEnv; F.popEnv = 0; nx++; }
      let b0 = 0, b1 = 0, suck = 0;
      for (let i = 0; i < cyl; i++) {
        let ph = cyc - at[i]; if (ph < 0) ph += 1;
        const q = ph - half; if (q > 0 && q < .3) { const u = q * 3.3333333, y = u * (1 - u) * 4; suck += y * y; }   // intake stroke of a neighbour in the firing order
        ph -= lag[i] * cps + late[i];
        if (ph <= 0 || ph >= len) continue;
        let y: number;
        if (ph < rise) { const u = ph * iRise; y = u * u * (3 - 2 * u); }
        else { const x = (ph - rise) * kFall; if (x >= EXPN) continue; const j = x | 0; y = EXPT[j] + (EXPT[j + 1] - EXPT[j]) * (x - j); }
        if (bank[i]) b1 += y * amp[i]; else b0 += y * amp[i];
      }
      popEnv *= popK; const pe = popEnv * .5 * vary, wn = w + 1;
      // Header: closed at the valves, open at the collector.
      h0 += (hb0[(wn - hT) & hm] - h0) * kH; h1 += (hb1[(wn - hT) & hm] - h1) * kH;
      const a0 = (b0 + cross * b1) * press + g1[s] * (gas * (.12 + b0 + .3 * b1) + pe) - hR * h0, a1 = (b1 + cross * b0) * press + g2[s] * (gas * (.12 + b1 + .3 * b0) + pe) - hR * h1;
      hb0[wn & hm] = a0; hb1[wn & hm] = a1;
      // Steepening in the hot gas: a soft clipper through its antiderivative (see SoftClip), written out here for speed.
      let x = a0 * drive, m = x < 0 ? -x : x, A = m <= 1 ? x * x * (.5 - x * x / 12) : m * .6666666667 - .25, d = x - x0_, s0: number, s1: number;
      if (d > 1e-5 || d < -1e-5) s0 = (A - F0) / d; else { m = x > 1 ? 1 : x < -1 ? -1 : x; s0 = m - m * m * m / 3; } x0_ = x; F0 = A;
      x = a1 * drive; m = x < 0 ? -x : x; A = m <= 1 ? x * x * (.5 - x * x / 12) : m * .6666666667 - .25; d = x - x1_;
      if (d > 1e-5 || d < -1e-5) s1 = (A - F1) / d; else { m = x > 1 ? 1 : x < -1 ? -1 : x; s1 = m - m * m * m / 3; } x1_ = x; F1 = A;
      // Tailpipe: what does not reflect at the open end is what you hear.
      const w0 = s0 * iDrive + .45 * pb0[(wn - pT) & pm], w1 = s1 * iDrive + .45 * pb1[(wn - pT1) & pm]; p0 += (w0 - p0) * kP; p1 += (w1 - p1) * kP; pb0[wn & pm] = -pR * p0; pb1[wn & pm] = -pR * p1;
      R0[s] = w0 - pR * p0; R1[s] = w1 - pR * p1;
      // Intake: suction pulses and rushing air in a short tube. Valve gear: noise gated by the pulses.
      ilp += (ib[(wn - iT) & im] - ilp) * kI; const it = suck * (.8 + .5 * n1[s] * vary) * inLev - .5 * ilp; ib[wn & im] = it; inn[s] = it;
      const e = b0 + b1; me[s] = n2[s] * mechLev * (.3 + (e > 1.5 ? 1.5 : e)); w = wn;
    }
    z[0] = h0; z[1] = h1; z[2] = p0; z[3] = p1; z[4] = ilp; z[5] = x0_; z[6] = F0; z[7] = x1_; z[8] = F1; F.cyc = cyc; F.next = nx; F.popEnv = popEnv; this.hd[0].w = w & 0xffff;
    const mf = v.mufLo + (v.mufHi - v.mufLo) * load * (.35 + .65 * rN), edge = v.edge * (.35 + .65 * load), kE = pole(1 / (2 * Math.PI * 1300), 1 / fs);
    for (let c = 0; c < 2; c++) {
      const r = this.r[c], o = c ? this.exR : this.exL; let e = z[9 + c]; for (let s = 0; s < n; s++) { const x = r[s]; e += (x - e) * kE; r[s] = x + edge * (x - e); } z[9 + c] = e; // the open end throws the treble out best
      this.low[c].lowAdd(r, r, n, v.bass); this.muf[c].set(mf, .6); this.muf[c].lowBlock(r, o, n);
      const fm = this.form[c]; for (let k = 0; k < fm.length; k++) fm[k].bandAdd(r, o, n, v.formants[k].g); this.dc[c].block(o, n);
    }
    const o = this.g1; this.inBp.bandBlock(inn, o, n); for (let s = 0; s < n; s++) inn[s] = o[s] * 1.6 + inn[s] * .35; this.mechBp.bandAdd(me, inn, n, 1); this.dc[2].block(inn, n);
  }
}

/** Fades partials out before they could fold back. */
const guard = (f: number, fs: number) => 1 - sstep(fs * .34, fs * .43, f);

/** Electric drive: magnetic orders of the motor, the reduction gear, and the inverter's switching tone with its sidebands. */
export class EvCore {
  readonly exL: Float64Array; readonly exR: Float64Array; readonly inn: Float64Array;
  private v!: VoiceSpec; private fs: number; private blockDt: number; private rpm: Ramp; private load: Ramp; private amp: Ramp;
  private ph = new Float64Array(10); private g0 = new Float64Array(10); private nz: Noise; private bp: Svf; private last = 0; private decel = 0; private wob = 0;
  constructor(fs: number, block: number, seed: number) {
    this.fs = fs; this.blockDt = block / fs; this.exL = new Float64Array(block); this.exR = new Float64Array(block); this.inn = new Float64Array(block);
    this.rpm = new Ramp(this.blockDt, .010); this.load = new Ramp(this.blockDt, .020); this.amp = new Ramp(this.blockDt, .02); this.nz = new Noise(seed + 5); this.bp = new Svf(fs, 1800, .7);
  }
  configure(v: VoiceSpec) { this.v = v; this.g0.fill(0); this.bp.reset(); }
  set(i: EngineInput, blocks: number, jump: boolean) {
    const rpm = clamp(Math.abs(i.rpm), 0, this.v.limiter * 1.1);
    if (jump) { this.rpm.jump(rpm); this.load.jump(i.throttle); this.last = rpm; } else { this.rpm.to(rpm, blocks); this.load.to(i.throttle, blocks); }
  }
  render(n: number) {
    const v = this.v, e = v.ev!, fs = this.fs, ph = this.ph; this.rpm.tick(); this.load.tick();
    const r0 = this.rpm.v0, r1 = this.rpm.v, load = this.load.v, rN = clamp(r1 / v.limiter, 0, 1.1), f = r1 / 60, race = v.race ? 1 : 0;
    // Energy recovery is audible too: torque without throttle while the motor slows.
    this.decel += ((this.last - r1 > .2 && load < .1 ? 1 : 0) - this.decel) * pole(.12, this.blockDt); this.last = r1;
    const tq = Math.max(load, .55 * this.decel), run = sstep(20, 400, r1), lev = run * (.10 + .90 * tq) * (.35 + .65 * Math.sqrt(rN));
    const orders = [2 * e.pairs, 6 * e.pairs, 12 * e.pairs, e.gearOrder, e.gearOrder * 2, e.gearOrder * .4130 * 3], gains = [.55, .34 * (.4 + .6 * tq), .20 * tq, .34 + .2 * race, .12, .16];
    // The carrier steps down while pulling away, like a real modulator changing pattern.
    const car = e.carrier * (.62 + .38 * sstep(.05, .30, rN)), side = 2 * f * e.pairs, inv = .055 * run * (.25 + .75 * tq);
    const fr = [car, car + side, Math.max(car - side, 200)];
    this.wob += (this.nz.next() - this.wob) * .02;
    const out = this.exL, or = this.exR, inn = this.inn, k = 1 / n; out.fill(0); or.fill(0);
    for (let o = 0; o < 9; o++) {
      const tone = o < 6, f1 = tone ? (r1 / 60) * orders[o] : fr[o - 6], f0 = tone ? (r0 / 60) * orders[o] : f1, g1 = (tone ? gains[o] * lev : inv * (o === 6 ? 1 : .6)) * guard(f1, fs) * (1 + .5 * this.wob), a0 = this.g0[o];
      this.g0[o] = g1; let p = ph[o]; const d0 = f0 / fs, ds = (f1 - f0) / fs * k, da = (g1 - a0) * k, pan = ((o * 5) % 9) / 9 - .44;
      for (let s = 0; s < n; s++) { p += d0 + ds * s; const y = sinT(p) * (a0 + da * s); out[s] += y * (1 - pan * .5); or[s] += y * (1 + pan * .5); }
      ph[o] = p - Math.floor(p);
    }
    this.bp.set(900 + 2600 * rN, .7); const na0 = this.amp.v; this.amp.jump(.10 * lev * rN); const da = (this.amp.v - na0) * k;
    for (let s = 0; s < n; s++) { const w = this.bp.band(this.nz.next()) * (na0 + da * s); out[s] += w; or[s] += w; inn[s] = (out[s] + or[s]) * .35; }
  }
}

/** Turbo, wastegate and gear whine: tones that belong to the car but not to the exhaust. Mono, at the output rate. */
export class Whine {
  readonly out: Float64Array; private v!: VoiceSpec; private fs: number; private dt: number; private nz: Noise;
  private spool = 0; private dump = 0; private held = 0; private flut = 0; private pT = 0; private pG = 0; private pF = 0; private aT = 0; private aG = 0; private aF = 0; private aN = 0; private aD = 0;
  private rpm: Ramp; private load = 0; private speed: Ramp; private boost = 0; private thr = 0; private gear = 1; private mix = 1; private bp: Svf; private air: Svf; private rN = 0;
  constructor(fs: number, block: number, seed: number) {
    this.fs = fs; this.dt = block / fs; this.out = new Float64Array(block); this.nz = new Noise(seed + 11); this.rpm = new Ramp(this.dt, .008); this.speed = new Ramp(this.dt, .02); this.bp = new Svf(fs, 3200, 1.2); this.air = new Svf(fs, 6000, 1);
  }
  configure(v: VoiceSpec) { this.v = v; this.spool = this.dump = this.held = this.aT = this.aG = this.aF = this.aN = this.aD = 0; this.bp.reset(); this.air.reset(); }
  set(i: EngineInput, blocks: number, jump: boolean) { if (jump) { this.rpm.jump(i.rpm); this.speed.jump(Math.abs(i.speed)); } else { this.rpm.to(i.rpm, blocks); this.speed.to(Math.abs(i.speed), blocks); } this.boost = i.boost; this.thr = i.throttle; this.gear = i.gear; }
  render(n: number) {
    const v = this.v, out = this.out, fs = this.fs, nz = this.nz, k = 1 / n; this.rpm.tick(); this.speed.tick(); const rN = clamp(this.rpm.v / v.limiter, 0, 1.1);
    this.load += (this.thr - this.load) * pole(.03, this.dt);
    let tT = 0, tN = 0, fT = 0, tD = 0;
    if (v.turbo) {
      const want = clamp(this.boost, 0, 1.2) * (.45 + .55 * rN); this.spool += (want - this.spool) * pole(want > this.spool ? .10 : .32, this.dt);
      if (this.held > .3 && this.thr < .2 && this.dump < .05) { this.dump = this.held; this.held = 0; }          // dump valve opens on lift
      this.held = this.thr > .5 ? Math.max(this.held * .995, this.spool) : this.held * .97;
      this.dump *= Math.exp(-this.dt / .16); this.flut += this.dt * (24 + 14 * this.dump); 
      fT = v.turbo.f * (.28 + .72 * this.spool); tT = v.turbo.level * .13 * this.spool * this.spool * guard(fT, fs); tN = v.turbo.level * .16 * this.spool * this.spool; tD = v.turbo.valve * .5 * this.dump * (.55 + .45 * sinT(this.flut));
      this.air.set(fT * .8 + 400, 1.4); this.bp.set(1500 + 2800 * this.dump, 1.1);
    }
    const g = this.gear, idx = g > 0 ? Math.min(g, v.gear.teeth.length) - 1 : 0, rev = g < 0, ev = v.kind === 'electric';
    const f0 = (this.rpm.v0 / 60) * v.gear.teeth[idx], f1 = (this.rpm.v / 60) * v.gear.teeth[idx], shaft = this.speed.v / (2 * Math.PI * v.wheelRadius), fF = shaft * v.gear.finalTeeth * 3.2;
    const lev = (rev ? Math.max(v.gear.level, .22) : v.gear.level) * sstep(.5, 6, this.speed.v), tG = ev || g === 0 ? 0 : lev * .16 * (.35 + .65 * this.load) * (.3 + .7 * rN) * guard(f1 * 2, fs), tF = lev * .09 * (.45 + .55 * Math.abs(this.load - .3)) * sstep(4, 50, this.speed.v) * guard(fF, fs);
    let { pT, pG, pF } = this; const { aT, aG, aF, aN, aD } = this, dT = (tT - aT) * k, dG = (tG - aG) * k, dF = (tF - aF) * k, dN = (tN - aN) * k, dD = (tD - aD) * k, iT = fT / fs, iF = fF / fs, g0 = f0 / fs, gs = (f1 - f0) / fs * k;
    if (aT + tT + aG + tG + aF + tF + aD + tD < 1e-6) { out.fill(0, 0, n); this.aT = tT; this.aG = tG; this.aF = tF; this.aN = tN; this.aD = tD; return; }
    for (let s = 0; s < n; s++) {
      let y = 0;
      if (v.turbo) { pT += iT; const w = nz.next(); y = sinT(pT) * (aT + dT * s) + this.air.band(w) * (aN + dN * s) + this.bp.band(w) * (aD + dD * s); }
      pG += g0 + gs * s; pF += iF; const m = sinT(pG); y += m * (1 + .35 * sinT(pG * .5 + .2)) * (aG + dG * s) + .4 * sinT(pG * 2) * (aG + dG * s) + sinT(pF) * (aF + dF * s);
      out[s] = y;
    }
    this.pT = pT % 1; this.pG = pG % 2; this.pF = pF % 1; this.aT = tT; this.aG = tG; this.aF = tF; this.aN = tN; this.aD = tD;
  }
}

/** Opponent's engine: the same firing model with one bank and one pipe. About a fifth of the cost. */
export class LiteCore {
  readonly out: Float64Array; readonly fire: Firing; variation = 1;
  private v!: VoiceSpec; private fs: number; private dt: number; private rpm: Ramp; private load: Ramp; private lim = 0; private boost = 0;
  private pipe = new Delay(1024); private plp = 0; private clip = new SoftClip(); private dc: DcBlock; private muf: Svf; private f1: Svf; private low: Svf; private nz: Noise; private pT = 0; private aT = 0; private ph = [0, 0, 0, 0]; private ga = [0, 0, 0, 0]; private nlp = 0; private el = 0; private tmp: Float64Array; private nbuf: Float64Array;
  constructor(fs: number, block: number, seed: number) {
    this.fs = fs; this.dt = block / fs; this.out = new Float64Array(block); this.fire = new Firing(seed); this.nz = new Noise(seed + 3); this.rpm = new Ramp(this.dt, .008); this.load = new Ramp(this.dt, .015);
    this.dc = new DcBlock(fs, 25); this.muf = new Svf(fs, 4000, .6); this.f1 = new Svf(fs, 500, 1.5); this.low = new Svf(fs, 90, .7); this.tmp = new Float64Array(block); this.nbuf = new Float64Array(block);
  }
  configure(v: VoiceSpec) { this.v = v; const f = v.formants[0]; if (f) this.f1.set(f.f, f.q); this.reset(); }
  reset() { this.fire.reset(); this.pipe.reset(); this.plp = this.aT = this.nlp = this.el = 0; this.ga.fill(0); this.clip.reset(); this.dc.reset(); this.muf.reset(); this.f1.reset(); this.low.reset(); }
  set(rpm: number, thr: number, boost: number, lim: number, blocks: number, jump: boolean) {
    rpm = clamp(Math.abs(rpm), 0, this.v.limiter * 1.15); if (jump) { this.rpm.jump(rpm); this.load.jump(thr); } else { this.rpm.to(rpm, blocks); this.load.to(thr, blocks); } this.lim = lim; this.boost = boost;
  }
  render(n: number) {
    this.rpm.tick(); this.load.tick(); if (this.v.kind === 'electric') return this.ev(n);
    const v = this.v, fs = this.fs, F = this.fire, nz = this.nz, out = this.out, cyl = v.cyl, at = v.at, lag = v.lag, amp = F.amp, late = F.late; F.block(v, this.load.v, this.dt);
    const r0 = this.rpm.v0, rs = (this.rpm.v - r0) / n, rpm = this.rpm.v, load = this.load.v, rN = clamp(rpm / v.limiter, 0, 1.1), lim = this.lim > .5, cps = Math.max(rpm, 60) / 120;
    const rise = Math.max((v.rise * (2.3 - 1.3 * load)) / 720, 1.2e-4 * cps), fall = (v.fall * (1.6 - .6 * load)) / 720, iRise = 1 / rise, kFall = EXPN / 8 / fall, len = Math.min(rise + 7.99 * fall, .98);
    const press = sstep(v.idle * .25, v.idle * .7, rpm) * (.30 + .70 * rN), gas = v.gas * 1.4 * (.1 + .9 * load) * rN * this.variation, drive = .35 + v.drive * (.25 + .75 * load) * (.4 + .6 * rN), iD = 1 / Math.pow(drive, .55), mix = v.layout === 'V8X' ? .45 : 1;
    this.muf.set(v.mufLo + (v.mufHi - v.mufLo) * load * (.35 + .65 * rN), .6);
    const sp = clamp(this.boost, 0, 1) * (.45 + .55 * rN), fT = v.turbo ? v.turbo.f * (.28 + .72 * sp) : 0, tT = v.turbo ? v.turbo.level * .13 * sp * sp * guard(fT, fs) : 0, dT = (tT - this.aT) / n, iT = fT / fs;
    const tmp = this.tmp, nb = this.nbuf; nz.fill(nb, n); const pb = this.pipe.buf, pm = this.pipe.mask, RT = Math.round(v.pipeRT * fs); let pw = this.pipe.w, el = this.el; const edge = v.edge * (.35 + .65 * load), kE = pole(1 / (2 * Math.PI * 1300), 1 / fs); const pR = v.pipeR, g = v.formants[0]?.g ?? 0, kP = pole(1 / (2 * Math.PI * 1500), 1 / fs); let cyc = F.cyc, nx = F.next, p = this.plp, pT = this.pT, nlp = this.nlp;
    for (let s = 0; s < n; s++) {
      cyc += (r0 + rs * s) / 120 / fs; if (cyc >= 1) { cyc -= 1; nx = 0; }
      while (nx < cyl && cyc >= at[nx]) { F.fire(v, nx, load, rN, lim, 0, 0, this.variation); nx++; }
      let b = 0;
      for (let i = 0; i < cyl; i++) {
        let ph = cyc - at[i]; if (ph < 0) ph += 1; ph -= lag[i] * cps + late[i]; if (ph <= 0 || ph >= len) continue;
        let y: number; if (ph < rise) { const u = ph * iRise; y = u * u * (3 - 2 * u); } else { const x = (ph - rise) * kFall; if (x >= EXPN) continue; const j = x | 0; y = EXPT[j] + (EXPT[j + 1] - EXPT[j]) * (x - j); }
        b += y * amp[i] * (v.bank[i] ? mix : 1);
      }
      nlp += (nb[s] - nlp) * .4; pw = (pw + 1) & pm; const q = this.clip.tick((b * press + nlp * gas * (.12 + b)) * drive) * iD, w = q + .45 * pb[(pw - RT) & pm]; p += (w - p) * kP; pb[pw] = -pR * p;
      const x = w - pR * p; el += (x - el) * kE; tmp[s] = x + edge * (x - el);
    }
    this.low.lowAdd(tmp, tmp, n, v.bass); this.muf.lowBlock(tmp, out, n); this.f1.bandAdd(tmp, out, n, g);
    if (tT > 0 || this.aT > 0) for (let s = 0; s < n; s++) { pT += iT; out[s] += sinT(pT) * (this.aT + dT * s) * 1.5; }
    this.dc.block(out, n);
    this.pT = pT % 1; this.aT = tT; this.pipe.w = pw; this.el = el; this.plp = p; this.nlp = nlp; F.cyc = cyc; F.next = nx;
  }
  private ev(n: number) {
    const v = this.v, e = v.ev!, fs = this.fs, out = this.out, r0 = this.rpm.v0, r1 = this.rpm.v, rN = clamp(r1 / v.limiter, 0, 1.1), load = this.load.v, lev = sstep(20, 400, r1) * (.22 + .78 * load) * (.35 + .65 * Math.sqrt(rN)); out.fill(0);
    for (let o = 0; o < 4; o++) {
      const ord = o === 0 ? 2 * e.pairs : o === 1 ? 6 * e.pairs : o === 2 ? e.gearOrder : 12 * e.pairs, f0 = (r0 / 60) * ord / fs, ds = ((r1 - r0) / 60) * ord / fs / n, a0 = this.ga[o], a1 = [.55, .3, .4, .15][o] * lev * guard((r1 / 60) * ord, fs), da = (a1 - a0) / n; let p = this.ph[o];
      for (let s = 0; s < n; s++) { p += f0 + ds * s; out[s] += sinT(p) * (a0 + da * s); } this.ph[o] = p - Math.floor(p); this.ga[o] = a1;
    }
  }
}

export type FullCore = IceCore | EvCore;
export const makeCore = (v: VoiceSpec, fs: number, block: number, seed = v.seed): FullCore => { const c = v.kind === 'electric' ? new EvCore(fs, block, seed) : new IceCore(fs, block, seed); c.configure(v); return c; };

/** Renders each voice flat out for a moment and sets its gains so that all cars reach the same level. About ten milliseconds per car. */
export function calibrate(v: VoiceSpec): VoiceSpec {
  const fs = 32000, B = 128, inp = makeEngineInput(); inp.throttle = 1; let a = 0, b = 0, k = 0;
  const full = makeCore(v, fs, B, 9), lite = new LiteCore(fs, B, 9); lite.configure(v);
  // Three engine speeds, so that one resonance cannot decide the level of the whole range.
  for (const q of [.62, .78, .94]) {
    inp.rpm = v.limiter * q; full.set(inp, 1, true); lite.set(inp.rpm, 1, 0, 0, 1, true); let x = 0, y = 0;
    for (let i = 0; i < 30; i++) { full.render(B); lite.render(B); if (i >= 10) for (let s = 0; s < B; s++) { const m = (full.exL[s] + full.exR[s]) * .5; x += m * m; y += lite.out[s] ** 2; } }
    a += Math.log(x / (20 * B) + 1e-9); b += Math.log(y / (20 * B) + 1e-9); k++;
  }
  const T = .16; v.level = T / Math.exp(a / k / 2); v.liteLevel = T / Math.exp(b / k / 2); return v;
}
