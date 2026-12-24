// The light model. Given an hour and some weather, work out the colour of the
// sky, the sun, the moon and the haze. Every palette entry is lit by this, which
// is how one still picture can hold a whole day.
import { clamp, lerp, smooth } from './noise.js';

export const lin = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.pow(v / 255, 2.2));
};

// hour, zenith, middle, horizon, direct light, ambient light, stars
const KEYS = [
  [0.0,  '#060a22', '#0c1738', '#1b2c52', '#000000', '#24365f', 1],
  [4.4,  '#080d28', '#14204a', '#2c3a66', '#000000', '#293a66', 1],
  [5.3,  '#16204e', '#47427c', '#b0657c', '#3a1c22', '#474a7c', 0.45],
  [6.1,  '#2f4684', '#9a6c96', '#ff9e63', '#ff7d3c', '#5c5f96', 0.06],
  [7.2,  '#3f78bd', '#93b4cf', '#ffdca0', '#ffbd76', '#7f93b2', 0],
  [9.5,  '#2f79cc', '#74b3e4', '#cfe6ea', '#ffedc4', '#8db0d0', 0],
  [13.0, '#2a72cc', '#69aee6', '#c5e4ef', '#fff6dc', '#93b6d6', 0],
  [16.0, '#3271bd', '#83b2d6', '#f0deb8', '#ffe0a0', '#8fa9c4', 0],
  [17.5, '#3a5a9c', '#c98f8c', '#ffb45e', '#ffa14c', '#6d729f', 0],
  [18.4, '#2a3372', '#a34f7c', '#ff6f45', '#ff5a2c', '#4f4a88', 0.08],
  [19.2, '#141c4a', '#4a3570', '#b8506a', '#30101c', '#443f74', 0.5],
  [20.3, '#090f2c', '#17214e', '#34406e', '#000000', '#2b3a68', 1],
  [24.0, '#060a22', '#0c1738', '#1b2c52', '#000000', '#24365f', 1],
].map((k) => ({ h: k[0], c: k.slice(1, 6).map(lin), stars: k[6] }));

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const grey = (c, t, k = 1) => { const l = (c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15) * k; return [lerp(c[0], l * 0.92, t), lerp(c[1], l, t), lerp(c[2], l * 1.12, t)]; };

export const SUNRISE = 5.9, SUNSET = 18.6;

export function makeEnv({ hour = 12, rain = 0, time = 0, flash = 0, tint } = {}) {
  hour = ((hour % 24) + 24) % 24;
  let i = 0;
  while (KEYS[i + 1].h < hour) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = smooth(0, 1, (hour - a.h) / (b.h - a.h));
  let [zen, mid, hor, sun, amb] = a.c.map((c, k) => mix3(c, b.c[k], t));
  let stars = lerp(a.stars, b.stars, t);

  const ang = ((hour - SUNRISE) / (SUNSET - SUNRISE)) * Math.PI;
  const day = smooth(-0.12, 0.25, Math.sin(ang));
  const night = 1 - day;

  if (rain > 0) {
    // Overcast: the gradient flattens, direct light goes, colour drains.
    const r = rain;
    const flat = mix3(mid, zen, 0.45);
    const k = lerp(1, 0.62, day);
    zen = mix3(zen, grey(flat, 0.75, k * 0.8), r * 0.9);
    mid = mix3(mid, grey(flat, 0.72, k), r * 0.9);
    hor = mix3(hor, grey(mix3(hor, flat, 0.6), 0.6, k * 1.15), r * 0.9);
    sun = sun.map((v) => v * (1 - 0.88 * r));
    amb = grey(amb, 0.45 * r, 1).map((v) => v * lerp(1, 0.92, r));
    stars *= 1 - r;
  }
  if (tint) { zen = tint(zen); mid = tint(mid); hor = tint(hor); amb = tint(amb); }
  if (flash > 0) {
    const f = flash * 0.55;
    amb = [amb[0] + f * 0.75, amb[1] + f * 0.85, amb[2] + f * 1.15];
    zen = [zen[0] + f * 0.25, zen[1] + f * 0.28, zen[2] + f * 0.42];
    mid = [mid[0] + f * 0.4, mid[1] + f * 0.45, mid[2] + f * 0.62];
    hor = [hor[0] + f * 0.4, hor[1] + f * 0.45, hor[2] + f * 0.62];
  }
  const env = {
    hour, rain, time, flash, zen, mid, hor, sun, amb, stars, day, night,
    // The camera looks north, so the sun rises on the right and sets on the left.
    sx: Math.cos(ang), sy: Math.max(0, Math.sin(ang)), ang,
    up: Math.sin(ang) > -0.1 ? 1 : 0,
    moon: [0.075 * night * (1 - rain * 0.8), 0.105 * night * (1 - rain * 0.8), 0.190 * night * (1 - rain * 0.8)],
    lamps: smooth(0.75, 0.25, day) * 1.0 || 0,
  };
  env.lamps = Math.max(env.lamps, rain * 0.75);
  return env;
}

// Sky colour. e: 0 at the horizon, 1 at the top. x: -1..1 across.
export function sky(env, e, x, o) {
  e = clamp(e);
  const k = e < 0.42 ? smooth(0, 1, e / 0.42) : 0;
  const j = e >= 0.42 ? smooth(0, 1, (e - 0.42) / 0.58) : 0;
  const A = e < 0.42 ? env.hor : env.mid, B2 = e < 0.42 ? env.mid : env.zen, t = e < 0.42 ? k : j;
  // glow around the sun, widest when it is low
  const dx = x - env.sx * 0.82, dy = (e - sunElev(env)) * 0.8;
  const low = 1 - env.sy;
  const d2 = dx * dx * (1.1 + 2 * env.sy) + dy * dy * 5;
  const g = (Math.exp(-d2 * 5) * 0.55 + Math.exp(-d2 * 40) * 0.5) * (0.35 + 0.65 * low) * env.up;
  // the far side of the sky is a little darker at dawn and dusk
  const away = 1 - 0.28 * low * env.day * clamp(Math.abs(x - env.sx) * 0.6);
  for (let c = 0; c < 3; c++) o[c] = lerp(A[c], B2[c], t) * away + env.sun[c] * g;
  return o;
}
export const sunElev = (env) => env.sy * 1.02 - 0.03;
