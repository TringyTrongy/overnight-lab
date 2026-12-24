// A frozen lake under a big mountain. Snow by weather, aurora by night.
import { Picture, dq } from '../picture.js';
import { makeNoise, rng, clamp, lerp, smooth, fract, bayer } from '../noise.js';
import { renderTerrain, project } from '../terrain.js';
import { paintWater } from '../water.js';
import { conifer, house, smoke, glow, windowSlot, line, SNOW } from '../props.js';
import { lin, lit, light, moonEyes, paintSky, paintSuns, paintStars, paintClouds, paintMoon, clearSpot, snow, pulse } from '../surface.js';

const ROCK = [lin('#5d5a68'), lin('#7b7076')], PINE = [lin('#1f3a35'), lin('#35564a')];

export const tarn = {
  title: 'Frozen lake', seed: 4,
  paint(W, H, seed) {
    const pic = new Picture(W, H), noise = makeNoise(seed), rand = rng(seed * 91 + 3), tall = H > W;
    const hy = Math.round(H * (tall ? 0.6 : 0.66)), cam = { x: 0, y: 15, cx: W * 0.5, hy, f: tall ? H * 0.8 : H * 1.2 };
    const xp = (rand() - 0.5) * (tall ? 200 : 700) + (tall ? 0 : 260), zp = 2300, side = xp > 0 ? 1 : -1;

    const height = (X, Z) => {
      const wx = X + noise.n2(X / 160, Z / 160) * 30;
      const shore = 330 + noise.fbm(X / 170, 3.3, 3) * 90 - Math.abs(X) * 0.1;
      let y = -4 + smooth(shore, shore + 260, Z) * 26 + noise.fbm(X / 70, Z / 70, 4) * 7 * smooth(shore - 30, shore + 120, Z);
      const bank = smooth(150, 340, wx * -side - Z * 0.12); // near bank, on the side away from the peak
      y += bank * 70 * (0.7 + 0.5 * noise.fbm(X / 60, Z / 60, 3));
      const r = noise.ridged(X / 760 + 3, Z / 760, 7, 0.52);
      const foot = smooth(620, 1900, Z);
      y += foot * (r * 560 - 60);
      const d = Math.hypot((X - xp) * 0.92, (Z - zp) * 0.8), a = Math.atan2(Z - zp, X - xp);
      const spur = 1 + 0.16 * Math.cos(a * 4 + 0.6 + noise.n2(d / 260, a) * 1.4);
      const cone = clamp(1 - d / (1180 * spur));
      y = Math.max(y, y * 0.55 + Math.pow(cone, 1.5) * 930 + cone * (r - 0.4) * 360);
      return y;
    };

    paintSky(pic, W, hy, noise, { en: 15, xn: 3 });
    paintStars(pic, W, hy, noise, rand, { density: 0.008, milky: false });
    paintClouds(pic, W, hy, noise, { cover: 0.06, at: 0.72, scale: 190, fall: 0.8 });
    paintSuns(pic, W, hy, 23, 5);
    const moon = clearSpot(pic, Math.round(W * (side > 0 ? 0.17 : 0.83)), Math.round(hy * 0.2), 8, W * 0.12);
    paintMoon(pic, moon[0], moon[1], 8, noise);

    const haze = (Z) => clamp(1 - Math.exp(-Z / 5200)) * 0.85;
    renderTerrain(pic, cam, height, (x, y, X, Y, Z, nx, up, nz) => {
      const n = noise.fbm(X / 26, Y / 20 + Z / 40, 4), steep = 1 - up, far = Z > 700;
      const hz = haze(Z) + Math.exp(-Math.max(0, Y) / 46) * smooth(400, 1100, Z) * 0.35;
      const cover = far ? 0.52 + n * 0.36 + smooth(700, 100, Y) * -0.08 : 0.5 + n * 0.3;
      if (steep < cover) return lit(pic, x, y, 'snow', 0, SNOW, clamp(nx * 1.45 + n * 0.25, -1, 1), clamp(up * 1.05 + n * 0.18), hz);
      const k = noise.fbm(X / 11, Y / 8, 3) > 0 ? 1 : 0;
      return lit(pic, x, y, 'rock', k, ROCK[k], clamp(nx * 1.4 + n * 0.6, -1, 1), clamp(up * 0.9 + n * 0.4), hz);
    }, { near: 10, far: 5200, step: 1.01 });

    this.pines(pic, cam, noise, rand, height, haze, side);
    this.cabin(pic, cam, noise, rand, height, side);

    // ice: a dull mirror, wind-blown snow, long cracks
    const crack = (x, y, near) => { const s = 0.3 + near * 2.4; return Math.abs(noise.n2(x / (44 * s) + 7, y / (7 * s))) < 0.02 + near * 0.012; };
    const drift = pic.slots.length;
    paintWater(pic, cam, noise, {
      tint: [0.78, 0.9, 1], deep: [0.03, 0.055, 0.08], squash: 0.95,
      ice: (x, y, near, mirror) => {
        const s = 0.3 + near * 2.6, n = noise.fbm(x / (60 * s) + 2, y / (8 * s), 5);
        if (n > 0.13) return lit(pic, x, y, 'snow', 0, SNOW, clamp(n * 2 - 0.7 + noise.n2(x / 9, y / 2) * 0.3, -1, 1), clamp(0.72 + noise.n2(x / (20 * s), y / (2.4 * s)) * 0.3), 0.04);
        if (crack(x, y, near)) return lit(pic, x, y, 'ice', 0, lin('#a8d4e2'), 0, 0.8, 0.02);
        return mirror;
      },
    });
    this.bank(pic, noise, rand, W, H, side);
    pic.overlays = [aurora(pic, hy, noise, false), aurora(pic, hy, noise, true), snow(rand)];
    return pic;
  },

  pines(pic, cam, noise, rand, height, haze, side) {
    const list = [];
    for (let i = 0; i < 1500; i++) {
      const Z = 60 + Math.pow(rand(), 0.7) * 900, X = (rand() * 2 - 1) * Z * (cam.cx / cam.f) * 1.05, Y = height(X, Z);
      if (Y < 0.6 || Y > 95) continue;
      if (noise.fbm(X / 80, Z / 80, 3) + smooth(520, 760, Z) * 0.35 < 0.02) continue;
      list.push([X, Y, Z]);
    }
    list.sort((a, b) => b[2] - a[2]);
    for (const [X, Y, Z] of list) {
      const [sx, sy] = project(cam, X, Y, Z);
      conifer(pic, noise, rand, Math.round(sx), Math.round(sy + 1), (10 + rand() * 11) / Z * cam.f, PINE, 'wood', haze(Z) * 0.9, Z - 2, 0.42);
    }
  },

  cabin(pic, cam, noise, rand, height, side) {
    let best = null, bs = 1e9;
    for (let i = 0; i < 2500; i++) {
      const Z = 250 + rand() * 220, X = Z * (cam.cx / cam.f) * (0.05 + rand() * 0.6) * side, Y = height(X, Z);
      if (Y < 2 || Y > 22) continue;
      const slope = Math.abs(height(X + 9, Z) - height(X - 9, Z)) + Math.abs(height(X, Z + 8) - height(X, Z - 8)) * 0.3 + Z * 0.012;
      if (slope < bs) { bs = slope; best = [X, Y, Z]; }
    }
    if (!best) return;
    const [sx, sy] = project(cam, ...best), Z = best[2], s = clamp((20 / Z) * cam.f, 18, 46);
    const win = windowSlot(pic, 'cabin', [1, 0.6, 0.17], { flick: 0.5 });
    const x0 = Math.round(sx - s / 2), y0 = Math.round(sy + 2);
    const [wx, wy] = house(pic, noise, x0, y0, s, 0.03, 5, win, { wall: lin('#6b4a34'), roof: SNOW });
    glow(pic, wx, wy + 3, s * 1.25, [1, 0.5, 0.13], { strength: 0.5, flick: 0.4 });
    smoke(pic, noise, x0 + s * 0.62, y0 - Math.round(s * 0.84), Math.round(s * 1.9), { drift: 20 * side });
    // prayer flags from the gable to a pole
    const FL = [[0.05, 0.2, 0.75], [0.85, 0.85, 0.85], [0.75, 0.04, 0.04], [0.05, 0.45, 0.12], [0.9, 0.62, 0.03]];
    const px = Math.round(x0 + s + s * 1.5), py = y0 - Math.round(s * 0.95);
    line(px, y0 + 2, px, py, (x, y) => pic.set(x, y, lit(pic, x, y, 'bark', 0, lin('#4a3a30'), 0, 0.5, 0), 4));
    line(Math.round(x0 + s * 0.8), y0 - Math.round(s * 0.8), px, py, (x, y, t) => {
      const yy = Math.round(y + Math.sin(t * Math.PI) * s * 0.22), k = Math.floor(t * s * 0.6), c = k % 5, tall = Math.max(2, Math.round(s * 0.1));
      for (let j = 0; j < tall; j++) {
        const p = Math.floor(fract(t * 3.2 + j * 0.12) * 3);
        pic.set(x, yy + j, pic.slot(`cloth:${c}:${p}`, () => { const L = [0, 0, 0]; return (env, o) => { const v = 0.55 + 0.65 * pulse(env.time * 0.8, p / 3, 1); light(env, 0, 0.8, L); for (let q = 0; q < 3; q++) o[q] = FL[c][q] * L[q] * v; moonEyes(env, o); }; }, { group: 'cloth' }), 4);
      }
    });
  },

  bank(pic, noise, rand, W, H, side) {
    const at = (x) => { const u = side > 0 ? x / W : 1 - x / W; return H - H * 0.13 * Math.pow(clamp(1 - u / 0.6), 1.2) - noise.fbm(x / 40, 2, 3) * 5 - 1; };
    for (let x = 0; x < W; x++) for (let y = Math.max(0, Math.floor(at(x))); y < H; y++) {
      const d = (y - at(x)) / 30, n = noise.fbm(x / 26, y / 7, 3);
      pic.set(x, y, lit(pic, x, y, 'snow', 0, SNOW, clamp(n * 1.8 - 0.1, -1, 1), clamp(1 - d * 0.5 + n * 0.5), 0), 1);
    }
    const spots = [[0.05, 0.62], [0.13, 0.4], [-0.02, 0.5], [0.21, 0.24]];
    for (const [u, k] of spots) { const x = Math.round((side > 0 ? u : 1 - u) * W); conifer(pic, noise, rand, x, Math.round(at(clamp(x, 0, W - 1)) + 10), Math.min(H * k, W * k * 0.9), PINE, 'leaf', 0, 0.5, 0.5); }
  },
};

// Curtains of light. How bright a ray is decides how many of its pixels take part;
// its place in the fold decides when they glow.
function aurora(pic, hy, noise, mirrored) {
  const N = 5, LOW = [0.05, 0.95, 0.38], MID = [0.07, 0.66, 0.70], HIGH = [0.46, 0.14, 0.80];
  return {
    kind: 'aurora', bases: mirrored ? 3 : 7, budget: mirrored ? 12 : 92, tol: mirrored ? 0.13 : 0.1, only: mirrored ? ['mirror'] : ['sky'],
    make: (f, k, key) => {
      const l = Math.floor(k / 10), p = k % 10, m = /sky:(\d+)\/(\d+)/.exec(key), e = m ? m[1] / m[2] : 0.3;
      const t = clamp((e - 0.36) * 1.9), col = LOW.map((v, c) => (t < 0.5 ? lerp(v, MID[c], t * 2) : lerp(MID[c], HIGH[c], t * 2 - 1)));
      return (env, o) => { f(env, o); const v = env.stars * (1 - env.rain * 0.9) * (0.28 + 0.9 * pulse(env.time * 0.12, p / N, 1.2)) * Math.pow(l / 3, 1.35) * (mirrored ? 0.34 : 0.95); for (let q = 0; q < 3; q++) o[q] += col[q] * v; };
    },
    scatter(W, H, put) {
      for (let y = 0; y < hy; y++) for (let x = 0; x < W; x++) {
        let best = 0, bp = 0;
        for (let c = 0; c < 2; c++) {
          const u = x / W, k = u * 2.4 + c * 7;
          const fold = noise.fbm(k, 1.5 + c, 3), base = hy * ((c ? 0.5 : 0.84) + fold * 0.55), tall = hy * (0.62 + 0.2 * noise.n2(u * 7 + c * 3, 5));
          const t = (base - y) / tall; if (t < 0 || t > 1) continue;
          const ray = noise.n2(x / 4.6 + c * 50, 2) * 0.5 + 0.5, big = clamp(0.7 + noise.fbm(u * 4 + 11 * c, 9, 3) * 1.2) * (c ? 0.75 : 1);
          const body = Math.pow(1 - t, 1.2) * smooth(0, 0.07, t) * (0.35 + 0.85 * ray) * big;
          if (body > best) { best = body; bp = fract(u * 3.3 + fold * 2.2 + ray * 0.12 + c * 0.4); }
        }
        const l = dq(clamp(best * 1.12), 4, x, y, 1);
        if (l) put(x, mirrored ? 2 * hy - y + 24 : y, (mirrored ? 2 : l) * 10 + Math.floor(bp * N));
      }
    },
  };
}
