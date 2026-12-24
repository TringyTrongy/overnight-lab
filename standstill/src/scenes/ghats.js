// A valley in the Western Ghats: an escarpment, a waterfall, a lake.
import { Picture, dq } from '../picture.js';
import { makeNoise, rng, clamp, lerp, smooth, fract, bayer } from '../noise.js';
import { renderTerrain, project } from '../terrain.js';
import { paintWater } from '../water.js';
import { broadleaf, clump, house, birds, fireflies, smoke, glow, windowSlot, palm } from '../props.js';
import { lin, lit, light, hazeCol, paintSky, paintSuns, paintStars, paintClouds, paintMoon, clearSpot, rain, pulse } from '../surface.js';

const FOREST = [lin('#3f6b34'), lin('#5b8a3a'), lin('#2f5540')];
const GRASS = [lin('#86a844'), lin('#a3b552')];
const ROCK = [lin('#8a7a70'), lin('#6c5f60')];

export const ghats = {
  title: 'Shola falls', seed: 7,
  paint(W, H, seed) {
    const pic = new Picture(W, H), noise = makeNoise(seed), rand = rng(seed * 77 + 5);
    const tall = H > W;
    const hy = Math.round(H * (tall ? 0.56 : 0.6));
    const cam = { x: 0, y: 24, cx: W * 0.5, hy, f: tall ? H * 0.75 : H * 1.15 };
    const xf = (tall ? 10 : 70) + (rand() - 0.5) * 50, zf = 520;

    const height = (X, Z) => {
      const xc = Math.sin(Z / 190 + seed) * 22 * smooth(30, 200, Z) + (X > 0 ? 0 : 0);
      const wx = X + noise.n2(X / 130, Z / 130) * 34;
      const d = Math.abs(wx - xc);
      const half = 95 + 40 * noise.n2(Z / 160, 4.4);
      // valley sides
      let y = -7 + smooth(half * 0.55, half * 4.6, d) * 170;
      const r = noise.ridged(X / 420 + 7, Z / 420, 6);
      y += smooth(half * 0.8, half * 3.2, d) * (r - 0.42) * 170;
      y += noise.fbm(X / 60, Z / 60, 4) * 7 * smooth(half * 0.4, half, d);
      // the escarpment across the back, notched where the river leaves it
      const notch = Math.exp(-Math.pow((X - xf) / 42, 2));
      const edge = zf + noise.fbm(X / 130, 2.2, 4) * 110 + notch * 26;
      const lip = 142 + noise.fbm(X / 170, 8.8, 4) * 60 - notch * 22;
      const c1 = smooth(edge - 26, edge, Z) * 0.62 + smooth(edge + 8, edge + 34, Z) * 0.38;
      const talus = smooth(edge - 130, edge - 10, Z) * 34 * (1 - notch * 0.8);
      const plateau = lip + noise.fbm(X / 90, Z / 90, 4) * 16 + smooth(edge, 1500, Z) * 40;
      y = lerp(Math.max(y, y * 0.6 + talus), Math.max(y, plateau), c1);
      // far ranges
      const far = smooth(1300, 3000, Z);
      if (far > 0) y = lerp(y, noise.ridged(X / 1500 + seed, Z / 1500, 6) * 1050 + 60, far);
      return y;
    };

    paintSky(pic, W, hy, noise);
    paintStars(pic, W, hy, noise, rand);
    paintClouds(pic, W, hy, noise, { cover: 0.12, at: 0.55 });
    paintSuns(pic, W, hy);
    const moon = clearSpot(pic, Math.round(W * 0.42), Math.round(hy * 0.2), 9, W * 0.2);
    paintMoon(pic, moon[0], moon[1], 9, noise);

    const mistAt = (X, Y, Z) => {
      const base = clamp(1 - Math.exp(-Z / 2600)) * 0.95;
      const low = Math.exp(-Math.max(0, Y) / 34) * smooth(150, 700, Z) * (0.35 + 0.5 * noise.fbm(X / 150, Z / 150 + Y / 30, 4));
      const spray = Math.exp(-(Math.pow((X - xf) / 38, 2) + Math.pow(Y / 30, 2))) * smooth(zf - 120, zf - 40, Z) * (Z < zf + 80 ? 1 : 0) * 0.65;
      return clamp(base + Math.max(0, low) + spray);
    };

    renderTerrain(pic, cam, height, (x, y, X, Y, Z, nx, up, nz) => {
      const steep = 1 - up;
      const hz = mistAt(X, Y, Z);
      const n = noise.fbm(X / 9, Y / 5 + Z / 9, 3);
      if (Z < 1300 && steep > 0.44 + n * 0.25) {
        // strata
        const s = noise.fbm(X / 60, Y / 3.2, 3) + n * 0.5;
        const crack = noise.fbm(X / 3.4, Y / 22, 3);
        return lit(pic, x, y, 'rock', s > 0 ? 0 : 1, ROCK[s > 0 ? 0 : 1], clamp(nx * 1.3 + n * 0.9), clamp(0.35 + up * 0.5 + crack * 0.7), hz);
      }
      const t = noise.fbm(X / 30, Z / 30, 3);
      if (Z < 1300 && t > 0.16 && steep < 0.2) return lit(pic, x, y, 'grass', n > 0 ? 0 : 1, GRASS[n > 0 ? 0 : 1], clamp(nx * 1.8 + n * 0.5, -1, 1), clamp(up * 0.9 + n * 0.3), hz);
      const k = noise.fbm(X / 4.5, Z / 6 + Y / 4, 2), v = k > 0.12 ? 1 : k < -0.2 ? 2 : 0;
      return lit(pic, x, y, 'forest', v, FOREST[v], clamp(nx * 1.7 + k * 1.1, -1, 1), clamp(up * 0.75 + k * 0.7), hz);
    });

    const shore = this.falls(pic, cam, noise, rand, xf, zf);
    this.woods(pic, cam, noise, rand, height, mistAt);
    birds(pic, (t) => [W * (0.86 - t * 0.7), hy * (0.42 - 0.18 * Math.sin(t * 2.6)) + Math.sin(t * 17) * 2], 11);
    paintWater(pic, cam, noise, { moonX: (moon[0] / W) * 2 - 1 });
    this.foreground(pic, noise, rand, W, H, hy);
    pic.overlays = [rain(rand)];
    return pic;
  },

  // White water: every pixel knows how long a drop takes to reach it.
  falls(pic, cam, noise, rand, xf, zf) {
    const { w, h, px, z } = pic, N = 12;
    const H0 = [0, 0, 0];
    const slot = (p, s, hz, wet) => pic.slot(`falls:${p}:${s}:${hz}:${wet}`, () => (env, o) => {
      const v = pulse(env.time * 0.85, p / N, 1.6), b = [0.34, 0.62, 0.95][s] * (0.62 + 0.55 * v);
      hazeCol(env, H0);
      for (let c = 0; c < 3; c++) {
        const lightc = env.amb[c] * 0.85 + env.sun[c] * (0.35 + 0.5 * env.sy) + env.moon[c] * 1.3;
        o[c] = lerp(b * lightc * [0.92, 0.98, 1.05][c], H0[c], hz / 4 * 0.6);
      }
    }, { group: 'falls' });
    const drop = (X, width, z0, z1, k, wetOnly) => {
      const sx = Math.round(cam.cx + (X / ((z0 + z1) / 2)) * cam.f);
      if (sx < 2 || sx > w - 3) return null;
      let top = 0; while (top < h && !(z[top * w + sx] > z0 && z[top * w + sx] < z1)) top++;
      let bot = top; while (bot < h - 1 && px[bot * w + sx] !== 0 && z[bot * w + sx] > z0 - 160) bot++;
      if (bot - top < 20) return null;
      const L = bot - top;
      for (let y = top; y < bot; y++) {
        const t = (y - top) / L, ledge = Math.floor(noise.fbm(3.3 + X, y / 26, 2) * 5);
        const half = width * (0.5 + 0.55 * t + 0.25 * noise.n2(X, y / 11)), c = sx + ledge * 0.5 * t + noise.n2(X + 9, y / 24) * width * 0.4;
        for (let x = Math.floor(c - half); x <= c + half; x++) {
          const u = (x - c) / (half + 0.4), st = noise.n2(x / 1.3 + X, y / 40) * 0.5 + 0.5;
          if (Math.abs(u) > 0.55 && noise.n2(x / 1.7, y / 5) > 0.35) continue;
          const p = Math.floor(fract(Math.sqrt(y - top + 1) * 1.05 + noise.cell(x, 7) * 0.9 + noise.n2(x / 3, y / 13) * 0.35) * N);
          const s = dq(clamp(st * 1.1 - Math.abs(u) * 0.35 + t * 0.15), 3, x, y, 0), i = y * w + x;
          if (x < 0 || x >= w || px[i] === 0) continue;
          if (wetOnly) {
            const base = px[i], f = pic.slots[base].fn, g = pic.slots[slot(p, s, 1, 0)].fn;
            px[i] = pic.slot(`falls:wet:${base}:${p}:${s}`, () => { const q = [0, 0, 0]; return (env, o) => { f(env, o); if (env.rain <= 0) return; g(env, q); for (let c = 0; c < 3; c++) o[c] = lerp(o[c], q[c], env.rain * 0.85); }; }, { group: 'falls', boost: 0.5 });
          } else px[i] = slot(p, s, dq(0.1 + t * 0.35, 5, x, y, 2), 0);
        }
      }
      return [sx, top, bot];
    };
    const main = drop(xf, cam.f * 0.021, zf - 70, zf + 160, 1);
    for (const dx of [-265, -190, -95, 95, 170, 240]) if (rand() < 0.8) drop(xf + dx + rand() * 30, 1.2 + rand(), zf - 160, zf + 200, 1, true);
    if (main) {
      // spray where it lands
      const [sx, , by] = main, R = cam.f * 0.12;
      for (let y = Math.floor(by - R * 0.8); y < by + 1; y++) for (let x = Math.floor(sx - R * 1.4); x < sx + R * 1.4; x++) {
        if (x < 0 || x >= w || y < 0) continue;
        const i = y * w + x; if (px[i] === 0) continue;
        const d = Math.hypot((x - sx) / 1.4, (y - by) * 1.25) / R, n = noise.fbm(x / 13, y / 9, 3);
        const l = dq(clamp((1 - d) * 1.1 + n * 0.45 * (1 - d)), 5, x, y, 1);
        if (!l) continue;
        const p = Math.floor(fract(n * 1.6 + (by - y) / 30) * 8), base = px[i], f = pic.slots[base].fn;
        px[i] = pic.slot(`falls:spray:${base}:${l}:${p}`, () => { const q = [0, 0, 0]; return (env, o) => {
          f(env, o); hazeCol(env, q);
          const v = (l / 4) * (0.5 + 0.4 * pulse(env.time * 0.16, p / 8, 1));
          for (let c = 0; c < 3; c++) o[c] = lerp(o[c], q[c] * 0.7 + env.amb[c] * 0.5 + env.sun[c] * 0.18 + env.moon[c] * 0.6, v);
        }; }, { group: 'falls' });
      }
    }
    return main;
  },

  // Trees along the shore and up the slopes, far to near, and a house with a lamp.
  woods(pic, cam, noise, rand, height, mistAt) {
    const T = [lin('#345c2c'), lin('#527c35')], list = [];
    for (let i = 0; i < 900; i++) {
      const Z = 70 + Math.pow(rand(), 0.8) * 440, X = (rand() * 2 - 1) * Z * (cam.cx / cam.f) * 1.05, Y = height(X, Z);
      if (Y < 0.8 || Y > 70) continue;
      const grove = noise.fbm(X / 55, Z / 55, 2) + Math.exp(-Y / 7) * 0.5;
      if (grove < 0.12) continue;
      list.push([X, Y, Z]);
    }
    list.sort((a, b) => b[2] - a[2]);
    for (const [X, Y, Z] of list) {
      const [sx, sy] = project(cam, X, Y, Z), size = (7 + rand() * 7) / Z * cam.f, hz = mistAt(X, Y + 6, Z);
      if (sx < -20 || sx > pic.w + 20) continue;
      if (rand() < 0.16) palm(pic, noise, rand, sx, sy + 1, size * 1.6, T, hz, Z - 2, (rand() - 0.5) * 0.5);
      else {
        for (let j = 0; j < size * 0.45; j++) pic.set(Math.round(sx), Math.round(sy - j), lit(pic, sx, sy, 'bark', 0, lin('#5a4638'), 0, 0.3, hz, { hz: 5 }), Z - 2);
        const sd = (rand() * 99) | 0;
        clump(pic, noise, sx, sy - size * 0.62, size * 0.42, T, 'wood', hz, Z - 2, sd, 0.85, 1.7);
        clump(pic, noise, sx + (rand() - 0.5) * size * 0.5, sy - size * 0.9, size * 0.28, T, 'wood', hz, Z - 2, sd + 3, 0.85, 1.7);
      }
    }
    // the house: the flattest dry spot on the right bank
    let best = null, bs = 1e9;
    for (let i = 0; i < 1500; i++) {
      const Z = 130 + rand() * 170, X = Z * (cam.cx / cam.f) * (0.25 + rand() * 0.6), Y = height(X, Z);
      if (Y < 4 || Y > 26) continue;
      const slope = Math.abs(height(X + 7, Z) - height(X - 7, Z)) + Math.abs(height(X, Z + 6) - height(X, Z - 6)) * 0.4 + Y * 0.3;
      const [sx, sy] = project(cam, X, Y, Z), i0 = Math.round(sy - 3) * pic.w + Math.round(sx);
      if (Math.abs(pic.z[i0] - Z) > 40) continue;
      if (slope < bs) { bs = slope; best = [sx, sy, Z]; }
    }
    if (best) {
      const [sx, sy, Z] = best, s = clamp((16 / Z) * cam.f, 14, 60);
      const win = windowSlot(pic, 'home', [1.0, 0.62, 0.2], { flick: 0.4 });
      const [wx, wy] = house(pic, noise, Math.round(sx - s / 2), Math.round(sy + 2), s, 0.04, Z - 12, win);
      glow(pic, wx, wy, s * 1.1, [1, 0.5, 0.14], { strength: 0.35 });
      smoke(pic, noise, sx + s * 0.25, sy - s * 0.8, 46, { drift: -18 });
    }
  },

  foreground(pic, noise, rand, W, H, hy) {
    const near = [lin('#2c4a26'), lin('#42652b')], z = 1;
    const bank = (x) => H - (W * 0.16) * Math.pow(clamp(1 - x / (W * 0.46)), 1.3) - noise.fbm(x / 30, 1, 3) * 5 - 2;
    for (let x = 0; x < W; x++) for (let y = Math.max(0, Math.floor(bank(x))); y < H; y++) {
      const n = noise.fbm(x / 1.8, y / 7, 2) * 0.8 + noise.fbm(x / 19, y / 9, 2) * 0.7, d = (y - bank(x)) / 20;
      pic.set(x, y, lit(pic, x, y, 'bank', n > 0 ? 1 : 0, near[n > 0 ? 1 : 0], clamp(0.3 + n * 1.4, -1, 1), clamp(0.9 - d * 0.6 + n * 0.6), 0, { soft: 0.5 }), z);
    }
    // grass blades along the edge
    for (let i = 0; i < W * 0.55; i++) {
      const x = rand() * W * 0.5, y = bank(x) + rand() * 9, L = 4 + rand() * 9, a = (rand() - 0.5) * 0.7;
      for (let j = 0; j < L; j++) { const t = j / L; pic.set(Math.round(x + a * j + a * t * 3), Math.round(y - j), lit(pic, x, y - j, 'bank', 1, near[1], a * 1.4, 0.4 + t * 0.6, 0, { soft: 0.4 }), z); }
    }
    broadleaf(pic, noise, rand, Math.round(W * 0.07), Math.round(bank(W * 0.07) + 8), Math.min(H * 0.66, W * 0.62), near, 'leaf', 0, 0.5, { lean: 0.1 });
    const flies = [];
    for (let i = 0; i < 34; i++) flies.push([Math.round(rand() * W * 0.55), Math.round(H * 0.7 + rand() * H * 0.26)]);
    fireflies(pic, rand, flies);
  },
};
