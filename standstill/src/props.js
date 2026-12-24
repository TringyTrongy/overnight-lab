// Things that stand in the landscape: trees, huts, birds, smoke, fireflies.
import { dq } from './picture.js';
import { clamp, lerp, fract } from './noise.js';
import { lin, light, hazeCol } from './surface.js';
import { lit, pulse } from './surface.js';

export function line(x0, y0, x1, y1, fn) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) fn(Math.round(lerp(x0, x1, i / n)), Math.round(lerp(y0, y1, i / n)), i / n);
}

const BARK = lin('#5a4638');

// A clump of leaves: a lumpy ball, lit like one, with a ragged edge.
export function clump(pic, noise, cx, cy, r, tones, group, haze, z, seed = 0, squash = 0.8, grain = 2.6) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r * 1.2); x <= cx + r * 1.2; x++) {
    const dx = (x - cx) / r, dy = (y - cy) / (r * squash), n = noise.n2(x / grain + seed, y / (grain * 0.8) + seed);
    const d = dx * dx + dy * dy + n * 0.75;
    if (d > 0.92) continue;
    if (d > 0.6 && noise.cell(x + seed, y) > 0.8) continue;
    const t = noise.n2(x / 7 + seed, y / 7) > 0.15 ? 1 : 0;
    const id = lit(pic, x, y, group, t, tones[t], clamp(dx * 0.9 + n * 0.75, -1, 1), clamp(0.5 - dy * 0.62 + n * 0.6), haze, { hz: 5, soft: 0.5 });
    pic.set(x, y, id, z);
  }
}

// A spreading broadleaf tree. (x, y) is the foot of the trunk.
export function broadleaf(pic, noise, rand, x, y, size, tones, group, haze, z, opt = {}) {
  const tips = [];
  const limb = (x0, y0, a, len, th, depth) => {
    const x1 = x0 + Math.cos(a) * len, y1 = y0 + Math.sin(a) * len;
    line(x0, y0, x1, y1, (px, py, t) => {
      const w = Math.max(1, Math.round(lerp(th, th * 0.65, t)));
      for (let i = 0; i < w; i++) {
        const u = w < 2 ? 0 : (i / (w - 1)) * 2 - 1;
        pic.set(px - (w >> 1) + i, py, lit(pic, px + i, py, 'bark', 0, BARK, u, 0.35 + 0.5 * (noise.n2(px / 2, py / 6) * 0.5 + 0.5), haze, { hz: 5, soft: 0.5 }), z);
      }
    });
    if (depth <= 0 || len < size * 0.05) { tips.push([x1, y1, depth]); return; }
    const n = 2 + (rand() < 0.45 ? 1 : 0);
    for (let i = 0; i < n; i++) limb(x1, y1, a + (i - (n - 1) / 2) * (0.75 + rand() * 0.4) + (rand() - 0.5) * 0.35, len * (0.66 + rand() * 0.2), th * 0.62, depth - 1);
    if (depth < 3) tips.push([x1, y1, depth]);
  };
  limb(x, y, -Math.PI / 2 + (opt.lean || 0), size * 0.3, Math.max(1, size * 0.055), 4);
  tips.sort((a, b) => b[2] - a[2]);
  for (const [tx, ty] of tips) {
    const r = size * (0.05 + rand() * 0.06), sd = (rand() * 90) | 0;
    clump(pic, noise, tx, ty, r, tones, group, haze, z, sd, 0.62);
    if (rand() < 0.6) clump(pic, noise, tx + (rand() - 0.5) * r * 3, ty - rand() * r, r * 0.7, tones, group, haze, z, sd + 7, 0.6);
  }
}

export function palm(pic, noise, rand, x, y, size, tones, haze, z, lean = 0.2) {
  let tx = x, ty = y; const n = Math.round(size);
  for (let i = 0; i <= n; i++) {
    const t = i / n; tx = x + lean * size * 0.5 * t * t; ty = y - i;
    const w = Math.max(1, Math.round(size * 0.035 * (1 - t * 0.5)));
    for (let k = 0; k < w; k++) pic.set(Math.round(tx) + k, Math.round(ty), lit(pic, tx + k, ty, 'bark', 0, BARK, w < 2 ? 0 : (k / (w - 1)) * 2 - 1, i % 4 ? 0.7 : 0.3, haze, { hz: 5, soft: 0.4 }), z);
  }
  const fr = 11;
  for (let f = 0; f < fr; f++) {
    const a = -Math.PI * (0.02 + 0.96 * (f / (fr - 1))) + (rand() - 0.5) * 0.2, L = size * (0.34 + rand() * 0.12);
    let px = tx, py = ty, vx = Math.cos(a), vy = Math.sin(a) * 0.9 - 0.15;
    for (let i = 0; i < L; i++) {
      px += vx; py += vy; vy += 2.2 / L;
      const ll = (1 - i / L) * size * 0.1 + 1;
      for (let k = 0; k < ll; k++) {
        if (k > 1 && (i + k) % 2) continue;
        const id = lit(pic, px, py + k, 'leaf', k < 1 ? 1 : 0, tones[k < 1 ? 1 : 0], clamp(vx * 0.8), k < 2 ? 0.95 : 0.35, haze, { hz: 5, soft: 0.4 });
        pic.set(Math.round(px), Math.round(py + k), id, z);
      }
    }
  }
}

export function conifer(pic, noise, rand, x, y, size, tones, group, haze, z, snow = 0) {
  const seed = (rand() * 200) | 0;
  for (let i = 0; i < size; i++) {
    const t = i / size, py = Math.round(y - i);
    const tier = fract(t * (size < 14 ? 3 : 6) + 0.05), half = Math.max(0.4, (1 - t) * size * 0.24 * (1.15 - tier * 0.75));
    if (t < 0.08) { pic.set(x, py, lit(pic, x, py, 'bark', 0, BARK, 0, 0.3, haze, { hz: 5, soft: 0.4 }), z); continue; }
    for (let dx = -Math.ceil(half); dx <= half; dx++) {
      const u = dx / (half + 0.5), n = noise.cell(x + dx + seed, py) - 0.5;
      if (Math.abs(u) > 0.75 && n > 0.1) continue;
      const sn = snow && tier > 0.62 - snow * 0.35 && n < 0.32;
      const id = sn ? lit(pic, x + dx, py, 'snow', 0, SNOW, clamp(u + n, -1, 1), 0.95, haze, { hz: 5, soft: 0.5 })
        : lit(pic, x + dx, py, group, n > 0.1 ? 1 : 0, tones[n > 0.1 ? 1 : 0], clamp(u * 1.1 + n * 0.6, -1, 1), clamp(0.25 + tier * 0.6 + n * 0.5), haze, { hz: 5, soft: 0.5 });
      pic.set(x + dx, py, id, z);
    }
  }
}
export const SNOW = lin('#eef3fb');

// A glow that comes on with the lamps, laid over whatever is there.
// flick: 0 steady, 1 candle.
export function glow(pic, cx, cy, r, col, opt = {}) {
  const N = opt.levels || 5, name = opt.name || 'warm';
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
    if (x < 0 || y < 0 || x >= pic.w || y >= pic.h) continue;
    const d = Math.hypot(x - cx, (y - cy) * (opt.squash || 1)) / r;
    if (d > 1 || (opt.z && pic.z[y * pic.w + x] < opt.z)) continue;
    const l = dq(Math.pow(1 - d, opt.fall || 1.8), N, x, y, 1);
    if (l && pic.get(x, y) && pic.slots[pic.get(x, y)].group !== 'window') pic.set(x, y, glowOver(pic, pic.get(x, y), name, l / (N - 1), col, opt));
  }
}
export function glowOver(pic, base, name, k, col, opt = {}) {
  const b = pic.slots[base];
  return pic.slot(`glow:${base}:${name}:${k.toFixed(2)}`, () => {
    const f = b.fn, s = opt.strength || 0.5, ph = opt.phase || 0, fl = opt.flick || 0;
    return (env, o) => {
      f(env, o);
      const v = k * s * (opt.on ? opt.on(env) : env.lamps * (0.35 + 0.65 * env.night)) * (1 - fl * 0.35 * (0.5 + 0.5 * Math.sin(env.time * 9 + ph) * Math.sin(env.time * 5.3 + ph * 2)));
      for (let c = 0; c < 3; c++) o[c] += col[c] * v * (0.25 + o[c] * 2.2);
    };
  }, { group: 'glow' });
}

// A small tiled house. Returns its window position so a scene can add glow.
export function house(pic, noise, x, y, s, haze, z, winSlot, opt = {}) {
  const WALL = opt.wall || lin('#d8c4a0'), ROOF = opt.roof || lin('#a5502f'), w = Math.round(s), hh = Math.round(s * 0.42), rh = Math.round(s * 0.4);
  for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
    const side = i > w * 0.68 ? 0.8 : -0.35;
    pic.set(x + i, y - j, lit(pic, x + i, y - j, 'wall', 0, WALL, side, 0.45 + noise.cell(x + i, y - j) * 0.12, haze, { hz: 5, soft: 0.3 }), z);
  }
  for (let j = 0; j <= rh; j++) {
    const t = j / rh, a = Math.round(lerp(-2, w * 0.2, t)), b = Math.round(lerp(w + 2, w * 0.86, t));
    for (let i = a; i < b; i++) pic.set(x + i, y - hh - j, lit(pic, x + i, y - hh - j, 'roof', 0, ROOF, i > lerp(w * 0.68, w * 0.8, t) ? 0.8 : -0.3, (i + (j & 1)) % 3 ? 0.85 : 0.5, haze, { hz: 5, soft: 0.3 }), z);
  }
  const ww = Math.max(2, Math.round(s * 0.13)), wh = Math.max(2, Math.round(s * 0.17)), wy = y - Math.round(hh * 0.4);
  for (const fx of [0.14, 0.44]) for (let j = 0; j < wh; j++) for (let i = 0; i < ww; i++) pic.set(x + Math.round(w * fx) + i, wy - j, winSlot, z);
  return [x + w * 0.33, wy];
}

// Lamp-lit window: dark glass by day, warm at night.
export function windowSlot(pic, name, col, opt = {}) {
  return pic.slot(`window:${name}`, () => (env, o) => {
    const v = (opt.on ? opt.on(env) : env.lamps) * (opt.level || 1) * (1 - (opt.flick || 0) * 0.3 * (0.5 + 0.5 * Math.sin(env.time * 8.3) * Math.sin(env.time * 4.7)));
    for (let c = 0; c < 3; c++) o[c] = lerp(env.hor[c] * 0.16 + 0.01, col[c], v);
  }, { group: 'window', pin: true });
}

// Birds: a flock painted at every point of its flight. One is lit at a time.
export function birds(pic, path, steps, opt = {}) {
  const period = opt.period || 26, N = steps, flap = [[[-2, -1], [-1, 0], [0, 0], [1, 0], [2, -1]], [[-2, 1], [-1, 0], [0, 0], [1, 0], [2, 1]]];
  for (let k = 0; k < N; k++) {
    const [bx, by] = path(k / (N - 1));
    for (const [dx, dy] of flap[k & 1]) {
      const x = Math.round(bx + dx), y = Math.round(by + dy);
      if (x < 0 || y < 0 || x >= pic.w || y >= pic.h) continue;
      const base = pic.get(x, y), b = pic.slots[base];
      if (!['sky', 'cloud'].includes(b.group)) continue;
      pic.set(x, y, pic.slot(`bird:${opt.name || 0}:${k}:${b.group}`, () => {
        const f = b.fn;
        return (env, o) => {
          f(env, o);
          const at = fract(env.time / period + (opt.offset || 0)) * N * 1.6, v = clamp(1.15 - Math.abs(at - k) * 0.95) * env.day * (1 - env.rain);
          for (let c = 0; c < 3; c++) o[c] *= 1 - v * 0.82;
        };
      }, { group: 'bird', pin: true }));
    }
  }
}

export function fireflies(pic, rand, spots, col = [0.55, 0.95, 0.06], opt = {}) {
  for (const [x, y] of spots) {
    const g = (rand() * 7) | 0;
    const put = (px, py, k) => {
      if (px < 0 || py < 0 || px >= pic.w || py >= pic.h) return;
      const base = pic.get(px, py), b = pic.slots[base];
      if (b.group === 'fly') return;
      pic.set(px, py, pic.slot(`fly:${base}:${g}:${k}`, () => {
        const f = b.fn;
        return (env, o) => {
          f(env, o);
          const t = fract(env.time / (3.4 + g * 0.55) + g * 0.31), v = Math.pow(Math.max(0, Math.sin(Math.min(1, t * 2.6) * Math.PI)), 1.5) * env.stars * k;
          for (let c = 0; c < 3; c++) o[c] = lerp(o[c], col[c], v);
        };
      }, { group: 'fly', boost: 14 }));
    };
    put(x, y, 1);
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(x + a, y + b, 0.25);
  }
}

// Smoke that climbs without moving: puffs with their own place in the cycle.
export function smoke(pic, noise, x0, y0, len, opt = {}) {
  const N = 8;
  for (let i = 0; i < len; i++) {
    const t = i / len, cx = x0 + Math.sin(i / 9) * 2 + t * t * (opt.drift ?? 16), r = 1 + t * 6;
    for (let dx = -Math.ceil(r); dx <= r; dx++) {
      const x = Math.round(cx + dx), y = Math.round(y0 - i);
      if (x < 0 || y < 0 || x >= pic.w) continue;
      const n = noise.n2(x / 4, i / 5), d = Math.abs(dx) / (r + 0.5);
      const l = dq(clamp((1 - d + n * 0.5) * (1 - t) * 0.95), 4, x, y, 1);
      if (!l) continue;
      const p = Math.floor(fract(i / 17 + n * 0.25 + dx * 0.03) * N), base = pic.get(x, y), b = pic.slots[base];
      pic.set(x, y, pic.slot(`smoke:${base}:${l}:${p}`, () => {
        const f = b.fn, H = [0, 0, 0];
        return (env, o) => {
          f(env, o); hazeCol(env, H);
          const v = (l / 3) * (0.25 + 0.75 * pulse(env.time * 0.35, p / N, 1)) * 0.62;
          for (let c = 0; c < 3; c++) o[c] = lerp(o[c], H[c] * 0.8 + env.amb[c] * 0.35 + env.sun[c] * 0.15, v);
        };
      }, { group: 'smoke' }));
    }
  }
}
export { lin, light };
