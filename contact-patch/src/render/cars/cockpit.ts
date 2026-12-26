// Interiors: tub, dashboard, seats, cage, steering wheel, gloves, driver. Design space (y from the ground).
import * as THREE from 'three';
import { Em, M, MB, Pat, Shape2, bell, cl, curve, mat, mix, norm3, sstep, type Mat, type P2, type P3 } from './geom';
import type { Built, CockpitSpec, Dim } from './common';
import type { Skin } from './skin';

export interface InteriorSpec {
  d: Dim; ck: CockpitSpec; skin: Skin; race: boolean; fire: number; bulk: number; floorY: number; beltY: number;
  halfW: (x: number) => number; dashFront: number; dashY: number; roof: (x: number) => number; halfAt: (x: number, y: number) => number; ws: (y: number) => number; wsP: number; header: number;
  open: boolean; rearSeats: boolean; cage: number; mirror: P3 | null; classic?: boolean;
}
type B0 = Pick<Built, 'trim' | 'inner' | 'mirror' | 'head' | 'paint'>;

/** Bucket seat: a U-shaped shell swept along the seat's centreline. */
export function seat(b: MB, hip: P3, o: { tilt: number; race: boolean; shell?: Mat; pad?: Mat; w?: number; headrest?: boolean; stripe?: Mat; near: boolean; h?: number }) {
  const w = (o.w ?? 0.5) / 2, h = o.h ?? 0.78, c = Math.cos(o.tilt), s = Math.sin(o.tilt), path: P2[] = [[0.46, 0.1], [0.4, 0.125], [0.2, 0.085], [0.03, 0.05], [-0.06, 0.09], [-0.09 - s * 0.12, 0.09 + c * 0.14], [-0.09 - s * 0.35, 0.09 + c * 0.36], [-0.09 - s * h * 0.8, 0.09 + c * h * 0.8], [-0.085 - s * h, 0.09 + c * h]];
  const cx = curve(path.map((p, i) => [i, p[0]] as P2), 0.25), cy = curve(path.map((p, i) => [i, p[1]] as P2), 0.25), n = o.near ? 18 : 8, m = o.near ? 10 : 6;
  const wd = curve([[0, 0.86], [2, 0.95], [4, 0.92], [5.2, 0.95], [6.4, 1.04], [7.1, 0.78], [8, 0.52]], 0.3), bol = curve([[0, 0.03], [1.5, 0.08], [3.2, 0.1], [4.2, 0.12], [5.6, 0.13], [6.5, 0.08], [7.2, 0.05], [8, o.race ? 0.09 : 0.02]], 0.3);
  const at = (i: number, j: number, off: number): P3 => { const u = (i / n) * 8, v = (j / m) * 2 - 1, e = 0.05, tx = cx(u + e) - cx(u - e), ty = cy(u + e) - cy(u - e), l = Math.hypot(tx, ty), nx = ty / l, ny = -tx / l, up = bol(u) * Math.pow(Math.abs(v), 3.2) + off; return [hip[0] + cx(u) + nx * up, hip[1] + cy(u) + ny * up, hip[2] + v * w * wd(u) * (1 + 0.12 * Math.abs(v) * bol(u))]; };
  b.use(o.pad ?? M.fabric, 0.8); b.grid(n, m, (i, j) => at(i, j, 0), { crease: 60 }); b.use(o.shell ?? M.carbon, 0.7); b.grid(n, m, (i, j) => at(i, j, -0.035), { crease: 60, flip: true });
  b.use(o.shell ?? M.carbon, 0.8); for (const j of [0, m]) b.grid(n, 1, (i, k) => at(i, j, k ? -0.035 : 0), { crease: 60, flip: j === 0 }); for (const i of [0, n]) b.grid(1, m, (k, j) => at(i, j, k ? -0.035 : 0), { flip: i !== 0 });
  if (!o.near) return; const st = o.stripe ?? M.leather; b.use(st, 0.85); // centre panel, slightly proud
  b.grid(18, 4, (i, j) => { const q = at((i / 18) * n * 0.62 + n * 0.12, m * (0.34 + (0.32 * j) / 4), 0.006); return q; }, { crease: 60 });
  if (!o.race && o.headrest) { b.use(M.leather); b.push(new THREE.Matrix4().makeRotationZ(o.tilt).setPosition(hip[0] - 0.09 - s * (h + 0.09), hip[1] + 0.1 + c * (h + 0.09), hip[2])); b.rbox(0.09, 0.17, 0.25, 0.04, 3); b.pop(); }
}
/** Flat strap between points. */
const strap = (b: MB, pts: P3[], w: number, up: P3) => b.tube(pts, w / 2, 6, { smooth: 10, flat: 0.12, up });

export function driver(b: MB, head: MB, ck: CockpitSpec, colors: { suit: number; helmet: number; accent: number }, near: boolean) {
  const n = near ? 16 : 8, e = ck.eye, sh = ck.shoulder, hip = ck.seat, S = mat(colors.suit, 0.85, 0, Pat.Fabric);
  const ring = (c: P3, w: number, t: number, k = 2.4): P3[] => { const o: P3[] = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), q = 2 / k; o.push([c[0] + Math.sign(y) * Math.abs(y) ** q * t, c[1], c[2] + Math.sign(x) * Math.abs(x) ** q * w]); } return o; };
  const ax = hip[0] - 0.02, y0 = hip[1] + 0.1, L = (t: number): P3 => [mix(ax, sh[0], t), mix(y0, sh[1], t), mix(hip[2], e[2], t)];
  b.use(S, 0.8); b.loft([ring(L(0), 0.17, 0.12), ring(L(0.25), 0.165, 0.12), ring(L(0.55), 0.185, 0.125), ring(L(0.8), 0.215, 0.12), ring(L(0.97), 0.2, 0.095), ring([sh[0] + 0.0, sh[1] + 0.05, e[2]], 0.1, 0.07), ring([sh[0] + 0.02, sh[1] + 0.1, e[2]], 0.06, 0.06)], { crease: 70, cap: 'end' });
  // thighs and shins
  for (const s of [-1, 1]) { b.use(S, 0.6); const kx = hip[0] + 0.42, ky = hip[1] + (ck.wheelKind === 'formula' ? 0.2 : 0.22); b.tube([[hip[0] + 0.02, hip[1] + 0.13, hip[2] + s * 0.09], [kx, ky, hip[2] + s * 0.12], [kx + 0.36, ky - 0.2, hip[2] + s * 0.1]], (t: number) => mix(0.082, 0.05, t), near ? 10 : 6, { smooth: near ? 8 : 3 }); }
  // harness
  if (near) { b.use(M.belt); for (const s of [-1, 1]) strap(b, [[sh[0] - 0.1, sh[1] + 0.04, e[2] + s * 0.075], [sh[0] + 0.02, sh[1] + 0.045, e[2] + s * 0.085], [L(0.7)[0] + 0.128, L(0.7)[1], e[2] + s * 0.07], [L(0.3)[0] + 0.13, L(0.3)[1], mix(hip[2], e[2], 0.3) + s * 0.02]], 0.05, [0.9, 0.4, 0]); b.use(M.alu); b.at(L(0.27)[0] + 0.135, L(0.27)[1], hip[2]); b.rbox(0.02, 0.05, 0.05, 0.008); b.pop(); }
  // helmet, HANS
  const h = head, c: P3 = [e[0] - 0.075, e[1] + 0.02, e[2]], P = (a: number, t: number, k = 1): P3 => { const y = Math.cos(t), r = Math.sin(t), cx = Math.cos(a), cz = Math.sin(a), chin = y < 0 ? 1 - 0.1 * y * y : 1; return [c[0] + r * cx * 0.145 * k * (cx > 0 ? 1.04 + 0.1 * sstep(0.1, -0.5, y) : 1), c[1] + y * 0.142 * k * (y < 0 ? 0.95 : 1), c[2] + r * cz * 0.122 * k * chin]; };
  const nu = near ? 26 : 12, nv = near ? 16 : 8; h.use(mat(colors.helmet, 0.15)); h.grid(nv, nu, (i, j) => P((j / nu) * Math.PI * 2, 0.02 + (i / nv) * (Math.PI * 0.86)), { loopJ: true, crease: 80, flip: true });
  h.use(mat(0x111418, 0.06, 0.5)); const vn = near ? 14 : 6; h.grid(near ? 4 : 2, vn, (i, j) => P(mix(-1.15, 1.15, j / vn), mix(1.2, 1.78, i / (near ? 4 : 2)) + 0.05 * Math.abs(j / vn - 0.5), 1.012), { crease: 80, flip: true });
  h.use(mat(colors.accent, 0.2)); h.grid(2, nu, (i, j) => P((j / nu) * Math.PI * 2, 0.72 + i * 0.07, 1.006), { loopJ: true, crease: 80, flip: true });
  h.use(M.black); h.tube([[sh[0] + 0.05, sh[1] + 0.09, e[2] + 0.1], [sh[0] - 0.07, sh[1] + 0.12, e[2] + 0.07], [sh[0] - 0.1, sh[1] + 0.13, e[2]], [sh[0] - 0.07, sh[1] + 0.12, e[2] - 0.07], [sh[0] + 0.05, sh[1] + 0.09, e[2] - 0.1]], 0.02, 8, { smooth: 12 });
}

/** Steering wheel in its own space: rim in the XY plane, +Z faces the driver, turning right is a negative turn about Z. */
export function buildSteering(ck: CockpitSpec, accent: number, near: boolean): MB {
  const b = new MB(), R = ck.wheelR, k = ck.wheelKind, grip = mat(0x18191b, 0.9, 0, Pat.Fabric), seg = near ? 44 : 20;
  if (k === 'round' || k === 'flat') {
    const p: P3[] = []; for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2 + Math.PI / 2; let x = Math.cos(a) * R, y = Math.sin(a) * R; if (k === 'flat' && y < -R * 0.72) y = mix(y, -R * 0.74, 0.85); p.push([x, y, 0]); }
    const rings = p.map((q, i) => { const a = p[(i + 1) % seg], c = p[(i + seg - 1) % seg], t = norm3([a[0] - c[0], a[1] - c[1], 0]), o: P3[] = [], up = Math.atan2(q[1], q[0]), g = 1 + 0.12 * (bell(Math.abs(Math.abs(up) - 1.5708) - 1.2, 0.3)); for (let j = 0; j < 10; j++) { const u = (j / 10) * Math.PI * 2, r = 0.0155 * g; o.push([q[0] + Math.cos(u) * r * t[1], q[1] - Math.cos(u) * r * t[0], q[2] + Math.sin(u) * r * 1.08]); } return o; });
    b.use(k === 'flat' ? grip : M.leather); b.loft([...rings, rings[0]], { crease: 60 });
    b.use(mat(accent, 0.8)); b.loft(rings.slice(0, 2).map(r => r.map(q => [q[0] * 1.002, q[1] * 1.002, q[2] * 1.06] as P3)).concat([rings[seg - 1]].map(r => r.map(q => [q[0] * 1.002, q[1] * 1.002, q[2] * 1.06] as P3))).sort((a, c) => c[0][0] - a[0][0]), { crease: 60, flip: false });
    const arms = k === 'flat' ? [0, Math.PI, -Math.PI / 2 - 0.25, -Math.PI / 2 + 0.25] : [0.12, Math.PI - 0.12, -Math.PI / 2];
    for (const a of arms) { const r1 = k === 'flat' && a < -1 && a > -2.5 ? R * 0.76 : R - 0.008, st: P3[][] = []; for (let i = 0; i <= 5; i++) { const t = i / 5, r = mix(0.04, r1, t), w = mix(0.026, 0.017, Math.sin(t * Math.PI)) * (k === 'flat' && a < -1 && a > -2.5 ? 0.6 : 1), z = mix(-0.03, 0, sstep(0, 1, t)), c = Math.cos(a), s = Math.sin(a), Q = (v: number, y: number): P3 => [c * r - s * v, s * r + c * v, z + y]; st.push([Q(w, -0.005), Q(w, 0.001), Q(w - 0.003, 0.004), Q(-w + 0.003, 0.004), Q(-w, 0.001), Q(-w, -0.005)]); } b.use(k === 'flat' ? M.carbon : mat(0x46494c, 0.3, 0.9, Pat.Brushed)); b.loft(st, { crease: 30 }); }
    b.use(M.plastic); b.lathe([[0.0005, 0.004], [0.035, 0.003], [0.052, -0.006], [0.058, -0.02], [0.05, -0.04]], 28, { crease: 35 }); b.use(mat(accent, 0.4)); b.lathe([[0.0005, 0.0075], [0.013, 0.0065], [0.016, 0.003]], 18, { crease: 30 });
    if (near && k === 'flat') { b.use(M.dark); for (const s of [-1, 1]) { b.at(s * 0.112, 0.012, -0.035, 0, 0, s * 0.12); b.rbox(0.05, 0.085, 0.004, 0.002); b.pop(); } } // paddles
  } else {
    // race wheels: a carbon plate with two grips
    const w = R, h = k === 'formula' ? R * 0.62 : R * 0.72, body: P2[] = new Shape2([[-w * 0.78, h * 0.62], [-w * 0.35, h * (k === 'yoke' ? 0.35 : 0.72)], [w * 0.35, h * (k === 'yoke' ? 0.35 : 0.72)], [w * 0.78, h * 0.62], [w * 0.8, -h * 0.5], [w * 0.4, -h * 0.82], [-w * 0.4, -h * 0.82], [-w * 0.8, -h * 0.5]], 2).pts;
    b.use(M.carbon); b.extrude(body, (x, y, s) => [x, y, s ? 0.012 : -0.014]);
    b.use(grip); for (const s of [-1, 1]) { const p: P3[] = [[s * w * 0.66, h * 0.72, 0], [s * w * 0.9, h * 0.74, 0.002], [s * w * 1.0, h * 0.3, 0.004], [s * w * 1.0, -h * 0.25, 0.004], [s * w * 0.88, -h * 0.72, 0.002], [s * w * 0.6, -h * 0.78, 0]]; b.tube(p, (t: number) => 0.0165 + 0.004 * Math.sin(t * Math.PI), 10, { smooth: near ? 18 : 8 }); }
    if (near) {
      const cols = [0xc8281e, 0xd8a51d, 0x1f7d3f, 0x2a59b8, 0xd8d8d8, 0xc85a14], bt = (x: number, y: number, r: number, c: number) => { b.use(M.black); b.at(x, y, 0.012); b.lathe([[r * 1.35, 0.003], [r * 1.5, 0]], 14); b.use(mat(c, 0.35)); b.lathe([[0.0005, 0.007], [r * 0.8, 0.0065], [r, 0.004], [r, 0]], 14, { crease: 30 }); b.pop(); };
      let i = 0; for (const s of [-1, 1]) for (const [x, y, r] of [[0.62, 0.42, 0.0075], [0.66, 0.12, 0.0075], [0.63, -0.18, 0.0075], [0.5, 0.56, 0.006], [0.5, -0.52, 0.0075]]) bt(s * x * w, y * h, r, cols[i++ % 6]);
      for (const x of [-0.24, 0, 0.24]) { b.use(M.dark); b.at(x * w, -h * 0.56, 0.012); b.lathe([[0.0005, 0.013], [0.0085, 0.013], [0.011, 0.009], [0.0125, 0]], 12, { crease: 25 }); b.use(M.white); b.at(0, 0.006, 0.0135); b.rbox(0.0018, 0.008, 0.001, 0.0004); b.pop(); b.pop(); }
      b.use(M.carbon); for (const s of [-1, 1]) { b.at(s * w * 0.62, h * 0.05, -0.04, 0, 0, s * 0.1); b.rbox(0.07, 0.085, 0.004, 0.002); b.pop(); }
      if (k !== 'yoke') { b.use(M.black); b.at(0, h * 0.24, 0.013); b.rbox(ck.dash.w + 0.012, ck.dash.h + 0.012, 0.006, 0.004); b.pop(); }
    }
    b.use(M.dark); b.at(0, 0, -0.045); b.lathe([[0.03, 0.03], [0.034, 0], [0.034, -0.05]], 16, { crease: 30 }); b.pop();
  }
  b.use(M.black); b.lathe([[0.024, -0.03], [0.024, -0.26]], 12); return b;
}
/** Gloved hands gripping the rim at three and nine o'clock, in steering wheel space. */
export function buildHands(ck: CockpitSpec, color: number, accent: number): MB {
  const b = new MB(), R = ck.wheelR, race = ck.wheelKind !== 'round' && ck.wheelKind !== 'flat', gx = race ? R : R, y0 = race ? 0 : 0.03; const G = mat(color, 0.85, 0, Pat.Fabric), K = mat(accent, 0.7, 0, Pat.Leather);
  for (const s of [-1, 1]) {
    b.push(new THREE.Matrix4().makeTranslation(s * gx, y0, 0)); b.push(new THREE.Matrix4().makeScale(s, 1, 1));
    // palm on the outside of the rim, fingers curl over the front (away from the driver) and back; thumb lies on the face
    for (let f = 0; f < 4; f++) { const y = 0.033 - f * 0.0215, l = [0.92, 1, 0.97, 0.82][f], p: P3[] = []; for (let i = 0; i <= 7; i++) { const a = -0.25 - (i / 7) * 3.9 * l, r = 0.029 - 0.003 * (i / 7); p.push([Math.cos(a) * r * 1.02, y - 0.004 * Math.sin(i / 7 * 3), Math.sin(a) * r]); } b.use(G); b.tube(p, (t: number) => mix(0.0115, 0.0088, t), 8, { smooth: 14, up: [0, 1, 0] }); b.use(K); b.at(0.031, y, -0.006, 0, 0.2, 0); b.rbox(0.012, 0.016, 0.02, 0.005, 2); b.pop(); }
    b.use(G); b.tube([[0.028, -0.002, 0.022], [0.016, 0.022, 0.032], [0.002, 0.044, 0.028], [-0.006, 0.06, 0.021]], (t: number) => mix(0.0145, 0.0095, t), 9, { smooth: 10 });
    const sec = (c: P3, w: number, t: number): P3[] => { const o: P3[] = []; for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; o.push([c[0] + Math.cos(a) * t, c[1] + Math.sin(a) * w, c[2] + Math.cos(a) * t * 0.35]); } return o; };
    b.loft([sec([0.022, 0, -0.012], 0.041, 0.012), sec([0.034, 0, 0.004], 0.046, 0.0175), sec([0.042, -0.004, 0.026], 0.044, 0.02), sec([0.05, -0.012, 0.055], 0.034, 0.022), sec([0.056, -0.02, 0.08], 0.031, 0.025)], { crease: 70, cap: true });
    b.use(K); b.loft([sec([0.054, -0.018, 0.074], 0.036, 0.028), sec([0.058, -0.024, 0.094], 0.038, 0.031), sec([0.062, -0.03, 0.118], 0.041, 0.034)], { crease: 60, cap: true });
    b.pop(); b.pop();
  } return b;
}
/** Wrist position in steering wheel space, for the arms. */
export const wrist = (ck: CockpitSpec, s: number, out: P3): P3 => { out[0] = s * (ck.wheelR + 0.06); out[1] = -0.026; out[2] = 0.1; return out; };
/** One arm segment along +Y from 0 to 1, radii 1 at the start. */
export function buildLimb(color: number): MB { const b = new MB(); b.use(mat(color, 0.88, 0, Pat.Fabric)); b.lathe([[0.0005, -0.0], [0.9, -0.0], [1, -0.1], [1.04, -0.35], [0.95, -0.7], [0.8, -1], [0.0005, -1.0]], 14, { crease: 60 }); return b; }

export function buildInterior(B: B0, o: InteriorSpec) {
  /** Largest x up to `x1` where the car's skin is still above height y at this z. */
  const under = (z: number, y: number, x0: number, x1: number) => { let x = x0; for (let q = x0; q <= x1; q += 0.03) { const t = o.skin.onTop(q, Math.abs(z)); if (!t || t[1] < y) break; x = q; } return x; };
  const { d, ck } = o, near = d.lod === 0, b = near ? B.inner : B.trim; if (d.lod === 2) return;
  const y0 = o.floorY, hw = Math.min(d.W / 2 - 0.13, o.halfW((o.fire + o.bulk) / 2) + 0.03), fl = o.race ? mat(0x26282b, 0.8) : mat(0x141517, 0.95, 0, Pat.Fabric), sd = ck.eye[2] >= 0 ? 1 : -1, H = o.beltY;
  // tub
  b.use(fl, 0.5); b.grid(1, 1, (i, j) => [i ? o.fire : o.bulk, y0, j ? hw : -hw], { flip: true });
  b.use(o.race ? M.plastic : M.fabric, 0.4); const fw = Math.min(hw + 0.05, (o.skin.onSide(o.fire, H * 0.7)?.[2] ?? hw) - 0.05), fy = Math.min(H - 0.02, ...[0, 0.4, 0.7, 0.9, 1].map(t => (o.skin.onTop(o.fire, fw * t)?.[1] ?? H) - 0.03)); b.grid(1, 1, (i, j) => [o.fire, i ? fy : y0, j ? fw : -fw], { flip: true }); b.use(o.race ? M.plastic : M.fabric, 0.45); b.grid(1, 1, (i, j) => [o.bulk, i ? H - 0.02 : y0, j ? hw + 0.06 : -hw - 0.06]);
  if (!near) { // through the windows from afar: seat, dash and driver are enough
    b.use(M.plastic, 0.6); { const xb = ck.wheel[0] + 0.14, yd = o.dashY - 0.04, w = Math.min(hw, o.halfAt(xb, H) - 0.05); b.grid(2, 4, (i, j) => { const z = (j / 2 - 1) * w; return [[o.open ? o.dashFront - 0.1 : under(z, yd + 0.02, xb, o.dashFront - 0.04), xb, xb + 0.04][i], [yd, yd, y0 + 0.3][i], z]; }); } seat(b, ck.seat, { tilt: ck.seatTilt, race: true, near: false });
    b.push(new THREE.Matrix4()); driver(b, b, ck, { suit: 0x2a2f38, helmet: 0xe8e8e8, accent: d.accent }, false); b.pop(); return;
  }
  // tunnel
  b.use(o.race ? M.carbon : M.plastic, 0.6); { const tw = 0.11, th = 0.2; const P: P2[] = [[-tw - 0.02, 0], [-tw, th - 0.03], [-tw + 0.03, th], [tw - 0.03, th], [tw, th - 0.03], [tw + 0.02, 0]]; b.loft([o.bulk + 0.02, ck.seat[0] + 0.2, o.fire].map((x, i) => P.map(([z, y]) => [x, y0 + y * (i === 2 ? 1.25 : 1), z] as P3)), { open: true, crease: 35, flip: false }); }
  // dashboard: a profile swept across the car, following the windscreen base
  const wx = ck.wheel[0], br: P2[] = [[0, 0], [0.3, 0.008], [0.72, 0.004], [0.93, -0.012], [1, -0.045], [0.965, -0.085], [0.82, -0.12], [0.78, -0.2], [0.6, -0.34]], back = wx + (o.race ? 0.2 : 0.13), nz = 26, topY = Math.min(o.dashY - (o.open ? 0.05 : 0.025), ck.eye[1] - 0.17), dw = (x: number) => Math.min(o.halfW(x) - 0.0, d.W / 2 - 0.12);
  const hoodAt = (z: number) => sstep(0.2, 0.12, Math.abs(z - ck.eye[2])), rings: P3[][] = []; const endW = Math.min(dw(back), o.halfAt(back + 0.05, Math.max(topY, o.beltY)) - 0.03) - (o.open ? 0.09 : 0);
  for (let i = 0; i <= nz; i++) { const z = mix(-endW, endW, i / nz), x0 = o.open ? Math.max(back + 0.04, o.dashFront - o.wsP * z * z - 0.06) : under(z, topY + 0.03, back + 0.04, o.dashFront - o.wsP * z * z - 0.04), hood = o.race ? 0 : hoodAt(z), x1 = back + 0.05 * (z / endW) ** 2 - 0.015 * hood, lift = 0.028 * hood; rings.push(br.map(([t, y], k) => [mix(x0, x1, t), topY + y + (k > 1 && k < 5 ? lift : 0) - 0.02 * (z / endW) ** 4, z] as P3)); }
  b.use(o.race ? mat(0x26282a, 0.96, 0, Pat.Fabric) : mat(0x2b2d30, 0.85, 0, Pat.Leather), 0.9); b.loft(rings, { open: true, crease: 38, flip: false });
  const face = (z: number, dy: number, dx = 0): P3 => [back + 0.05 * (z / endW) ** 2 + 0.02 + dx, topY + dy, z];
  if (o.race) { // centre panel with switches
    const cz = sd > 0 ? 0.02 : -0.02; b.use(M.carbon); b.push(new THREE.Matrix4().makeRotationZ(-0.25).setPosition(back + 0.02, topY - 0.21, cz)); b.rbox(0.03, 0.24, 0.24, 0.008); for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) { b.use(i === 0 ? M.black : [mat(0xb52a1e, 0.4), M.white, mat(0x2759b5, 0.4), M.grey, mat(0xd0a020, 0.4)][(i + j) % 5]); b.at(-0.018, 0.085 - i * 0.052, -0.088 + j * 0.044); if (i === 0) b.tube([[0.006, 0, 0], [-0.02, 0.008, 0]], 0.0045, 6); else b.rbox(0.012, 0.022, 0.022, 0.004); b.pop(); } b.pop();
  } else if (o.classic) { // round dials and a bright strip
    b.use(mat(0x6a4526, 0.35)); b.loft(rings.slice(1, nz).map(r => { const q = r[6]; return [[q[0] + 0.002, q[1] + 0.02, q[2]], [q[0] - 0.004, q[1] - 0.012, q[2]], [q[0] - 0.012, q[1] - 0.045, q[2]]] as P3[]; }), { open: true });
    for (const [i, z] of [-0.09, 0.0, 0.09].entries()) { b.push(new THREE.Matrix4().makeTranslation(...face(z, -0.105, -0.012))); b.push(new THREE.Matrix4().makeRotationY(-Math.PI / 2)); b.use(M.chrome); b.lathe([[0.03, 0.004], [0.033, 0.01], [0.037, 0.008], [0.038, -0.02]], 24, { crease: 40 }); b.use(M.soot); b.lathe([[0.0005, 0.002], [0.031, 0.002]], 20); b.use(M.white); for (let k = 0; k < 7; k++) { b.push(new THREE.Matrix4().makeRotationZ(-0.7 + k * 0.76)); b.at(0.025, 0, 0.0025); b.rbox(0.006, 0.0014, 0.0006, 0.0002); b.pop(); b.pop(); } b.use(mat(0xd8602a, 0.5)); b.push(new THREE.Matrix4().makeRotationZ(0.6 + i * 0.7)); b.at(0.01, 0, 0.003); b.rbox(0.028, 0.0016, 0.0008, 0.0003); b.pop(); b.pop(); b.pop(); b.pop(); }
  } else { // screen, vents, console
    b.use(M.gloss); b.push(new THREE.Matrix4().makeRotationZ(-0.12).setPosition(...face(0, -0.045, -0.035))); b.rbox(0.014, 0.135, 0.27, 0.006, 2); b.use(mat(0x06080a, 0.12, 0, 11)); b.at(-0.0078, 0, 0); b.rbox(0.0015, 0.115, 0.25, 0.0005); b.pop(); b.pop();
    for (const z of [-endW + 0.13, endW - 0.13, -0.2, 0.2]) { b.push(new THREE.Matrix4().makeTranslation(...face(z, -0.066, -0.034))); b.push(new THREE.Matrix4().makeRotationY(-Math.PI / 2)); b.use(M.dark); b.lathe([[0.022, 0.002], [0.025, 0.007], [0.029, 0.005], [0.031, -0.03]], 22, { crease: 40 }); b.use(M.soot); b.lathe([[0.0005, -0.006], [0.024, -0.006]], 18); b.use(M.plastic); for (let k = -1; k <= 1; k++) { b.at(0, k * 0.011, 0); b.rbox(0.042, 0.0025, 0.01, 0.001); b.pop(); } b.pop(); b.pop(); }
    b.use(mat(d.accent, 0.5)); b.loft(rings.slice(1, nz).map(r => { const q = r[6]; return [[q[0] - 0.004, q[1] + 0.016, q[2]], [q[0] - 0.007, q[1] + 0.012, q[2]], [q[0] - 0.004, q[1] + 0.008, q[2]]] as P3[]; }), { open: true });
  }
  // binnacle for a display that is not on the wheel
  if (!ck.dash.onWheel) { const q = ck.dash; b.use(M.black); b.push(new THREE.Matrix4().makeRotationZ(-q.tilt).setPosition(q.p[0] + 0.012, q.p[1], q.p[2])); b.rbox(0.02, q.h + 0.022, q.w + 0.024, 0.008, 2); b.pop(); if (o.race) { b.use(M.carbon); b.tube([[q.p[0] + 0.02, q.p[1] - 0.03, q.p[2]], [q.p[0] + 0.12, topY - 0.05, q.p[2]]], 0.018, 8); } }
  // seats: the shell ends at the back of the head
  const sh0 = (ck.eye[1] - 0.17 - ck.seat[1]) / Math.cos(ck.seatTilt) + (o.race ? 0.04 : -0.05);
  const pad = o.race ? M.fabric : M.leather, sh = o.race ? M.carbon : M.plastic; seat(b, ck.seat, { tilt: ck.seatTilt, race: o.race, near, h: sh0, shell: sh, pad, headrest: true, stripe: o.race ? mat(d.accent, 0.9, 0, Pat.Fabric) : M.fabric });
  if (!o.race) seat(b, [ck.seat[0], ck.seat[1], -ck.seat[2]], { tilt: ck.seatTilt, race: false, near, h: sh0, shell: sh, pad, headrest: true, stripe: M.fabric });
  if (o.rearSeats) { b.use(M.leather, 0.6); const rx = ck.seat[0] - 0.8, rh = Math.min(0.6, (o.roof(rx - 0.3) - 0.2 - ck.seat[1]) / 0.9); if (rh > 0.3) for (const z of [-0.33, 0.33]) seat(b, [rx, ck.seat[1] + 0.03, z], { tilt: 0.42, race: false, near: false, shell: M.plastic, pad: M.leather, w: 0.56, h: rh }); }
  // pedals, lever, extinguisher
  b.use(M.alu); for (const [z, w, h] of [[-0.11, 0.05, 0.07], [0.0, 0.06, 0.07], [0.1, 0.045, 0.13]]) { b.at(Math.min(o.fire - 0.14, wx + 0.42), y0 + 0.17, ck.wheel[2] + z, 0, 0, 0.5); b.rbox(0.008, h, w, 0.003); b.pop(); }
  if (o.race) { b.use(mat(0xb01c18, 0.35)); b.push(new THREE.Matrix4().makeTranslation(ck.seat[0] + 0.3, y0 + 0.09, -ck.seat[2] * 1.05)); b.lathe([[0.0005, 0.19], [0.05, 0.17], [0.062, 0.13], [0.062, -0.13], [0.05, -0.16], [0.0005, -0.17]], 18, { crease: 50 }); b.pop(); b.use(M.dark); b.tube([[ck.seat[0] + 0.42, y0 + 0.16, 0.0], [ck.seat[0] + 0.4, y0 + 0.4, sd * 0.05]], 0.011, 8); b.use(M.alu); b.at(ck.seat[0] + 0.4, y0 + 0.43, sd * 0.05); b.lathe([[0.0005, 0.03], [0.02, 0.02], [0.024, -0.01], [0.012, -0.04]], 14, { crease: 60 }); b.pop(); }
  else { b.use(M.leather); b.at(ck.seat[0] + 0.42, y0 + 0.27, 0); b.push(new THREE.Matrix4().makeRotationX(-Math.PI / 2)); b.lathe([[0.008, 0.02], [0.05, -0.03], [0.055, -0.05]], 14, { crease: 60 }); b.use(M.alu); b.lathe([[0.0005, 0.12], [0.017, 0.112], [0.023, 0.09], [0.014, 0.065], [0.0065, 0.05], [0.0065, 0.0]], 16, { crease: 60 }); b.pop(); b.pop(); b.use(M.leather); b.tube([[ck.seat[0] + 0.02, y0 + 0.23, sd * 0.03], [ck.seat[0] + 0.24, y0 + 0.3, sd * 0.03]], 0.015, 10); }
  // roll cage
  if (o.cage) {
    const C = o.cage > 1 ? M.cage : M.black, T = b, r = 0.0195, hx = ck.seat[0] - 0.24, top = (x: number) => o.roof(x) - 0.035, wy = (x: number, y: number) => o.halfAt(x, Math.max(y, o.beltY - 0.1)) - 0.088, tube = (p: P3[], s = 0) => T.tube(p, r, 9, { smooth: s }); T.use(C, 0.85);
    const hoop: P3[] = [[hx, y0, wy(hx, H)], [hx, H, wy(hx, H)], [hx, top(hx) - 0.12, wy(hx, top(hx) - 0.12)], [hx, top(hx) - 0.02, wy(hx, top(hx)) - 0.07]]; tube([...hoop, ...hoop.map(([x, y, z]) => [x, y, -z] as P3).reverse()], 40);
    if (!o.open) for (const s of [-1, 1]) {
      const xh = o.ws(o.header) - 0.09, a: P3[] = [[o.dashFront - 0.22, y0, s * (hw - 0.02)], [o.dashFront - 0.24, o.dashY - 0.02, s * (wy(o.dashFront - 0.24, o.dashY) - 0.0)], [xh + 0.05, top(xh) - 0.055, s * (wy(xh, top(xh) - 0.05) - 0.012)], [xh - 0.12, top(xh - 0.12) - 0.015, s * (wy(xh, top(xh)) - 0.03)], [hx, top(hx) - 0.03, s * (wy(hx, top(hx)) - 0.05)]]; tube(a, 30);
      tube([[hx, H - 0.05, s * wy(hx, H)], [mix(hx, o.dashFront, 0.5), y0 + 0.36, s * (hw + 0.01)], [o.dashFront - 0.22, y0 + 0.12, s * (hw - 0.02)]], 0); tube([[hx, y0 + 0.12, s * hw], [mix(hx, o.dashFront, 0.5), y0 + 0.36, s * (hw + 0.01)], [o.dashFront - 0.22, H - 0.16, s * (hw - 0.02)]], 0);
      tube([[hx, top(hx) - 0.05, s * (wy(hx, top(hx)) - 0.06)], [Math.max(o.bulk + 0.04, hx - 0.75), H - 0.06, s * (wy(hx, H) - 0.12)]]);
    }
    tube([[hx, H - 0.12, wy(hx, H)], [hx, H - 0.12, -wy(hx, H)]]); tube([[hx, top(hx) - 0.05, sd * (wy(hx, top(hx)) - 0.06)], [hx, H - 0.12, -sd * wy(hx, H)]]);
  }
  // interior mirror
  if (o.mirror) { const m = o.mirror, w = o.race ? 0.21 : 0.185, h = o.race ? 0.06 : 0.054; b.use(M.black); b.push(new THREE.Matrix4().makeRotationY(-sd * 0.2).setPosition(m[0], m[1], m[2])); b.rbox(0.022, h + 0.014, w + 0.014, 0.01, 2); b.use(M.black); b.tube([[0.01, 0.02, 0], [0.004, 0.065, 0]], 0.007, 6); const g = B.mirror; g.push(new THREE.Matrix4().makeRotationY(-sd * 0.2).setPosition(m[0] - 0.0118, m[1], m[2])); const v = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => g.vert(0, (c * h) / 2, (a * w) / 2, -1, 0, 0, 0.5 - a * 0.5, 0.5 + c * 0.5)); g.tri(v[0], v[1], v[2]); g.tri(v[0], v[2], v[3]); g.pop(); b.pop(); }
  driver(b, B.head, ck, { suit: 0x23272f, helmet: 0xe9e9e6, accent: d.accent }, near);
}
void cl;
