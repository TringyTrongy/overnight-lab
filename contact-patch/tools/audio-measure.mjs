// node tools/audio-measure.mjs   [--cpu]  Prints harmonics, levels, aliasing and CPU cost of every engine voice; --cpu for the cost alone.
import { SAMPLE_CARS, spectrum, peakNear, toDb, rms, peak, mean, Rig } from '../src/audio/offline.ts';
import { makeCore, makeEngineInput, LiteCore, calibrate } from '../src/audio/dsp/engine.ts';
import { voiceFor } from '../src/audio/voice.ts';
const fs = 48000, B = 128, f1 = v => (v >= 0 ? '+' : '') + v.toFixed(1);
const bands = S => { const e = [0, 0, 0, 0, 0], lim = [300, 1000, 3000, 8000, 20000]; let t = 0; for (let i = 4; i < S.length; i++) { const f = i * fs / 2 / S.length, k = lim.findIndex(l => f < l); if (k < 0) break; e[k] += S[i] ** 2; t += S[i] ** 2; } return e.map(v => f1(10 * Math.log10(v / t)).padStart(5)).join(' '); };
const render = (core, sec, inp) => { core.set?.length === 3 ? core.set(inp, 1, true) : core.set(inp.rpm, inp.throttle, 0, inp.limiter, 1, true); const n = Math.ceil(sec * fs / B), o = new Float64Array(n * B); for (let i = 0; i < n; i++) { core.render(B); for (let s = 0; s < B; s++) o[i * B + s] = core.out ? core.out[s] : (core.exL[s] + core.exR[s]) / 2; } return o; };
const only = process.argv.includes('--cpu');
if (!only) for (const c of SAMPLE_CARS) {
  const v = calibrate(voiceFor(c)); console.log(`\n${c.id} ${v.layout} level ${v.level.toFixed(3)} lite ${v.liteLevel.toFixed(3)}`);
  if (v.kind === 'ice') for (const load of [1, 0]) for (const q of [.25, .5, .75, .97]) {
    const rpm = Math.max(v.idle, v.limiter * q), inp = { ...makeEngineInput(), rpm, throttle: load }, x = render(makeCore(v, fs, B), 1.6, inp), S = spectrum(x, 9600, 65536), ff = rpm / 60 * v.cyl / 2, h = k => toDb(peakNear(S, fs, ff * k, 3) * v.level);
    const xl = new LiteCore(fs, B, 3); xl.configure(v); const y = render(xl, 1.6, inp), Y = spectrum(y, 9600, 65536);
    console.log(`  thr ${load} rpm ${rpm.toFixed(0).padStart(5)} f ${ff.toFixed(0).padStart(4)}Hz  rms ${f1(toDb(rms(x, 9600) * v.level))}  H1..6 ${[1, 2, 3, 4, 5, 6].map(k => f1(h(k)).padStart(6)).join('')}  half/1.5: ${f1(h(.5))} ${f1(h(1.5))} | <300 -1k -3k -8k -20k: ${bands(S)} | lite rms ${f1(toDb(rms(y, 9600) * v.liteLevel))} H1-3 ${[1, 2, 3].map(k => f1(toDb(peakNear(Y, fs, ff * k, 3) * v.liteLevel))).join(' ')}`);
  }
  if (v.kind === 'ice') { // aliasing: no variation, steady, everything off the half-order grid is an error
    const res = []; for (const [name, mk] of [['full', () => { const k = makeCore(v, fs, B); k.variation = 0; return k; }], ['lite', () => { const k = new LiteCore(fs, B, 3); k.configure(v); k.variation = 0; return k; }]]) {
      const rpm = v.limiter * .9713, x = render(mk(), 3, { ...makeEngineInput(), rpm, throttle: 1 }), n = 65536, S = spectrum(x, 48000, n), g = rpm / 120 / (fs / n); let on = 0, off = 0, at = 0; for (let i = 8; i < S.length; i++) { const d = Math.abs(i / g - Math.round(i / g)) * g; if (d < 6) on = Math.max(on, S[i]); else if (S[i] > off) { off = S[i]; at = i * fs / n; } } res.push(`${name} ${f1(toDb(off / on))} dB (at ${at.toFixed(0)} Hz)`); }
    console.log('  worst alias relative to strongest harmonic:', res.join('  '));
  }
}
// CPU: time of one 128-sample block. The 10th percentile is the cost when nothing else is competing for the core, the median is what this machine gave us.
console.log('\nCPU, block time as % of real time: 10th percentile / median');
const best = f => { const t = [f(), f(), f()]; return [Math.min(...t.map(x => x[0])), t.map(x => x[1]).sort((a, b) => a - b)[1]]; }; // other work on a shared core makes everything 1.6 times slower at random
const time = (r, sec) => { r.run(4); r.clear(); const ms = [], orig = r.mixer.render.bind(r.mixer); r.mixer.render = o => { const a = performance.now(); orig(o); ms.push(performance.now() - a); }; r.run(sec); r.mixer.render = orig; ms.sort((a, b) => a - b); const pc = q => ms[Math.floor(ms.length * q)] / (B / fs * 1000) * 100; return [pc(.1), pc(.5)]; };
const two = (a, b = [0, 0]) => (a[0] - b[0]).toFixed(2) + ' / ' + (a[1] - b[1]).toFixed(2) + ' %';
for (const c of SAMPLE_CARS) console.log(`  player ${c.id.padEnd(12)} ${two(best(() => { const r = new Rig([c]); r.car(0, { rpm: c.engine.limiter * .8, throttle: 1, speed: 50, slip: 1.1, slide: 4, surface: 0, gear: 4, boost: 1 }); return time(r, 3); }))}`);
const field = cs => best(() => { const r = new Rig(cs); cs.forEach((c, i) => r.car(i, { rpm: c.engine.limiter * .8, throttle: 1, speed: 50, x: i * 9, slip: 1, slide: 3, surface: 0, gear: 4, boost: 1 })); return time(r, 3); });
{ const a = field([SAMPLE_CARS[0]]), b = field([SAMPLE_CARS[0], ...SAMPLE_CARS.slice(0, 6)]), V = SAMPLE_CARS[5], c = field([V]), d = field(Array(7).fill(V)); console.log(`  6 mixed opponents ${two(b, a)}   6 V10 opponents ${two(d, c)}`); }
{ const { Master } = await import('../src/audio/dsp/master.ts'); const m = new Master(fs), x = Float32Array.from({ length: B }, (_, i) => Math.sin(i / 5) * .5), o = new Float32Array(B), p = new Float32Array(B), t = []; for (let i = 0; i < 4000; i++) { const a = performance.now(); m.process(x, x, o, p, B); t.push(performance.now() - a); } t.sort((a, b) => a - b); console.log(`  master chain ${(t[2000] / (B / fs * 1000) * 100).toFixed(2)} %`); }
