// Draws a tunnel: air, smoke, road and a clay model of the car.
import { TUNNEL } from '../sim/tunnel.js';
import { VIEW } from '../sim/smoke.js';
import { shape, outline, LENGTH, WHEELS, CARGO } from '../sim/car.js';

export const RATIO = VIEW.w / VIEW.h;
export const CLAY = '#c4673c';

/** Metres to pixels for a tile at x, y, w wide. */
export function mapping(x, y, w) {
  const s = w / VIEW.w; // pixels per cell
  const m = s * TUNNEL.scale;
  return { m, X: (v) => x + (TUNNEL.nose - VIEW.x) * s + v * m, Y: (v) => y + VIEW.h * s - v * m, h: VIEW.h * s };
}

function trace(c, points, map) {
  c.beginPath();
  points.forEach(([px, py], i) => (i ? c.lineTo(map.X(px), map.Y(py)) : c.moveTo(map.X(px), map.Y(py))));
  c.closePath();
}

export function drawCar(c, genes, map, { detail = true, fill = null } = {}) {
  const body = shape(genes);
  const { m, X, Y } = map;
  trace(c, outline(body, detail ? 90 : 48), map);
  if (fill) { c.fillStyle = fill; c.fill(); return body; }
  const g = c.createLinearGradient(0, Y(1.7), 0, Y(0.1));
  g.addColorStop(0, '#e08a5b'); g.addColorStop(0.4, CLAY); g.addColorStop(1, '#8c4224');
  c.fillStyle = g;
  c.lineJoin = 'round';
  c.fill();
  c.save();
  c.clip();
  // side glass wherever the body rises above the waistline
  const waist = 0.88;
  c.beginPath();
  let open = false;
  for (let x = 1.3; x <= 3.35; x += 0.05) {
    const top = body.roof(x) - 0.1;
    if (top > waist + 0.06) { if (!open) { c.moveTo(X(x), Y(waist)); open = true; } c.lineTo(X(x), Y(top)); } else if (open) break;
    c.lastX = x;
  }
  if (open) c.lineTo(X(c.lastX), Y(waist));
  c.closePath();
  c.fillStyle = '#17323a';
  c.fill();
  c.strokeStyle = CLAY; c.lineWidth = m * 0.055;
  for (const x of [2.06, 2.72]) { c.beginPath(); c.moveTo(X(x), Y(waist - 0.02)); c.lineTo(X(x), Y(2)); c.stroke(); }
  c.strokeStyle = 'rgba(80, 32, 14, 0.45)'; c.lineWidth = Math.max(0.6, m * 0.014);
  c.beginPath(); c.moveTo(X(0), Y(0.52)); c.lineTo(X(LENGTH), Y(0.56)); c.stroke();
  for (const [x] of WHEELS) { c.fillStyle = 'rgba(20, 30, 32, 0.92)'; c.beginPath(); c.arc(X(x), Y(0.32), m * 0.385, 0, 7); c.fill(); }
  c.restore();
  for (const [x, r] of WHEELS) {
    c.fillStyle = '#14191b'; c.beginPath(); c.arc(X(x), Y(r), m * r, 0, 7); c.fill();
    c.fillStyle = '#aeb9ba'; c.beginPath(); c.arc(X(x), Y(r), m * r * 0.56, 0, 7); c.fill();
    c.fillStyle = '#5d6a6c'; c.beginPath(); c.arc(X(x), Y(r), m * r * 0.18, 0, 7); c.fill();
  }
  return body;
}

export function drawCargo(c, map) {
  c.save();
  c.setLineDash([map.m * 0.07, map.m * 0.05]);
  c.strokeStyle = '#ffe9a8'; c.lineWidth = Math.max(1, map.m * 0.022);
  c.font = `600 ${Math.max(11, map.m * 0.135)}px "Bricolage Grotesque Variable", sans-serif`;
  c.fillStyle = '#ffe9a8'; c.textAlign = 'center';
  for (const [a, b, h, name] of CARGO) {
    c.strokeRect(map.X(a), map.Y(h), (b - a) * map.m, (h - 0.24) * map.m);
    c.fillText(name, map.X((a + b) / 2), map.Y(h * 0.5 + 0.06));
  }
  c.restore();
}

export function drawRoad(c, x, w, map) {
  c.fillStyle = '#d9b44a';
  c.fillRect(x, map.Y(0) - Math.max(1, map.m * 0.03), w, Math.max(1, map.m * 0.03));
}
