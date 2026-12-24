// The same race drawn flat, from the side, for browsers without 3D graphics.
import { CART } from './cart.js';
const SALT = '#dfe4f8', INK = '#0c1440', FLAME = '#ff4a1c', SUN = '#ffd02e';

export function flat(canvas) {
  const c = canvas.getContext('2d'), rib = Array.from({ length: 15 }, (_, i) => [0, i * 0.17]), dust = Array.from({ length: 90 }, (_, i) => [Math.sin(i * 91.7) * 0.5 + 0.5, Math.sin(i * 37.3) * 0.5 + 0.5]);
  let W = 1, H = 1, spin = 0, roll = 0, time = 0, lean = 1.5;
  return {
    size(w, h, ratio) { W = w; H = h; const d = Math.min(2, ratio); canvas.width = w * d; canvas.height = h * d; c.setTransform(d, 0, 0, d, 0, 0); },
    draw(s, dt, turn, blind) {
      const air = s.V - s.W, m = Math.min(H / 9.5, W / 9), land = H * 0.86, cx = W > H * 1.05 ? W * 0.4 : W * 0.46, X = (x) => cx + x * m, Y = (y) => land - y * m;
      spin += Math.min(s.V * CART.spin * s.pace, 17) * dt; roll += Math.min((s.V / 0.36) * s.pace, 26) * dt; time += dt;
      for (const d of dust) d[0] = (((d[0] - (air * dt * 3) / (W / m)) % 1) + 1) % 1;
      const want = Math.PI / 2 + Math.atan(air * Math.abs(air) * 0.35 + air * 0.4); lean += (want - lean) * (1 - Math.exp(-dt * 5));
      if (blind) return;
      c.clearRect(0, 0, W, H); c.lineCap = c.lineJoin = 'round';
      const far = H * 0.6;
      c.fillStyle = '#6f8df0'; c.beginPath(); c.moveTo(0, far);
      for (let i = -1; i < 14; i++) { const x = i * 130 - ((s.x * 0.6) % 130), k = i + Math.floor((s.x * 0.6) / 130); c.lineTo(x, far - 14 - 34 * (0.5 + 0.5 * Math.sin(k * 7.3))); c.lineTo(x + 65, far - 8 - 14 * (0.5 + 0.5 * Math.sin(k * 3.1))); }
      c.lineTo(W, far); c.fill();
      c.fillStyle = SALT; c.fillRect(0, far, W, H - far);
      c.strokeStyle = '#a9b6e8'; c.lineWidth = 2;
      for (let i = -2; i < 26; i++) { const x = i * 1.9 - (s.x % 1.9) - 14, k = Math.floor(s.x / 1.9) + i, y = land + 6 + (((k * 7) % 5 + 5) % 5) * ((H - land) / 6); c.beginPath(); c.moveTo(X(x), y); c.lineTo(X(x + 1.3), y + 5); c.stroke(); }
      // the balloon
      const bx = X((s.b - s.x) * 0.16), by = H * 0.42, r = H * 0.13;
      c.save(); c.translate(bx, by); c.beginPath(); c.moveTo(-r * 0.2, r * 1.35); c.bezierCurveTo(-r * 0.9, r * 0.6, -r, r * 0.2, -r, -r * 0.1); c.arc(0, -r * 0.1, r, Math.PI, 0); c.bezierCurveTo(r, r * 0.2, r * 0.9, r * 0.6, r * 0.2, r * 1.35); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.clip();
      c.fillStyle = FLAME; for (const k of [-0.86, -0.18, 0.5]) c.fillRect(k * r, -r * 2, r * 0.36, r * 4); c.fillStyle = SUN; c.fillRect(-r, r * 0.95, r * 2, r); c.restore();
      c.fillStyle = '#7a4a2a'; c.fillRect(bx - r * 0.13, by + r * 1.55, r * 0.26, r * 0.2);
      // dust, as long as the way it goes in a moment
      c.strokeStyle = 'rgba(43,80,230,.55)'; c.lineWidth = 2;
      for (const d of dust) { const y = H * 0.12 + d[1] * H * 0.8, l = Math.min(60, Math.abs(air) * 6) + 1; c.beginPath(); c.moveTo(d[0] * W, y); c.lineTo(d[0] * W + l, y); c.stroke(); }
      const line = (a, b, w, color) => { c.strokeStyle = color; c.lineWidth = w * m; c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); c.lineTo(X(b[0]), Y(b[1])); c.stroke(); };
      line([-1.75, 0.36], [-1.65, 3.2], 0.1, '#fff'); line([-1, 0.8], [-1.65, 3.2], 0.1, '#fff'); line([1, 1], [-1.25, 3.2], 0.08, '#fff');
      c.setLineDash([0, m * 0.2]); c.lineDashOffset = roll * m * 0.1; line([-1.5, 0.4], [-1.5, 3.2], 0.09, SUN); c.setLineDash([]);
      for (const k of [1, -1]) { const y = k * CART.radius * Math.cos(spin); line([-2.15, 3.2], [-2.15, 3.2 + y], 0.2, '#fff'); line([-2.15, 3.2 + y * 0.84], [-2.15, 3.2 + y], 0.2, FLAME); }
      line([-2.2, 3.2], [-1.3, 3.2], 0.2, INK);
      c.fillStyle = FLAME; c.beginPath(); c.ellipse(X(0.6), Y(0.75), 2.8 * m, 0.46 * m, 0, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(X(0.35), Y(1.32), 0.21 * m, 0, 7); c.fill();
      for (const x of [-1.75, 3]) { c.strokeStyle = INK; c.lineWidth = 0.09 * m; c.beginPath(); c.arc(X(x), Y(0.36), 0.32 * m, 0, 7); c.stroke(); for (let k = 0; k < 3; k++) { const a = roll + (k * Math.PI) / 3; line([x - 0.3 * Math.cos(a), 0.36 + 0.3 * Math.sin(a)], [x + 0.3 * Math.cos(a), 0.36 - 0.3 * Math.sin(a)], 0.04, '#fff'); } }
      line([3.1, 0.6], [3.5, 2.95], 0.055, INK);
      // the streamer hangs, or streams out on whichever side the air pushes it
      let x = 3.5, y = 2.9; c.strokeStyle = FLAME; c.lineWidth = 0.22 * m; c.lineCap = 'butt'; c.beginPath(); c.moveTo(X(x), Y(y));
      rib.forEach((_, i) => { const a = lean + Math.sin(time * 12 - i * 0.7) * Math.min(0.25, Math.abs(air) * 0.05); x += Math.cos(a) * 0.17; y -= Math.sin(a) * 0.17; c.lineTo(X(x), Y(y)); }); c.stroke();
    },
  };
}
