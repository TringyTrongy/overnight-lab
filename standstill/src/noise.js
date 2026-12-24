// Seeded randomness and 2D gradient noise. No dependencies.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeNoise(seed) {
  const r = rng(seed);
  const p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = (r() * (i + 1)) | 0;
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const a = (i / 256) * Math.PI * 2;
    gx[i] = Math.cos(a); gy[i] = Math.sin(a);
  }

  // Gradient noise, roughly -1..1
  function n2(x, y) {
    const xf = Math.floor(x), yf = Math.floor(y);
    const xi = xf & 255, yi = yf & 255;
    x -= xf; y -= yf;
    const u = x * x * x * (x * (x * 6 - 15) + 10);
    const v = y * y * y * (y * (y * 6 - 15) + 10);
    const a = p[p[xi] + yi], b = p[p[xi + 1] + yi];
    const c = p[p[xi] + yi + 1], d = p[p[xi + 1] + yi + 1];
    const n00 = gx[a] * x + gy[a] * y;
    const n10 = gx[b] * (x - 1) + gy[b] * y;
    const n01 = gx[c] * x + gy[c] * (y - 1);
    const n11 = gx[d] * (x - 1) + gy[d] * (y - 1);
    const l = n00 + u * (n10 - n00);
    return (l + v * (n01 + u * (n11 - n01) - l)) * 1.5;
  }

  function fbm(x, y, oct = 5, gain = 0.5, lac = 2.03) {
    let s = 0, a = 1, n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * n2(x, y); n += a;
      a *= gain; x = x * lac + 17.3; y = y * lac + 9.1;
    }
    return s / n;
  }

  // Ridged multifractal, 0..1. Good mountains.
  function ridged(x, y, oct = 6, gain = 0.5, lac = 2.07) {
    let s = 0, a = 0.5, w = 1, n = 0;
    for (let i = 0; i < oct; i++) {
      let v = 1 - Math.abs(n2(x, y));
      v *= v; v *= w;
      w = Math.min(1, Math.max(0, v * 1.8));
      s += v * a; n += a;
      a *= gain; x = x * lac + 31.7; y = y * lac + 11.9;
    }
    return s / n;
  }

  // Per-cell white noise, 0 up to but not including 1
  function cell(x, y) { return p[p[x & 255] + (y & 255)] / 256; }

  return { n2, fbm, ridged, cell };
}

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const fract = (v) => v - Math.floor(v);

// 8x8 ordered dither, 0..1
const B = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
export const bayer = (x, y) => (B[((y & 7) << 3) | (x & 7)] + 0.5) / 64;
