// Wind and edges, made from one second of noise. Off until someone asks for it.
let ctx, wind, edge, wf, on = false;
export const soundOn = () => on;
export function setSound(v) {
  on = v; if (v && !ctx) { ctx = new AudioContext(); const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const lane = (type, f, q) => { const s = ctx.createBufferSource(), k = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; s.loop = true; k.type = type; k.frequency.value = f; k.Q.value = q; g.gain.value = 0; s.connect(k).connect(g).connect(ctx.destination); s.start(); return [k, g.gain]; }; [wf, wind] = lane('bandpass', 300, .6); [, edge] = lane('highpass', 2600, .3); }
  if (ctx) v ? ctx.resume() : ctx.suspend();
}
export function hiss(speed, carve) { if (!on || !ctx) return; const t = ctx.currentTime; wind.setTargetAtTime(.02 + Math.min(1, speed / 30) ** 1.6 * .3, t, .12); wf.frequency.setTargetAtTime(240 + speed * 26, t, .15); edge.setTargetAtTime(Math.min(.09, carve * speed * .005), t, .05); }
export function chime(win) { if (!on || !ctx) return; (win ? [523, 659, 784, 1047] : [440, 349]).forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * .11; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.16, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + .7); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + .8); }); }
