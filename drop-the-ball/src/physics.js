// The ball, the bars, and what happens when they meet. Metres and seconds, seen from the front.
// Nothing in here knows about music: the ball is let go and this file finds out what it hits.

export const G = 9.81, MOON = 1.62;
export const BALL = 0.023, THICK = 0.02; // ball radius, bar thickness
export const BOUNCE = 0.86, FELT = 0.62; // share of the speed a hit gives back, on a metal bar and on a felt pad

export const at = (p, v, t, g = G) => ({ x: p.x + v.x * t, y: p.y + v.y * t - (g * t * t) / 2 });
export const speed = (v, t, g = G) => ({ x: v.x, y: v.y - g * t });

// a bar: middle (x, y), the way its top faces (nx, ny), its length
export const bar = (x, y, tilt, long, more = {}) => ({ x, y, tilt, nx: Math.sin(tilt), ny: Math.cos(tilt), long, bounce: BOUNCE, ...more });

// how far a point is from the bar, and the direction from the bar to it
export function gap(b, p) {
  const dx = p.x - b.x, dy = p.y - b.y, along = dx * b.ny - dy * b.nx, up = dx * b.nx + dy * b.ny;
  const a = along - Math.max(-b.long / 2, Math.min(b.long / 2, along)), u = up - Math.max(-THICK / 2, Math.min(THICK / 2, up)), d = Math.hypot(a, u);
  if (d === 0) return { d: Math.abs(up) - THICK / 2, nx: b.nx * Math.sign(up || 1), ny: b.ny * Math.sign(up || 1) };
  return { d, nx: (a * b.ny + u * b.nx) / d, ny: (-a * b.nx + u * b.ny) / d };
}

// a bounce with no spin and no grip: only the speed straight into the surface turns round
export function kick(v, nx, ny, bounce) {
  const into = v.x * nx + v.y * ny, k = (1 + bounce) * into;
  return { x: v.x - k * nx, y: v.y - k * ny };
}

const TICK = 1 / 1500;
const coming = (b, q, w) => { const n = gap(b, q); return n.d < BALL && w.x * n.nx + w.y * n.ny < 0; };

// the ball was clear of the bar at `was` and is touching it at `is`: find the moment between, and bounce
export function meet(b, p, v, was, is, g = G) {
  let lo = was, hi = is; for (let i = 0; i < 46; i++) { const m = (lo + hi) / 2; if (gap(b, at(p, v, m, g)).d < BALL) hi = m; else lo = m; }
  const c = at(p, v, lo, g), u = speed(v, lo, g), n = gap(b, c);
  return { s: lo, p: c, v: kick(u, n.nx, n.ny, b.bounce), hard: -(u.x * n.nx + u.y * n.ny) };
}

// one hop onto one bar, with the same arithmetic as drop() below
export function hop(b, p, v, g = G) { for (let k = 1; k < 9000; k++) if (coming(b, at(p, v, k * TICK, g), speed(v, k * TICK, g))) return meet(b, p, v, (k - 1) * TICK, k * TICK, g); return null; }

// Let the ball go and follow it until it lands in the cup or falls out of the picture.
// Returns every hit, and the arcs in between.
export function drop(run, { g = G, nudge = 0, most = 120 } = {}) {
  let p = { x: run.start.x + nudge, y: run.start.y }, v = { x: 0, y: 0 }, t = 0, end = 'lost';
  const arcs = [], hits = [], cup = run.cup, floor = cup.y - 1.2, bars = run.bars;
  walk: while (t < most) {
    arcs.push({ t, p, v });
    for (let k = 1; ; k++) {
      const s = k * TICK, q = at(p, v, s, g), w = speed(v, s, g);
      if (w.y < 0 && q.y <= cup.y && at(p, v, s - TICK, g).y > cup.y && Math.abs(q.x - cup.x) < cup.wide / 2 - BALL * 0.5) { t += s; end = 'cup'; break walk; }
      if (q.y < floor || t + s > most) { t += s; break walk; }
      const b = bars.find((b) => Math.abs(b.y - q.y) < 0.2 && Math.abs(b.x - q.x) < 0.2 && coming(b, q, w)); if (!b) continue;
      const m = meet(b, p, v, (k - 1) * TICK, k * TICK, g); t += m.s; p = m.p; v = m.v; hits.push({ t, bar: bars.indexOf(b), hard: m.hard, x: p.x, y: p.y });
      if (m.hard < 0.01 || hits.length > 900) break walk; // it has come to rest on a bar
      break;
    }
  }
  return { arcs, hits, end, time: t, g };
}

export function where(fall, t) { let i = fall.arcs.length - 1; while (i > 0 && fall.arcs[i].t > t) i--; const a = fall.arcs[i]; return at(a.p, a.v, Math.max(0, t - a.t), fall.g); }
