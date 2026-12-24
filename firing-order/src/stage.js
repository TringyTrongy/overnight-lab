// The dial and the two exhaust pipes. The pipes swell where a puff of gas is
// passing, and carry the colours that hot titanium turns.

const TINT = [[0, '#d3aa4b'], [0.12, '#b0643c'], [0.26, '#7a3e8c'], [0.42, '#2f5fc4'], [0.6, '#5aa5d6'], [0.82, '#aeb7be'], [1, '#b9c1c7']];
const STEP = 9; // pixels between points
export const PIPE = ['#e0301e', '#1c4bd6'];

/** Points along a pipe with their normals, evenly spaced, from a rough path. */
export function route(corners, bend) {
  const raw = [];
  // round every corner with a quadratic curve
  const add = (a) => raw.push(a);
  add(corners[0]);
  for (let i = 1; i < corners.length - 1; i++) {
    const [a, b, c] = [corners[i - 1], corners[i], corners[i + 1]];
    const toward = (q, r) => { const d = Math.hypot(q[0] - b[0], q[1] - b[1]) || 1, k = Math.min(r, d / 2) / d; return [b[0] + (q[0] - b[0]) * k, b[1] + (q[1] - b[1]) * k]; };
    const s = toward(a, bend), e = toward(c, bend);
    for (let k = 0; k <= 16; k++) { const t = k / 16, u = 1 - t; add([u * u * s[0] + 2 * u * t * b[0] + t * t * e[0], u * u * s[1] + 2 * u * t * b[1] + t * t * e[1]]); }
  }
  add(corners.at(-1));
  const step = STEP, out = [];
  let carry = 0, run = 0;
  for (let i = 1; i < raw.length; i++) {
    const [ax, ay] = raw[i - 1], [bx, by] = raw[i], d = Math.hypot(bx - ax, by - ay);
    if (d < 1e-6) continue;
    for (; carry <= d; carry += step) out.push({ x: ax + ((bx - ax) * carry) / d, y: ay + ((by - ay) * carry) / d, s: run + carry });
    carry -= d; run += d;
  }
  out.forEach((q, i) => { const a = out[Math.max(0, i - 2)], b = out[Math.min(out.length - 1, i + 2)], l = Math.hypot(b.x - a.x, b.y - a.y); q.nx = -(b.y - a.y) / l; q.ny = (b.x - a.x) / l; });
  out.length_ = run;
  return out;
}

export function drawPipe(c, path, radius, puffs, width) {
  const swell = path.map((q) => { let v = 0; for (const p of puffs) { const d = (q.s - p.s) / (radius * (q.s > p.s ? 0.85 : 1.5)); if (Math.abs(d) < 3.2) v += p.size * Math.exp(-d * d); } return Math.min(1.25, v); });
  const band = (from, to, style) => {
    c.beginPath();
    path.forEach((q, i) => { const r = radius * (1 + 0.52 * swell[i]) * from; c.lineTo(q.x + q.nx * r, q.y + q.ny * r); });
    for (let i = path.length - 1; i >= 0; i--) { const q = path[i], r = radius * (1 + 0.52 * swell[i]) * to; c.lineTo(q.x + q.nx * r, q.y + q.ny * r); }
    c.closePath(); c.fillStyle = style; c.fill();
  };
  const a = path[0], z = path.at(-1), far = Math.max(1, path.length_);
  // the tint follows the pipe closely enough as a radial gradient from its start
  const tint = c.createRadialGradient(a.x, a.y, 0, a.x, a.y, Math.min(far, Math.hypot(z.x - a.x, z.y - a.y)));
  for (const [t, col] of TINT) tint.addColorStop(t, col);
  c.save(); c.translate(0, radius * 0.5); band(-1, 1, 'rgba(20, 30, 38, 0.13)'); c.restore();
  band(-1, 1, tint);
  band(0.42, 1, 'rgba(12, 16, 30, 0.2)'); band(0.74, 1, 'rgba(12, 16, 30, 0.22)');
  band(-0.72, -0.36, 'rgba(255, 255, 255, 0.42)'); band(-0.62, -0.5, 'rgba(255, 255, 255, 0.6)');
  // hot gas, seen through the metal
  c.save(); c.globalCompositeOperation = 'lighter';
  for (const p of puffs) {
    const i = Math.round(p.s / STEP), q = path[i];
    if (!q) continue;
    const r = radius * 1.7, g = c.createRadialGradient(q.x, q.y, 0, q.x, q.y, r), heat = 0.95 * p.size * Math.max(0.25, 1 - p.s / (width * 1.2));
    g.addColorStop(0, `rgba(255, 214, 120, ${heat})`); g.addColorStop(0.5, `rgba(255, 130, 40, ${heat * 0.42})`); g.addColorStop(1, 'rgba(255, 90, 20, 0)');
    c.fillStyle = g; c.beginPath(); c.arc(q.x, q.y, r, 0, 7); c.fill();
  }
  c.restore();
}

export function drawDial(c, { x, y, r }, bangs, glow, hand, blur) {
  c.save(); c.translate(x, y);
  c.fillStyle = 'rgba(20, 30, 38, 0.13)'; c.beginPath(); c.arc(0, r * 0.05, r * 1.2, 0, 7); c.fill();
  c.fillStyle = '#f1f4f5'; c.beginPath(); c.arc(0, 0, r * 1.2, 0, 7); c.fill();
  c.strokeStyle = '#14181b'; c.lineWidth = Math.max(2, r * 0.016); c.beginPath(); c.arc(0, 0, r * 1.2, 0, 7); c.stroke();
  // two turns of the crank make one lap of the dial
  for (let d = 0; d < 720; d += 30) {
    const a = (d / 720) * 2 * Math.PI - Math.PI / 2, big = d % 180 === 0;
    c.strokeStyle = big ? '#14181b' : '#98a4ac'; c.lineWidth = big ? 2.5 : 1.5;
    c.beginPath(); c.moveTo(Math.cos(a) * r * (big ? 0.74 : 0.78), Math.sin(a) * r * (big ? 0.74 : 0.78)); c.lineTo(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82); c.stroke();
  }
  c.strokeStyle = '#c3ccd1'; c.lineWidth = Math.max(2, r * 0.02); c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke();
  // the hand, with a trail that lengthens as it speeds up
  const at = (hand / 720) * 2 * Math.PI - Math.PI / 2;
  const trail = c.createConicGradient(at - blur, 0, 0), part = blur / (2 * Math.PI);
  trail.addColorStop(0, 'rgba(20, 24, 27, 0)'); trail.addColorStop(part, 'rgba(20, 24, 27, 0.2)'); trail.addColorStop(Math.min(1, part + 0.001), 'rgba(20, 24, 27, 0)');
  c.strokeStyle = trail; c.lineWidth = r * 0.36; c.lineCap = 'butt';
  c.beginPath(); c.arc(0, 0, r, at - blur, at); c.stroke();
  c.strokeStyle = '#14181b'; c.lineWidth = Math.max(3, r * 0.028); c.lineCap = 'round';
  c.beginPath(); c.moveTo(Math.cos(at) * r * 0.8, Math.sin(at) * r * 0.8); c.lineTo(Math.cos(at) * r * 1.2, Math.sin(at) * r * 1.2); c.stroke();
  bangs.forEach(([d, pipe], i) => {
    const a = (d / 720) * 2 * Math.PI - Math.PI / 2, g = glow[i] ?? 0, px = Math.cos(a) * r, py = Math.sin(a) * r;
    const size = r * (0.105 + 0.05 * g);
    if (g > 0.02) { const h = c.createRadialGradient(px, py, 0, px, py, r * 0.36); h.addColorStop(0, `rgba(255, 190, 60, ${0.9 * g})`); h.addColorStop(1, 'rgba(255, 120, 20, 0)'); c.fillStyle = h; c.beginPath(); c.arc(px, py, r * 0.36, 0, 7); c.fill(); }
    c.fillStyle = PIPE[pipe]; c.beginPath(); c.arc(px, py, size, 0, 7); c.fill();
    c.fillStyle = `rgba(255, 240, 200, ${0.18 + 0.8 * g})`; c.beginPath(); c.arc(px, py, size * 0.48, 0, 7); c.fill();
  });
  c.restore();
}
