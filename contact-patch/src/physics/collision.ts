// Contacts between car bodies and barriers, solved together with impulses. Body against ground is the vehicle's own business
// (its floor rubs under its springs, so it belongs in the same integration); here its result becomes events and damage.
//
// Shapes. A car is an upright rounded box: the footprint of its real box as it sits in the world (so a rolled car gets the right
// outline), with 0.28 m corner radii and a height span. Barriers are the wallL / wallR curves of the TrackModel plus the pit wall.
// Solver. Contacts are grouped into islands of touching cars. Each island is solved by sequential impulses with accumulated
// clamping (normal >= 0, Coulomb friction). An island may never leave the solver with more kinetic energy than it came with:
// that is checked and enforced, not hoped for. Overlap is removed by moving bodies directly, which adds no velocity.
import { clamp, lerp, mod, type V3 } from '../core/math';
import type { CarState, SimEvent, WallType } from '../core/types';
import type { TrackModel } from '../track/model';
import { addImpactDamage, addLandingDamage, addScrapeDamage, severity } from './damage';

/** What the collision code needs from a car. `Vehicle` fits. */
export interface CollisionBody {
  readonly spec: { mass: number; inertia: V3; halfExtents: V3; boxCentre: V3 };
  readonly state: CarState;
  readonly assists: { damage: boolean };
  /** Total mass with fuel, kg. Without it: spec.mass + state.fuel. */
  readonly mass?: number;
  /** Floor or body on the ground in the last step: force N, sliding speed and impact speed m/s, place (world). */
  readonly floor?: { force: number; slide: number; impact: number; x: number; y: number; z: number };
}

// ───────────────────────────── Barriers
export interface WallProps {
  /** Friction of car paint on it. */
  mu: number;
  /** Restitution at very low speed; falls with speed. */
  e0: number;
  /** How far it gives before it is rigid, m, and the force while it gives: f0 + k * depth, N per contact point. */
  crush: number; f0: number; k: number;
  /** Hits count as this share of their delta-v when damage is worked out. */
  damage: number;
}
export const WALL_PROPS: Record<WallType, WallProps> = {
  armco: { mu: 0.28, e0: 0.22, crush: 0.25, f0: 26e3, k: 1.4e6, damage: 0.85 },
  tyres: { mu: 0.6, e0: 0.12, crush: 0.8, f0: 26e3, k: 0.55e6, damage: 0.5 },
  concrete: { mu: 0.42, e0: 0.3, crush: 0, f0: 0, k: 0, damage: 1 },
  fence: { mu: 0.5, e0: 0.15, crush: 0.4, f0: 26e3, k: 0.45e6, damage: 0.75 },
};
const WALLS: WallType[] = ['armco', 'tyres', 'concrete', 'fence', 'tyres'];
/** Material by contact index. The fifth is the tyre-wrapped post at each end of the pit wall: thin padding, then concrete. */
const MATS: WallProps[] = [WALL_PROPS.armco, WALL_PROPS.tyres, WALL_PROPS.concrete, WALL_PROPS.fence, { mu: 0.5, e0: 0.12, crush: 0.2, f0: 40e3, k: 2e6, damage: 0.7 }];
/** Restitution for an approach speed v: e0 for a nudge, a quarter of it in a real crash. */
export const restitution = (e0: number, v: number): number => (v < 0.25 ? 0 : e0 * (0.25 + 0.75 * Math.exp(-v / 5)));

/** The wall between road and pit lane, half thickness and height, m. Its two ends carry a tyre-wrapped post of PIT_POST_RADIUS. */
export const PIT_WALL_HALF = 0.2, PIT_WALL_HEIGHT = 1.1, PIT_POST_RADIUS = 0.35;
/** Where the pit wall runs: from s0 to s1 (metres, s1 may lie before s0 when it wraps past the line) and its length. Null without a pit lane or without room for a wall. */
export function pitWallSpan(track: TrackModel): { s0: number; s1: number; length: number } | null {
  const p = track.pit; if (!p || track.def.pit!.offset - p.halfWidth < 1.4) return null;
  const length = mod(p.sLaneEnd - p.sLaneStart, track.length); return length < 10 ? null : { s0: p.sLaneStart, s1: p.sLaneEnd, length };
}
/** Signed `lat` of the centre of the pit wall at s, or null where there is none. It stands 1 m from the lane, beside the crew, leaving the rest as verge. */
export function pitWallAt(track: TrackModel, s: number): number | null {
  const p = track.pit; if (!p) return null; const gap = track.def.pit!.offset - p.halfWidth; if (gap < 1.4 || !track.inPitStraight(s)) return null;
  return pitWallLat(track, s, gap);
}
const pitWallLat = (track: TrackModel, s: number, gap: number): number => track.pit!.sign * (track.interp(track.pit!.sign > 0 ? track.wr : track.wl, s) + Math.max(gap * 0.5, gap - 1.2));

// ───────────────────────────── Tuning
export const CAR_RADIUS = 0.28;
const SLOP = 0.004, CAR_MU = 0.35, CAR_E0 = 0.38, ITER = 10, MAXC = 512, WALL = 1, CAR = 2;
/** Footprint points tested against walls: corners first, then edge midpoints. */
const FX = [1, 1, -1, -1, 0, 0, 1, -1], FZ = [-1, 1, -1, 1, -1, 1, 0, 0];

export class CollisionWorld {
  readonly track: TrackModel; readonly events: SimEvent[];
  readonly capacity: number;
  /** Track coordinates of each car's centre of mass, kept up to date by `locate`. */
  readonly s: Float64Array; readonly lat: Float64Array; readonly hint: Int32Array;
  /** Car indices by rising s, `count` of them. */
  readonly order: Int32Array; count = 0;
  /** 1 = passes through other cars. */
  readonly ghost: Uint8Array;
  /** Contacts and solver iterations in the last step, and (since the start) islands the energy check had to cut back. For tests. */
  contacts = 0; energyCuts = 0; iterations = 0;
  time = 0;

  // Body data for the current step
  private readonly stamp: Int32Array; private now = 0;
  private readonly B: Float64Array;                         // BS numbers per car, see `prepare`
  private readonly px: Float64Array; private readonly pz: Float64Array;
  private readonly pitSide: Int8Array;
  private readonly lastHit: Float64Array; private readonly lastPair: Float64Array; private readonly lastScrape: Float64Array; private readonly lastBottom: Float64Array;
  private readonly dvAcc: Float64Array; private readonly dvPeak: Float64Array; private readonly dvTime: Float64Array;
  private readonly landAcc: Float64Array; private readonly landTime: Float64Array;
  private readonly fixX: Float64Array; private readonly fixY: Float64Array; private readonly fixZ: Float64Array;
  private readonly parent: Int16Array; private readonly touched: Uint8Array;
  // Contacts, structure of arrays
  private nc = 0;
  private readonly ca = new Int16Array(MAXC); private readonly cb = new Int16Array(MAXC); private readonly kind = new Uint8Array(MAXC); private readonly mat = new Uint8Array(MAXC);
  private readonly C = new Float64Array(MAXC * CS); private readonly idx = new Int16Array(MAXC);
  private readonly q = { s: 0, lat: 0 }; private readonly v = { x: 0, y: 0, z: 0 };
  // Fast rejection: smallest wall distance around each centreline sample
  private readonly nearL: Float32Array; private readonly nearR: Float32Array; private readonly slopeL: Float32Array; private readonly slopeR: Float32Array;
  private readonly pitSpan: { s0: number; s1: number; length: number } | null; private readonly pitGap: number; private readonly post = [0, 0, 0, 0, 0, 0]; // x, z, y of both ends

  constructor(track: TrackModel, capacity = 64, events: SimEvent[] = []) {
    this.track = track; this.events = events; const N = (this.capacity = capacity), n = track.n, F = () => new Float64Array(N);
    this.s = F(); this.lat = F(); this.hint = new Int32Array(N).fill(-1); this.order = new Int32Array(N); this.ghost = new Uint8Array(N);
    this.stamp = new Int32Array(N).fill(-1); this.B = new Float64Array(N * BS); this.px = F(); this.pz = F(); this.pitSide = new Int8Array(N);
    this.lastHit = F().fill(-9); this.lastPair = new Float64Array(N * N).fill(-9); this.lastScrape = F().fill(-9); this.lastBottom = F().fill(-9);
    this.dvAcc = F(); this.dvPeak = F(); this.dvTime = F(); this.landAcc = F(); this.landTime = F(); this.fixX = F(); this.fixY = F(); this.fixZ = F(); this.parent = new Int16Array(N); this.touched = new Uint8Array(N);
    const near = (W: Float64Array, sg: number) => {
      const o = new Float32Array(n), sl = new Float32Array(n);
      for (let i = 0; i < n; i++) { const squeeze = clamp(1 + track.curvature[i] * sg * W[i], 0.2, 1), r = Math.ceil(4 / squeeze / track.ds); let m = Infinity; for (let k = -r; k <= r; k++) m = Math.min(m, W[mod(i + k, n)]); o[i] = m; sl[i] = (W[(i + 1) % n] - W[(i + n - 1) % n]) / (2 * track.ds); }
      return [o, sl] as const;
    };
    [this.nearL, this.slopeL] = near(track.wallL, -1); [this.nearR, this.slopeR] = near(track.wallR, 1);
    this.pitSpan = pitWallSpan(track); this.pitGap = track.pit ? track.def.pit!.offset - track.pit.halfWidth : 0;
    if (this.pitSpan) for (let e = 0; e < 2; e++) { const s = e ? this.pitSpan.s1 : this.pitSpan.s0; track.pointAt(s, pitWallLat(track, s, this.pitGap), this.v); this.post[e * 3] = this.v.x; this.post[e * 3 + 1] = this.v.z; this.post[e * 3 + 2] = this.v.y; }
  }

  /** Forget a car's history after it has been placed somewhere else. */
  forget(i: number): void { this.hint[i] = -1; this.pitSide[i] = 0; this.dvAcc[i] = this.dvPeak[i] = this.landAcc[i] = 0; this.lastHit[i] = -9; }

  /** Reads where every car is on the track (state.s and state.lat, which the vehicle keeps current) and sorts them by s. Cars whose index is not in `active` are left out. */
  locate(cars: readonly CollisionBody[], active: ArrayLike<number>): void {
    const O = this.order; let n = 0;
    for (let i = 0; i < cars.length; i++) {
      if (!active[i]) continue; const st = cars[i].state, x = st.pos.x, z = st.pos.z; if (!(x > -1e7 && x < 1e7 && z > -1e7 && z < 1e7)) continue;
      const dx = x - this.px[i], dz = z - this.pz[i]; if (dx * dx + dz * dz > 9) this.forget(i); this.px[i] = x; this.pz[i] = z;
      this.s[i] = st.s; this.lat[i] = st.lat; this.hint[i] = this.track.index(st.s);
    }
    // Keep last step's order (nearly sorted), add newcomers at the end, drop the inactive
    this.now++; const T = this.touched;
    for (let k = 0; k < this.count; k++) { const i = O[k]; if (i < cars.length && active[i] && this.hint[i] >= 0 && T[i] !== 2) { T[i] = 2; O[n++] = i; } }
    for (let i = 0; i < cars.length; i++) if (active[i] && this.hint[i] >= 0 && T[i] !== 2) O[n++] = i;
    this.count = n; const S = this.s;
    for (let k = 1; k < n; k++) { const i = O[k], v = S[i]; let m = k - 1; while (m >= 0 && S[O[m]] > v) { O[m + 1] = O[m]; m--; } O[m + 1] = i; }
    for (let k = 0; k < n; k++) T[O[k]] = 0;
  }

  /** World frame box, mass data. Cheap to skip: only cars near something need it. */
  private prepare(c: CollisionBody, i: number): number {
    const o = i * BS; if (this.stamp[i] === this.now) return o; this.stamp[i] = this.now;
    const B = this.B, { x, y, z, w } = c.state.quat, sp = c.spec, h = sp.halfExtents, bc = sp.boxCentre, p = c.state.pos;
    const fx = 1 - 2 * (y * y + z * z), fy = 2 * (x * y + w * z), fz = 2 * (x * z - w * y), ux = 2 * (x * y - w * z), uy = 1 - 2 * (x * x + z * z), uz = 2 * (y * z + w * x), rx = 2 * (x * z + w * y), ry = 2 * (y * z - w * x), rz = 1 - 2 * (x * x + y * y);
    B[o + FXX] = fx; B[o + FXX + 1] = fy; B[o + FXX + 2] = fz; B[o + UXX] = ux; B[o + UXX + 1] = uy; B[o + UXX + 2] = uz; B[o + RXX] = rx; B[o + RXX + 1] = ry; B[o + RXX + 2] = rz;
    let ax = fx, az = fz, l = Math.sqrt(ax * ax + az * az); if (l < 0.3) { ax = ux; az = uz; l = Math.sqrt(ax * ax + az * az) || 1; } ax /= l; az /= l; const bx = -az, bz = ax, abs = Math.abs;
    B[o + AX] = ax; B[o + AZ] = az;
    B[o + EX] = abs(fx * ax + fz * az) * h.x + abs(ux * ax + uz * az) * h.y + abs(rx * ax + rz * az) * h.z;
    B[o + EZ] = abs(fx * bx + fz * bz) * h.x + abs(ux * bx + uz * bz) * h.y + abs(rx * bx + rz * bz) * h.z;
    B[o + EY] = abs(fy) * h.x + abs(uy) * h.y + abs(ry) * h.z;
    B[o + CX] = p.x + fx * bc.x + ux * bc.y + rx * bc.z; B[o + CY] = p.y + fy * bc.x + uy * bc.y + ry * bc.z; B[o + CZ] = p.z + fz * bc.x + uz * bc.y + rz * bc.z;
    B[o + IM] = 1 / (c.mass ?? sp.mass + (c.state.fuel || 0));
    const a = 1 / sp.inertia.x, b = 1 / sp.inertia.y, d = 1 / sp.inertia.z; // about body X, Y, Z
    B[o + II] = a * fx * fx + b * ux * ux + d * rx * rx; B[o + II + 1] = a * fx * fy + b * ux * uy + d * rx * ry; B[o + II + 2] = a * fx * fz + b * ux * uz + d * rx * rz;
    B[o + II + 3] = a * fy * fy + b * uy * uy + d * ry * ry; B[o + II + 4] = a * fy * fz + b * uy * uz + d * ry * rz; B[o + II + 5] = a * fz * fz + b * uz * uz + d * rz * rz;
    return o;
  }

  /** One step: find contacts, solve, separate, report. Call after the vehicles have moved and `locate` has run. */
  step(cars: readonly CollisionBody[], dt: number): void {
    this.time += dt; this.nc = 0; this.iterations = 0; const n = this.count, O = this.order;
    for (let k = 0; k < n; k++) { const i = O[k], c = cars[i]; if (c.floor && c.floor.force > 0) this.floor(c, i, dt); this.walls(c, i, dt); }
    // Broad phase: neighbours along s. 32 m covers touching cars even on the inside of the tightest bend.
    if (n > 1) for (let k = 0; k < n; k++) {
      const i = O[k], a = cars[i].state.pos;
      for (let m = 1; m < n; m++) {
        const w = k + m >= n, j = O[w ? k + m - n : k + m]; let ds = this.s[j] - this.s[i]; if (w) ds += this.track.length; if (ds > 32) break; if (this.ghost[i] || this.ghost[j]) continue;
        const b = cars[j].state.pos, dx = a.x - b.x, dz = a.z - b.z, ha = cars[i].spec.halfExtents, hb = cars[j].spec.halfExtents, R = ha.x + ha.z + hb.x + hb.z; if (dx * dx + dz * dz < R * R * 0.6) this.pair(cars, i, j);
      }
    }
    this.contacts = this.nc; if (this.nc) this.solve(cars, dt);
  }
  /** True when two cars overlap right now, ghosts included. For placing cars and ending ghost mode. */
  overlaps(cars: readonly CollisionBody[], i: number, j: number): boolean { this.now++; const n = this.nc; this.nc = 0; this.pair(cars, i, j); const r = this.nc > 0; this.nc = n; return r; }

  // ─── contact generation
  private add(a: number, b: number, kind: number, mat: number, nx: number, ny: number, nz: number, x: number, y: number, z: number, pen: number): number {
    if (this.nc >= MAXC) return -1; const c = this.nc++, o = c * CS, C = this.C; this.ca[c] = a; this.cb[c] = b; this.kind[c] = kind; this.mat[c] = mat;
    C[o] = nx; C[o + 1] = ny; C[o + 2] = nz; C[o + 3] = x; C[o + 4] = y; C[o + 5] = z; C[o + PEN] = pen; C[o + LMAX] = Infinity; C[o + SOFT] = 0; return o;
  }
  /** Adds a barrier contact, with the give of its material. gap < 0 = overlap. */
  private wallContact(c: CollisionBody, i: number, mat: number, nx: number, nz: number, x: number, z: number, gap: number, dt: number): void {
    const st = c.state, p = st.pos, B = this.B, b = i * BS, y = clamp(p.y + 0.08, B[b + CY] - B[b + EY], B[b + CY] + B[b + EY]), ry = y - p.y, w = st.angVel;
    const vx = st.vel.x + w.y * (z - p.z) - w.z * ry, vz = st.vel.z + w.x * ry - w.y * (x - p.x), vn = vx * nx + vz * nz, W = MATS[mat], next = gap + (vn < 0 ? vn * dt : 0);
    if (gap > 0 && (W.crush > 0 || next > 0)) return;       // rigid walls are met before the car gets into them, whatever its speed
    const o = this.add(i, -1, WALL, mat, nx, 0, nz, x, y, z, -gap); if (o < 0 || W.crush === 0) return;
    if (-next < W.crush) { this.C[o + LMAX] = (W.f0 - W.k * gap) * dt; this.C[o + SOFT] = 1; }
  }
  private walls(c: CollisionBody, i: number, dt: number): void {
    const t = this.track, lat = this.lat[i], h = this.hint[i], e = c.spec.halfExtents, R = Math.sqrt(e.x * e.x + e.z * e.z) + 0.6; // 0.6: roll, box offset, one step of travel
    const left = -lat + R > this.nearL[h], right = lat + R > this.nearR[h]; let pit = false, inSpan = false;
    const sp = this.pitSpan; if (sp) {
      let a = this.s[i] - sp.s0; if (a < -t.length / 2) a += t.length; else if (a > sp.length + 12 && a > t.length / 2) a -= t.length; // metres past the start of the wall
      if (a > -6 && a < sp.length + 6) { const d = lat - pitWallLat(t, this.s[i], this.pitGap); inSpan = a >= 0 && a <= sp.length; pit = Math.abs(d) < R + 0.4; if (!inSpan || this.pitSide[i] === 0) this.pitSide[i] = d < 0 ? -1 : 1; } else this.pitSide[i] = 0;
    }
    if (!left && !right && !pit) return;
    const o = this.prepare(c, i), B = this.B, ax = B[o + AX], az = B[o + AZ], ix = Math.max(0.05, B[o + EX] - CAR_RADIUS), iz = Math.max(0.05, B[o + EZ] - CAR_RADIUS), q = this.q, L = t.length;
    let posts = false;
    if (pit) for (let e = 0; e < 2; e++) { // the ends: a post against the rounded box
      const x = this.post[e * 3], z = this.post[e * 3 + 1], dx = x - B[o + CX], dz = z - B[o + CZ]; if (dx * dx + dz * dz > (R + 1) * (R + 1)) continue;
      const lx = dx * ax + dz * az, lz = -dx * az + dz * ax, kx = clamp(lx, -ix, ix), kz = clamp(lz, -iz, iz); let ex = kx - lx, ez = kz - lz, d = Math.sqrt(ex * ex + ez * ez), gap: number;
      if (d > 1e-6) { gap = d - CAR_RADIUS - PIT_POST_RADIUS; ex /= d; ez /= d; if (gap > 0) continue; }
      else { const qx = ix - Math.abs(lx), qz = iz - Math.abs(lz); if (qx < qz) { ex = lx > 0 ? -1 : 1; ez = 0; d = qx; } else { ex = 0; ez = lz > 0 ? -1 : 1; d = qz; } gap = -d - CAR_RADIUS - PIT_POST_RADIUS; }
      const nx = ex * ax - ez * az, nz = ex * az + ez * ax; this.wallContact(c, i, 4, nx, nz, x + nx * PIT_POST_RADIUS, z + nz * PIT_POST_RADIUS, gap, dt); posts = true;
    }
    for (let k = 0; k < 8; k++) {
      const X = FX[k] * ix, Z = FZ[k] * iz, x = B[o + CX] + X * ax - Z * az, z = B[o + CZ] + X * az + Z * ax;
      const m = t.project(x, z, h, q), s = q.s, la = q.lat, u = s / t.ds - m, m1 = m + 1 === t.n ? 0 : m + 1;
      let tx = t.tx[m] + (t.tx[m1] - t.tx[m]) * u, tz = t.tz[m] + (t.tz[m1] - t.tz[m]) * u; const l = Math.sqrt(tx * tx + tz * tz); tx /= l; tz /= l;
      const stretch = Math.max(0.15, 1 + lerp(t.curvature[m], t.curvature[m1], u) * la);
      for (let sg = -1; sg <= 1; sg += 2) {
        if (sg < 0 ? !left : !right) continue; const Wa = sg < 0 ? t.wallL : t.wallR, Sa = sg < 0 ? this.slopeL : this.slopeR, w = Wa[m] + (Wa[m1] - Wa[m]) * u, raw = w - sg * la; if (raw > 3 || raw < -8) continue; // more than 8 m outside: lost, the race puts it back
        const sl = Sa[m] + (Sa[m1] - Sa[m]) * u, nn = Math.sqrt(stretch * stretch + sl * sl), co = stretch / nn, si = sl / nn, gap = raw * co - CAR_RADIUS; if (gap > 0.3) continue;
        const nx = sg * co * tz + si * tx, nz = -sg * co * tx + si * tz; this.wallContact(c, i, (sg < 0 ? t.wallTypeL : t.wallTypeR)[m], nx, nz, x - nx * CAR_RADIUS, z - nz * CAR_RADIUS, gap, dt);
      }
      if (pit && !posts) {
        let a = s - sp!.s0; if (a < 0) a += L; if (a > sp!.length) continue; const sd = this.pitSide[i], w = pitWallLat(t, s, this.pitGap), sl = pitWallLat(t, s + 0.5, this.pitGap) - pitWallLat(t, s - 0.5, this.pitGap);
        const nn = Math.sqrt(stretch * stretch + sl * sl), co = stretch / nn, si = sl / nn, gap = sd * (la - w) * co - PIT_WALL_HALF - CAR_RADIUS; if (gap > 0.3 || (!inSpan && gap < -0.9)) continue;
        const nx = sd * (-co * tz - si * tx), nz = sd * (co * tx - si * tz); this.wallContact(c, i, 2, nx, nz, x - nx * CAR_RADIUS, z - nz * CAR_RADIUS, gap, dt);
      }
    }
  }
  /** Two cars: closest features of the rounded footprints, or the separating axis with least overlap when they are deep in each other. */
  private pair(cars: readonly CollisionBody[], i: number, j: number): void {
    const a = this.prepare(cars[i], i), b = this.prepare(cars[j], j), B = this.B, r2 = 2 * CAR_RADIUS;
    const lo = Math.max(B[a + CY] - B[a + EY], B[b + CY] - B[b + EY]), hi = Math.min(B[a + CY] + B[a + EY], B[b + CY] + B[b + EY]), tall = hi - lo; if (tall <= 0) return;
    const dx = B[a + CX] - B[b + CX], dz = B[a + CZ] - B[b + CZ], aax = B[a + AX], aaz = B[a + AZ], bax = B[b + AX], baz = B[b + AZ];
    const aX = Math.max(0.05, B[a + EX] - CAR_RADIUS), aZ = Math.max(0.05, B[a + EZ] - CAR_RADIUS), bX = Math.max(0.05, B[b + EX] - CAR_RADIUS), bZ = Math.max(0.05, B[b + EZ] - CAR_RADIUS);
    const cc = Math.abs(aax * bax + aaz * baz), ss = Math.abs(aax * baz - aaz * bax), y = clamp((cars[i].state.pos.y + cars[j].state.pos.y) / 2, lo, hi);
    // Overlap of the inner boxes on the four axes
    const da = dx * aax + dz * aaz, db = -dx * aaz + dz * aax, dc = dx * bax + dz * baz, dd = -dx * baz + dz * bax;
    const o0 = aX + bX * cc + bZ * ss - Math.abs(da), o1 = aZ + bX * ss + bZ * cc - Math.abs(db), o2 = bX + aX * cc + aZ * ss - Math.abs(dc), o3 = bZ + aX * ss + aZ * cc - Math.abs(dd), min = Math.min(o0, o1, o2, o3);
    if (min < -r2) return;
    if (min > 0) { // deep
      let nx: number, nz: number; if (min === o0) { nx = Math.sign(da) * aax; nz = Math.sign(da) * aaz; } else if (min === o1) { nx = -Math.sign(db) * aaz; nz = Math.sign(db) * aax; } else if (min === o2) { nx = Math.sign(dc) * bax; nz = Math.sign(dc) * baz; } else { nx = -Math.sign(dd) * baz; nz = Math.sign(dd) * bax; }
      if (nx === 0 && nz === 0) { nx = -aaz; nz = aax; }
      const up = tall < 0.45 && tall < min + r2, sy = B[a + CY] >= B[b + CY] ? 1 : -1, pen = up ? tall : min + r2, m0 = this.nc; // one car on top of the other: push apart vertically
      for (let k = 0; k < 8; k++) {
        const f = k < 4, u = f ? a : b, v = f ? b : a, vx = f ? bX : aX, vz = f ? bZ : aZ, X = FX[k & 3] * (f ? aX : bX), Z = FZ[k & 3] * (f ? aZ : bZ), x = B[u + CX] + X * B[u + AX] - Z * B[u + AZ], z = B[u + CZ] + X * B[u + AZ] + Z * B[u + AX];
        const ex = x - B[v + CX], ez = z - B[v + CZ]; if (Math.abs(ex * B[v + AX] + ez * B[v + AZ]) > vx + CAR_RADIUS || Math.abs(-ex * B[v + AZ] + ez * B[v + AX]) > vz + CAR_RADIUS) continue;
        this.add(i, j, CAR, 0, up ? 0 : nx, up ? sy : 0, up ? 0 : nz, x, up ? (lo + hi) / 2 : y, z, pen);
      }
      if (this.nc === m0) this.add(i, j, CAR, 0, up ? 0 : nx, up ? sy : 0, up ? 0 : nz, (B[a + CX] + B[b + CX]) / 2, y, (B[a + CZ] + B[b + CZ]) / 2, pen);
      return;
    }
    // Rounded contact: every inner corner against the other inner box. Corner to corner (3 cm past both edges) only counts when no corner faces an edge.
    let edge = 0, bd = r2, bx = 0, bz = 0, bnx = 0, bnz = 0;
    for (let k = 0; k < 8; k++) {
      const f = k < 4, u = f ? a : b, v = f ? b : a, vx = f ? bX : aX, vz = f ? bZ : aZ, X = FX[k & 3] * (f ? aX : bX), Z = FZ[k & 3] * (f ? aZ : bZ), x = B[u + CX] + X * B[u + AX] - Z * B[u + AZ], z = B[u + CZ] + X * B[u + AZ] + Z * B[u + AX];
      const ex = x - B[v + CX], ez = z - B[v + CZ], lx = ex * B[v + AX] + ez * B[v + AZ], lz = -ex * B[v + AZ] + ez * B[v + AX], gx = lx - clamp(lx, -vx, vx), gz = lz - clamp(lz, -vz, vz), d = Math.sqrt(gx * gx + gz * gz); if (d >= r2 || d < 1e-9) continue;
      const sg = f ? 1 : -1, nx = (sg * (gx * B[v + AX] - gz * B[v + AZ])) / d, nz = (sg * (gx * B[v + AZ] + gz * B[v + AX])) / d, px = x - sg * nx * d * 0.5, pz = z - sg * nz * d * 0.5; // n points from j to i
      if (gx * gx > 1e-3 && gz * gz > 1e-3) { if (d < bd) { bd = d; bx = px; bz = pz; bnx = nx; bnz = nz; } } else { edge++; this.add(i, j, CAR, 0, nx, 0, nz, px, y, pz, r2 - d); }
    }
    if (!edge && bd < r2) this.add(i, j, CAR, 0, bnx, 0, bnz, bx, y, bz, r2 - bd);
  }

  // ─── solver
  private find(i: number): number { const P = this.parent; while (P[i] !== i) i = P[i]; return i; }
  private solve(cars: readonly CollisionBody[], dt: number): void {
    const nc = this.nc, P = this.parent, T = this.touched, { ca, cb, idx, B } = this; let lo = cars.length, hi = -1;
    for (let c = 0; c < nc; c++) { const a = ca[c], b = cb[c]; P[a] = a; T[a] = 1; if (a < lo) lo = a; if (a > hi) hi = a; if (b >= 0) { P[b] = b; T[b] = 1; if (b < lo) lo = b; if (b > hi) hi = b; } }
    for (let c = 0; c < nc; c++) if (cb[c] >= 0) { const a = this.find(ca[c]), b = this.find(cb[c]); if (a < b) P[b] = a; else P[a] = b; }
    for (let c = 0; c < nc; c++) this.setup(cars, c);
    for (let r = lo; r <= hi; r++) { if (!T[r] || P[r] !== r) continue; let n = 0; for (let c = 0; c < nc; c++) if (this.find(ca[c]) === r) idx[n++] = c; this.island(cars, n, lo, hi, r); }
    // The vehicle's g readings come from its own forces: add the crash, through the same 16 ms filter
    for (let i = lo; i <= hi; i++) if (T[i]) { const o = i * BS, st = cars[i].state, k = 1 / (9.80665 * 0.016), x = (st.vel.x - B[o + V0]) * k, y = (st.vel.y - B[o + V0 + 1]) * k, z = (st.vel.z - B[o + V0 + 2]) * k; st.gLong = clamp(st.gLong + x * B[o + FXX] + y * B[o + FXX + 1] + z * B[o + FXX + 2], -80, 80); st.gLat = clamp(st.gLat + x * B[o + RXX] + y * B[o + RXX + 1] + z * B[o + RXX + 2], -80, 80); }
    this.report(cars, dt); this.separate(cars, dt);
    for (let i = lo; i <= hi; i++) T[i] = 0;
  }
  private setup(cars: readonly CollisionBody[], c: number): void {
    const o = c * CS, C = this.C, B = this.B, a = this.ca[c], b = this.cb[c], A = cars[a].state, p = A.pos, kind = this.kind[c], nx = C[o], ny = C[o + 1], nz = C[o + 2];
    const ax = (C[o + RA] = C[o + 3] - p.x), ay = (C[o + RA + 1] = C[o + 4] - p.y), az = (C[o + RA + 2] = C[o + 5] - p.z); let bx = 0, by = 0, bz = 0;
    let vx = A.vel.x + A.angVel.y * az - A.angVel.z * ay, vy = A.vel.y + A.angVel.z * ax - A.angVel.x * az, vz = A.vel.z + A.angVel.x * ay - A.angVel.y * ax;
    if (b >= 0) { const S = cars[b].state; bx = C[o + 3] - S.pos.x; by = C[o + 4] - S.pos.y; bz = C[o + 5] - S.pos.z; vx -= S.vel.x + S.angVel.y * bz - S.angVel.z * by; vy -= S.vel.y + S.angVel.z * bx - S.angVel.x * bz; vz -= S.vel.z + S.angVel.x * by - S.angVel.y * bx; }
    C[o + RB] = bx; C[o + RB + 1] = by; C[o + RB + 2] = bz;
    const vn = vx * nx + vy * ny + vz * nz; let tx = vx - vn * nx, ty = 0, tz = vz - vn * nz; const l = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (l > 1e-4) { tx /= l; ty /= l; tz /= l; } else if (ny > 0.5 || ny < -0.5) { tx = 1; ty = 0; tz = 0; const d = nx; tx -= d * nx; ty -= d * ny; tz -= d * nz; const m = Math.hypot(tx, ty, tz); tx /= m; ty /= m; tz /= m; } else { tx = -nz; ty = 0; tz = nx; }
    C[o + TX] = tx; C[o + TX + 1] = ty; C[o + TX + 2] = tz; C[o + VN0] = vn; C[o + VT0] = l; C[o + LN] = 0; C[o + LT] = 0;
    const im = B[a * BS + IM] + (b >= 0 ? B[b * BS + IM] : 0);
    C[o + KN] = 1 / (im + this.ang(a, ax, ay, az, nx, ny, nz) + (b >= 0 ? this.ang(b, bx, by, bz, nx, ny, nz) : 0));
    C[o + KT] = 1 / (im + this.ang(a, ax, ay, az, tx, ty, tz) + (b >= 0 ? this.ang(b, bx, by, bz, tx, ty, tz) : 0));
    let e: number, mu: number; if (kind === WALL) { const w = MATS[this.mat[c]]; e = C[o + SOFT] ? 0 : restitution(w.e0, -vn); mu = w.mu; } else { e = restitution(CAR_E0, -vn); mu = CAR_MU; }
    C[o + MU] = mu; C[o + VT] = vn < 0 ? -e * vn : 0;
  }
  /** Angular part of the inverse effective mass: (r x d) . I^-1 (r x d). */
  private ang(i: number, rx: number, ry: number, rz: number, dx: number, dy: number, dz: number): number {
    const x = ry * dz - rz * dy, y = rz * dx - rx * dz, z = rx * dy - ry * dx, B = this.B, o = i * BS + II;
    return x * (B[o] * x + B[o + 1] * y + B[o + 2] * z) + y * (B[o + 1] * x + B[o + 3] * y + B[o + 4] * z) + z * (B[o + 2] * x + B[o + 4] * y + B[o + 5] * z);
  }
  private push(st: CarState, i: number, rx: number, ry: number, rz: number, jx: number, jy: number, jz: number): void {
    const B = this.B, o = i * BS, m = B[o + IM], v = st.vel, w = st.angVel, x = ry * jz - rz * jy, y = rz * jx - rx * jz, z = rx * jy - ry * jx, k = o + II;
    v.x += jx * m; v.y += jy * m; v.z += jz * m; w.x += B[k] * x + B[k + 1] * y + B[k + 2] * z; w.y += B[k + 1] * x + B[k + 3] * y + B[k + 4] * z; w.z += B[k + 2] * x + B[k + 4] * y + B[k + 5] * z;
  }
  private energy(c: CollisionBody, i: number): number {
    const v = c.state.vel, w = c.state.angVel, B = this.B, o = i * BS, I = c.spec.inertia, a = w.x * B[o + FXX] + w.y * B[o + FXX + 1] + w.z * B[o + FXX + 2], b = w.x * B[o + UXX] + w.y * B[o + UXX + 1] + w.z * B[o + UXX + 2], d = w.x * B[o + RXX] + w.y * B[o + RXX + 1] + w.z * B[o + RXX + 2];
    return 0.5 * ((v.x * v.x + v.y * v.y + v.z * v.z) / B[o + IM] + I.x * a * a + I.y * b * b + I.z * d * d);
  }
  private island(cars: readonly CollisionBody[], n: number, lo: number, hi: number, root: number): void {
    const B = this.B, P = this.parent, T = this.touched, C = this.C, idx = this.idx; let e0 = 0;
    for (let i = lo; i <= hi; i++) { if (!T[i]) continue; if (this.find(P[i]) !== root) continue; const v = cars[i].state.vel, w = cars[i].state.angVel, o = i * BS + V0; B[o] = v.x; B[o + 1] = v.y; B[o + 2] = v.z; B[o + 3] = w.x; B[o + 4] = w.y; B[o + 5] = w.z; e0 += this.energy(cars[i], i); }
    for (let pass = 0; pass < 2; pass++) {
      this.iterate(cars, n);
      let e1 = 0; for (let i = lo; i <= hi; i++) if (T[i] && this.find(i) === root) e1 += this.energy(cars[i], i);
      if (e1 <= e0 * (1 + 1e-9) + 1e-9) return;
      this.energyCuts++;
      if (pass === 0) { // no bounce, once more from the start
        for (let i = lo; i <= hi; i++) if (T[i] && this.find(i) === root) this.blend(cars[i], i, 0);
        for (let k = 0; k < n; k++) { const o = idx[k] * CS; C[o + VT] = 0; C[o + LN] = 0; C[o + LT] = 0; }
      } else { // scale all impulses to the energy minimum on the line between before and after: E(t) = e0 + b t + a t^2
        let ed = 0; for (let i = lo; i <= hi; i++) if (T[i] && this.find(i) === root) ed += this.diff(cars[i], i);
        const b = e1 - e0 - ed, t = ed > 0 ? clamp(-b / (2 * ed), 0, 1) : 0; for (let i = lo; i <= hi; i++) if (T[i] && this.find(i) === root) this.blend(cars[i], i, t);
        for (let k = 0; k < n; k++) { const o = idx[k] * CS; C[o + LN] *= t; C[o + LT] *= t; } return;
      }
    }
  }
  /** Kinetic energy of the change of velocity. */
  private diff(c: CollisionBody, i: number): number { const o = i * BS + V0, B = this.B, v = c.state.vel, w = c.state.angVel, a = v.x, b = v.y, d = v.z, e = w.x, f = w.y, g = w.z; v.x -= B[o]; v.y -= B[o + 1]; v.z -= B[o + 2]; w.x -= B[o + 3]; w.y -= B[o + 4]; w.z -= B[o + 5]; const r = this.energy(c, i); v.x = a; v.y = b; v.z = d; w.x = e; w.y = f; w.z = g; return r; }
  private blend(c: CollisionBody, i: number, t: number): void { const o = i * BS + V0, B = this.B, v = c.state.vel, w = c.state.angVel; v.x = lerp(B[o], v.x, t); v.y = lerp(B[o + 1], v.y, t); v.z = lerp(B[o + 2], v.z, t); w.x = lerp(B[o + 3], w.x, t); w.y = lerp(B[o + 4], w.y, t); w.z = lerp(B[o + 5], w.z, t); }
  private iterate(cars: readonly CollisionBody[], n: number): void {
    const { C, ca, cb, idx } = this;
    for (let it = 0; it < ITER; it++) { this.iterations++;
      let most = 0;
      for (let k = 0; k < n; k++) {
        const c = idx[k], o = c * CS, a = ca[c], b = cb[c], A = cars[a].state, S = b >= 0 ? cars[b].state : null, nx = C[o], ny = C[o + 1], nz = C[o + 2], tx = C[o + TX], ty = C[o + TX + 1], tz = C[o + TX + 2], ax = C[o + RA], ay = C[o + RA + 1], az = C[o + RA + 2], bx = C[o + RB], by = C[o + RB + 1], bz = C[o + RB + 2];
        let vx = A.vel.x + A.angVel.y * az - A.angVel.z * ay, vy = A.vel.y + A.angVel.z * ax - A.angVel.x * az, vz = A.vel.z + A.angVel.x * ay - A.angVel.y * ax;
        if (S) { vx -= S.vel.x + S.angVel.y * bz - S.angVel.z * by; vy -= S.vel.y + S.angVel.z * bx - S.angVel.x * bz; vz -= S.vel.z + S.angVel.x * by - S.angVel.y * bx; }
        // Friction first, against the normal impulse so far; then the normal, so that no overlap speed is left at the end
        const m = C[o + MU] * C[o + LN]; const j = clamp(C[o + LT] - (vx * tx + vy * ty + vz * tz) * C[o + KT], -m, m), d = j - C[o + LT]; C[o + LT] = j; const jx = d * tx, jy = d * ty, jz = d * tz;
        if (d !== 0) {
          this.push(A, a, ax, ay, az, jx, jy, jz); if (S) this.push(S, b, bx, by, bz, -jx, -jy, -jz);
          vx = A.vel.x + A.angVel.y * az - A.angVel.z * ay; vy = A.vel.y + A.angVel.z * ax - A.angVel.x * az; vz = A.vel.z + A.angVel.x * ay - A.angVel.y * ax;
          if (S) { vx -= S.vel.x + S.angVel.y * bz - S.angVel.z * by; vy -= S.vel.y + S.angVel.z * bx - S.angVel.x * bz; vz -= S.vel.z + S.angVel.x * by - S.angVel.y * bx; }
        }
        const vn = vx * nx + vy * ny + vz * nz, L = clamp(C[o + LN] - (vn - C[o + VT]) * C[o + KN], 0, C[o + LMAX]), dl = L - C[o + LN]; C[o + LN] = L;
        if (dl !== 0) { this.push(A, a, ax, ay, az, dl * nx, dl * ny, dl * nz); if (S) this.push(S, b, bx, by, bz, -dl * nx, -dl * ny, -dl * nz); const g = dl < 0 ? -dl : dl; if (g > most) most = g; }
      }
      if (most < 0.3) break;                                 // N s: well under a thousandth of a m/s
    }
  }

  /** Moves overlapping bodies apart without touching their velocity. */
  private separate(cars: readonly CollisionBody[], dt: number): void {
    const { C, ca, cb, B, fixX: X, fixY: Y, fixZ: Z, kind } = this; let c = 0;
    while (c < this.nc) { // contacts of one car pair or one car's walls sit together: use the deepest only
      const a = ca[c], b = cb[c], k = kind[c]; let best = c, e = c + 1; while (e < this.nc && ca[e] === a && cb[e] === b && kind[e] === k) { if (k === WALL ? C[e * CS] * C[best * CS] + C[e * CS + 2] * C[best * CS + 2] < 0.7 : false) break; if (C[e * CS + PEN] > C[best * CS + PEN]) best = e; e++; }
      const o = best * CS, pen = C[o + PEN] - SLOP; c = e; if (pen <= 0) continue;
      let d: number;
      if (k === WALL) { const w = MATS[this.mat[best]], hard = pen - w.crush; d = Math.min(0.8, Math.min(pen, w.crush) * 3 + Math.min(pen, 0.02) * 20) * dt * (w.crush > 0 ? 1 : 0) + (hard > 0 ? Math.min(0.012, hard * 0.15) : 0); }
      else d = Math.min(0.012, pen * 0.15);
      if (b >= 0) { const ma = B[a * BS + IM], mb = B[b * BS + IM], f = ma / (ma + mb); X[a] += C[o] * d * f; Y[a] += C[o + 1] * d * f; Z[a] += C[o + 2] * d * f; X[b] -= C[o] * d * (1 - f); Y[b] -= C[o + 1] * d * (1 - f); Z[b] -= C[o + 2] * d * (1 - f); }
      else { X[a] += C[o] * d; Y[a] += C[o + 1] * d; Z[a] += C[o + 2] * d; }
    }
    for (c = 0; c < this.nc; c++) for (let s = 0; s < 2; s++) { const i = s ? cb[c] : ca[c]; if (i < 0 || (X[i] === 0 && Y[i] === 0 && Z[i] === 0)) continue; const p = cars[i].state.pos; p.x += X[i]; p.y += Y[i]; p.z += Z[i]; X[i] = Y[i] = Z[i] = 0; }
  }

  // ─── events and damage
  private emit(e: SimEvent) { if (this.events.length > 511) this.events.shift(); this.events.push(e); }
  private report(cars: readonly CollisionBody[], dt: number): void {
    const { C, ca, cb, kind, B } = this, t = this.time, N = this.capacity; let c = 0;
    while (c < this.nc) {
      const a = ca[c], b = cb[c], k = kind[c]; let e = c, sum = 0, deep = c, app = 0, count = 0, work = 0;
      while (e < this.nc && ca[e] === a && cb[e] === b && kind[e] === k) { const o = e * CS, ln = C[o + LN]; sum += ln; work += Math.abs(C[o + LT]) * C[o + VT0]; if (-C[o + VN0] > app) { app = -C[o + VN0]; } if (ln > C[deep * CS + LN]) deep = e; if (ln > 0) count++; e++; }
      const o = deep * CS, x = C[o + 3], y = C[o + 4], z = C[o + 5];
      if (sum > 0) {
        const soft = C[o + SOFT] > 0, wall = k === WALL ? WALLS[this.mat[deep]] : undefined;
        if (app > 0.35) { // a new touch, announced once with the whole momentum to be stopped (a soft wall spreads it over the next steps)
          const last = k === CAR ? this.lastPair[a * N + b] : this.lastHit[a]; if (t - last > 0.15) { const im = B[a * BS + IM], imp = soft ? Math.max(sum, count > 1 ? app / im : app * C[o + KN]) : sum; this.emit({ type: 'hit', car: a, other: b >= 0 ? b : null, impulse: imp, x, y, z, nx: C[o], nz: C[o + 2], ...(wall ? { wall } : {}) }); }
        }
        if (k === CAR) this.lastPair[a * N + b] = t; else this.lastHit[a] = t;  // while touching, no new hit
        const power = work / dt; if (power > 2500 && t - this.lastScrape[a] > 0.05) { this.lastScrape[a] = t; this.emit({ type: 'scrape', car: a, strength: clamp(Math.sqrt(power / 2.5e5), 0, 1), x, y, z }); }
        for (let s = 0; s < (b >= 0 ? 2 : 1); s++) this.hurt(cars[s ? b : a], s ? b : a, c, e, sum, s ? -1 : 1, k === CAR ? 0.85 : MATS[this.mat[deep]].damage, work);
      }
      c = e;
    }
  }
  /** Adds an impulse to the running delta-v of the current crash and charges the growth of its severity to the body where the contacts are. */
  private hurt(car: CollisionBody, i: number, c0: number, c1: number, sum: number, sg: number, factor: number, work: number): void {
    const { C, B } = this, o = i * BS, t = this.time, fade = Math.exp(-(t - this.dvTime[i]) / 0.1); this.dvTime[i] = t;
    const acc = (this.dvAcc[i] = this.dvAcc[i] * fade + sum * factor * B[o + IM]), peak = (this.dvPeak[i] = Math.max(this.dvPeak[i] * Math.sqrt(fade), 0)); const grow = acc > peak ? severity(acc) - severity(peak) : 0; if (acc > peak) this.dvPeak[i] = acc;
    if (!car.assists.damage || (grow <= 0 && work <= 0)) return;
    const h = car.spec.halfExtents, fx = B[o + AX], fz = B[o + AZ];
    for (let c = c0; c < c1; c++) { const k = c * CS, w = C[k + LN] / sum; if (w <= 0) continue; const dx = C[k + 3] - B[o + CX], dz = C[k + 5] - B[o + CZ], px = clamp((dx * fx + dz * fz) / h.x, -1, 1), pz = clamp((-dx * fz + dz * fx) / h.z, -1, 1), nx = sg * (C[k] * fx + C[k + 2] * fz), nz = sg * (-C[k] * fz + C[k + 2] * fx); if (grow > 0) addImpactDamage(car.state.damage, grow * w, px, pz, nx, nz); if (work > 0) addScrapeDamage(car.state.damage, Math.abs(C[k + LT]) * C[k + VT0], px, pz); }
  }
  /** What the vehicle says about its floor or roof on the ground: sparks, and damage from hard landings. */
  private floor(car: CollisionBody, i: number, dt: number): void {
    const f = car.floor!, t = this.time, strength = clamp((f.impact - 0.15) / 2.5 + (0.35 * f.force * f.slide) / 1.5e5, 0, 1);
    if (strength > 0.03 && t - this.lastBottom[i] > 0.06) { this.lastBottom[i] = t; this.emit({ type: 'bottom', car: i, strength, x: f.x, y: f.y, z: f.z }); }
    const was = this.landAcc[i] * Math.exp(-(t - this.landTime[i]) / 0.06), now = was + Math.max(0, f.force / (car.mass ?? car.spec.mass) - 9.81) * dt; this.landTime[i] = t; this.landAcc[i] = now;
    if (car.assists.damage && now > 2) { const d = (v: number) => (v < 2 ? 0 : ((v - 2) / 9) ** 1.4); addLandingDamage(car.state.damage, d(now) - d(was)); }
  }
}
// Offsets into the per-car and per-contact blocks
const FXX = 0, UXX = 3, RXX = 6, AX = 9, AZ = 10, EX = 11, EY = 12, EZ = 13, CX = 14, CY = 15, CZ = 16, IM = 17, II = 18, V0 = 24, BS = 30;
const PEN = 6, LMAX = 7, SOFT = 8, RA = 9, RB = 12, TX = 15, VN0 = 18, VT0 = 19, LN = 20, LT = 21, KN = 22, KT = 23, MU = 24, VT = 25, CS = 26;
