// Weather over a session: rain keyframes, water on the road, temperatures, rubber, wind and the clock.
// Water is a film in millimetres (fills with rain, drains by gravity, evaporates, is thrown off by tyres); Environment.wetness is a view of it.
import { clamp, clamp01, DEG, mod } from '../core/math';
import { noise2 } from '../core/rng';
import type { Environment } from '../core/types';

export interface WeatherKey { t: number; rain: number; cloud: number }
export interface WeatherOptions {
  /** Keyframes over session time, seconds, any order. Without them rain and cloud stay as the environment has them. */
  weather?: WeatherKey[];
  /** Hours of clock time per real hour. */
  timeScale?: number;
  seed?: number;
}
const FILM = 0.7; // mm at which wetness reaches 63 percent
export const wetnessOfFilm = (mm: number): number => (mm <= 0.0015 ? 0 : 1 - Math.exp(-mm / FILM));
export const filmOfWetness = (w: number): number => (w <= 0 ? 0 : -FILM * Math.log(1 - Math.min(w, 0.985)));
/** Rainfall in mm per minute. 1 = 66 mm/h, a proper downpour. */
export const rainRate = (rain: number): number => 1.1 * Math.pow(clamp01(rain), 1.4);
/** Height of the sun as a factor 0..1 (sunrise 6:00, sunset 18:30). */
export const sunFactor = (hour: number): number => Math.max(0, Math.sin((Math.PI * (mod(hour, 24) - 6)) / 12.5));

export class WeatherModel {
  readonly env: Environment; readonly timeScale: number; readonly keys: WeatherKey[];
  /** Water film, mm. */
  film: number; time = 0;
  private readonly seed: number; private readonly baseX: number; private readonly baseZ: number;
  private readonly trackBias: number; private readonly airBase: number;
  constructor(env: Environment, o: WeatherOptions = {}) {
    this.env = env; this.timeScale = o.timeScale ?? 1; this.seed = (o.seed ?? 1) | 0; this.keys = [...(o.weather ?? [])].sort((a, b) => a.t - b.t);
    this.film = filmOfWetness(env.wetness); this.baseX = env.windX; this.baseZ = env.windZ;
    if (this.keys.length) this.sky();
    // Whatever temperatures the session starts with are the balance for its starting conditions, so constant weather keeps them constant
    this.airBase = env.airTemp - this.airSwing(); this.trackBias = (env.trackTemp - env.airTemp - this.solar()) / Math.max(0.1, 1 - env.wetness);
  }
  private airSwing() { const e = this.env; return 4.5 * Math.cos(((e.timeOfDay - 15) * Math.PI) / 12) - 4 * e.rain; }
  /** Heat of the road above the air at balance, °C. */
  private solar() { const e = this.env, q = sunFactor(e.timeOfDay); return (24 * q * (1 - 0.72 * e.cloud) - 2.5 * (q > 0 ? 0 : 1 - e.cloud)) * (1 - 0.85 * e.wetness); }
  private sky() {
    const K = this.keys, t = this.time, e = this.env, n = K.length; let i = 0; while (i < n && K[i].t <= t) i++;
    if (i === 0) { e.rain = clamp01(K[0].rain); e.cloud = clamp01(K[0].cloud); } else if (i === n) { e.rain = clamp01(K[n - 1].rain); e.cloud = clamp01(K[n - 1].cloud); }
    else { const a = K[i - 1], b = K[i], f = (t - a.t) / (b.t - a.t); e.rain = clamp01(a.rain + (b.rain - a.rain) * f); e.cloud = clamp01(a.cloud + (b.cloud - a.cloud) * f); }
  }
  /** Rain and cloud `ahead` seconds from now, for radio messages and pit strategy. */
  forecast(ahead: number, out: { rain: number; cloud: number }): void { const e = this.env, r = e.rain, c = e.cloud, t = this.time; if (this.keys.length) { this.time = t + ahead; this.sky(); this.time = t; } out.rain = e.rain; out.cloud = e.cloud; e.rain = r; e.cloud = c; }
  /** Advances by dt seconds of session time. `passes` = cars passing any one point of the track during dt (distance driven by all / lap length). */
  step(dt: number, passes: number): void {
    const e = this.env, min = dt / 60; this.time += dt; e.timeOfDay = mod(e.timeOfDay + (dt * this.timeScale) / 3600, 24);
    if (this.keys.length) this.sky();
    // Water balance, mm
    const wind = Math.sqrt(e.windX * e.windX + e.windZ * e.windZ); let h = this.film;
    if (h > 0 || e.rain > 0) {
      const evap = 0.022 * clamp(1 + (e.trackTemp - 15) / 15, 0.3, 4) * (1 + wind / 6) * (1 - 0.85 * e.rain) * (1 - 0.4 * e.cloud);
      const run = Math.max(0, h - 0.04);                      // the texture of the asphalt holds the last film
      h += (rainRate(e.rain) - evap - 0.35 * run * Math.sqrt(run)) * min - h * 0.02 * passes;
      this.film = h = h > 0 ? h : 0;
    }
    e.wetness = wetnessOfFilm(h);
    // Temperatures: slow in game time, but rain cools the road at its own pace
    const game = dt * Math.max(1, this.timeScale);
    e.airTemp += (this.airBase + this.airSwing() - e.airTemp) * (1 - Math.exp(-game / 1200 - (e.rain * dt) / 400));
    e.trackTemp += (e.airTemp + this.solar() + this.trackBias * (1 - e.wetness) - e.trackTemp) * (1 - Math.exp(-game / 900 - (e.rain * dt) / 150));
    // Rubber: laid down by dry running, washed off by rain
    e.rubber = clamp01(e.rubber + 0.0009 * passes * (1 - e.rubber) * (1 - e.wetness) - (e.rubber > 0.15 ? (e.rubber - 0.15) * e.rain * e.wetness * (dt / 900) : 0));
    // Wind: gusts and a wandering direction from smooth noise
    const t = this.time, gust = 1 + 0.32 * noise2(t / 6, 0.5, this.seed) + 0.16 * noise2(t / 1.9, 7.5, this.seed), k = Math.max(0, gust) * (1 + 0.8 * e.rain), a = 16 * DEG * noise2(t / 23, 3.5, this.seed), c = Math.cos(a), s = Math.sin(a);
    e.windX = (this.baseX * c - this.baseZ * s) * k; e.windZ = (this.baseX * s + this.baseZ * c) * k;
  }
}
