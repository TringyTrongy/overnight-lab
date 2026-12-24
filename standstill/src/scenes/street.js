// A bazaar street in the monsoon: one-point perspective, painted wall by wall.
import { Picture, dq } from '../picture.js';
import { makeNoise, rng, clamp, lerp, smooth, fract, bayer } from '../noise.js';
import { letter } from '../letters.js';
import { glow, palm, line } from '../props.js';
import { lin, lit, light, hazeCol, moonEyes, paintSky, paintSuns, paintStars, paintClouds, paintMoon, clearSpot, rain, pulse } from '../surface.js';

const WALLS = ['#d9b48a', '#7fb3a6', '#c98a86', '#c9b765', '#8d9fc0', '#b7c49a', '#c7a0b4', '#d8d0bd'].map(lin);
const NEON = { pink: [1, 0.06, 0.32], cyan: [0.03, 0.75, 1], amber: [1, 0.42, 0.03], green: [0.08, 1, 0.3], violet: [0.5, 0.12, 1], red: [1, 0.05, 0.04] };
const WORDS = ['TEA', 'KAAPI', 'HOTEL', 'TAILOR', 'MEDICALS', 'SWEETS', 'BAKERY', 'BOOKS', 'MOBILES', 'JUICE', 'SILKS', 'PHOTO', 'TIFFIN', 'RADIO', 'FLOWERS', 'LODGE'];

export const street = {
  title: 'Monsoon street', seed: 12,
  // Street light spills onto everything once the lamps are on.
  mood(env) { const k = env.lamps * env.night; env.amb = env.amb.map((v, i) => v + k * [0.085, 0.052, 0.03][i]); },
  paint(W, H, seed) {
    const pic = new Picture(W, H), noise = makeNoise(seed), rand = rng(seed * 131 + 9), tall = H > W;
    const hy = Math.round(H * (tall ? 0.6 : 0.55)), cx = Math.round(W * (tall ? 0.5 : 0.52)), f = tall ? H * 0.62 : H * 0.92, camY = 3.1, hw = tall ? 5 : 6.6;
    const END = 96, haze = (z) => clamp(1 - Math.exp(-Math.max(0, z - 6) / 95)) * 0.9;
    const sxOf = (X, z) => cx + (X * f) / z, syOf = (Y, z) => hy - ((Y - camY) * f) / z;

    paintSky(pic, W, hy + 6, noise, { en: 22, xn: 5 });
    paintStars(pic, W, hy, noise, rand, { milky: false, density: 0.004 });
    paintClouds(pic, W, hy, noise, { cover: 0.16, at: 0.5, scale: 120 });
    paintSuns(pic, W, hy, 23, 6);
    const moon = clearSpot(pic, cx + Math.round(W * 0.05), Math.round(hy * 0.14), 7, W * 0.09);
    paintMoon(pic, moon[0], moon[1], 7, noise);

    // ---- the far end: palms, a temple tower, a metro viaduct ----
    this.tower(pic, noise, cx - 3, syOf, f, 104, haze);
    for (let i = 0; i < 9; i++) { const z = 92 - i, X = (rand() * 2 - 1) * 26; palm(pic, noise, rand, sxOf(X, z), syOf(0, z), (11 + rand() * 7) * f / z, [lin('#2b4a33'), lin('#3f6440')], haze(z) * 0.9, z, (rand() - 0.5) * 0.6); }

    // ---- buildings ----
    const blocks = [-1, 1].map(() => { const l = []; let z = 3; while (z < END) { const w = 5 + rand() * 5, floors = 2 + Math.floor(rand() * 3.4 + (z > 30 ? 0 : 0.6)); l.push({ z0: z, z1: z + w, floors, h: 4 + floors * 3.1 + rand() * 0.8, c: (rand() * WALLS.length) | 0, bay: w / Math.max(2, Math.round(w / 2.1)), shut: rand() < 0.3, awn: rand() < 0.65, awc: (rand() * 4) | 0, tank: rand() < 0.5, k: (rand() * 999) | 0, set: rand() < 0.25 ? 0.3 : 0 }); z += w; } return l; });
    for (let x = 0; x < W; x++) {
      const side = x < cx ? 0 : 1, dx = Math.max(0.5, Math.abs(x + 0.5 - cx)), z = (hw * f) / dx;
      if (z > END) continue;
      const b = blocks[side].find((q) => z >= q.z0 && z < q.z1); if (!b) { continue; }
      const top = Math.max(0, Math.ceil(syOf(b.h, z))), bot = Math.min(H - 1, Math.floor(syOf(0, z)));
      for (let y = top; y <= bot; y++) { const Y = camY + ((hy - y) * z) / f; pic.set(x, y, this.wall(pic, noise, x, y, side, z, Y, b, haze(z), f / z), z); }
      // rooftop water tank
      if (b.tank) { const m = (b.z0 + b.z1) / 2; if (Math.abs(z - m) < 0.9) for (let y = Math.max(0, Math.ceil(syOf(b.h + 1.7, z))); y < top; y++) pic.set(x, y, lit(pic, x, y, 'metal', 1, lin('#20242c'), (z - m) * (side ? 1 : -1), 0.6, haze(z), { hz: 5 }), z); }
    }
    // the road, for now unlit: finish() makes it wet
    const road = new Uint8Array(W * H);
    for (let y = hy; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (pic.z[i] > 1e8) { const z = (camY * f) / (y - hy + 0.5); if (Math.abs(x + 0.5 - cx) * z / f <= hw + 0.2) { road[i] = 1; pic.px[i] = 0; } } }

    this.viaduct(pic, noise, W, sxOf, syOf, 44, haze);
    const things = [];
    // projecting signs
    const used = [];
    const taken = [], hung = [];
    for (let i = 0; i < 24; i++) {
      const side = i & 1, z = 7.4 + Math.pow(i / 24, 1.3) * 60 + rand() * 1.4;
      if (used.some((u) => u.side === side && Math.abs(u.z - z) < 1.5)) continue; used.push({ side, z });
      const word = WORDS[(i * 5 + seed) % WORDS.length], vert = rand() < (z < 13 ? 0.8 : 0.5) && word.length <= 6, col = Object.keys(NEON)[(rand() * 6) | 0];
      const spec = this.planSign({ side, z, word, vert, col, style: rand() < 0.3 ? 'blink' : rand() < 0.4 ? 'chase' : 'steady', Y: 3.5 + rand() * 2.8, k: i }, taken, sxOf, syOf, hw, f, W);
      if (spec) hung.push(spec), things.push({ z, draw: () => this.sign(pic, noise, spec, sxOf, syOf, hw, f, haze) });
    }
    // strings of coloured bulbs and sagging wires
    for (let i = 0; i < 6; i++) { const z = 9 + i * 9 + rand() * 3; things.push({ z, draw: () => this.wires(pic, sxOf, syOf, z, hw, 6.4 + rand() * 2.4, i % 2 === 0, rand, haze(z), i) }); }
    // street lamps
    for (let i = 0; i < 6; i++) { const z = 11 + i * 11, side = i % 2 ? 1 : -1; things.push({ z, draw: () => this.lamp(pic, sxOf, syOf, side * (hw - 0.9), z, f, haze(z)) }); }
    // people and autos
    const lane = [[-0.62, 9.6], [-0.5, 13], [0.66, 10.8], [0.25, 21], [-0.2, 27], [0.72, 17], [-0.74, 19]];
    lane.forEach(([u, z], i) => things.push({ z, draw: () => person(pic, noise, sxOf(u * hw, z), syOf(0, z), (1.72 * f) / z, i + seed, haze(z), z) }));
    things.push({ z: 14.5, draw: () => auto(pic, noise, sxOf(0.42 * hw, 14.5), syOf(0, 14.5), (2.0 * f) / 14.5, haze(14.5), 14.5) });
    things.push({ z: 33, draw: () => auto(pic, noise, sxOf(-0.35 * hw, 33), syOf(0, 33), (2.0 * f) / 33, haze(33), 33) });
    const clean = pic.px.slice(); // reflections of the walls must not include what hangs in front
    things.sort((a, b) => b.z - a.z).forEach((t) => t.draw());

    this.wet(pic, noise, W, H, hy, cx, f, camY, hw, road, haze, clean, hung.sort((a, b) => a.z - b.z));
    pic.overlays = [splashes(rand, road, W, H, hy), rain(rand, { density: 0.005, bases: 8 })];
    return pic;
  },

  wall(pic, noise, x, y, side, z, Y, b, hz, ppm) {
    const nx = side ? -0.85 : 0.85, u = (z - b.z0) / b.bay, bay = Math.floor(u), fu = u - bay, grime = noise.fbm(z * 1.3 + b.k, Y * 0.7, 4), streak = noise.fbm(z * 5 + b.k, Y * 0.35, 3);
    const face = (alb, tone, n = nx, up = 0.55, g = 'wall') => lit(pic, x, y, g, tone, alb, clamp(n + grime * 0.25, -1, 1), clamp(up + streak * 0.3 + grime * 0.2), hz, { hz: 5, soft: 0.6 });
    const col = WALLS[b.c], frac = (Y - 4) / 3.1, floor = Math.floor(frac), fv = frac - floor, rnd = noise.cell(b.k + bay * 7, floor * 13 + side * 31);
    if (Y < 4) {
      // shops
      if (Y < 0.35) return face(lin('#6b655c'), 'plinth', nx, 0.4);
      if (Y > 3.35) return Y > 3.9 ? face(lin('#4a4640'), 'ledge', nx, 0.2) : face([col[0] * 0.8, col[1] * 0.55, col[2] * 0.5], `band${b.c}`, nx, 0.7);
      const shut = b.shut || noise.cell(b.k + bay * 3, 5 + side) > 0.72;
      if (fu < 0.07 || fu > 0.93) return face(col, `w${b.c}`, nx, 0.45);
      if (shut) return face(lin('#6f7f86'), 'shutter', nx, fract(Y * 5) < 0.35 ? 0.2 : 0.7, 'metal');
      if (b.awn && Y > 2.55 - (fract(u * 2) - 0.5) * 0) { const c = [['#c23b2e', '#e8dcc0'], ['#2c7a62', '#e8dcc0'], ['#d08a1e', '#7a2f24'], ['#2f5fa0', '#e8dcc0']][b.awc]; const s = fract(u * 3) < 0.5 ? 0 : 1; return face(lin(c[s]), `aw${b.awc}${s}`, nx * 0.5, 0.95 - (3.35 - Y) * 0.5, 'cloth2'); }
      return this.shop(pic, noise, x, y, z, Y, b.k + bay, fu, hz);
    }
    if (Y > b.h - 0.9) return fract(z * 1.6) < 0.3 || Y > b.h - 0.2 || Y < b.h - 0.75 ? face(col, `w${b.c}`, nx, 0.8) : face([col[0] * 0.35, col[1] * 0.35, col[2] * 0.4], `d${b.c}`, nx, 0.2);
    if (fv < 0.07) return face([col[0] * 0.5, col[1] * 0.5, col[2] * 0.5], `d${b.c}`, nx, 0.25);
    // windows, some with a balcony or an air conditioner
    const bal = rnd > 0.62;
    if (bal && fv < 0.36 && fu > 0.1 && fu < 0.92) return fract(z * 4.2) < 0.4 || fv > 0.32 ? face(lin('#39424a'), 'rail', nx, 0.75, 'metal') : face([col[0] * 0.4, col[1] * 0.4, col[2] * 0.42], `d${b.c}`, nx, 0.2);
    if (fu > 0.24 && fu < 0.78 && fv > (bal ? 0.12 : 0.34) && fv < 0.84) {
      if (fu < 0.29 || fu > 0.73 || fv > 0.8 || Math.abs(fu - 0.51) < 0.02) return face(lin('#5b4636'), 'frame', nx, 0.6);
      const lampy = noise.cell(b.k + bay * 11 + 3, floor * 5 + side), g = Math.floor(lampy * 5);
      return this.window(pic, x, y, lampy > 0.42 ? g : 0, fv, hz);
    }
    if (rnd < 0.2 && fu > 0.79 && fv > 0.3 && fv < 0.5) return face(lin('#cfd2cc'), 'ac', nx, fract(Y * 7) < 0.4 ? 0.3 : 0.8, 'metal');
    if (fu > 0.95 && rnd < 0.5) return face(lin('#7a6a58'), 'pipe', nx * 0.4, 0.8);
    return face(col, `w${b.c}`, nx, 0.55);
  },

  window(pic, x, y, g, fv, hz) {
    const c = [[0, 0, 0], [1, 0.62, 0.24], [1, 0.5, 0.14], [0.65, 0.85, 1], [1, 0.72, 0.4]][g], h = dq(hz, 4, x, y, 2, 0.6);
    return pic.slot(`window:${g}:${h}`, () => { const Z = [0, 0, 0]; return (env, o) => {
      // people come home at different times and go to bed at different times
      const late = env.hour < 5 ? env.hour + 24 : env.hour, off = [0, 22.6, 25.2, 23.6, 27][g], on = g ? Math.max(env.lamps * (late > 12 ? smooth(off + 0.4, off, late) : 1), env.rain * 0.5 * env.day) : 0;
      hazeCol(env, Z);
      for (let q = 0; q < 3; q++) o[q] = lerp(env.mid[q] * 0.13 + 0.004, c[q] * 0.85, on * 0.9), o[q] = lerp(o[q], Z[q], (h / 3) * 0.7);
    }; }, { group: 'lamp', boost: 3 });
  },

  shop(pic, noise, x, y, z, Y, k, fu, hz) {
    const goods = noise.cell(Math.floor(z * 4.5) + k * 3, Math.floor(Y * 3.2)), shelf = fract(Y * 1.6) < 0.12, deep = clamp(1 - Math.abs(fu - 0.5) * 1.5) * (Y > 2.2 ? 1 : 0.75), warm = k % 3;
    const l = dq(clamp((shelf ? 0.15 : 0.3 + goods * 0.7) * (0.5 + deep * 0.6)), 5, x, y, 1), h = dq(hz, 3, x, y, 2, 0.6), hue = goods > 0.8 ? 1 : goods < 0.16 ? 2 : 0;
    return pic.slot(`shop:${warm}:${l}:${hue}:${h}`, () => { const Z = [0, 0, 0], C = [[1, 0.58, 0.2], [0.8, 0.95, 0.9], [1, 0.72, 0.36]][warm], T = [[1, 1, 1], [1, 0.35, 0.3], [0.3, 0.75, 0.6]][hue]; return (env, o) => {
      hazeCol(env, Z); const late = env.hour < 5.5 ? 0.12 : 1, v = (l / 4) * (0.3 + 0.7 * env.lamps) * late;
      for (let q = 0; q < 3; q++) o[q] = lerp(C[q] * T[q] * v * 0.95 + env.amb[q] * 0.06, Z[q], (h / 2) * 0.55);
    }; }, { group: 'lamp', boost: 1.5 });
  },

  // A tiered gateway tower, the kind that rises over every old town in the south.
  tower(pic, noise, cx, syOf, f, z, haze) {
    const TH = 40, C = [lin('#c98f5a'), lin('#5d8f8c'), lin('#b8605a'), lin('#d8c07a')];
    const y0 = Math.floor(syOf(TH, z)), y1 = Math.ceil(syOf(0, z));
    for (let y = Math.max(0, y0 - 8); y < y1; y++) {
      const t = (y - y0) / (y1 - y0), tiers = 8, k = Math.floor(t * tiers), ft = t * tiers - k, half = ((3.4 + 8.4 * (k + 1) / tiers) * (0.9 + 0.1 * ft)) * f / z;
      if (t < 0) { for (let i = -2; i <= 2; i++) if ((y0 - y) < 7 - Math.abs(i % 2) * 3) pic.set(cx + i * Math.max(2, Math.round(1.3 * f / z)), y, lit(pic, cx, y, 'gold', 0, lin('#e0a63a'), 0.2, 0.9, haze(z) * 0.7, { hz: 5 }), z); continue; }
      for (let dx = -Math.ceil(half); dx <= half; dx++) {
        const u = dx / half; if (Math.abs(u) > 1) continue;
        const x = cx + dx, niche = Math.abs(fract((dx / half) * (2.5 + k * 0.5) + 0.5) - 0.5), n = noise.cell(x, y);
        if (ft < 0.13) { pic.set(x, y, lit(pic, x, y, 'gold', 1, C[3], u, 0.9, haze(z) * 0.7, { hz: 5 }), z); continue; }
        const dark = niche < 0.14 && ft > 0.3; if (dark && Math.abs(u) < 0.25) { pic.set(x, y, pic.slot('lamp:temple', () => (env, o) => { for (let q = 0; q < 3; q++) o[q] = [1, 0.55, 0.15][q] * env.lamps * 0.8 + env.amb[q] * 0.08; }, { group: 'lamp' }), z); continue; }
        const c = n > 0.75 ? 2 : n > 0.5 ? 1 : 0;
        pic.set(x, y, lit(pic, x, y, 'tower', c, C[c], clamp(u * 0.9 + (niche - 0.25) * 1.6, -1, 1), dark ? 0.1 : 0.55 + (n - 0.5) * 0.5, haze(z) * 0.7, { hz: 5 }), z);
      }
    }
  },

  // A metro line crossing the street. The train is always painted; its windows
  // take turns.
  viaduct(pic, noise, W, sxOf, syOf, z, haze) {
    const C = lin('#8b8d90'), a = Math.round(syOf(12.4, z)), b = Math.round(syOf(10.6, z)), rail = Math.round(syOf(15.4, z)), pitch = 5, SEG = 7;
    for (let x = 0; x < W; x++) {
      if (pic.z[b * W + x] < z) continue;
      for (let y = rail; y <= b; y++) {
        if (y < 0 || pic.z[y * W + x] < z) continue;
        if (y >= a) { pic.set(x, y, lit(pic, x, y, 'concrete', 0, C, 0, y - a < 2 ? 0.95 : y > b - 2 ? 0.1 : 0.45, haze(z) * 0.7, { hz: 5 }), z); continue; }
        const row = y - rail, hgt = a - rail, win = row > hgt * 0.25 && row < hgt * 0.62, sg = Math.min(SEG - 1, Math.floor((x / W) * SEG)), p = x % pitch, base = pic.get(x, y);
        // body of the train: only there while it passes
        pic.set(x, y, pic.slot(`train:${base}:${sg}:${win ? p : 'b'}`, () => { const f = pic.slots[base].fn, Z = [0, 0, 0]; return (env, o) => {
          f(env, o); const t = fract(env.time / 19) * 3.2 - 0.4, at = (sg + 0.5) / SEG, in2 = smooth(at - 0.07, at + 0.07, t) * smooth(at + 1.12, at + 0.98, t);
          if (in2 <= 0) return; hazeCol(env, Z);
          const lit2 = win ? smooth(0.1, 0.4, Math.abs(fract(p / pitch - env.time * 1.6) - 0.5)) * (0.35 + 0.65 * env.lamps) : 0;
          for (let q = 0; q < 3; q++) o[q] = lerp(o[q], lerp(env.amb[q] * 0.4 + env.sun[q] * 0.2, Z[q], 0.25) * (1 - lit2) + [1, 0.86, 0.55][q] * lit2, in2);
        }; }, { group: 'train' }), z);
      }
    }
    for (const X of [-11, 11]) for (let x = Math.round(sxOf(X - 0.8, z)); x < sxOf(X + 0.8, z); x++) for (let y = b; y < syOf(0, z); y++) if (x >= 0 && x < W && pic.z[y * W + x] >= z) pic.set(x, y, lit(pic, x, y, 'concrete', 0, C, 0, 0.35, haze(z) * 0.7, { hz: 5 }), z);
  },

  neon(pic, col, style, p, k) {
    return pic.slot(`neon:${col}:${style}:${p}:${style === 'blink' ? k % 3 : 0}`, () => { const C = NEON[col]; return (env, o) => {
      const on = 0.35 + 0.65 * env.lamps; let v = 1;
      if (style === 'blink') { const t = fract(env.time / (2.6 + (k % 3) * 0.9) + (k % 3) * 0.3); v = t < 0.62 ? 1 : t < 0.66 ? 0.2 : t < 0.7 ? 0.9 : 0.1; }
      if (style === 'chase') v = 0.12 + 1.0 * pulse(env.time * 0.9, p / 4, 2);
      for (let q = 0; q < 3; q++) o[q] = (C[q] * 1.05 + 0.16 * v) * v * on + 0.02;
    }; }, { group: 'neon', boost: 2.5 });
  },

  // Decide where a sign hangs, nearest first, and drop it if it would crowd others.
  planSign(s, taken, sxOf, syOf, hw, f, W) {
    const { z, word, vert } = s, S = Math.max(1, Math.floor((0.09 * f) / z + 0.4)), cw = 6 * S, chh = 8 * S;
    const w = vert ? cw + 3 * S : word.length * cw + 3 * S, h = vert ? word.length * chh + 3 * S : 11 * S;
    const wallX = Math.round(sxOf(s.side ? hw : -hw, z)), gap = Math.max(1, Math.round((0.25 * f) / z)), x0 = s.side ? wallX - gap - w : wallX + gap;
    if (!vert && w > Math.abs(sxOf(hw, z) - sxOf(0, z)) * 0.62) return null;
    let y0 = Math.round(syOf(s.Y + (vert ? 3.2 : 1), z)); y0 = Math.max(6, y0);
    const r = { x0: x0 - 3, x1: x0 + w + 3, y0: y0 - 3, y1: y0 + h + 3 };
    if (x0 < 3 || x0 + w > W - 3 || y0 + h > syOf(2.7, z) || taken.some((t) => r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0)) return null;
    taken.push(r);
    return { ...s, S, cw, chh, w, h, wallX, gap, x0, y0 };
  },

  sign(pic, noise, s, sxOf, syOf, hw, f, haze) {
    const { z, word, vert, S, cw, chh, w, h, wallX, gap, x0, y0 } = s, dir = s.side ? -1 : 1;
    for (let i = 0; i <= gap; i++) for (const yy of [y0 + 2, y0 + h - 3]) pic.set(wallX + dir * i, yy, lit(pic, x0, yy, 'metal', 1, lin('#20242c'), 0, 0.5, haze(z), { hz: 5 }), z);
    glow(pic, x0 + w / 2, y0 + h / 2, Math.max(w, h) * 0.75 + 5 * S, NEON[s.col], { name: `n${s.col}`, strength: 0.28, levels: 4, fall: 1.5, on: (env) => 0.2 + 0.8 * env.lamps });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const edge = x < S || y < S || x >= w - S || y >= h - S; let on = false;
      if (vert) { const li = Math.floor((y - 2 * S) / chh); on = li >= 0 && li < word.length && letter(word[li], Math.floor((x - 2 * S) / S), Math.floor((y - 2 * S - li * chh) / S)); }
      else { const li = Math.floor((x - 2 * S) / cw); on = li >= 0 && li < word.length && letter(word[li], Math.floor((x - 2 * S - li * cw) / S), Math.floor((y - 2 * S) / S)); }
      const px = x0 + x, py = y0 + y;
      if (edge) { const p = s.style === 'chase' ? Math.floor((x + y) / (2 * S)) % 4 : 0; pic.set(px, py, this.neon(pic, s.style === 'chase' ? 'amber' : s.col, s.style === 'chase' ? 'chase' : 'steady', p, s.k), z); }
      else if (on) pic.set(px, py, this.neon(pic, s.col, s.style === 'blink' ? 'blink' : 'steady', 0, s.k), z);
      else pic.set(px, py, pic.slot(`board:${s.col}`, () => { const C = NEON[s.col]; return (env, o) => { for (let q = 0; q < 3; q++) o[q] = env.amb[q] * 0.07 + env.sun[q] * 0.03 + C[q] * 0.045 * env.lamps + 0.004; }; }, { group: 'board' }), z);
    }
  },

  wires(pic, sxOf, syOf, z, hw, Y, bulbs, rand, hz, k) {
    const x0 = sxOf(-hw, z), x1 = sxOf(hw, z), y0 = syOf(Y + rand() * 1.4, z), y1 = syOf(Y + rand() * 1.4, z), sag = syOf(Y - 1.3, z) - syOf(Y, z);
    const n = Math.round(x1 - x0), gap = Math.max(3, Math.round((0.55 * (x1 - x0)) / (2 * hw)));
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = Math.round(x0 + i), y = Math.round(lerp(y0, y1, t) + Math.sin(t * Math.PI) * sag);
      if (x < 0 || x >= pic.w || y < 0 || pic.z[y * pic.w + x] < z) continue;
      pic.set(x, y, lit(pic, x, y, 'wire', 0, lin('#15161a'), 0, 0.4, hz * 0.8, { hz: 5 }), z);
      if (bulbs && i % gap === 0) {
        const c = ['pink', 'amber', 'green', 'cyan'][(i / gap) % 4], s = z < 20 ? 2 : 1;
        for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) pic.set(x + a, y + 1 + b, pic.slot(`neon:bulb:${c}`, () => { const C = NEON[c], p = ['pink', 'amber', 'green', 'cyan'].indexOf(c) / 4; return (env, o) => { const v = (0.15 + 0.95 * pulse(env.time * 0.35, p, 2)) * (0.3 + 0.7 * env.lamps); for (let q = 0; q < 3; q++) o[q] = C[q] * v + 0.05 * v + 0.01; }; }, { group: 'neon', boost: 4 }), z);
      }
    }
  },

  lamp(pic, sxOf, syOf, X, z, f, hz) {
    const x = Math.round(sxOf(X, z)), y0 = Math.round(syOf(0, z)), y1 = Math.round(syOf(6.6, z)), w = Math.max(1, Math.round((0.13 * f) / z)), arm = Math.round((1.5 * f) / z) * (X > 0 ? -1 : 1);
    for (let y = y1; y <= y0; y++) for (let i = 0; i < w; i++) pic.set(x + i, y, lit(pic, x + i, y, 'metal', 1, lin('#20242c'), w > 1 ? (i / (w - 1)) * 2 - 1 : 0, 0.5, hz, { hz: 5 }), z);
    line(x, y1, x + arm, y1 - Math.round(Math.abs(arm) * 0.25), (px, py) => { for (let i = 0; i < w; i++) pic.set(px, py + i, lit(pic, px, py, 'metal', 1, lin('#20242c'), 0, 0.7, hz, { hz: 5 }), z); });
    const hx = x + arm, hy2 = y1 - Math.round(Math.abs(arm) * 0.25) + w, s = Math.max(1, Math.round((0.3 * f) / z));
    glow(pic, hx, hy2, (4.4 * f) / z, [1, 0.5, 0.12], { name: 'sodium', skip: 'metal', strength: 0.42, levels: 5, fall: 2 });
    for (let a = -s; a <= s; a++) for (let b = 0; b < Math.max(1, s * 0.45); b++) pic.set(hx + a, hy2 + b, pic.slot('lamp:sodium', () => (env, o) => { const v = env.lamps; for (let q = 0; q < 3; q++) o[q] = [1, 0.7, 0.3][q] * (0.12 + v); }, { group: 'lamp', boost: 6 }), z);
  },

  // Wet asphalt: an exact mirror in the puddles, a long smear everywhere else.
  wet(pic, noise, W, H, hy, cx, f, camY, hw, road, haze, clean, hung) {
    const src = pic.px.slice(), zb = pic.z;
    const at = (x, y) => clean[clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)];
    const mirrorAt = (x, y) => {
      // the wall (or the far end) this ray meets after bouncing off the road
      const z = Math.min(96, (hw * f) / Math.max(0.5, Math.abs(x + 0.5 - cx))), Y = ((y - hy) * z) / f - camY;
      return Math.round(hy + ((camY - Math.max(0, Y)) * f) / z);
    };
    for (let y = hy; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!road[i] || pic.px[i] !== 0) continue;
      const z = (camY * f) / (y - hy + 0.5), X = ((x + 0.5 - cx) * z) / f, near = (y - hy) / (H - hy);
      const pud = noise.fbm(X / 2.4 + 9, z / 5.5, 4) + smooth(0.6, 1, Math.abs(X) / hw) * 0.22, puddle = pud > 0.1;
      const j = noise.n2(x / (3 + near * 5), y / (0.8 + near * 1.6));
      let ry = mirrorAt(x, y), rx = x + Math.round(j * (puddle ? 1 + near * 3 : 2 + near * 5));
      if (!puddle) ry -= Math.round((noise.cell(x, y) - 0.35) * (10 + near * 44) * (0.5 + 0.5 * noise.n2(x / 2, 3)));
      // things standing on the road reflect straight down from their feet
      let stands = false;
      for (let k = 1; k < (y - hy) * 0.9 && k < 90; k++) { const q = y - k; if (q < hy) break; if (!road[q * W + x] || src[q * W + x]) { if (zb[q * W + x] < 90 && Math.abs(((x + 0.5 - cx) * zb[q * W + x]) / f) < hw - 0.3) { ry = q - k + 1; stands = true; } break; } }
      let base = src[clamp(ry, 0, H - 1) * W + clamp(rx, 0, W - 1)], tries = 0;
      if (!stands) {
        base = at(rx, ry); while (base === 0 && tries++ < 40) base = at(rx, ry -= 2);
        // a hanging sign reflects straight below itself, at its own depth
        const smear = puddle ? 0 : Math.round((noise.cell(x, y) - 0.5) * (8 + near * 30));
        for (const g of hung) { if (g.z < z) continue; const yy = Math.round(2 * hy + (2 * camY * f) / g.z - y) + smear; if (rx >= g.x0 && rx < g.x0 + g.w && yy >= g.y0 && yy < g.y0 + g.h) { base = src[yy * W + rx]; break; } }
      }
      const hz = dq(haze(z), 4, x, y, 2, 0.8), grain = dq(clamp(0.5 + noise.fbm(X * 3, z * 1.4, 3) * 0.9), 3, x, y, 0);
      const line2 = Math.abs(X) < 0.09 && fract(z / 5) < 0.5 ? 1 : 0;
      pic.px[i] = road2(pic, base, puddle ? 2 : grain === 2 ? 1 : 0, grain, hz, line2);
    }
  },
};

function road2(pic, base, wet, grain, hz, mark) {
  const b = pic.slots[base], hot = ['neon', 'lamp', 'train', 'glow'].includes(b.group);
  return pic.slot(`road:${base}:${wet}:${grain}:${hz}:${mark}`, () => {
    const f = b.fn, L = [0, 0, 0], Z = [0, 0, 0], A = mark ? [0.5, 0.48, 0.42] : [0.05, 0.052, 0.06].map((v) => v * (0.7 + grain * 0.35)), k = [0.2, 0.36, 0.72][wet];
    return (env, o) => {
      f(env, o); light(env, 0, 0.9, L); hazeCol(env, Z);
      for (let q = 0; q < 3; q++) o[q] = lerp(o[q] * k * (0.6 + 0.4 * env.rain) + A[q] * L[q], Z[q], (hz / 3) * 0.7);
    };
  }, { group: hot ? 'neon' : 'road' });
}

// Rings where drops land in the wet.
function splashes(rand, road, W, H, hy) {
  return {
    kind: 'splash', bases: 6, budget: 24, tol: 0.09, only: ['road'],
    make: (f, p) => (env, o) => { f(env, o); if (env.rain <= 0) return; const v = pulse(env.time * 1.1, p / 4, 4) * env.rain * 0.42; for (let c = 0; c < 3; c++) o[c] = lerp(o[c], env.mid[c] * 0.9 + env.amb[c] * 0.5 + 0.03 * env.lamps, v); },
    scatter(w, h, put) {
      for (let i = 0; i < 330 * (W / 640 + 0.3); i++) {
        const y = hy + Math.pow(rand(), 0.7) * (H - hy), x = rand() * W, near = (y - hy) / (H - hy), off = (rand() * 4) | 0;
        for (let p = 0; p < 4; p++) { const r = (0.6 + p) * (0.5 + near * 2); const n = Math.ceil(r * 5); for (let a = 0; a < n; a++) { const t = (a / n) * Math.PI * 2, px = Math.round(x + Math.cos(t) * r), py = Math.round(y + Math.sin(t) * r * 0.36); if (px >= 0 && px < w && py > hy && py < h && road[py * w + px]) put(px, py, (p + off) % 4); } }
      }
    },
  };
}

const UMB = ['#b3352c', '#2d6aa8', '#d79a24', '#3a7f5c', '#23252c', '#a8447a'].map(lin), CLOTH = ['#3a3f58', '#7d3f3a', '#4a6a58', '#6a5a78', '#b59a6a'].map(lin), SKIN = lin('#7a4f36');
function person(pic, noise, x, y, h, k, hz, z) {
  const P = (dx, dy, alb, tone, nx, up) => { const px = Math.round(x + dx), py = Math.round(y - dy); if (px >= 0 && py >= 0 && px < pic.w && py < pic.h) pic.set(px, py, lit(pic, px, py, 'people', tone, alb, clamp(nx, -1, 1), up, hz, { hz: 5, soft: 0.5 }), z); };
  const c = CLOTH[k % 5], c2 = CLOTH[(k * 3 + 1) % 5], u = UMB[(k * 7) % 6], w = h * 0.092;
  for (let j = 0; j < h; j++) {
    const t = j / h;
    if (t < 0.46) { for (const s of [-1, 1]) for (let i = -w * 0.42; i <= w * 0.42; i++) P(s * w * 0.5 + i, j, t < 0.05 ? [0.02, 0.02, 0.02] : c2, t < 0.05 ? 'shoe' : `c${(k * 3 + 1) % 5}`, i / (w * 0.42) * 0.8, 0.45); }
    else if (t < 0.8) { const ww = w * (1.05 + (t > 0.7 ? -(t - 0.7) * 2.4 : 0)); for (let i = -ww; i <= ww; i++) P(i, j, c, `c${k % 5}`, i / ww, 0.4 + t * 0.4); }
    else if (t < 0.97) { const r = h * 0.062, dy = (t - 0.885) * h, ww = Math.sqrt(Math.max(0, r * r * 1.7 - dy * dy)); for (let i = -ww; i <= ww; i++) P(i, j, t > 0.88 ? [0.01, 0.01, 0.012] : SKIN, t > 0.88 ? 'hair' : 'skin', i / (ww + 0.01), 0.6); }
  }
  // umbrella
  const uy = h * 0.98, R = h * 0.36, ox = w * (k % 2 ? 0.7 : -0.7);
  for (let j = h * 0.55; j < uy; j++) P(ox, j, [0.03, 0.03, 0.03], 'shoe', 0, 0.6);
  for (let dy = 0; dy < R * 0.62; dy++) { const ww = R * Math.sqrt(1 - Math.pow(dy / (R * 0.62), 2)); for (let i = -ww; i <= ww; i++) { const rib = Math.abs(fract((i / ww) * 2 + 0.5) - 0.5); if (dy < 1.5 && rib > 0.36) continue; P(ox + i, uy + dy, u, `u${(k * 7) % 6}`, (i / ww) * 0.95, 0.35 + (dy / (R * 0.62)) * 0.6 + (rib < 0.06 ? -0.3 : 0)); } }
}

// An auto-rickshaw seen from the front.
function auto(pic, noise, x, y, h, hz, z) {
  const YEL = lin('#e2ae1c'), GRN = lin('#2f7a4a'), BLK = lin('#17181c'), hw = h * 0.36;
  for (let j = 0; j < h; j++) for (let i = -Math.ceil(hw * 1.1); i <= hw * 1.1; i++) {
    const v = j / h, u = i / hw, px = Math.round(x + i), py = Math.round(y - j); if (px < 0 || px >= pic.w || py < 0) continue;
    const half = v < 0.12 ? 0 : v < 0.52 ? 0.86 + (v - 0.12) * 0.3 : v < 0.86 ? 0.98 - (v - 0.52) * 0.28 : 0.88 * Math.sqrt(Math.max(0, 1 - Math.pow((v - 0.86) / 0.14, 2.4)));
    const put = (alb, tone, nx = u * 0.8, up = 0.5) => pic.set(px, py, lit(pic, px, py, 'auto', tone, alb, clamp(nx, -1, 1), up, hz, { hz: 5, soft: 0.5 }), z);
    if (v < 0.17 && Math.abs(u) < 0.13) { put(BLK, 'k', u * 5, 0.4); continue; }
    if (v < 0.14 && Math.abs(Math.abs(u) - 0.78) < 0.1) { put(BLK, 'k', 0, 0.3); continue; }
    if (Math.abs(u) > half) continue;
    if (v > 0.8) { put(YEL, 'y', u * 0.9, 0.55 + (v - 0.8) * 2.2); continue; }
    if (v > 0.5 && Math.abs(u) < half - 0.1) {
      if (v > 0.74 || Math.abs(u) < 0.02) { put(BLK, 'k', 0, 0.5); continue; }
      const wiper = Math.abs((v - 0.5) * 1.6 - (u + 0.3) * 0.7) < 0.03;
      pic.set(px, py, wiper ? lit(pic, px, py, 'auto', 'k', BLK, 0, 0.5, hz, { hz: 5 }) : pic.slot(`glass:${dq(v * 1.6 - 0.8 + u * 0.2, 3, px, py, 1)}`, () => { const s = v * 0.3; return (env, o) => { for (let q = 0; q < 3; q++) o[q] = env.mid[q] * (0.06 + s) + env.lamps * [0.03, 0.02, 0.012][q]; }; }, { group: 'auto' }), z); continue;
    }
    if (v > 0.46 && v <= 0.5) { put(BLK, 'k', 0, 0.8); continue; }
    put(v > 0.3 ? GRN : YEL, v > 0.3 ? 'g' : 'y', u * 0.8, 0.4 + v * 0.6);
  }
  const ly = y - h * 0.36, r = Math.max(1, h * 0.05);
  glow(pic, x, ly, h * 0.85, [1, 0.8, 0.45], { name: 'head', strength: 0.5, levels: 5, fall: 2.2 });
  for (let a = -Math.ceil(r); a <= r; a++) for (let b = -Math.ceil(r); b <= r; b++) if (a * a + b * b <= r * r + 0.6) pic.set(Math.round(x + a), Math.round(ly + b), pic.slot('lamp:head', () => (env, o) => { for (let q = 0; q < 3; q++) o[q] = [1, 0.92, 0.7][q] * (0.3 + env.lamps * 0.9); }, { group: 'lamp', boost: 6 }), z);
}
export { bayer, moonEyes };
