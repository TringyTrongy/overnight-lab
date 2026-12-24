// The pole on the deck, eighty voices, water and a crowd. All made on the spot.
const TUNE = [196, 196, 220, 196, 261.6, 246.9, 220, 196], VOWEL = [[430, 2100], [430, 2100], [820, 1250], [820, 1250], [430, 2100], [430, 2100], [700, 1700], [820, 1250]];
export function noises(own) {
  const A = window.AudioContext || window.webkitAudioContext; if (!own && !A) return null; const c = own || new A(), out = c.createGain(), limit = c.createDynamicsCompressor(); out.gain.value = 0.7; out.connect(limit).connect(c.destination);
  const n = c.sampleRate * 2, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0); let s0 = 7, step = 0; for (let i = 0; i < n; i++) d[i] = ((s0 = (s0 * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const hiss = (type, f, Q, v) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = Q; g.gain.value = v; s.connect(b).connect(g).connect(out); s.start(); return g.gain; }, crowd = hiss('bandpass', 900, 0.5, 0), wash = hiss('bandpass', 2400, 0.4, 0);
  const burst = (type, f, Q, t, up, down, v) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = Q; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + up); g.gain.exponentialRampToValueAtTime(0.0001, t + up + down); s.connect(b).connect(g).connect(out); s.start(t, (t * 7.3) % 1.5); s.stop(t + up + down + 0.03); };
  return {
    ctx: c,
    // Each time the pole lands, the crew sings the next syllable. The further apart they are, the more it smears.
    pound(gap, together, t = c.currentTime) {
      const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(62, t + 0.09); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.24); o.connect(g).connect(out); o.start(t); o.stop(t + 0.26); burst('bandpass', 1500, 2.5, t, 0.002, 0.05, 0.5); burst('bandpass', 420, 3, t, 0.002, 0.1, 0.5);
      const f = TUNE[step % 8], [a, b] = VOWEL[step % 8], smear = 0.012 + (1 - together) * 0.3; step++; for (let i = 0; i < 7; i++) { const at = t + 0.02 + smear * ((i * 0.618) % 1), long = Math.min(0.42, gap * 0.72), v = c.createOscillator(), m = c.createGain(); v.type = 'sawtooth'; v.frequency.value = (i % 3 === 2 ? f / 2 : f) * (1 + (((i * 37) % 11) - 5) * 0.0035); m.gain.setValueAtTime(0, at); m.gain.linearRampToValueAtTime(0.055, at + 0.035); m.gain.setValueAtTime(0.055, at + long * 0.6); m.gain.linearRampToValueAtTime(0, at + long); for (const [ff, q, k] of [[a, 5, 1], [b, 8, 0.45]]) { const r = c.createBiquadFilter(), rg = c.createGain(); r.type = 'bandpass'; r.frequency.value = ff; r.Q.value = q; rg.gain.value = k * 2.2; v.connect(r).connect(rg).connect(m); } m.connect(out); v.start(at); v.stop(at + long + 0.02); }
      burst('bandpass', 1900, 0.6, t + 0.05, 0.05, 0.2 + (1 - together) * 0.3, 0.1 + together * 0.12);
    },
    clack(t = c.currentTime) { burst('bandpass', 2300 + ((t * 9973) % 900), 9, t, 0.001, 0.04, 0.35); },
    set({ v, near, on, t = c.currentTime }) { crowd.setTargetAtTime(on ? 0.02 + near * 0.09 : 0.012, t, 0.4); wash.setTargetAtTime(on ? v * 0.006 : 0, t, 0.2); },
    cheer(t = c.currentTime) { burst('bandpass', 1100, 0.6, t, 0.3, 2.6, 0.5); },
    mute(m) { out.gain.setTargetAtTime(m ? 0 : 0.7, c.currentTime, 0.03); },
  };
}
