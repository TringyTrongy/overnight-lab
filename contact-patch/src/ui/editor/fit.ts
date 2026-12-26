// From a wobbly hand-drawn stroke to a clean circuit: even out, close, smooth, untangle, then choose as few control points as the shape needs.
import { clamp, mod } from '../../core/math';
import type { TrackDef, TrackPoint } from '../../core/types';
import { newPoint, replaceAll, replaceSpan, untangle } from './doc';
import { Shape, crossings, isTight, MIN_RADIUS } from './shape';

export interface P2 { x: number; z: number }
const dist = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.z - b.z);
export const pathLength = (p: readonly P2[], closed = false) => { let L = 0; for (let i = 1; i < p.length; i++) L += dist(p[i - 1], p[i]); if (closed && p.length > 1) L += dist(p[p.length - 1], p[0]); return L; };

/** Evenly spaced points along a path. Closed paths do not repeat the first point. */
export function resample(p: readonly P2[], step: number, closed: boolean): P2[] {
  const q = closed ? [...p, p[0]] : p, L = pathLength(q), n = Math.max(closed ? 8 : 2, Math.round(L / step)), d = L / n, out: P2[] = []; let i = 0, a = 0, l = q.length > 1 ? dist(q[0], q[1]) : 0;
  for (let k = 0; k < (closed ? n : n + 1); k++) { const s = Math.min(k * d, L); while (i < q.length - 2 && a + l < s) { a += l; i++; l = dist(q[i], q[i + 1]); } const f = l > 0 ? clamp((s - a) / l, 0, 1) : 0; out.push({ x: q[i].x + (q[i + 1].x - q[i].x) * f, z: q[i].z + (q[i + 1].z - q[i].z) * f }); } return out;
}
/** Gaussian smoothing that does not shrink the shape much (a second pass pushes back). sigma in samples. */
export function smoothPath(p: readonly P2[], sigma: number, closed: boolean): P2[] {
  if (sigma < 0.3 || p.length < 5) return p.slice(); const n = p.length, R = Math.min(Math.ceil(sigma * 2.6), n - 1), w: number[] = []; for (let i = 0; i <= R; i++) w.push(Math.exp((-i * i) / (2 * sigma * sigma)));
  const pass = (q: readonly P2[]): P2[] => q.map((c, i) => { let x = c.x * w[0], z = c.z * w[0], s = w[0]; const r = closed ? R : Math.min(R, i, n - 1 - i); for (let k = 1; k <= r; k++) { const a = q[mod(i - k, n)], b = q[(i + k) % n]; x += w[k] * (a.x + b.x); z += w[k] * (a.z + b.z); s += 2 * w[k]; } return { x: x / s, z: z / s }; });
  const a = pass(p), b = pass(a); return a.map((q, i) => ({ x: q.x + (q.x - b[i].x) * 0.85, z: q.z + (q.z - b[i].z) * 0.85 }));
}
const hit = (a: P2, b: P2, c: P2, d: P2) => { const o = (p: P2, q: P2, r: P2) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
/** Removes every self-crossing: small loops are cut off, large ones are untangled by driving the piece between the other way. */
export function untanglePath(p: P2[], closed: boolean): P2[] {
  for (let g = 0; g < 400; g++) {
    const n = p.length, e = closed ? n : n - 1; let done = true;
    out: for (let i = 0; i < e; i++) for (let j = i + 2; j < e; j++) { if (closed && i === 0 && j === n - 1) continue; const a = p[i], b = p[(i + 1) % n], c = p[j], d = p[(j + 1) % n]; if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x) || !hit(a, b, c, d)) continue;
      const inner = j - i; if (inner < n * 0.12) p = [...p.slice(0, i + 1), ...p.slice(j + 1)]; else if (closed && n - inner < n * 0.12) p = p.slice(i + 1, j + 1); else p = [...p.slice(0, i + 1), ...p.slice(i + 1, j + 1).reverse(), ...p.slice(j + 1)]; done = false; break out; }
    if (done) break;
  } return p;
}
const curv = (a: P2, b: P2, c: P2) => { const x1 = b.x - a.x, z1 = b.z - a.z, x2 = c.x - b.x, z2 = c.z - b.z, l1 = Math.hypot(x1, z1), l2 = Math.hypot(x2, z2), l3 = Math.hypot(c.x - a.x, c.z - a.z); return (2 * (x1 * z2 - z1 * x2)) / (l1 * l2 * l3 || 1); };
/** Opens up corners tighter than `minR` by easing them toward their neighbours. */
export function openCorners(p: P2[], minR: number, closed: boolean): P2[] {
  const n = p.length, st = Math.max(1, Math.round((minR * 0.5) / (pathLength(p, closed) / n)));
  for (let g = 0; g < 250; g++) { let bad = false; const q = p.slice(); for (let i = closed ? 0 : st; i < (closed ? n : n - st); i++) { if (Math.abs(curv(p[mod(i - st, n)], p[i], p[(i + st) % n])) <= 1 / minR) continue; bad = true; for (let k = -st; k <= st; k++) { const e = i + k; if (!closed && (e < 1 || e >= n - 1)) continue; const c = mod(e, n), a = p[mod(e - st, n)] ?? p[c], b = p[(e + st) % n] ?? p[c], f = 0.35 * (1 - Math.abs(k) / (st + 1)); q[c] = { x: p[c].x + ((a.x + b.x) / 2 - p[c].x) * f, z: p[c].z + ((a.z + b.z) / 2 - p[c].z) * f }; } } p = q; if (!bad) break; } return p;
}
/** Presses long, nearly straight pieces flat. */
function flatten(p: P2[], closed: boolean, step: number, tol: number, minLen: number): P2[] {
  const n = p.length, q = p.slice(), dev = (i: number, len: number) => { const a = p[mod(i, n)], b = p[mod(i + len, n)], L = dist(a, b) || 1; let m = 0; for (let k = 1; k < len; k++) { const c = p[mod(i + k, n)]; m = Math.max(m, Math.abs((c.x - a.x) * (b.z - a.z) - (c.z - a.z) * (b.x - a.x)) / L); if (m > tol) return m; } return m; };
  const min = Math.ceil(minLen / step), lim = closed ? n : n - 1; let i = 0; while (i < lim) { let len = min; if ((!closed && i + len > lim) || len >= n * 0.45 || dev(i, len) > tol) { i++; continue; } while (len < n * 0.45 && (closed || i + len + 2 <= lim) && dev(i, len + 2) <= tol) len += 2;
    const a = p[mod(i, n)], b = p[mod(i + len, n)], ex = b.x - a.x, ez = b.z - a.z, L = ex * ex + ez * ez; for (let k = 1; k < len; k++) { const c = p[mod(i + k, n)], f = ((c.x - a.x) * ex + (c.z - a.z) * ez) / L, w = Math.min(1, k / 4, (len - k) / 4), x = a.x + ex * f, z = a.z + ez * f; q[mod(i + k, n)] = { x: c.x + (x - c.x) * w, z: c.z + (z - c.z) * w }; } i += len; } return q;
}
/** Control points where the shape needs them: close together in tight corners, far apart on straights. Indexes into p. */
export function pickPoints(p: readonly P2[], closed: boolean, density = 1): number[] {
  const n = p.length, L = pathLength(p, closed), step = L / (closed ? n : n - 1), st = Math.max(1, Math.round(10 / step)), w = new Float64Array(n);
  for (let i = 0; i < n; i++) { const a = closed ? p[mod(i - st, n)] : p[Math.max(0, i - st)], b = closed ? p[(i + st) % n] : p[Math.min(n - 1, i + st)]; const k = a === p[i] || b === p[i] ? 0 : Math.abs(curv(a, p[i], b)); w[i] = 1 / clamp(0.62 / (k + 1e-4), 16, 130); }
  const R = Math.max(1, Math.round(24 / step)), sm = w.map((_, i) => { let m = 0; for (let k = -R; k <= R; k++) { const e = closed ? mod(i + k, n) : clamp(i + k, 0, n - 1); m = Math.max(m, w[e] * (1 - (0.45 * Math.abs(k)) / R)); } return m; });
  let T = 0; for (const v of sm) T += v * step * density; const c = Math.max(closed ? 8 : 1, Math.round(T)), out: number[] = []; let acc = 0, next = 0;
  for (let i = 0; i < n && out.length < c; i++) { if (acc >= next - 1e-9) { out.push(i); next += T / c; } acc += sm[i] * step * density; } if (!closed && out[out.length - 1] !== n - 1) { if (out.length > 1 && n - 1 - out[out.length - 1] < 10 / step) out.pop(); out.push(n - 1); } return out;
}
export interface FitResult { points: TrackPoint[]; problem: string | null; length: number }
export const MIN_LENGTH = 850;
/**
 * Fits a closed circuit through a stroke in world metres. `noise` is how far the hand strays, in metres (about 3 screen pixels works well).
 * The result has no crossings and no corner tighter than `minR`, or `problem` says why there is none.
 */
export function fitCircuit(raw: readonly P2[], o: { noise?: number; minR?: number; halfWidth?: number } = {}): FitResult {
  const hw = o.halfWidth ?? 6, minR = Math.max(o.minR ?? 16, MIN_RADIUS + 2, hw + 6), fail = (problem: string): FitResult => ({ points: [], problem, length: 0 }); let p = raw.filter((q, i) => Number.isFinite(q.x + q.z) && (i === 0 || dist(q, raw[i - 1]) > 1e-3)); if (p.length < 4) return fail('That was too short to make a circuit. Draw one loop without lifting.');
  let L = pathLength(p); if (L < MIN_LENGTH) return fail(`That loop is about ${Math.round(L)} m round. Zoom out or draw it larger: a circuit needs at least ${MIN_LENGTH} m.`);
  p = closeLoop(resample(p, clamp(L / 600, 2, 10), false)); L = pathLength(p, true); const step = clamp(L / 700, 2, 8); p = resample(p, step, true);
  const noise = clamp(o.noise ?? 6, 1, 60), box = p.reduce((b, q) => [Math.min(b[0], q.x), Math.max(b[1], q.x), Math.min(b[2], q.z), Math.max(b[3], q.z)], [1e9, -1e9, 1e9, -1e9]);
  if (Math.min(box[1] - box[0], box[3] - box[2]) < minR * 2.2) return fail('That is nearly a line. Draw a loop that comes back to where it began.');
  let sig = clamp((noise * 2.4) / step, 1.2, p.length / 24); let best: TrackPoint[] | null = null;
  for (let tries = 0; tries < 9; tries++) {
    let q = resample(untanglePath(resample(smoothPath(p, sig, true), step, true), true), step, true); q = flatten(q, true, step, Math.max(3, noise * 0.7), 120); q = smoothPath(q, Math.max(1.2, 14 / step), true); q = openCorners(q, minR * 1.25, true); q = resample(untanglePath(q, true), step, true);
    if (pathLength(q, true) < MIN_LENGTH * 0.7) break;
    for (const dens of [1, 1.35]) { const pts = pickPoints(q, true, dens).map(i => newPoint(Math.round(q[i].x * 10) / 10, Math.round(q[i].z * 10) / 10)); for (const v of pts) v.wl = v.wr = hw; const s = new Shape(pts); if (crossings(s, 1).length === 0) { best ??= pts; let ok = true; for (let i = 0; i < s.n && ok; i++) ok = !isTight(s, i, minR * 0.8); if (ok && !touches(s, hw)) return { points: pts, problem: null, length: s.length }; best = pts; } }
    sig = Math.min(sig * 1.35, p.length / 10);
  }
  if (best) return { points: best, problem: null, length: new Shape(best).length };
  return fail('That stroke folds over itself too much to read as one road. Try a simpler loop.');
}
/** True when two parts of the lap run closer than two road widths. */
export function touches(s: Shape, hw: number): boolean { const D = 4 * hw, st = 3; for (let i = 0; i < s.n; i += st) for (let j = i + st; j < s.n; j += st) { if ((s.x[i] - s.x[j]) ** 2 + (s.z[i] - s.z[j]) ** 2 > D * D) continue; const g = s.a[j] - s.a[i]; if (Math.min(g, s.length - g) > D * 3.2) return true; } return false; }
/** Joins the ends: cuts off an overlap when the hand went past the start, otherwise bridges the gap. */
function closeLoop(p: P2[]): P2[] {
  const n = p.length, w = Math.floor(n * 0.22); let bi = 0, bj = n - 1, b = dist(p[0], p[n - 1]) ; const gap = b, st = pathLength(p) / n;
  for (let i = 0; i < w; i++) for (let j = n - w; j < n; j++) { const d = dist(p[i], p[j]) + 0.12 * (i + (n - 1 - j)) * st * (gap < 1e-9 ? 1 : 0.25); if (d < b) { b = d; bi = i; bj = j; } }
  const q = p.slice(bi, bj + 1); if (q.length > 3 && dist(q[0], q[q.length - 1]) < 1e-3) q.pop(); return q;
}
/** Points for an open piece of road along a stroke, ends included. */
export function fitOpen(raw: readonly P2[], o: { noise?: number; minR?: number } = {}): P2[] {
  const L = pathLength(raw), step = clamp(L / 300, 2, 6), noise = clamp(o.noise ?? 6, 1, 60), minR = o.minR ?? 16; let p = smoothPath(resample(raw, step, false), clamp((noise * 2.4) / step, 1, 40), false); p = openCorners(untanglePath(p, false), minR * 1.25, false); p = resample(flatten(resample(p, step, false), false, step, Math.max(3, noise * 0.7), 120), step, false); return pickPoints(p, false).map(i => p[i]);
}
/**
 * Redraws part of a circuit: the stroke starts and ends on the road, and replaces the stretch between. Null when it does not touch the road at both ends.
 */
export function redrawSection(d: TrackDef, raw: readonly P2[], o: { noise?: number; reach?: number } = {}): TrackDef | null {
  if (raw.length < 3) return null; const s = new Shape(d.points), m = d.points.length, A = s.nearest(raw[0].x, raw[0].z), B = s.nearest(raw[raw.length - 1].x, raw[raw.length - 1].z), reach = o.reach ?? 20; if (A.dist > reach || B.dist > reach || pathLength(raw) < 40) return null;
  const fwd = s.dist(A.u, B.u), back = s.length - fwd; // which way round is being replaced: the way the stroke sets off, or the shorter one when that is not clear
  const k = Math.min(raw.length - 1, Math.max(1, Math.floor(raw.length * 0.15))), dx = raw[k].x - raw[0].x, dz = raw[k].z - raw[0].z, tl = s.pos(A.u), along = (dx * tl.tx + dz * tl.tz) / (Math.hypot(dx, dz) || 1), dir = Math.abs(along) > 0.5 && Math.min(fwd, back) > s.length * 0.3 ? along > 0 : fwd <= back;
  const r = dir ? raw : raw.slice().reverse(), u0 = dir ? A.u : B.u, u1 = dir ? B.u : A.u, span = s.dist(u0, u1); if (span < 5) return null;
  const pad = 22; let a = Math.floor(u0), b = Math.ceil(u1) % m; if (s.dist(a, u0) < pad) a = mod(a - 1, m); if (s.dist(u1, b) < pad) b = (b + 1) % m;
  if (s.dist(a, b) < span || a === b) return null; const w = (f: number, e: 'wl' | 'wr' | 'bank') => { const P = d.points[a], Q = d.points[b]; return P[e] + (Q[e] - P[e]) * f; };
  const c = [s.pos(u0), ...r, s.pos(u1)], pts = fitOpen(c, o), L = pathLength(pts) || 1; let acc = 0; const y0 = s.pos(u0).y, y1 = s.pos(u1).y;
  const mids = pts.map((p, i): TrackPoint => { if (i) acc += dist(pts[i - 1], p); const f = acc / L; return { x: p.x, z: p.z, y: y0 + (y1 - y0) * f, wl: w(f, 'wl'), wr: w(f, 'wr'), bank: 0 }; });
  const n = replaceSpan(d, a, b, mids); return n === d ? null : n;
}
/** The same road with fewer control points: as few as keep the centreline within `tol` metres. Heights, widths and banking are read off at the new points. */
export function simplify(d: TrackDef, tol = 0.6): TrackDef {
  const s = new Shape(d.points, 3), n = Math.round(s.length / 4), path: P2[] = []; for (let i = 0; i < n; i++) path.push(s.pos(s.uOfA((i * s.length) / n)));
  for (let dens = 0.7; dens < 6; dens *= 1.18) {
    const pts = pickPoints(path, true, dens).map((i): TrackPoint => { const u = s.uOfA((i * s.length) / n), p = path[i]; return { x: p.x, z: p.z, y: s.at(s.y, u), wl: s.at(s.wl, u), wr: s.at(s.wr, u), bank: Math.atan(s.at(s.bank, u)) * (180 / Math.PI) }; }); if (pts.length >= d.points.length) return d;
    const e = new Shape(pts); let worst = 0; for (let i = 0; i < n && worst <= tol; i++) { const h = e.nearest(path[i].x, path[i].z); worst = Math.max(worst, h.dist, Math.abs(e.at(e.y, h.u) - s.at(s.y, s.uOfA((i * s.length) / n))) * 1.5); } if (worst <= tol) return replaceAll(d, pts);
  } return d;
}
/** Eases every corner that is too tight, moving as few points as possible. */
export function relaxTight(d: TrackDef, minR = MIN_RADIUS + 3): TrackDef {
  const m = d.points.length; let pts = d.points.slice();
  for (let g = 0; g < 160; g++) { const s = new Shape(pts, 5), w = new Map<number, number>(); for (let i = 0; i < s.n; i++) if (isTight(s, i, minR)) { const u = s.u[i], a = Math.floor(u), f = u - a; w.set(a, Math.max(w.get(a) ?? 0, 1 - f * 0.6)); w.set((a + 1) % m, Math.max(w.get((a + 1) % m) ?? 0, 0.4 + f * 0.6)); } if (!w.size) break;
    const q = pts.slice(); for (const [i, f] of w) { const a = pts[mod(i - 1, m)], b = pts[(i + 1) % m], p = pts[i], la = dist(a, p), lb = dist(p, b), t = la / (la + lb || 1); q[i] = { ...p, x: p.x + (a.x + (b.x - a.x) * t - p.x) * 0.22 * f, z: p.z + (a.z + (b.z - a.z) * t - p.z) * 0.22 * f }; } pts = q; }
  return { ...d, points: pts };
}
/** Untangles every crossing of the road itself. */
export function removeCrossings(d: TrackDef): TrackDef {
  for (let g = 0; g < 40; g++) { const s = new Shape(d.points), c = crossings(s, 1)[0]; if (!c) break; const m = d.points.length, a = Math.floor(c.ua), b = Math.floor(c.ub); if (a === b || (a + 1) % m === b && s.dist(c.ua, c.ub) < 120 || (b + 1) % m === a && s.dist(c.ub, c.ua) < 120) { const e = relaxTight(d, 20); if (crossings(new Shape(e.points), 1).length === 0) return e; const mid = Math.max(a, b); const pts = d.points.slice(); if (pts.length <= 5) return e; pts.splice(mid, 1); d = { ...replaceSpan(d, mod(mid - 1, m), (mid + 1) % m, []) }; continue; }
    const lo = Math.min(a, b), hi = Math.max(a, b); d = hi - lo <= m - (hi - lo) ? untangle(d, lo + 1, hi) : untangle(d, (hi + 1) % m, lo); } return d;
}
