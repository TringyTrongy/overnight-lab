import { DEG, clamp, lerp, mod } from '../core/math';
import type { Environment, KerbDef, RunoffDef, Side, SurfaceId, TrackDef, TrackPoint, WallDef, WallType } from '../core/types';

/**
 * How the built-in circuits are drawn.
 *
 * A layout is a belt around pulleys. Each corner is one entry, in driving order:
 *   turn('R', x, z, radius)  a circle with its centre at (x, z), driven round to the right (or left). Good for hairpins and long corners.
 *   bend(x, z, radius)       two straights that would meet at (x, z), rounded off with the radius. Good for kinks and fast sweeps.
 * The straights are the common tangents, so the loop is closed by construction and every corner has an honest, constant radius.
 * Joints between straight and corner are then eased with a gradual change of curvature, the way real roads are set out,
 * and the straights are nudged by centimetres to metres to close the loop again exactly.
 * Elevation works the same way: grades between fixed heights, joined by vertical curves.
 */
export interface CornerOpts {
  name?: string;
  /** Road height at the middle of the corner. Leave it out to let the grade run through. */
  y?: number;
  /** Length of the vertical curve at that height, m. */
  vc?: number;
  /** Full road width in the corner, and on the straight after it. */
  w?: number; wNext?: number;
  /** Banking in degrees that helps the corner. Negative is off-camber. */
  bank?: number;
  /** Metres before and after the corner over which the banking builds up. Default: inside the corner's own easing, too quick for a short corner taken fast. */
  bankRamp?: number;
  /** Length over which the curvature builds up, m. Default grows with the radius. */
  ease?: number;
  /** Runoff on the outside: surface, width, metres before the corner, metres after it. */
  run?: [SurfaceId, number, number?, number?];
  /** Runoff on the inside (behind the apex). */
  runIn?: [SurfaceId, number, number?, number?];
  /** Barrier on the outside, over the same stretch as `run`: metres from the road edge, type. */
  wall?: [number, WallType];
  wallIn?: [number, WallType];
  /** Extra kerb at the apex. */
  kerb?: [KerbDef['type'], number];
  /** Heights on the straight after the corner: fraction of the straight, height, length of the vertical curve. */
  rise?: [number, number, number?][];
}
export interface CornerSpec extends CornerOpts { kind: 'turn' | 'bend'; dir: 1 | -1 | 0; x: number; z: number; r: number }
export const turn = (dir: 'L' | 'R', x: number, z: number, r: number, o: CornerOpts = {}): CornerSpec => ({ kind: 'turn', dir: dir === 'R' ? 1 : -1, x, z, r, ...o });
export const bend = (x: number, z: number, r: number, o: CornerOpts = {}): CornerSpec => ({ kind: 'bend', dir: 0, x, z, r, ...o });

/** A place on the lap: corner name, then 0..1 through the corner or 1..2 along the straight after it, then metres to add. */
export type Place = [corner: string, f: number, metres?: number];

export interface LayoutSpec {
  id: string; name: string; blurb: string; location: string; theme: TrackDef['theme'];
  width: number;
  /** Multiplies the corner positions but not the radii, and turns the whole plan clockwise by some degrees. */
  scale?: number; rotate?: number;
  corners: CornerSpec[];
  start: Place; sectors: [Place, Place];
  pit?: { side: Side; from: Place; to: Place; offset: number; boxes: number; speedLimit: number };
  defaultWall: TrackDef['defaultWall'];
  /** Applied to every corner that does not say otherwise. */
  outside?: CornerOpts['run']; outsideWall?: CornerOpts['wall'];
  walls?: { from: Place; to: Place; side: Side; offset: number; type: WallType }[];
  runoff?: { from: Place; to: Place; side: Side; surface: SurfaceId; width: number }[];
  kerbs?: { from: Place; to: Place; side: Side; type: KerbDef['type']; width: number }[];
  grandstands: { at: Place; side: Side; length: number }[];
  terrain: TrackDef['terrain']; scenery: { seed: number; density: number };
  env?: Partial<Environment>;
}
export interface LayoutInfo { length: number; closing: number; straights: { after: string; length: number; change: number }[]; corners: { name: string; dir: 'L' | 'R'; radius: number; angle: number; s: number }[]; /** Curvature of the exact design every `ds` metres from the first corner, for checking the control points. Right positive. */ design: Float64Array; ds: number; origin: number }
export class LayoutError extends Error {}

interface Piece { len: number; k: number; corner: number; straight: boolean; dirX: number; dirZ: number }

/** Common tangent from pulley a to pulley b (signed radii, right-hand positive, 0 = a point). Returns the heading of the line. */
function tangent(a: { x: number; z: number; q: number }, b: { x: number; z: number; q: number }, na: string, nb: string): { h: number; len: number } {
  const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz, dq = b.q - a.q, l2 = d2 - dq * dq;
  if (l2 <= 0) throw new LayoutError(`${na} and ${nb} overlap: move them apart or change a radius`);
  // A pulley's centre lies q metres to the right of the line, so b - a = len * forward + (qb - qa) * right
  const len = Math.sqrt(l2); return { h: Math.atan2(dz, dx) - Math.atan2(dq, len), len };
}

const soft = (t: number) => t * t * (3 - 2 * t);
/** A value per piece with smooth ramps of half-length e[j] centred on the joint between piece j-1 and j. */
class Ramped {
  private readonly at: Float64Array; private readonly v: number[]; private readonly e: number[]; private readonly L: number;
  constructor(lens: number[], v: number[], e: number[]) { const n = lens.length; this.at = new Float64Array(n + 1); for (let i = 0; i < n; i++) this.at[i + 1] = this.at[i] + lens[i]; this.v = v; this.e = e; this.L = this.at[n]; }
  get(s: number): number {
    s = mod(s, this.L); const n = this.v.length; let i = 0, hi = n; while (hi - i > 1) { const m = (i + hi) >> 1; if (this.at[m] <= s) i = m; else hi = m; }
    const j = (i + 1) % n, a = s - this.at[i], b = this.at[i + 1] - s, p = (i + n - 1) % n;
    if (a < this.e[i]) return lerp(this.v[p], this.v[i], soft(0.5 + a / (2 * this.e[i])));
    if (b < this.e[j]) return lerp(this.v[j], this.v[i], soft(0.5 + b / (2 * this.e[j])));
    return this.v[i];
  }
}

export function buildLayout(spec: LayoutSpec, info?: Partial<LayoutInfo>): TrackDef {
  const C = spec.corners, m = C.length, nm = (i: number) => C[mod(i, m)].name ?? `corner ${mod(i, m) + 1}`;
  // ─── Belt around the pulleys
  const ks = spec.scale ?? 1, cr = Math.cos((spec.rotate ?? 0) * DEG) * ks, sr = Math.sin((spec.rotate ?? 0) * DEG) * ks;
  const pul = C.map(c => ({ x: c.x * cr - c.z * sr, z: c.x * sr + c.z * cr, q: c.dir * c.r })), lines = C.map((_, i) => tangent(pul[i], pul[(i + 1) % m], nm(i), nm(i + 1)));
  const angle: number[] = [], cut: number[] = [];
  for (let i = 0; i < m; i++) {
    const hin = lines[(i + m - 1) % m].h, hout = lines[i].h, c = C[i]; let a = mod(hout - hin, Math.PI * 2);
    if (c.dir === 0) { if (a > Math.PI) a -= Math.PI * 2; if (Math.abs(a) > 2.7) throw new LayoutError(`${nm(i)} doubles back: use turn() for a hairpin`); cut.push(c.r * Math.tan(Math.abs(a) / 2)); }
    else { if (c.dir < 0) a = a - Math.PI * 2; if (Math.abs(a) > 5.2) throw new LayoutError(`${nm(i)} has its centre on the wrong side of the road`); cut.push(0); }
    angle.push(a);
  }
  let P: Piece[] = [];
  for (let i = 0; i < m; i++) {
    const a = angle[i], sg = Math.sign(a) || 1; P.push({ len: Math.abs(a) * C[i].r, k: sg / C[i].r, corner: i, straight: false, dirX: 0, dirZ: 0 });
    const l = lines[i].len - cut[i] - cut[(i + 1) % m]; if (l < -0.5) throw new LayoutError(`No room between ${nm(i)} and ${nm(i + 1)}: short by ${(-l).toFixed(1)} m`);
    P.push({ len: Math.max(0, l), k: 0, corner: i, straight: true, dirX: Math.cos(lines[i].h), dirZ: Math.sin(lines[i].h) });
  }
  // A very short straight inside a corner that keeps turning is only a change of radius
  for (let i = 1; i < P.length - 1; i += 2) {
    const a = P[i - 1], b = P[i + 1], p = P[i]; if (p.len > 8 || a.k * b.k <= 0) continue;
    p.k = Math.abs(a.k) < Math.abs(b.k) ? a.k : b.k; p.straight = false; const ea = (p.len * p.k) / (2 * a.k), eb = (p.len * p.k) / (2 * b.k); if (ea < a.len * 0.5 && eb < b.len * 0.5) { a.len -= ea; b.len -= eb; } else { p.k = 0; p.straight = true; }
  }
  const np = P.length;
  // ─── Easing. Half-lengths never use more than half of a neighbour.
  const easeOf = (c: number) => C[c].ease ?? 3.2 * Math.sqrt(C[c].r) + 3;
  const halves = () => P.map((p, j) => { const q = P[(j + np - 1) % np], cn = p.straight ? p.corner : q.straight ? p.corner : p.corner; return Math.max(0.01, Math.min(easeOf(cn) / 2, p.len * 0.48, q.len * 0.48)); });
  const orig = P.map(p => p.len); let closing = 0;
  let N = 0, ds = 0, L = 0, X = new Float64Array(0), Z = X, K = X; const h0 = lines[m - 1].h + P[0].k * halves()[0] * 0.1875; // the first corner is already under way at its joint
  const run = () => {
    L = P.reduce((a, p) => a + p.len, 0); N = Math.round(L / 0.5); ds = L / N; const f = new Ramped(P.map(p => p.len), P.map(p => p.k), halves());
    X = new Float64Array(N + 1); Z = new Float64Array(N + 1); K = new Float64Array(N); let th = 0; const T = new Float64Array(N + 1); let sum = 0;
    for (let i = 0; i < N; i++) { K[i] = f.get((i + 0.5) * ds); sum += K[i] * ds; }
    const want = angle.reduce((a, b) => a + b, 0), fix = (want - sum) / L; for (let i = 0; i < N; i++) { K[i] += fix; T[i + 1] = th += K[i] * ds; }
    // Small arcs integrate exactly for constant curvature inside a step
    for (let i = 0; i < N; i++) { const a = h0 + (T[i] + T[i + 1]) / 2, q = K[i] * ds, c = Math.abs(q) < 1e-6 ? 1 : Math.sin(q / 2) / (q / 2); X[i + 1] = X[i] + Math.cos(a) * ds * c; Z[i + 1] = Z[i] + Math.sin(a) * ds * c; }
  };
  if (Math.abs(Math.abs(angle.reduce((a, b) => a + b, 0)) - Math.PI * 2) > 1e-6) throw new LayoutError(`The lap turns through ${(angle.reduce((a, b) => a + b, 0) / DEG).toFixed(0)} degrees, not 360: a corner goes round the wrong way`);
  for (let it = 0; it < 12; it++) {
    run(); const ex = X[N], ez = Z[N]; if (it === 0) closing = Math.hypot(ex, ez); if (Math.hypot(ex, ez) < 1e-7) break;
    let a = 0, b = 0, d = 0; for (const p of P) if (p.straight) { const w = p.len * p.len; a += w * p.dirX * p.dirX; b += w * p.dirX * p.dirZ; d += w * p.dirZ * p.dirZ; }
    const det = a * d - b * b; if (det < 1e-3) throw new LayoutError('The straights all point the same way, so the loop cannot be closed');
    const lx = -(d * ex - b * ez) / det, lz = -(a * ez - b * ex) / det; for (const p of P) if (p.straight) p.len = Math.max(0, p.len + p.len * p.len * (p.dirX * lx + p.dirZ * lz));
  }
  // ─── Places
  const at = new Float64Array(np + 1); for (let i = 0; i < np; i++) at[i + 1] = at[i] + P[i].len;
  const place = ([name, f, extra = 0]: Place): number => { const c = C.findIndex(q => q.name === name); if (c < 0) throw new LayoutError(`No corner called ${name}`); const j = f <= 1 ? 2 * c : 2 * c + 1, g = f <= 1 ? f : f - 1; return mod(at[j] + g * P[j].len + extra, L); };
  // ─── Width and banking along the lap
  const lens = P.map(p => p.len), W = P.map((p, j) => (p.straight ? C[p.corner].wNext ?? spec.width : C[p.corner].w ?? spec.width)), wr = new Ramped(lens, W, P.map((p, j) => Math.max(0.01, Math.min(22, p.len * 0.48, P[(j + np - 1) % np].len * 0.48))));
  const br = new Ramped(lens, P.map(p => (p.straight || C[p.corner].bankRamp ? 0 : (C[p.corner].bank ?? 0) * Math.sign(p.k))), P.map((p, j) => Math.max(0.01, Math.min(easeOf(p.corner) * 0.75, p.len * 0.48, P[(j + np - 1) % np].len * 0.48))));
  const bankAt = (s: number) => { let b = br.get(s); for (let i = 0; i < m; i++) { const R = C[i].bankRamp; if (!R) continue; const len = P[2 * i].len, d = mod(s - at[2 * i] + R, L) - R; if (d < len + R) b += (C[i].bank ?? 0) * Math.sign(P[2 * i].k) * soft(clamp(1 + d / R, 0, 1)) * soft(clamp(1 + (len - d) / R, 0, 1)); } return b; };
  // ─── Elevation: grades between fixed heights, eased with vertical curves
  const pv: { s: number; y: number; vc: number }[] = []; // vc 0 = as long as the neighbours allow
  for (let i = 0; i < m; i++) { const c = C[i]; if (c.y !== undefined) pv.push({ s: at[2 * i] + P[2 * i].len / 2, y: c.y, vc: c.vc ?? 0 }); for (const [f, y, vc] of c.rise ?? []) pv.push({ s: at[2 * i + 1] + f * P[2 * i + 1].len, y, vc: vc ?? 0 }); }
  pv.forEach((p, i) => { if (!p.vc) p.vc = clamp(1.3 * Math.min(mod(pv[(i + 1) % pv.length].s - p.s, L) || L, mod(p.s - pv[mod(i - 1, pv.length)].s, L) || L), 50, 320); });
  const Y = new Float64Array(N + 1);
  if (pv.length === 1) Y.fill(pv[0].y);
  if (pv.length > 1) {
    const np2 = pv.length, g = pv.map((p, i) => { const q = pv[(i + 1) % np2]; return (q.y - p.y) / Math.max(1, mod(q.s - p.s, L)); });
    const G = new Float64Array(N); let c = np2 - 1; // step function of the grade, then each step spread over its vertical curve
    for (let i = 0; i < N; i++) { const s = (i + 0.5) * ds; let j = -1; for (let q = 0; q < np2; q++) if (pv[q].s <= s) j = q; if (j < 0) j = np2 - 1; G[i] = g[j]; }
    for (let q = 0; q < np2; q++) { const dg = g[q] - g[mod(q - 1, np2)], half = Math.max(2, pv[q].vc / 2); for (let i = Math.floor((pv[q].s - half) / ds); i <= Math.ceil((pv[q].s + half) / ds); i++) { const u = ((i + 0.5) * ds - pv[q].s) / half; if (u <= -1 || u >= 1) continue; const t = (u + 1) / 2; G[mod(i, N)] += dg * (t * t * (3 - 2 * t) - (u >= 0 ? 1 : 0)); } }
    let mean = 0; for (let i = 0; i < N; i++) mean += G[i] / N; for (let i = 0; i < N; i++) Y[i + 1] = Y[i] + (G[i] - mean) * ds;
    let off = 0; for (const p of pv) off += (p.y - Y[Math.round(p.s / ds)]) / np2; for (let i = 0; i <= N; i++) Y[i] += off;
  }
  // ─── Control points: close together where the curvature is high or changes, far apart on straights
  const gap = new Float64Array(N).fill(56), hv = halves();
  for (let i = 0; i < N; i++) { gap[i] = Math.min(gap[i], 0.46 / Math.max(1e-4, Math.abs(K[i]))); }
  for (let j = 0; j < np; j++) for (let d = -hv[j]; d <= hv[j]; d += ds) { const i = mod(Math.round((at[j] + d) / ds), N); gap[i] = Math.min(gap[i], Math.abs(P[j].k - P[(j + np - 1) % np].k) < 2e-3 ? hv[j] * 1.2 : hv[j] * 0.68); }
  for (const p of pv) for (let d = -p.vc / 2; d <= p.vc / 2; d += 2) { const i = mod(Math.round((p.s + d) / ds), N); gap[i] = Math.min(gap[i], Math.max(18, p.vc * 0.36)); }
  for (let i = 0; i < N; i++) gap[i] = Math.max(3.6, gap[i]);
  for (let r = 0; r < 2; r++) { for (let i = 1; i <= N; i++) gap[i % N] = Math.min(gap[i % N], gap[i - 1] + 0.6 * ds); for (let i = N - 1; i >= 0; i--) gap[i] = Math.min(gap[i], gap[(i + 1) % N] + 0.6 * ds); }
  let total = 0; for (let i = 0; i < N; i++) total += ds / gap[i]; const count = Math.ceil(total), knots: number[] = [];
  { let acc = 0, k = 0; for (let i = 0; i < N && k < count; i++) { const d = ((ds / gap[i]) * count) / total; while (k < count && acc + d > k) { knots.push((i + (k - acc) / d) * ds); k++; } acc += d; } }
  const smp = (A: Float64Array, s: number) => { const q = s / ds, i = Math.min(N - 1, Math.floor(q)); return lerp(A[i], A[i + 1], q - i); };
  const rd = (v: number, q: number) => { const r = Math.round(v / q) * q; return Number(r.toFixed(4)) + 0; };
  // Put the start line at the origin side of the map: centre the circuit instead, it reads better in the editor
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < N; i++) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); z0 = Math.min(z0, Z[i]); z1 = Math.max(z1, Z[i]); }
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  const points: TrackPoint[] = knots.map(s => { const w = rd(wr.get(s) / 2, 0.05); return { x: rd(smp(X, s) - mx, 0.002), z: rd(smp(Z, s) - mz, 0.002), y: rd(smp(Y, s), 0.002), wl: w, wr: w, bank: rd(bankAt(s), 0.1) }; });
  const uOf = (s: number) => { s = mod(s, L); const n = knots.length; let i = 0, hi = n; if (s < knots[0]) s += L; while (hi - i > 1) { const q = (i + hi) >> 1; if (knots[q] <= s) i = q; else hi = q; } const b = i + 1 < n ? knots[i + 1] : knots[0] + L; return rd(mod(i + (s - knots[i]) / (b - knots[i]), n), 0.001) % n; };
  const u = (p: Place) => uOf(place(p));
  // ─── Safety: what lies outside every corner
  const runoff: RunoffDef[] = (spec.runoff ?? []).map(r => ({ from: u(r.from), to: u(r.to), side: r.side, surface: r.surface, width: r.width })), walls: WallDef[] = (spec.walls ?? []).map(w => ({ from: u(w.from), to: u(w.to), side: w.side, offset: w.offset, type: w.type })), kerbs: KerbDef[] = (spec.kerbs ?? []).map(k => ({ from: u(k.from), to: u(k.to), side: k.side, type: k.type, width: k.width }));
  for (let i = 0; i < m; i++) {
    const c = C[i], right = angle[i] > 0, out: Side = right ? 'L' : 'R', ins: Side = right ? 'R' : 'L', s0 = at[2 * i], s1 = at[2 * i + 1], sharp = Math.abs(angle[i]) > 0.3;
    const put = (side: Side, r: CornerOpts['run'], w: CornerOpts['wall'], lead: number, tail: number) => {
      const a = r?.[2] ?? lead, b = r?.[3] ?? tail; if (s1 - s0 + a + b < 4) return;
      if (r && r[1] > 0) runoff.push({ from: uOf(s0 - a), to: uOf(s1 + b), side, surface: r[0], width: r[1] });
      if (w) walls.push({ from: uOf(s0 - a), to: uOf(s1 + b), side, offset: w[0], type: w[1] });
    };
    put(out, c.run ?? (sharp ? spec.outside : undefined), c.wall ?? (sharp ? spec.outsideWall : undefined), clamp(c.r * 0.4, 12, 40), clamp(c.r * 0.7, 20, 70));
    put(ins, c.runIn, c.wallIn, 0, 0);
    if (c.kerb) { const h = Math.min(14, (s1 - s0) * 0.3), md = (s0 + s1) / 2; kerbs.push({ from: uOf(md - h), to: uOf(md + h), side: ins, type: c.kerb[0], width: c.kerb[1] }); }
  }
  if (info) {
    info.design = K; info.ds = ds; info.origin = place(spec.start);
    info.length = L; info.closing = closing; info.straights = P.map((p, i) => ({ p, i })).filter(q => q.p.straight).map(({ p, i }) => ({ after: nm(p.corner), length: p.len, change: p.len - orig[i] }));
    info.corners = C.map((c, i) => ({ name: nm(i), dir: angle[i] > 0 ? 'R' : 'L', radius: c.r, angle: Math.abs(angle[i]) / DEG, s: mod((at[2 * i] + at[2 * i + 1]) / 2 - place(spec.start), L) }));
  }
  return {
    id: spec.id, name: spec.name, version: 1, blurb: spec.blurb, location: spec.location, theme: spec.theme, points, startU: u(spec.start), sectors: [u(spec.sectors[0]), u(spec.sectors[1])],
    kerbs, autoKerbs: true, runoff, walls, defaultWall: { ...spec.defaultWall },
    ...(spec.pit ? { pit: { side: spec.pit.side, from: u(spec.pit.from), to: u(spec.pit.to), offset: spec.pit.offset, boxes: spec.pit.boxes, speedLimit: spec.pit.speedLimit } } : {}),
    terrain: { ...spec.terrain }, scenery: { ...spec.scenery, grandstands: spec.grandstands.map(g => ({ u: u(g.at), side: g.side, length: g.length })) },
    corners: C.map((c, i) => ({ c, i })).filter(q => q.c.name).map(({ c, i }) => ({ u: uOf((at[2 * i] + at[2 * i + 1]) / 2), name: c.name! })),
    ...(spec.env ? { defaultEnv: { ...spec.env } } : {}), author: 'Contact Patch',
  };
}
