// The live HUD. createHud(root, app) builds it once; update(dt) runs every rendered frame and only touches what changed.
import '@fontsource-variable/saira/wdth.css';
import './hud.css';
import type { AppApi, LiveView, Settings } from '../../app/api';
import type { ActionId } from '../../input/index';
import { Alerts, Radio } from './alerts';
import { infoFor } from './cars';
import { rowOf, type HudCtx, type Widget } from './ctx';
import { Flag, State, h } from './dom';
import { Cluster, GMeter, MapView, Patches, Proximity } from './gauges';
import { PitPanel } from './pit';
import { ReplayBar } from './replay';
import { paletteFor } from './scale';
import { Timing } from './timing';
import { Relative, Tower } from './tower';
export { drawVrHud, VR_W, VR_H, type VrOptions } from './vr';
export { registerCars } from './cars';

/** Extra switches the HUD understands in settings.display.hud. Missing means on. */
export interface HudSwitches { speed?: boolean; relative?: boolean; weather?: boolean; proximity?: boolean; alerts?: boolean; /** The whole field in the tower. Missing means off. */ everyone?: boolean }
export interface Hud { update(dt: number): void; /** Returns true when the HUD used the action, so the game must not. */ handle(action: ActionId): boolean; /** Hide everything, for photo mode or the VR view. */ setVisible(on: boolean): void; dispose(): void }
/** Real pixels per HUD unit, and the width the HUD may use: never wider than 21:9. */
export function hudScale(w: number, hgt: number, setting: number): { u: number; width: number; compact: boolean } {
  const compact = hgt < 560 || w < 1000, width = Math.min(w, Math.round((hgt * 21) / 9)), s = Math.min(1.6, Math.max(0.6, setting || 1));
  const base = compact ? Math.min(1, Math.max(0.62, Math.min(Math.max(w, hgt) / 1180, Math.min(w, hgt) / 560))) : Math.max(0.66, Math.min(width / 1920, hgt / 1080)); return { u: base * s, width, compact };
}
export function createHud(root: HTMLElement, app: AppApi, _params?: unknown): Hud {
  const el = h('div', 'cp-hud', root), live = h('div', 'hud-live', el), W: { w: Widget; key: string }[] = [], seen = new Flag(live, 'on'), mode = new State(el, 'mode');
  const tower = new Tower(live), pit = new PitPanel(live), mid = h('div', 'hud-mid', live), alerts = new Alerts(mid), radio = new Radio(mid); const add = (key: string, w: Widget) => W.push({ key, w });
  add('standings', tower); add('timing', new Timing(live)); add('mapbox', new MapView(live)); add('relative', new Relative(live)); add('tyres', new Patches(live)); add('telemetry', new GMeter(live)); add('cluster', new Cluster(live)); add('proximity', new Proximity(live)); add('alerts', alerts); add('radio', radio); add('pit', pit);
  const replay = new ReplayBar(el, app), show = W.map(({ w }) => new Flag((w as unknown as { el?: HTMLElement }).el ?? h('i'), 'off'));
  const c: HudCtx = { app, pal: paletteFor(false), info: infoFor(''), settings: app.settings.value, u: 1, dpr: 1, compact: false, t: 0, dt: 0, frame: 0, reduced: false, w: 0, h: 0 };
  let dirty = true, visible = true, car = '', tyre = '', cfg: unknown = null, seenTime = 0; const near = el, safe = new Flag(el, 'safe'), calm = new Flag(el, 'calm'), compact = new Flag(el, 'compact'), tall = new Flag(el, 'tall');
  const want = (s: Settings, k: string): boolean => { const d = s.display.hud as Settings['display']['hud'] & HudSwitches; switch (k) { case 'standings': return d.standings; case 'timing': return d.delta; case 'mapbox': return d.map || d.weather !== false; case 'relative': return d.standings && d.relative !== false && !c.compact; case 'tyres': return d.tyres; case 'telemetry': return d.telemetry && !c.compact; case 'cluster': return d.inputs || d.speed !== false; case 'proximity': return d.proximity !== false; case 'alerts': return d.alerts !== false; case 'radio': return d.radio; default: return true; } };
  const on: boolean[] = W.map(() => true); const mark = () => { dirty = true; }; const unsub = app.settings.subscribe(mark), ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(mark) : null; ro?.observe(el); if (typeof addEventListener !== 'undefined') addEventListener('resize', mark);
  const layout = () => {
    dirty = false; const s = (c.settings = app.settings.value); c.w = el.clientWidth || innerWidth; c.h = el.clientHeight || innerHeight; const q = hudScale(c.w, c.h, s.display.hud.scale); c.u = q.u; c.compact = q.compact; c.dpr = Math.min(3, globalThis.devicePixelRatio || 1); c.pal = paletteFor(s.display.colourSafe); c.reduced = s.display.reducedMotion;
    el.style.setProperty('--u', q.u.toFixed(4) + 'px'); el.style.setProperty('--hud-w', q.width + 'px'); for (const k of ['cold', 'good', 'warn', 'bad', 'faster', 'slower'] as const) el.style.setProperty('--hud-' + k, c.pal[k]);
    safe.set(s.display.colourSafe); calm.set(c.reduced); compact.set(c.compact); tall.set(c.h > c.w);
    for (let i = 0; i < W.length; i++) { on[i] = want(s, W[i].key); show[i].set(!on[i]); W[i].w.layout?.(c); } near.classList.toggle('no-near', !want(s, 'proximity')); replay.layout();
  };
  let last: LiveView | null = null;
  return {
    update(dt: number): void {
      dt = dt > 0.25 ? 0.25 : dt; if (dirty) layout(); c.t += dt; c.dt = dt; c.frame++; const rep = replay.update(), v = app.live(); last = v;
      // A replay is a film: only the bar stays
      const show = visible && !rep && v != null; seen.set(show); mode.set(rep ? 'replay' : 'live'); if (!show || !v) return;
      if (v.config !== cfg || v.time < seenTime - 0.5) { cfg = v.config; radio.eng.reset(); car = ''; } seenTime = v.time; const id = v.config.entries[v.player]?.carId ?? '', cmp = rowOf(v.standings, v.player)?.compound ?? ''; if (id !== car || cmp !== tyre) { car = id; tyre = cmp; c.info = infoFor(id, cmp); }
      for (let i = 0; i < W.length; i++) if (on[i]) W[i].w.update(v, c);
    },
    handle(a: ActionId): boolean { if (app.replay()) return replay.handle(a); if (!last || !visible) return false; if (pit.handle(a)) return true; if (a === 'uiNextTab') { tower.cycle(); return true; } return false; },
    setVisible(v: boolean): void { visible = v; },
    dispose(): void { unsub(); ro?.disconnect(); if (typeof removeEventListener !== 'undefined') removeEventListener('resize', mark); replay.dispose(); for (const { w } of W) w.dispose?.(); el.remove(); },
  };
}
