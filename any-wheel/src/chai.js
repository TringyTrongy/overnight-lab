// A glass of chai on a moving cart. The tea leans, slops and spills. Lengths are in wheel sizes, about 35 cm.
const G = 28;
export function chai() {
  let lean = 0, rush = 0, full = 0.8, drops = [], old = null, still = 0, spilt = 0, owed = 0;
  return {
    get lean() { return lean; }, get full() { return full; }, get drops() { return drops; }, get spilt() { return spilt; },
    refill() { full = 0.8; spilt = 0; drops = []; old = null; lean = rush = 0; },
    /** at: where the glass stands and how it tilts. */
    move(at, dt) {
      if (dt <= 0) return;
      let ax = 0, ay = 0;
      if (old) { const vx = (at.x - old.x) / dt, vy = (at.y - old.y) / dt; if (old.vx !== undefined) { ax = Math.max(-90, Math.min(90, (vx - old.vx) / dt)); ay = Math.max(-90, Math.min(90, (vy - old.vy) / dt)); } old = { x: at.x, y: at.y, vx, vy }; } else old = { x: at.x, y: at.y };
      const want = Math.atan2(-ax * 2.4, Math.max(6, G + ay * 0.4)) - at.tilt * 1.6, jolt = Math.max(0, Math.abs(ay) - 5);
      // the tea swings like a pendulum, and every jolt gives it a shove
      rush += ((want - lean) * 95 - rush * 2.2 + (rush >= 0 ? 1 : -1) * jolt * 1.5) * dt; lean = Math.max(-1, Math.min(1, lean + rush * dt));
      const edge = full + Math.abs(Math.tan(lean)) * 0.36;
      if (edge > 1 && full > 0.06) {
        const lost = Math.min(full - 0.05, (edge - 1) * 2.6 * dt); full -= lost; spilt += lost; owed += lost * 420;
        const way = Math.sign(lean) || 1; while (owed >= 1) { owed--; drops.push({ x: at.x + way * 0.3, y: at.y + 1.05, vx: old.vx + way * (0.4 + Math.random() * 2.2), vy: Math.max(-1, old.vy) + 1.5 + Math.random() * 4.5, r: 0.04 + Math.random() * 0.06 }); }
      }
      const calm = Math.abs(ax) + Math.abs(ay) < 3; still = calm ? still + dt : 0; if (still > 1.6 && full < 0.8) full = Math.min(0.8, full + dt * 0.7);
      for (const d of drops) { d.vy -= G * dt; d.x += d.vx * dt; d.y += d.vy * dt; } drops = drops.filter((d) => d.y > -4).slice(-160);
    },
  };
}
