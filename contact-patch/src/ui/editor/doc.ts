// The editor's document model. Pure functions only: every command takes a TrackDef and returns a new one, sharing whatever did not change.
// Positions along the road (`u`) are kept in step with the points here, so kerbs, walls and names stay where they were put.
import { DEG, clamp, mod } from '../../core/math';
import type { KerbDef, RunoffDef, Side, ThemeId, TrackDef, TrackPoint, WallDef } from '../../core/types';
import type { TrackModel } from '../../track/model';
import { Shape, segmentLengths } from './shape';

export const MIN_POINTS = 4, MAX_POINTS = 800;
export type RangeKind = 'kerbs' | 'runoff' | 'walls';
export interface Range { from: number; to: number; side: Side }
export type RangeOf<K extends RangeKind> = K extends 'kerbs' ? KerbDef : K extends 'runoff' ? RunoffDef : WallDef;
type AnyRange = KerbDef | RunoffDef | WallDef;
const flipSide = (s: Side): Side => (s === 'L' ? 'R' : 'L');
const round = (v: number, d = 1e6) => Math.round(v * d) / d;

/** Rewrites every stored position. */
export function mapU(d: TrackDef, f: (u: number) => number, m = d.points.length): TrackDef {
  const g = (u: number) => { const v = mod(f(u), m); return v >= m ? 0 : v; };
  const o: TrackDef = { ...d, startU: g(d.startU), sectors: [g(d.sectors[0]), g(d.sectors[1])], kerbs: d.kerbs.map(r => ({ ...r, from: g(r.from), to: g(r.to) })), runoff: d.runoff.map(r => ({ ...r, from: g(r.from), to: g(r.to) })), walls: d.walls.map(r => ({ ...r, from: g(r.from), to: g(r.to) })), scenery: { ...d.scenery, grandstands: d.scenery.grandstands.map(s => ({ ...s, u: g(s.u) })) } };
  if (d.pit) o.pit = { ...d.pit, from: g(d.pit.from), to: g(d.pit.to) };
  if (d.corners) o.corners = d.corners.map(c => ({ ...c, u: g(c.u) }));
  return o;
}

// ─── points
/** Moves points without changing how many there are. Positions stay attached to the same stretch between the same two points. */
export function movePoints(d: TrackDef, ids: Iterable<number>, dx: number, dz: number): TrackDef { return editPoints(d, ids, p => ({ ...p, x: p.x + dx, z: p.z + dz })); }
export function editPoints(d: TrackDef, ids: Iterable<number>, f: (p: TrackPoint, i: number) => TrackPoint): TrackDef { const pts = d.points.slice(); for (const i of ids) if (pts[i]) pts[i] = tidy(f(pts[i], i)); return { ...d, points: pts }; }
export const LIMITS = { halfWidth: [2.5, 14], bank: [-20, 20], y: [-500, 3000], xz: [-8000, 8000] } as const;
const lim = (v: number, r: readonly [number, number], dflt: number) => (Number.isFinite(v) ? clamp(v, r[0], r[1]) : dflt);
const tidy = (p: TrackPoint): TrackPoint => ({ x: lim(p.x, LIMITS.xz, 0), z: lim(p.z, LIMITS.xz, 0), y: lim(p.y, LIMITS.y, 0), wl: lim(p.wl, LIMITS.halfWidth, 6), wr: lim(p.wr, LIMITS.halfWidth, 6), bank: lim(p.bank, LIMITS.bank, 0) });
export function transform(d: TrackDef, ids: Iterable<number>, cx: number, cz: number, angle: number, scale: number): TrackDef {
  const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale; return editPoints(d, ids, p => ({ ...p, x: cx + (p.x - cx) * c - (p.z - cz) * s, z: cz + (p.x - cx) * s + (p.z - cz) * c }));
}
/** How strongly a drag of `ids` pulls each point: 1 for the points themselves, falling smoothly to nothing `reach` metres along the road. */
export function softWeights(s: Shape, ids: Iterable<number>, reach: number): Map<number, number> {
  const own = new Set(ids), w = new Map<number, number>(), L = s.length; for (const i of own) w.set(i, 1); if (reach <= 0) return w;
  for (let j = 0; j < s.m; j++) { if (own.has(j)) continue; let d = Infinity; for (const i of own) { const q = Math.abs(s.pa[j] - s.pa[i]); d = Math.min(d, q, L - q); } if (d < reach) w.set(j, Math.cos((Math.PI / 2) * (d / reach)) ** 2); } return w;
}
export function pull(d: TrackDef, w: ReadonlyMap<number, number>, dx: number, dz: number, dy = 0): TrackDef { return editPoints(d, w.keys(), (p, i) => { const f = w.get(i)!; return { ...p, x: p.x + dx * f, z: p.z + dz * f, y: p.y + dy * f }; }); }
/**
 * Replaces the points strictly between `a` and `b` (going forward) with `mids`. Inserting, deleting and redrawing are all this one edit.
 * Positions inside the span keep their share of its length; positions elsewhere follow their points.
 */
export function replaceSpan(d: TrackDef, a: number, b: number, mids: readonly TrackPoint[]): TrackDef {
  const P = d.points, m = P.length; a = mod(a, m); b = mod(b, m); const inside = mod(b - a, m) - 1, rest = a === b ? 1 : m - inside; // a === b: everything but a
  if (rest + mids.length < MIN_POINTS || (mids.length > (a === b ? m - 1 : inside) && rest + mids.length > MAX_POINTS)) return d;
  const wrap = b <= a, shift = wrap ? b : 0, pts = wrap ? [...P.slice(b, a + 1), ...mids.map(tidy)] : [...P.slice(0, a + 1), ...mids.map(tidy), ...P.slice(b)], M = pts.length;
  const old = segmentLengths(P), nw = segmentLengths(pts), na = a - shift, cnt = a === b ? m : inside + 1, ncnt = mids.length + 1;
  let L0 = 0, L1 = 0; for (let i = 0; i < cnt; i++) L0 += old[(a + i) % m]; for (let i = 0; i < ncnt; i++) L1 += nw[(na + i) % M];
  return mapU({ ...d, points: pts }, u => {
    const q = mod(u - a, m), i = Math.floor(q); // position measured from point a
    if (i >= cnt) return u <= a || wrap ? u - shift : u + mids.length - inside;
    let s = 0; for (let e = 0; e < i; e++) s += old[(a + e) % m]; s = ((s + (q - i) * old[(a + i) % m]) / L0) * L1;
    for (let e = 0; e < ncnt; e++) { const l = nw[(na + e) % M]; if (s < l || e === ncnt - 1) return na + e + Math.min(1, s / l); s -= l; } return na;
  }, M);
}
/** Adds a control point on the road at u without disturbing its shape more than a spline must. Returns the new point's index too. */
export function insertAt(d: TrackDef, u: number, shape = new Shape(d.points)): { def: TrackDef; index: number } {
  const m = d.points.length; u = mod(u, m); const i = Math.floor(u), p = shape.pos(u);
  if (m >= MAX_POINTS) return { def: d, index: i };
  const np: TrackPoint = { x: p.x, z: p.z, y: p.y, wl: shape.at(shape.wl, u), wr: shape.at(shape.wr, u), bank: Math.atan(shape.at(shape.bank, u)) / DEG };
  const def = replaceSpan(d, i, i + 1, [np]); return { def, index: i === m - 1 ? def.points.length - 1 : i + 1 };
}
export function removePoints(d: TrackDef, ids: Iterable<number>): TrackDef {
  for (const i of [...new Set(ids)].sort((a, b) => b - a)) { const m = d.points.length; if (m <= MIN_POINTS || i < 0 || i >= m) continue; d = replaceSpan(d, i - 1, i + 1, []); }
  return d;
}
/** Renumbers the points so that point `k` becomes point 0. The road does not change. */
export function rotateIndex(d: TrackDef, k: number): TrackDef { const m = d.points.length; k = mod(k, m); return k === 0 ? d : mapU({ ...d, points: [...d.points.slice(k), ...d.points.slice(0, k)] }, u => u - k); }
/** Swaps in a whole new set of points and carries positions over by where they are in the world. */
export function replaceAll(d: TrackDef, pts: readonly TrackPoint[]): TrackDef {
  if (pts.length < MIN_POINTS || pts.length > MAX_POINTS) return d; const P = pts.map(tidy), a = new Shape(d.points), b = new Shape(P);
  return mapU({ ...d, points: P }, u => { const p = a.pos(u); return b.nearest(p.x, p.z).u; }, P.length);
}
/** Turns the direction of travel round. The road, and everything beside it, stays where it is. */
export function reverse(d: TrackDef): TrackDef {
  const m = d.points.length, sw = <T extends Range>(r: T): T => ({ ...r, from: r.to, to: r.from, side: flipSide(r.side) });
  const e: TrackDef = { ...d, points: d.points.map((_, i) => turned(d.points[(m - i) % m])), sectors: [d.sectors[1], d.sectors[0]], kerbs: d.kerbs.map(sw), runoff: d.runoff.map(sw), walls: d.walls.map(sw), scenery: { ...d.scenery, grandstands: d.scenery.grandstands.map(g => ({ ...g, side: flipSide(g.side) })) } };
  if (d.pit) e.pit = sw(d.pit); return mapU(e, u => m - u);
}
const turned = (p: TrackPoint): TrackPoint => ({ ...p, wl: p.wr, wr: p.wl, bank: p.bank === 0 ? 0 : -p.bank });
/** Reverses the order of points a..b (going forward), which removes the crossing between the stretches a-1..a and b..b+1. */
export function untangle(d: TrackDef, a: number, b: number): TrackDef {
  const m = d.points.length; d = rotateIndex(d, a); b = mod(b - a, m); if (b < 1) return d; // now the piece is 0..b
  const pts = [...d.points.slice(0, b + 1).reverse().map(turned), ...d.points.slice(b + 1)], f = (u: number) => (u <= b ? b - u : u), all = <T extends Range>(L: readonly T[]): T[] => L.flatMap(r => {
    const inn = clip(r, 0, b, m), out = subtract(r, 0, b, m); return [...inn.map(q => ({ ...q, from: b - q.to, to: b - q.from, side: flipSide(q.side) })), ...out];
  });
  const e: TrackDef = { ...d, points: pts, startU: f(d.startU), sectors: [f(d.sectors[0]), f(d.sectors[1])], kerbs: all(d.kerbs), runoff: all(d.runoff), walls: all(d.walls), scenery: { ...d.scenery, grandstands: d.scenery.grandstands.map(g => ({ ...g, u: f(g.u), side: g.u <= b ? flipSide(g.side) : g.side })) } };
  if (d.corners) e.corners = d.corners.map(c => ({ ...c, u: f(c.u) }));
  if (d.pit) { const p = d.pit, inP = p.from <= b && p.to <= b && p.from < p.to; if (inP) e.pit = { ...p, from: b - p.to, to: b - p.from, side: flipSide(p.side) }; else if (clip(p, 0, b, m).length) delete e.pit; }
  return e;
}

// ─── selections
/** Splits a set of point indexes into runs of neighbours round the lap, each in driving order. */
export function runs(ids: Iterable<number>, m: number): number[][] {
  const s = new Set([...ids].filter(i => i >= 0 && i < m)); if (s.size === m) return [[...s].sort((a, b) => a - b)]; const out: number[][] = [];
  for (const i of [...s].sort((a, b) => a - b)) { if (s.has(mod(i - 1, m))) continue; const r = [i]; let j = (i + 1) % m; while (s.has(j)) { r.push(j); j = (j + 1) % m; } out.push(r); } return out;
}
/** Puts each run of three or more selected points on the line between its ends. */
export function straighten(d: TrackDef, ids: Iterable<number>): TrackDef {
  const pts = d.points.slice(); let any = false;
  for (const r of runs(ids, pts.length)) { if (r.length < 3 || r.length === pts.length) continue; const A = pts[r[0]], B = pts[r[r.length - 1]], ex = B.x - A.x, ez = B.z - A.z, L = ex * ex + ez * ez; if (L < 1) continue; any = true;
    let last = 0; for (let q = 1; q < r.length - 1; q++) { const p = pts[r[q]], left = r.length - 1 - q, f = clamp(((p.x - A.x) * ex + (p.z - A.z) * ez) / L, last + 0.02, 1 - left * 0.02); last = f; pts[r[q]] = { ...p, x: A.x + ex * f, z: A.z + ez * f }; } }
  return any ? { ...d, points: pts } : d;
}
export function fitCircle(p: readonly { x: number; z: number }[]): { x: number; z: number; r: number } | null {
  const n = p.length; let mx = 0, mz = 0; for (const q of p) { mx += q.x / n; mz += q.z / n; } let uu = 0, vv = 0, uv = 0, uz = 0, vz = 0;
  for (const q of p) { const u = q.x - mx, v = q.z - mz, w = u * u + v * v; uu += u * u; vv += v * v; uv += u * v; uz += u * w; vz += v * w; }
  const D = 2 * (uu * vv - uv * uv); if (Math.abs(D) < 1e-6 * (uu + vv) ** 2) return null; const a = (uz * vv - vz * uv) / D, b = (vz * uu - uz * uv) / D; return { x: mx + a, z: mz + b, r: Math.sqrt(a * a + b * b + (uu + vv) / n) };
}
/** Puts each run of three or more selected points on an arc through its ends: the best-fitting radius, or the one given. */
export function constantRadius(d: TrackDef, ids: Iterable<number>, radius?: number): TrackDef {
  const pts = d.points.slice(); let any = false;
  for (const r of runs(ids, pts.length)) {
    if (r.length < 3 || r.length === pts.length) continue; const S = r.map(i => pts[i]), A = S[0], B = S[S.length - 1], ch = Math.hypot(B.x - A.x, B.z - A.z), fit = fitCircle(S); if (!fit || ch < 1) continue;
    const R = Math.max(radius ?? fit.r, ch / 2 + 0.01), nx = -(B.z - A.z) / ch, nz = (B.x - A.x) / ch, bulge = S.reduce((s, p) => s + (p.x - A.x) * nx + (p.z - A.z) * nz, 0), sg = Math.sign(bulge) || 1;
    const far = (fit.x - A.x) * nx * sg + (fit.z - A.z) * nz * sg > 0, h = Math.sqrt(R * R - (ch / 2) ** 2) * (far ? 1 : -1) * sg; // centre on the bulge side means more than half a circle
    const cx = (A.x + B.x) / 2 + nx * h, cz = (A.z + B.z) / 2 + nz * h, a0 = Math.atan2(A.z - cz, A.x - cx); let da = Math.atan2(B.z - cz, B.x - cx) - a0;
    const mid = { x: (A.x + B.x) / 2 + nx * (h + sg * R), z: (A.z + B.z) / 2 + nz * (h + sg * R) }, am = mod(Math.atan2(mid.z - cz, mid.x - cx) - a0, 2 * Math.PI); da = mod(da, 2 * Math.PI); if (am > da) da -= 2 * Math.PI;
    any = true; for (let q = 1; q < r.length - 1; q++) { const a = a0 + (da * q) / (r.length - 1); pts[r[q]] = { ...pts[r[q]], x: cx + R * Math.cos(a), z: cz + R * Math.sin(a) }; }
  }
  return any ? { ...d, points: pts } : d;
}
/** Eases kinks: each point moves toward the middle of its neighbours. */
export function smooth(d: TrackDef, ids: Iterable<number>, amount = 0.5): TrackDef { const P = d.points, m = P.length; return editPoints(d, ids, (p, i) => { const a = P[mod(i - 1, m)], b = P[(i + 1) % m]; return { ...p, x: p.x + ((a.x + b.x) / 2 - p.x) * amount, z: p.z + ((a.z + b.z) / 2 - p.z) * amount }; }); }
export function smoothHeights(d: TrackDef, ids: Iterable<number>, amount = 0.5): TrackDef { const P = d.points, m = P.length; return editPoints(d, ids, (p, i) => ({ ...p, y: p.y + ((P[mod(i - 1, m)].y + P[(i + 1) % m].y) / 2 - p.y) * amount })); }
/** Gives each run an even slope from its first point to its last. */
export function evenGrade(d: TrackDef, ids: Iterable<number>): TrackDef {
  const pts = d.points.slice(), L = segmentLengths(d.points); let any = false;
  for (const r of runs(ids, pts.length)) { if (r.length < 3 || r.length === pts.length) continue; let T = 0; for (let q = 0; q < r.length - 1; q++) T += L[r[q]]; const y0 = pts[r[0]].y, y1 = pts[r[r.length - 1]].y; let a = 0; any = true; for (let q = 1; q < r.length - 1; q++) { a += L[r[q - 1]]; pts[r[q]] = { ...pts[r[q]], y: y0 + ((y1 - y0) * a) / T }; } }
  return any ? { ...d, points: pts } : d;
}

// ─── ranges on a loop of m control points. `to` equal to `from` means the whole lap.
export const spanOf = (r: { from: number; to: number }, m: number) => mod(r.to - r.from, m) || m;
export const inRange = (r: { from: number; to: number }, u: number, m: number) => mod(u - r.from, m) <= spanOf(r, m);
const SLIVER = 0.004;
/** What is left of a range after cutting out [from, to]. Nothing, one or two pieces. */
export function subtract<T extends { from: number; to: number }>(r: T, from: number, to: number, m: number): T[] {
  const c = spanOf({ from, to }, m); if (c >= m) return []; const a = mod(r.from - from, m), L = spanOf(r, m), e = a + L, out: T[] = [];
  const add = (p: number, q: number) => { if (q - p > SLIVER) out.push(p === a && q === e ? r : { ...r, from: norm(from + p, m), to: norm(from + q, m) }); };
  add(Math.max(a, c), Math.min(e, m)); if (e > m) add(Math.max(a, m + c), Math.min(e, 2 * m)); 
  if (out.length === 2 && L < m && Math.abs(mod(out[0].to - out[1].from, m)) < 1e-9) return [{ ...r, from: out[0].from, to: out[1].to }];
  return out;
}
/** The parts of a range that lie inside [from, to]. */
export function clip<T extends { from: number; to: number }>(r: T, from: number, to: number, m: number): T[] {
  const c = spanOf({ from, to }, m); if (c >= m) return [r]; const a = mod(r.from - from, m), e = a + spanOf(r, m), out: T[] = [];
  const add = (p: number, q: number) => { if (q - p > SLIVER) out.push({ ...r, from: norm(from + p, m), to: norm(from + q, m) }); }; add(a, Math.min(e, c)); add(Math.max(a, m), Math.min(e, m + c)); return out;
}
const norm = (u: number, m: number) => { const v = mod(u, m); return v >= m ? 0 : v; };
const sameLook = (a: AnyRange, b: AnyRange) => { const { from: _a, to: _b, ...x } = a, { from: _c, to: _d, ...y } = b; return JSON.stringify(x, Object.keys(x).sort()) === JSON.stringify(y, Object.keys(y).sort()); };
/** Paints a range on the road. It replaces whatever of the same kind lay under it on that side, and joins up with an equal neighbour. */
export function paint<K extends RangeKind>(d: TrackDef, kind: K, r: RangeOf<K>): { def: TrackDef; index: number } {
  const m = d.points.length; let n: AnyRange = { ...r, from: norm(r.from, m), to: norm(r.to, m) }; let list = (d[kind] as AnyRange[]).flatMap(o => (o.side === n.side ? subtract(o, n.from, n.to, m) : [o]));
  if (spanOf(n, m) < m) for (const o of list.slice()) { if (!sameLook(o, n)) continue; const T = 0.02, L = spanOf(n, m), l = spanOf(o, m); if (L + l >= m) continue;
    if (Math.min(mod(o.to - n.from, m), mod(n.from - o.to, m)) < T) { n = { ...n, from: o.from }; list = list.filter(q => q !== o); } else if (Math.min(mod(o.from - n.to, m), mod(n.to - o.from, m)) < T) { n = { ...n, to: o.to }; list = list.filter(q => q !== o); } }
  list.push(n); return { def: { ...d, [kind]: list }, index: list.length - 1 };
}
export function erase(d: TrackDef, kind: RangeKind, side: Side, from: number, to: number): TrackDef { const m = d.points.length, L = d[kind] as AnyRange[], n = L.flatMap(o => (o.side === side ? subtract(o, from, to, m) : [o])); return n.length === L.length && n.every((o, i) => o === L[i]) ? d : { ...d, [kind]: n }; }
export function setRange<K extends RangeKind>(d: TrackDef, kind: K, i: number, p: Partial<RangeOf<K>>): TrackDef { const L = d[kind] as AnyRange[], m = d.points.length; if (!L[i]) return d; const n = { ...L[i], ...p } as AnyRange; n.from = norm(n.from, m); n.to = norm(n.to, m); if (p.from !== undefined || p.to !== undefined) { if (n.from === n.to) return d; } return { ...d, [kind]: L.map((o, j) => (j === i ? n : o)) }; }
export function removeRange(d: TrackDef, kind: RangeKind, i: number): TrackDef { return { ...d, [kind]: (d[kind] as AnyRange[]).filter((_, j) => j !== i) }; }
/** Turns the automatic kerbs into ordinary ones you can edit. */
export function bakeKerbs(d: TrackDef, t: TrackModel): TrackDef { return { ...d, autoKerbs: false, kerbs: t.kerbs.map(k => ({ from: norm(t.uOfS(k.s0), d.points.length), to: norm(t.uOfS(k.s1), d.points.length), side: k.side, type: k.type, width: round(k.width, 100) })) }; }

// ─── the lap
/** Moves the start line and keeps the sector lines where they are on the road, unless they would end up on top of it. */
export function setStart(d: TrackDef, u: number): TrackDef { return { ...d, startU: norm(u, d.points.length) }; }
export function setSector(d: TrackDef, i: 0 | 1, u: number): TrackDef { const s: [number, number] = [...d.sectors]; s[i] = norm(u, d.points.length); return { ...d, sectors: s }; }
/** Sector lines at one third and two thirds of the lap. */
export function evenSectors(d: TrackDef, s = new Shape(d.points)): TrackDef { const a = s.aOfU(d.startU); return { ...d, sectors: [s.uOfA(a + s.length / 3), s.uOfA(a + (2 * s.length) / 3)] }; }
/** Puts the lines back in driving order from the start, and spreads them when they sit too close together or to the start. */
export function repairSectors(d: TrackDef, s = new Shape(d.points)): TrackDef { const a = s.dist(d.startU, d.sectors[0]), b = s.dist(d.startU, d.sectors[1]), gap = Math.min(80, s.length / 8); if (Math.min(a, b) < gap || Math.abs(a - b) < gap || s.length - Math.max(a, b) < gap) return evenSectors(d, s); return a > b ? { ...d, sectors: [d.sectors[1], d.sectors[0]] } : d; }
export function scaleToLength(d: TrackDef, length: number): TrackDef { const L = new Shape(d.points).length, c = centre(d.points); return length > 100 && L > 1 ? transform(d, d.points.keys(), c.x, c.z, 0, length / L) : d; }
export function centre(P: readonly { x: number; z: number }[]): { x: number; z: number } { let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (const p of P) { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.z); e = Math.max(e, p.z); } return { x: (a + b) / 2, z: (c + e) / 2 }; }

/** Banking that helps the car round, in degrees for each given point: up to `max` where the corner is taken at the limit, none on straights. */
export function suggestBank(d: TrackDef, ids: Iterable<number>, max = 4, s = new Shape(d.points)): Map<number, number> {
  const out = new Map<number, number>(); for (const i of ids) { let k = 0, w = 0; const a = s.pa[i]; for (let e = -20; e <= 20; e += 5) { k += s.at(s.k, s.uOfA(a + e)); w++; } k /= w; const f = clamp((70 * 70 * Math.abs(k)) / (1.1 * 9.81), 0, 1); out.set(i, Math.round(-Math.sign(k) * max * (f < 0.15 ? 0 : f) * 2) / 2 || 0); } return out;
}
export function setName(d: TrackDef, u: number, name: string): TrackDef { const m = d.points.length, L = (d.corners ?? []).filter(c => Math.min(mod(c.u - u, m), mod(u - c.u, m)) > 1e-6); return { ...d, corners: name.trim() ? [...L, { u: norm(u, m), name: name.trim().slice(0, 32) }] : L }; }

// ─── starting points
export const THEMES: Record<ThemeId, string> = { coast: 'Coast', teahills: 'Tea hills', desert: 'Desert', forest: 'Forest', alpine: 'Alpine', city: 'City' };
export const newPoint = (x: number, z: number, y = 0): TrackPoint => ({ x, z, y, wl: 6, wr: 6, bank: 0 });
export function blank(id: string, points: TrackPoint[] = oval()): TrackDef {
  const d: TrackDef = { id, name: 'Untitled circuit', version: 1, blurb: '', location: '', theme: 'forest', points, startU: 0, sectors: [1, 2], kerbs: [], autoKerbs: true, runoff: [], walls: [], defaultWall: { offset: 14, type: 'armco' }, terrain: { seed: 1, amplitude: 12, scale: 320, base: 0 }, scenery: { seed: 1, density: 0.7, grandstands: [] }, corners: [] };
  return evenSectors(d);
}
/** Two straights and two wide ends, driven clockwise. */
export function oval(R = 90, H = 260): TrackPoint[] {
  // Points sit close together where straight and bend meet: that keeps the straights straight under a spline
  const f = [0, 0.06, 0.2, 0.5, 0.8, 0.94, 1], o: TrackPoint[] = [], end = (cx: number, a0: number) => { for (let i = 1; i < 8; i++) { const a = a0 + (i * Math.PI) / 8; o.push(newPoint(cx + R * Math.cos(a), R * Math.sin(a))); } };
  for (const q of f) o.push(newPoint(-H + q * 2 * H, -R)); end(H, -Math.PI / 2); for (const q of f) o.push(newPoint(H - q * 2 * H, R)); end(-H, Math.PI / 2); return o;
}
/** Start line on the longest straight, sectors in thirds: for a road that has just been drawn. */
export function placeLines(d: TrackDef): TrackDef {
  const s = new Shape(d.points); let best = 0, len = 0, run = 0, st = 0; const straight = (i: number) => Math.abs(s.k[i % s.n]) < 1 / 500;
  for (let i = 0; i < 2 * s.n; i++) { if (straight(i)) { if (run === 0) st = i; run += (i % s.n === s.n - 1 ? s.length : s.a[(i % s.n) + 1]) - s.a[i % s.n]; if (run > len && run <= s.length) { len = run; best = st; } } else run = 0; }
  const u = s.uOfA(s.a[best % s.n] + len * 0.55); return evenSectors({ ...d, startU: u }, s);
}
/** A copy to work on: new id, "(copy)" in the name. */
export const duplicate = (d: TrackDef, id: string, name = `${d.name.replace(/ \(copy( \d+)?\)$/, '')} (copy)`): TrackDef => ({ ...structuredClone(d), id, name });
