// ?test=1: handles for scripted play-throughs, as window.__app. Nothing here runs without that parameter.
import type { App } from './app';
import type { CarSetup, RaceConfig } from '../core/types';
import { carById, defaultSetup } from '../cars/index';

export interface Hooks {
  app: App;
  /** Starts a session as the menus do, and waits until it is on screen. */
  race(config: RaceConfig, source?: 'race' | 'timetrial' | 'career' | 'editor'): Promise<void>;
  /** Lets n seconds of the session pass without drawing, in slices so that the page stays alive. Stops when `until` says so. Returns the seconds done. */
  step(seconds: number, until?: (app: App) => boolean): Promise<number>;
  drive(c: App['override']): void; autopilot(on: boolean, pace?: number): void;
  /** Milliseconds of script per frame at 60 frames a second, over n frames, drawing left out unless asked for. */
  bench(frames?: number, draw?: boolean): { sim: number; ai: number; hud: number; draw: number; total: number };
  setup(carId: string): CarSetup;
  state(): Record<string, unknown>;
}
export function installHooks(app: App): Hooks {
  const h: Hooks = {
    app, setup: id => defaultSetup(carById(id)),
    async race(config, source = config.kind === 'race' ? 'race' : 'timetrial') { app.ui.ui.race({ config, source }); await new Promise<void>((ok, no) => { const t = setInterval(() => { if (app.ui.screen === 'hud' && app.run) { clearInterval(t); ok(); } else if (app.ui.screen !== 'loading' && app.ui.screen !== 'hud') { clearInterval(t); no(new Error(document.querySelector('.cp-toast.cp-bad')?.textContent ?? 'did not start')); } }, 30); }); },
    async step(seconds, until) { let done = 0; while (done < seconds - 1e-9 && app.run) { app.run.ses.begin(); const n = Math.min(1, seconds - done); app.run.skip(n); done += n; if (until?.(app)) break; await new Promise(r => setTimeout(r, 0)); } if (app.run) app.tick(0, false); return done; },
    drive(c) { app.override = c; }, autopilot: (on, pace) => app.autopilot(on, pace),
    bench(frames = 300, draw = false) {
      const s = { sim: 0, ai: 0, hud: 0, draw: 0, total: 0 }, r = app.run!, run: number[] = []; r.ses.begin();
      for (let i = 0; i < frames; i++) { const t = performance.now(); app.tick(1 / 60, draw); run.push(performance.now() - t); }
      s.sim = app.timings.sim; s.ai = app.timings.ai; s.hud = app.timings.hud; s.draw = app.timings.draw; s.total = run.reduce((a, b) => a + b, 0) / frames; return s;
    },
    state() { const v = app.live(), g = app.renderer.stats(); return { screen: app.ui.screen, paused: app.paused, camera: app.camera, stage: app.stageState.kind, phase: app.run?.ses.phase, time: v?.time, lap: v?.lap, speed: v?.car.speed, position: v?.standings.find(s => s.car === v.player)?.position, last: v?.lastLap, best: v?.bestLap, geometries: g.geometries, textures: g.textures, programs: g.programs, calls: g.drawCalls, triangles: g.triangles, sound: app.audio.state }; },
  };
  return ((window as unknown as { __app: Hooks }).__app = h);
}
