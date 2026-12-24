// The ball from above in the oncoming air: a sketch of why it swings. Up the screen is the way it flies.
import { flipped, side } from './ball.js';
const GOLD = '#ffc53d', ICE = '#8fe6ff';

/** Draws the smoke, and lets you turn the ball. The off side is on the right, as you see it from behind the stumps. */
export function air(canvas, turned) {
  const c = canvas.getContext('2d'); let W = 1, H = 1, R = 1, lean = 0, was = 0;
  const lines = 10;
  function size() { const d = Math.min(2, devicePixelRatio || 1), b = canvas.getBoundingClientRect(); if (!b.width) return; W = b.width; H = b.height; canvas.width = W * d; canvas.height = H * d; c.setTransform(d, 0, 0, d, 0, 0); R = Math.min(W * 0.17, H * 0.2); }
  // From behind the stumps the ball comes at you, so here it flies down the screen and the air goes up past it.
  /** Where a smoke line is at height y. In front it parts as it would round any disc. Behind, both sides lean with the wake. */
  function lineAt(b, y, tip) {
    const way = b < 0 ? -1 : 1, a = Math.abs(b), wide = (a + Math.sqrt(a * a + 4 * R * R)) / 2;
    if (y >= 0) { let x = Math.max(a, 0.001); for (let i = 0; i < 24; i++) { const r2 = x * x + y * y; x += (a - x * (1 - (R * R) / r2)) * 0.5; if (x < 0) x = 0; const least = y < R ? Math.sqrt(R * R - y * y) * 1.03 : 0; if (x < least) x = least; } return way * x; }
    const past = -y, ease = 1 - Math.exp(-past / (R * 1.4)), x = way * (wide + (Math.sqrt(a * a + R * R * 0.62) - wide) * ease) + tip * R * 1.5 * (Math.sqrt(1 + (past / (R * 1.2)) ** 2) - 1);
    const least = past < R ? Math.sqrt(R * R - y * y) * 1.03 : 0; return way * Math.max(way * x, least);
  }
  function frame(now, seam, ball, v) {
    const dt = Math.max(0, Math.min(0.05, (now - was) / 1000)); was = now; if (W < 2) size();
    const cs = side(v, seam, ball), k = flipped(v, ball); lean += (cs * 1.5 - lean) * (1 - Math.exp(-dt * 6));
    c.clearRect(0, 0, W, H); const X = W / 2, Y = H * 0.6;
    const tip = -lean * 1.9;
    // the wake: slow, churning air. It's thrown to one side, and the ball is pushed to the other.
    c.fillStyle = 'rgba(255,241,218,.13)'; c.beginPath(); for (let y = 0; y > -Y - 9; y -= 6) c.lineTo(X + lineAt(-0.01, y, tip), Y + y); for (let y = -Y - 9; y < 0; y += 6) c.lineTo(X + lineAt(0.01, y, tip), Y + y); c.fill();
    c.strokeStyle = 'rgba(255,241,218,.6)'; c.lineWidth = 1.6;
    for (let i = 0; i < 6; i++) { const q = (now / 1100 + i / 6) % 1, y = -R * 1.25 - q * (Y - R), mid = (lineAt(-0.01, y, tip) + lineAt(0.01, y, tip)) / 2; c.globalAlpha = 1 - q; c.beginPath(); c.arc(X + mid + Math.sin(i * 2.4) * R * 0.42, Y + y, R * (0.13 + q * 0.12), now / 160 + i, now / 160 + i + 4.6); c.stroke(); }
    c.globalAlpha = 1;
    for (let i = 0; i < lines; i++) {
      const b = ((i + 0.5 - lines / 2) / (lines / 2)) * W * 0.5; c.beginPath(); for (let y = H - Y + 4; y > -Y - 9; y -= 4) c.lineTo(X + lineAt(b, y, tip), Y + y);
      c.strokeStyle = 'rgba(255,241,218,.3)'; c.lineWidth = 2; c.stroke(); c.setLineDash([14, 40]); c.lineDashOffset = (-now / 9) % 540 + i * 23; c.strokeStyle = 'rgba(255,241,218,.85)'; c.stroke(); c.setLineDash([]);
    }
    // the ball
    c.save(); c.translate(X, Y); c.fillStyle = '#fffaf0'; c.beginPath(); c.arc(0, 0, R, 0, 7); c.fill();
    c.rotate((seam * -Math.PI) / 180);
    if (ball === 'old') { const s = seam >= 0 ? -1 : 1; c.save(); c.beginPath(); c.arc(0, 0, R, 0, 7); c.clip(); c.fillStyle = '#b3936a'; c.fillRect(s < 0 ? -R : 0, -R, R, 2 * R); c.fillStyle = '#7d6243'; for (let i = 0; i < 46; i++) { const a = Math.sin(i * 12.9) * 999, b = Math.sin(i * 7.7) * 999; c.fillRect(s * (0.06 + 0.9 * (a - Math.floor(a))) * R, (2 * (b - Math.floor(b)) - 1) * R, 3, 3); } c.restore(); }
    c.fillStyle = '#1f7a4d'; c.fillRect(-R * 0.09, -R * 0.995, R * 0.18, R * 1.99); c.strokeStyle = '#fffaf0'; c.lineWidth = Math.max(1.2, R * 0.03); for (let y = -0.92; y < 0.95; y += 0.13) for (const x of [-0.05, 0.05]) { c.beginPath(); c.moveTo(x * R - R * 0.025, y * R); c.lineTo(x * R + R * 0.025, y * R + R * 0.05); c.stroke(); }
    c.restore();
    // the push it gets
    if (Math.abs(cs) > 0.02) { const s = Math.sign(cs), n = R * (0.45 + Math.abs(cs) * 3.4), x0 = X + s * R * 1.22; c.strokeStyle = c.fillStyle = k > 0.5 ? ICE : GOLD; c.lineWidth = R * 0.17; c.lineCap = 'butt'; c.beginPath(); c.moveTo(x0, Y); c.lineTo(x0 + s * n, Y); c.stroke(); c.beginPath(); c.moveTo(x0 + s * (n + R * 0.34), Y); c.lineTo(x0 + s * n, Y - R * 0.24); c.lineTo(x0 + s * n, Y + R * 0.24); c.fill(); }
  }
  let grip = null;
  canvas.addEventListener('pointerdown', (e) => { grip = [e.clientX, turned()]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (grip) turned(Math.max(-45, Math.min(45, Math.round(grip[1] + (e.clientX - grip[0]) * 0.45)))); });
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { grip = null; });
  new ResizeObserver(size).observe(canvas); size();
  return frame;
}
