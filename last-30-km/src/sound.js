// There's no sound in space. This is what you'd hear through the frame if you were bolted to it, plus an altimeter that ticks faster as the ground comes up.
export function noises(own) {
  const A = window.AudioContext || window.webkitAudioContext; if (!own && !A) return null; const c = own || new A(), out = c.createGain(), limit = c.createDynamicsCompressor(); out.gain.value = 0.8; out.connect(limit).connect(c.destination);
  const n = c.sampleRate * 3, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0); let z = 7; for (let i = 0; i < n; i++) d[i] = ((z = (z * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const loop = (type, f, Q) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = Q; g.gain.value = 0; s.connect(b).connect(g).connect(out); s.start(); return { g: g.gain, f: b.frequency }; }, low = loop('lowpass', 95, 1.2), mid = loop('bandpass', 260, 0.7), hiss = loop('bandpass', 3200, 0.6);
  const pad = [55, 82.4, 110, 164.8].map((f, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = i > 1 ? 'triangle' : 'sine'; o.frequency.value = f * (1 + i * 0.0011); g.gain.value = 0; o.connect(g).connect(out); o.start(); return g.gain; });
  const ping = (f, t, long, v, type = 'sine') => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0004, t + long); o.connect(g).connect(out); o.start(t); o.stop(t + long + 0.02); };
  return {
    ctx: c, tick(t = c.currentTime) { ping(1180, t, 0.07, 0.09); }, mark(t = c.currentTime) { ping(660, t, 0.16, 0.12); ping(880, t + 0.14, 0.34, 0.12); },
    set({ burn, lift, dust, calm, t = c.currentTime }) { low.g.setTargetAtTime(burn * 0.85, t, 0.12); low.f.setTargetAtTime(85 + lift * 45, t, 0.3); mid.g.setTargetAtTime(burn * (0.05 + lift * 0.06), t, 0.12); hiss.g.setTargetAtTime(dust * 0.10, t, 0.2); pad.forEach((g, i) => g.setTargetAtTime([0.05, 0.035, 0.02, 0.012][i] * (0.6 + calm), t, 0.8)); },
    land(how, t = c.currentTime) { const o = c.createOscillator(), g = c.createGain(), hard = how === 'crash'; o.frequency.setValueAtTime(hard ? 90 : 70, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.5); g.gain.setValueAtTime(hard ? 1 : 0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + (hard ? 1.4 : 0.6)); o.connect(g).connect(out); o.start(t); o.stop(t + 1.5); if (!hard) [440, 554.4, 659.3, 880].forEach((f, i) => ping(f, t + 1.1 + i * 0.16, 2.6, 0.07, 'triangle')); },
    mute(m) { out.gain.setTargetAtTime(m ? 0 : 0.8, c.currentTime, 0.03); },
  };
}
