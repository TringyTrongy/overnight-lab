import * as THREE from 'three';
import { clamp, lerp, mod, smoothstep, type V3 } from '../core/math';
import { Surface } from '../core/types';
import type { TrackModel } from '../track/model';
import { Corridor, HARD_RUNOFF } from './corridor';
import type { MaterialSet } from './materials';
import { createMaterials } from './materials';
import { buildBarrierChunk, buildBoards } from './barriers';
import { buildTerrain, terrainNormal } from './terrain';
import { MeshData } from './meshdata';
import { flatTextures } from './textures/bake';
import type { FrameInput, QualitySettings, RenderContext, ScenePart } from './types';

/** Rows of samples for one chunk: dense where the road bends or rolls, sparse where it runs straight. */
export function chooseRows(t: TrackModel, i0: number, i1: number, lod: number, forced: Uint8Array): number[] {
  const n = t.n, tolH = [0.012, 0.07, 0.35][lod], tolV = [0.004, 0.025, 0.12][lod], max = Math.max(1, Math.round([8, 16, 32][lod] / t.ds)), rows = [i0]; let a = i0;
  const ok = (p: number, q: number) => {
    const A = p % n, B = q % n, W = Math.max(t.wl[A], t.wr[A]) + 3;
    for (let k = 1; k < 4; k++) { const m = Math.round(lerp(p, q, k / 4)); if (m <= p || m >= q) continue; const M = m % n, f = (m - p) / (q - p); for (const l of [-W, W]) { const X = (i: number) => t.x[i] - t.tz[i] * l, Z = (i: number) => t.z[i] + t.tx[i] * l; const ex = lerp(X(A), X(B), f) - X(M), ez = lerp(Z(A), Z(B), f) - Z(M), across = Math.abs(-ex * t.tz[M] + ez * t.tx[M]); if (across > tolH) return false; const Y = (i: number) => t.y[i] - l * t.bank[i]; if (Math.abs(lerp(Y(A), Y(B), f) - Y(M)) > tolV) return false; } }
    return true;
  };
  while (a < i1) { let b = a + 1; while (b < i1 && b - a < max && !forced[b % n] && ok(a, b + 1)) b++; rows.push(b); a = b; }
  return rows;
}

interface Row { i: number; s: number }
type Reg = 'road' | 'kerb' | 'run' | 'gap' | 'pit' | 'soft';
const sausage = [0, 0.12, 0.25, 0.42, 0.5, 0.58, 0.84, 0.9, 0.97, 1], flatK = [0, 0.1, 0.22, 0.35, 0.9, 1];

/** Everything on the ground between the two outer edges, for samples i0..i1 (i1 may reach n). */
export function buildRoadChunk(c: Corridor, i0: number, i1: number, lod: number, forced: Uint8Array): { hard: MeshData; soft: MeshData } {
  const t = c.track, n = t.n, ds = t.ds, hard = new MeshData({ aA: 4, aB: 4, aC: 2 }), soft = new MeshData({ aA: 4, aG: 4 }), rows = chooseRows(t, i0, i1, lod, forced).map(i => ({ i, s: i * ds }) as Row);
  const p: V3 = { x: 0, y: 0, z: 0 }, nr = new THREE.Vector3(), tn = new THREE.Vector3();
  /** World position on the drawn ground; the sample's own frame, so vertices sit exactly on the physics surface. */
  const place = (r: Row, lat: number, o: V3) => { const i = r.i % n; o.x = t.x[i] - t.tz[i] * lat; o.z = t.z[i] + t.tx[i] * lat; o.y = c.height(r.s, lat, o.x, o.z); };
  const e1: V3 = { x: 0, y: 0, z: 0 }, e2: V3 = { x: 0, y: 0, z: 0 };
  const normal = (r: Row, lat: number, lo: number, hi: number, blend: number) => {
    const i = r.i % n, h = Math.min(0.35, Math.max(0.02, (hi - lo) * 0.25)), a = Math.max(lo, lat - h), b = Math.min(hi, lat + h); let gl = 0, gs = 0;
    if (b - a > 1e-3) { place(r, a, e1); place(r, b, e2); gl = (e2.y - e1.y) / (b - a); }
    const es = 0.7, f = 1 + t.curvature[i] * lat, s0 = r.s - es, s1 = r.s + es, tx = t.tx[i], tz = t.tz[i], d = es * Math.max(0.15, f), y0 = c.height(s0, lat, p.x - tx * d, p.z - tz * d), y1 = c.height(s1, lat, p.x + tx * d, p.z + tz * d); gs = (y1 - y0) / (2 * d);
    nr.set(-gs * tx + gl * tz, 1, -gs * tz - gl * tx).normalize(); if (blend > 0) { terrainNormal(t, p.x, p.z, tn); nr.lerp(tn, blend).normalize(); }
  };
  /** One grid of rows x stations. `at` gives signed lats from left to right. */
  const grid = (m: MeshData, rs: Row[], at: (r: Row, first: boolean, last: boolean) => number[], put: (r: Row, lat: number, k: number, row: number) => void, skirtAt = -1) => {
    const base = m.count; let w = 0; rs.forEach((r, q) => {
      const L = at(r, q === 0, q === rs.length - 1); w = L.length; const inner = skirtAt < 0 ? L[w - 1] : 0;
      for (let k = 0; k < w; k++) {
        place(r, L[k], p); const isSkirt = skirtAt === k, lo = Math.min(L[0], L[w - 1]), hi = Math.max(L[0], L[w - 1]); void inner; const e = c.out(r.s, L[k] > 0), wl = t.interp(L[k] > 0 ? t.wallR : t.wallL, r.s);
        normal(r, L[k], lo, hi, m === soft ? smoothstep(wl, e, Math.abs(L[k])) : 0); m.pos.push(p.x, isSkirt ? p.y - 0.5 : p.y, p.z); m.nor.push(nr.x, nr.y, nr.z); put(r, L[k], k, q);
      }
    });
    for (let q = 0; q + 1 < rs.length; q++) for (let k = 0; k + 1 < w; k++) { const a = base + q * w + k, b = a + 1, d = a + w, e = d + 1; if ((q + k) & 1) m.idx.push(a, b, d, b, e, d); else m.idx.push(a, e, d, a, b, e); }
  };
  const seg = (key: (a: Row, b: Row) => string | null, f: (rs: Row[], key: string) => void) => { let k: string | null = null, st = 0; for (let q = 0; q + 1 <= rows.length; q++) { const nk = q + 1 < rows.length ? key(rows[q], rows[q + 1]) : null; if (nk !== k) { if (k !== null) f(rows.slice(st, q + 1), k); k = nk; st = q; } } };
  const info = (r: Row, lat: number, kind: number, a: number, b: number) => { const i = r.i % n; hard.extra.aA.data.push(r.s, lat, t.wl[i], t.wr[i]); hard.extra.aB.data.push(kind, c.line[i], c.heavy[i], c.low[i]); hard.extra.aC.data.push(a, b); };
  // ── The road itself, split finer across where the banking changes
  const twist = rows.some(r => Math.abs(t.bank[r.i % n] - t.bank[(r.i + 6) % n]) > 0.004);
  grid(hard, rows, r => { const i = r.i % n, N = [twist ? 8 : 5, 3, 2][lod], o: number[] = []; for (let k = 0; k <= N; k++) o.push(k === 0 ? -t.wl[i] : k === N ? t.wr[i] : lerp(-t.wl[i], t.wr[i], k / N)); return o; }, (r, lat) => info(r, lat, 0, 0, 0));
  // ── Each side
  for (const sg of [-1, 1] as const) {
    const HW = sg > 0 ? t.wr : t.wl, RW = sg > 0 ? t.runR : t.runL, RS = sg > 0 ? t.runSurfR : t.runSurfL, W = sg > 0 ? t.wallR : t.wallL, side = sg > 0 ? 'R' : 'L', pit = t.pit && t.pit.sign === sg ? t.pit : null;
    const kw = (r: Row) => t.kerbAt((r.i % n) * ds + 1e-6, side).width, kt = (r: Row) => t.kerbAt((r.i % n) * ds + 1e-6, side).type, rn = (r: Row) => RW[r.i % n], pl = (r: Row) => (pit ? t.pitOffset((r.i % n) * ds) : null), wallD = (r: Row) => W[r.i % n] - HW[r.i % n];
    const hardRun = (r: Row) => rn(r) > 0.3 && HARD_RUNOFF.includes(RS[r.i % n]), softRun = (r: Row) => rn(r) > 0.3 && !hardRun(r) && RS[r.i % n] !== t.ground;
    const isKerb = (a: Row, b: Row) => kw(a) > 0.03 || kw(b) > 0.03, isRun = (a: Row, b: Row) => hardRun(a) && hardRun(b), isPit = (a: Row, b: Row) => pl(a) !== null && pl(b) !== null, box = (a: Row, b: Row) => t.inPitStraight((a.i % n) * ds) && t.inPitStraight((b.i % n) * ds);
    const kEnd = (r: Row) => kw(r), limit = (r: Row) => Math.max(kEnd(r), wallD(r) + 0.35);
    const pitIn = (r: Row) => { const v = pl(r); return v === null ? 1e9 : Math.max(kEnd(r), Math.abs(v) - pit!.halfWidth - HW[r.i % n]); }, pitOut = (r: Row, b: boolean) => { const v = pl(r); return v === null ? -1e9 : Math.max(pitIn(r), Math.abs(v) + pit!.halfWidth + (b ? pit!.boxDepth : 0) - HW[r.i % n]); };
    const runEnd = (r: Row, P: boolean) => Math.min(Math.max(rn(r), kEnd(r)), limit(r), P ? pitIn(r) : 1e9);
    const lat = (r: Row, d: number) => sg * (HW[r.i % n] + d), order = (a: number[]) => (sg > 0 ? a : a.reverse());
    // Kerb with its real profile
    seg((a, b) => (isKerb(a, b) ? (kw(a) > kw(b) ? kt(a) : kt(b)) : null), (rs, ty) => {
      const Q = lod === 2 ? [0, 0.35, 1] : ty === 'sausage' ? (lod ? [0, 0.35, 0.55, 0.85, 1] : sausage) : lod ? [0, 0.35, 1] : flatK, kind = ty === 'flat' ? 1 : ty === 'ripple' ? 4 : 5, m = Q.length - 1;
      grid(hard, rs, r => order(Q.map(q => lat(r, q * kw(r)))), (r, l, k) => info(r, l, kind, sg > 0 ? Q[k] : Q[m - k], kw(r)));
    });
    const key = (a: Row, b: Row) => `${isRun(a, b) ? 1 : 0}${isPit(a, b) ? (box(a, b) ? 2 : 1) : 0}${softRun(a) || softRun(b) ? 1 : 0}${t.runSurfL === RS ? RS[a.i % n] : RS[a.i % n]}`;
    // Paved runoff
    seg((a, b) => (isRun(a, b) ? (isPit(a, b) ? 'p' : 'r') : null), (rs, k0) => { const N = lod ? 1 : 3; grid(hard, rs, r => { const a = kEnd(r), b = runEnd(r, k0 === 'p'), o: number[] = []; for (let k = 0; k <= N; k++) o.push(lat(r, lerp(a, b, k / N))); return order(o); }, (r, l) => info(r, l, 2, Math.abs(l) - HW[r.i % n], rn(r))); });
    // Pit lane and boxes
    seg((a, b) => (isPit(a, b) ? (box(a, b) ? 'b' : 'l') : null), (rs, k0) => { const N = lod ? 2 : 4; grid(hard, rs, r => { const a = pitIn(r), b = pitOut(r, k0 === 'b'), o: number[] = []; for (let k = 0; k <= N; k++) o.push(lat(r, lerp(a, b, k / N))); return order(o); }, (r, l) => info(r, l, 3, Math.abs(l) - Math.abs(pl(r)!), k0 === 'b' ? 1 : 0)); });
    // Soft strip between road and pit lane, then everything out to the terrain
    const weights = (r: Row, inRun: number, on: boolean) => { const S = RS[r.i % n], g = on && softRun(r) ? inRun : 0; soft.extra.aG.data.push(S === Surface.Gravel ? g : 0, S === Surface.Sand ? g : 0, S === Surface.Snow ? g : 0, S === Surface.Grass || t.ground === Surface.Grass ? (S === Surface.Grass ? g : 0) : 0); return S === Surface.Dirt ? g : 0; };
    seg((a, b) => (isPit(a, b) ? key(a, b) : null), (rs, k0) => { const run = k0[0] === '1', N = lod ? 1 : 3; grid(soft, rs, r => { const a = run ? runEnd(r, true) : kEnd(r), b = Math.max(a, pitIn(r)), o: number[] = []; for (let k = 0; k <= N; k++) o.push(lat(r, lerp(a, b, k / N))); return order(o); }, (r, l) => { const d = Math.abs(l) - HW[r.i % n], dirt = weights(r, d < rn(r) ? 1 : 0, true); soft.extra.aA.data.push(r.s, d - (run ? runEnd(r, true) : kEnd(r)), dirt, 0); }); });
    seg(key, (rs, k0) => {
      const run = k0[0] === '1', P = k0[1] !== '0', sr = k0[2] === '1' && !P, Nw = [3, 2, 1][lod], No = [3, 2, 1][lod]; let L: number[] = [], G: number[] = [];
      const st = (r: Row) => {
        const h = HW[r.i % n], a = P ? pitOut(r, k0[1] === '2') : run ? runEnd(r, false) : kEnd(r), W1 = Math.max(a + 0.1, wallD(r)), E = Math.max(W1 + 0.45, c.out((r.i % n) * ds, sg > 0) - h); L = [a, a + Math.min(0.5, (W1 - a) * 0.2)]; G = [1, 1]; let q = L[1];
        if (sr) { const e = clamp(rn(r), q + 0.1, Math.max(q + 0.2, W1 - 0.5)); L.push(Math.max(q, e - 0.5), Math.min(W1, e + 0.5)); G.push(1, 0); q = L[L.length - 1]; } else { L.push(q + (W1 - q) * 0.15); G.push(0); q = L[L.length - 1]; }
        for (let k = 1; k <= Nw; k++) { L.push(lerp(q, W1, k / Nw)); G.push(0); } L.push(W1 + 0.4); G.push(0); for (let k = 1; k <= No; k++) { L.push(lerp(W1 + 0.4, E, k / No)); G.push(0); } L.push(E + 1.3); G.push(0); if (sg < 0) G.reverse(); return order(L.map(d => lat(r, d)));
      };
      let start = 0; grid(soft, rs, r => { const o = st(r); start = P ? pitOut(r, k0[1] === '2') : run ? runEnd(r, false) : kEnd(r); return o; }, (r, l, k) => { const dirt = weights(r, G[k], sr); soft.extra.aA.data.push(r.s, Math.abs(l) - HW[r.i % n] - start, dirt, smoothstep(wallD(r), Math.max(wallD(r) + 0.4, c.out((r.i % n) * ds, sg > 0) - HW[r.i % n]), Math.abs(l) - HW[r.i % n])); }, sg > 0 ? 4 + (sr ? 1 : 0) + Nw + No : 0);
    });
  }
  return { hard, soft };
}

interface Chunk { x: number; y: number; z: number; r: number; lods: THREE.Object3D[]; far: THREE.Object3D | null }
export interface RoadPart extends ScenePart { readonly corridor: Corridor; readonly materials: MaterialSet; setRubberLine(lat: ArrayLike<number>, ds: number): void; stats(): { chunks: number; vertices: number; triangles: number[] } }

export function transitions(t: TrackModel): Uint8Array {
  const n = t.n, f = new Uint8Array(n), mark = (i: number) => { f[mod(i, n)] = 1; f[mod(i - 1, n)] = 1; }, L = t.length;
  for (let i = 0; i < n; i++) { const j = mod(i - 1, n); if (t.runSurfL[i] !== t.runSurfL[j] || Math.abs(t.runL[i] - t.runL[j]) > 0.4 || t.runSurfR[i] !== t.runSurfR[j] || Math.abs(t.runR[i] - t.runR[j]) > 0.4) mark(i); for (const sd of ['L', 'R'] as const) { const a = t.kerbAt(j * t.ds + 1e-6, sd).width, b = t.kerbAt(i * t.ds + 1e-6, sd).width; if (Math.abs(a - b) > 0.02) mark(i); } if (t.pit) { const a = t.pitOffset(j * t.ds) === null, b = t.pitOffset(i * t.ds) === null; if (a !== b || t.inPitStraight(j * t.ds) !== t.inPitStraight(i * t.ds)) mark(i); } }
  void L; return f;
}
/** Splits the lap in pieces of about `len` metres, as sample indices. */
export function chunkBounds(t: TrackModel, len = 128): number[] { const k = Math.max(4, Math.round(t.length / len)); return Array.from({ length: k + 1 }, (_, i) => Math.round((i * t.n) / k)); }

export function createRoad(track: TrackModel, ctx: RenderContext): RoadPart {
  const group = new THREE.Group(); group.name = 'road'; const corridor = new Corridor(track), tex = (ctx as any).textures ?? flatTextures(), mats = createMaterials(track.def.theme, tex, ctx.uniforms as any), U = mats.uniforms, forced = transitions(track), B = chunkBounds(track);
  U.uLen.value = track.length; const o = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, s: 0, lat: 0 }; track.gridSlot(0, o); const la = o.lat; track.gridSlot(1, o); U.uGrid.value.set(la, o.lat, 0, 20);
  if (track.pit) { const p = track.pit; U.uPitA.value.set(p.sLaneStart, p.sLaneEnd, 0, 0); U.uPitB.value.set(p.boxS[0] ?? 0, p.boxS.length > 1 ? mod(p.boxS[1] - p.boxS[0], track.length) : 14, p.boxS.length, p.halfWidth); }
  const chunks: Chunk[] = [], geos: THREE.BufferGeometry[] = [], tris = [0, 0, 0]; let verts = 0;
  const mesh = (d: MeshData, m: THREE.Material, into: THREE.Object3D, cast: boolean, name: string, order = 0) => { const g = d.geometry(); if (!g) return; geos.push(g); verts += d.count; const e = new THREE.Mesh(g, m); e.castShadow = cast; e.receiveShadow = true; e.matrixAutoUpdate = false; e.name = name; e.renderOrder = order; into.add(e); };
  // Ground is the dearest thing to shade and lies behind everything, so it is drawn last (20 and up, near before far): hidden pixels then cost nothing
  for (let k = 0; k + 1 < B.length; k++) {
    const mid = Math.floor((B[k] + B[k + 1]) / 2) % track.n, lods: THREE.Object3D[] = [];
    for (let l = 0; l < 3; l++) { const g = new THREE.Group(); g.name = `road${k}.${l}`; g.matrixAutoUpdate = false; const d = buildRoadChunk(corridor, B[k], B[k + 1], l, forced); mesh(d.hard, mats.hard, g, false, 'hard', 20 + l); mesh(d.soft, mats.ground, g, false, 'verge', 23 + l); tris[l] += (d.hard.idx.length + d.soft.idx.length) / 3; if (l < 2) { const w = buildBarrierChunk(corridor, B[k], B[k + 1], l); mesh(w.solid, mats.barrier, g, true, 'barrier'); mesh(w.fence, mats.fence, g, false, 'fence', 5); tris[l] += (w.solid.idx.length + w.fence.idx.length) / 3; } else { const w = buildBarrierChunk(corridor, B[k], B[k + 1], 2); mesh(w.solid, mats.barrier, g, false, 'barrier'); mesh(w.fence, mats.fence, g, false, 'fence', 5); tris[l] += (w.solid.idx.length + w.fence.idx.length) / 3; } g.visible = l === 0; lods.push(g); group.add(g); }
    chunks.push({ x: track.x[mid], y: track.y[mid], z: track.z[mid], r: (B[k + 1] - B[k]) * track.ds * 0.5, lods, far: null });
  }
  const terrain = buildTerrain(corridor); for (const d of terrain.chunks) mesh(d, mats.ground, group, false, 'terrain', 26); mesh(terrain.horizon, mats.ground, group, false, 'horizon', 27);
  const boards = buildBoards(corridor, ctx); if (boards) group.add(boards.object);
  let q = ctx.quality, lodK = 1; const setQuality = (v: QualitySettings) => { q = v; lodK = { potato: 0.45, low: 0.7, medium: 1, high: 1.5, ultra: 2.2 }[v.preset]; const lean = v.preset === 'potato' || v.preset === 'low'; for (const m of [mats.hard, mats.ground]) if (('CP_LEAN' in (m.defines ??= {})) !== lean) { if (lean) m.defines.CP_LEAN = ''; else delete m.defines.CP_LEAN; m.needsUpdate = true; } }; setQuality(q);
  return {
    group, corridor, materials: mats, setQuality,
    update(f: FrameInput, c: RenderContext) {
      U.uRubber.value = f.env.rubber; const p = c.camera.getWorldPosition(V0), zoom = 50 / Math.max(8, c.camera.fov || 50);
      for (const k of chunks) { const d = Math.max(0, Math.hypot(p.x - k.x, p.y - k.y, p.z - k.z) - k.r) / Math.max(1, zoom), l = d < 75 * lodK ? 0 : d < 330 * lodK ? 1 : 2; for (let i = 0; i < 3; i++) k.lods[i].visible = i === l; }
    },
    setRubberLine(lat, ds) { corridor.setLine(lat, ds); for (const g of geos) { const A = g.getAttribute('aB') as THREE.BufferAttribute | undefined, S = g.getAttribute('aA') as THREE.BufferAttribute; if (!A) continue; for (let i = 0; i < A.count; i++) A.setY(i, track.interp(corridor.line, S.getX(i))); A.needsUpdate = true; } },
    stats: () => ({ chunks: chunks.length, vertices: verts, triangles: tris }),
    dispose() { for (const g of geos) g.dispose(); boards?.dispose(); mats.dispose(); if (!(ctx as any).textures) tex.dispose(); group.removeFromParent(); },
  };
}
const V0 = new THREE.Vector3();
