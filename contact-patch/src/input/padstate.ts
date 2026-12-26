import type { DeviceInfo } from './devices';
import { type ActionMap, axisSigned, axisTravel, hatHeld, type Source } from './sources';
import { clamp } from './util';
import { actionInfo } from './actions';
import type { ActionId } from './index';

/** What is remembered about one model of controller between sessions. */
export interface Profile { name: string; map: ActionMap; rotation: number; calibrated: boolean; /** The player changed something: only then is it worth saving. */ custom: boolean }

const AXES = 32, BUTTONS = 128;

/**
 * Live state of one connected controller.
 *
 * The trap this class exists for: until a device sends its first report the browser shows every axis as exactly 0. For a pedal that
 * rests at +1, 0 means half pressed. So an axis counts as asleep, reading nothing pressed, until its value has changed once
 * or it is seen at a value other than 0. Axes of pedals that are not plugged in never wake.
 */
export class PadState {
  readonly axes = new Float32Array(AXES); readonly buttons = new Float32Array(BUTTONS);
  readonly awake = new Uint8Array(AXES);
  /** Buttons that have shown a value between 0 and 1: triggers. The rest are plain switches. */
  readonly analogue = new Uint8Array(BUTTONS);
  /** Axis values at the moment of waking, used once to spot a pedal whose direction was guessed the wrong way round. */
  readonly wokeAt = new Float32Array(AXES); readonly justWoke = new Uint8Array(AXES);
  nAxes = 0; nButtons = 0; seen = false; connected = true;
  /** Biggest change of any axis or press since the last poll, to tell which device is in use. */
  activity = 0;
  pad: Gamepad | null = null;
  readonly id: string; readonly index: number; readonly info: DeviceInfo; readonly profileKey: string; profile: Profile;
  constructor(id: string, index: number, info: DeviceInfo, profileKey: string, profile: Profile) { this.id = id; this.index = index; this.info = info; this.profileKey = profileKey; this.profile = profile; if (info.standard) this.analogue[6] = this.analogue[7] = 1; }

  read(p: Gamepad): void {
    this.pad = p; this.connected = p.connected !== false; this.activity = 0; this.justWoke.fill(0);
    this.nAxes = Math.min(p.axes.length, AXES); this.nButtons = Math.min(p.buttons.length, BUTTONS);
    for (let i = 0; i < this.nAxes; i++) {
      const raw = p.axes[i], v = Number.isFinite(raw) ? clamp(raw, -4, 4) : this.axes[i];
      if (!this.awake[i]) { if (v !== 0) { this.awake[i] = 1; this.justWoke[i] = 1; this.wokeAt[i] = v; } }
      else if (this.seen) this.activity = Math.max(this.activity, Math.abs(v - this.axes[i]));
      this.axes[i] = v;
    }
    for (let i = 0; i < this.nButtons; i++) {
      const b = p.buttons[i], v = b ? clamp(Number.isFinite(b.value) ? b.value : 0, 0, 1) || (b.pressed ? 1 : 0) : 0;
      if (v > 0.5 && this.buttons[i] <= 0.5) this.activity = 1; else this.activity = Math.max(this.activity, Math.abs(v - this.buttons[i]));
      this.buttons[i] = v; if (v > 0.02 && v < 0.98) this.analogue[i] = 1;
    }
    if (!this.seen) { this.seen = true; this.activity = 0; }
  }
  /** 0..1 for every source except whole-axis steering, which is -1..1. */
  value(s: Source, signed: boolean): number {
    if (s.t === 'key') return 0;
    if (s.t === 'btn') return this.buttons[s.i];
    if (s.i >= this.nAxes || !this.awake[s.i]) return 0;
    const v = this.axes[s.i];
    if (s.t === 'hat') return hatHeld(v, s.dir) ? 1 : 0;
    if (signed) return axisSigned(v, s);
    return axisTravel(v, s);
  }
  held(s: Source): boolean { return this.value(s, false) > 0.5; }

  /**
   * An uncalibrated pedal that wakes up already at its far end was almost certainly wired the other way round: feet are rarely flat
   * on the floor before the first report. Turn it over.
   */
  fixInversion(): boolean {
    if (this.profile.calibrated || this.info.standard) return false;
    let changed = false;
    for (const a in this.profile.map) {
      const id = a as ActionId; if (actionInfo(id).kind !== 'analog' || id === 'steerLeft' || id === 'steerRight') continue;
      for (const s of this.profile.map[id]!) {
        if (s.t !== 'axis' || !this.justWoke[s.i] || Math.abs(s.hi - s.lo) < 1.5) continue;
        if (Math.abs(this.wokeAt[s.i] - s.hi) < 0.03) { const t = s.lo; s.lo = s.hi; s.hi = t; changed = true; }
      }
    }
    return changed;
  }
}
