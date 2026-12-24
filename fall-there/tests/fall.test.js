import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { R, gravity, speed, density } from '../src/earth.js';
import { straight, quickest, at, weight } from '../src/tunnel.js';
import { slice, point, dot } from '../src/slice.js';

const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, wanted ${b}`);

test('the Earth has the right weight, and pulls hardest at the edge of the core', () => {
  near(gravity(R) * 1000, 9.82, 0.01, 'at the surface');
  near(gravity(3480) * 1000, 10.68, 0.03, 'at the core');
  near(gravity(1221.5) * 1000, 4.4, 0.05, 'at the inner core');
  near(density(0), 13.09, 0.01, 'density in the middle');
});

test('falling right through takes 38 minutes 11 seconds, as published (Klotz, 2015)', () => {
  near(straight(Math.PI).time, 38 * 60 + 11, 2, 'time');
  near(quickest(Math.PI).time, 38 * 60 + 11, 2, 'quickest time');
  near(speed(0), 9.92, 0.03, 'speed in the middle');
});

test('a short straight tunnel takes 42 minutes, however short it is', () => {
  for (const km of [20, 100, 500]) near(straight(km / R).time, 42.2 * 60, 5, `${km} km`);
});

test('a short quickest tunnel is a cycloid: time from the textbook, distance pi times depth', () => {
  for (const km of [60, 150, 300]) {
    const t = quickest(km / R);
    near(t.time / Math.sqrt((2 * Math.PI * km) / gravity(R)), 1, 0.012, `${km} km, time`);
    near(km / t.deepest / Math.PI, 1, 0.02, `${km} km, depth`);
  }
});

/** Time along any path of [angle, radius] points, falling freely. */
function timed(points) {
  let t = 0;
  for (let i = 1; i < points.length; i++) {
    const [a0, r0] = points[i - 1], [a1, r1] = points[i], x0 = r0 * Math.sin(a0), y0 = r0 * Math.cos(a0), dx = r1 * Math.sin(a1) - x0, dy = r1 * Math.cos(a1) - y0, l = Math.hypot(dx, dy);
    // speed grows like a square root from the surface, so use the mean of the two ends
    t += (2 * l) / (speed(r0) + speed(r1));
  }
  return t;
}

test('nothing beats the quickest tunnel: bend it any way and it gets slower', () => {
  for (const km of [800, 5000, 12000]) {
    const { path } = quickest(km / R), base = timed(path.map((p) => [p.a, p.r]));
    for (const shape of [1, 2, 3]) for (const by of [-60, -20, 20, 60]) {
      const bent = path.map((p, i) => [p.a, Math.min(R, p.r + by * Math.sin((Math.PI * shape * i) / (path.length - 1)))]);
      assert.ok(timed(bent) > base - 0.02, `${km} km, bent ${by} by ${shape}`);
    }
    assert.ok(quickest(km / R).time < straight(km / R).time);
  }
});

test('trips start and stop at the surface, at rest, in the right places', () => {
  for (const km of [30, 700, 9000, 19000]) for (const make of [straight, quickest]) {
    const h = km / R / 2, trip = make(2 * h), a = at(trip, 0), b = at(trip, trip.time);
    near(a.r, R, 0.01, 'start'); near(b.r, R, 0.01, 'end'); near(a.v, 0, 0.02, 'start speed'); near(b.v, 0, 0.02, 'end speed');
    near(a.x, -R * Math.sin(h), 0.5, 'start place'); near(b.x, R * Math.sin(h), 0.5, 'end place');
  }
});

test('you weigh twice as much at the bottom of a short dive, and nothing falling through the middle', () => {
  const dive = quickest(200 / R), through = straight(Math.PI);
  near(weight(dive, dive.time / 2).total, 2, 0.05, 'dive');
  near(weight(through, 600).total, 0, 0.01, 'through, on an Earth that does not turn');
  // on one that turns, a fall across the equator is pushed sideways: 2 x spin x speed
  const side = weight(through, through.time / 2, [0, 0, 1]).total;
  near(side, (2 * 7.2921e-5 * speed(0)) / gravity(R), 0.01, 'sideways push');
});

test('the slice puts both cities on its edge, the first on the left', () => {
  const list = JSON.parse(readFileSync(new URL('../data/cities.json', import.meta.url)));
  assert.ok(list.length > 1000);
  for (let k = 0; k < 300; k++) {
    const a = list[(k * 37) % list.length], b = list[(k * 101 + 5) % list.length];
    if (a === b) continue;
    const s = slice([a[2], a[3]], [b[2], b[3]]), p = point([a[2], a[3]]), q = point([b[2], b[3]]);
    near(dot(p, s.out), 0, 1e-9, 'a in the slice'); near(dot(q, s.out), 0, 1e-9, 'b in the slice');
    assert.ok(dot(p, s.across) <= 0 && dot(q, s.across) >= 0);
    near(Math.atan2(dot(q, s.across), dot(q, s.up)), s.spread / 2, 1e-6, 'angle');
  }
});
