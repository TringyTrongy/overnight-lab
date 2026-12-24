// A car as ten numbers: how much bodywork to add above the least that covers
// the people and the luggage, and how the floor lifts at each end.
// Metres, nose at x = 0, tail at x = LENGTH, road at 0.

export const LENGTH = 4.3;
export const STATIONS = [0, 0.12, 0.26, 0.4, 0.55, 0.7, 0.85, 1].map((t) => t * LENGTH);
export const GENES = STATIONS.length + 2; // bodywork, then nose lift and tail lift
export const FLOOR = 0.17; // ground clearance
const BLEND = 0.08; // rounds the crease where bodywork meets cover

/** What the body has to cover: [from, to, height, name]. */
export const CARGO = [
  [0.55, 1.2, 0.7, 'motor'],
  [1.8, 2.95, 1.18, 'four people'],
  [3.2, 3.85, 0.76, 'luggage'],
];
export const WHEELS = [[0.82, 0.32], [3.42, 0.32]]; // drawn, but not in the airflow

export const LOW = [...STATIONS.map(() => 0), FLOOR, FLOOR];
export const HIGH = [...STATIONS.map(() => 1.15), 0.5, 0.7];

/** The least height the roof may have at x: a skin stretched over the boxes. */
export function cover(x) {
  let sum = 0;
  for (const [a, b, h] of CARGO) {
    const out = Math.max(a - x, x - b, 0);
    const y = Math.max(0, h + 0.06 - 0.42 * out - 0.55 * out * out);
    sum += y ** 9;
  }
  return Math.max(0.36, sum ** (1 / 9));
}

const above = (heights) => heights.map((h, i) => Math.max(0, h - cover(STATIONS[i])));
export const START = {
  brick: [...above(Array(8).fill(1.5)), 0.17, 0.17],
  saloon: [...above([0.62, 0.86, 1.0, 1.4, 1.42, 1.1, 1.0, 0.92]), 0.2, 0.2],
  pickup: [...above([0.95, 1.06, 1.12, 1.6, 1.62, 1.1, 1.08, 1.08]), 0.24, 0.26],
};

/** Turn genes into a body: roof(x) and floor(x) in metres. */
export function shape(genes) {
  const N = STATIONS.length;
  const g = genes.map((v, i) => Math.min(HIGH[i], Math.max(LOW[i], v)));
  // Heights at the stations, joined by a monotone cubic, which never overshoots,
  // then blended into the cover wherever that is higher.
  const y = STATIONS.map((x, i) => cover(x) + g[i]);
  const d = [], m = [];
  for (let i = 0; i < N - 1; i++) d.push((y[i + 1] - y[i]) / (STATIONS[i + 1] - STATIONS[i]));
  for (let i = 0; i < N; i++) {
    if (i === 0) m.push(d[0]);
    else if (i === N - 1) m.push(d[N - 2]);
    else m.push(d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  }
  const [lipNose, lipTail] = g.slice(N);
  const roof = (x) => {
    let i = 0;
    while (i < N - 2 && x > STATIONS[i + 1]) i++;
    const h = STATIONS[i + 1] - STATIONS[i], t = Math.min(1, Math.max(0, (x - STATIONS[i]) / h));
    const t2 = t * t, t3 = t2 * t;
    const skin = (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * y[i + 1] + (t3 - t2) * h * m[i + 1];
    const least = cover(x), near = Math.max(0, BLEND - Math.abs(skin - least));
    return Math.max(skin, least) + (near * near) / (4 * BLEND);
  };
  const floor = (x) => {
    const nose = Math.max(0, 1 - x / 0.55), tail = Math.max(0, 1 - (LENGTH - x) / 1.05);
    return FLOOR + (lipNose - FLOOR) * nose * nose + (lipTail - FLOOR) * tail * tail;
  };
  return { roof: (x) => Math.max(roof(x), floor(x) + 0.1), floor, genes: g };
}

/** Outline as points, for drawing: along the roof, back along the floor. */
export function outline(body, steps = 72) {
  const top = [], bottom = [];
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * LENGTH;
    top.push([x, body.roof(x)]);
    bottom.push([x, body.floor(x)]);
  }
  return [...top, ...bottom.reverse()];
}
