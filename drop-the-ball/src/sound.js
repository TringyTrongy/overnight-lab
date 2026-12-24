// The sound of a small metal bar, a felt pad and a cup. Each hit rings as hard as the ball struck.
import { pitch } from './plan.js';

// A bar that is free at both ends rings at these multiples of its lowest note.
export const RINGS = [[1, 1, 1.5], [2.756, 0.42, 0.55], [5.404, 0.2, 0.22], [8.933, 0.1, 0.1]]; // times the pitch, how loud, how long

export function room(ctx) {
  const out = ctx.createGain(), squeeze = ctx.createDynamicsCompressor(), wet = ctx.createGain(), hall = ctx.createConvolver();
  const n = Math.floor(ctx.sampleRate * 1.6), tail = ctx.createBuffer(2, n, ctx.sampleRate); let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let c = 0; c < 2; c++) { const d = tail.getChannelData(c); let low = 0; for (let i = 0; i < n; i++) { low += (rnd() - low) * 0.5; d[i] = low * Math.exp((-5 * i) / n) * Math.min(1, i / 300); } }
  hall.buffer = tail; wet.gain.value = 0.16; out.gain.value = 0.62; squeeze.threshold.value = -14; squeeze.ratio.value = 4;
  out.connect(squeeze); out.connect(hall).connect(wet).connect(squeeze); squeeze.connect(ctx.destination);
  return out;
}

function tone(ctx, out, when, freq, loud, long, type = 'sine') {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(loud, when + 0.0015); g.gain.exponentialRampToValueAtTime(loud * 0.001, when + long * 1.7); o.connect(g).connect(out); o.start(when); o.stop(when + long * 1.75); return o;
}

export function strike(ctx, out, when, note, hard) {
  const loud = Math.min(1, 0.45 + hard * 0.15), all = [];
  if (note === null) { const o = tone(ctx, out, when, 150, 0.2 * loud, 0.09); o.frequency.exponentialRampToValueAtTime(70, when + 0.08); return [o]; }
  const f = pitch(note), short = Math.min(1.25, Math.sqrt(1000 / f));
  for (const [times, amp, long] of RINGS) if (f * times < 17000) all.push(tone(ctx, out, when, f * times, 0.3 * amp * loud * (times > 1 ? 0.5 + loud * 0.5 : 1), long * short));
  return all;
}

export function clunk(ctx, out, when) { return [[420, 0.16, 0.2], [1130, 0.07, 0.14], [2210, 0.03, 0.09]].map(([f, a, l]) => tone(ctx, out, when, f, a, l)); }
