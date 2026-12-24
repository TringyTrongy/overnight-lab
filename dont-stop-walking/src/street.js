// A road with no lanes, no signal and no gaps, and one person walking across it. Metres and seconds.
// Everyone drives on the left. Each driver looks at where you'll be when they reach you, not where you are, and steers for the space you'll have left.
export const WIDE = 14, HALF = 7, PACE = 1.35, SEEN = 0.35, LONG = 90;
export const KINDS = {
  scooter: { l: 1.9, w: 0.75, v: 9.5, side: 2.0, stop: 6.5, share: 0.40 }, auto: { l: 2.7, w: 1.35, v: 8, side: 1.5, stop: 6, share: 0.24 }, car: { l: 4, w: 1.7, v: 10, side: 1.25, stop: 7, share: 0.2 }, bus: { l: 10.2, w: 2.45, v: 7.5, side: 0.6, stop: 5, share: 0.06 }, cycle: { l: 1.8, w: 0.6, v: 4.2, side: 1.2, stop: 3.5, share: 0.1 },
};
export const dice = (n) => () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function street(seed = 1, busy = 30) { // busy: vehicles a minute, each way
  const s = { t: 0, busy, rnd: dice(seed * 7919 + 11), cars: [], next: [0, 0], you: { c: -0.6, v: 0, go: false, hurry: 1 }, old: [], brakes: 0, horns: 0, hit: null, id: 0, news: [] }; for (let i = 0; i < 5; i++) s.rnd(); for (let t = 0; t < 26; t += 1 / 20) step(s, 1 / 20, true); s.t = 0; s.old = []; s.brakes = s.horns = 0; s.news = []; return s;
}
// dir 0 is the near half, coming from the right. dir 1 is the far half, coming from the left.
function arrive(s, dir) {
  let r = s.rnd(), kind = 'scooter'; for (const [k, q] of Object.entries(KINDS)) { if ((r -= q.share) < 0) { kind = k; break; } } const K = KINDS[kind], lo = dir * HALF + K.w / 2 + 0.25, hi = (dir + 1) * HALF - K.w / 2 - 0.25;
  for (let n = 0; n < 4; n++) { const c = lo + s.rnd() * (hi - lo); if (s.cars.every((o) => o.dir !== dir || o.x - (o.l + K.l) / 2 > -LONG + 3 || Math.abs(o.c - c) > (o.w + K.w) / 2 + 0.25)) { s.cars.push({ id: ++s.id, kind, dir, ...K, x: -LONG, c, aim: c, home: c, vc: 0, want: K.v * (0.85 + s.rnd() * 0.3), v: K.v * 0.9, a: 0, think: 0, tone: s.rnd(), late: 0 }); return true; } } return false;
}
// x is how far along its own way each one has come. You cross at x = 0 on both sides.
function look(s, me, you) { // choose where to be, and how hard to brake
  const lo = me.dir * HALF + me.w / 2 + 0.15, hi = (me.dir + 1) * HALF - me.w / 2 - 0.15, near = []; for (const o of s.cars) if (o !== me && o.dir === me.dir && o.x > me.x - 1 && o.x - me.x < 32) near.push(o);
  const dy = -me.x, seeYou = you.c > -0.9 && you.c < WIDE + 0.3 && dy > -me.l / 2 && dy < 55; let best = null;
  for (let k = -6; k <= 6; k++) {
    const aim = clamp(me.c + k * 0.45, lo, hi), at = (t) => me.c + clamp(aim - me.c, -me.side * t, me.side * t); let cost = Math.abs(aim - me.home) * 0.05 + Math.abs(aim - me.aim) * 0.12, room = 99, gap = 99, slow = 0;
    for (const o of near) { const d = o.x - me.x - (o.l + me.l) / 2, dv = Math.max(0.3, me.v - o.v), t = clamp(d / dv, 0, 3), m = Math.abs(at(Math.min(t, 1.2)) - (o.c + o.vc * Math.min(t, 1.2))) - (o.w + me.w) / 2; if (d < -0.3 && o.x < me.x + (o.l + me.l) / 2) { if (m < 0.12) cost += 30 * (0.15 - m); continue; } if (m < 0.2) { if (d < gap) { gap = d; slow = o.v; } cost += clamp((me.want - o.v) * 0.25, 0, 3) * clamp(1.5 - d / 25, 0, 1.2) + (0.2 - m) * 3 / (1 + t); } }
    if (seeYou) { const v = Math.max(me.v, 1.5), t0 = Math.max(0, (dy - me.l / 2 - 0.25) / v), t1 = (dy + me.l / 2 + 0.2) / v; let m = 99; for (let j = 0; j <= 4; j++) { const t = t0 + ((t1 - t0) * j) / 4; m = Math.min(m, Math.abs(at(t) - (you.c + you.v * t)) - me.w / 2 - 0.27); } room = m; if (m < 0.9) cost += (0.9 - m) * (0.9 - m) * 9 / (0.4 + t0 * 0.6); }
    if (!best || cost < best.cost) best = { cost, aim, room, gap, slow };
  } return best;
}
export function step(s, dt, quiet = false) {
  s.t += dt; const y = s.you; y.v += ((y.go ? PACE * y.hurry : 0) - y.v) * (1 - Math.exp(-dt / 0.12)); if (Math.abs(y.v) < 0.01) y.v = 0; y.c += y.v * dt; s.old.push({ t: s.t, c: y.c, v: y.v }); while (s.old.length > 2 && s.old[1].t <= s.t - SEEN) s.old.shift();
  const o = s.old[0], seen = { c: o.c + o.v * (s.t - o.t), v: o.v }; // what drivers think you're doing: a third of a second old
  for (const dir of [0, 1]) { s.next[dir] -= dt; if (s.next[dir] <= 0) s.next[dir] = arrive(s, dir) ? (-Math.log(1 - s.rnd() * 0.97) * 60) / s.busy : 0.3; }
  // Nobody drives through anybody. If two get too close side by side, the lighter one gives way. If one's too close behind, it drops back.
  for (const m of s.cars) { m.nudge = 0; m.drop = false; } for (let i = 0; i < s.cars.length; i++) for (let j = i + 1; j < s.cars.length; j++) { const p = s.cars[i], q = s.cars[j]; if (p.dir !== q.dir) continue; const dx = q.x - p.x, along = (p.l + q.l) / 2 + 0.25 - Math.abs(dx); if (along <= 0) continue; const dc = q.c - p.c || 0.01, over = (p.w + q.w) / 2 + 0.16 - Math.abs(dc); if (over <= 0) continue; const back = dx > 0 ? p : q, big = p.l * p.w, small = q.l * q.w, k = small / (big + small), way = Math.sign(dc), go = Math.min(2.2, over * 5); p.nudge -= way * go * k; q.nudge += way * go * (1 - k); if (over > 0.12 && Math.abs(dx) > 0.4) back.drop = true; }
  for (const m of s.cars) {
    if ((m.think -= dt) <= 0) { m.think = 0.12; const p = look(s, m, quiet ? { c: -9, v: 0 } : seen); m.aim = p.aim; m.p = p; }
    if (y.c > 0 && y.c < WIDE && m.x > -9 && m.x < m.l && m.nudge * (y.c - m.c) > 0 && Math.abs(y.c - m.c) < m.w / 2 + 1.1) { m.nudge = 0; } // but never into you
    const p = m.p, side = clamp((m.aim - m.c) * 2.2, -m.side, m.side) * clamp(m.v / 3, 0, 1); m.vc += (side - m.vc) * (1 - Math.exp(-dt / 0.18)); m.c = clamp(m.c + (m.vc + m.nudge) * dt, m.dir * HALF + m.w / 2 + 0.05, (m.dir + 1) * HALF - m.w / 2 - 0.05);
    // Keep off the one in front.
    let a = 1.6 * (1 - (m.v / m.want) ** 4); if (p.gap < 60) { const want = 0.7 + m.v * 0.45 + (m.v * (m.v - p.slow)) / (2 * Math.sqrt(1.6 * 2.6)); a = Math.min(a, 1.6 * (1 - (Math.max(0.1, want) / Math.max(0.2, p.gap)) ** 2)); }
    if (m.drop) a = Math.min(a, m.v > 1.5 ? -3.2 : -0.5);
    // And for you, leave it late. Most of the time you'll have moved.
    const d = -m.x - m.l / 2 - 0.55; if (p.room < 0.3 && d > -0.4 && m.x < 0) { const need = (m.v * m.v) / (2 * Math.max(0.15, d)); if (need > 1.8 || d < 2.5) { a = Math.min(a, -need * 1.08); if (!quiet && !m.honk && need > 2.3) { m.honk = s.t; s.horns++; s.news.push(['horn', m]); } } }
    m.a = clamp(a, -m.stop, 2); if (m.a < -4.4 && m.v > 2 && p.room < 0.12) { if (!m.hard && !quiet) { m.hard = true; s.brakes++; s.news.push(['brake', m]); } } m.v = Math.max(0, m.v + m.a * dt); m.x += m.v * dt;
    if (!quiet && !s.hit && y.c > 0 && y.c < WIDE && Math.abs(m.x) < m.l / 2 + 0.16 && Math.abs(m.c - y.c) < m.w / 2 + 0.17 && m.v > 1.2) { s.hit = m; s.news.push(['hit', m]); }
    if (!quiet && Math.abs(m.x) < m.l / 2 + 0.2) { const g = Math.abs(m.c - y.c) - m.w / 2 - 0.2; m.miss = Math.min(m.miss ?? 99, g); if (m.v > 2 && g < (s.close ?? 99)) { s.close = Math.max(0, g); s.closest = m; } }
  }
  s.cars = s.cars.filter((m) => m.x < LONG); return s;
}
