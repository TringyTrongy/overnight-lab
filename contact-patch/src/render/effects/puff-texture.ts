import * as THREE from 'three';
import { Rng, fbm2 } from '../../core/rng';
import { clamp01, smoothstep } from '../../core/math';

/**
 * 2 x 2 atlas. Left column: billowing smoke, a height field of many overlapping balls. Right column: fine torn mist for water.
 * Both carry real normals (RG), thickness (B) and density (A), which is what lets the sun shade them.
 */
export function makePuffAtlas(cell = 128, seed = 11): THREE.DataTexture {
  const N = cell * 2, d = new Uint8Array(N * N * 4), h = new Float32Array(cell * cell), rng = new Rng(seed);
  for (let k = 0; k < 4; k++) {
    h.fill(0);
    const balls: number[] = [];
    for (let i = 0; i < 46; i++) { const a = rng.next() * Math.PI * 2, r = 0.62 * Math.sqrt(rng.next()), R = rng.range(0.12, 0.34) * (1.1 - r * 0.8); balls.push(Math.cos(a) * r, Math.sin(a) * r, R, rng.range(-0.1, 0.35) * (1 - r)); }
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const u0 = ((x + 0.5) / cell) * 2 - 1, v0 = ((y + 0.5) / cell) * 2 - 1;
      const u = u0 + 0.07 * fbm2(u0 * 3 + k * 9, v0 * 3, 3, 3), v = v0 + 0.07 * fbm2(u0 * 3, v0 * 3 + k * 9, 3, 4); let top = 0;
      for (let i = 0; i < balls.length; i += 4) { const dx = u - balls[i], dy = v - balls[i + 1], q = balls[i + 2] ** 2 - dx * dx - dy * dy; if (q > 0) top = Math.max(top, balls[i + 3] + 0.22 + Math.sqrt(q)); }
      h[y * cell + x] = top * (0.86 + 0.28 * fbm2(u0 * 7 + k * 5, v0 * 7, 4, 8));
      if (k & 1) { const r2 = u0 * u0 + v0 * v0, q = Math.max(0, 1 - r2 * 1.12); h[y * cell + x] = clamp01(q * q * (0.62 + 0.85 * fbm2(u0 * 2.6 + k * 7, v0 * 2.6, 5, 12) + 0.35 * fbm2(u0 * 14, v0 * 14 + k, 3, 13))); }
    }
    // A light blur joins the balls
    for (let p = 0; p < 6; p++) { const c = h.slice(); for (let y = 1; y < cell - 1; y++) for (let x = 1; x < cell - 1; x++) { const i = y * cell + x; h[i] = (c[i] * 2 + c[i - 1] + c[i + 1] + c[i - cell] + c[i + cell]) / 6; } }
    const ox = (k & 1) * cell, oy = (k >> 1) * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const i = y * cell + x, l = h[y * cell + Math.max(0, x - 1)], r = h[y * cell + Math.min(cell - 1, x + 1)], b = h[Math.max(0, y - 1) * cell + x], t = h[Math.min(cell - 1, y + 1) * cell + x];
      const g = cell * 0.22, nx = (l - r) * g, ny = (b - t) * g, nl = Math.hypot(nx, ny, 1), rr = Math.hypot((x + 0.5) / cell - 0.5, (y + 0.5) / cell - 0.5) * 2, o = ((oy + y) * N + ox + x) * 4, edge = 1 - smoothstep(0.62, 0.97, rr);
      d[o] = 127.5 + 127.5 * (nx / nl); d[o + 1] = 127.5 + 127.5 * (ny / nl); d[o + 2] = 255 * clamp01(h[i] * 1.15); d[o + 3] = 255 * smoothstep(0.04, 0.86, h[i]) * edge;
    }
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t;
}
