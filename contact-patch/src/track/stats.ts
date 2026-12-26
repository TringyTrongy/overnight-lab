import { G, mod } from '../core/math';
import { Surface } from '../core/types';
import type { TrackModel } from './model';

export interface TrackStats {
  length: number; corners: number; left: number; right: number;
  /** Highest minus lowest point of the road, and the metres climbed in one lap. */
  elevation: number; climb: number;
  maxGrade: number; minRadius: number; minWidth: number; maxWidth: number;
  /** Longest stretch without a corner tighter than 360 m, m. */
  longestStraight: number;
  /** Rough figures for a quick GT car, from a point-mass estimate. */
  topSpeed: number; lapTime: number;
}
/** Point-mass speed estimate of a GT-like car on the centreline, m/s at every sample of `track`. Good for judging layouts and runoff, not for racing. */
export function roughSpeeds(track: TrackModel, mu = 1.45, downforce = 0.0002 /* extra load per (m/s)^2, as a share of the weight */, power = 300 /* W/kg */): Float32Array {
  const n = track.n, ds = track.ds, v = new Float32Array(n), kv = 0.00055; // drag, 1/m
  for (let i = 0; i < n; i++) { const k = Math.abs(track.curvature[i]) * 0.8, t = track.bank[i] * Math.sign(-track.curvature[i]), m = mu + t; v[i] = Math.min(95, Math.sqrt((m * G) / Math.max(1e-5, k - mu * downforce * G))); }
  const lat = (i: number, u: number) => Math.min(1, (u * u * Math.abs(track.curvature[i]) * 0.8) / (mu * G * (1 + downforce * u * u)));
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < n; i++) { const u = v[i], k = (i + 1) % n, g = Math.sqrt(1 - lat(i, u) ** 2), a = Math.min(0.75 * G * mu * g, power / Math.max(8, u)) - kv * u * u - G * track.grade[i]; v[k] = Math.min(v[k], Math.sqrt(Math.max(9, u * u + 2 * a * ds))); }
    for (let i = n - 1; i >= 0; i--) { const u = v[(i + 1) % n], g = Math.sqrt(1 - lat(i, u) ** 2), a = mu * G * g * (1 + downforce * u * u) + kv * u * u + G * track.grade[i]; v[i] = Math.min(v[i], Math.sqrt(u * u + 2 * a * ds)); }
  }
  return v;
}
export function trackStats(track: TrackModel): TrackStats {
  const n = track.n, v = roughSpeeds(track); let climb = 0, maxGrade = 0, k = 1e-9, w0 = 99, w1 = 0, t = 0, top = 0, run = 0, longest = 0;
  for (let i = 0; i < n; i++) { const g = track.grade[i]; if (g > 0) climb += g * track.ds; maxGrade = Math.max(maxGrade, Math.abs(g)); k = Math.max(k, Math.abs(track.curvature[i])); const w = track.wl[i] + track.wr[i]; w0 = Math.min(w0, w); w1 = Math.max(w1, w); t += track.ds / v[i]; top = Math.max(top, v[i]); }
  for (let i = 0; i < 2 * n; i++) { if (Math.abs(track.curvature[i % n]) < 1 / 360) { run += track.ds; longest = Math.max(longest, run); } else run = 0; }
  const left = track.corners.filter(c => c.dir > 0).length;
  return { length: track.length, corners: track.corners.length, left, right: track.corners.length - left, elevation: track.bounds.maxY - track.bounds.minY, climb, maxGrade, minRadius: 1 / k, minWidth: w0, maxWidth: w1, longestStraight: Math.min(longest, track.length), topSpeed: top, lapTime: t };
}
/** Braking zones worth an overtake: where the estimate slows by at least `drop` m/s, hardest first. */
export function brakingZones(track: TrackModel, drop = 18): { s0: number; s1: number; from: number; to: number; corner: string }[] {
  const v = roughSpeeds(track), n = track.n, out: { s0: number; s1: number; from: number; to: number; corner: string }[] = []; let st = 0; for (let i = 0; i < n; i++) if (v[i] > v[st]) st = i;
  for (let q = 0; q < n; q++) { let i = mod(st + q, n); if (v[(i + 1) % n] >= v[i]) continue; const a = i; while (q < n && v[(i + 1) % n] <= v[i]) { i = (i + 1) % n; q++; } if (v[a] - v[i] >= drop) { let name = ''; let bd = 120; for (const c of track.corners) { const d = Math.min(mod(c.apex - i * track.ds, track.length), mod(i * track.ds - c.apex, track.length)); if (d < bd) { bd = d; name = c.name; } } out.push({ s0: a * track.ds, s1: i * track.ds, from: v[a], to: v[i], corner: name }); } }
  return out.sort((a, b) => b.from - b.to - (a.from - a.to));
}
export const SURFACE_NAME: Record<number, string> = Object.fromEntries(Object.entries(Surface).map(([k, v]) => [v, k]));
