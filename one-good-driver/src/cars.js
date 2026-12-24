// The road and the cars, seen from above.
import { ROAD, CARS, LENGTH, YOU } from './ring.js';

const PAINT = ['#ffffff', '#1f7fa3', '#3d9450', '#d1402f', '#e9c98a', '#4a6fa5', '#a23a5c', '#ea8a24', '#4fa39c', '#b9b09c', '#8a6bb0'];

export function drawRoad(c, view, ring, braking) {
  const { x: X, y: Y, road, width } = view;
  c.clearRect(0, 0, view.w, view.h);
  c.beginPath(); c.arc(X, Y, road, 0, 7);
  c.strokeStyle = '#30241f'; c.lineWidth = width; c.stroke();
  c.beginPath(); c.arc(X, Y, road - width / 2, 0, 7); c.fillStyle = '#fff2cf'; c.fill();
  c.lineWidth = Math.max(1, width * 0.045);
  for (const r of [road + width * 0.42, road - width * 0.42]) { c.strokeStyle = 'rgba(255, 242, 207, 0.55)'; c.beginPath(); c.arc(X, Y, r, 0, 7); c.stroke(); }
  const m = (2 * Math.PI * road) / ROAD; // pixels per metre
  for (let i = CARS - 1; i >= 0; i--) {
    const a = ((ring.x[i] - LENGTH / 2) / ROAD) * 2 * Math.PI - Math.PI / 2;
    c.save();
    c.translate(X + road * Math.cos(a), Y + road * Math.sin(a));
    c.rotate(a + Math.PI / 2);
    car(c, LENGTH * m, Math.min(width * 0.56, 2.7 * m), i === YOU ? PAINT[0] : PAINT[1 + ((i * 7) % (PAINT.length - 1))], braking[i], i === YOU);
    c.restore();
  }
}

function car(c, l, w, paint, brake, you) {
  if (you) { c.fillStyle = 'rgba(255, 255, 255, 0.28)'; box(c, -l / 2 - w * 0.42, -w * 0.92, l + w * 0.84, w * 1.84, w * 0.7); }
  c.fillStyle = 'rgba(0, 0, 0, 0.35)'; box(c, -l / 2 + w * 0.08, -w / 2 + w * 0.12, l, w, w * 0.3);
  if (brake > 0.02) {
    const g = c.createRadialGradient(-l / 2, 0, 0, -l / 2, 0, w * 1.5);
    g.addColorStop(0, `rgba(255, 60, 40, ${0.85 * brake})`); g.addColorStop(1, 'rgba(255, 60, 40, 0)');
    c.fillStyle = g; c.fillRect(-l / 2 - w * 1.5, -w * 1.5, w * 2, w * 3);
  }
  c.fillStyle = paint; box(c, -l / 2, -w / 2, l, w, w * 0.3);
  c.fillStyle = '#1b2529'; box(c, l * 0.06, -w * 0.4, l * 0.17, w * 0.8, w * 0.12); // windscreen
  box(c, -l * 0.36, -w * 0.36, l * 0.1, w * 0.72, w * 0.1);
  c.fillStyle = brake > 0.1 ? '#ff5a3c' : '#8a1f1a';
  c.fillRect(-l / 2, -w * 0.42, l * 0.05, w * 0.24); c.fillRect(-l / 2, w * 0.18, l * 0.05, w * 0.24);
}

function box(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); }
