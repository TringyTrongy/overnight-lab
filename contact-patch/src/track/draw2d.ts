import { clamp, mod } from '../core/math';
import { Surface, type Side } from '../core/types';
import type { TrackModel } from './model';

/** The parts of a 2D canvas context used here, so an OffscreenCanvas works too. */
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface MapColours { road: string; edge: string; line: string; kerb: string; kerbAlt: string; wall: string; tyres: string; pit: string; box: string; start: string; label: string; halo: string; stand: string; surface: Record<number, string> }
export const MAP_COLOURS: MapColours = {
  road: '#3d4147', edge: '#a9adb3', line: '#e8e6e1', kerb: '#d9d6d0', kerbAlt: '#8d4a42', wall: '#767b82', tyres: '#c3bfb6', pit: '#565c66', box: '#8f96a1', start: '#f4f2ee', label: '#e8e6e1', halo: '#0f1113', stand: '#4b5058',
  surface: { [Surface.Asphalt]: '#3d4147', [Surface.Concrete]: '#4a4c4f', [Surface.Kerb]: '#8d4a42', [Surface.Grass]: '#262d26', [Surface.Gravel]: '#6b6350', [Surface.Sand]: '#5b5240', [Surface.Paint]: '#e8e6e1', [Surface.RunoffTarmac]: '#2c3036', [Surface.Snow]: '#8b9299', [Surface.Dirt]: '#4a3f32' },
};
export interface MapRect { x: number; y: number; w: number; h: number }
/** World to canvas transform of a drawn map. Keep it to place cars on a cached map picture. */
export interface MapView { readonly rect: MapRect; readonly scale: number; readonly rotation: number; readonly cx: number; readonly cz: number }
export interface MapOptions extends Partial<MapRect> {
  /** 'line' is one clean ribbon for the HUD and menus, 'full' shows kerbs, runoff, walls, pit lane and names. Default 'full'. */
  style?: 'line' | 'full';
  pad?: number;
  /** Radians, or 'auto' to turn the circuit so it fills the frame best. Default 0: north up. */
  rotation?: number | 'auto';
  /** Reuse a view (for example a zoomed one from the editor) instead of fitting the circuit. */
  view?: MapView;
  names?: boolean; start?: boolean; pit?: boolean; walls?: boolean;
  /** Ribbon thickness in pixels for style 'line'. */
  lineWidth?: number;
  /** Colours the ribbon by position, for example by tyre temperature or time lost. */
  colourAt?: (s: number) => string;
  colours?: Partial<MapColours>;
  font?: string;
}

export function viewX(v: MapView, x: number, z: number): number { return v.rect.x + v.rect.w / 2 + ((x - v.cx) * Math.cos(v.rotation) - (z - v.cz) * Math.sin(v.rotation)) * v.scale; }
export function viewY(v: MapView, x: number, z: number): number { return v.rect.y + v.rect.h / 2 + ((x - v.cx) * Math.sin(v.rotation) + (z - v.cz) * Math.cos(v.rotation)) * v.scale; }
/** Canvas to world, for the editor. */
export function unview(v: MapView, px: number, py: number): { x: number; z: number } { const a = (px - v.rect.x - v.rect.w / 2) / v.scale, b = (py - v.rect.y - v.rect.h / 2) / v.scale, c = Math.cos(v.rotation), s = Math.sin(v.rotation); return { x: v.cx + a * c + b * s, z: v.cz - a * s + b * c }; }

/** The transform that fits the whole circuit in a rectangle. */
export function fitTrack(track: TrackModel, rect: MapRect, pad = 24, rotation: number | 'auto' = 0): MapView {
  const st = Math.max(1, Math.round(8 / track.ds)); const fit = (r: number): MapView => {
    const c = Math.cos(r), s = Math.sin(r); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < track.n; i += st) { const a = track.x[i] * c - track.z[i] * s, b = track.x[i] * s + track.z[i] * c; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2; return { rect, rotation: r, scale: Math.min(Math.max(1, rect.w - 2 * pad) / (x1 - x0 + 12), Math.max(1, rect.h - 2 * pad) / (y1 - y0 + 12)), cx: mx * c + my * s, cz: -mx * s + my * c };
  };
  if (rotation !== 'auto') return fit(rotation);
  let best = fit(0); for (let a = -85; a <= 90; a += 5) { const v = fit((a * Math.PI) / 180); if (v.scale > best.scale * 1.02) best = v; } return best;
}

/** Draws a circuit from above. Returns the view, so callers can place cars, a cursor or control points on it. */
export function drawTrackMap(ctx: Ctx2D, track: TrackModel, opts: MapOptions = {}): MapView {
  const col = { ...MAP_COLOURS, ...opts.colours }, rect = { x: opts.x ?? 0, y: opts.y ?? 0, w: opts.w ?? ctx.canvas.width, h: opts.h ?? ctx.canvas.height }, full = opts.style !== 'line';
  const v = opts.view ?? fitTrack(track, rect, opts.pad ?? (full ? 48 : 12), opts.rotation ?? 0), n = track.n, L = track.length, ds = track.ds;
  const c = Math.cos(v.rotation) * v.scale, s = Math.sin(v.rotation) * v.scale, ox = v.rect.x + v.rect.w / 2 - v.cx * c + v.cz * s, oy = v.rect.y + v.rect.h / 2 - v.cx * s - v.cz * c;
  const st = Math.max(1, Math.round(clamp(1.2 / v.scale, 1, 8) / ds));
  const px = (i: number, l: number) => { const x = track.x[i] - track.tz[i] * l, z = track.z[i] + track.tx[i] * l; return ox + x * c - z * s; }, py = (i: number, l: number) => { const x = track.x[i] - track.tz[i] * l, z = track.z[i] + track.tx[i] * l; return oy + x * s + z * c; };
  /** Polyline at a lateral offset for samples a..b (b may pass n). */
  const path = (a: number, b: number, off: (i: number) => number, move = true, back = false) => { const k = Math.max(1, Math.ceil((b - a) / st)); for (let q = 0; q <= k; q++) { const j = Math.min(b, a + q * st), i = mod(back ? a + b - j : j, n), l = off(i); if (q === 0 && move) ctx.moveTo(px(i, l), py(i, l)); else ctx.lineTo(px(i, l), py(i, l)); } };
  const band = (a: number, b: number, inner: (i: number) => number, outer: (i: number) => number, fill: string) => { ctx.beginPath(); path(a, b, inner); path(a, b, outer, false, true); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
  /** Runs of samples for which a test holds, unwrapped so a run across the start line is one piece. */
  const runs = (key: (i: number) => number | null, f: (a: number, b: number, k: number) => void) => { let st0 = 0; while (st0 < n && key(st0) === key(mod(st0 - 1, n))) st0++; if (st0 === n) { const k = key(0); if (k !== null) f(0, n, k); return; } let a = st0; for (let i = st0 + 1; i <= st0 + n; i++) if (i === st0 + n || key(mod(i, n)) !== key(mod(a, n))) { const k = key(mod(a, n)); if (k !== null) f(a, i, k); a = i; } };
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
  if (!full) {
    const lw = opts.lineWidth ?? 4; const stroke = (w: number, colour: string) => { ctx.beginPath(); path(0, n, () => 0); ctx.closePath(); ctx.lineWidth = w; ctx.strokeStyle = colour; ctx.stroke(); };
    stroke(lw + 3, col.halo);
    if (opts.pit !== false && track.pit) { ctx.beginPath(); path(Math.ceil(track.pit.sEntry / ds), Math.floor((track.pit.sEntry + mod(track.pit.sExit - track.pit.sEntry, L)) / ds), i => { const o = track.pitOffset(i * ds) ?? 0; return Math.sign(o) * Math.max(Math.abs(o), (lw * 0.9) / v.scale); }); ctx.lineWidth = Math.max(1, lw * 0.3); ctx.strokeStyle = col.pit; ctx.stroke(); }
    stroke(lw, col.line);
    if (opts.colourAt) { const g = Math.max(1, Math.round(clamp(2.5 / v.scale, 2, 20) / ds)); ctx.lineWidth = lw; for (let i = 0; i < n; i += g) { ctx.beginPath(); const e = Math.min(n, i + g); ctx.moveTo(px(i, 0), py(i, 0)); ctx.lineTo(px(mod(e, n), 0), py(mod(e, n), 0)); ctx.strokeStyle = opts.colourAt(i * ds); ctx.stroke(); } }
    if (opts.start !== false) { const w = lw * 1.5; const x = px(0, 0), y = py(0, 0), rx = (px(0, 1) - x) / v.scale, ry = (py(0, 1) - y) / v.scale; ctx.beginPath(); ctx.moveTo(x - rx * w, y - ry * w); ctx.lineTo(x + rx * w, y + ry * w); ctx.lineWidth = Math.max(2, lw * 0.6); ctx.strokeStyle = col.start; ctx.stroke(); }
    ctx.restore(); return v;
  }
  // Runoff
  for (const side of ['L', 'R'] as Side[]) { const sg = side === 'R' ? 1 : -1, R = side === 'R' ? track.runR : track.runL, S = side === 'R' ? track.runSurfR : track.runSurfL, H = side === 'R' ? track.wr : track.wl, W = side === 'R' ? track.wallR : track.wallL; runs(i => (R[i] > 0.3 ? S[i] : null), (a, b, k) => band(a, b, i => sg * H[i], i => sg * Math.min(H[i] + R[i], W[i]), col.surface[k])); }
  // Pit lane and boxes
  const pit = opts.pit === false ? null : track.pit;
  if (pit) {
    const a = Math.ceil(pit.sEntry / ds), b = Math.floor((pit.sEntry + mod(pit.sExit - pit.sEntry, L)) / ds), a1 = Math.ceil((pit.sEntry + mod(pit.sLaneStart - pit.sEntry, L)) / ds), b1 = Math.floor((pit.sEntry + mod(pit.sLaneEnd - pit.sEntry, L)) / ds), o = (i: number) => track.pitOffset(i * ds) ?? 0;
    band(a, b, i => o(i) - pit.halfWidth, i => o(i) + pit.halfWidth, col.pit); band(a1, b1, i => o(i) + pit.sign * pit.halfWidth, i => o(i) + pit.sign * (pit.halfWidth + pit.boxDepth), col.surface[Surface.Concrete]);
    ctx.strokeStyle = col.box; ctx.lineWidth = Math.max(0.6, 0.35 * v.scale); for (const bs of pit.boxS) { const i = track.index(bs), l = o(i) + pit.sign * pit.halfWidth; ctx.beginPath(); const hw = Math.max(1, Math.round(4 / ds)); path(i - hw, i + hw, () => l); ctx.stroke(); }
  }
  // Road, kerbs, edge lines
  band(0, n, i => -track.wl[i], i => track.wr[i], col.road);
  for (const side of ['L', 'R'] as Side[]) { const sg = side === 'R' ? 1 : -1, H = side === 'R' ? track.wr : track.wl; const block = Math.max(4, 3 / v.scale), KW = (i: number) => track.kerbAt(i * ds, side).width;
    runs(i => (KW(i) > 0.25 ? 1 : null), (a, b) => { const m = Math.max(1, Math.round(((b - a) * ds) / block)); for (let q = 0; q < m; q++) band(Math.round(a + ((b - a) * q) / m), Math.round(a + ((b - a) * (q + 1)) / m), i => sg * H[i], i => sg * (H[i] + Math.max(KW(i), 1.6 / v.scale)), q % 2 ? col.kerb : col.kerbAlt); });
    ctx.beginPath(); path(0, n, i => sg * H[i]); ctx.closePath(); ctx.lineWidth = Math.max(0.5, 0.2 * v.scale); ctx.strokeStyle = col.edge; ctx.stroke(); }
  if (opts.colourAt) { const g = Math.max(1, Math.round(clamp(3 / v.scale, 2, 20) / ds)); ctx.lineWidth = Math.max(2, 3 * v.scale); for (let i = 0; i < n; i += g) { const e = mod(Math.min(n, i + g), n); ctx.beginPath(); ctx.moveTo(px(i, 0), py(i, 0)); ctx.lineTo(px(e, 0), py(e, 0)); ctx.strokeStyle = opts.colourAt(i * ds); ctx.stroke(); } }
  // Barriers
  if (opts.walls !== false) for (const side of ['L', 'R'] as Side[]) { const sg = side === 'R' ? 1 : -1, W = side === 'R' ? track.wallR : track.wallL; runs(i => (track.wallType(i * ds, side) === 'tyres' ? 1 : 0), (a, b, k) => { ctx.beginPath(); path(a, b, i => sg * W[i]); ctx.lineWidth = k ? Math.max(1.4, 1.2 * v.scale) : Math.max(0.7, 0.4 * v.scale); ctx.strokeStyle = k ? col.tyres : col.wall; ctx.stroke(); }); }
  // Grandstands
  for (const g of track.def.scenery.grandstands) { const s0 = track.sOfU(g.u), i0 = track.index(s0), sg = g.side === 'R' ? 1 : -1, W = g.side === 'R' ? track.wallR : track.wallL, h = Math.round(g.length / 2 / ds); let far = 0; for (let i = i0 - h; i <= i0 + h; i++) far = Math.max(far, W[mod(i, n)]); band(i0 - h, i0 + h, () => sg * (far + 4), () => sg * (far + 12), col.stand); }
  // Start line and direction of travel
  if (opts.start !== false) {
    ctx.beginPath(); ctx.moveTo(px(0, -track.wl[0] - 2), py(0, -track.wl[0] - 2)); ctx.lineTo(px(0, track.wr[0] + 2), py(0, track.wr[0] + 2)); ctx.lineWidth = Math.max(2, 1.2 * v.scale); ctx.strokeStyle = col.start; ctx.stroke();
    const side = pit && pit.sign < 0 ? 1 : -1, off = (side > 0 ? track.wallR[0] : track.wallL[0]) + 12 / v.scale + (track.def.scenery.grandstands.some(g => { const d = mod(track.sOfU(g.u) - 17 / v.scale + L / 2, L) - L / 2; return (g.side === 'R') === (side > 0) && Math.abs(d) < g.length / 2 + 24 / v.scale; }) ? 14 : 0), len = 34 / v.scale, i1 = track.index(len), hx = px(i1, side * off), hy = py(i1, side * off), tx = track.tx[i1] * c - track.tz[i1] * s, ty = track.tx[i1] * s + track.tz[i1] * c, tl = Math.hypot(tx, ty), ux = tx / tl, uy = ty / tl;
    ctx.beginPath(); path(0, i1, () => side * off); ctx.lineWidth = 2; ctx.stroke(); ctx.beginPath(); ctx.moveTo(hx + ux * 8, hy + uy * 8); ctx.lineTo(hx - uy * 5, hy + ux * 5); ctx.lineTo(hx + uy * 5, hy - ux * 5); ctx.closePath(); ctx.fillStyle = col.start; ctx.fill();
  }
  if (opts.names !== false) drawNames(ctx, track, v, col, opts.font ?? '500 13px "Saira Variable", sans-serif', rect);
  ctx.restore(); return v;
}

/** Corner names placed outside the road, moved around until they do not cover the circuit or each other. */
function drawNames(ctx: Ctx2D, track: TrackModel, v: MapView, col: MapColours, font: string, rect: MapRect) {
  ctx.font = font; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const hgt = 15, placed: number[][] = [], road: number[] = [], st = Math.max(1, Math.round(6 / track.ds));
  for (let i = 0; i < track.n; i += st) road.push(viewX(v, track.x[i], track.z[i]), viewY(v, track.x[i], track.z[i]));
  const half = 7 * v.scale + 2;
  for (const c of track.corners) {
    const i = track.index(c.apex), ax = viewX(v, track.x[i], track.z[i]), ay = viewY(v, track.x[i], track.z[i]), w = ctx.measureText(c.name).width, ox = viewX(v, track.x[i] - track.tz[i] * c.dir, track.z[i] + track.tx[i] * c.dir) - ax, oy = viewY(v, track.x[i] - track.tz[i] * c.dir, track.z[i] + track.tx[i] * c.dir) - ay, base = Math.atan2(oy, ox); // outward from the bend
    let best: number[] | null = null, bs = Infinity;
    for (const r of [16, 26, 38, 54, 74]) for (let a = 0; a < 16; a++) {
      const g = base + ((a % 2 ? -1 : 1) * Math.ceil(a / 2) * Math.PI) / 8, dx = Math.cos(g), dy = Math.sin(g), cx = ax + dx * (r + half) + (dx * w) / 2, cy = ay + dy * (r + half * 0.6), x0 = cx - w / 2 - 3, y0 = cy - hgt / 2, x1 = x0 + w + 6, y1 = y0 + hgt; let cost = r * 0.5 + a * 1.6;
      if (x0 < rect.x || y0 < rect.y || x1 > rect.x + rect.w || y1 > rect.y + rect.h) cost += 500;
      for (const p of placed) if (x0 < p[2] && x1 > p[0] && y0 < p[3] && y1 > p[1]) cost += 200;
      for (let q = 0; q < road.length; q += 2) if (road[q] > x0 - half && road[q] < x1 + half && road[q + 1] > y0 - half && road[q + 1] < y1 + half) { cost += 45; if (cost > bs) break; }
      if (cost < bs) { bs = cost; best = [x0, y0, x1, y1, cx, cy, dx, dy, r]; }
    }
    if (!best) continue; placed.push(best);
    if (best[8] > 20) { ctx.beginPath(); ctx.moveTo(ax + best[6] * (half + 2), ay + best[7] * (half + 2)); ctx.lineTo(clamp(ax, best[0], best[2]), best[1] > ay ? best[1] : best[3] < ay ? best[3] : best[5]); ctx.lineWidth = 1; ctx.strokeStyle = col.wall; ctx.stroke(); }
    ctx.lineWidth = 4; ctx.strokeStyle = col.halo; ctx.strokeText(c.name, best[0] + 3, best[5]); ctx.fillStyle = col.label; ctx.fillText(c.name, best[0] + 3, best[5]);
  }
}

export interface ProfileOptions extends MapRect { kind: 'elevation' | 'curvature'; /** Heights in feet instead of metres. */ feet?: boolean; font?: string; colours?: Partial<MapColours>; /** Marks one place, for example the car or the cursor. */ cursor?: number }
/** Height or curvature against distance, start line at the left. Curvature: left-hand corners above the axis, right-hand below, height is 1/radius. */
export function drawTrackProfile(ctx: Ctx2D, track: TrackModel, o: ProfileOptions): void {
  const col = { ...MAP_COLOURS, ...o.colours }, n = track.n, L = track.length, X = (s: number) => o.x + (s / L) * o.w, st = Math.max(1, Math.floor(n / Math.max(200, o.w * 1.5)));
  ctx.save(); ctx.font = o.font ?? '400 13px "Saira Variable", sans-serif'; ctx.textBaseline = 'alphabetic'; ctx.lineWidth = 1; ctx.strokeStyle = '#2a2d31'; ctx.fillStyle = '#8f949b';
  const grid = L > 3500 ? 1000 : 500; ctx.textAlign = 'center'; for (let s = 0; s <= L; s += grid) { ctx.beginPath(); ctx.moveTo(X(s), o.y); ctx.lineTo(X(s), o.y + o.h); ctx.stroke(); if (o.kind === 'curvature') ctx.fillText(s === 0 ? '0' : `${s / 1000} km`, X(s) + (s === 0 ? 4 : 0), o.y + o.h + 15); }
  if (o.kind === 'elevation') {
    const lo = track.bounds.minY, range = Math.max(12, track.bounds.maxY - lo), Y = (y: number) => o.y + o.h - 4 - ((y - lo) / range) * (o.h - 22);
    ctx.beginPath(); ctx.moveTo(X(0), o.y + o.h); for (let i = 0; i < n; i += st) ctx.lineTo(X(i * track.ds), Y(track.y[i])); ctx.lineTo(X(L), Y(track.y[0])); ctx.lineTo(X(L), o.y + o.h); ctx.closePath(); ctx.fillStyle = '#24272b'; ctx.fill();
    ctx.beginPath(); for (let i = 0; i < n; i += st) { if (i === 0) ctx.moveTo(X(0), Y(track.y[0])); else ctx.lineTo(X(i * track.ds), Y(track.y[i])); } ctx.lineTo(X(L), Y(track.y[0])); ctx.lineWidth = 1.6; ctx.strokeStyle = col.line; ctx.stroke();
    let a = 0, b = 0; for (let i = 0; i < n; i++) { if (track.y[i] > track.y[a]) a = i; if (track.y[i] < track.y[b]) b = i; } ctx.fillStyle = col.label; for (const [i, dy] of [[a, -5], [b, -7]]) { ctx.textAlign = i * track.ds < L * 0.05 ? 'left' : i * track.ds > L * 0.95 ? 'right' : 'center'; ctx.fillText(o.feet ? `${(track.y[i] * 3.28084).toFixed(0)} ft` : `${track.y[i].toFixed(0)} m`, X(i * track.ds), Y(track.y[i]) + dy); }
  } else {
    const mid = o.y + o.h / 2, top = 1 / 12, Y = (k: number) => mid - Math.sign(k) * Math.sqrt(Math.min(1, Math.abs(k) / top)) * (o.h / 2 - 2);
    for (const r of [15, 50, 200]) for (const sg of [1, -1]) { ctx.beginPath(); ctx.moveTo(o.x, Y(sg / r)); ctx.lineTo(o.x + o.w, Y(sg / r)); ctx.stroke(); } ctx.textAlign = 'right'; for (const r of [15, 50, 200]) ctx.fillText(`${r} m`, o.x - 6, Y(1 / r) + 4);
    ctx.beginPath(); ctx.moveTo(X(0), mid); for (let i = 0; i < n; i += st) ctx.lineTo(X(i * track.ds), Y(track.curvature[i])); ctx.lineTo(X(L), mid); ctx.closePath(); ctx.fillStyle = '#5b616a'; ctx.fill(); ctx.strokeStyle = col.line; ctx.lineWidth = 1; ctx.stroke();
  }
  for (const s of track.sectors.slice(1)) { ctx.beginPath(); ctx.setLineDash([3, 4]); ctx.moveTo(X(s), o.y); ctx.lineTo(X(s), o.y + o.h); ctx.strokeStyle = '#6d737b'; ctx.stroke(); ctx.setLineDash([]); }
  if (o.cursor !== undefined) { ctx.beginPath(); ctx.moveTo(X(mod(o.cursor, L)), o.y); ctx.lineTo(X(mod(o.cursor, L)), o.y + o.h); ctx.strokeStyle = col.start; ctx.lineWidth = 1.5; ctx.stroke(); }
  ctx.restore();
}
