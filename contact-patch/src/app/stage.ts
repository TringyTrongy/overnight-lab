// The picture behind the menus: a car on a dark floor, a slow flight over a circuit, or nothing much. Loads late and draws seldom.
import { clamp, mod, quat, v3 } from '../core/math';
import { defaultEnvironment, Snap, Surface, type Environment, type TrackDef } from '../core/types';
import { carById } from '../cars/index';
import type { Renderer } from '../render/renderer';
import type { CarVisual, FrameInput } from '../render/types';
import type { TrackModel } from '../track/model';

type Want = { kind: 'empty' } | { kind: 'car'; visual: CarVisual; key: string } | { kind: 'track'; def: TrackDef };
const S = Snap.SIZE, STUDIO: Environment = { ...defaultEnvironment(), timeOfDay: 13, wetness: 0, rain: 0, cloud: 0 };
export interface StageHost {
  renderer: Renderer;
  model(def: TrackDef): TrackModel;
  /** Puts this circuit into the renderer unless it is there already. False when something newer took over. */
  ensureTrack(m: TrackModel, env: Environment): Promise<boolean>;
  /** The renderer no longer holds a circuit or cars of a session. */
  studio(): void;
  reduced(): boolean;
  error(e: unknown): void;
}
/** Waits this long after the last wish, so running down a list of circuits does not build each of them. */
const PATIENCE = { empty: 0.05, car: 0.12, track: 0.45 };

export class Stage {
  /** Seconds between pictures on a machine that cannot keep up: the menus come first. */
  private slow = 0;
  /** Off while a session or a replay owns the renderer. */
  active = true;
  private readonly h: StageHost; private want: Want = { kind: 'empty' }; private shown: Want | null = null; private wait = 0; private busy = false; private fresh = 3;
  private yaw = 0; private pitch = 0; private zoom = 1; private since = 9; private clock = 0; private s = 0; private idle = 0; private due = 0; private model: TrackModel | null = null; private env = STUDIO;
  private readonly snaps = new Float32Array(S); private readonly pose = { pos: v3(), quat: quat() }; private area = { x: 0, y: 0, w: 1, h: 1, W: 1, H: 1 };
  private readonly look = { yaw: 0, pitch: 0, back: false, zoom: 1 }; private readonly f: FrameInput;
  constructor(h: StageHost) { this.h = h; this.f = { dt: 0, time: 0, snaps: this.snaps, carCount: 0, focus: 0, camera: 'showroom', env: STUDIO, events: [], paused: false, look: this.look, line: null, startLights: -1, paced: true }; }

  showCar(carId: string, paint: string, number: number): void { const key = `${carId}/${paint}/${number}`; if (this.want.kind === 'car' && this.want.key === key) return; let spec; try { spec = carById(carId); } catch { return; } this.wish({ kind: 'car', key, visual: { spec, paint, number, name: '' } }); }
  showTrack(def: TrackDef): void { if (this.want.kind === 'track' && this.want.def === def) return; this.wish({ kind: 'track', def }); }
  showEmpty(): void { if (this.want.kind !== 'empty') this.wish({ kind: 'empty' }); }
  private wish(w: Want): void { const same = this.want.kind === w.kind; this.want = w; this.wait = this.shown && this.shown.kind === 'car' && w.kind === 'car' ? 0.02 : PATIENCE[w.kind]; if (!same) { this.yaw = this.pitch = 0; this.zoom = 1; } this.idle = 0; }
  /** Pixels dragged, and wheel steps (negative = closer). The car turns with the hand. */
  orbit(dx: number, dy: number, zoom: number): void { this.yaw -= dx * 0.0075; this.pitch = clamp(this.pitch + dy * 0.005, -0.12, 1.15); this.zoom = clamp(this.zoom * Math.exp(-zoom * 0.1), 0.6, 2.4); this.since = this.idle = 0; this.fresh = 2; }
  /** The part of the window that no board covers. */
  setArea(a: { x: number; y: number; w: number; h: number }, W: number, H: number): void { const o = this.area; if (a.x === o.x && a.y === o.y && a.w === o.w && a.h === o.h && W === o.W && H === o.H) return; this.area = { ...a, W, H }; this.fresh = 2; }
  /** The renderer was used for something else: build the stage again when it is next needed. */
  forget(): void { this.shown = null; this.fresh = 3; }
  touch(): void { this.idle = 0; this.fresh = Math.max(this.fresh, 1); }
  get ready(): boolean { return !this.busy && this.shown === this.want; }
  get kind(): string { return this.shown?.kind ?? ''; }

  private async build(w: Want): Promise<void> {
    this.busy = true; const r = this.h.renderer;
    try {
      if (w.kind === 'track') {
        const m = this.h.model(w.def), env = { ...defaultEnvironment(), ...w.def.defaultEnv }; await new Promise(q => setTimeout(q, 0)); if (this.want !== w || !this.active) return; await r.setCars([]); if (this.want !== w || !this.active) return; if (!(await this.h.ensureTrack(m, env)) || !this.active) return; this.model = m; this.env = env; this.s = 0;
      } else { this.h.studio(); this.model = null; this.env = STUDIO; await r.setCars(w.kind === 'car' ? [w.visual] : []); if (!this.active) return; if (w.kind === 'car') this.park(w.visual); r.cut(); }
      this.shown = w; this.fresh = 3;
    } catch (e) { this.shown = w; this.h.error(e); } finally { this.busy = false; }
  }
  /** One car standing on the floor, front wheels turned a little. */
  private park(v: CarVisual): void {
    const o = this.snaps, sp = v.spec; o.fill(0); o[1] = sp.cgHeight; o[Snap.QW] = 1; o[Snap.STEER] = 0.25; o[Snap.RPM] = 0;
    for (let i = 0; i < 4; i++) { const k = Snap.WHEELS + i * Snap.WHEEL_STRIDE; o[k + Snap.W_STEER] = i < 2 ? 0.28 : 0; o[k + Snap.W_LOAD] = 3000; o[k + Snap.W_SURFACE] = Surface.Asphalt; }
  }
  /** Something nobody sees flies along the road and the helicopter camera follows it. */
  private fly(dt: number): void {
    const m = this.model!, o = this.snaps, v = 32; if (this.since > 3 && !this.h.reduced()) this.s = mod(this.s + v * dt, m.length); m.poseAt(this.s, 0, this.pose); o.fill(0); const p = this.pose.pos, q = this.pose.quat; o[0] = p.x; o[1] = p.y + 1; o[2] = p.z; o[3] = q.x; o[4] = q.y; o[5] = q.z; o[6] = q.w; o[Snap.S] = this.s;
    for (let i = 0; i < 4; i++) o[Snap.WHEELS + i * Snap.WHEEL_STRIDE + Snap.W_SURFACE] = -1;
  }
  /** Once per page frame. Returns the frame to draw, or null when the last picture is still good. `visible` = no screen covers the stage. */
  frame(dt: number, visible: boolean): FrameInput | null {
    if (!this.active) return null; this.slow = dt > 0.06 ? Math.min(1.5, Math.max(this.slow, dt * 2.5)) : this.slow * 0.98; if (this.slow < 0.034) this.slow = 0; this.since += dt; this.idle += dt;
    if (this.want !== this.shown && !this.busy) { this.wait -= dt; if (this.wait <= 0) void this.build(this.want); }
    if (!this.shown || this.busy) return null; const track = this.shown.kind === 'track', still = this.h.reduced() || this.shown.kind === 'empty';
    // 30 pictures a second while somebody is there, 10 after a minute without a hand on anything, none when nothing moves
    this.due -= dt; if (this.fresh <= 0 && (!visible || still || this.due > 0)) return null; const step = Math.max(this.idle > 60 ? 0.1 : 1 / 31, this.slow); this.due = this.due < -step ? step : this.due + step; if (this.fresh > 0) this.fresh--;
    const spin = still || this.since < 3 ? 0 : step; this.clock += spin; if (track) this.fly(step); const a = this.area, f = this.f, aspect = a.W / a.H, fit = track ? 0.6 : Math.min(1, ((a.w / a.W) * 0.94 * aspect) / 1.14, (a.h / a.H) * 1.6);
    f.dt = step; f.time = this.clock; f.carCount = this.shown.kind === 'empty' ? 0 : 1; f.camera = track ? 'heli' : 'showroom'; f.env = this.env; this.look.yaw = this.yaw; this.look.pitch = this.pitch; this.look.zoom = this.zoom * fit;
    const c = this.h.renderer.camera; c.setViewOffset(a.W, a.H, a.W / 2 - (a.x + a.w / 2), a.H / 2 - (a.y + a.h / 2), a.W, a.H); return f;
  }
}
