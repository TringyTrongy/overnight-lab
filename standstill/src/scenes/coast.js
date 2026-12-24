// A headland with a lighthouse. Surf by day, a sweeping beam by night.
import { Picture, dq } from '../picture.js';
import { makeNoise, rng, clamp, lerp, smooth, fract, bayer } from '../noise.js';
import { renderTerrain, project, WATER } from '../terrain.js';
import { broadleaf, palm, birds, glow, house, windowSlot, line } from '../props.js';
import { lin, lit, light, hazeCol, moonEyes, paintSky, paintSuns, paintStars, paintClouds, paintMoon, clearSpot, rain, pulse } from '../surface.js';
import { sky } from '../light.js';

const GRASS = [lin('#6d8a3c'), lin('#93a24a')], ROCK = [lin('#8d5f45'), lin('#a87a55')], SAND = lin('#d9b983');

export const coast = {
  title: 'Lighthouse', seed: 9,
  paint(W, H, seed) {
    const pic = new Picture(W, H), noise = makeNoise(seed), rand = rng(seed * 57 + 1), tall = H > W;
    const hy = Math.round(H * (tall ? 0.52 : 0.5)), cam = { x: 0, y: 17, cx: W * 0.5, hy, f: tall ? H * 0.72 : H * 1.05 };
    const xr = tall ? 60 : 150, zl = 330;

    // the headland comes in from the right; a beach runs along the bottom left
    const height = (X, Z) => {
      const n = noise.fbm(X / 70, Z / 70, 5), edge = xr - 118 + noise.fbm(Z / 60, 3, 3) * 46 + Math.pow(Math.abs(Z - zl) / 105, 2) * 26;
      const top = 44 + noise.fbm(X / 120, Z / 120, 4) * 16 - smooth(edge + 60, edge, X) * 9;
      const cliff = smooth(edge, edge + 26, X) * 0.55 + smooth(edge + 20, edge + 52, X) * 0.45;
      let y = lerp(-7 + smooth(edge - 60, edge, X) * 9 + n * 5, top + n * 7, cliff);
      const beach = 7.5 - (Z - 26 + X * 0.22 + noise.fbm(X / 40, 6, 3) * 14) * 0.16;
      y = Math.max(y, beach + n * 1.2);
      const isle = Math.hypot((X + 420) / 1.8, Z - 1250); y = Math.max(y, 62 - isle * 0.42 + noise.fbm(X / 50, Z / 50, 4) * 26);
      return y;
    };

    paintSky(pic, W, hy, noise, { en: 15, xn: 3 });
    paintStars(pic, W, hy, noise, rand, { milky: false, density: 0.008 });
    paintClouds(pic, W, hy, noise, { cover: 0.05, at: 0.7, scale: 170, fall: 0.7 });
    paintSuns(pic, W, hy, 23, 6);
    const moon = clearSpot(pic, Math.round(W * 0.27), Math.round(hy * 0.26), 9, W * 0.12);
    paintMoon(pic, moon[0], moon[1], 9, noise);

    const haze = (Z) => clamp(1 - Math.exp(-Z / 3000)) * 0.95;
    renderTerrain(pic, cam, height, (x, y, X, Y, Z, nx, up, nz) => {
      const n = noise.fbm(X / 8, Y / 4 + Z / 9, 3), steep = 1 - up;
      if (Z < 120 && Y < 9.5 && X < xr) return lit(pic, x, y, 'sand', 0, SAND, clamp(nx * 1.2 + noise.n2(X / 1.7, Z / 0.9) * 0.5, -1, 1), clamp(0.86 + n * 0.18 - smooth(1.6, 0.2, Y) * 0.35), haze(Z), { soft: 0.7 });
      if (steep > 0.3 + n * 0.2 || Y < 3) { const s = noise.fbm(X / 70, Y / 2.6, 3) + n * 0.4 > 0 ? 1 : 0; return lit(pic, x, y, 'rock', s, ROCK[s], clamp(nx * 1.2 + n * 0.8, -1, 1), clamp(0.35 + up * 0.5 + noise.fbm(X / 3, Y / 18, 3) * 0.6 - smooth(6, 1, Y) * 0.4), haze(Z)); }
      const t = noise.fbm(X / 22, Z / 22, 3) > 0 ? 1 : 0;
      return lit(pic, x, y, 'grass', t, GRASS[t], clamp(nx * 1.8 + n * 0.6, -1, 1), clamp(up * 0.85 + n * 0.5), haze(Z));
    }, { near: 9, far: 4200, step: 1.0095 });

    // find the seaward brow of the headland for the lighthouse
    let XL = xr - 30, best = -1e9;
    for (let X = xr - 110; X < xr + 40; X += 3) { const v = height(X, zl) - Math.abs(X - (xr - 42)) * 0.22; if (v > best) { best = v; XL = X; } }
    const [lx, ly] = project(cam, XL, height(XL, zl) - 1, zl), s = cam.f / zl;
    this.sea(pic, cam, noise, W, H, height, (moon[0] / W) * 2 - 1);
    const lampY = this.tower(pic, noise, Math.round(lx), Math.round(ly), s, zl, haze(zl));
    const win = windowSlot(pic, 'keeper', [1, 0.6, 0.2], { flick: 0.3 });
    const [hx, hyy] = project(cam, XL + 32, height(XL + 32, zl) - 0.6, zl), hs = clamp(17 * s, 14, 60);
    const [wx, wy] = house(pic, noise, Math.round(hx - hs * 0.3), Math.round(hyy + 1), hs, haze(zl), zl - 14, win, { wall: lin('#e6ddc8'), roof: lin('#8d3f2f') });
    glow(pic, wx, wy, hs, [1, 0.5, 0.14], { strength: 0.35 });
    glow(pic, Math.round(lx), lampY, 26 * s, [1, 0.8, 0.42], { name: 'flare', strength: 0.75, fall: 2.4, on: (env) => env.lamps * env.night * (0.25 + 1.1 * pulse(env.time / TURN, 0.5, 5)) });
    birds(pic, (t) => [W * (0.1 + t * 0.62), hy * (0.5 + 0.16 * Math.sin(t * 5)) + Math.sin(t * 15) * 3], 12, { period: 21 });
    this.shore(pic, noise, rand, W, H);
    pic.overlays = [beam(Math.round(lx), lampY, W, H, hy), rain(rand, { bases: 8 })];
    return pic;
  },

  tower(pic, noise, x, y, s, z, hz) {
    const h = Math.round(54 * s), w0 = 6.4 * s, w1 = 3.9 * s, WHITE = lin('#efe8da'), RED = lin('#b5362c'), DARK = lin('#23262e');
    for (let j = -4; j < h; j++) { const t = clamp(j / h), hw = lerp(w0, w1, Math.pow(t, 0.8)), band = Math.floor(t * 5) % 2; for (let i = -Math.ceil(hw); i <= hw; i++) { const u = i / hw; if (Math.abs(u) <= 1) pic.set(x + i, y - j, lit(pic, x + i, y - j, 'lighthouse', band, band ? RED : WHITE, u, 0.5 + noise.cell(x + i, y - j) * 0.08, hz, { hz: 5, soft: 0.7, nx: 7 }), z - 10); } }
    const gy = y - h, g = Math.ceil(w1 + 1.4 * s), lh = Math.max(5, Math.round(7 * s));
    for (let i = -g; i <= g; i++) for (let j = 0; j < Math.max(1, s); j++) pic.set(x + i, gy - j, lit(pic, x + i, gy, 'metal', 0, DARK, i / g, 0.8, hz, { hz: 5 }), z - 10);
    for (let j = 1; j <= lh; j++) for (let i = -Math.round(w1 * 0.7); i <= w1 * 0.7; i++) pic.set(x + i, gy - j - 1, Math.abs(i) > w1 * 0.7 - 1 ? lit(pic, x + i, gy - j, 'metal', 0, DARK, i / w1, 0.6, hz, { hz: 5 }) : pic.slot('window:lantern', () => (env, o) => {
      const v = env.lamps * (0.4 + 0.75 * pulse(env.time / TURN, 0.5, 6));
      for (let q = 0; q < 3; q++) o[q] = [1, 0.88, 0.55][q] * v + env.mid[q] * 0.3 * (1 - env.lamps);
    }, { group: 'window', pin: true }), z - 10);
    for (let j = 0; j < lh * 0.8; j++) { const hw = w1 * 0.95 * (1 - j / (lh * 0.8)); for (let i = -Math.round(hw); i <= hw; i++) pic.set(x + i, gy - lh - 2 - j, lit(pic, x + i, gy - lh - j, 'lighthouse', 1, RED, i / (hw + 0.5), 0.75, hz, { hz: 5 }), z - 10); }
    return gy - Math.round(lh / 2) - 1;
  },

  // Open sea. Swells are bands of equal phase that march toward the beach; near
  // the sand they gather into foam.
  sea(pic, cam, noise, W, H, height, moonX) {
    const { px } = pic, N = 10, hy = cam.hy, src = px.slice();
    for (let x = 0; x < W; x++) for (let y = hy; y < H; y++) {
      const i = y * W + x; if (src[i] !== WATER) continue;
      const Z = (cam.y * cam.f) / (y - hy + 0.6), X = ((x + 0.5 - cam.cx) * Z) / cam.f, near = clamp((y - hy) / (H - hy));
      const depth = -height(X, Z), wob = noise.fbm(X / 60, Z / 60, 3), chop = noise.n2(X / (1.5 + Z * 0.012), Z / (0.7 + Z * 0.02));
      // distance to the beach along the swell direction
      const d = Z + X * 0.22 + wob * 26, lam = 13 + Z * 0.045, ph = fract(d / lam + chop * 0.06);
      const p = Math.floor(ph * N), sh = smooth(2.6, 0.2, depth), xb = dq(x / W, 7, x, y, 2);
      const far = dq(clamp(1 - Math.exp(-Z / 700)), 5, x, y, 0);
      const texture = clamp(0.5 + chop * 0.75), lv = dq(texture, 3, x, y, 1);
      const foamy = clamp(sh * 1.05 + (noise.fbm(X / 5, Z / 3.4, 3) * 0.9) * (0.35 + sh) - 0.28);
      const fo = Z < 160 || sh > 0.35 ? dq(foamy, 4, x, y, 3) : 0;
      px[i] = pic.slot(`${fo ? 'foam' : 'ripple'}:${far}:${p}:${lv}:${fo}:${far > 2 || lv === 2 ? xb : 3}`, () => {
        const xx = ((far > 2 || lv === 2 ? xb : 3) / 6) * 2 - 1, k = far / 4, S = [0, 0, 0], R = [0, 0, 0], DEEP = [0.012, 0.075, 0.10], SHAL = [0.05, 0.28, 0.27];
        return (env, o) => {
          sky(env, 0.35 + 0.35 * (1 - k), xx, S); sky(env, 0.04, xx, R);
          const w = pulse(env.time * 0.16, p / N, 1.5), glint = pulse(env.time * 0.55, fract(p / N * 3 + lv * 0.33), 2);
          const dx = xx - env.sx * 0.82, path = Math.exp(-dx * dx * 15) * (1 - env.sy * 0.75) * env.up * (1 - env.rain), mx = xx - moonX, mp = Math.exp(-mx * mx * 20) * env.night * (1 - env.rain * 0.9);
          const facing = 0.22 + 0.5 * k + 0.16 * lv * 0.5;
          for (let q = 0; q < 3; q++) {
            const body = lerp(DEEP[q], SHAL[q], (1 - k) * (0.35 + 0.5 * w)) * (env.amb[q] * 1.5 + env.sun[q] * env.sy * 1.2 + env.moon[q]);
            o[q] = lerp(body, lerp(S[q], R[q], k * 0.6), facing * (1 - 0.45 * w)) + (env.sun[q] * path * (lv === 2 ? 0.85 : 0.2) + env.moon[q] * mp * (lv === 2 ? 3.2 : 0.7)) * glint;
          }
          if (fo) { const f = clamp((0.25 + 0.95 * pulse(env.time * 0.16, p / N + 0.12, 2.2)) * (fo / 3)); for (let q = 0; q < 3; q++) o[q] = lerp(o[q], (env.amb[q] * 1.0 + env.sun[q] * (0.25 + 0.6 * env.sy) + env.moon[q] * 1.2) * 0.9, f); }
        };
      }, { group: fo ? 'foam' : 'ripple' });
    }
  },

  shore(pic, noise, rand, W, H) {
    const T = [lin('#2f5a30'), lin('#4d7c35')], y = H + 6;
    palm(pic, noise, rand, Math.round(W * 0.1), y, Math.min(H * 0.74, W * 0.95), T, 0, 0.5, 0.42);
    palm(pic, noise, rand, Math.round(W * 0.035), y, Math.min(H * 0.52, W * 0.7), T, 0, 0.5, -0.12);
    for (let i = 0; i < W * 0.5; i++) { const x = Math.pow(rand(), 1.6) * W * 0.36, L = 8 + rand() * 20 * (1 - x / (W * 0.4)), a = (rand() - 0.4) * 0.9; for (let j = 0; j < L; j++) { const t = j / L; pic.set(Math.round(x + a * j + a * t * t * 8), Math.round(H - 1 - j), lit(pic, x, H - j, 'leaf', rand() < 0.5 ? 1 : 0, T[rand() < 0.5 ? 1 : 0], a, 0.35 + t * 0.6, 0, { hz: 5, soft: 0.4 }), 0.4); } }
  },
};

// The beam: the sky around the lantern cut into wedges, lit one after another.
// Two lamps sit back to back, so one of them is always crossing the sky.
export const TURN = 7;
function beam(cx, cy, W, H, hy) {
  const N = 15;
  return {
    kind: 'beam', bases: 9, budget: 96, tol: 0.12, only: ['sky', 'cloud'],
    make: (f, p) => (env, o) => {
      f(env, o); if (env.lamps < 0.3 || env.night < 0.2) return;
      const a = Math.abs(fract(env.time / TURN - (p + 0.5) / N + 0.5) - 0.5) * N, v = Math.pow(clamp(1.15 - a * 0.8), 1.3) * env.night * 0.3 * (1 + env.rain * 0.5);
      for (let q = 0; q < 3; q++) o[q] += [1, 0.84, 0.48][q] * v;
    },
    scatter(w, h, put) {
      const R = Math.max(cx, w - cx) * 1.15;
      for (let y = 0; y < hy; y++) for (let x = 0; x < w; x++) {
        // the light turns in a flat circle, so seen from the beach the wedges bunch up
        const dx = x - cx, up = cy + 3 - y, r = Math.hypot(dx, up); if (up < 0 || r < 5) continue;
        const a = Math.atan2(up * 4.2, -dx) / Math.PI; // 0 pointing left, 1 pointing right
        if (Math.pow(clamp(1 - r / R), 0.8) * 1.1 < bayer(x, y)) continue;
        put(x, y, Math.min(N - 1, Math.floor(a * N)));
      }
    },
  };
}
