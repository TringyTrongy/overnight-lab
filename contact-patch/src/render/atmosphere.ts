// The sky's colours, computed on the CPU: single scattering through Rayleigh, Mie and ozone layers with an estimate of the
// light scattered more than once. The dome, the fog, the sun's colour and the image-based light all read the same numbers,
// which is why distant ground fades into exactly the sky behind it. No DOM and no three.js, so tests can run it in Node.
import { clamp, clamp01, lerp, smoothstep, DEG } from '../core/math';

const RG = 6360, RT = 6460;                                    // km
const BR = [5.802e-3, 13.558e-3, 33.1e-3], HR = 8;             // 1/km
const BM = 3.996e-3, BMA = 4.4e-3, HM = 1.2;
const BO = [0.65e-3, 1.881e-3, 0.085e-3];
const NH = 24, NMU = 64;
/** Light scattered more than once, as a share of the first scattering. Blue goes round again most often. */
const MS = [0.42, 0.62, 0.98];
/** Irradiance of the sun above the atmosphere, in the scene's units (a white wall in noon sun is near 1.4). */
export const SUN_E = 5.4;
/** Moonlight is far brighter here than in nature: the eye adapts, the exposure only partly does. */
export const MOON_E = 0.16;

export interface SunPlace { x: number; y: number; z: number; elevation: number }
/** Direction to the sun: X east, Y up, Z south. Latitude 38 north in late April. */
export function sunDirection(hours: number, out: SunPlace = { x: 0, y: 1, z: 0, elevation: 0 }): SunPlace {
  const H = (hours - 12) * 15 * DEG, phi = 38 * DEG, dec = 13 * DEG;
  out.x = -Math.cos(dec) * Math.sin(H); out.y = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H);
  out.z = Math.sin(phi) * Math.cos(dec) * Math.cos(H) - Math.cos(phi) * Math.sin(dec); out.elevation = Math.asin(clamp(out.y, -1, 1)); return out;
}
export function moonDirection(hours: number, out: SunPlace = { x: 0, y: 1, z: 0, elevation: 0 }): SunPlace {
  const H = ((hours + 24 - 23) % 24 > 12 ? ((hours + 24 - 23) % 24) - 24 : (hours + 24 - 23) % 24) * 13 * DEG;
  const el = (24 + 22 * Math.cos(H)) * DEG, az = H * 0.9 + 0.5; out.x = -Math.sin(az) * Math.cos(el); out.y = Math.sin(el); out.z = Math.cos(az) * Math.cos(el); out.elevation = el; return out;
}

export class Atmosphere {
  readonly haze: number; private readonly T = new Float32Array(NH * NMU * 3);
  constructor(haze = 1) { this.haze = haze; this.buildTransmittance(); }
  private density(h: number, o: Float64Array) { o[0] = Math.exp(-h / HR); o[1] = Math.exp(-h / HM) * this.haze; o[2] = Math.max(0, 1 - Math.abs(h - 25) / 15); }
  private buildTransmittance() {
    const d = new Float64Array(3);
    for (let i = 0; i < NH; i++) for (let j = 0; j < NMU; j++) {
      const h = (i / (NH - 1)) ** 2 * (RT - RG), r = RG + h, mu = this.muOf(j / (NMU - 1)); let oR = 0, oM = 0, oO = 0;
      const b = r * mu, dg = b * b - (r * r - RG * RG), c = (i * NMU + j) * 3;
      if (mu < 0 && dg > 0) { this.T[c] = this.T[c + 1] = this.T[c + 2] = 0; continue; }
      const len = -b + Math.sqrt(Math.max(0, b * b - (r * r - RT * RT))), N = 40;
      for (let k = 0; k < N; k++) { const a = (k / N) ** 1.6 * len, e = ((k + 1) / N) ** 1.6 * len, t = (a + e) / 2, rr = Math.sqrt(r * r + t * t + 2 * r * mu * t); this.density(Math.max(0, rr - RG), d); oR += d[0] * (e - a); oM += d[1] * (e - a); oO += d[2] * (e - a); }
      for (let q = 0; q < 3; q++) this.T[c + q] = Math.exp(-(BR[q] * oR + BMA * oM + BO[q] * oO));
    }
  }
  private muOf(v: number) { const x = v * 2 - 1; return Math.sign(x) * x * x * (x < 0 ? 0.35 : 1); }
  private vOf(mu: number) { return (mu < 0 ? -Math.sqrt(-mu / 0.35) : Math.sqrt(mu)) * 0.5 + 0.5; }
  /** Share of light left on the way in from outside, seen from height h (km) toward cos(zenith) = mu. */
  transmittance(h: number, mu: number, o: Float64Array): Float64Array {
    const u = Math.sqrt(clamp01(h / (RT - RG))) * (NH - 1), v = clamp01(this.vOf(mu)) * (NMU - 1), i = Math.min(NH - 2, u | 0), j = Math.min(NMU - 2, v | 0), a = u - i, b = v - j, c = (i * NMU + j) * 3, T = this.T;
    for (let q = 0; q < 3; q++) o[q] = lerp(lerp(T[c + q], T[c + 3 + q], b), lerp(T[c + NMU * 3 + q], T[c + NMU * 3 + 3 + q], b), a); return o;
  }
  private readonly t1 = new Float64Array(3); private readonly t2 = new Float64Array(3); private readonly d = new Float64Array(3);
  /** Radiance of the clear sky toward `elev` (rad), `az` rad away from the sun's azimuth. */
  sky(elev: number, az: number, sunElev: number, o: Float64Array, steps = 18): Float64Array {
    const h0 = 0.15, r = RG + h0, mu = Math.sin(Math.max(elev, 0.002)), nu = Math.cos(elev) * Math.cos(sunElev) * Math.cos(az) + Math.sin(elev) * Math.sin(sunElev);
    const b = r * mu, len = -b + Math.sqrt(b * b - (r * r - RT * RT)), pR = (3 / (16 * Math.PI)) * (1 + nu * nu), g = 0.78, g2 = g * g;
    const pM = ((3 / (8 * Math.PI)) * ((1 - g2) * (1 + nu * nu))) / ((2 + g2) * Math.pow(1 + g2 - 2 * g * nu, 1.5)), iso = 1 / (4 * Math.PI), ss = Math.sin(sunElev);
    let oR = 0, oM = 0, oO = 0; o[0] = o[1] = o[2] = 0; const d = this.d, t1 = this.t1, t2 = this.t2;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) ** 2 * len, e = ((k + 1) / steps) ** 2 * len, dt = e - a, t = (a + e) / 2, rr = Math.sqrt(r * r + t * t + 2 * b * t), h = Math.max(0, rr - RG); this.density(h, d);
      // Sun's zenith cosine at this point of the ray (matters at dusk, when the far end is still lit)
      const dS = ss * r + nu * t, ms = dS / rr; this.transmittance(h, ms, t1); this.transmittance(h, Math.min(1, ms + 0.16), t2);
      for (let q = 0; q < 3; q++) {
        const ext = Math.exp(-(BR[q] * (oR + (d[0] * dt) / 2) + BMA * (oM + (d[1] * dt) / 2) + BO[q] * (oO + (d[2] * dt) / 2)));
        o[q] += ext * dt * ((BR[q] * d[0] * pR + BM * d[1] * pM) * t1[q] + (BR[q] * d[0] + BM * d[1]) * iso * MS[q] * t2[q]) * SUN_E;
      }
      oR += d[0] * dt; oM += d[1] * dt; oO += d[2] * dt;
    }
    return o;
  }
}

export interface SkyState {
  sun: SunPlace; moon: SunPlace;
  /** 0 day .. 1 night. */
  night: number;
  /** Colour and strength of the one shadow-casting light: the sun, or the moon after dusk. */
  light: { x: number; y: number; z: number; r: number; g: number; b: number; isMoon: boolean };
  /** Colour the sky adds when the cloud is closed: a grey lid lit from above. */
  overcast: number; lid: [number, number, number];
  /** Horizon colours toward the sun, across it and away from it. */
  fog: [number, number, number][];
  fogDensity: number; exposure: number;
}
export const LUT_W = 32, LUT_H = 48;
/** Elevation of a row of the table: dense near the horizon. */
export const lutElevation = (v: number) => v * v * (Math.PI / 2);

/** Azimuth away from the sun of a column: dense around the sun. */
export const lutAzimuth = (u: number) => u * u * Math.PI;

/** Fills `lut` (LUT_W x LUT_H, RGB floats: azimuth away from the sun by elevation) and returns all light of the moment. */
export function computeSky(atm: Atmosphere, hours: number, cloud: number, rain: number, lut: Float32Array | null): SkyState {
  const sun = sunDirection(hours), moon = moonDirection(hours), deg = sun.elevation / DEG, night = 1 - smoothstep(-7, 5, deg), c = new Float64Array(3);
  const overcast = Math.max(smoothstep(0.55, 1, cloud), smoothstep(0, 0.35, rain) * 0.96), veil = lerp(1, 0.02, Math.pow(overcast, 0.8)) * lerp(1, 0.8, smoothstep(0.25, 0.7, cloud));
  // Direct light. The disc is half a degree wide, so it does not switch off at once at the horizon
  atm.transmittance(0.15, Math.max(sun.y, -0.004), c); const up = smoothstep(-1.6, 1.8, deg), moonUp = smoothstep(-5, -10, deg);
  const light = { x: sun.x, y: Math.max(sun.y, 0.015), z: sun.z, r: c[0] * SUN_E * up * veil, g: c[1] * SUN_E * up * veil, b: c[2] * SUN_E * up * veil, isMoon: false };
  if (deg < -3) { light.x = moon.x; light.y = moon.y; light.z = moon.z; const m = MOON_E * moonUp * lerp(1, 0.12, overcast); light.r = 0.62 * m; light.g = 0.76 * m; light.b = 1 * m; light.isMoon = true; }
  const l = Math.hypot(light.x, light.y, light.z); light.x /= l; light.y /= l; light.z /= l;
  // Night sky glow, never quite black
  const NIGHT = [0.0052, 0.0082, 0.0165], ng = night * 1.15;
  if (lut) for (let j = 0; j < LUT_H; j++) for (let i = 0; i < LUT_W; i++) {
    const el = lutElevation(j / (LUT_H - 1)); atm.sky(el, lutAzimuth(i / (LUT_W - 1)), sun.elevation, c, 16); const k = (j * LUT_W + i) * 3, hz = 1 + 1.3 * Math.exp(-el * 7);
    for (let q = 0; q < 3; q++) lut[k + q] = c[q] + NIGHT[q] * ng * hz;
  }
  // The lid: light that falls on the cloud's top, thinned and greyed
  const z = new Float64Array(3); atm.sky(1.2, 1.5, sun.elevation, z, 12); const Y = z[0] * 0.3 + z[1] * 0.5 + z[2] * 0.2, top = Math.max(0, sun.y) * SUN_E * 0.075 + Y * 0.6, thick = lerp(1, 0.55, rain);
  const lid: [number, number, number] = [(top * 0.96 + NIGHT[0] * ng) * thick, (top * 1.0 + NIGHT[1] * ng) * thick, (top * 1.07 + NIGHT[2] * ng * 0.8) * thick];
  const fog: [number, number, number][] = [0, Math.PI / 2, Math.PI].map(az => { atm.sky(3.2 * DEG, az, sun.elevation, c, 18); return [0, 1, 2].map(q => lerp(c[q] + NIGHT[q] * ng * 1.9, lid[q] * 0.92, overcast)) as [number, number, number]; });
  const fogDensity = lerp(1 / 9500, 1 / 3800, overcast) + rain * rain * (1 / 900) + rain * (1 / 2600);
  // Exposure follows the light that reaches the ground, but only part of the way, so dusk looks like dusk
  const E = (light.r * 0.3 + light.g * 0.55 + light.b * 0.15) * Math.max(0.2, light.y) + Math.PI * (fog[1][1] * 0.35 + lerp(Y, lid[1], overcast) * 0.65);
  const exposure = clamp(0.96 * (1 + 0.28 * overcast * (1 - night)) * Math.pow(3.9 / Math.max(E, 1e-3), 0.55), 0.6, 3.6); // a grey day has no highlights to protect, so it may be shown brighter
  return { sun, moon, night, light, overcast, lid, fog, fogDensity, exposure };
}
