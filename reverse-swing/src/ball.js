// A cricket ball in flight. Metres, seconds, kilograms. x is to the off side, y up, s down the pitch.

const MASS = 0.156, WIDE = 0.0716, AREA = (Math.PI * WIDE * WIDE) / 4, AIR = 1.2, STICKY = 1.5e-5, G = 9.81;
export const STUMPS = 18.9, CREASE = 17.7, HAND = 2.1; // from the bowler's hand to the stumps and to the batter's line, and how high he lets go

/** What wind tunnels say about each ball. The sources are in the README. */
export const BALLS = {
  new: { name: 'New', turn: 1.87e5, sharp: 0.022, swing: 0.3, reverse: -0.08 },
  old: { name: 'Old, one side rough', turn: 1.5e5, sharp: 0.05, swing: 0.29, reverse: -0.22 },
};

export const reynolds = (v) => (v * WIDE) / STICKY;

/** How far the ball has gone over to reverse swing: 0 is ordinary, 1 is fully reversed. */
export const flipped = (v, ball) => 1 / (1 + Math.exp(-(reynolds(v) / BALLS[ball].turn - 1) / (BALLS[ball].sharp / 2.2)));

/** Sideways push, as a share of the push of the oncoming air. Seam in degrees: positive points to the off side. */
export function side(v, seam, ball) {
  const b = BALLS[ball], a = Math.abs(seam), k = flipped(v, ball);
  // most of the effect is there by 10 degrees, and it fades slowly past 20
  const angle = Math.tanh(a / 6) * (1 - 0.0045 * Math.max(0, a - 18));
  return Math.sign(seam) * angle * (b.swing * (1 - k) + b.reverse * k);
}

const DRAG = 0.42;

/** One ball: aimed at middle stump, landing on a good length. */
export function bowl(kmh, seam, ball, length = 13.2) {
  const v0 = kmh / 3.6, dt = 0.001;
  const run = (drop, full) => {
    let x = 0, y = HAND, s = 0, vx = 0, vy = -v0 * Math.sin(drop), vs = v0 * Math.cos(drop), t = 0, landed = null, line = null;
    const path = [{ x, y, s, t, k: flipped(v0, ball) }];
    while (s < STUMPS + 2.6 && t < 3) {
      const v = Math.hypot(vx, vy, vs), q = (0.5 * AIR * AREA * v) / MASS, c = landed ? 0 : side(v, seam, ball);
      // drag along the path, swing across it
      vx += (-DRAG * q * vx + c * q * vs) * dt; vs += (-DRAG * q * vs - c * q * vx) * dt; vy += (-G - DRAG * q * vy) * dt;
      x += vx * dt; y += vy * dt; s += vs * dt; t += dt;
      if (!landed && y < WIDE / 2) { landed = { s, x, t, v, k: flipped(v, ball) }; if (!full) return landed; y = WIDE / 2; vy = -vy * 0.62; vs *= 0.88; vx *= 0.88; }
      if (!line && s >= CREASE) line = { x, y, t, v: Math.hypot(vx, vy, vs) };
      if (full && path.length * 0.004 <= t) path.push({ x, y, s, t, k: landed ? landed.k : flipped(v, ball) });
    }
    return full ? { path, landed, line, time: t } : { s };
  };
  // find the downward angle that lands it where we want
  let lo = -0.25, hi = 0.4;
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (run(m, false).s > length) lo = m; else hi = m; }
  const r = run((lo + hi) / 2, true);
  return { ...r, kmh, seam, ball, swing: r.line.x };
}
