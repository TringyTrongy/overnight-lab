import { clamp, mod } from '../core/math';
import { Surface, type Environment, type KerbDef, type RunoffDef, type Side, type SurfaceId, type ThemeId, type TrackDef, type TrackPoint, type WallDef, type WallType } from '../core/types';
import { TrackModel } from './model';
import { roughSpeeds } from './stats';

export interface TrackIssue {
  level: 'error' | 'warning'; code: string;
  /** Plain words, ready to show. */
  message: string;
  /** Metres from the start line, where that makes sense. */
  s?: number;
  /** Index of the control point nearest to the problem. */
  point?: number;
}
/** The text is meant for the player. */
export class TrackError extends Error { override name = 'TrackError'; }

export const LIMITS = {
  points: [4, 800], length: [800, 10000], minRadius: 9.8, width: [7, 24], halfWidth: [2.5, 14], grade: 0.14, gap: 22, defs: 400, coordinate: 8000,
  grid: { cars: 12, before: 100, after: 40 },
} as const;
const THEMES: ThemeId[] = ['coast', 'teahills', 'desert', 'forest', 'alpine', 'city'], KERBS = ['flat', 'ripple', 'sausage'] as const, WALLS: WallType[] = ['armco', 'tyres', 'concrete', 'fence'], SURFACES = Object.values(Surface) as number[];

// ───────────────────────────── Cleaning untrusted input
type Bag = Record<string, unknown>;
const isObj = (v: unknown): v is Bag => typeof v === 'object' && v !== null && !Array.isArray(v);
const own = (o: Bag, k: string): unknown => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const num = (v: unknown, lo: number, hi: number, dflt: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) + 0 : dflt);
const text = (v: unknown, max: number, dflt: string): string => { if (typeof v !== 'string') return dflt; const t = Array.from(v.slice(0, max * 4).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/g, ' ').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')).slice(0, max).join('').trim(); return t || dflt; };
const oneOf = <T,>(v: unknown, all: readonly T[], dflt: T): T => (all.includes(v as T) ? (v as T) : dflt);

/**
 * Turns anything into a safe TrackDef: numbers clamped, text trimmed, unknown fields dropped.
 * Throws a TrackError in plain words when there is no usable circuit in it. A result can still be a poor circuit: run validateTrack on it.
 */
export function sanitizeTrack(input: unknown): TrackDef {
  if (!isObj(input)) throw new TrackError('This is not a circuit.');
  const raw = own(input, 'points'); if (!Array.isArray(raw)) throw new TrackError('This circuit has no control points.');
  if (raw.length < LIMITS.points[0]) throw new TrackError(`A circuit needs at least ${LIMITS.points[0]} control points.`);
  if (raw.length > LIMITS.points[1]) throw new TrackError(`A circuit can have at most ${LIMITS.points[1]} control points, this one has ${raw.length}.`);
  const C = LIMITS.coordinate, points: TrackPoint[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p: unknown = raw[i]; if (!isObj(p)) throw new TrackError(`Control point ${i + 1} is damaged.`); const x = own(p, 'x'), z = own(p, 'z');
    if (typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) throw new TrackError(`Control point ${i + 1} has no position.`);
    if (Math.abs(x) > C || Math.abs(z) > C) throw new TrackError(`Control point ${i + 1} is more than ${C / 1000} km from the middle of the map.`);
    points.push({ x: x + 0, z: z + 0, y: num(own(p, 'y'), -500, 3000, 0), wl: num(own(p, 'wl'), LIMITS.halfWidth[0], LIMITS.halfWidth[1], 5.5), wr: num(own(p, 'wr'), LIMITS.halfWidth[0], LIMITS.halfWidth[1], 5.5), bank: num(own(p, 'bank'), -20, 20, 0) });
  }
  // Far beyond any lap: say so here, before a preview or the editor tries to build it
  let around = 0; for (let i = 0; i < points.length; i++) { const q = points[(i + 1) % points.length]; around += Math.hypot(q.x - points[i].x, q.z - points[i].z); } if (around > LIMITS.length[1] * 10) throw new TrackError(`This circuit is about ${Math.round(around / 1000)} km long. The limit is ${LIMITS.length[1] / 1000} km.`);
  const m = points.length, u = (v: unknown, d = 0): number => { if (typeof v !== 'number' || !Number.isFinite(v)) return d; const r = v >= 0 && v < m ? v : mod(v, m); return r >= m ? 0 : r + 0; };
  const list = <T,>(k: string, f: (o: Bag) => T | null, o: Bag = input, max: number = LIMITS.defs): T[] => { const a = own(o, k), out: T[] = []; if (!Array.isArray(a)) return out; for (let i = 0; i < a.length && out.length < max; i++) { const e: unknown = a[i]; if (!isObj(e)) continue; const r = f(e); if (r !== null) out.push(r); } return out; };
  const side = (v: unknown): Side | null => (v === 'L' || v === 'R' ? v : null), has = (o: Bag, ...k: string[]) => k.every(q => typeof own(o, q) === 'number' && Number.isFinite(own(o, q)));
  const dw = own(input, 'defaultWall'), tr = own(input, 'terrain'), sc = own(input, 'scenery'), pt = own(input, 'pit'), sec = own(input, 'sectors'), env = own(input, 'defaultEnv');
  const T = isObj(tr) ? tr : {}, S = isObj(sc) ? sc : {}, W = isObj(dw) ? dw : {}, seed = (v: unknown) => Math.floor(num(v, 0, 0xffffffff, 1));
  const def: TrackDef = {
    id: text(own(input, 'id'), 60, 'custom').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'custom', name: text(own(input, 'name'), 40, 'Unnamed circuit'), version: 1,
    blurb: text(own(input, 'blurb'), 160, ''), location: text(own(input, 'location'), 60, ''), theme: oneOf(own(input, 'theme'), THEMES, 'forest'), points,
    startU: u(own(input, 'startU')), sectors: [u(Array.isArray(sec) ? sec[0] : undefined, m / 3), u(Array.isArray(sec) ? sec[1] : undefined, (2 * m) / 3)],
    kerbs: list<KerbDef>('kerbs', o => { const d = side(own(o, 'side')); return d && has(o, 'from', 'to') ? { from: u(own(o, 'from')), to: u(own(o, 'to')), side: d, type: oneOf(own(o, 'type'), KERBS, 'flat'), width: num(own(o, 'width'), 0.3, 3, 1.1) } : null; }),
    autoKerbs: own(input, 'autoKerbs') !== false,
    runoff: list<RunoffDef>('runoff', o => { const d = side(own(o, 'side')); return d && has(o, 'from', 'to') ? { from: u(own(o, 'from')), to: u(own(o, 'to')), side: d, surface: oneOf(own(o, 'surface'), SURFACES, Surface.Grass) as SurfaceId, width: num(own(o, 'width'), 0, 80, 10) } : null; }),
    walls: list<WallDef>('walls', o => { const d = side(own(o, 'side')); return d && has(o, 'from', 'to') ? { from: u(own(o, 'from')), to: u(own(o, 'to')), side: d, offset: num(own(o, 'offset'), 1, 80, 8), type: oneOf(own(o, 'type'), WALLS, 'armco') } : null; }),
    defaultWall: { offset: num(own(W, 'offset'), 1, 80, 10), type: oneOf(own(W, 'type'), WALLS, 'armco') },
    terrain: { seed: seed(own(T, 'seed')), amplitude: num(own(T, 'amplitude'), 0, 400, 15), scale: num(own(T, 'scale'), 50, 5000, 400), base: num(own(T, 'base'), -500, 3000, 0) },
    scenery: { seed: seed(own(S, 'seed')), density: num(own(S, 'density'), 0, 2, 0.7), grandstands: list('grandstands', o => { const d = side(own(o, 'side')); return d && has(o, 'u') ? { u: u(own(o, 'u')), side: d, length: num(own(o, 'length'), 5, 600, 60) } : null; }, S, 40) },
  };
  if (isObj(pt) && side(own(pt, 'side')) && has(pt, 'from', 'to')) def.pit = { side: side(own(pt, 'side'))!, from: u(own(pt, 'from')), to: u(own(pt, 'to')), offset: num(own(pt, 'offset'), 6, 30, 12), boxes: Math.round(num(own(pt, 'boxes'), 1, 24, 12)), speedLimit: num(own(pt, 'speedLimit'), 8, 40, 60 / 3.6) };
  const corners = list('corners', o => (has(o, 'u') ? { u: u(own(o, 'u')), name: text(own(o, 'name'), 32, '') } : null), input, 100).filter(c => c.name); if (corners.length || Array.isArray(own(input, 'corners'))) def.corners = corners;
  if (isObj(env)) { const e: Partial<Environment> = {}, R: Record<keyof Environment, [number, number]> = { timeOfDay: [0, 24], airTemp: [-20, 55], trackTemp: [-20, 80], wetness: [0, 1], rain: [0, 1], cloud: [0, 1], windX: [-30, 30], windZ: [-30, 30], rubber: [0, 1] }; for (const k of Object.keys(R) as (keyof Environment)[]) if (has(env, k)) e[k] = num(own(env, k), R[k][0], R[k][1], 0); def.defaultEnv = e; }
  const author = text(own(input, 'author'), 40, ''); if (author) def.author = author;
  return def;
}

// ───────────────────────────── Judging a circuit
/** Checks a circuit the way a track inspector would. Never throws, whatever it is given. No 'error' in the list means it can be raced. */
export function validateTrack(input: unknown): TrackIssue[] {
  const out: TrackIssue[] = [];
  try { inspect(input, out); } catch (e) { out.push({ level: 'error', code: 'shape', message: e instanceof TrackError ? e.message : 'The circuit data is damaged.' }); }
  return out;
}
export const trackOk = (issues: TrackIssue[]): boolean => !issues.some(i => i.level === 'error');

function inspect(input: unknown, out: TrackIssue[]): void {
  const def = sanitizeTrack(input), raw = input as Bag, P = def.points, m = P.length;
  // Places outside the list of points. The cleaned copy wraps them, but the author should know.
  const bad = (what: string, v: unknown) => { if (typeof v !== 'number' || !(v >= 0 && v < m)) out.push({ level: 'error', code: 'range', message: `${what} lies outside the circuit. It should be between point 1 and point ${m}.` }); };
  const each = (k: string, o: unknown, what: string, keys: string[]) => { const a = isObj(o) ? own(o, k) : undefined; if (Array.isArray(a)) a.slice(0, LIMITS.defs).forEach((e, i) => { if (!isObj(e)) out.push({ level: 'error', code: 'range', message: `${what} ${i + 1} is damaged.` }); else for (const q of keys) bad(`${what} ${i + 1}`, own(e, q)); }); };
  bad('The start line', own(raw, 'startU')); const sec = own(raw, 'sectors'); if (!Array.isArray(sec) || sec.length !== 2) out.push({ level: 'error', code: 'range', message: 'The lap needs two sector lines.' }); else sec.forEach((v, i) => bad(`Sector line ${i + 1}`, v));
  each('kerbs', raw, 'Kerb', ['from', 'to']); each('runoff', raw, 'Runoff area', ['from', 'to']); each('walls', raw, 'Barrier', ['from', 'to']); each('corners', raw, 'Corner name', ['u']); each('grandstands', own(raw, 'scenery'), 'Grandstand', ['u']);
  const pit = own(raw, 'pit'); if (isObj(pit)) { bad('The pit entry', own(pit, 'from')); bad('The pit exit', own(pit, 'to')); }
  let rough = 0, dup = false;
  for (let i = 0; i < m; i++) { const q = P[(i + 1) % m], d = Math.hypot(q.x - P[i].x, q.z - P[i].z); rough += d; if (d < 1.5) { dup = true; out.push({ level: 'error', code: 'points', message: `Points ${i + 1} and ${((i + 1) % m) + 1} are on top of each other. Delete one of them.`, point: i }); } }
  if (dup) return;
  if (rough > LIMITS.length[1] * 1.4) { out.push({ level: 'error', code: 'length', message: `The lap is about ${(rough / 1000).toFixed(1)} km. The limit is ${LIMITS.length[1] / 1000} km.` }); return; }
  const t = new TrackModel(def, { terrain: false, ds: rough > 5000 ? 1.5 : 1 }), n = t.n, ds = t.ds, L = t.length;
  for (let i = 0; i < n; i++) if (!Number.isFinite(t.x[i] + t.z[i] + t.y[i] + t.curvature[i] + t.grade[i])) { out.push({ level: 'error', code: 'shape', message: 'The control points do not make a usable curve.' }); return; }
  const where = (i: number) => { const s = mod(i, n) * ds; return { s, point: Math.round(t.uOfS(s)) % m }; };
  const at = (i: number) => { const s = mod(i, n) * ds; for (const c of t.corners) if (mod(s - c.s0 + 15, L) <= mod(c.s1 - c.s0, L) + 30) return ` at ${c.name}`; return ` ${Math.round(s)} m after the start`; };
  /** One issue per stretch where `v` passes a limit, at its worst sample. */
  const stretches = (v: (i: number) => number, warn: number, err: number, code: string, say: (i: number, v: number, l: 'error' | 'warning') => string, join = 20) => {
    let worst = -1, w = 0, gap = 1e9, count = 0; const flush = () => { if (worst >= 0 && count++ < 12) { const level = w > err ? 'error' as const : 'warning' as const; out.push({ level, code, message: say(worst, w, level), ...where(worst) }); } worst = -1; w = 0; };
    for (let i = 0; i < n; i++) { const q = v(i); if (q > warn) { if (gap * ds > join) flush(); if (worst < 0 || q > w) { worst = i; w = q; } gap = 0; } else gap++; } flush();
  };
  if (L < LIMITS.length[0]) out.push({ level: 'error', code: 'length', message: `The lap is only ${Math.round(L)} m. It should be at least ${LIMITS.length[0]} m.` });
  else if (L > LIMITS.length[1]) out.push({ level: 'error', code: 'length', message: `The lap is ${(L / 1000).toFixed(1)} km. The limit is ${LIMITS.length[1] / 1000} km.` });
  stretches(i => Math.abs(t.curvature[i]), 1 / 11.8, 1 / LIMITS.minRadius, 'radius', (i, k, l) => (l === 'error' ? `The corner${at(i)} is too tight to drive (${(1 / k).toFixed(1)} m radius). Spread its points out.` : `The corner${at(i)} is very tight (${(1 / k).toFixed(1)} m radius).`));
  { const g = Math.max(1, Math.round(9 / ds)); stretches(i => { const a = t.curvature[mod(i - g, n)], b = t.curvature[i], c = t.curvature[mod(i + g, n)]; return a * b < 0 && b * c < 0 ? Math.min(Math.abs(a), Math.abs(b), Math.abs(c)) : 0; }, 1 / 120, 1e9, 'wobble', i => `The road wobbles${at(i)}. Move or delete a point so it bends one way at a time.`); }
  stretches(i => Math.abs(t.grade[i]), 0.115, LIMITS.grade, 'grade', (i, g, l) => `The road is ${l === 'error' ? 'too steep' : 'very steep'}${at(i)} (${(g * 100).toFixed(0)} percent${l === 'error' ? `, the limit is ${(LIMITS.grade * 100).toFixed(0)}` : ''}).`, 60);
  const rawW = own(raw, 'points') as Bag[]; rawW.forEach((p, i) => { const a = own(p, 'wl'), b = own(p, 'wr'); if (typeof a !== 'number' || typeof b !== 'number' || !(a + b >= LIMITS.width[0]) || !(a + b <= LIMITS.width[1]) || a < LIMITS.halfWidth[0] || b < LIMITS.halfWidth[0]) out.push({ level: 'error', code: 'width', message: `The road at point ${i + 1} must be between ${LIMITS.width[0]} and ${LIMITS.width[1]} m wide.`, point: i }); });
  { const v = roughSpeeds(t), g = Math.max(1, Math.round(3 / ds)), vk = (i: number) => (t.grade[mod(i + g, n)] - t.grade[mod(i - g, n)]) / (2 * g * ds);
    stretches(i => (-vk(i) * v[i] * v[i]) / 9.81, 0.9, 2.2, 'crest', (i, q, l) => (l === 'error' ? `Cars would fly off the crest${at(i)}. Lower it or make it longer.` : `Fast cars will take off over the crest${at(i)}.`), 40);
    stretches(i => vk(i), 1 / 220, 1 / 45, 'dip', (i, q, l) => (l === 'error' ? `The dip${at(i)} is as sharp as a step. Make it longer.` : `Cars will hit the ground hard in the dip${at(i)}.`), 40); }
  proximity(t, out, where, at);
  // Room for the grid
  { const G = LIMITS.grid, k = (a: number, b: number) => { let w = 0; for (let i = Math.floor(a / ds); i * ds <= b; i++) w = Math.max(w, Math.abs(t.curvature[mod(i, n)])); return w; }, before = k(-G.before, 0), after = k(0, G.after);
    if (before > 1 / 120) out.push({ level: 'error', code: 'grid', message: `The start line needs ${G.before} m of straight road behind it for a grid of ${G.cars} cars. Move the line further along the straight.`, s: 0, point: Math.round(def.startU) % m });
    else if (before > 1 / 400 || after > 1 / 120) out.push({ level: 'warning', code: 'grid', message: 'The starting grid is on a bend. A longer straight would be fairer.', s: 0, point: Math.round(def.startU) % m });
    if (Math.abs(t.grade[0]) > 0.07) out.push({ level: 'warning', code: 'grid', message: 'The starting grid is on a steep slope.', s: 0, point: Math.round(def.startU) % m }); }
  { const [, a, b] = t.sectors, sh = [a, b - a, L - b]; if (sh.some(q => q < 20)) out.push({ level: 'error', code: 'sectors', message: 'Two sector lines are in the same place. Spread them round the lap.' }); else if (sh.some(q => q < L * 0.12)) out.push({ level: 'warning', code: 'sectors', message: 'One sector is much shorter than the others.' }); }
  if (t.pit && def.pit) {
    const p = t.pit, total = mod(p.sExit - p.sEntry, L), lane = mod(p.sLaneEnd - p.sLaneStart, L), pitch = (Math.min(lane, total) - 20) / def.pit.boxes, pos = { s: p.sEntry, point: Math.round(def.pit.from) % m };
    if (total > L * 0.5) out.push({ level: 'error', code: 'pit', message: 'The pit lane is longer than half the lap. Swap its entry and exit.', ...pos });
    else if (total < 160 || lane > total || pitch < 6.5) out.push({ level: 'error', code: 'pit', message: `The pit lane is too short for ${def.pit.boxes} boxes. Make it longer or use fewer boxes.`, ...pos });
    else {
      let tight = 0, clash = -1; for (let s = p.sEntry; s < p.sEntry + total; s += ds) { const i = mod(Math.round(s / ds), n), k = Math.abs(t.curvature[i]); if (k > tight) tight = k; const o = t.pitOffset(i * ds); if (o !== null && (p.sign > 0 ? t.wallR : t.wallL)[i] < Math.abs(o) + p.halfWidth + (t.inPitStraight(i * ds) ? p.boxDepth : 0) - 0.05) clash = i; }
      if (clash >= 0) out.push({ level: 'error', code: 'pit', message: `There is no room for the pit lane${at(clash)}: another part of the circuit is in the way. Try the other side.`, ...where(clash) });
      if (tight > 1 / 60) out.push({ level: 'error', code: 'pit', message: 'The pit lane runs through a corner. Keep it beside a straight.', ...pos }); else if (tight > 1 / 200) out.push({ level: 'warning', code: 'pit', message: 'The pit lane is beside a bend.', ...pos });
      if (mod(-p.sEntry, L) > total + 60 && mod(p.sEntry, L) > 200) out.push({ level: 'warning', code: 'pit', message: 'The pit lane is far from the start line.', ...pos });
    }
  }
}

/** Finds places where the road crosses itself or two stretches come too close. */
function proximity(t: TrackModel, out: TrackIssue[], where: (i: number) => { s: number; point: number }, at: (i: number) => string) {
  const n = t.n, ds = t.ds, L = t.length, st = Math.max(1, Math.round(4 / ds)), cell = 30, grid = new Map<number, number[]>(), key = (x: number, z: number) => (Math.floor(x / cell) + 32768) * 65536 + Math.floor(z / cell) + 32768;
  for (let i = 0; i < n; i += st) { const k = key(t.x[i], t.z[i]), a = grid.get(k); if (a) a.push(i); else grid.set(k, [i]); }
  let last = -1e9, best = -1, bd = 1e9, bj = 0, count = 0;
  const flush = () => { if (best < 0 || count >= 8) return; const need = Math.max(LIMITS.gap, t.wl[best] + t.wr[best] + 6), half = Math.max(t.wl[best], t.wr[best]) + Math.max(t.wl[bj], t.wr[bj]); if (best < bj) { count++; out.push(bd < half + 1 ? { level: 'error', code: 'crossing', message: `The road runs into itself${at(best)}.`, ...where(best) } : { level: bd < need ? 'error' : 'warning', code: 'gap', message: `Two parts of the circuit are only ${Math.round(bd)} m apart${at(best)}. Leave at least ${Math.ceil(need)} m so there is room for barriers.`, ...where(best) }); } best = -1; bd = 1e9; };
  for (let i = 0; i < n; i += st) {
    let d = 1e9, w = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of grid.get(key(t.x[i] + a * cell, t.z[i] + b * cell)) ?? []) { const q = Math.min(mod(j - i, n), mod(i - j, n)) * ds; if (q < 60) continue; const e = Math.hypot(t.x[i] - t.x[j], t.z[i] - t.z[j]); if (e < d) { d = e; w = j; } }
    if (d < 25) { if ((i - last) * ds > 40) flush(); if (d < bd) { bd = d; best = i; bj = w; } last = i; }
  }
  flush();
}
