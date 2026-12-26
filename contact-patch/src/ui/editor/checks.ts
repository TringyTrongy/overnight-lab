// What the inspector says about a circuit, and the repairs the editor can offer for it.
import { clamp, mod } from '../../core/math';
import type { TrackDef } from '../../core/types';
import { LIMITS, validateTrack, type TrackIssue } from '../../track/validate';
import * as D from './doc';
import { relaxTight, removeCrossings } from './fit';
import { Shape } from './shape';

export { sanitizeTrack as sanitiseTrack } from '../../track/validate';
export interface Problem { text: string; bad: boolean; u: number | null; fix: { label: string; run: (d: TrackDef) => TrackDef } | null }
export const inspect = (d: TrackDef): Problem[] => explain(d, validateTrack(d));
export function explain(d: TrackDef, list: readonly TrackIssue[]): Problem[] {
  const s = new Shape(d.points), m = d.points.length, a0 = s.aOfU(d.startU);
  return list.map(i => ({ text: i.message, bad: i.level === 'error', u: i.s !== undefined ? s.uOfA(a0 + i.s) : i.point !== undefined ? mod(i.point, m) : null, fix: repair(i) })).sort((a, b) => Number(b.bad) - Number(a.bad));
}
function repair(i: TrackIssue): Problem['fix'] {
  const p = i.point ?? 0; switch (i.code) {
    case 'radius': return { label: 'Open up the corner', run: d => relaxTight(d, 15) };
    case 'wobble': return { label: 'Smooth it here', run: d => straightenWobble(d, p) };
    case 'grade': return { label: 'Ease the slope', run: d => easeGrades(d) };
    case 'crest': case 'dip': return { label: 'Smooth the heights here', run: d => easeHeights(d, p, i.code) };
    case 'width': return { label: 'Correct the width', run: fixWidths };
    case 'points': return { label: 'Delete one of them', run: d => D.removePoints(d, [p]) };
    case 'crossing': return { label: 'Untangle the road', run: d => separate(removeCrossings(d), d) };
    case 'gap': return { label: 'Move them apart', run: d => separate(d) };
    case 'grid': return { label: 'Move start to the longest straight', run: D.placeLines };
    case 'sectors': return { label: 'Space sectors evenly', run: d => D.evenSectors(d) };
    case 'length': return { label: 'Resize the circuit', run: d => D.scaleToLength(d, clamp(new Shape(d.points).length, LIMITS.length[0] + 100, LIMITS.length[1] - 200)) };
    case 'range': return { label: 'Put it back on the road', run: d => D.mapU(d, u => (Number.isFinite(u) ? u : 0)) };
    case 'pit': return { label: 'Put the pit lane beside the start', run: d => autoPit(d) };
    default: return null;
  }
}
/** Goes on applying repairs, worst first, while that leaves fewer errors. Returns the best circuit it found. */
export function fixAll(d: TrackDef, rounds = 8): TrackDef {
  let best = d, n = Infinity; for (let g = 0; g < rounds; g++) { const p = inspect(d), bad = p.filter(q => q.bad).length, score = bad * 100 + p.length; if (score < n) { n = score; best = d; } else if (g > 3) break; const todo = p.filter(q => q.fix && (q.bad || bad === 0)); if (!todo.length) break;
    const seen = new Set<string>(); for (const q of todo.sort((a, b) => ORDER.indexOf(a.fix!.label) - ORDER.indexOf(b.fix!.label))) if (!seen.has(q.fix!.label)) { seen.add(q.fix!.label); d = q.fix!.run(d); } } return best;
}
/** Shape first, then what depends on it. */
const ORDER = ['Delete one of them', 'Put it back on the road', 'Resize the circuit', 'Untangle the road', 'Move them apart', 'Open up the corner', 'Smooth it here', 'Correct the width', 'Ease the slope', 'Smooth the heights here', 'Move start to the longest straight', 'Space sectors evenly', 'Put the pit lane beside the start'];
const near = (p: number, r: number, m: number) => Array.from({ length: Math.min(m, 2 * r + 1) }, (_, k) => mod(p - r + k, m));
const count = (d: TrackDef, code: string) => validateTrack(d).filter(i => i.code === code).length;
function straightenWobble(d: TrackDef, p: number): TrackDef { const n = count(d, 'wobble'), m = d.points.length; for (const r of [1, 2]) for (const k of [0.5, 0.8]) { let e = d; for (let g = 0; g < 4; g++) { e = D.smooth(e, near(p, r, m), k); if (count(e, 'wobble') < n) return e; } } const c = D.removePoints(d, [p]); return count(c, 'wobble') < n ? c : D.smooth(d, near(p, 2, m), 0.5); }
export function fixWidths(d: TrackDef): TrackDef { return D.editPoints(d, d.points.keys(), p => { const wl = clamp(p.wl, 3.5, 12), wr = clamp(p.wr, 3.5, 12); return wl === p.wl && wr === p.wr ? p : { ...p, wl, wr }; }); }
/** Lowers peaks and fills hollows next to every slope that is too steep, until all of them pass. */
export function easeGrades(d: TrackDef, max = 0.105): TrackDef {
  const m = d.points.length, y = d.points.map(p => p.y); let P = d.points.slice(); for (let g = 0; g < 300; g++) { const s = new Shape(P, 8), hot = new Set<number>(); for (let i = 0; i < s.n; i++) if (Math.abs(s.grade[i]) > max) { const a = Math.floor(s.u[i]); hot.add(a); hot.add((a + 1) % m); } if (!hot.size) break; const q = y.slice(); for (const i of hot) { const a = mod(i - 1, m), b = (i + 1) % m; q[i] = y[i] + ((y[a] + y[b]) / 2 - y[i]) * 0.4; } if (g % 20 === 19) { const mean = q.reduce((s, v) => s + v, 0) / m; for (let i = 0; i < m; i++) q[i] = mean + (q[i] - mean) * 0.96; } for (let i = 0; i < m; i++) y[i] = q[i]; P = P.map((p, i) => ({ ...p, y: y[i] })); }
  return { ...d, points: P };
}
function easeHeights(d: TrackDef, p: number, code: string): TrackDef { const n = count(d, code), m = d.points.length; let e = d; for (const r of [1, 2, 3]) for (let g = 0; g < 4; g++) { e = D.smoothHeights(e, near(p, r, m), 0.5); if (count(e, code) < n) return e; } return e; }
const clash = (d: TrackDef) => validateTrack(d).filter(i => i.level === 'error' && (i.code === 'crossing' || i.code === 'gap'));
/** Gives stretches that touch or nearly touch room again: by pushing them apart, or by easing the dent out of the road where pushing is not enough. */
function separate(...from: TrackDef[]): TrackDef {
  let best = from[0], n = Infinity; for (const d0 of from) { let d = d0; for (let g = 0; g < 14; g++) { const e = pushApart(d), c = clash(e); if (c.length < n) { n = c.length; best = e; } if (!c.length) return e; const ids = new Set(clash(d).concat(c).flatMap(i => near(i.point ?? 0, 2, d.points.length))); d = D.smooth(d, ids, 0.45); } } return best;
}
/** Moves stretches that run too close to each other apart, spreading the move over the points around them. */
export function pushApart(d: TrackDef): TrackDef {
  const m = d.points.length; let P = d.points.slice(); const G = LIMITS.gap + 4;
  for (let g = 0; g < 60; g++) {
    const s = new Shape(P, 8), mv = Array.from({ length: m }, () => ({ x: 0, z: 0, w: 0 })); let bad = false;
    for (let i = 0; i < s.n; i += 2) for (let j = i + 2; j < s.n; j += 2) { const dx = s.x[j] - s.x[i], dz = s.z[j] - s.z[i], q = Math.hypot(dx, dz), need = Math.max(G, s.wl[i] + s.wr[i] + 10); if (q >= need) continue; const gap = s.a[j] - s.a[i]; if (Math.min(gap, s.length - gap) < 60 + need) continue; bad = true; const f = ((need - q) / 2) * 0.6, ux = q > 0.5 ? dx / q : -s.tz[i], uz = q > 0.5 ? dz / q : s.tx[i]; for (const [k, sg] of [[i, -1], [j, 1]] as const) { const a = Math.floor(s.u[k]), t = s.u[k] - a; for (const [e, w] of [[a, 1 - t], [(a + 1) % m, t]] as const) { mv[e].x += sg * ux * f * w; mv[e].z += sg * uz * f * w; mv[e].w += w; } } }
    if (!bad) break; P = P.map((p, i) => (mv[i].w > 0.01 ? { ...p, x: p.x + mv[i].x / Math.max(0.5, mv[i].w), z: p.z + mv[i].z / Math.max(0.5, mv[i].w) } : p));
  } return { ...d, points: P };
}
/** A pit lane beside the start line, on the side that has room. Without room the circuit loses its pit lane. */
export function autoPit(d: TrackDef, boxes = d.pit?.boxes ?? 10): TrackDef {
  const base: TrackDef = { ...d }; delete base.pit; const tries: { st: number; side: 'L' | 'R'; n: number }[] = []; for (const n of [boxes, 6, 3]) for (const side of ['R', 'L'] as const) tries.push({ st: 0, side, n });
  const s = new Shape(d.points), ok = (a: number) => Math.abs(s.at(s.k, s.uOfA(a))) < 1 / 260, a0 = s.aOfU(d.startU); let b = 0, f = 0; while (b < 420 && ok(a0 - b - 5)) b += 5; while (f < 320 && ok(a0 + f + 5)) f += 5;
  if (b + f < 165) return base; const total = Math.min(b + f, 460), back = Math.min(b, Math.max(total - f, total * 0.6)); for (const t of tries) { const e: TrackDef = { ...base, pit: { side: t.side, from: s.uOfA(a0 - back), to: s.uOfA(a0 - back + total), offset: d.pit?.offset ?? 12, boxes: t.n, speedLimit: d.pit?.speedLimit ?? 60 / 3.6 } }; if (!validateTrack(e).some(i => i.code === 'pit' && i.level === 'error')) return e; } return base;
}
