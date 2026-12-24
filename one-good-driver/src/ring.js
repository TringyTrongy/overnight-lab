// A ring road with 22 cars, the size of the real experiments.
// Metres, seconds, metres per second. Cars drive towards larger x.

export const ROAD = 260;
export const CARS = 22;
export const LENGTH = 4.5; // of a car
export const YOU = 0;
export const TOP = 9.75; // how fast people drive with open road ahead
const HARD = 6; // the brakes' limit
export const DT = 0.05;

/** The speed people settle at with this much road to the bumper ahead. */
export function comfortable(gap) {
  const t2 = Math.tanh(2);
  return Math.max(0, (TOP * (Math.tanh((gap - 2) / P.scale - 2) + t2)) / (1 + t2));
}

export const P = { scale: 1.8, eager: 0.5, follow: 20, noise: 0.045 };

/**
 * How an ordinary driver accelerates: towards the speed that suits the gap,
 * and towards the speed of the car ahead, more strongly the closer it is.
 */
export function ordinary(gap, v, ahead) {
  const g = Math.max(0.5, gap);
  return P.eager * (comfortable(gap) - v) + (P.follow * (ahead - v)) / (g * g);
}

/**
 * The speed the self-driving car asked for in the Arizona experiment (Stern and
 * others, the FollowerStopper): hold one steady speed, and only give way to
 * the car ahead when the gap gets short.
 */
export function patient(gap, v, ahead, steady) {
  const closing = Math.min(0, ahead - v) ** 2;
  const g1 = 4.5 + closing / 3, g2 = 5.25 + closing / 2, g3 = 6 + closing;
  const follow = Math.min(Math.max(ahead, 0), steady);
  if (gap <= g1) return 0;
  if (gap <= g2) return (follow * (gap - g1)) / (g2 - g1);
  if (gap <= g3) return follow + ((steady - follow) * (gap - g2)) / (g3 - g2);
  return steady;
}

export class Ring {
  constructor({ rand = Math.random } = {}) {
    this.rand = rand;
    this.x = Float64Array.from({ length: CARS }, (_, i) => (i * ROAD) / CARS);
    this.v = new Float64Array(CARS).fill(comfortable(ROAD / CARS - LENGTH) * 0.9);
    this.a = new Float64Array(CARS);
    this.mood = new Float64Array(CARS); // slow wandering of attention
    this.time = 0;
    this.driver = 'people'; // people, robot or you
    this.steady = 6.4;
    this.pedal = false;
  }

  gap(i) {
    const { x } = this, j = (i + 1) % CARS;
    return ((((x[j] - x[i]) % ROAD) + ROAD) % ROAD) - LENGTH;
  }

  step() {
    const { v, a, x, mood } = this;
    for (let i = 0; i < CARS; i++) {
      const gap = this.gap(i), ahead = v[(i + 1) % CARS];
      mood[i] += -mood[i] * DT / 3 + P.noise * Math.sqrt((2 * DT) / 3) * gauss(this.rand);
      let want;
      if (i === YOU && this.driver === 'robot') want = Math.max(-3, Math.min(1.5, 1.6 * (patient(gap, v[i], ahead, this.steady) - v[i])));
      else if (i === YOU && this.driver === 'you') want = this.pedal ? 1.5 * (1 - v[i] / (TOP * 1.15)) : -0.55 - 0.02 * v[i];
      else want = ordinary(gap, v[i], ahead) + mood[i];
      // whoever is driving, nobody runs into the car ahead
      const room = gap - 1.2, closing = v[i] - ahead;
      if (closing > 0 && room > 0) { const need = (closing * closing) / (2 * room); if (need > 1.8) want = Math.min(want, -need); }
      if (room <= 0) want = -HARD;
      a[i] = Math.max(-HARD, Math.min(2.2, want));
    }
    for (let i = 0; i < CARS; i++) {
      const before = v[i];
      v[i] = Math.max(0, v[i] + a[i] * DT);
      x[i] += ((before + v[i]) / 2) * DT;
    }
    this.time += DT;
  }

  mean() { let s = 0; for (const u of this.v) s += u; return s / CARS; }
  spread() { const m = this.mean(); let s = 0; for (const u of this.v) s += (u - m) ** 2; return Math.sqrt(s / CARS); }
}

function gauss(rand) { return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand()); }
