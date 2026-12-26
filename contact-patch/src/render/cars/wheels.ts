// Tyres, rims, discs, calipers. Wheel space: axle along Z, +Z is the OUTER face, centred on the tyre.
import * as THREE from 'three';
import { MB, M, Pat, cl, mat, mix, sstep, type Mat, type P2, type P3 } from './geom';

export type RimKind = 'twin5' | 'ten' | 'wye' | 'mesh' | 'aero' | 'classic' | 'race' | 'turbine' | 'cover' | 'blade5';
export interface WheelSpec { R: number; w: number; rim: number; kind: RimKind; slick: boolean; color: number; lip: number; nut: number; caliper: number; discR: number; open?: boolean }
/** aMat.w codes only the wheel shader knows. */
const SPOKE = 9, DISC = 10;
const spokeMat = (hex: number, r = 0.32, m = 0.75): Mat => ({ ...mat(hex, r, m), e: SPOKE });

function tyre(b: MB, s: WheelSpec, lod: number) {
  const seg = [36, 18, 12][lod], h = s.w / 2, R = s.R, q = s.rim + 0.004, side = R - q, sh = s.slick ? 0.018 : 0.026;
  const half: P2[] = lod === 2 ? [[q, h - 0.012], [R - sh, h], [R, h - sh * 1.4]] : lod === 1 ? [[q - 0.008, h - 0.022], [q + side * 0.45, h + 0.003], [R - sh, h - 0.004], [R, h - sh * 1.3]]
    : [[q - 0.012, h - 0.03], [q - 0.004, h - 0.012], [q + 0.004, h - 0.009], [q + side * 0.22, h - 0.0005], [q + side * 0.45, h + 0.004], [q + side * 0.68, h + 0.001], [R - sh, h - 0.007], [R - sh * 0.4, h - 0.013 - sh * 0.3], [R - 0.0015, h - sh * 1.35]];
  // one half on each side with the tread between; the text lives on the outer sidewall
  const n = half.length, iT = half.map((p, i) => i);
  const uvS = (sgn: number) => (i: number, j: number): P2 => [-sgn * (j / seg) * 2, lod === 0 && i >= 2 && i <= 6 ? 0.04 + 0.92 * cl((half[iT[i]][0] - half[2][0]) / (half[6][0] - half[2][0]), 0, 1) : 0];
  b.use(M.rubber, 1); b.lathe(half, seg, { crease: 60, uv: uvS(1) });
  b.lathe(half.map(([r, z]) => [r, -z] as P2), seg, { crease: 60, flip: true });
  const tread: P2[] = [[half[n - 1][0], half[n - 1][1]]]; const zt = half[n - 1][1];
  if (lod === 0 && !s.slick) { const g = s.w > 0.21 ? 4 : 3, gw = 0.0045; for (let i = 0; i < g; i++) { const z = zt - ((i + 1) * 2 * zt) / (g + 1), r = R + 0.0005; tread.push([r, z + gw], [r - 0.007, z + gw * 0.8], [r - 0.007, z - gw * 0.8], [r, z - gw]); } } else if (lod < 2) tread.push([R + 0.0012, 0]);
  tread.push([half[n - 1][0], -zt]); b.use({ ...M.rubber, r: 0.92, p: s.slick || lod ? 0 : 8 }); b.lathe(tread, seg, { crease: 35 });
}
/** Face height (outward) of the spokes at radius r. */
type Face = (r: number) => number;
function spoke(b: MB, a: number, face: Face, o: { r0: number; r1: number; w0: number; w1: number; d: number; lean?: number; a1?: number; n?: number; bev?: number }) {
  const n = o.n ?? 5, rings: P3[][] = []; const bev = o.bev ?? 0.004;
  for (let i = 0; i <= n; i++) {
    const t = i / n, r = mix(o.r0, o.r1, t), w = mix(o.w0, o.w1, t) / 2, an = a + (o.a1 ?? 0) * t + (o.lean ?? 0) * t * t, z = face(r), d = o.d * (1 - 0.25 * t), c = Math.cos(an), k = Math.sin(an), P = (v: number, y: number): P3 => [c * r - k * v, k * r + c * v, z + y];
    rings.push([P(w * 0.8, -d), P(w, -bev), P(w - bev, 0), P(-w + bev, 0), P(-w, -bev), P(-w * 0.8, -d)]);
  }
  b.loft(rings, { open: true, crease: 32 });
}
function rim(b: MB, s: WheelSpec, lod: number) {
  const seg = [36, 16, 12][lod], h = s.w / 2, R = s.rim, zl = h - 0.014, C = spokeMat(s.color), metal = { ...C, e: 0 }, lip = mat(s.lip, 0.22, 0.9), TAU = Math.PI * 2;
  if (s.kind === 'cover' || lod === 2) { // smooth cover
    b.use(lod === 2 ? { ...mat(s.color, 0.5, 0.4), c: mat(s.color).c.map(v => v * 0.55) as P3 } : mat(s.color, 0.35, 0.3)); const z = zl - 0.004;
    b.lathe([[0.0005, z - 0.02], [0.05, z - 0.019], [0.062, z - 0.012], [R * 0.75, z + 0.002], [R * 0.96, z - 0.001], [R + 0.004, z + 0.004]], seg, { crease: 30 });
    if (lod === 0) { b.use(M.dark); b.lathe([[0.0005, z + 0.012], [0.022, z + 0.012], [0.03, z + 0.004], [0.032, z - 0.02]], 6, { crease: 20 }); b.use(M.black); for (let i = 0; i < 9; i++) { b.push(new THREE.Matrix4().makeRotationZ((i / 9) * TAU)); b.at(R * 0.86, 0, z + 0.002); b.rbox(0.014, 0.004, 0.003, 0.001); b.pop(); b.pop(); } }
    if (lod < 2) return; else return;
  }
  // barrel and lip
  b.use(lip); b.lathe([[R - 0.014, zl - 0.02], [R - 0.012, zl - 0.004], [R - 0.004, zl + 0.004], [R + 0.004, zl + 0.004], [R + 0.007, zl - 0.004]], seg, { crease: 25 });
  b.use({ ...metal, r: 0.45, c: metal.c.map(v => v * 0.55) as P3 }, 0.55); b.lathe([[R - 0.03, -h + 0.03], [R - 0.024, 0], [R - 0.016, zl - 0.06], [R - 0.014, zl - 0.018]], seg, { crease: 60 });
  const dish = s.kind === 'classic' ? 0.035 : s.kind === 'aero' ? 0.006 : s.kind === 'race' || s.kind === 'mesh' ? 0.05 : 0.038, zh = zl - dish, r1 = R - 0.011, r0 = 0.05, face: Face = r => mix(zh, zl - 0.006, sstep(r0, r1, r) * 0.5 + 0.5 * cl((r - r0) / (r1 - r0), 0, 1) ** 2);
  b.use(C); const N = (n: number, f: (a: number, i: number) => void) => { for (let i = 0; i < n; i++) f((i / n) * TAU + Math.PI / 2, i); };
  const near = lod === 0, ns = near ? 5 : 2;
  switch (s.kind) {
    case 'twin5': N(5, a => { for (const k of [-1, 1]) spoke(b, a + k * 0.16, face, { r0, r1, w0: 0.026, w1: 0.019, d: 0.034, a1: k * 0.05, n: ns }); }); break;
    case 'blade5': N(5, a => spoke(b, a, face, { r0, r1, w0: 0.052, w1: 0.07, d: 0.04, n: ns, bev: 0.012 })); break;
    case 'ten': N(10, a => spoke(b, a, face, { r0, r1, w0: 0.024, w1: 0.021, d: 0.032, n: ns })); break;
    case 'race': N(10, a => { spoke(b, a, face, { r0: 0.045, r1: mix(r0, r1, 0.55), w0: 0.024, w1: 0.018, d: 0.034, n: near ? 3 : 1 }); for (const k of [-1, 1]) spoke(b, a, r => face(r), { r0: mix(r0, r1, 0.5), r1, w0: 0.015, w1: 0.012, d: 0.024, a1: k * 0.13, n: near ? 3 : 1, bev: 0.003 }); }); break;
    case 'wye': N(7, a => { spoke(b, a, face, { r0, r1: mix(r0, r1, 0.45), w0: 0.034, w1: 0.03, d: 0.036, n: near ? 3 : 1 }); for (const k of [-1, 1]) spoke(b, a + k * 0.035, face, { r0: mix(r0, r1, 0.4), r1, w0: 0.02, w1: 0.018, d: 0.026, a1: k * 0.17, n: near ? 4 : 1 }); }); break;
    case 'mesh': N(near ? 14 : 8, a => { for (const k of [-1, 1]) spoke(b, a, face, { r0, r1, w0: 0.012, w1: 0.011, d: 0.022, a1: k * 0.42, n: ns, bev: 0.003 }); }); break;
    case 'classic': N(8, a => spoke(b, a, r => face(r) - 0.004 * Math.sin((r - r0) / (r1 - r0) * Math.PI), { r0, r1, w0: 0.03, w1: 0.05, d: 0.032, n: ns, bev: 0.008 })); break;
    case 'turbine': N(16, a => spoke(b, a, face, { r0, r1, w0: 0.012, w1: 0.03, d: 0.03, lean: 0.35, n: ns, bev: 0.004 })); break;
    case 'aero': { // closed disc with five kinked slots
      b.use({ ...C, r: 0.4, m: 0.5 }); const zf = (r: number) => zl - 0.008 - 0.016 * (1 - r / R); N(5, a => { const rings: P3[][] = []; for (let i = 0; i <= 6; i++) { const t = i / 6, r = mix(0.045, r1, t), half = mix(0.62, 0.5, t) - 0.12 * Math.sin(t * Math.PI), tw = 0.22 * t, ring: P3[] = []; for (let k = 0; k <= 6; k++) { const an = a + tw + mix(-half, half, k / 6); ring.push([Math.cos(an) * r, Math.sin(an) * r, zf(r) - (k === 0 || k === 6 ? 0.022 : 0)]); } rings.push(ring); } b.loft(rings, { open: true, crease: 30, flip: true }); }); break; }
  }
  // hub, cap and fixings
  b.use(metal); b.lathe([[0.0005, zh + 0.002], [0.03, zh + 0.002], [0.05, zh], [0.066, zh - 0.01], [0.07, zh - 0.05]], near ? 24 : 10, { crease: 35 });
  if (s.kind === 'race' || s.kind === 'mesh' || s.kind === 'turbine') { b.use(mat(s.nut, 0.3, 0.7)); b.lathe([[0.0005, zh + 0.022], [0.016, zh + 0.022], [0.026, zh + 0.018], [0.031, zh + 0.002]], near ? 12 : 6, { crease: 25 }); if (near) { b.use(M.black); b.lathe([[0.0005, zh + 0.0235], [0.013, zh + 0.0235]], 12); } }
  else if (near) { b.use(M.black); b.lathe([[0.0005, zh + 0.006], [0.022, zh + 0.005], [0.026, zh + 0.001]], 18, { crease: 30 }); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.3; b.use(M.steel); b.at(Math.cos(a) * 0.041, Math.sin(a) * 0.041, 0); b.lathe([[0.0005, zh + 0.008], [0.006, zh + 0.008], [0.0075, zh + 0.004], [0.0075, zh - 0.004]], 6, { crease: 25 }); b.pop(); } }
}
function disc(b: MB, s: WheelSpec, lod: number) {
  const seg = [32, 14, 0][lod]; if (!seg) return; const r = s.discR, z = -0.006, t = 0.015, D: Mat = { ...mat(0x6e6a66, 0.36, 0.9), e: DISC, p: 9 };
  b.use(D, 0.8); b.lathe([[r * 0.6, z + t], [r, z + t]], seg); if (lod === 0) { b.lathe([[r, z - t], [r * 0.6, z - t]], seg); b.use({ ...M.dark, e: DISC }, 0.6); b.lathe([[r, z + t], [r - 0.004, z], [r, z - t]], seg, { crease: 10 }); }
  b.use(M.dark, 0.7); b.lathe([[0.05, z + t + 0.022], [r * 0.52, z + t + 0.018], [r * 0.61, z + t - 0.001]], lod ? 10 : 24, { crease: 30 });
}
/** The spinning part: tyre, rim, disc. */
export function buildWheel(s: WheelSpec, lod: number): MB { const b = new MB(); tyre(b, s, lod); rim(b, s, lod); disc(b, s, lod); return b; }
/** The part that steers but does not spin: caliper, shield, upright. `dir` +1: caliper ahead of the axle, -1 behind. */
export function buildUpright(s: WheelSpec, dir: number): MB {
  const b = new MB(), r = s.discR, z = -0.006, h = s.w / 2, C = mat(s.caliper, 0.3, 0.1), a0 = dir > 0 ? 0 : Math.PI, span = 0.62;
  // caliper: a rounded box bent along the disc
  const rings: P3[][] = []; const sec: P2[] = [[r * 0.63, 0.03], [r * 0.68, 0.037], [r * 0.92, 0.037], [r + 0.012, 0.026], [r + 0.017, 0.0], [r + 0.012, -0.03], [r * 0.92, -0.04], [r * 0.68, -0.04], [r * 0.63, -0.03]];
  const na = 9; for (let i = 0; i <= na; i++) { const t = i / na, e = Math.sin(Math.PI * cl(t, 0.06, 0.94)) ** 0.22, a = a0 + 0.25 + (t - 0.5) * 2 * span * 0.62; rings.push(sec.map(([q, y]) => { const rr = mix(r * 0.8, q, e); return [Math.cos(a) * rr, Math.sin(a) * rr, z + y * mix(0.7, 1, e)] as P3; })); }
  b.use(C); b.loft(rings, { cap: true, crease: 40 });
  b.use(M.dark); for (const k of [-1, 1]) { b.push(new THREE.Matrix4().makeRotationZ(a0 + 0.25 + k * 0.22)); b.at(r * 0.8, 0, z + 0.038); b.lathe([[0.0005, 0.004], [0.014, 0.004], [0.017, 0]], 12, { crease: 30 }); b.pop(); b.pop(); }
  b.use(M.under, 0.4); if (s.open) { // brake drum of an open-wheeler
    b.use(M.carbon); b.lathe([[r + 0.012, -0.05], [r + 0.02, -h + 0.02], [r + 0.012, -h - 0.004], [0.03, -h - 0.012]], 28, { crease: 30 }); b.lathe([[r + 0.012, -h], [r + 0.012, -0.05]], 28, { crease: 30 }); b.use(M.under, 0.4); b.lathe([[0.03, -h + 0.004], [r + 0.01, -h + 0.004]], 20, { flip: true });
    b.use(M.carbon); b.at((r - 0.03) * 0.75, 0.0, -h - 0.02); b.rbox(0.1, 0.16, 0.05, 0.02, 2); b.pop();
  } else { b.lathe([[0.02, -0.06], [s.rim - 0.034, -0.06]], 24); b.lathe([[s.rim - 0.034, -h + 0.02], [0.02, -h + 0.02]], 16); }
  return b;
}
/** Radial smear that replaces spokes at speed. Alpha in the vertex colour. */
export function buildBlur(s: WheelSpec): MB {
  const b = new MB(), zl = s.w / 2 - 0.02, C = mat(s.color, 0.4, 0.7); const st: [number, number, number][] = [[0.05, -0.03, 0.95], [s.rim * 0.4, -0.022, 0.75], [s.rim * 0.7, -0.012, 0.6], [s.rim - 0.012, 0, 0.7]]; b.use(C);
  const seg = 28, ids: number[][] = st.map(([r, z, a]) => Array.from({ length: seg + 1 }, (_, j) => { const t = (j / seg) * Math.PI * 2; return b.vert(Math.cos(t) * r, Math.sin(t) * r, zl + z, 0, 0, 1, 0, 0, a); }));
  for (let i = 0; i < 3; i++) for (let j = 0; j < seg; j++) { b.tri(ids[i][j], ids[i + 1][j], ids[i][j + 1]); b.tri(ids[i][j + 1], ids[i + 1][j], ids[i + 1][j + 1]); } return b;
}
void Pat;
