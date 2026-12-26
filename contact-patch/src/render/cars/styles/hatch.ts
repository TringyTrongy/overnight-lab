// Hot hatch: upright tail, short bonnet, wheels at the corners.
import { Em, M, Shape2, add, bell, curve, ridge, mat, mix, smax, smin, sstep, tint, type P2, type P3 } from '../geom';
import { wheelSpec, type Built, type Dim } from '../common';
import { BodyKit, Proj, type Design } from '../closed';

export function hatch(d: Dim): Built {
  const { X, H, W, xN, xF, xR, xT } = d, hw = W / 2, h = H / 1.42, cv = (p: P2[], b = 0.07) => curve(p.map(([s, y]) => [X(s), y] as P2), b), fw = (p: P2[], b = 0.1) => cv(p.map(([s, y]) => [s, y * hw]), b);
  const vLamp = d.pick([0, 1, 2], 'lamp'), vTail = d.pick([0, 1], 'tail'), vGrille = d.pick([0, 1], 'grille');
  const belt = cv([[0.8, 0.93 * h], [1.3, 0.955 * h], [2, 0.99 * h], [2.6, 1.035 * h], [3, 1.06 * h]]);
  const crease = cv([[0, 0.7 * h], [1, 0.76 * h], [2, 0.83 * h], [3, 0.87 * h]]);
  const wsB = X(1.13), wsT = X(1.43);
  const endW = (x: number) => sstep(xT + 0.05, xT + 0.4, x) * sstep(xN - 0.05, xN - 0.45, x); // body lines fade out at the ends
  const g: Design = {
    plan: fw([[0, 0.9], [0.5, 0.955], [1, 0.985], [1.5, 0.97], [2, 0.995], [2.5, 0.975], [3, 0.92]]), wy: cv([[0, 0.55], [1, 0.6], [2, 0.62], [3, 0.62]]), up: () => 0.34, lo: () => 0.42,
    side: (x, y) => { const c = y - crease(x), mid = sstep(xF - 0.1, xF - 0.5, x) * sstep(xR + 0.15, xR + 0.55, x); return endW(x) * 0.013 * ridge(c, 0.085) * (0.35 + 0.65 * mid) - 0.02 * mid * bell(y - 0.5 * h, 0.13) + 0.016 * sstep(0.34, 0.24, y) * mid; },
    deck: cv([[0, 0.7 * h], [0.25, 0.78 * h], [0.6, 0.865 * h], [1, 0.95 * h], [1.2, 0.985 * h], [2, 1.0 * h], [3, 0.99 * h]]), crown: () => 0.13, fendZ: () => hw * 0.78, fendW: 0.17, fendH: cv([[0, 0.0], [0.6, 0.028], [1, 0.034], [1.4, 0.01], [2, 0], [3, 0]]), top: (x, z) => -0.012 * bell(z - 0.4, 0.07) * sstep(X(0.1), X(0.5), x),
    nose: curve([[0.1, -0.1], [0.2, -0.02], [0.36, 0], [0.5, -0.012], [0.62 * h, -0.045], [0.78 * h, -0.2], [1, -0.5]], 0.03), noseA: 0.34, noseP: 2.7,
    tail: curve([[0.1, 0.13], [0.22, 0.03], [0.34, 0.002], [0.44, -0.004], [0.535 * h, 0.004], [0.565 * h, 0.016], [0.59 * h, 0.044], [0.64 * h, 0.052], [0.8 * h, 0.054], [0.92 * h, 0.07], [1.02, 0.1], [1.3, 0.2]], 0.011), tailA: 0.2, tailP: 3.2,
    bottom: cv([[0, 0.17], [0.6, 0.155], [1, 0.15], [2, 0.16], [2.6, 0.2], [3, 0.26]]), kTop: cv([[0, 0.16], [1, 0.18], [1.4, 0.09], [2, 0.09], [3, 0.12]]), kN: 0.13, kT: 0.13, kB: 0.05,
    lip: 0.014, lipW: 0.05, gap: 0.045,
    cabin: {
      ws: curve([[0.6 * h, wsB + 0.75], [0.96 * h, wsB], [1.16 * h, mix(wsB, wsT, 0.46)], [1.36 * h, wsT], [1.5 * h, wsT - 0.35]], 0.05), wsP: 0.36,
      roof: cv([[1.1, 1.28 * h], [1.43, 1.378 * h], [1.75, 1.42 * h], [2.2, 1.412 * h], [2.55, 1.375 * h], [2.85, 1.325 * h], [3, 1.3 * h]]), roofCrown: 0.1,
      zb: fw([[0.8, 0.8], [1.2, 0.875], [1.7, 0.895], [2.2, 0.89], [2.7, 0.845], [3, 0.8]]), yb: 0.95 * h, tum: 0.4, curv: 0.12,
      rear: curve([[0.6 * h, xT + 0.02], [0.96 * h, xT + 0.085], [1.12 * h, xT + 0.17], [1.32 * h, xT + 0.33], [1.45 * h, xT + 0.46]], 0.04), rearP: 0.2, kA: 0.11, kR: 0.17, kRear: 0.13, kJ: cv([[0.8, 0.06], [1.4, 0.1], [1.8, 0.11], [2.4, 0.14], [3, 0.16]]),
    },
  };
  const k = new BodyKit(d, g), { skin, o } = k, near = k.near;
  // ── outlines
  const ws = k.windscreen(0.985 * h, 1.352 * h, 0.075), xb = X(1.8);
  const side = k.sideGlass(x => belt(x) + 0.018, 0.075, y => g.cabin.ws(y) - 0.21, y => X(2.72) - 0.55 * (y - 0.98 * h) - 0.12 * sstep(1.02 * h, 0.99 * h, y), 0.08);
  const rear = (p: P3) => { const y = p[1], C = g.cabin; if (p[0] > xR) return 0.3; return smax(smax(1.005 * h - y, y - 1.262 * h, 0.03), Math.max(p[2] - (hw * 0.79 - 0.34 * (y - 0.95 * h)), p[0] - (C.rear!(y) + 0.2 * p[2] * p[2] + 0.14)), 0.08); };
  const pf = new Proj(xN, 1, 0.62), pr = new Proj(xT, -1, 0.6), u0 = hw * 0.545, u1 = hw * 1.06;
  const lamp = new Shape2(vLamp === 0 ? [[u0, 0.63 * h], [u0 + 0.05, 0.705 * h], [u1 - 0.12, 0.765 * h], [u1 + 0.05, 0.775 * h], [u1, 0.7 * h], [u1 - 0.14, 0.645 * h], [u0 + 0.12, 0.612 * h]] : vLamp === 1 ? [[u0 + 0.02, 0.6 * h], [u0 + 0.02, 0.7 * h], [u0 + 0.16, 0.745 * h], [u1 - 0.08, 0.76 * h], [u1 - 0.06, 0.69 * h], [u1 - 0.13, 0.6 * h], [u0 + 0.14, 0.57 * h]] : [[u0 - 0.03, 0.665 * h], [u0, 0.71 * h], [u1 - 0.05, 0.775 * h], [u1 + 0.1, 0.78 * h], [u1 + 0.02, 0.735 * h], [u1 - 0.1, 0.675 * h], [u0 + 0.12, 0.645 * h]], 2);
  const tl = new Shape2(vTail === 0 ? [[u0 + 0.02, 0.83 * h], [u0 + 0.02, 0.935 * h], [u1 - 0.12, 0.95 * h], [u1 + 0.06, 0.97 * h], [u1 + 0.05, 0.86 * h], [u1 - 0.04, 0.77 * h], [u1 - 0.14, 0.79 * h]] : [[u0 - 0.08, 0.855 * h], [u0 - 0.06, 0.94 * h], [u1 + 0.02, 0.965 * h], [u1 + 0.1, 0.9 * h], [u1 - 0.02, 0.84 * h]], 2);
  const g1w = hw * (vLamp === 2 ? 0.46 : 0.5), slim = new Shape2([[-g1w, 0.64 * h], [-g1w - 0.02, 0.69 * h], [g1w + 0.02, 0.69 * h], [g1w, 0.64 * h], [g1w - 0.1, 0.615 * h], [-g1w + 0.1, 0.615 * h]], 2);
  const low = new Shape2(vGrille ? [[-hw * 0.6, 0.22], [-hw * 0.5, 0.45 * h], [hw * 0.5, 0.45 * h], [hw * 0.6, 0.22]] : [[-hw * 0.5, 0.22], [-hw * 0.62, 0.42 * h], [-hw * 0.4, 0.475 * h], [hw * 0.4, 0.475 * h], [hw * 0.62, 0.42 * h], [hw * 0.5, 0.22]], 2);
  const duct = new Shape2([[hw * 0.74, 0.27], [hw * 0.72, 0.49 * h], [hw * 0.83, 0.53 * h], [hw * 0.92, 0.5 * h], [hw * 0.93, 0.33], [hw * 0.87, 0.25]], 2, 0.028), rlow = new Shape2([[-hw * 0.8, 0.22], [-hw * 0.76, 0.37], [-hw * 0.56, 0.43], [hw * 0.56, 0.43], [hw * 0.76, 0.37], [hw * 0.8, 0.22], [hw * 0.5, 0.14], [-hw * 0.5, 0.14]], 2), refl = new Shape2([[hw * 0.74, 0.455], [hw * 0.74, 0.48], [hw * 0.93, 0.5], [hw * 0.93, 0.47]], 1);
  const recess = new Shape2([[-0.33, 0.655 * h], [-0.295, 0.79 * h], [0.295, 0.79 * h], [0.33, 0.655 * h]], 2, 0.03), band = new Shape2([[-hw * 0.76, 0.845 * h], [-hw * 0.76, 0.925 * h], [hw * 0.76, 0.925 * h], [hw * 0.76, 0.845 * h]], 0);
  const front = (s: Shape2) => (p: P3) => (p[0] < xF ? 0.3 : s.sd(p[2], p[1])), back = (s: Shape2) => (p: P3) => (p[0] > xR ? 0.3 : s.sd(p[2], p[1])), fL = pf.region(lamp, 0.62), fT = pr.region(tl, 0.5);
  k.prepare([ws, side, rear, fL, fT, front(slim), front(low), front(duct), back(rlow), back(refl), back(recess), back(band)]);
  k.crease(p => p[1] - crease(p[0])); k.arches(); k.floor();
  k.glaze(ws, { hex: 0x0c1412, alpha: 0.3, frit: 0.03 }); k.glaze(side, { alpha: 0.42, strip: p => Math.abs(p[0] - xb) - 0.045 }); k.glaze(rear, { alpha: 0.5, frit: 0.035 });
  // ── lamps
  k.pocket(fL, { by: [-0.11, 0, -0.035], floor: M.bucket, wall: M.plastic, cover: { hex: 0xdfe8ee, alpha: 0.05 } }); k.pocket(fT, { by: [0.045, 0, -0.01], floor: tint(M.gloss, 0x2a0506), wall: M.black, cover: { hex: 0x86090b, alpha: 0.5 } }); k.pocket(back(band), { by: [0.006, 0, 0], floor: M.gloss, wall: M.black }); k.pocket(back(recess), { by: [0.024, 0, 0], floor: M.white, painted: true, ao: 0.8 });
  if (d.lod < 2) {
    const at = (p: Proj, u: number, y: number, dp: number): P3 => { const q = p.cast(skin, u, y) ?? [xN, y, u]; return add(q, p.dir, -dp); }, ly = vLamp === 1 ? 0.665 * h : 0.69 * h;
    for (const [u, r] of [[u0 + 0.12, 0.036], [u0 + 0.225, 0.036]] as const) { const p = at(pf, u, ly + (u - u0 - 0.12) * 0.22, 0.05); k.projector(p, [1, 0, 0.1], r * (vLamp === 2 ? 0.8 : 1), Em.Head); if (u < u0 + 0.2) { k.lamp(add(p, pf.dir, 0.06), [1, 0.02, 0.12], Em.Head, 0.42, 6); o.headlights.push([p[0], p[1], p[2]], [p[0], p[1], -p[2]]); } }
    const dr: P2[] = vLamp === 0 ? [[u0 + 0.06, 0.64 * h], [u1 - 0.16, 0.668 * h], [u1 - 0.03, 0.72 * h], [u1 + 0.0, 0.752 * h]] : vLamp === 1 ? [[u0 + 0.05, 0.69 * h], [u0 + 0.05, 0.605 * h], [u0 + 0.14, 0.59 * h], [u1 - 0.16, 0.615 * h]] : [[u0 + 0.0, 0.68 * h], [u0 + 0.12, 0.665 * h], [u1 - 0.06, 0.71 * h], [u1 + 0.05, 0.76 * h]]; k.strip(pf, dr, 0.014, M.lampDrl);
    const tr: P2[] = vTail === 0 ? [[u0 + 0.045, 0.85 * h], [u0 + 0.045, 0.92 * h], [u1 - 0.1, 0.935 * h], [u1 + 0.03, 0.945 * h], [u1 + 0.02, 0.87 * h], [u1 - 0.05, 0.8 * h]] : [[u0 - 0.04, 0.925 * h], [u1 + 0.02, 0.945 * h], [u1 + 0.05, 0.905 * h], [u1 - 0.03, 0.86 * h]]; k.strip(pr, tr, 0.016, M.lampTail, 0.012);
    k.projector(at(pr, u0 + 0.13, 0.885 * h, 0.03), [-1, 0, 0.1], 0.026, Em.Reverse); k.projector(at(pr, u0 + 0.23, 0.885 * h, 0.03), [-1, 0, 0.1], 0.034, Em.Brake); const q = at(pr, u0 + 0.17, 0.885 * h, 0); k.lamp(q, [-1, 0, 0.12], Em.Brake, 0.3, 2.5); k.lamp(q, [-1, 0, 0.12], Em.Tail, 0.3, 2.5);
  }
  // ── openings
  k.pocket(front(slim), { by: [-0.035, 0, 0], floor: M.mesh, wall: M.gloss }); k.pocket(front(low), { by: [-0.06, 0, 0], floor: M.mesh, wall: M.black }); k.pocket(front(duct), { by: [-0.07, 0, -0.03], floor: M.soot, wall: M.gloss }); k.pocket(back(rlow), { by: [0.03, 0, 0], floor: M.plastic, wall: M.black }); k.pocket(back(refl), { by: [0.012, 0, 0], floor: tint(M.lampTail, 0x7a0808), wall: M.black });
  k.slats(low, [0.29, 0.36], M.gloss, 0.02); k.slats(slim, [0.655 * h], M.gloss, 0.01, 1, 0.01, 0.02);
  // ── seams
  const bT = belt(X(1.4)), xd0 = X(1.27), sill = 0.235;
  k.seam('side', [[xd0 + 0.13, belt(xd0) - 0.03], [xd0 + 0.02, 0.74 * h], [xd0, 0.5], [xd0 + 0.01, sill], [xb - 0.06, sill], [xb - 0.05, 0.6], [xb - 0.0, belt(xb) - 0.02]]); void bT;
  k.seam('side', [[xb - 0.0, belt(xb) - 0.0], [xb - 0.055, 0.6], [xb - 0.06, sill], [X(1.98) + 0.32, sill + 0.01], [xR + d.Rr + 0.08, 0.5], [xR + d.Rr + 0.03, 0.72 * h], [xR + 0.22, belt(xR) - 0.02]]);
  k.seam('top', [[X(0.34), hw * 0.7], [X(0.5), hw * 0.74], [xF, hw * 0.795], [wsB + 0.14, hw * 0.8]]); k.seam('top', [[X(0.17), 0], [X(0.19), hw * 0.4], [X(0.25), hw * 0.62]]);
  k.seam('side', [[xN - 0.34, 0.7 * h], [xF + d.Rf + 0.08, 0.66 * h], [xF + d.Rf + 0.03, 0.55]]); k.seam('side', [[xT + 0.34, 0.76 * h], [xR - d.Rr - 0.05, 0.68 * h], [xR - d.Rr - 0.02, 0.55]]);
  k.seam('rear', [[0, 0.6 * h], [hw * 0.5, 0.6 * h], [hw * 0.62, 0.625 * h], [hw * 0.655, 0.8 * h]]); k.seam('rear', [[hw * 0.655, 0.93 * h], [hw * 0.69, 1.0 * h]]);
  k.handle(xb + 0.14, crease(xb) + 0.045); k.handle(xR + 0.52, crease(xR + 0.5) + 0.045, 0.15);
  // ── parts
  const mq = skin.onSide(wsB - 0.42, belt(wsB - 0.42) - 0.01) ?? [0, 1, hw]; k.doorMirror([mq[0], mq[1] + 0.01, mq[2] - 0.03], { w: 0.17, h: 0.125, out: 0.135, up: 0.065 });
  k.splitter({ y: 0.15, out: 0.03, back: xF + d.Rf + 0.1, t: 0.014, m: M.plastic }); k.diffuser({ x0: xR - d.Rr - 0.02, x1: xT + 0.07, y0: 0.17, y1: 0.285, w: hw * 1.1, n: 6 });
  const ey = 0.3; for (const s of [1, -1]) k.exhaust([xT + 0.0, ey, s * hw * 0.52], 0.045, 0.14, 0.9);
  k.plate(-1, 0.722 * h, -0.016);
  { // roof spoiler: a blade carried on from the roof, a dark gap below it and cheeks down the edges of the glass
    const b = o.paint, y = g.cabin.roof(xT + 0.42) - 0.002, xs = xT + 0.42, half = hw * 0.67, n = near ? 18 : 6, R: P3[][] = [], U: P3[][] = [], place = (t: number, a: number, c: number): P3 => { const z = t * half, e = Math.abs(t) ** 7; return [xs + a * (1 - 0.18 * t * t) + 0.05 * t * t, y + c * (1 - 0.45 * e) - 0.1 * z * z - 0.034 * e - 0.05 * Math.max(0, -a - 0.02), z]; };
    const sec: P2[] = [[0.03, 0.002], [-0.03, 0.013], [-0.16, 0.024], [-0.285, 0.026], [-0.297, 0.021], [-0.292, 0.01], [-0.16, -0.006], [0.0, -0.02]]; for (let i = 0; i <= n; i++) { const t = (i / n) * 2 - 1; R.push(sec.map(([a, c]) => place(t, a, c))); U.push(([[0.0, -0.014], [-0.2, -0.008], [-0.21, -0.02], [-0.1, -0.045], [0, -0.05]] as P2[]).map(([a, c]) => place(t * 0.97, a, c))); }
    b.use(M.white); b.loft(R, { cap: true, crease: 38 }); o.trim.use(M.gloss, 0.5); o.trim.loft(U, { cap: true, crease: 38 }); const C = g.cabin.rear!, yb = 1.06 * h, e0 = place(0.985, 0.0, -0.01), e1 = place(0.985, -0.27, 0.004); if (d.lod < 2) o.trim.use(M.gloss, 0.8).both(() => o.trim.extrude(new Shape2([[e0[0], e0[1], 1], [e1[0], e1[1], 1], [e1[0] + 0.02, e1[1] - 0.05, 0], [C(yb) + 0.075, yb, 0.3], [C(yb) + 0.13, yb + 0.02, 1]], 2).pts, (x, yy, s) => { const lean = 0.34 * (e0[1] - yy); return [x + 0.02, yy, e0[2] + lean + (s ? 0.006 : -0.008)]; }));
    if (near) { o.trim.use(M.lampBrake); o.trim.at(...place(0, -0.296, 0.018)); o.trim.rbox(0.008, 0.009, 0.34, 0.003); o.trim.pop(); }
  }
  k.wipers(true, 1);
  const ez = 0.355, eye: P3 = [wsT - 0.34, 1.375 * h - 0.2, ez], race = false, wh: P3 = [eye[0] + 0.49, eye[1] - 0.295, ez];
  const rim = d.pick(['twin5', 'wye', 'ten', 'blade5'] as const, 'rim'), col = d.pick([0xb9bcbf, 0x2b2d30, 0x55585c, 0xe6e4dc], 'rimc'), wo = { rim: 0.2286, slick: false, color: col, caliper: d.accent };
  return k.finish({ eye, wheel: wh, wheelTilt: 0.4, wheelR: 0.182, wheelKind: 'flat', dash: { p: [wh[0] + 0.1, wh[1] + 0.082, ez], tilt: 0.3, w: 0.24, h: 0.1, onWheel: false }, shoulder: [eye[0] - 0.16, eye[1] - 0.25, ez], seat: [eye[0] - 0.04, eye[1] - 0.83, ez], seatTilt: 0.36 },
    { race, fire: wsB + 0.12, bulk: xT + 0.28, beltY: 0.97 * h, rearSeats: true, wheelF: wheelSpec(d, true, rim, wo), wheelR: wheelSpec(d, false, rim, wo), liveryAt: { doorX: (xd0 + xb) / 2 - 0.02, doorY: 0.575 * h, hoodX: X(0.72), hoodW: hw * 1.1, roofX: X(1.95), sideY: 0.7 * h } });
}
void smin; void mat; void Em;
