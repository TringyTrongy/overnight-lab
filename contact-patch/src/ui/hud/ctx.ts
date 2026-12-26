import type { AppApi, LiveView, Settings, StandingRow } from '../../app/api';
import type { CarInfo } from './carinfo';
import type { Palette } from './scale';
/** What every part of the HUD may read besides the live view. One object, reused. */
export interface HudCtx { app: AppApi; pal: Palette; info: CarInfo; settings: Settings; /** real pixels per HUD unit */ u: number; dpr: number; compact: boolean; /** HUD clock, s */ t: number; dt: number; /** counts frames, for staggering the slow parts */ frame: number; reduced: boolean; w: number; h: number }
export interface Widget { update(v: LiveView, c: HudCtx): void; layout?(c: HudCtx): void; dispose?(): void }
/** StandingRow has no sideways position yet. If the app adds `lat`, the proximity arrows and the map use it. */
export type RowWithLat = StandingRow & { lat?: number };
/** Runs a slow part at a fixed pace. `due` is true at most `hz` times a second. */
export class Pace { private left = 0; private readonly every: number; constructor(hz: number, offset = 0) { this.every = 1 / hz; this.left = offset / hz; } due(dt: number): boolean { this.left -= dt; if (this.left > 0) return false; this.left = Math.max(0, this.left + this.every); return true; } force(): void { this.left = 0; } }
export function rowOf(rows: readonly StandingRow[], car: number): StandingRow | null { for (let i = 0; i < rows.length; i++) if (rows[i].car === car) return rows[i]; return null; }
