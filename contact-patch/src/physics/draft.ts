// Slipstream. Every moving car drags a wake: air that already moves along with it. A car in that air sees less wind,
// so it has less drag, and less downforce, a little more so at the front.
// Works in track coordinates (gap along s, offset in lat), so the wake follows the road round a corner as the real one does.
// The wake lies where the leader drove, not where it is now: a car that has just swapped sides leaves its hole in the old place.
// A car with downforce throws its wake upwards. Near the bumper everything behind is in it; further back it passes over the
// follower's front wing and floor, while the tall parts that make the drag stay in it. So downforce comes back sooner than drag.
import { clamp01, loopDelta, smoothstep } from '../core/math';

/** The multipliers a vehicle reads before it steps. All 1 in clean air. */
export interface DraftTarget { draftDrag?: number; draftFront?: number; draftRear?: number }

export const WAKE = {
  /** Share of the leader's speed that the air right behind it has picked up, for a car of 0.75 m^2 drag area. */
  peak: 0.2,
  /** Distance over which the deficit halves, m. */
  halfLength: 26,
  /** Half width of the wake at the bumper and its growth per metre, m. */
  width: 1.05, spread: 0.045,
  range: 160,
  /** Downforce loss at the bumper as a multiple of the drag loss: the front works in the dirtiest air. */
  front: 1, rear: 0.77,
  /** The downforce loss halves (against the drag loss) over `rise` / (lift coefficient times area of the leader) metres: about 25 m behind a big single-seater. */
  rise: 135,
  maxDeficit: 0.21,
} as const;

/**
 * Wake speed deficit as a fraction of the leader's speed. gap: bumper to bumper, m; offset: lateral, m;
 * leadSpeed m/s; dragArea = cd * area of the leader, m^2.
 */
export function wakeDeficit(gap: number, offset: number, leadSpeed: number, dragArea = 0.75): number {
  if (gap > WAKE.range || gap < -2 || leadSpeed < 8) return 0;
  const d = gap < 0 ? 0 : gap, w = WAKE.width + WAKE.spread * d, q = offset / w; if (q > 3 || q < -3) return 0;
  let u = (WAKE.peak / (1 + d / WAKE.halfLength)) * Math.exp(-q * q) * Math.sqrt(dragArea < 0.4 ? 0.4 / 0.75 : dragArea > 1.2 ? 1.6 : dragArea / 0.75);
  if (gap < 0.5) u *= smoothstep(-2, 0.5, gap);              // alongside: no tow
  if (leadSpeed < 22) u *= smoothstep(8, 22, leadSpeed);
  if (d > WAKE.range - 40) u *= (WAKE.range - d) / 40;
  return u;
}
/** How much of the wake still reaches the wings and the floor of a car `gap` m behind, 0..1. downforceArea = (clFront + clRear) * area of the leader, m^2. */
export const wakeReach = (gap: number, downforceArea: number): number => 1 / (1 + ((gap > 0 ? gap : 0) * (downforceArea > 0 ? downforceArea : 0)) / WAKE.rise);
/** Fraction of drag lost for a car at `speed` in air moving with it at `du` m/s. */
export const dragLoss = (du: number, speed: number): number => { const r = 1 - clamp01(du / speed); return 1 - r * r; };

export interface DraftBody { spec: { halfExtents: { x: number }; aero: { cd: number; area: number; clFront: number; clRear: number } }; state: { speed: number; draft: number } }

/** Where each car has been across the road, every few metres, for as far back as its wake reaches. */
const STEP = 4, SLOTS = 64;
class Trails {
  private readonly lat = new Float32Array(64 * SLOTS); private readonly at = new Int32Array(64 * SLOTS).fill(-1); private readonly last = new Int32Array(64).fill(-1); private readonly was = new Float32Array(64);
  /** Notes where car `i` is now. A jump (put back on the road) starts a new trail. */
  mark(i: number, s: number, lat: number, L: number): void {
    const n = Math.max(1, Math.ceil(L / STEP)), b = Math.min(n - 1, Math.floor(s / STEP)), p = this.last[i]; if (b === p) return; const o = i * SLOTS; let k = p < 0 ? -1 : b - p; if (k < -n / 2) k += n;
    if (p >= 0 && k < 0 && k > -3) return; // rolled back a little
    if (k < 0 || k > 12) { this.at.fill(-1, o, o + SLOTS); k = 1; }
    for (let q = k - 1; q >= 0; q--) { const c = b - q < 0 ? b - q + n : b - q, j = o + (c % SLOTS); this.at[j] = c; this.lat[j] = lat + (this.was[i] - lat) * (q / k); } this.last[i] = b; this.was[i] = lat;
  }
  /** Where car `i` was across the road when it passed `s`, or `now` when that is unknown. */
  where(i: number, s: number, now: number, L: number): number { const n = Math.max(1, Math.ceil(L / STEP)), b = Math.min(n - 1, Math.floor(s / STEP)), j = i * SLOTS + (b % SLOTS); return this.at[j] === b ? this.lat[j] : now; }
}

/** Updates every car's slipstream. `order` lists car indices by rising s. Smoothed so that ducking out is felt over about a tenth of a second. */
export class Slipstream {
  private readonly sum = new Float64Array(64); private readonly push = new Float64Array(64); private readonly foul = new Float64Array(64); private readonly trails = new Trails();
  update(cars: (DraftBody & DraftTarget)[], order: Int32Array, count: number, s: Float64Array, lat: Float64Array, ghost: Uint8Array, L: number, dt: number): void {
    const S = this.sum, P = this.push, F = this.foul; for (let k = 0; k < count; k++) { const i = order[k]; S[i] = P[i] = F[i] = 0; this.trails.mark(i, s[i], lat[i], L); }
    if (count > 1) for (let k = 0; k < count; k++) {
      const i = order[k]; if (ghost[i]) continue; const a = cars[i], vi = a.state.speed; if (vi < 8) continue;
      for (let m = 1; m < count; m++) {                       // walk forward through the cars ahead
        const j = order[k + m < count ? k + m : k + m - count], ds = loopDelta(s[i], s[j], L);
        if (ds > WAKE.range + 6) break; if (ds < 0) { if (ds < -20) break; continue; } if (ghost[j]) continue;
        const b = cars[j], vj = b.state.speed, gap = ds - a.spec.halfExtents.x - b.spec.halfExtents.x, off = lat[i] - lat[j], A = b.spec.aero;
        const u = wakeDeficit(gap, lat[i] - this.trails.where(j, s[i], lat[j], L), vj, A.cd * A.area); if (u > 0) { const du = (u * vj) / vi, df = du * wakeReach(gap, (A.clFront + A.clRear) * A.area); S[i] += du * du; F[i] += df * df; }
        // The follower's nose fills the leader's low pressure: a small shove for the car in front
        if (gap < 8 && gap > -1 && off < 2 && off > -2) P[j] = Math.max(P[j], 0.05 * Math.exp(-Math.max(0, gap) / 2.5) * (1 - Math.abs(off) / 2) * smoothstep(8, 22, vi));
      }
    }
    const f = 1 - Math.exp(-dt / 0.12);
    for (let k = 0; k < count; k++) {
      const i = order[k], c = cars[i], du = Math.min(WAKE.maxDeficit, Math.sqrt(S[i])), loss = du * (2 - du), dd = Math.min(WAKE.maxDeficit, Math.sqrt(F[i])), foul = dd * (2 - dd);
      const td = (1 - loss) * (1 - P[i]), tf = 1 - foul * WAKE.front, tr = 1 - foul * WAKE.rear;
      const d0 = c.draftDrag ?? 1, f0 = c.draftFront ?? 1, r0 = c.draftRear ?? 1;
      c.draftDrag = d0 + (td - d0) * f; c.draftFront = f0 + (tf - f0) * f; c.draftRear = r0 + (tr - r0) * f;
      c.state.draft = clamp01((1 - c.draftDrag) / 0.35);
    }
  }
}
