// Front-engined coupe: long bonnet, cabin set back, roof running into a ducktail. With `race` it becomes the GT car.
import { Em, M, Shape2, add, bell, curve, ridge, mat, mix, sstep, tint, type P2, type P3 } from '../geom';
import { wheelSpec, type Built, type Dim } from '../common';
import { BodyKit, Proj, type Design } from '../closed';

export function coupe(d: Dim, race = false): Built {
  const { X, H, W, xN, xF, xR, xT } = d, hw = W / 2, Hb = race ? H - 0.0 : H, h = Hb / 1.36, cv = (p: P2[], b = 0.07) => curve(p.map(([s, y]) => [X(s), y] as P2), b), fw = (p: P2[], b = 0.1) => cv(p.map(([s, y]) => [s, y * hw]), b), gc = race ? 0.075 : 0.13;
  const vl = race ? 1 : d.pick([0, 1], 'lamp'), belt = cv([[1, 0.9 * h], [1.4, 0.93 * h], [2, 0.965 * h], [2.6, 0.99 * h], [3, 1.0 * h]]);
  const crease = cv([[0, 0.66 * h], [1, 0.76 * h], [2, 0.8 * h], [2.6, 0.83 * h], [3, 0.85 * h]]), low = cv([[0.8, 0.3], [1.3, 0.34], [2, 0.47], [2.4, 0.5]]);
  const wsB = X(1.36), wsT = X(1.645), midS = (x: number) => sstep(xF - 0.2, xF - 0.6, x) * sstep(xR + 0.2, xR + 0.65, x);
  const endW = (x: number) => sstep(xT + 0.05, xT + 0.4, x) * sstep(xN - 0.05, xN - 0.45, x); // body lines fade out at the ends
  const g: Design = {
    plan: fw([[0, 0.88], [0.5, 0.95], [1, 0.985], [1.5, 0.94], [2, 0.995], [2.5, 0.985], [3, 0.92]]), wy: cv([[0, 0.5], [1, 0.58], [2, 0.6], [3, 0.6]]), up: () => 0.36, lo: () => 0.4,
    side: (x, y) => { const m = midS(x), c = y - crease(x), l = y - low(x); return endW(x) * 0.013 * ridge(c, 0.09) * (0.4 + 0.6 * sstep(xF + 0.2, xF - 0.4, x)) - 0.03 * m * bell(l - 0.1, 0.13) + 0.014 * m * sstep(0.07, -0.05, l); },
    deck: cv([[0, 0.615 * h], [0.2, 0.7 * h], [0.5, 0.79 * h], [1, 0.875 * h], [1.4, (race ? 0.92 : 0.94) * h], [2, 0.985 * h], [2.55, 0.97 * h], [2.85, 0.965 * h], [3, 0.985 * h]]), crown: () => 0.15, fendZ: () => hw * 0.77, fendW: 0.17, fendH: cv([[0, 0], [0.5, 0.035], [1, race ? 0.095 : 0.055], [1.5, 0.02], [2, 0.03], [2.5, 0.02], [3, 0]]),
    top: (x, z) => { const s = sstep(X(0.15), X(0.55), x); return 0.016 * bell(z, 0.24) * s * sstep(wsB, wsB + 0.3, x) - 0.012 * bell(z - 0.42, 0.06) * s; },
    nose: curve([[0.08, -0.12], [0.2, -0.015], [0.34, 0], [0.48, -0.02], [0.6 * h, -0.075], [0.72 * h, -0.2], [0.95, -0.55]], 0.03), noseA: 0.42, noseP: 2.6,
    tail: curve([[0.12, 0.16], [0.28, 0.03], [0.42, 0.0], [0.5 * h, -0.004], [0.53 * h, 0.006], [0.56 * h, 0.03], [0.6 * h, 0.036], [0.7 * h, 0.04], [0.86 * h, 0.06], [0.97 * h, 0.025], [1.1, -0.01]], 0.012), tailA: 0.26, tailP: 3,
    bottom: cv([[0, gc + 0.02], [1, gc], [2, gc + 0.01], [2.6, gc + 0.06], [3, 0.27]]), kTop: cv([[0, 0.14], [1, 0.16], [1.4, 0.09], [2, 0.12], [2.6, 0.12], [3, 0.07]]), kN: 0.12, kT: 0.07, kB: 0.05,
    lip: race ? 0.03 : 0.016, lipW: race ? 0.1 : 0.055, gap: race ? 0.032 : 0.042,
    cabin: { ws: curve([[0.6 * h, wsB + 0.8], [0.93 * h, wsB], [1.12 * h, mix(wsB, wsT, 0.5)], [1.3 * h, wsT], [1.45 * h, wsT - 0.42]], 0.05), wsP: 0.34, roof: cv([[1.35, 1.2 * h], [1.62, 1.315 * h], [1.84, 1.36 * h], [2.06, 1.33 * h], [2.35, 1.215 * h], [2.65, 1.06 * h], [2.85, 0.955 * h], [3, 0.88 * h]]), roofCrown: 0.12, zb: fw([[1, 0.76], [1.4, 0.82], [1.8, 0.86], [2.1, 0.82], [2.4, 0.72], [2.7, 0.58], [3, 0.44]]), yb: 0.93 * h, tum: 0.5, curv: 0.2, kA: 0.12, kR: 0.2, kJ: cv([[1, 0.06], [1.5, 0.1], [1.8, 0.11], [2.1, 0.13], [2.6, 0.2], [3, 0.22]]) },
  };
  const k = new BodyKit(d, g), { skin, o } = k, near = k.near, C = g.cabin;
  const ws = k.windscreen((race ? 0.938 : 0.95) * h, 1.308 * h, 0.062), xb = X(1.93), side = k.sideGlass(x => belt(x) + 0.02, 0.08, y => C.ws(y) - 0.2, y => X(2.34) - 0.75 * (y - 0.98 * h), 0.07), back = k.backGlass(X(2.12), X(2.7), 0.1, 1.0 * h);
  const pf = new Proj(xN, 1, 0.66), pr = new Proj(xT, -1, 0.6), u0 = hw * 0.62, u1 = hw * 1.1;
  const lamp = new Shape2(vl ? [[u0 - 0.02, 0.585 * h], [u0 + 0.03, 0.64 * h], [u1 - 0.1, 0.705 * h], [u1 + 0.06, 0.72 * h], [u1 - 0.02, 0.655 * h], [u1 - 0.14, 0.6 * h], [u0 + 0.1, 0.565 * h]] : [[u0 - 0.06, 0.61 * h], [u0 - 0.04, 0.65 * h], [u1 - 0.08, 0.715 * h], [u1 + 0.1, 0.725 * h], [u1 + 0.02, 0.68 * h], [u1 - 0.16, 0.625 * h], [u0 + 0.02, 0.585 * h]], 2);
  const bar = new Shape2([[-hw * 1.4, 0.8 * h], [-hw * 1.4, 0.858 * h], [hw * 0.98, 0.858 * h], [hw * 1.12, 0.835 * h], [hw * 1.13, 0.77 * h], [hw * 0.98, 0.75 * h], [hw * 0.86, 0.785 * h], [hw * 0.6, 0.8 * h]], 1);
  const grille = new Shape2(vl ? [[-hw * 0.52, 0.24], [-hw * 0.62, 0.42 * h], [-hw * 0.48, 0.525 * h], [hw * 0.48, 0.525 * h], [hw * 0.62, 0.42 * h], [hw * 0.52, 0.24]] : [[-hw * 0.66, 0.2], [-hw * 0.5, 0.44 * h], [-hw * 0.42, 0.535 * h], [hw * 0.42, 0.535 * h], [hw * 0.5, 0.44 * h], [hw * 0.66, 0.2]], 2);
  const duct = new Shape2([[hw * 0.72, 0.21], [hw * 0.76, 0.42 * h], [hw * 0.92, 0.47 * h], [hw * 0.97, 0.4 * h], [hw * 0.93, 0.24]], 2), vent = new Shape2([[xF - d.Rf - 0.12, 0.66 * h], [xF - d.Rf - 0.14, 0.44 * h], [xF - d.Rf - 0.2, 0.38 * h], [xF - d.Rf - 0.24, 0.5 * h], [xF - d.Rf - 0.42, 0.66 * h]], 2);
  const rlow = new Shape2([[-hw * 0.78, 0.24], [-hw * 0.7, 0.44], [-hw * 0.4, 0.4], [hw * 0.4, 0.4], [hw * 0.7, 0.44], [hw * 0.78, 0.24], [hw * 0.5, 0.18], [-hw * 0.5, 0.18]], 2);
  const recess = new Shape2([[-0.34, 0.585 * h], [-0.3, 0.73 * h], [0.3, 0.73 * h], [0.34, 0.585 * h]], 2, 0.03), rv = new Shape2([[hw * 0.58, 0.56 * h], [hw * 0.55, 0.72 * h], [hw * 0.9, 0.7 * h], [hw * 0.93, 0.56 * h]], 2, 0.04);
  const hv = new Shape2(race ? [[X(0.78), 0.14], [X(0.8), 0.46], [X(0.98), 0.5], [X(0.96), 0.17]] : [[X(1.02), 0.33], [X(1.04), 0.45], [X(1.2), 0.47], [X(1.17), 0.36]], 2), fl = new Shape2([[xF + 0.16, hw * 0.7], [xF + 0.14, hw * 0.88], [xF - 0.2, hw * 0.88], [xF - 0.18, hw * 0.7]], 1);
  const fL = pf.region(lamp, 0.75), fT = pr.region(bar, 0.62), R = [ws, side, back, fL, fT, k.frontR(grille), k.frontR(duct), k.sideR(vent), k.rearR(rlow), k.rearR(race ? rv : recess), k.topR(hv), ...(race ? [k.topR(fl)] : [])];
  k.prepare(R); k.crease(p => p[1] - crease(p[0])); k.arches(); k.floor();
  k.glaze(ws, { hex: 0x0c1412, alpha: race ? 0.12 : 0.3, frit: 0.022 }); k.glaze(side, { alpha: race ? 0.22 : 0.44, strip: p => Math.abs(p[0] - xb + (p[1] - h) * 0.12) - 0.03 }); k.glaze(back, { alpha: 0.5, frit: 0.04 });
  k.pocket(fL, { by: [-0.1, 0, -0.04], floor: M.bucket, wall: M.plastic, cover: { hex: 0xdfe8ee, alpha: 0.05 } }); k.pocket(fT, { by: [0.035, 0, -0.005], floor: tint(M.gloss, 0x220405), wall: M.black, cover: { hex: 0x4a0505, alpha: 0.35 } });
  k.pocket(k.frontR(grille), { by: [-0.07, 0, 0], floor: M.mesh, wall: M.gloss }); k.pocket(k.frontR(duct), { by: [-0.09, 0, -0.03], floor: M.soot, wall: race ? M.carbon : M.gloss }); k.pocket(k.sideR(vent), { by: [0.05, 0, -0.06], floor: M.soot, wall: M.gloss }); k.pocket(k.rearR(rlow), { by: [0.03, 0, 0], floor: race ? M.carbon : M.plastic, wall: M.black }); k.pocket(k.topR(hv), { by: [0.03, -0.04, 0], floor: M.slat, wall: M.black }); if (race) k.pocket(k.topR(fl), { by: [0, -0.012, 0], floor: M.slat, wall: M.black });
  if (race) { k.pocket(k.rearR(rv), { by: [0.03, 0, 0], floor: M.mesh, wall: M.gloss }); k.slats(rv, [0.605 * h, 0.65 * h], M.gloss, 0.006, -1, 0.012, 0.02); } else k.pocket(k.rearR(recess), { by: [0.022, 0, 0], floor: M.white, painted: true, ao: 0.8 });
  if (vl) k.slats(grille, [0.3, 0.37, 0.44].map(y => y * h), M.gloss, 0.02); else k.slats(grille, [0.33 * h], M.gloss, 0.012, 1, 0.022, 0.05);
  if (d.lod < 2) {
    const at = (p: Proj, u: number, y: number, dp: number): P3 => add(p.cast(skin, u, y) ?? [xN, y, u], p.dir, -dp);
    for (const [i, u] of [u0 + 0.07, u0 + 0.155, u0 + 0.24].entries()) { const p = at(pf, u, (0.612 + i * 0.013) * h, 0.045); k.projector(p, [1, 0, 0.12], 0.028, Em.Head, race && i === 1 ? 0xf0d060 : 0); if (i === 1) { k.lamp(add(p, pf.dir, 0.055), [1, 0.02, 0.12], Em.Head, 0.42, 6); o.headlights.push(p, [p[0], p[1], -p[2]]); } }
    k.strip(pf, vl ? [[u0 + 0.0, 0.592 * h], [u0 + 0.1, 0.576 * h], [u1 - 0.15, 0.61 * h], [u1 - 0.05, 0.655 * h], [u1 + 0.02, 0.7 * h]] : [[u0 - 0.03, 0.638 * h], [u1 - 0.1, 0.7 * h], [u1 + 0.05, 0.712 * h]], 0.012, M.lampDrl);
    k.strip(pr, [[0, 0.838 * h], [hw * 0.9, 0.838 * h], [hw * 1.1, 0.828 * h], [hw * 1.14, 0.775 * h]], 0.014, M.lampTail, 0.01); k.strip(pr, [[hw * 0.66, 0.815 * h], [hw * 0.92, 0.81 * h]], 0.018, M.lampBrake, 0.018, 0.03);
    const q = at(pr, hw * 0.82, 0.83 * h, 0); k.lamp(q, [-1, 0, 0.1], Em.Brake, 0.32, 2.5); k.lamp(q, [-1, 0, 0.1], Em.Tail, 0.32, 2.5);
  }
  // seams
  const xd = X(1.4) + 0.04, sill = 0.23, xe = X(1.9);
  k.seam('side', [[xd + 0.06, belt(xd) - 0.02], [xd + 0.0, 0.7 * h], [xd, 0.42], [xd - 0.05, sill], [xe - 0.02, sill], [xe - 0.08, 0.46], [xe - 0.1, 0.72 * h], [xb - 0.02, belt(xb) + 0.0]]); k.seam('top', [[X(0.13), 0], [X(0.14), hw * 0.45], [X(0.22), hw * 0.68], [X(0.5), hw * 0.75], [xF, hw * 0.76], [wsB + 0.1, hw * 0.74]]); k.seam('side', [[xN - 0.42, 0.64 * h], [xF + d.Rf + 0.06, 0.6 * h], [xF + d.Rf + 0.04, 0.5]]); k.seam('side', [[xT + 0.4, 0.72 * h], [xR - d.Rr - 0.05, 0.62 * h], [xR - d.Rr - 0.03, 0.5]]);
  k.seam('top', [[X(2.74), 0], [X(2.75), hw * 0.42], [X(2.77), hw * 0.58], [X(2.8), hw * 0.62]]); if (!race) { k.seam('rear', [[0, 0.545 * h], [hw * 0.5, 0.545 * h], [hw * 0.62, 0.57 * h], [hw * 0.66, 0.77 * h]]); k.plate(-1, 0.657 * h, -0.014); } if (!race) k.handle(xe + 0.12, crease(xe) + 0.02);
  // parts
  const mx = wsB - 0.36, mq = skin.onSide(mx, belt(mx) - 0.02) ?? [mx, 1, hw]; k.doorMirror([mx, mq[1] + 0.02, mq[2] - 0.04], { w: 0.17, h: 0.105, out: race ? 0.17 : 0.14, up: 0.06, carbon: race });
  if (race) {
    k.splitter({ y: 0.085, out: 0.085, back: xF + d.Rf + 0.05, t: 0.014 }); k.diffuser({ x0: xR - d.Rr + 0.05, x1: xT - 0.03, y0: 0.09, y1: 0.3, w: hw * 1.28, n: 7, h: 0.012 }); k.canards([[xN - 0.3, 0.52 * h, 0.3, 0.085, 0.09], [xN - 0.34, 0.38 * h, 0.27, 0.075, 0.08]]);
    k.wing({ x: xT + 0.34, y: H + 0.0, span: W * 0.92, chord: 0.33, pitch: 0.13, plate: [0.42, 0.24], mounts: 0.32, mountX: xT + 0.5, mountY: 0.93 * h, swan: true, flap: false }); if (d.lod < 2) { const q = skin.onRear(0.6 * h, 0) ?? [xT, 0, 0]; o.trim.use(M.lampBrake); o.trim.at(q[0] - 0.004, 0.62 * h, 0); o.trim.rbox(0.02, 0.05, 0.13, 0.006); o.trim.pop(); k.lamp([q[0], 0.62 * h, 0], [-1, 0, 0], Em.Tail, 0.2, 2); k.towStrap([(skin.onRear(0.49 * h, hw * 0.3) ?? q)[0], 0.49 * h, hw * 0.3], -1); k.towStrap([(skin.onFront(0.57 * h, hw * 0.4) ?? [xN, 0, 0])[0], 0.57 * h, hw * 0.4], 1); } for (const s of [1, -1]) k.exhaust([xF - d.Rf - 0.52, 0.17, s * (hw - 0.02)], 0.045, 0.12);
    o.trim.use(M.carbon).both(() => { o.trim.extrude([[xF - d.Rf - 0.06, hw - 0.1], [xR + d.Rr + 0.06, hw - 0.1], [xR + d.Rr + 0.08, hw + 0.012], [xF - d.Rf - 0.1, hw + 0.006]], (x, z, s) => [x, s ? 0.1 : 0.085, z], { flip: true }); });
  } else {
    k.splitter({ y: 0.15, out: 0.02, back: xF + d.Rf + 0.1, t: 0.012, m: M.plastic }); k.diffuser({ x0: xR - d.Rr - 0.02, x1: xT + 0.05, y0: 0.16, y1: 0.27, w: hw * 1.1, n: 4 }); for (const s of [1, -1]) for (const q of [0.52, 0.63]) k.exhaust([xT + 0.02, 0.3, s * hw * q], 0.043, 0.14);
    const b = o.paint, n = near ? 14 : 6, Rg: P3[][] = []; b.use(M.white); for (let i = 0; i <= n; i++) { const t = (i / n) * 2 - 1, z = t * hw * 0.78, q = skin.onTop(xT + 0.12 + 0.13 * t * t, Math.abs(z)); const yy = q ? q[1] : 0.95 * h, x0 = xT + 0.17 + 0.15 * t * t; Rg.push(([[0.07, -0.02], [-0.04, 0.006], [-0.14, 0.036], [-0.15, 0.03], [-0.12, -0.04]] as P2[]).map(([a, c]) => [x0 + a, yy + c * (1 - 0.6 * t ** 6), z] as P3)); } b.loft(Rg, { cap: true, crease: 40 });
  }
  k.wipers(!race, -1);
  const ez = (race ? -1 : -1) * 0.365, eye: P3 = [wsT - (race ? 0.44 : 0.34), 1.315 * h - 0.17, ez], wh: P3 = [eye[0] + (race ? 0.52 : 0.49), eye[1] - (race ? 0.215 : 0.3), ez], rim = race ? d.pick(['race', 'mesh'] as const, 'rim') : d.pick(['twin5', 'wye', 'turbine', 'ten'] as const, 'rim'), col = race ? d.pick([0x1c1d1f, 0xc79a3a, 0xd8dadc], 'rimc') : d.pick([0x3a3c40, 0xb5b8bb, 0x18191b, 0x9a7a4a], 'rimc'), wo = { rim: race ? 0.2286 : 0.254, slick: race, color: col, caliper: d.accent };
  return k.finish({ eye, wheel: wh, wheelTilt: race ? 0.32 : 0.36, wheelR: race ? 0.155 : 0.178, wheelKind: race ? 'gt' : 'flat', dash: race ? { p: [0, 0.027, 0.0165], tilt: 0, w: 0.125, h: 0.072, onWheel: true } : { p: [wh[0] + 0.1, wh[1] + 0.078, ez], tilt: 0.3, w: 0.26, h: 0.095, onWheel: false }, shoulder: [eye[0] - 0.17, eye[1] - 0.24, ez], seat: [eye[0] - 0.02, eye[1] - 0.8, ez], seatTilt: 0.45 },
    { race, fire: wsB + 0.18, bulk: race ? X(1.96) : X(2.2), beltY: 0.945 * h, rearSeats: false, cage: race ? 2 : 0, wheelF: wheelSpec(d, true, rim, wo), wheelR: wheelSpec(d, false, rim, wo), liveryAt: { doorX: (xd + xe) / 2, doorY: 0.55 * h, hoodX: X(0.62), hoodW: hw * 1.15, roofX: X(1.9), sideY: 0.68 * h, decalX: race ? xF - d.Rf - 0.5 : undefined, rearY: race ? 0.462 * h : undefined } });
}
void mat;
