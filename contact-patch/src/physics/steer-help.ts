// Steering help (assists.steerHelp): a light hand on the wheel that knows where the road goes. Rules and tuning: docs/feel.md
//  - It adds to the player's steering, never replaces it, and its own part is small: it cannot make the car slide.
//  - It fills in what is missing and rounds off what is too much, as long as the player's steering is about right on average.
//  - A player who keeps steering somewhere else means it: within half a second the help lets go.
//  - It does not care which part of the road the player uses. It follows the bend, and leans back in only near the edges or far off the line.
import { clamp, clamp01, smoothstep } from '../core/math';
import type { RacingLine } from '../core/types';
import type { TrackModel } from '../track/model';

export class SteerHelp {
  /** What the help adds to the steering, as a fraction of full lock, right positive. */
  add = 0;
  /** How far the player's steering has been from what the road needs lately. */
  private mind = 0;
  reset(): void { this.add = this.mind = 0; }

  /**
   * Works out the help. Call it at 100 Hz or so. `hint`, `s`, `lat`: where the CG is. `mx`, `mz`: unit direction of travel. `peak`: slip angle of best grip. `grip`: cornering the car can do now, m/s^2. `under`: its understeer, rad s^2/m.
   * `tail`: slip of the rear axle as a share of its best angle. `guide` is the line to lean toward, or null for the middle of the road.
   */
  update(level: number, player: number, track: TrackModel, guide: RacingLine | null, hint: number, s: number, lat: number, mx: number, mz: number, v: number, wheelbase: number, lock: number, peak: number, grip: number, under: number, tail: number, dt: number): void {
    let to = 0; const n = track.n;
    if (level > 0 && v > 4 && track.curvature !== undefined && hint >= 0) {
      // The bend a moment ahead, and where the line is here
      const ahead = s + 0.22 * v, w = (track.wl[hint] + track.wr[hint]) / 2, mid = (track.wr[hint] - track.wl[hint]) / 2; let bend: number, off: number, lean = 0;
      if (guide !== null) { const m = guide.n, a = ahead / guide.ds, i = Math.floor(a) % m, k = (i + 1) % m, u = a - Math.floor(a), b = Math.floor(s / guide.ds) % m, c = (b + 1) % m; bend = -(guide.curvature[i] + (guide.curvature[k] - guide.curvature[i]) * u); off = lat - guide.lat[b]; lean = Math.atan2(guide.lat[c] - guide.lat[b], guide.ds); }
      else { const i = Math.floor(ahead / track.ds) % n; bend = -track.curvature[i]; off = lat - mid; }
      const tx = track.tx[hint], tz = track.tz[hint], along = mx * tx + mz * tz, across = -mx * tz + mz * tx, turn = Math.atan2(across, along) - lean, out = Math.abs(lat - mid) - w; // turn: direction of travel, right of the line
      if (along > 0.5 && out < 6) {
        // Free to roam a band around the line; past it, or near the edge of the road, the help leans back in. `soon`: how far over the edge the car will be in half a second
        const free = Math.min(1.6, 0.3 * w), stray = off > free ? off - free : off < -free ? off + free : 0, side = lat > mid ? 1 : -1, soon = out + 0.5 * v * Math.max(0, Math.sin(turn + lean) * side), edge = (0.8 * smoothstep(-2.4, -0.6, out) + 2.2 * smoothstep(-1.6, 0.4, soon)) * side * clamp(grip / 13, 1, 3), c = Math.min(1.1, v / 16);
        const kap = clamp(bend - (1.5 * c * turn) / v - (c * c * (clamp(stray, -2, 2) + edge)) / (v * v), -grip / (v * v), grip / (v * v)); // right positive
        const need = (Math.atan(wheelbase * kap) + under * v * v * kap) / lock, cap = (0.6 * level * peak) / lock + (level * Math.abs(Math.atan(wheelbase * kap))) / lock;
        this.mind += (player - need - this.mind) * Math.min(1, dt / 0.3);
        to = clamp(level * (need - player), -cap, cap) * (1 - smoothstep(0.35, 0.9, (Math.abs(this.mind) * lock) / peak)) * clamp01((v - 4) / 4) * (1 - smoothstep(0.9, 1.3, tail));
      }
    }
    this.add += (to - this.add) * Math.min(1, dt / 0.05);
  }
}
