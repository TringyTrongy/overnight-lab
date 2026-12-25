import { RATE } from './pot.js';
// microphone rate down to 8,000 samples a second, with a windowed sinc so nothing folds back
export class Down {
  constructor(from) { this.k = from / RATE; this.w = Math.ceil(12 * this.k); this.buf = new Float32Array(0); this.base = 0; this.next = 0; this.out = []; }
  push(x) {
    const b = new Float32Array(this.buf.length + x.length); b.set(this.buf); b.set(x, this.buf.length); this.buf = b; const { k, w } = this, c = .92 / k;
    for (; ; this.next++) { const t = this.next * k - this.base, i0 = Math.ceil(t - w), i1 = Math.floor(t + w); if (i1 >= b.length) break; let s = 0; for (let i = Math.max(0, i0); i <= i1; i++) { const d = i - t, a = Math.PI * d * c; s += b[i] * (a ? Math.sin(a) / a : 1) * (.5 + .5 * Math.cos(Math.PI * d / w)); } this.out.push(s * c); }
    const drop = Math.max(0, Math.floor(this.next * k - this.base - w)); this.buf = b.slice(drop); this.base += drop;
  }
}
const WORK = 'registerProcessor("tap",class extends AudioWorkletProcessor{process(i){if(i[0][0])this.port.postMessage(i[0][0].slice());return true}})';
export async function listenTo(ctx, onPart) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } }), url = URL.createObjectURL(new Blob([WORK], { type: 'text/javascript' }));
  try { await ctx.audioWorklet.addModule(url); } catch (e) { stream.getTracks().forEach(t => t.stop()); throw e; } finally { URL.revokeObjectURL(url); }
  const src = ctx.createMediaStreamSource(stream), tap = new AudioWorkletNode(ctx, 'tap', { numberOfOutputs: 0 }), down = new Down(ctx.sampleRate); tap.port.onmessage = e => { down.push(e.data); onPart(down.out); }; src.connect(tap);
  return () => { tap.port.onmessage = null; src.disconnect(); stream.getTracks().forEach(t => t.stop()); return down.out; };
}
const rnd = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
export function drums() { // a bar and a bit of kick, snare and hat
  const o = new Float32Array(RATE * 2.75), r = rnd(7), add = (t, len, f) => { for (let i = 0, a = t * RATE | 0; i < len * RATE && a + i < o.length; i++) o[a + i] += f(i / RATE); };
  for (const t of [0, .75, 1.125, 1.5, 2.25]) add(t, .4, s => Math.sin(6.283 * (52 * s + 16 * (1 - Math.exp(-s * 22)))) * Math.exp(-s * 9)); for (const t of [.375, 1.875]) add(t, .3, s => ((r() * 2 - 1) * .7 + Math.sin(6.283 * 190 * s) * .5) * Math.exp(-s * 15)); for (let t = 0; t < 2.6; t += .1875) { let p = 0; add(t, .06, s => { const n = r() * 2 - 1, h = n - p; p = n; return h * .16 * Math.exp(-s * 70); }); } return o;
}
export function bird() { // three phrases of whistled sweeps
  const o = new Float32Array(RATE * 3.1); let ph = 0; for (const [t, d, a, b, v] of [[0, .16, 1500, 2600, .8], [.2, .1, 2900, 2100, .7], [.33, .1, 2900, 2100, .8], [.46, .22, 1700, 3100, 1], [1, .5, 2500, 1900, .9], [1.65, .09, 2200, 3200, .6], [1.77, .09, 2200, 3200, .75], [1.89, .09, 2200, 3200, .9], [2.01, .09, 2200, 3200, 1], [2.2, .7, 3000, 1300, 1]]) for (let i = 0; i < d * RATE; i++) { const q = i / (d * RATE), f = a + (b - a) * q + 90 * Math.sin(q * d * 6.283 * 28); ph += f / RATE; o[(t * RATE | 0) + i] += v * Math.sin(6.283 * ph) * Math.sin(Math.PI * q) ** .6 * (.75 + .25 * Math.sin(q * d * 6.283 * 28)); } return o;
}
export async function wav(url) { const b = await (await fetch(url)).arrayBuffer(), s = new Int16Array(b.slice(44, b.byteLength - (b.byteLength - 44) % 2)); return Float32Array.from(s, v => v / 32768); }
