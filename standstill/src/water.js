// Water: a mirror of whatever is painted above it, plus ripples that never move.
// Each ripple pixel knows its place in a cycle, and the palette runs through it.
import { clamp, fract, smooth } from './noise.js';
import { dq } from './picture.js';
import { sky } from './light.js';
import { pulse } from './surface.js';
import { WATER } from './terrain.js';

export function paintWater(pic, cam, noise, opt = {}) {
  const { w, h, px } = pic, N = opt.phases || 8, hy = cam.hy, tintc = opt.tint || [0.62, 0.74, 0.78];
  const src = px.slice();
  for (let x = 0; x < w; x++) {
    let shore = hy;
    for (let y = hy; y < h; y++) {
      if (src[y * w + x] !== WATER) { shore = y + 1; continue; }
      const near = (y - hy) / (h - hy); // 0 far, 1 close
      const s = 0.25 + near * 2.4;
      const n1 = noise.n2(x / (13 * s) + 5, y / (1.7 * s) + 9), n2 = noise.n2(x / (31 * s) + 50, y / (3.7 * s));
      const v = n1 * 0.65 + n2 * 0.55;
      const wob = Math.round(v * (1 + near * 9));
      let ry = shore - 1 - Math.round((y - shore) * (opt.squash || 0.92)) + Math.round(n2 * near * 4);
      const rx = clamp(x + wob, 0, w - 1);
      ry = clamp(ry, 0, h - 1);
      while (ry > 0 && src[ry * w + rx] === WATER) ry--;
      let base = src[ry * w + rx];
      const g = pic.slots[base].group;
      if (g === 'sun' || g === 'star' || g === 'moon') base = src[Math.max(0, ry - 14) * w + clamp(rx + 14, 0, w - 1)];
      const fres = dq(clamp(1 - near * 1.15), 3, x, y, 3); // looking down, you see into the water
      const mirror = reflect(pic, base, fres, tintc, opt.deep || [0.012, 0.05, 0.06]);
      if (opt.ice) { px[y * w + x] = opt.ice(x, y, near, mirror); continue; }
      // ripples
      const p = Math.floor(fract(v * 1.4 + n2 * 0.8 + y * 0.013) * N);
      const crest = Math.abs(n1) * (0.8 + near * 0.4);
      const lvl = dq(clamp(crest * 1.5 - 0.12), 3, x, y, 0);
      px[y * w + x] = lvl ? ripple(pic, mirror, p, N, lvl, dq(x / w, 7, x, y, 2), opt.moonX ?? -0.6) : mirror;
      if (opt.each) opt.each(x, y, near, v);
    }
  }
}

// Reflections of moving light belong with the light, not with the still water.
const home = (g) => (['aurora', 'neon', 'beam', 'train', 'car'].includes(g) ? g : 'mirror');

function reflect(pic, base, fres, t, deep) {
  const b = pic.slots[base];
  return pic.slot(`mirror:${base}:${fres}`, () => {
    const f = b.fn, k = 0.5 + 0.2 * fres;
    return (env, o) => {
      f(env, o);
      for (let c = 0; c < 3; c++) o[c] = o[c] * t[c] * k * 1.15 + deep[c] * (env.amb[c] * 1.2 + env.sun[c] * env.sy);
    };
  }, { group: home(b.group) });
}

function ripple(pic, base, p, N, lvl, xb, moonX) {
  const b = pic.slots[base];
  return pic.slot(`ripple:${base}:${p}:${lvl}:${xb}`, () => {
    const f = b.fn, xx = (xb / 6) * 2 - 1, s = [0, 0, 0];
    return (env, o) => {
      f(env, o); sky(env, 0.55, xx, s);
      const v = pulse(env.time * 0.42, p / N, 2) * lvl * 0.5;
      // the sun's path across the water follows the sun
      const dx = xx - env.sx * 0.82, path = Math.exp(-dx * dx * 16) * (1 - env.sy * 0.8) * env.up * (1 - env.rain);
      const mx = xx - moonX, mpath = Math.exp(-mx * mx * 22) * env.night * (1 - env.rain);
      for (let c = 0; c < 3; c++) o[c] = o[c] * (1 - v * 0.38) + s[c] * v * 0.34 + env.sun[c] * path * v * v * 1.1 + env.moon[c] * mpath * v * v * 3.5;
    };
  }, { group: 'ripple' });
}
