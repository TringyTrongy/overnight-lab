import { CELLS, ROWS, FINE } from './dust.js';
// each word is stretched to fill its line, so every side has ink in every row
export function mask(lines) {
  const W = CELLS * FINE, H = ROWS * FINE, c = new OffscreenCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true }), gap = lines.length > 1 ? FINE : 0, h = (H - gap * (lines.length - 1)) / lines.length; g.textBaseline = 'alphabetic';
  lines.forEach((w, i) => { g.font = '200px Anton, "Arial Black", Impact, sans-serif'; const t = w.toLocaleUpperCase(), m = g.measureText(t), x0 = -m.actualBoundingBoxLeft, x1 = m.actualBoundingBoxRight, top = m.actualBoundingBoxAscent, low = m.actualBoundingBoxDescent; if (x1 - x0 < 1 || top + low < 1) return; const ratio = (x1 - x0) / (top + low), most = W / h / Math.max(ratio, .01), sx = Math.min(W / (x1 - x0), h / (top + low) * 2.6), sy = h / (top + low); g.save(); g.translate((W - (x1 - x0) * sx) / 2 - x0 * sx, i * (h + gap) + top * sy); g.scale(sx, sy); g.fillText(t, 0, 0); g.restore(); });
  const d = g.getImageData(0, 0, W, H).data, o = new Uint8Array(W * H); for (let i = 0; i < o.length; i++) o[i] = d[i * 4 + 3] > 110 ? 1 : 0; return o;
}
