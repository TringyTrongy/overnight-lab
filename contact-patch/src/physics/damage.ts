// Turns impacts into CarDamage. Severity follows the change of velocity a hit causes (delta-v), the measure crash research uses,
// so it does not matter whether a rigid wall delivers it in one step or a tyre stack spreads it over fifty.
import { clamp01, smoothstep } from '../core/math';
import type { CarDamage } from '../core/types';

/** Damage 0..1 of one impact with a change of velocity of `dv` m/s against something rigid. Nothing below 1.2 m/s, a write-off near 21 m/s. */
export const severity = (dv: number): number => (dv <= 1.2 ? 0 : Math.min(1.2, Math.pow((dv - 1.2) / 20, 1.3)));

/** Weights of the last classifyHit call, reused. */
const W = { front: 0, rear: 0, side: 0, wheel: 0 };
function classifyHit(px: number, pz: number, nx: number, nz: number) {
  const along = Math.abs(nx), across = Math.abs(nz), f = clamp01((px - 0.3) / 0.5), r = clamp01((-px - 0.3) / 0.5), sd = clamp01((Math.abs(pz) - 0.3) / 0.5);
  W.front = f * (0.3 + 0.7 * along); W.rear = r * (0.3 + 0.7 * along); W.side = sd * (0.2 + 0.8 * across);
  W.wheel = sd * across * smoothstep(0.2, 0.45, Math.abs(px));   // wheels sit near |px| = 0.55, a door hit spares them
}

/**
 * Adds `amount` (a share of severity) at a place on the body.
 * px, pz: contact point relative to the box centre divided by the half extents (px +1 nose, pz +1 right side).
 * nx, nz: horizontal push direction in body axes.
 */
export function addImpactDamage(d: CarDamage, amount: number, px: number, pz: number, nx: number, nz: number): void {
  if (!(amount > 0)) return;
  classifyHit(px, pz, nx, nz);
  d.front = clamp01(d.front + amount * W.front); d.rear = clamp01(d.rear + amount * W.rear);
  if (pz >= 0) d.right = clamp01(d.right + amount * W.side); else d.left = clamp01(d.left + amount * W.side);
  d.aero = clamp01(d.aero + amount * (0.9 * W.front + 0.75 * W.rear + 0.12 * W.side));
  d.suspension = clamp01(d.suspension + amount * (0.85 * W.wheel + 0.25 * W.front + 0.15 * W.rear));
  // Radiators and gearbox only suffer once the bodywork in front of them has gone
  d.engine = clamp01(d.engine + amount * 0.8 * (W.front * smoothstep(0.25, 0.7, d.front) + 0.45 * W.rear * smoothstep(0.35, 0.8, d.rear)));
}
/** Slow wear of a panel from scraping: `joules` of friction work. About 9 MJ ruins a side. */
export function addScrapeDamage(d: CarDamage, joules: number, px: number, pz: number): void {
  const a = joules / 9e6;
  if (Math.abs(pz) > 0.5) { if (pz > 0) d.right = clamp01(d.right + a); else d.left = clamp01(d.left + a); }
  if (px > 0.6) { d.front = clamp01(d.front + a * 0.5); d.aero = clamp01(d.aero + a * 0.4); }
}
/** Hard landing or bottoming: `dv` m/s of vertical speed taken by the floor. */
export function addLandingDamage(d: CarDamage, amount: number): void {
  d.suspension = clamp01(d.suspension + amount); d.aero = clamp01(d.aero + amount * 0.5);
}

export const worstDamage = (d: CarDamage): number => Math.max(d.front, d.rear, d.left, d.right, d.aero, d.engine, d.suspension);
/** Pit stop repair. `amount` 1 fixes everything; call it with dt / repairSeconds(d at arrival) to repair gradually. Engine damage is only half recoverable in a stop unless `full`. */
export function repairDamage(d: CarDamage, amount = 1, full = false): void {
  const k = clamp01(amount);
  d.front = Math.max(0, d.front - k); d.rear = Math.max(0, d.rear - k); d.left = Math.max(0, d.left - k); d.right = Math.max(0, d.right - k);
  d.aero = Math.max(0, d.aero - k); d.suspension = Math.max(0, d.suspension - k); d.engine = Math.max(0, full ? d.engine - k : d.engine * (1 - 0.5 * k));
}
/** How long the crew needs for a full repair, seconds. Light scuffs cost nothing. */
export function repairSeconds(d: CarDamage): number {
  const q = (v: number, t: number) => (v < 0.05 ? 0 : t * (0.35 + 0.65 * v));
  return q(d.aero, 9) + q(d.suspension, 16) + q(d.engine, 12) + q(Math.max(d.front, d.rear), 5) + q(Math.max(d.left, d.right), 3);
}
