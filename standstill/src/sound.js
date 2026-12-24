// Quiet weather, made from filtered noise and a few oscillators.
export function makeSound() {
  const A = new (window.AudioContext || window.webkitAudioContext)(), out = A.createGain();
  out.gain.value = 0; out.connect(A.destination);
  const buf = A.createBuffer(1, A.sampleRate * 4, A.sampleRate), d = buf.getChannelData(0);
  let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * 0.96 + w * 0.04; d[i] = w * 0.35 + b * 2; }
  const noise = (type, f, q) => {
    const s = A.createBufferSource(), k = A.createBiquadFilter(), g = A.createGain();
    s.buffer = buf; s.loop = true; k.type = type; k.frequency.value = f; k.Q.value = q; g.gain.value = 0;
    s.connect(k).connect(g).connect(out); s.start(0, Math.random() * 4); return { g: g.gain, f: k.frequency };
  };
  const water = noise('lowpass', 900, 0.3), hiss = noise('bandpass', 2600, 0.5), rain = noise('highpass', 1800, 0.2), wind = noise('bandpass', 320, 1.4), thunder = noise('lowpass', 110, 0.5);
  // crickets
  const cg = A.createGain(); cg.gain.value = 0; cg.connect(out);
  for (const [f, r] of [[4150, 17], [4480, 21], [3900, 14]]) {
    const o = A.createOscillator(), am = A.createGain(), l = A.createOscillator(), l2 = A.createOscillator(), am2 = A.createGain(), depth = A.createGain(), depth2 = A.createGain();
    o.frequency.value = f; l.frequency.value = r; l2.frequency.value = 0.5 + Math.random() * 0.5; am.gain.value = 0; am2.gain.value = 0;
    depth.gain.value = 0.5; depth2.gain.value = 0.5; l.connect(depth).connect(am.gain); l2.connect(depth2).connect(am2.gain);
    o.connect(am).connect(am2).connect(cg); o.start(); l.start(); l2.start();
  }
  let next = 0;
  const to = (p, v, t = 0.4) => p.setTargetAtTime(v, A.currentTime, t);
  return {
    on(v) { if (v) A.resume(); to(out.gain, v ? 0.5 : 0, 0.25); },
    mix({ hour, rain: r, voice = {} }) {
      const night = hour < 5.4 || hour > 19 ? 1 : 0, swell = 0.65 + 0.35 * Math.sin(A.currentTime * 0.55);
      to(water.g, (voice.water || 0) * 0.5 * (1 + r * 0.6)); to(hiss.g, (voice.water || 0) * 0.1);
      if (voice.surf) { to(water.g, voice.surf * 0.6 * swell); to(hiss.g, voice.surf * 0.22 * swell * swell); }
      to(rain.g, (voice.snow ? 0 : r) * 0.2); to(wind.g, (voice.wind || 0.05) * (0.5 + r * 0.6) * (0.7 + 0.3 * Math.sin(A.currentTime * 0.31))); wind.f.setTargetAtTime(300 + 130 * Math.sin(A.currentTime * 0.23), A.currentTime, 1);
      to(cg.gain, night * (1 - r) * (voice.crickets ?? 0.02));
      if (voice.birds && !night && r < 0.3 && A.currentTime > next) {
        next = A.currentTime + 1.5 + Math.random() * 6;
        const n = 2 + (Math.random() * 4 | 0), f = 2200 + Math.random() * 1800;
        for (let i = 0; i < n; i++) {
          const o = A.createOscillator(), g = A.createGain(), t = A.currentTime + 0.05 + i * 0.13;
          o.frequency.setValueAtTime(f * (1 + Math.random() * 0.15), t); o.frequency.exponentialRampToValueAtTime(f * (0.8 + Math.random() * 0.5), t + 0.09);
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.035, t + 0.02); g.gain.linearRampToValueAtTime(0, t + 0.1);
          o.connect(g).connect(out); o.start(t); o.stop(t + 0.12);
        }
      }
    },
    thunder() { const t = A.currentTime + 0.5 + Math.random(); thunder.g.cancelScheduledValues(t); thunder.g.setValueAtTime(0, t); thunder.g.linearRampToValueAtTime(1.6, t + 0.08); thunder.g.exponentialRampToValueAtTime(0.4, t + 0.7); thunder.g.exponentialRampToValueAtTime(0.001, t + 4); },
  };
}
