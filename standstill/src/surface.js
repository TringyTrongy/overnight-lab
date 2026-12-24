// Shared materials: everything here returns a slot id for one pixel.
import { dq } from './picture.js';
import { bayer, clamp, lerp, fract } from './noise.js';
import { lin, sky, sunElev } from './light.js';

export function light(env, nx, up, o, moonSide = -1) {
  const d = Math.max(0, nx * env.sx * 0.95 + up * env.sy * 0.8 + 0.06);
  const m = Math.max(0, nx * moonSide * 0.5 + up * 0.55 + 0.1);
  const a = 0.42 + 0.58 * up;
  for (let c = 0; c < 3; c++) o[c] = env.amb[c] * a + env.sun[c] * d * 1.25 + env.moon[c] * m;
  return o;
}

// By moonlight the eye sees blue-greys, not greens and reds.
export function moonEyes(env, o) {
  const n = env.night * 0.62;
  if (n <= 0) return;
  const l = o[0] * 0.25 + o[1] * 0.55 + o[2] * 0.2;
  o[0] = lerp(o[0], l * 0.62, n); o[1] = lerp(o[1], l * 0.92, n); o[2] = lerp(o[2], l * 1.75, n);
}

export function hazeCol(env, o) {
  for (let c = 0; c < 3; c++) o[c] = lerp(env.hor[c], env.mid[c], 0.55 + 0.2 * (1 - env.sy) * env.day) * (0.66 + 0.26 * env.day * env.sy);
  return o;
}

// A lit, solid surface. nx: -1 faces left, 1 faces right. up: 0..1. haze: 0..1.
export function lit(pic, x, y, group, tone, alb, nx, up, haze, opt = {}) {
  const NX = opt.nx || 5, UP = opt.up || 3, HZ = opt.hz || 7;
  const q = opt.soft ?? 0.6;
  const a = dq(nx * 0.5 + 0.5, NX, x, y, 0, q), b = dq(up, UP, x, y, 1, q), h = dq(haze, HZ, x, y, 2, 0.9);
  return pic.slot(`${group}:${tone}:${a}:${b}:${h}`, () => {
    const n = (a / (NX - 1)) * 2 - 1, u = b / (UP - 1), hz = h / (HZ - 1), L = [0, 0, 0], H = [0, 0, 0];
    return (e, o) => {
      light(e, n, u, L); hazeCol(e, H);
      const k = clamp(hz * (1 + 0.35 * e.rain));
      for (let c = 0; c < 3; c++) o[c] = alb[c] * L[c];
      moonEyes(e, o);
      for (let c = 0; c < 3; c++) o[c] = lerp(o[c], H[c], k);
    };
  }, { group, boost: opt.boost });
}

// The sky, as bands of elevation by bands of azimuth.
export function paintSky(pic, W, horizon, noise, opt = {}) {
  const EN = opt.en || 30, XN = 7;
  const cloudAt = opt.cloud;
  for (let y = 0; y < horizon; y++) for (let x = 0; x < W; x++) {
    const e = 1 - y / horizon, xx = (x / W) * 2 - 1;
    const eb = dq(e, EN, x, y, 0), xb = dq(xx * 0.5 + 0.5, XN, x, y, 1);
    pic.px[y * pic.w + x] = skySlot(pic, eb, EN, xb, XN);
  }
}
export function skySlot(pic, eb, EN, xb, XN) {
  return pic.slot(`sky:${eb}:${xb}`, () => {
    const e = eb / (EN - 1), x = (xb / (XN - 1)) * 2 - 1;
    return (env, o) => sky(env, e, x, o);
  }, { group: 'sky', boost: 1.5 });
}

// Suns: one disc for every stop along the arc, all painted at once. Only the one
// that matches the hour is ever lit.
export function paintSuns(pic, W, horizon, n = 23, r = 6) {
  for (let k = 0; k < n; k++) {
    const ang = Math.PI * (0.025 + 0.95 * (k / (n - 1)));
    const e = Math.sin(ang) * 1.02 - 0.03, xx = Math.cos(ang) * 0.82;
    const cx = Math.round((xx * 0.5 + 0.5) * W), cy = Math.round((1 - e) * horizon);
    if (cy < -r) continue;
    const half = (0.95 * Math.PI) / (n - 1);
    // When it isn't lit, the disc has to vanish: borrow the commonest slot under it.
    const under = new Map();
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (cx + dx >= 0 && cx + dx < W && cy + dy >= 0) { const q = pic.get(cx + dx, cy + dy); under.set(q, (under.get(q) || 0) + 1); }
    const id = pic.slot(`sun:${k}`, () => (env, o, off) => {
      if (off) off(env, o); else sky(env, e, xx, o);
      const near = clamp(1 - Math.abs(env.ang - ang) / half) * (1 - env.rain);
      const s = Math.min(1, near * 2.2);
      const hot = [env.sun[0] * 1.6 + 0.35, env.sun[1] * 1.6 + 0.2, env.sun[2] * 1.4 + 0.08];
      for (let c = 0; c < 3; c++) o[c] = lerp(o[c], hot[c], s);
    }, { group: 'sun', pin: true, under: [...under].sort((a, b) => b[1] - a[1])[0]?.[0] || 0 });
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 1) if (cy + dy < horizon) pic.set(cx + dx, cy + dy, id);
  }
}

export function paintStars(pic, W, horizon, noise, rand, opt = {}) {
  const n = Math.round(W * horizon * (opt.density || 0.006));
  const lean = opt.lean ?? 0.9, cx = opt.cx ?? 0.62;
  // The Milky Way: a leaning, dusty band.
  const band = (x, y) => {
    const u = (x / W - cx) + (y / horizon - 0.4) * lean * 0.5;
    const f = noise.fbm(x / 60, y / 60, 5);
    const core = Math.exp(-Math.pow((u + f * 0.06) / 0.11, 2));
    const dust = clamp(noise.fbm(x / 34 + 40, y / 34, 5) * 2.2 + 0.35) * Math.exp(-Math.pow(u / 0.045, 2));
    return clamp(core * (0.75 + f * 0.7) - dust * 0.55);
  };
  if (opt.milky !== false) for (let y = 0; y < horizon * 0.92; y++) for (let x = 0; x < W; x++) {
    const m = band(x, y) * clamp((1 - y / horizon) * 2);
    const l = dq(m, 6, x, y, 3);
    if (l < 1) continue;
    const eb = dq(1 - y / horizon, 9, x, y, 0), xx = dq(x / W, 4, x, y, 1) / 1.5 - 1;
    pic.px[y * pic.w + x] = pic.slot(`milky:${l}:${eb}:${xx}`, () => (env, o) => {
      sky(env, eb / 8, xx, o);
      const g = Math.pow(l / 5, 1.3) * env.stars * 0.34;
      o[0] += g * 0.55; o[1] += g * 0.6; o[2] += g * 0.95;
    }, { group: 'sky' });
  }
  for (let i = 0; i < n; i++) {
    const x = (rand() * W) | 0, y = (Math.pow(rand(), 1.25) * horizon * 0.95) | 0;
    if (rand() > 0.35 + band(x, y) * 1.6) continue;
    const mag = Math.pow(rand(), 5), tw = (rand() * 5) | 0, eb = Math.round((1 - y / horizon) * 5);
    star(pic, x, y, mag > 0.45 ? 2 : mag > 0.1 ? 1 : 0, tw, eb);
    if (mag > 0.72) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) star(pic, x + a, y + b, 0, tw, eb);
  }
}
function star(pic, x, y, mag, tw, eb) {
  pic.set(x, y, pic.slot(`star:${mag}:${tw}:${eb}`, () => {
    const b = [0.16, 0.5, 1.1][mag], tint = [[1, 0.86, 0.7], [0.8, 0.9, 1], [1, 1, 1], [0.75, 0.85, 1], [1, 0.95, 0.85]][tw];
    return (env, o) => {
      sky(env, eb / 5, 0, o);
      const t = 0.72 + 0.28 * Math.sin(env.time * (0.9 + tw * 0.37) + tw * 2.1);
      const s = b * env.stars * t;
      for (let c = 0; c < 3; c++) o[c] += s * tint[c];
    };
  }, { group: 'star', boost: 6 }));
}

// Clouds, lit from whichever side the sun is on.
export function paintClouds(pic, W, horizon, noise, opt = {}) {
  const cover = opt.cover ?? 0.02, sx = opt.scale || 150, sy = sx * 0.34;
  const den = (x, y) => {
    const p = 0.35 + (y / horizon) * 1.5; // clouds bunch up toward the horizon
    const q = noise.fbm(x / sx * p + 3, (y / sy) * p, 6, 0.55);
    return q + cover - Math.abs(y / horizon - (opt.at ?? 0.5)) * (opt.fall ?? 0.55);
  };
  for (let y = 0; y < horizon; y++) for (let x = 0; x < W; x++) {
    const d = den(x, y);
    if (d <= 0) continue;
    const nx = clamp((den(x - 5, y) - den(x + 5, y)) * -4.5, -1, 1);
    const top = clamp((den(x, y + 4) - den(x, y - 4)) * 4 + 0.5);
    const a = dq(clamp(d * 5), 5, x, y, 0);
    if (!a) continue;
    const n = dq(nx * -0.5 + 0.5, 4, x, y, 1), t = dq(top, 4, x, y, 2), eb = Math.round((1 - y / horizon) * 4);
    pic.px[y * pic.w + x] = pic.slot(`cloud:${a}:${n}:${t}:${eb}`, () => {
      const op = a / 4, N = (n / 3) * 2 - 1, T = t / 3;
      return (env, o) => {
        sky(env, eb / 4, 0, o);
        const low = 1 - env.sy;
        for (let c = 0; c < 3; c++) {
          const sun = env.sun[c] * (0.25 + 0.55 * clamp(N * env.sx + env.sy * T) + 0.55 * low * (1 - T));
          const body = lerp(env.hor[c], env.mid[c], 0.5) * (0.5 + 0.35 * T) + env.amb[c] * 0.25 * T + sun + env.moon[c] * T * 1.2;
          o[c] = lerp(o[c], Math.min(1.2, body), op * 0.92);
        }
      };
    }, { group: 'cloud' });
  }
}

export function paintMoon(pic, cx, cy, r, noise) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (dx * dx + dy * dy > r * r) continue;
    const lim = dx * 0.55 - dy * 0.15 + r * 0.55 > Math.sqrt(Math.max(0, r * r - dy * dy)) * -0.1 ? 1 : 0;
    const l = lim ? clamp(0.78 + noise.fbm(dx / 5 + 9, dy / 5, 3) * 0.6) : 0.06;
    const q = dq(l, 4, cx + dx, cy + dy);
    pic.set(cx + dx, cy + dy, pic.slot(`moon:${q}`, () => (env, o) => {
      sky(env, 0.75, -0.5, o);
      const k = env.night * (1 - env.rain * 0.9) * q / 3;
      o[0] = lerp(o[0], 0.95, k); o[1] = lerp(o[1], 0.93, k); o[2] = lerp(o[2], 0.8, k);
    }, { group: 'moon', boost: 8 }));
  }
}

// A soft travelling pulse. p is this pixel's place in the cycle, 0..1.
export const pulse = (t, p, sharp = 2) => { const v = 0.5 + 0.5 * Math.cos((t - p) * Math.PI * 2); return Math.pow(v, sharp); };

// Wrap a base slot with rain: one streak pixel that lights up as the drop passes.
export function rainOver(pic, base, phase, N, near) {
  const s = pic.slots[base];
  return pic.slot(`rain:${base}:${phase}:${near}`, () => {
    const f = s.fn, k = near ? 0.34 : 0.17;
    return (env, o) => {
      f(env, o);
      if (env.rain <= 0) return;
      const v = pulse(env.time * (near ? 1.9 : 1.35), phase / N, 5) * env.rain * k;
      for (let c = 0; c < 3; c++) o[c] = o[c] * (1 - v * 0.5) + v * (env.mid[c] * 1.0 + env.amb[c] * 0.5 + 0.03 + env.lamps * env.night * 0.02);
    };
  }, { group: 'rain', boost: 0.6 });
}
export function paintRain(pic, rand, opt = {}) {
  const { w, h } = pic, N = 8, slant = opt.slant ?? 0.22;
  const n = Math.round(w * h * (opt.density || 0.0021));
  for (let i = 0; i < n; i++) {
    const near = rand() < 0.4 ? 1 : 0, len = near ? 12 + rand() * 12 : 6 + rand() * 7;
    const x0 = rand() * w * 1.1, y0 = rand() * h * 1.05 - 8, off = (rand() * N) | 0;
    for (let j = 0; j < len; j++) {
      const x = Math.round(x0 - j * slant), y = Math.round(y0 + j);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const b = pic.get(x, y);
      if (pic.slots[b].group === 'rain') continue;
      pic.set(x, y, rainOver(pic, b, (Math.floor(j / 3) + off) % N, N, near));
    }
  }
}
export { lin, bayer, fract };
