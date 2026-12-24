// The tunnels, the cars and the labels, drawn over the Earth.
import { R, LAYERS } from './earth.js';
import { project } from './slice.js';

export const INK = '#2a1746';

export function roads(c, cam, w, h, trips, names, small, area, card) {
  const at = (x, y) => project(cam, w, h, x, y);
  const trace = (path) => { c.beginPath(); path.forEach((p, i) => { const q = at(p.x, p.y); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); };
  c.lineCap = c.lineJoin = 'round';
  // the names of the layers, wherever there's room for them clear of the tunnels
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `650 ${small ? 12 : 16}px "Familjen Grotesk Variable", sans-serif`;
  const busy = [trips.quickest, trips.straight].flatMap((t) => t.path.filter((_, i) => i % 24 === 0).map((p) => at(p.x, p.y)));
  for (const l of LAYERS) {
    if ((l.to - l.from) * cam.scale < 30) continue;
    const mid = l.from ? (l.from + l.to) / 2 : 0, m = c.measureText(l.name).width / 2 + 8;
    for (const turn of l.from ? [2.45, -2.45, Math.PI, 0.5, -0.5, 0.25, -0.25, 0] : [Math.PI]) {
      const p = at(mid * Math.sin(turn), mid * Math.cos(turn));
      if (p[0] < area.x + m || p[0] > area.x + area.w - m || p[1] < area.y + 12 || p[1] > area.y + area.h - 12) continue;
      if (busy.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < m + 6)) continue;
      const q = at(mid * Math.sin(turn + 0.01), mid * Math.cos(turn + 0.01));
      let lean = Math.atan2(q[1] - p[1], q[0] - p[0]);
      if (Math.abs(lean) > Math.PI / 2) lean += Math.PI;
      c.fillStyle = l.name.endsWith('mantle') ? '#fff3d2' : INK;
      const clear = card ? Math.hypot(Math.max(0, card.x - p[0], p[0] - card.x - card.w), Math.max(0, card.y - p[1], p[1] - card.y - card.h)) : 1e9;
      c.save(); c.globalAlpha = Math.min(1, Math.max(0, (clear - m * 0.8) / 24));
      c.translate(...p); if (l.from) c.rotate(lean); c.fillText(l.name, 0, 0); c.restore();
      break;
    }
  }
  const wide = small ? 7 : 10;
  for (const [trip, core] of [[trips.straight, '#ff9fb0'], [trips.quickest, '#ffffff']]) {
    trace(trip.path);
    c.strokeStyle = INK; c.lineWidth = wide; c.stroke();
    c.strokeStyle = core; c.lineWidth = wide * 0.45; c.stroke();
  }
  // the two places
  for (const [k, name] of names.entries()) {
    const p = trips.straight.path[k ? trips.straight.path.length - 1 : 0], q = at(p.x, p.y);
    c.font = `400 ${small ? 17 : 24}px "Bagel Fat One", sans-serif`;
    // above its city and a little outwards, but always on the screen
    const m = c.measureText(name).width, high = small ? 26 : 36, y = q[1] - (small ? 40 : 56);
    const x = Math.max(area.x + m / 2 + 14, Math.min(w - m / 2 - 14, q[0] + (k ? 1 : -1) * (small ? 8 : 18)));
    c.strokeStyle = INK; c.lineWidth = 3;
    c.beginPath(); c.moveTo(...q); c.lineTo(x + Math.max(-m / 2, Math.min(m / 2, (q[0] - x) * 0.6)), y); c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(...q, small ? 6 : 8, 0, 7); c.fill(); c.stroke();
    c.fillStyle = INK; c.beginPath(); c.roundRect(x - m / 2 - 10, y - high / 2, m + 20, high, high / 2); c.fill();
    c.fillStyle = '#fff'; c.fillText(name, x, y + 1);
  }
}

/** A car in a tunnel: a capsule along the track. */
export function car(c, cam, w, h, p, look, small) {
  const q = project(cam, w, h, p.x, p.y), n = project(cam, w, h, p.x + p.dx, p.y + p.dy), a = Math.atan2(n[1] - q[1], n[0] - q[0]);
  const l = small ? 24 : 34, b = small ? 13 : 18;
  c.save(); c.translate(...q); c.rotate(a);
  c.fillStyle = look; c.strokeStyle = INK; c.lineWidth = small ? 2.5 : 3.5;
  c.beginPath(); c.roundRect(-l / 2, -b / 2, l, b, b / 2); c.fill(); c.stroke();
  c.fillStyle = INK; c.beginPath(); c.roundRect(l * 0.02, -b * 0.24, l * 0.3, b * 0.48, b * 0.2); c.fill();
  c.restore();
  return q;
}

/** The aeroplane, on its way round the outside. */
export function plane(c, cam, w, h, angle, small) {
  const up = (km, t) => project(cam, w, h, (R + km) * Math.sin(t), (R + km) * Math.cos(t)), lift = 13 / cam.scale;
  const q = up(lift, angle), n = up(lift, angle + 0.001), a = Math.atan2(n[1] - q[1], n[0] - q[0]), s = small ? 0.8 : 1.1;
  c.save(); c.translate(...q); c.rotate(a); c.scale(s, s);
  c.fillStyle = INK;
  c.beginPath(); c.moveTo(15, 0); c.quadraticCurveTo(12, -3.4, 4, -3.4); c.lineTo(-3, -13); c.lineTo(-7, -13); c.lineTo(-3.5, -3.2); c.lineTo(-10, -2.6); c.lineTo(-13.5, -7.5); c.lineTo(-16, -7.5); c.lineTo(-14, 0); c.lineTo(-16, 7.5); c.lineTo(-13.5, 7.5); c.lineTo(-10, 2.6); c.lineTo(-3.5, 3.2); c.lineTo(-7, 13); c.lineTo(-3, 13); c.lineTo(4, 3.4); c.quadraticCurveTo(12, 3.4, 15, 0); c.closePath();
  c.strokeStyle = '#fff5e0'; c.lineWidth = 3; c.lineJoin = 'round'; c.stroke(); c.fill();
  c.restore();
  return q;
}
