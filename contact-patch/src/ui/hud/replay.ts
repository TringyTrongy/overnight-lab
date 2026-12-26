// The replay bar: play, speed, scrub with the highlights marked, who to follow, which camera, and hide.
import type { AppApi, ReplayControl } from '../../app/api';
import type { ActionId } from '../../input/index';
import type { CameraMode } from '../../render/types';
import { clamp } from '../../core/math';
import { Cell, Flag, Mover, State, h } from './dom';
import { fmtLap } from './format';
export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8]; const CAMS: { id: CameraMode; name: string }[] = [{ id: 'tv', name: 'Trackside' }, { id: 'chase', name: 'Chase' }, { id: 'far', name: 'Far chase' }, { id: 'cockpit', name: 'Cockpit' }, { id: 'hood', name: 'Bonnet' }, { id: 'bumper', name: 'Bumper' }, { id: 'wheel', name: 'Wheel' }, { id: 'heli', name: 'Helicopter' }, { id: 'orbit', name: 'Orbit' }, { id: 'free', name: 'Free' }];
export const nextSpeed = (s: number, d: number): number => { let i = 0; for (let k = 1; k < SPEEDS.length; k++) if (Math.abs(SPEEDS[k] - s) < Math.abs(SPEEDS[i] - s)) i = k; return SPEEDS[clamp(i + d, 0, SPEEDS.length - 1)]; };
const speedName = (s: number) => (s === 0.25 ? '\u00bc' : s === 0.5 ? '\u00bd' : '' + s) + '\u00d7';
/** The highlight to jump to from time t, in direction d. Skips the one we are standing on. */
export function nextHighlight(list: readonly { t: number }[], t: number, d: 1 | -1): number | null { let b: number | null = null; for (const q of list) if (d > 0 ? q.t > t + 0.5 : q.t < t - 2) if (b === null || (d > 0 ? q.t < b : q.t > b)) b = q.t; return b; }
export class ReplayBar {
  readonly el: HTMLElement; private readonly on: Flag; private readonly gone: Flag; private readonly play: State; private readonly now: Cell; private readonly end: Cell; private readonly spd: Cell; private readonly who: Cell; private readonly cam: Cell; private readonly rail: HTMLElement; private readonly fill: Mover; private readonly knob: Mover; private readonly marks: HTMLElement; private seen: unknown = null; private n = -1; private drag = false; private width = 0; hidden = false; private readonly app: AppApi; private r: ReplayControl | null = null; private readonly tip: Cell; private readonly tipMv: Mover; private readonly tipOn: Flag; private readonly ac = new AbortController(); private dur = 0;
  constructor(root: HTMLElement, app: AppApi) {
    this.app = app; this.el = h('div', 'hud-replay', root); this.on = new Flag(this.el, 'on'); this.gone = new Flag(this.el, 'gone'); const p = h('div', 'panel', this.el), sig = { signal: this.ac.signal };
    const rail = (this.rail = h('div', 'rail', p)); rail.setAttribute('role', 'slider'); rail.setAttribute('aria-label', 'Position in the replay'); rail.tabIndex = 0; h('i', 'bg', rail); this.fill = new Mover(h('i', 'fill', rail)); this.marks = h('div', 'marks', rail); this.knob = new Mover(h('u', 'knob', rail)); const tip = h('span', 'tip', rail); this.tip = new Cell(tip); this.tipMv = new Mover(tip); this.tipOn = new Flag(tip, 'on');
    const row = h('div', 'ctl', p), btn = (cls: string, label: string, f: () => void, text = '') => { const b = h('button', cls, row, text); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.addEventListener('click', f, sig); return b; };
    btn('', 'Previous highlight', () => this.jump(-1), '\u2039 Moment'); const pl = btn('play', 'Play or pause', () => this.toggle()); h('i', '', pl); this.play = new State(pl, 'playing'); btn('', 'Next highlight', () => this.jump(1), 'Moment \u203a');
    this.now = new Cell(h('b', 'time', row)); this.end = new Cell(h('span', 'dim', row));
    const pair = (cls: string, name: string, f: (d: 1 | -1) => void) => { const g = h('div', 'pair ' + cls, row); for (const d of [-1, 1] as const) { const b = h('button', '', g, d < 0 ? '\u2039' : '\u203a'); b.type = 'button'; b.setAttribute('aria-label', (d < 0 ? 'Previous ' : 'Next ') + name); b.addEventListener('click', () => f(d), sig); if (d < 0) g.appendChild(h('span', 'val')); } return new Cell(g.children[1] as HTMLElement); };
    this.spd = pair('speed', 'speed', d => this.speed(d)); this.who = pair('who', 'car', d => this.focus(d)); this.cam = pair('cam', 'camera', d => this.camera(d));
    btn('end', 'Hide this bar. Any key or the mouse brings it back', () => this.hide(true), 'Hide'); btn('', 'Close the replay', () => this.app.closeReplay(), 'Close');
    const at = (e: PointerEvent) => { const b = rail.getBoundingClientRect(); return clamp((e.clientX - b.left) / b.width, 0, 1); };
    rail.addEventListener('pointerdown', e => { this.drag = true; rail.setPointerCapture(e.pointerId); if (this.r) this.r.seek(at(e) * this.r.duration); }, sig);
    rail.addEventListener('pointermove', e => { const f = at(e), r = this.r; if (!r) return; if (this.drag) r.seek(f * r.duration); let near = ''; for (const q of r.highlights) if (Math.abs(q.t / r.duration - f) < 0.012) near = q.label; this.tip.str(whole(f * r.duration) + (near ? '  ' + near : '')); this.tipMv.to(f * this.width, 0); this.tipOn.set(true); }, sig);
    const up = () => { this.drag = false; }; rail.addEventListener('pointerup', up, sig); rail.addEventListener('pointercancel', up, sig); rail.addEventListener('pointerleave', () => this.tipOn.set(false), sig);
    window.addEventListener('pointermove', e => { if (this.hidden && Math.hypot(e.movementX, e.movementY) > 6) this.hide(false); }, sig);
  }
  layout(): void { this.width = this.rail.clientWidth; this.dur = -1; }
  private toggle(): void { this.r?.set({ playing: !this.r.playing }); } private speed(d: number): void { if (this.r) this.r.set({ speed: nextSpeed(this.r.speed, d) }); }
  private jump(d: 1 | -1): void { const r = this.r; if (!r) return; const t = nextHighlight(r.highlights, r.time, d); r.seek(t === null ? (d < 0 ? 0 : r.duration) : Math.max(0, t - 2)); }
  private focus(d: number): void { const r = this.r, S = this.app.live()?.standings; if (!r || !S || !S.length) return; const me = S.find(q => q.car === r.focus), p = (((me ? me.position - 1 : 0) + d) % S.length + S.length) % S.length, n = S.find(q => q.position === p + 1); if (n) r.set({ focus: n.car }); }
  private camera(d: number): void { const r = this.r; if (!r) return; let i = CAMS.findIndex(q => q.id === r.camera); if (i < 0) i = 0; r.set({ camera: CAMS[(i + d + CAMS.length) % CAMS.length].id }); }
  hide(on: boolean): void { this.hidden = on; this.gone.set(on); }
  handle(a: ActionId): boolean {
    const r = this.r; if (!r) return false; if (this.hidden) { this.hide(false); return true; }
    if (a === 'uiSelect') this.toggle(); else if (a === 'uiLeft') r.seek(Math.max(0, r.time - 5)); else if (a === 'uiRight') r.seek(Math.min(r.duration, r.time + 5)); else if (a === 'uiUp') this.focus(-1); else if (a === 'uiDown') this.focus(1); else if (a === 'uiNextTab') this.speed(1); else if (a === 'uiPrevTab') this.speed(-1); else if (a === 'camera') this.camera(1); else if (a === 'uiBack') this.app.closeReplay(); else return false; return true;
  }
  /** Returns true while a replay is on. */
  update(): boolean {
    const r = (this.r = this.app.replay()); this.on.set(!!r); if (!r) { if (this.hidden) this.hide(false); this.seen = null; return false; } if (this.width === 0) this.layout();
    if (r.highlights !== this.seen || r.highlights.length !== this.n || r.duration !== this.dur) { this.seen = r.highlights; this.n = r.highlights.length; this.dur = r.duration; this.marks.textContent = ''; for (const q of r.highlights) { const m = h('i', '', this.marks); m.style.left = (100 * q.t) / Math.max(1, r.duration) + '%'; } this.end.str('of ' + fmtLap(r.duration, 0)); }
    if (this.hidden) return true; const f = r.duration > 0 ? clamp(r.time / r.duration, 0, 1) : 0; this.fill.scaleX(f); this.knob.to(f * this.width, 0); this.now.num(Math.floor(r.time), whole); this.play.set(r.playing ? 'yes' : 'no'); this.spd.str(speedName(r.speed));
    const S = this.app.live()?.standings; let nm = 'Car ' + (r.focus + 1); if (S) for (let i = 0; i < S.length; i++) if (S[i].car === r.focus) nm = S[i].name; this.who.str(nm); let cn: string = r.camera; for (const q of CAMS) if (q.id === r.camera) cn = q.name; this.cam.str(cn); return true;
  }
  dispose(): void { this.ac.abort(); }
}
/** 10 -> "0:10": a lone number would read as anything. */
const whole = (s: number) => (s < 59.5 ? '0:' + String(Math.round(s)).padStart(2, '0') : fmtLap(s, 0));
