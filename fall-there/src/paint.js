// The Earth cut in half, printed in a few flat inks with halftone dots. Worked
// out pixel by pixel, on the processor, so it needs no graphics card.
import { R } from './earth.js';

const ink = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const PAGE = ink('#f7b7c3'), INK = ink('#2a1746'), SEA = ink('#23919f'), DEEP = ink('#156a80'), LAND = ink('#f8efcf'), SHADE = ink('#dfcf96');
// each layer is one ink, with dots of the next coming in towards its bottom
const BANDS = [
  [6346.6, R, ink('#4a2350'), ink('#4a2350')],
  [5701, 6346.6, ink('#c22f45'), ink('#dc4138')],
  [3480, 5701, ink('#ee5a30'), ink('#f98a2b')],
  [1221.5, 3480, ink('#ffb41f'), ink('#ffd24a')],
  [0, 1221.5, ink('#fff0a6'), ink('#fffbe2')],
];
const pack = (c) => (255 << 24) | (Math.round(c[2]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[0]);
const flat = { page: pack(PAGE), ink: pack(INK), sea: pack(SEA), deep: pack(DEEP), land: pack(LAND), shade: pack(SHADE) };
const bands = BANDS.map(([a, b, p, q]) => [a, b, pack(p), pack(q)]);
const blend = (a, b, f) => {
  const m = (s) => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * f) << s;
  return (255 << 24) | m(16) | m(8) | m(0);
};

export async function readMap(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data, out = new Uint8Array(c.width * c.height);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
  return { w: c.width, h: c.height, d: out };
}

/** 128 is the coast; more is land. */
function ground(map, x, y, z) {
  const u = (Math.atan2(y, x) / (2 * Math.PI) + 0.5) * map.w - 0.5, v = (0.5 - Math.asin(z > 1 ? 1 : z < -1 ? -1 : z) / Math.PI) * map.h - 0.5;
  const i = Math.floor(u), j = Math.max(0, Math.min(map.h - 2, Math.floor(v))), f = u - i, g = v - j;
  const a = ((i % map.w) + map.w) % map.w, b = (a + 1) % map.w, p = j * map.w, q = p + map.w, d = map.d;
  return (d[p + a] * (1 - f) + d[p + b] * f) * (1 - g) + (d[q + a] * (1 - f) + d[q + b] * f) * g;
}

/**
 * Work out a picture W by H. sharp is the size of a halftone cell in its pixels.
 * Pauses after every few rows, so that a big one can be spread over many frames.
 */
export function* paint(W, H, cam, cut, map, sharp = 7) {
  const image = new ImageData(W, H), out = new Int32Array(image.data.buffer);
  const { right: r, top: u, eye: e } = cam, { across: A, up: U, out: O } = cut, k = 1 / cam.scale;
  const kc = Math.SQRT1_2 / sharp, line = 1.1 * k * (sharp / 7);
  for (let py = 0, n = 0; py < H; py++) {
    if (py % 6 === 5) yield null;
    const sy = (H / 2 - py - 0.5) * k + cam.y;
    for (let px = 0; px < W; px++, n++) {
      const sx = (px + 0.5 - W / 2) * k + cam.x;
      // the ray through this pixel, in the slice's own directions
      const bx = sx * r[0] + sy * u[0], by = sx * r[1] + sy * u[1], bz = sx * r[2] + sy * u[2];
      const l = -bz / e[2], fx = bx + l * e[0], fy = by + l * e[1], f2 = fx * fx + fy * fy;
      // a halftone dot: 0 in its middle, 1 at its corners
      const hx = (px + py) * kc, hy = (px - py) * kc, gx = hx - Math.floor(hx) - 0.5, gy = hy - Math.floor(hy) - 0.5, dotty = Math.sqrt(gx * gx + gy * gy) * 1.414;
      const edge = (amount) => { const v = (amount * 1.05 - dotty) * sharp * 0.9 + 0.5; return v <= 0 ? 0 : v >= 1 ? 1 : v; };
      if (f2 <= R * R) {
        const rad = Math.sqrt(f2);
        let b = 0;
        while (b < 4 && rad < bands[b][0]) b++;
        const [lo, hi, p, q] = bands[b], depth = (hi - rad) / (hi - lo);
        let col = blend(p, q, edge(depth * depth * 0.95));
        const near = Math.min(rad - lo, b ? hi - rad : 1e9);
        if (lo && near < line) col = blend(col, flat.ink, 0.85 * Math.min(1, (line - near) / (k * 0.8)));
        const rim = R - rad;
        if (rim < line * 1.6) col = blend(col, flat.ink, Math.min(1, (line * 1.6 - rim) / (k * 0.8)));
        out[n] = col;
        continue;
      }
      const d2 = sx * sx + sy * sy, room = R * R - d2;
      if (room > 0) {
        const s = Math.sqrt(room), x = bx + s * e[0], y = by + s * e[1], z = bz + s * e[2];
        if (z <= 0) { // the half that's left
          const gX = (x * A[0] + y * U[0] + z * O[0]) / R, gY = (x * A[1] + y * U[1] + z * O[1]) / R, gZ = (x * A[2] + y * U[2] + z * O[2]) / R;
          const g = ground(map, gX, gY, gZ), limb = 1 - s / R; // darker towards the edge
          const soft = Math.min(1, Math.max(0, (g - 128) / 9 + 0.5)), shadow = edge(Math.max(0, limb * 1.25 - 0.45));
          let col = blend(blend(flat.sea, flat.deep, shadow), blend(flat.land, flat.shade, shadow), soft);
          const coast = Math.abs(g - 128) / 9;
          if (coast < 1) col = blend(col, flat.ink, 0.55 * (1 - coast));
          const rim = R - Math.sqrt(d2);
          if (rim < line * 1.6) col = blend(col, flat.ink, Math.min(1, (line * 1.6 - rim) / (k * 0.8)));
          out[n] = col;
          continue;
        }
      }
      out[n] = flat.page;
    }
  }
  return image;
}
