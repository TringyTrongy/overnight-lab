import type { ActionId } from './index';
import { isAction } from './actions';
import { clamp } from './util';

/** One physical thing an action listens to. Axis values run -1..1 as the Gamepad API reports them. */
export type Source =
  | { t: 'key'; code: string }
  | { t: 'btn'; i: number }
  /** `lo` is the raw value that means nothing pressed (or full left for `steer`), `hi` the raw value for full (or full right). `c` is the straight-ahead raw value, steering only. */
  | { t: 'axis'; i: number; lo: number; hi: number; c?: number }
  /** One direction of a hat switch that the browser packs into a single axis. */
  | { t: 'hat'; i: number; dir: HatDir };
export type HatDir = 'up' | 'right' | 'down' | 'left';
export type ActionMap = Partial<Record<ActionId, Source[]>>;

export const MAX_SOURCES = 6;

/** Eight positions spread evenly over -1..1, clockwise from up. At rest the value lies outside that span (8/7 or 23/7 are typical). */
export function hatOctant(v: number): number {
  if (!Number.isFinite(v) || v < -1.05 || v > 1.05) return -1;
  const p = (v + 1) * 3.5, n = Math.round(p);
  return Math.abs(p - n) < 0.2 ? n : -1;
}
const HAT: Record<HatDir, readonly number[]> = { up: [7, 0, 1], right: [1, 2, 3], down: [3, 4, 5], left: [5, 6, 7] };
export const hatHeld = (v: number, dir: HatDir): boolean => { const o = hatOctant(v); return o >= 0 && HAT[dir].includes(o); };

/** Pedal-like reading, 0..1. */
export const axisTravel = (raw: number, s: { lo: number; hi: number }): number => (s.hi === s.lo ? 0 : clamp((raw - s.lo) / (s.hi - s.lo), 0, 1) + 0);
/** Steering reading, -1 left .. 1 right, with separate scaling each side of centre. */
export function axisSigned(raw: number, s: { lo: number; hi: number; c?: number }): number {
  const c = s.c ?? (s.lo + s.hi) / 2;
  const right = (raw - c) * (s.hi - c) > 0;
  const span = right ? s.hi - c : c - s.lo;
  return span === 0 ? 0 : clamp((raw - c) / span, -1, 1);
}

export const sameSource = (a: Source, b: Source): boolean => {
  if (a.t !== b.t) return false;
  if (a.t === 'key') return a.code === (b as typeof a).code;
  if (a.i !== (b as { i: number }).i) return false;
  if (a.t === 'hat') return a.dir === (b as typeof a).dir;
  // Two halves of one stick are different sources, the same half is not.
  if (a.t === 'axis') return Math.sign(a.hi - a.lo) === Math.sign((b as typeof a).hi - (b as typeof a).lo);
  return true;
};
/** Would pressing `a` also trigger `b`? A whole-axis binding overlaps either half. */
export const overlaps = (a: Source, b: Source): boolean => {
  if (sameSource(a, b)) return true;
  if (a.t !== 'axis' || b.t !== 'axis' || a.i !== b.i) return false;
  const full = (s: typeof a) => Math.abs(s.hi - s.lo) > 1.5;
  return full(a) || full(b);
};

const num = (x: unknown, a: number, b: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= a && x <= b;
export function readSource(x: unknown, keyboard: boolean): Source | null {
  if (!x || typeof x !== 'object') return null;
  const s = x as Record<string, unknown>;
  if (keyboard) return s.t === 'key' && typeof s.code === 'string' && /^[A-Za-z0-9]{1,32}$/.test(s.code) ? { t: 'key', code: s.code } : null;
  if (!num(s.i, 0, 127) || !Number.isInteger(s.i)) return null;
  if (s.t === 'btn') return { t: 'btn', i: s.i };
  if (s.t === 'hat') return s.dir === 'up' || s.dir === 'down' || s.dir === 'left' || s.dir === 'right' ? { t: 'hat', i: s.i, dir: s.dir } : null;
  if (s.t !== 'axis' || !num(s.lo, -1, 1) || !num(s.hi, -1, 1) || Math.abs(s.hi - s.lo) < 0.05) return null;
  const c = num(s.c, -1, 1) && (s.c - s.lo) * (s.c - s.hi) < 0 ? s.c : undefined;
  return c === undefined ? { t: 'axis', i: s.i, lo: s.lo, hi: s.hi } : { t: 'axis', i: s.i, lo: s.lo, hi: s.hi, c };
}
export function readMap(x: unknown, keyboard: boolean): ActionMap | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const out: ActionMap = {};
  for (const [k, v] of Object.entries(x)) {
    if (!isAction(k) || !Array.isArray(v)) continue;
    const list: Source[] = [];
    for (const raw of v.slice(0, MAX_SOURCES)) { const s = readSource(raw, keyboard); if (s && !list.some(o => sameSource(o, s))) list.push(s); }
    out[k] = list;
  }
  return out;
}
export const cloneMap = (m: ActionMap): ActionMap => { const o: ActionMap = {}; for (const k in m) o[k as ActionId] = m[k as ActionId]!.map(s => ({ ...s })); return o; };

const KEY_NAMES: Record<string, string> = {
  ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', ArrowLeft: 'Left arrow', ArrowRight: 'Right arrow', Space: 'Space', Enter: 'Enter', NumpadEnter: 'Numpad Enter', Escape: 'Esc', Tab: 'Tab', Backspace: 'Backspace',
  ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt',
  BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", Minus: '-', Equal: '=', Backquote: '`', PageUp: 'Page Up', PageDown: 'Page Down',
};
export const keyLabel = (code: string): string => KEY_NAMES[code] ?? code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Numpad ');
const PAD_XBOX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'Left stick press', 'Right stick press', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Guide'];
const PAD_PS = ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'PS'];
const PAD_AXES = [['Left stick left', 'Left stick right'], ['Left stick up', 'Left stick down'], ['Right stick left', 'Right stick right'], ['Right stick up', 'Right stick down']];
export function sourceLabel(s: Source, style: 'key' | 'xbox' | 'ps' | 'raw', names?: Readonly<Record<number, string>>): string {
  if (s.t === 'key') return keyLabel(s.code);
  if (s.t === 'btn') return (style === 'xbox' ? PAD_XBOX[s.i] : style === 'ps' ? PAD_PS[s.i] : names?.[s.i]) ?? `Button ${s.i + 1}`;
  if (s.t === 'hat') return `D-pad ${s.dir}`;
  if (style !== 'raw' && PAD_AXES[s.i]) return Math.abs(s.hi - s.lo) > 1.5 ? (s.i < 2 ? 'Left stick' : 'Right stick') : PAD_AXES[s.i][s.hi > s.lo ? 1 : 0];
  return `Axis ${s.i + 1}`;
}
