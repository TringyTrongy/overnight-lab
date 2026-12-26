// Paint schemes drawn on one canvas per car: left side, right side, top, nose and tail charts at a common scale.
// Every shape is placed in car metres, so stripes that cross from one chart to the next meet at the edge.
import * as THREE from 'three';
import { Rng } from '../../core/rng';
import type { BodyStyle } from '../../core/types';
import type { Charts } from './materials';

export interface LiveryInput { style: BodyStyle; paint: string; accent: string; number: number; name: string; id: string; race: boolean; box: { x0: number; x1: number; y0: number; y1: number; w: number }; xF: number; xR: number; doorX: number; doorY: number; hoodX: number; hoodW: number; roofX: number; roofW?: number; sideY: number; archY: number; decalX?: number; rearY?: number }
export const FINISHES = [{ flake: 0.05, metal: 0.0, rough: 0.5 }, { flake: 0.16, metal: 0.45, rough: 0.42 }, { flake: 0.24, metal: 0.62, rough: 0.36 }] as const;
const SPONSORS = ['MERIDEL', 'OKTANT', 'Brinewell', 'KESTRAL OIL', 'Lumora', 'VANTA TOOLS', 'Halcyde', 'Norrvik', 'TESSELA', 'Quillon', 'POLARIN', 'Castellane Tea', 'Ferrous & Co', 'IONIDE', 'Wexbury', 'SOLENNE'];
const FONT = '"Saira Variable", "Saira", "Arial Narrow", Arial, sans-serif';

export function chartsFor(b: LiveryInput['box'], size: number): { charts: Charts; w: number; h: number; s: number } {
  const len = b.x1 - b.x0, H = b.y1 - b.y0, s = size / len, fr = size / 2 / b.w /* nose and tail share the width */, hf = Math.min(H * fr, H * s * 0.9), tot = H * s * 2 + b.w * s + hf;
  return { charts: { x0: b.x0, len, y0: b.y0, h: H, w: b.w, hs: (H * s) / tot, wt: (b.w * s) / tot, hf: hf / tot }, w: Math.round(size), h: Math.round(tot), s };
}
type RGB = [number, number, number];
const parse = (c: string): RGB => { const v = new THREE.Color(c).getHex(THREE.SRGBColorSpace); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const css = (c: RGB) => `rgb(${c.map(v => Math.round(v)).join(',')})`, mixc = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], lum = (c: RGB) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
export function scheme(o: LiveryInput) {
  const r = new Rng(`${o.paint}/${o.number}/${o.id}`), base = parse(o.paint), acc0 = parse(o.accent), far = Math.abs(lum(base) - lum(acc0)) + Math.hypot(base[0] - acc0[0], base[1] - acc0[1], base[2] - acc0[2]) / 442 > 0.35, light: RGB = [236, 236, 232], dark: RGB = [16, 17, 20], accent = far ? acc0 : lum(base) > 0.5 ? dark : light, second = lum(base) > 0.45 ? dark : light;
  const kinds = o.race ? ['wedge', 'bands', 'spear', 'split', 'chevron', 'stripes'] : ['plain', 'stripes', 'plain', 'spear', o.style === 'roadster' ? 'stripes' : 'roofband'], kind = kinds[Math.floor(r.next() * kinds.length)];
  return { r, base, accent, second, kind, finish: FINISHES[Math.floor(r.next() * 3)] };
}
/** Average colour, for distant cars. */
export function flatColor(o: LiveryInput): THREE.Color { const s = scheme(o), k = o.race ? 0.16 : 0.04, c = mixc(s.base, s.accent, k); return new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace); }

export function paintLivery(o: LiveryInput, size: number): { texture: THREE.CanvasTexture; charts: Charts } | null {
  if (typeof document === 'undefined') return null;
  const { charts, w, h, s } = chartsFor(o.box, size), cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d')!, { x0, x1, y0, y1 } = o.box, H = y1 - y0, W = o.box.w, S = scheme(o), { r, kind } = S;
  const base = css(S.base), acc = css(S.accent), sec = css(S.second), deep = css(mixc(S.base, [0, 0, 0], 0.32)), hs = H * s, wt = W * s, hf = h - hs * 2 - wt;
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  // Drawing frames. side: x to the right in car metres whatever the side; `flip` true on the left side, where forward points left.
  const side = (f: (flip: boolean) => void) => { for (const flip of [true, false]) { g.save(); g.beginPath(); g.rect(0, flip ? 0 : hs, w, hs); g.clip(); g.translate(flip ? w : 0, (flip ? 0 : hs) + hs); g.scale(flip ? -s : s, -s); g.translate(-x0, -y0); f(flip); g.restore(); } };
  const top = (f: () => void) => { g.save(); g.beginPath(); g.rect(0, hs * 2, w, wt); g.clip(); g.translate(0, hs * 2 + wt / 2); g.scale(s, s); g.translate(-x0, 0); f(); g.restore(); }; // x forward = right, z right = down
  const ends = (f: (nose: boolean) => void) => { const kx = w / 2 / W, ky = hf / H; for (const nose of [true, false]) { g.save(); g.beginPath(); g.rect(nose ? 0 : w / 2, hs * 2 + wt, w / 2, hf); g.clip(); g.translate(nose ? w / 4 : (w * 3) / 4, h); g.scale(nose ? -kx : kx, -ky); g.translate(0, -y0); f(nose); g.restore(); } }; // z right, y up
  const poly = (p: number[][], c: string) => { g.fillStyle = c; g.beginPath(); p.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); g.fill(); };
  /** Upright text at a point of the current frame. up: which way is up in frame units (+1 when y grows upward). */
  const text = (t: string, x: number, y: number, hgt: number, c: string, o2: { flip?: boolean; up?: number; rot?: number; weight?: number; width?: number; align?: CanvasTextAlign; stroke?: string; italic?: boolean; max?: number } = {}) => {
    g.save(); g.translate(x, y); g.scale(o2.flip ? -1 : 1, o2.up === 1 ? -1 : 1); if (o2.rot) g.rotate(o2.rot); const k = hgt / 100; g.scale(k, k); g.font = `${o2.italic ? 'italic ' : ''}${o2.weight ?? 800} 138px ${FONT}`; (g as any).fontStretch = o2.width && o2.width < 90 ? 'condensed' : o2.width && o2.width > 110 ? 'expanded' : 'normal'; g.textAlign = o2.align ?? 'center'; g.textBaseline = 'middle'; const m = o2.max ? Math.min(1, o2.max / k / Math.max(1, g.measureText(t).width)) : 1; g.scale(m, m);
    if (o2.stroke) { g.strokeStyle = o2.stroke; g.lineWidth = 14; g.lineJoin = 'round'; g.strokeText(t, 0, 6); } g.fillStyle = c; g.fillText(t, 0, 6); g.restore();
  };
  const mid = (o.xF + o.xR) / 2, L = x1 - x0, zc = W / 2;
  // 1. big shapes
  if (kind === 'stripes') { const a = 0.05 + r.next() * 0.03, wd = 0.13 + r.next() * 0.06, one = r.next() > 0.5; const st = (f: (z0: number, z1: number) => void) => { if (one) { f(-wd, wd); } else { f(-a - wd, -a); f(a, a + wd); } }; top(() => { st((p, q) => { g.fillStyle = acc; g.fillRect(x0, p, L, q - p); }); if (one) for (const z of [-wd - 0.045, wd + 0.02]) { g.fillStyle = sec; g.fillRect(x0, z, L, 0.025); } }); ends(() => { st((p, q) => { g.fillStyle = acc; g.fillRect(p, y0, q - p, H); }); if (one) for (const z of [-wd - 0.045, wd + 0.02]) { g.fillStyle = sec; g.fillRect(z, y0, 0.025, H); } }); if (o.race) side(() => { g.fillStyle = acc; g.fillRect(x0, y0, L, 0.3 - y0 + 0.05); }); }
  else if (kind === 'wedge') { const a = mid + 0.35 + r.next() * 0.5, k = 0.9 + r.next() * 0.5; side(() => { poly([[a, y0], [a - k, y1], [x0 - 1, y1], [x0 - 1, y0]], acc); poly([[a + 0.09, y0], [a + 0.05, y0], [a + 0.05 - k, y1], [a + 0.09 - k, y1]], sec); }); top(() => { const b = a - (k * (o.sideY + 0.13 - y0)) / H; poly([[b, -zc], [b + 0.5, 0], [b, zc], [x0 - 1, zc], [x0 - 1, -zc]], acc); poly([[b + 0.09, -zc], [b + 0.59, 0], [b + 0.09, zc], [b + 0.05, zc], [b + 0.55, 0], [b + 0.05, -zc]], sec); }); ends(n => { if (!n) { g.fillStyle = acc; g.fillRect(-zc, y0, W, H); } }); }
  else if (kind === 'bands') { const xs = [o.xF - 0.72, o.xF - 0.86, o.xF - 0.96].map(x => x + 0.1), ws = [0.32, 0.09, 0.05]; const draw = (f: (x: number, wd: number, c: string) => void) => { let x = xs[0]; ws.forEach((wd, i) => { f(x - wd, wd, i === 1 ? sec : acc); x -= wd + 0.035; }); }; side(() => { draw((x, wd, c) => poly([[x + 0.18, y0], [x + wd + 0.18, y0], [x + wd - 0.12, y1], [x - 0.12, y1]], c)); g.fillStyle = acc; g.fillRect(x0, y0, L, 0.27 - y0); }); top(() => { g.fillStyle = acc; g.fillRect(x0, -zc, 0.55, W); g.fillStyle = sec; g.fillRect(x0 + 0.58, -zc, 0.04, W); draw((x, wd, c) => { g.fillStyle = c; g.fillRect(x + 0.18 - (0.3 * (o.sideY + 0.13 - y0)) / H, -zc, wd, W); }); }); ends(n => { if (!n) { g.fillStyle = acc; g.fillRect(-zc, y0, W, H); } else { g.fillStyle = acc; g.fillRect(-zc, y0, W, 0.27 - y0); } }); }
  else if (kind === 'spear') { const yb = o.sideY; side(() => { poly([[x1, yb - 0.02], [mid + 0.4, yb - 0.075], [x0, yb - 0.17], [x0, yb + 0.05], [mid, yb + 0.015]], acc); poly([[x1, yb - 0.045], [mid + 0.4, yb - 0.115], [x0, yb - 0.25], [x0, yb - 0.205], [mid + 0.4, yb - 0.1]], sec); if (o.race) poly([[x0, y0], [x1, y0], [x1, 0.2], [x0, 0.32]], deep); }); top(() => { poly([[x1, -0.05], [x1, 0.05], [o.roofX + 0.6, 0.2], [x0, 0.3], [x0, -0.3], [o.roofX + 0.6, -0.2]], acc); }); ends(n => { const a = n ? 0.05 : 0.3; g.fillStyle = acc; g.fillRect(-a, y0, a * 2, H); if (!n) { g.fillRect(-zc, yb - 0.17, W, 0.22); g.fillStyle = sec; g.fillRect(-zc, yb - 0.25, W, 0.045); } }); }
  else if (kind === 'split') { const yb = o.sideY - 0.03; side(() => { poly([[x0, y0], [x1, y0], [x1, yb - 0.16], [mid + 0.9, yb - 0.1], [mid, yb + 0.1], [x0, yb + 0.16]], acc); poly([[x1, yb - 0.16], [mid + 0.9, yb - 0.1], [mid, yb + 0.1], [x0, yb + 0.16], [x0, yb + 0.2], [mid, yb + 0.135], [mid + 0.9, yb - 0.07], [x1, yb - 0.135]], sec); }); ends(n => { const t = n ? yb - 0.16 : yb + 0.16; g.fillStyle = acc; g.fillRect(-zc, y0, W, t - y0); g.fillStyle = sec; g.fillRect(-zc, t, W, 0.03); }); top(() => { g.fillStyle = sec; for (const z of [-1, 1]) g.fillRect(x0, z * 0.33 - 0.02, L, 0.04); }); }
  else if (kind === 'chevron') { top(() => { for (let i = 0; i < 3; i++) { const x = o.hoodX + 0.55 - i * 0.24, c = i === 1 ? sec : acc; poly([[x - 0.5, -zc], [x, 0], [x - 0.5, zc], [x - 0.63, zc], [x - 0.13, 0], [x - 0.63, -zc]], c); } g.fillStyle = acc; g.fillRect(x0, -zc, 0.75, W); }); side(() => { for (let i = 0; i < 6; i++) { const x = o.xR + 0.62 - i * 0.2; poly([[x, y0], [x + 0.32, (y0 + y1) / 2 - 0.1], [x, y1], [x - 0.11, y1], [x + 0.21, (y0 + y1) / 2 - 0.1], [x - 0.11, y0]], i % 2 ? sec : acc); } g.fillStyle = acc; g.fillRect(x0, y0, L, 0.25 - y0); }); ends(n => { g.fillStyle = acc; g.fillRect(-zc, y0, W, n ? 0.25 - y0 : H); }); }
  else if (kind === 'roofband') { top(() => { g.fillStyle = acc; g.fillRect(o.roofX - 0.75, -zc, 1.2, W); }); }
  // 2. numbers, sponsors, names
  const num = String(o.number), ink = lum(S.base) > 0.45 ? '#101114' : '#f1f1ee';
  const tp = r.shuffle([...SPONSORS]);
  if (o.race) {
    const rd = r.next() > 0.45, R0 = Math.min(0.2, (o.doorY - (o.style === 'proto' ? 0.2 : 0.28)) * 0.62), F = o.style === 'formula';
    side(flip => {
      if (!F) { g.fillStyle = '#f2f2ef'; g.beginPath(); if (rd) g.arc(o.doorX, o.doorY, R0, 0, 7); else g.rect(o.doorX - R0 * 1.25, o.doorY - R0 * 0.85, R0 * 2.5, R0 * 1.7); g.fill(); text(num, o.doorX, o.doorY - 0.004, R0 * 1.12, '#121316', { flip, up: 1, width: 80, weight: 850, max: R0 * 1.75 }); text(o.name.toUpperCase().slice(0, 18), o.doorX, o.doorY - R0 - 0.045, 0.034, ink, { flip, up: 1, weight: 650, width: 120, stroke: base, max: 0.7 }); }
      else { text(num, o.doorX, o.doorY, 0.2, ink, { flip, up: 1, weight: 850, stroke: acc, italic: true }); text(o.name.toUpperCase().slice(0, 16), o.doorX - 0.1, o.doorY + 0.15, 0.035, ink, { flip, up: 1, weight: 600 }); }
      text(tp[0], o.xF - (F ? 0.62 : 0.8), 0.235 + (F ? 0.1 : 0.0), F ? 0.08 : 0.07, (kind === 'wedge' ? lum(S.base) > 0.45 : lum(S.accent) > 0.45 && kind !== 'spear') ? '#111216' : '#f2f2ef', { flip, up: 1, weight: 750, max: F ? 0.75 : 0.62 });
      if (!F && o.style !== 'proto') text(tp[1], o.doorX, Math.min(o.sideY + 0.05, o.doorY + R0 + 0.075), 0.06, ink, { flip, up: 1, weight: 800, italic: true, max: 0.6, stroke: base });
      if (!F) text(tp[2], (o.xR - 0.4 + x0 + 0.38) / 2, o.sideY - 0.16, 0.055, ink, { flip, up: 1, weight: 700, max: Math.max(0.16, o.xR - 0.4 - x0 - 0.42), stroke: base }); else text(tp[2], o.xR + 0.2, o.sideY - 0.16, 0.055, ink, { flip, up: 1, weight: 700, max: 0.45, stroke: base });
      for (let i = 0; i < 3; i++) { g.fillStyle = [acc, '#f2f2ef', sec][i]; const dx = o.decalX ?? o.xF - 0.5; g.fillRect(dx - i * 0.14, 0.46, 0.12, 0.05); text(tp[5 + i].split(' ')[0], dx + 0.06 - i * 0.14, 0.485, 0.026, i === 1 ? '#111' : lum(i ? S.second : S.accent) > 0.45 ? '#111' : '#eee', { flip, up: 1, weight: 700, max: 0.1 }); }
    });
    top(() => {
      if (!F) { const z = 0, R1 = o.style === 'proto' ? 0.15 : Math.min(0.21, o.hoodW * 0.42); g.fillStyle = '#f2f2ef'; g.beginPath(); if (rd) g.arc(o.hoodX, z, R1, 0, 7); else g.rect(o.hoodX - R1 * 0.85, z - R1 * 1.25, R1 * 1.7, R1 * 2.5); g.fill(); text(num, o.hoodX, z, R1 * 1.12, '#121316', { rot: -Math.PI / 2, width: 80, weight: 850, max: R1 * 1.75 }); text(num, o.roofX, 0, 0.36, ink, { rot: Math.PI / 2, weight: 850, stroke: base }); }
      else text(num, o.hoodX, 0, 0.13, ink, { rot: -Math.PI / 2, weight: 850, stroke: base });
      if (!F) text(tp[4], o.hoodX + 0.42, 0, 0.085, ink, { rot: -Math.PI / 2, weight: 750, max: o.hoodW * 0.9, stroke: base }); text(tp[1], x0 + 0.24, 0, 0.12, ink, { rot: Math.PI / 2, weight: 800, max: 1.1, stroke: kind === 'wedge' ? acc : base });
    });
    ends(n => { text(n ? tp[4] : tp[0], 0, n ? 0.6 : o.rearY ?? 0.74, o.rearY && !n ? 0.05 : 0.06, ink, { flip: n, up: 1, weight: 750, max: 0.8, stroke: base }); });
  } else { // road cars on track days: small vinyl numbers
    side(flip => { text(num, o.doorX, o.doorY, 0.24, S.accent && kind !== 'plain' ? ink : ink, { flip, up: 1, weight: 800, width: 80 }); text(o.name.slice(0, 18), o.xF - 0.5, 0.86, 0.028, ink, { flip, up: 1, weight: 550 }); }); top(() => { if (o.style !== 'roadster') text(num, o.roofX, 0, 0.3, ink, { rot: Math.PI / 2, weight: 800, width: 80 }); });
  }
  const texture = new THREE.CanvasTexture(cv); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter; return { texture, charts };
}
let tyreTex: THREE.CanvasTexture | null = null;
/** Sidewall lettering, shared by every tyre. */
export function tyreTexture(): THREE.Texture | null {
  if (tyreTex || typeof document === 'undefined') return tyreTex; const c = document.createElement('canvas'); c.width = 1024; c.height = 64; const g = c.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 64); g.fillStyle = '#b8b8b8'; g.textBaseline = 'middle'; g.font = `italic 850 26px ${FONT}`; g.fillText('ORRIN', 60, 30); g.font = `600 16px ${FONT}`; g.fillText('CIRCUIT  R', 210, 31); g.font = `italic 850 26px ${FONT}`; g.fillText('ORRIN', 572, 30); g.font = `600 16px ${FONT}`; g.fillText('CONTACT  S2', 722, 31); g.globalAlpha = 0.35; g.fillRect(0, 60, 1024, 2);
  tyreTex = new THREE.CanvasTexture(c); tyreTex.wrapS = THREE.RepeatWrapping; tyreTex.anisotropy = 8; return tyreTex;
}
