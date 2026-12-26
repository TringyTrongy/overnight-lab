import * as THREE from 'three';
import { mod, type V3 } from '../core/math';
import type { WallType } from '../core/types';
import { PIT_POST_RADIUS, PIT_WALL_HALF, PIT_WALL_HEIGHT, pitWallAt, pitWallSpan } from '../physics/collision';
import type { Corridor } from './corridor';
import { MeshData } from './meshdata';
import type { RenderContext } from './types';

type Pt = [x: number, y: number, pattern: number];   // x metres away from the track, y up; pattern holds until the next point
const beam = (y: number): Pt[] => [[0.03, y, 0], [-0.05, y + 0.05, 0], [-0.05, y + 0.1, 0], [0.025, y + 0.155, 0], [-0.05, y + 0.21, 0], [-0.05, y + 0.26, 0], [0.03, y + 0.31, 0]];
const jersey = (h: number): Pt[] => [[0, -0.3, 1], [0, 0.09, 1], [0.13, 0.33, 1], [0.19, h, 1], [0.35, h, 1], [0.42, 0.09, 1], [0.42, -0.3, 1]];
/** Cross-sections, several open strips per type. */
const PROFILE: Record<WallType, Pt[][]> = {
  armco: [beam(0.32), beam(0.7)], concrete: [jersey(1.05)],
  tyres: [[[0, -0.2, 2], [0, 1.0, 3], [1.24, 1.06, 3], [1.24, -0.3, 3]]],
  fence: [jersey(0.8)],
};
const FENCE_TOP: Partial<Record<WallType, [base: number, top: number]>> = { fence: [0.8, 3.6], concrete: [1.05, 3.4] };

/** Barriers of samples i0..i1, swept along the exact lines the physics collides with. */
export function buildBarrierChunk(c: Corridor, i0: number, i1: number, lod: number): { solid: MeshData; fence: MeshData } {
  const t = c.track, n = t.n, ds = t.ds, solid = new MeshData({ aM: 4 }), fence = new MeshData({ aM: 4 }), p: V3 = { x: 0, y: 0, z: 0 }, a3 = new THREE.Vector3(), b3 = new THREE.Vector3(), nn = new THREE.Vector3();
  const quad = (m: MeshData, v: number[][], nx: number, ny: number, nz: number, k: number, uv: number[][], rnd: number) => { const b = m.count; v.forEach((q, i) => { m.pos.push(q[0], q[1], q[2]); m.nor.push(nx, ny, nz); m.extra.aM.data.push(k, uv[i][0], uv[i][1], rnd); }); m.idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const box = (x: number, y0: number, z: number, y1: number, hx: number, hz: number, ax: number, az: number, k: number) => { // upright post, axis (ax, az) along the track
    const C = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([u, v]) => [x + ax * u - az * v, z + az * u + ax * v]); for (let e = 0; e < 4; e++) { const A = C[e], B = C[(e + 1) % 4], ox = B[1] - A[1], oz = -(B[0] - A[0]), l = Math.hypot(ox, oz); quad(solid, [[A[0], y0, A[1]], [A[0], y1, A[1]], [B[0], y1, B[1]], [B[0], y0, B[1]]], ox / l, 0, oz / l, k, [[0, 0], [0, y1 - y0], [0.1, y1 - y0], [0.1, 0]], 0.3); }
  };
  interface Sec { x: number; y: number; z: number; ox: number; oz: number; tx: number; tz: number; s: number }
  /** Sweeps strips along sections; `ox, oz` points away from the track. */
  const sweep = (S: Sec[], strips: Pt[][], ghost = false) => {
    for (const st of strips) for (let e = 0; e + 1 < st.length; e++) {
      const A = st[e], B = st[e + 1], dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy) || 1, no = -dy / l, nu = dx / l, k = A[2], base = solid.count, flatTop = Math.abs(dy) < 0.2 && k === 3;
      for (const q of S) for (const P of [A, B]) { solid.pos.push(q.x + q.ox * P[0], q.y + P[1], q.z + q.oz * P[0]); a3.set(q.ox * no, nu, q.oz * no).normalize(); solid.nor.push(a3.x, a3.y, a3.z); solid.extra.aM.data.push(k, q.s, flatTop ? P[0] : P[1], 0.17); }
      for (let i = 0; i + 1 < S.length; i++) { const u = base + i * 2; solid.idx.push(u, u + 2, u + 1, u + 1, u + 2, u + 3); }
    }
    if (!ghost) for (const q of [S[0], S[S.length - 1]]) { const P = strips[0], sg = q === S[0] ? -1 : 1, b = solid.count; if (strips.length > 1) continue; for (const v of P) { solid.pos.push(q.x + q.ox * v[0], q.y + v[1], q.z + q.oz * v[0]); solid.nor.push(q.tx * sg, 0, q.tz * sg); solid.extra.aM.data.push(P[0][2] === 2 ? 3 : 1, v[0], v[1], 0.4); } for (let i = 1; i + 1 < P.length; i++) solid.idx.push(b, b + i, b + i + 1); }
  };
  const mesh = (S: Sec[], y0: number, y1: number, off: number) => { const b = fence.count; for (const q of S) for (const [y, o] of [[y0, off], [y1 - 0.5, off], [y1, off - 0.4]]) { fence.pos.push(q.x + q.ox * o, q.y + y, q.z + q.oz * o); fence.nor.push(-q.ox, 0, -q.oz); fence.extra.aM.data.push(0, q.s, y, 0); } for (let i = 0; i + 1 < S.length; i++) for (let k = 0; k < 2; k++) { const u = b + i * 3 + k; fence.idx.push(u, u + 3, u + 1, u + 1, u + 3, u + 4); } };
  const step = Math.max(1, Math.round([3, 6, 12][lod] / ds));
  const sections = (lat: (s: number, i: number) => number, sg: number, is: number[]): Sec[] => { const o: Sec[] = is.map(i => { const j = i % n, s = i * ds, l = lat(s, j); t.pointAt(s, l, p); return { x: p.x, y: p.y, z: p.z, ox: 0, oz: 0, tx: 0, tz: 0, s }; });
    o.forEach((q, k) => { const s = is[k] * ds; t.pointAt(s - 0.8, lat(s - 0.8, mod(is[k] - 1, n)), p); const ax = p.x, az = p.z; t.pointAt(s + 0.8, lat(s + 0.8, (is[k] + 1) % n), p); const l = Math.hypot(p.x - ax, p.z - az) || 1; q.tx = (p.x - ax) / l; q.tz = (p.z - az) / l; q.ox = -q.tz * sg; q.oz = q.tx * sg; }); return o; };
  for (const sg of [-1, 1] as const) {
    const side = sg > 0 ? 'R' : 'L', Ty = (i: number) => t.wallType(mod(i, n) * ds + 1e-6, side), lat = (s: number) => sg * t.wallAt(s, side);
    let st = i0; while (st < i1) {
      const ty = Ty(st); let en = st + 1; while (en < i1 && Ty(en) === ty) en++; const is: number[] = []; for (let i = st; i < en; i += step) is.push(i); is.push(en); const S = sections(lat, sg, is); sweep(S, PROFILE[ty]);
      const F = FENCE_TOP[ty]; if (F) mesh(S, F[0], F[1], 0.27);
      if (lod < 2) { const every = lod ? 8 : 4; for (let k = Math.ceil((st * ds) / every); k * every < en * ds; k++) { const s = k * every, e = sections(lat, sg, [s / ds])[0]; if (ty === 'armco') box(e.x + e.ox * 0.11, e.y - 0.3, e.z + e.oz * 0.11, e.y + 1.04, 0.035, 0.07, e.tx, e.tz, 4); else if (F) { box(e.x + e.ox * 0.31, e.y + F[0] - 0.05, e.z + e.oz * 0.31, e.y + F[1] - 0.45, 0.035, 0.035, e.tx, e.tz, 4); } } }
      st = en;
    }
  }
  // ── Pit wall
  const span = pitWallSpan(t); if (span) {
    const inS = (i: number) => mod(i * ds - span.s0, t.length) <= span.length, sg = t.pit!.sign, lat = (s: number) => pitWallAt(t, s) ?? sg * 1e3; let st = i0;
    while (st < i1) { if (!inS(st % n)) { st++; continue; } let en = st; while (en < i1 && inS((en + 1) % n)) en++; if (en > st) { const is: number[] = []; for (let i = st; i < en; i += step) is.push(i); is.push(en); const safe = (s: number) => { const v = pitWallAt(t, s); if (v !== null) return v; const e = mod(s - span.s0, t.length) > span.length + 20 ? span.s0 + 0.01 : span.s0 + span.length - 0.01; return pitWallAt(t, e) ?? lat(s); }; const S = sections(safe, sg, is), H = PIT_WALL_HALF, h = PIT_WALL_HEIGHT; sweep(S, [[[-H, -0.3, 1], [-H, h, 1], [H, h, 1], [H, -0.3, 1]]]); mesh(S, h, 2.7, 0); if (lod < 2) for (let k = Math.ceil((st * ds) / 4); k * 4 < en * ds; k++) { const e = sections(safe, sg, [(k * 4) / ds])[0]; box(e.x, e.y + h - 0.02, e.z, e.y + 2.25, 0.03, 0.03, e.tx, e.tz, 4); } } st = en + 1; }
    for (const s of [span.s0, span.s0 + span.length]) { const i = mod(s, t.length) / ds; if (i < i0 || i >= i1) continue; const l = pitWallAt(t, mod(s, t.length) + (s === span.s0 ? 0.02 : -0.02)); if (l === null) continue; t.pointAt(s, l, p); const N = lod ? 8 : 16, R = PIT_POST_RADIUS + 0.02, b = solid.count; for (let k = 0; k <= N; k++) for (const y of [-0.2, 1.15]) { const a = (k / N) * Math.PI * 2; solid.pos.push(p.x + Math.cos(a) * R, p.y + y, p.z + Math.sin(a) * R); solid.nor.push(Math.cos(a), 0, Math.sin(a)); solid.extra.aM.data.push(5, a * R, y, 0.5); } for (let k = 0; k < N; k++) { const u = b + k * 2; solid.idx.push(u, u + 1, u + 2, u + 1, u + 3, u + 2); } const o = solid.count; solid.pos.push(p.x, p.y + 1.15, p.z); solid.nor.push(0, 1, 0); solid.extra.aM.data.push(5, 0, 0.1, 0.5); for (let k = 0; k <= N; k++) { const a = (k / N) * Math.PI * 2; solid.pos.push(p.x + Math.cos(a) * R, p.y + 1.15, p.z + Math.sin(a) * R); solid.nor.push(0, 1, 0); solid.extra.aM.data.push(5, 0, 0.1, 0.5); } for (let k = 0; k < N; k++) solid.idx.push(o, o + 2 + k, o + 1 + k); }
  }
  void b3; void nn; return { solid, fence };
}

/** Braking boards before heavy stops: 150, 100 and 50, on short legs beside the road. One mesh for the whole lap. */
export function buildBoards(c: Corridor, ctx: RenderContext): { object: THREE.Object3D; dispose(): void } | null {
  if (typeof document === 'undefined') return null;
  const t = c.track, cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const g = cv.getContext('2d'); if (!g) return null;
  ['200', '150', '100', '50'].forEach((s, i) => { g.fillStyle = '#e9e7df'; g.fillRect(i * 128, 0, 128, 128); g.strokeStyle = '#15171a'; g.lineWidth = 6; g.strokeRect(i * 128 + 7, 7, 114, 114); g.fillStyle = '#15171a'; g.font = '800 62px "Saira Variable","Arial Narrow",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, i * 128 + 64, 68, 100); });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], p: V3 = { x: 0, y: 0, z: 0 }, d: V3 = { x: 0, y: 0, z: 0 };
  const quad = (v: number[][], N: number[], u0: number, u1: number, v0: number, v1: number) => { const b = pos.length / 3; for (const q of v) { pos.push(...q); nor.push(...N); } uv.push(u0, v0, u1, v0, u1, v1, u0, v1); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  for (const k of t.corners) {
    let hv = 0; for (let q = -60; q <= 10; q += 5) hv = Math.max(hv, t.interp(c.heavy, k.s0 + q)); if (hv < 0.55) continue; const sd = k.dir > 0 ? 1 : -1; // outside of the corner
    for (let m = 0; m < 4; m++) { const back = 200 - m * 50, s = mod(k.s0 - back, t.length); if (t.corners.some(o => o !== k && mod(s - o.s0, t.length) < mod(o.s1 - o.s0, t.length))) continue; if (t.corners.some(o => o !== k && mod(o.apex - s, t.length) < back - 5)) continue; if (t.pit && t.pit.sign === sd && t.pitOffset(s) !== null) continue;
      const w = t.wallAt(s, sd > 0 ? 'R' : 'L'), e = t.interp(sd > 0 ? t.wr : t.wl, s), l = sd * Math.min(w - 0.55, e + 4.2); if (Math.abs(l) < e + 0.8) continue; t.pointAt(s, l, p); t.dirAt(s, d); const rx = -d.z, rz = d.x, W = 0.42, y0 = p.y + 0.45, y1 = y0 + 0.84, P = (u: number, y: number, f = 0) => [p.x + rx * u + d.x * f, y, p.z + rz * u + d.z * f];
      quad([P(-W, y0), P(W, y0), P(W, y1), P(-W, y1)], [-d.x, 0, -d.z], m / 4 + 0.002, (m + 1) / 4 - 0.002, 0, 1); quad([P(W, y0, 0.04), P(-W, y0, 0.04), P(-W, y1, 0.04), P(W, y1, 0.04)], [d.x, 0, d.z], 0.03, 0.04, 0.12, 0.13); for (const u of [-0.3, 0.3]) quad([P(u - 0.03, p.y - 0.2, 0.05), P(u + 0.03, p.y - 0.2, 0.05), P(u + 0.03, y1 - 0.1, 0.05), P(u - 0.03, y1 - 0.1, 0.05)], [-d.x, 0, -d.z], 0.013, 0.015, 0.5, 0.51); }
  }
  if (!idx.length) { tex.dispose(); return null; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, side: THREE.DoubleSide }), m = new THREE.Mesh(geo, mat); m.name = 'boards'; m.castShadow = true; m.receiveShadow = true; void ctx;
  return { object: m, dispose() { geo.dispose(); mat.dispose(); tex.dispose(); m.removeFromParent(); } };
}
