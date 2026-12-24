// Clips made on the spot, so there is something to look at before you point a
// camera at yourself. The camera and the objects stand still; the light doesn't.
const len = (x, y, z) => Math.hypot(x, y, z);
const enc = (v) => 255 * Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2);

// ---- a lamp swinging over a table ----
const BALLS = [ // x, y, z, radius, colour
  [-1.25, 0.62, 3.9, 0.62, [0.82, 0.16, 0.10]], [0.25, 0.42, 3.2, 0.42, [0.92, 0.66, 0.12]], [1.35, 0.8, 4.4, 0.8, [0.10, 0.36, 0.46]], [0.95, 0.2, 2.75, 0.2, [0.86, 0.84, 0.76]],
];
export function lamp(w, h, count) {
  const out = new Uint8Array(w * h * 3 * count), n = w * h, cam = [0, 1.55, -1.9], f = 1.55 * h * 0.62;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), A = new Float32Array(n * 3), hit = new Int8Array(n), V = new Float32Array(n * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let dx = (x + 0.5 - w / 2) / f, dy = -(y + 0.5 - h * 0.47) / f - 0.12, dz = 1; const l = len(dx, dy, dz); dx /= l; dy /= l; dz /= l; V.set([dx, dy, dz], i * 3);
    let t = 1e9, nn = [0, 0, -1], a = [0.42, 0.37, 0.32], id = -1;
    const tw = (6.6 - cam[2]) / dz; t = tw; { const wx = cam[0] + dx * tw, wy = cam[1] + dy * tw; const panel = Math.abs(((wx * 0.55 + 50) % 1) - 0.5) > 0.47 || Math.abs(wy - 1.35) < 0.05; a = wy < 1.35 ? [0.24, 0.34, 0.29] : [0.62, 0.55, 0.42]; if (panel) a = a.map((v) => v * 0.6); }
    if (dy < 0) { const tf = -cam[1] / dy; if (tf < t) { t = tf; nn = [0, 1, 0]; id = -2; const fx = cam[0] + dx * tf, fz = cam[2] + dz * tf, c = (Math.floor(fx * 1.25 + 100) + Math.floor(fz * 1.25 + 100)) & 1; a = c ? [0.52, 0.42, 0.31] : [0.24, 0.17, 0.12]; } }
    BALLS.forEach((b, k) => { const ox = cam[0] - b[0], oy = cam[1] - b[1], oz = cam[2] - b[2], B = ox * dx + oy * dy + oz * dz, C = ox * ox + oy * oy + oz * oz - b[3] * b[3], D = B * B - C; if (D > 0) { const q = -B - Math.sqrt(D); if (q > 0 && q < t) { t = q; id = k; a = b[4]; nn = [(ox + dx * q) / b[3], (oy + dy * q) / b[3], (oz + dz * q) / b[3]]; } } });
    P.set([cam[0] + dx * t, cam[1] + dy * t, cam[2] + dz * t], i * 3); N.set(nn, i * 3); A.set(a, i * 3); hit[i] = id;
  }
  const J = [[0, 0, 0], [0.09, 0.02, 0], [-0.09, 0.02, 0], [0, 0.02, 0.09], [0, 0.02, -0.09], [0.06, -0.05, 0.06], [-0.06, -0.05, -0.06]];
  for (let t = 0; t < count; t++) {
    const s = Math.sin((t / count) * Math.PI * 2) * 0.78, L = 2.1, lx = Math.sin(s) * L, ly = 4.1 - Math.cos(s) * L, lz = 3.55, bx = cam[0], sx = w / 2 + ((lx - bx) / (lz - cam[2])) * f, sy = h * 0.47 - ((ly - cam[1]) / (lz - cam[2]) + 0.12) * f, ax = w / 2, ay = h * 0.47 - ((4.1 - cam[1]) / (lz - cam[2]) + 0.12) * f, R = (0.13 / (lz - cam[2])) * f;
    for (let i = 0; i < n; i++) {
      const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2], nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2]; let lit = 0;
      for (const j of J) {
        let ex = lx + j[0] - px, ey = ly + j[1] - py, ez = lz + j[2] - pz; const d = len(ex, ey, ez); ex /= d; ey /= d; ez /= d; const nl = nx * ex + ny * ey + nz * ez; if (nl <= 0) continue;
        let clear = 1; for (let k = 0; k < BALLS.length; k++) { if (k === hit[i]) continue; const b = BALLS[k], ox = px - b[0], oy = py - b[1], oz = pz - b[2], B = ox * ex + oy * ey + oz * ez, C = ox * ox + oy * oy + oz * oz - b[3] * b[3]; if (B < 0 && B * B > C) { clear = 0; break; } }
        lit += (clear * nl * 5.2) / (1 + d * d);
      }
      lit /= J.length; let spec = 0;
      if (hit[i] >= 0) { const v = V.subarray(i * 3, i * 3 + 3); let ex = lx - px, ey = ly - py, ez = lz - pz; const d = len(ex, ey, ez); const hx = ex / d - v[0], hy = ey / d - v[1], hz = ez / d - v[2], hl = len(hx, hy, hz); spec = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hl), 60) * 0.7 * Math.min(1, lit * 2); }
      const x = i % w, y = (i / w) | 0, gd = Math.hypot(x - sx, y - sy) / R, bulb = Math.max(0, Math.min(1, 1.6 - gd)), halo = 0.05 / (0.25 + gd * gd * 0.06);
      const u = Math.max(0, Math.min(1, ((x - ax) * (sx - ax) + (y - ay) * (sy - ay)) / ((sx - ax) ** 2 + (sy - ay) ** 2 + 1e-6))), cord = Math.hypot(x - ax - u * (sx - ax), y - ay - u * (sy - ay)) < 0.7 && y < sy ? 0.25 : 1, o = (t * n + i) * 3;
      out[o] = enc((A[i * 3] * (lit + 0.035) + spec) * cord + bulb * 1.2 + halo); out[o + 1] = enc((A[i * 3 + 1] * (lit * 0.82 + 0.04) + spec * 0.85) * cord + bulb + halo * 0.7); out[o + 2] = enc((A[i * 3 + 2] * (lit * 0.55 + 0.06) + spec * 0.6) * cord + bulb * 0.65 + halo * 0.32);
    }
  }
  return out;
}

// ---- a turning globe: harder, because the pattern itself travels ----
export function globe(w, h, count) {
  const out = new Uint8Array(w * h * 3 * count), n = w * h, R = h * 0.39, cx = w / 2, cy = h * 0.48, tau = Math.PI * 2;
  const wave = (a, b) => { let v = 0; for (const [fa, fb, p, k] of [[1, 2.1, 0.4, 1], [2, -1.7, 1.9, 0.8], [3, 3.3, 4.4, 0.6], [5, -4.1, 2.2, 0.4], [8, 5.3, 0.9, 0.25], [13, -9, 3.1, 0.16]]) v += Math.sin(a * fa + b * fb + p + Math.sin(b * 2.3 + fa) * 0.7) * k; return v; };
  for (let t = 0; t < count; t++) for (let i = 0; i < n; i++) {
    const x = (i % w) + 0.5 - cx, y = ((i / w) | 0) + 0.5 - cy, d = Math.hypot(x, y) / R, o = (t * n + i) * 3; let c;
    if (d < 1) {
      const z = Math.sqrt(1 - d * d), nx = x / R, ny0 = -y / R, ti = 0.35, ny = ny0 * Math.cos(ti) + z * Math.sin(ti), nz = z * Math.cos(ti) - ny0 * Math.sin(ti), lat = Math.asin(Math.max(-1, Math.min(1, ny))), lon = Math.atan2(nx, nz) - (t / count) * tau;
      const v = wave(lon, lat), land = v > 0.35, ice = Math.abs(lat) > 1.18 + v * 0.05, l = Math.max(0, nx * -0.55 + ny0 * 0.45 + z * 0.7), rim = Math.pow(1 - z, 3);
      c = ice ? [0.86, 0.9, 0.95] : land ? (v > 1.25 ? [0.55, 0.42, 0.26] : [0.16, 0.42, 0.15]) : v > 0.1 ? [0.10, 0.42, 0.55] : [0.03, 0.14, 0.36];
      const sp = land || ice ? 0 : Math.pow(l, 26) * 0.6; c = c.map((q, k) => q * (l * 1.15 + 0.03) + sp + rim * [0.1, 0.25, 0.5][k] * (l + 0.15));
    } else { const s = Math.abs(Math.sin(i * 127.1) * 43758.5453) % 1, g = Math.exp(-(d - 1) * 9) * 0.22 * Math.max(0, 0.6 - (x / R) * 0.5 - (y / R) * 0.4); c = [g * 0.25 + 0.006, g * 0.5 + 0.008, g + 0.02]; if (s > 0.9965) { const b = (s - 0.9965) * 280; c = c.map((q) => q + b * 0.5); } }
    out[o] = enc(c[0]); out[o + 1] = enc(c[1]); out[o + 2] = enc(c[2]);
  }
  return out;
}
export const SAMPLES = { lamp, globe };
