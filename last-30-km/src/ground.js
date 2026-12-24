// The Moon's surface, worked out from nothing but whole-number scrambling, so the page and the graphics card agree on every crater.
// Eighteen layers, each half the size of the one before: 60 km across down to half a metre. Each is some rolling ground and some craters.
export const LAYERS = 18, size = (k) => 60000 / 2 ** k, turn = (k) => k * 2.4 + 0.3;
const mix = (x, y, k) => { let h = (Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(k + 1, 0xc2b2ae3d)) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0; return (h ^ (h >>> 15)) >>> 0; };
const part = (h, n) => ((h >>> (n * 8)) & 255) / 255;
export const rough = (k) => { const s = size(k); return s > 9000 ? 0.02 : s > 500 ? 0.032 : s > 30 ? 0.026 : 0.02; };
// Where the lander is inside each layer's grid, kept as whole squares and a remainder so that nothing is lost 700 km from the start.
export function anchor(x, k) { const s = size(k), a = turn(k), u = (Math.cos(a) * x) / s, v = (Math.sin(a) * x) / s, i = Math.floor(u), j = Math.floor(v); return [u - i, v - j, i, j]; }
export function height(x, dx = 0, dz = 0, last = LAYERS, plain = 0, calm = 0) { // ground height at distance x along the track, plus an offset
  let sum = 0; for (let k = 0; k < last; k++) {
    const s = size(k), a = turn(k), [fu, fv, bi, bj] = anchor(x, k), c = Math.cos(a), n = Math.sin(a), qx = fu + (c * dx - n * dz) / s, qy = fv + (n * dx + c * dz) / s, cx = Math.floor(qx - 0.5), cy = Math.floor(qy - 0.5), tx = qx - 0.5 - cx, ty = qy - 0.5 - cy, ux = tx * tx * (3 - 2 * tx), uy = ty * ty * (3 - 2 * ty), amp = rough(k); let roll = 0, dig = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const h = mix(cx + i + bi, cy + j + bj, k); roll += (part(h, 0) * 2 - 1) * (i ? ux : 1 - ux) * (j ? uy : 1 - uy); const r = 0.1 + 0.16 * part(h, 3), ox = tx - i - (part(h, 1) - 0.5) * 0.24, oy = ty - j - (part(h, 2) - 0.5) * 0.24, d = Math.hypot(ox, oy) / r; if (d < 1.45) dig += bowl(d, part(h, 0)) * r * depth(part(h, 0)); }
    sum += s * (roll * amp + dig) * flat(k, plain) * (s < 600 ? 1 - calm : 1);
  } return sum;
}
// The landing site was picked for being smooth, so the big hills and craters shrink away as you get there.
export const flat = (k, plain) => 1 - plain * (size(k) > 200 ? 0.8 : 0.35);
export const depth = (p) => 0.06 + 0.24 * p * p;
// A young crater has a sharp rim. An old one has been worn round.
export const bowl = (d, young) => { const t = 1 - (d / 1.45) ** 2, k = Math.min(1, young * 1.5) ** 2; return (1 - k) * -t * t + k * (d < 1 ? d * d * 1.25 - 1 : 0.25 * ((1.45 - d) / 0.45) ** 2); };
export const GLSL = `
  uniform float plain; uniform vec4 base[${LAYERS}]; // remainder x, y, then the whole square
  uint scramble(ivec2 c, int k){ uint h = uint(c.x) * 0x9e3779b1u ^ uint(c.y) * 0x85ebca77u ^ uint(k + 1) * 0xc2b2ae3du; h = (h ^ (h >> 15)) * 0x2c1b3c6du; h = (h ^ (h >> 12)) * 0x297a2d39u; return h ^ (h >> 15); }
  // Height, and how it slopes each way, from one layer.
  vec3 layer(vec2 p, int k){ float s = 60000. / exp2(float(k)), a = float(k) * 2.4 + .3, cc = cos(a), sn = sin(a); vec2 q = base[k].xy + vec2(cc * p.x - sn * p.y, sn * p.x + cc * p.y) / s - .5; vec2 c = floor(q), t = q - c, u = t*t*(3.-2.*t), du = 6.*t*(1.-t); float amp = s > 9000. ? .02 : s > 500. ? .032 : s > 30. ? .026 : .02; vec3 o = vec3(0.);
    for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) { uint h = scramble(ivec2(c) + ivec2(i, j) + ivec2(base[k].zw), k); vec4 r = vec4(float(h & 255u), float((h >> 8) & 255u), float((h >> 16) & 255u), float(h >> 24)) / 255.;
      vec2 w = vec2(i == 1 ? u.x : 1. - u.x, j == 1 ? u.y : 1. - u.y), dw = vec2(i == 1 ? du.x : -du.x, j == 1 ? du.y : -du.y); float v = (r.x * 2. - 1.) * amp; o += v * vec3(w.x * w.y, dw.x * w.y, w.x * dw.y);
      float rad = .1 + .16 * r.w; vec2 f = t - vec2(i, j) - (r.yz - .5) * .24; float d = length(f) / rad; if (d < 1.45) { float g = .06 + .24 * r.x * r.x, m = (1.45 - d) / .45; float hh = d < 1. ? d * d * 1.25 - 1. : .25 * m * m, dd = d < 1. ? 2.5 * d : -.5 * m / .45, tt = 1. - d * d / 2.1025, kk = min(1., r.x * 1.5); kk *= kk; hh = mix(-tt * tt, hh, kk); dd = mix(4. * tt * d / 2.1025, dd, kk); o += vec3(hh * rad, dd * f / max(1e-4, d * rad)) * g; } }
    return vec3(o.x * s, cc * o.y + sn * o.z, -sn * o.y + cc * o.z) * (1. - plain * (s > 200. ? .8 : .35)); }`;
