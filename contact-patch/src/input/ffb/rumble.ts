import type { FfbInput } from '../index';
import { clamp01, fin, smoothstep } from '../util';

export interface Rumble { strong: number; weak: number; left: number; right: number }
/** What each motor of a pad does: the heavy one for kerbs and hits, the light one for road and sliding, the triggers for the tyres' limit. */
export class RumbleMix {
  readonly out: Rumble = { strong: 0, weak: 0, left: 0, right: 0 };
  private hit = 0; private shift = 0; private last = 0;
  pulse(kind: 'shift' | 'impact', strength: number): void { const k = clamp01(fin(strength)); if (kind === 'shift') this.shift = Math.max(this.shift, k); else this.hit = Math.max(this.hit, k); }
  reset(): void { this.hit = this.shift = this.last = 0; const o = this.out; o.strong = o.weak = o.left = o.right = 0; }
  step(f: FfbInput, gain: number, brake: number, throttle: number, dt: number): Rumble {
    const g = clamp01(fin(gain)), d = Math.min(0.1, Math.max(0, fin(dt))), o = this.out, moving = smoothstep(1, 8, Math.abs(fin(f.speed)));
    const hit = clamp01(fin(f.impact)); if (hit > this.last + 0.08) this.hit = Math.max(this.hit, hit); this.last = hit;
    const slip = clamp01((fin(f.slipFront) - 0.9) / 0.7) * moving, kerb = clamp01(fin(f.kerb)) * moving, road = clamp01(fin(f.roadShake)) * moving;
    o.strong = clamp01((kerb * 0.6 + this.hit + this.shift * 0.35 + slip * 0.1) * g); o.weak = clamp01((road * 0.3 + slip * 0.45 + kerb * 0.35 + this.shift * 0.5 + this.hit * 0.6) * g);
    o.left = clamp01((slip * clamp01(fin(brake)) * 0.7 + kerb * 0.15) * g); o.right = clamp01((this.shift * 0.5 + road * clamp01(fin(throttle)) * 0.12) * g);
    // Motors need about a twentieth of a second to be felt at all, so knocks linger a little.
    this.hit *= Math.exp(-d / 0.12); this.shift *= Math.exp(-d / 0.05); if (this.hit < 0.02) this.hit = 0; if (this.shift < 0.02) this.shift = 0;
    return o;
  }
}
interface Actuator { effects?: readonly string[]; type?: string; playEffect?(t: string, p: Record<string, number>): Promise<unknown>; reset?(): Promise<unknown> }
export const actuatorOf = (p: Gamepad | null): Actuator | null => { const a = (p as unknown as { vibrationActuator?: Actuator } | null)?.vibrationActuator; return a && typeof a.playEffect === 'function' ? a : null; };

/** Sends short overlapping effects. Each one ends by itself, so a page that stops cannot leave a pad buzzing. */
export class RumblePlayer {
  private wait = 0; private on = false; private noTriggers = false;
  play(a: Actuator, r: Rumble, dt: number): void {
    this.wait -= dt; if (this.wait > 0) return;
    if (r.strong < 0.01 && r.weak < 0.01 && r.left < 0.01 && r.right < 0.01) { if (this.on) this.stop(a); return; }
    this.on = true; this.wait = 0.045;
    const p = { startDelay: 0, duration: 110, strongMagnitude: r.strong, weakMagnitude: r.weak };
    const triggers = !this.noTriggers && !!a.effects?.includes('trigger-rumble');
    try { a.playEffect!(triggers ? 'trigger-rumble' : 'dual-rumble', triggers ? { ...p, leftTrigger: r.left, rightTrigger: r.right } : p).catch(() => { if (triggers) this.noTriggers = true; }); } catch { this.noTriggers = true; }
  }
  stop(a: Actuator | null): void { this.on = false; this.wait = 0; try { a?.reset?.()?.catch?.(() => {}); } catch { /* nothing to stop */ } }
}
