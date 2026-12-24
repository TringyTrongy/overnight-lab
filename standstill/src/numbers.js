// The palette for "Paint by numbers": one hue per material, a different shade for
// each number, so the picture turns into its own colouring chart.
const HUES = { sky: 214, cloud: 196, star: 230, moon: 50, sun: 48, milky: 260, rock: 18, forest: 128, grass: 92, bank: 140, wood: 150, leaf: 112, bark: 28, mirror: 204, ripple: 188, falls: 176, foam: 172, fly: 70, glow: 34, smoke: 280, bird: 330, wall: 16, roof: 4, rain: 250, snowfall: 250, snow: 200, ice: 184, aurora: 158, beam: 46, sand: 40, neon: 318, lamp: 36, road: 236, board: 300, people: 350, auto: 54, metal: 222, tower: 26, gold: 44, concrete: 270, train: 288, car: 50, cloth: 340, cloth2: 356, wire: 240, glass: 200, splash: 262, lighthouse: 356 };

function hsl(h, s, l) { const f = (n) => { const k = (n + h / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return [f(0), f(8), f(4)]; }

export function flat(info) {
  const out = new Uint8ClampedArray(1024);
  for (let i = 0; i < 256; i++) {
    const e = info[i] || { group: '', light: 0 }, hue = HUES[e.group] ?? 210, bright = ['sun', 'moon', 'window'].includes(e.group);
    const c = bright ? hsl(48, 0.95, 0.62) : hsl((hue + ((i * 7) % 5) * 7 - 14 + 360) % 360, 0.42 + ((i * 3) % 4) * 0.07, 0.24 + e.light * 0.42 + ((i * 5) % 7) * 0.024);
    out.set([...c, 255], i * 4);
  }
  return out;
}

// Roughly how bright each colour is, averaged over a morning and an evening.
export function describe(entries, shade, makeEnv, mood) {
  const at = (hour) => shade(entries, makeEnv({ hour, mood, time: 2 }), new Uint8ClampedArray(1024)), a = at(9), b = at(18);
  const lum = (p, i) => (p[i * 4] * 0.3 + p[i * 4 + 1] * 0.59 + p[i * 4 + 2] * 0.11) / 255;
  return entries.map((e, i) => ({ group: e.group, count: e.count, light: (lum(a, i) + lum(b, i)) / 2 }));
}
