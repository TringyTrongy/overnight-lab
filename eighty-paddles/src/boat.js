// One snake boat, eighty paddlers, and the person pounding out the beat. Metres, seconds, kilograms, newtons.
export const PAIRS = 40, CREW = PAIRS * 2, SEAT = 0.78, AHEAD = 0.9, LONG = 38.4, WIDE = 1.5, MASS = 9400, DRAG = 118, REACH = 0.64, BLADE = 28, SOUND = 343, MISS = 0.9, SNAG = 0.3, COURSE = 500, TAU = Math.PI * 2;
const wrap = (x) => x - TAU * Math.round(x / TAU);
export const dice = (seed) => { let s = (seed * 7919) % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
const bell = (r) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(TAU * r());

export function boat(seed = 1) {
  const r = dice(seed), b = { x: 0, v: 0, t: 0, going: false, beat: { last: null, gap: 0.9, at: 0, on: 0, n: 0 }, phase: new Float64Array(CREW), pace: new Float64Array(CREW), quick: new Float64Array(CREW), own: new Float64Array(CREW), top: new Float64Array(CREW), miss: new Float64Array(CREW), wet: new Uint8Array(CREW), fresh: 1, push: 0, clash: 0, clashes: 0, r };
  // Everyone is a little different: how fast they pick up a new beat, and where in the beat they feel it, and how fast their arms will go.
  for (let i = 0; i < CREW; i++) { b.phase[i] = -0.9 + bell(r) * 0.12; b.quick[i] = 0.45 + r() * 1.3; b.own[i] = bell(r) * 0.09; b.top[i] = ((133 + bell(r) * 8) / 60) * TAU; } return b;
}
export const seat = (i) => ((i >> 1) - (PAIRS - 1) / 2) * SEAT + AHEAD; // even numbers sit on the left, odd on the right, stern first
export const blade = (b, i) => seat(i) + REACH * Math.cos(b.phase[i]); // in the water from 0 (reaching forward) to pi (level with the hip)

// The pole comes down on the deck. The crew goes by when it falls, and by the gap since the last one.
export function pound(b, t) {
  const k = b.beat; if (!b.going) { b.going = true; k.at = 0; k.last = t; k.on = 1; k.n = 1; for (let i = 0; i < CREW; i++) b.pace[i] = TAU / k.gap; return; }
  const gap = t - k.last; if (gap < 0.16) return; k.last = t; k.n++; if (gap < 1.9) k.gap += (Math.max(0.3, Math.min(1.4, gap)) - k.gap) * (k.n < 4 ? 0.8 : 0.45);
  k.at -= wrap(k.at) * 0.6; k.on = 1;
}

export function row(b, dt) {
  b.t += dt; const k = b.beat; let sum = 0, clash = 0, work = 0;
  if (b.going) {
    const quiet = b.t - k.last; if (quiet > k.gap * 1.6) k.on *= Math.exp(-dt * 1.6); k.at += (TAU / k.gap) * dt; const tired = 1 - b.fresh;
    for (let i = 0; i < CREW; i++) {
      // The sound of the pole takes a moment to run down the boat: about 50 thousandths of a second from the middle to either end.
      const late = (Math.abs(seat(i)) / SOUND) * (TAU / k.gap), row1 = i >> 1, side = i & 1, near = row1 + 1 < PAIRS ? wrap(b.phase[i + 2] - b.phase[i]) : 0, mate = wrap(b.phase[i + 1 - 2 * side] - b.phase[i]);
      b.pace[i] += (TAU / k.gap - b.pace[i]) * dt * b.quick[i] * k.on; const can = b.top[i] * (1 - 0.17 * tired); // hear the new tempo
      const pull = 2.3 * k.on * Math.sin(wrap(k.at - late + b.own[i] - b.phase[i])) + 1.6 * Math.sin(near) + 0.8 * Math.sin(mate); // and follow the back in front
      b.phase[i] += Math.max(0, Math.min(can, b.pace[i] + pull)) * dt + bell(b.r) * Math.sqrt(dt) * (0.2 + 0.35 * tired + 0.6 * (1 - k.on)); b.miss[i] = Math.max(0, b.miss[i] - dt);
    }
    for (let i = 0; i < CREW; i++) b.wet[i] = Math.sin(b.phase[i]) > 0.08 && !b.miss[i] ? 1 : 0;
    // They sit 78 cm apart and reach 64 cm each way. Swing out of time and your paddle hits the one in front.
    for (let i = 0; i + 2 < CREW; i++) if (b.wet[i] && b.wet[i + 2] && blade(b, i) > blade(b, i + 2) - 0.06) { b.miss[i] = b.miss[i + 2] = MISS; b.wet[i] = b.wet[i + 2] = 0; b.pace[i] *= 0.94; clash++; b.clashes++; }
    for (let i = 0; i < CREW; i++) if (b.wet[i]) { const hand = REACH * b.pace[i] * Math.sin(b.phase[i]), slip = hand - b.v, f = BLADE * slip * Math.abs(slip) * (slip < 0 ? 0.35 : 1) * (0.5 + 0.5 * b.fresh); sum += f; if (f > 0) work += f * hand; } else if (b.miss[i]) sum -= SNAG * BLADE * b.v * b.v; // a knocked paddle trails in the water
    // About 235 watts each can go on for minutes. Anything over that comes out of what they've got left.
    b.fresh = Math.max(0, Math.min(1, b.fresh - ((work / CREW - 235) / (work / CREW > 235 ? 15000 : 30000)) * dt));
  }
  b.push = sum; b.clash = clash; b.v = Math.max(0, b.v + ((sum - DRAG * b.v * b.v) / MASS) * dt); b.x += b.v * dt;
}
export function together(b) { let c = 0, s = 0; for (const p of b.phase) { c += Math.cos(p); s += Math.sin(p); } return Math.hypot(c, s) / CREW; }

// Someone else on the pole: a plan for the tempo, and hands that aren't perfect.
export function drummer(b, plan, shake, r) { let next = 0; return () => { if (b.t < next) return false; const per = plan(b); pound(b, b.t); next = b.t + 60 / per + bell(r) * shake; return true; }; }
