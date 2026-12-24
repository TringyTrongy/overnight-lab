// The same picture on a plain canvas, for browsers without 3D graphics.
import { BALL, THICK, where } from './physics.js';
import { WALL, NIGHT, color } from './looks.js';

export function flat(canvas) {
  const c = canvas.getContext('2d'); let W = 1, H = 1, D = 1, run = null, fall = null;
  return {
    size(w, h, dpr) { W = w; H = h; D = dpr; canvas.width = w * dpr; canvas.height = h * dpr; },
    build(next) { run = next; fall = null; },
    follow(next) { fall = next; },
    draw({ t, grown, view, dark }) {
      const u = H / view.high, X = (x) => W / 2 + (x - view.x) * u + (view.side || 0) * W, Y = (y) => H / 2 - (y - view.y) * u + (view.shift || 0) * H;
      c.setTransform(D, 0, 0, D, 0, 0); c.fillStyle = dark > 0.5 ? NIGHT : WALL; c.fillRect(0, 0, W, H);
      const s = 0.05 * u; if (s > 9) { c.fillStyle = 'rgba(60,35,140,.35)'; for (let x = X(Math.ceil((view.x - W / u) / 0.05) * 0.05); x < W + s; x += s) for (let y = Y(Math.ceil((view.y + view.high) / 0.05) * 0.05); y < H + s; y += s) if (x > -s && y > -s) { c.beginPath(); c.arc(x, y, s * 0.09, 0, 7); c.fill(); } }
      if (fall && t >= 0) { c.fillStyle = '#fff'; for (let i = 0; i * fall.beat < Math.min(t, fall.time); i++) { const p = where(fall, i * fall.beat); c.beginPath(); c.arc(X(p.x), Y(p.y), Math.max(1, 0.004 * u), 0, 7); c.fill(); } }
      run.bars.forEach((b, i) => {
        if (grown < i * (0.9 / Math.max(12, run.bars.length))) return; let glow = 0; if (fall && t >= 0) for (const h of fall.of[i] || []) if (h <= t) glow = Math.max(glow, Math.exp((h - t) * 5));
        c.save(); c.translate(X(b.x), Y(b.y)); c.rotate(b.tilt); const w = b.long * u, h = THICK * u; c.fillStyle = 'rgba(40,20,110,.3)'; c.beginPath(); c.roundRect(-w / 2 + h * 0.8, -h / 2 + h * 1.4, w, h, h * 0.3); c.fill(); c.fillStyle = color(b.note); c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, h * 0.3); c.fill(); if (glow > 0.02 && b.note !== null) { c.fillStyle = `rgba(255,255,255,${glow * 0.8})`; c.fill(); } c.restore();
      });
      const k = run.cup; if (grown > 0) { c.fillStyle = '#ff5a4d'; c.beginPath(); c.moveTo(X(k.x - 0.078), Y(k.y)); c.lineTo(X(k.x + 0.078), Y(k.y)); c.lineTo(X(k.x + 0.045), Y(k.y - 0.086)); c.lineTo(X(k.x - 0.045), Y(k.y - 0.086)); c.fill(); }
      const p = !fall || t < 0 ? run.start : where(fall, Math.min(t, fall.time)); if (t < 0 || !fall || t < fall.time || fall.end !== 'cup') { c.fillStyle = '#ffc93c'; c.strokeStyle = '#8a5200'; c.lineWidth = 1.5; c.beginPath(); c.arc(X(p.x), Y(p.y), BALL * u, 0, 7); c.fill(); c.stroke(); }
    },
  };
}
