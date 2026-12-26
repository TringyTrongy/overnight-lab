import type { ActionId } from './index';
import type { PadState } from './padstate';
import type { Source } from './sources';
import { clamp } from './util';

type StepId = 'rest' | 'left' | 'right' | 'throttle' | 'brake' | 'clutch';
const WHEEL: readonly StepId[] = ['rest', 'left', 'right', 'throttle', 'brake', 'clutch'], PEDALS: readonly StepId[] = ['rest', 'throttle', 'brake', 'clutch'];
const PROMPT: Record<StepId, string> = {
  rest: 'Centre the wheel, press each pedal once, take your feet off, then choose Next.',
  left: 'Turn the wheel all the way to the left, hold it there, then choose Next.',
  right: 'Turn the wheel all the way to the right, hold it there, then choose Next.',
  throttle: 'Press the throttle all the way down, let go, then choose Next.',
  brake: 'Press the brake all the way down, let go, then choose Next.',
  clutch: 'Press the clutch all the way down, let go, then choose Next. No clutch pedal? Just choose Next.',
};
const RETRY: Partial<Record<StepId, string>> = {
  left: 'I did not see the wheel move. Turn it all the way to the left, hold it there, then choose Next.',
  right: 'I did not see the wheel go the other way. Turn it all the way to the right, hold it there, then choose Next.',
  throttle: 'I did not see a pedal move. Press the throttle all the way down, let go, then choose Next.',
  brake: 'I did not see another pedal move. Press the brake all the way down, let go, then choose Next.',
};

/** A pedal must travel this far, on the -1..1 scale, to count. */
const MIN_TRAVEL = 0.25;

/** Walks through the calibration and learns which axis is which, its ends and its rest position. Nothing is written until the last step. */
export class Calibration {
  readonly pad: PadState; private readonly steps: readonly StepId[]; private at = 0; private retry = false;
  private readonly rest = new Float32Array(32); private readonly min = new Float32Array(32); private readonly max = new Float32Array(32);
  private steer = -1; private left = 0; private right = 0;
  private readonly found: Partial<Record<ActionId, Source>> = {};
  constructor(pad: PadState) { this.pad = pad; this.steps = pad.info.kind === 'pedals' ? PEDALS : WHEEL; this.mark(); }
  get prompt(): string | null { const s = this.steps[this.at]; return s ? (this.retry && RETRY[s]) || PROMPT[s] : null; }
  get stepId(): string | null { return this.steps[this.at] ?? null; }
  get progress(): number { return this.at / this.steps.length; }

  private mark(): void { for (let i = 0; i < 32; i++) this.min[i] = this.max[i] = this.pad.axes[i]; }
  poll(): void {
    for (let i = 0; i < this.pad.nAxes; i++) {
      if (this.pad.justWoke[i]) { this.min[i] = this.max[i] = this.pad.axes[i]; continue; }
      this.min[i] = Math.min(this.min[i], this.pad.axes[i]); this.max[i] = Math.max(this.max[i], this.pad.axes[i]);
    }
  }
  private taken(i: number): boolean { if (i === this.steer) return true; for (const k in this.found) { const s = this.found[k as ActionId]!; if (s.t === 'axis' && s.i === i) return true; } return false; }
  /** The free axis that went furthest from rest. A hat packed in an axis jumps outside -1..1 and is left out. */
  private furthest(): { i: number; end: number } | null {
    let best = -1, far = MIN_TRAVEL, end = 0;
    for (let i = 0; i < this.pad.nAxes; i++) {
      if (this.taken(i) || !this.pad.awake[i] || Math.abs(this.rest[i]) > 1.05 || this.max[i] > 1.05 || this.min[i] < -1.05) continue;
      const up = this.max[i] - this.rest[i], down = this.rest[i] - this.min[i], d = Math.max(up, down);
      if (d > far) { far = d; best = i; end = up > down ? this.max[i] : this.min[i]; }
    }
    return best < 0 ? null : { i: best, end };
  }
  /** Returns true once finished. */
  next(): boolean {
    const step = this.steps[this.at]; if (!step) return true;
    let ok = true;
    if (step === 'rest') this.rest.set(this.pad.axes);
    else if (step === 'left') { const f = this.furthest(); if (f) { this.steer = f.i; this.left = f.end; } else ok = false; }
    else if (step === 'right') {
      const i = this.steer, dir = Math.sign(this.rest[i] - this.left), end = dir > 0 ? this.max[i] : this.min[i];
      if ((end - this.rest[i]) * dir > MIN_TRAVEL) this.right = end; else ok = false;
    } else {
      const f = this.furthest();
      if (f) {
        // Pull both ends in slightly, so a pedal that rests a hair off its stop still reads nothing and full is always reachable.
        const r = this.rest[f.i], d = f.end - r;
        this.found[step] = { t: 'axis', i: f.i, lo: clamp(r + d * 0.03, -1, 1), hi: clamp(f.end - d * 0.03, -1, 1) };
      } else if (step !== 'clutch') ok = false;
    }
    this.retry = !ok;
    if (ok) this.at++;
    this.mark();
    return ok && this.at >= this.steps.length;
  }
  apply(): void {
    const map = this.pad.profile.map;
    if (this.steer >= 0) {
      // Nobody leans on the stop with a ruler: a turn that got nearly there means the end.
      const snap = (v: number) => (Math.abs(v) > 0.9 ? Math.sign(v) : v); this.left = snap(this.left); this.right = snap(this.right);
      const mid = (this.left + this.right) / 2, span = Math.abs(this.right - this.left), rest = this.rest[this.steer];
      map.steer = [{ t: 'axis', i: this.steer, lo: clamp(this.left, -1, 1), hi: clamp(this.right, -1, 1), c: clamp(Math.abs(rest - mid) < span * 0.06 ? rest : mid, -1, 1) }];
    }
    for (const a of ['throttle', 'brake', 'clutch'] as const) {
      const s = this.found[a]; if (!s && a !== 'clutch') continue;
      map[a] = [...(map[a] ?? []).filter(o => o.t === 'btn'), ...(s ? [s] : [])];
    }
    this.pad.profile.calibrated = this.pad.profile.custom = true;
  }
}
