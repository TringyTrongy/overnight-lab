// Situations for the HUD test page: takes the mock's race and bends it into the moment we want to look at.
import type { LiveView } from '../src/app/api';
import type { Hud } from '../src/ui/hud/index';
import type { MockApp } from './mock-app';
import { clamp, clamp01, mod } from '../src/core/math';
import { Rng } from '../src/core/rng';
export interface Scene { apply(dt: number): void; act?(h: Hud): void }
export function scenario(name: string, app: MockApp, v: LiveView): Scene {
  const r = new Rng(9), off = v.standings.map(() => r.range(-0.35, 0.35)), S = v.standings as (LiveView['standings'][number] & { lat?: number })[], L = v.track.length, T = [84, 88, 82, 86], base = [0, 0.9, 1.7, 5.2, 5.6, 8.9, 13.3, 14.1, 19.4, 27.8, 31.2, 48.6, 60, 72, 80, 90]; let t = 0;
  const race = name !== 'trial'; if (!race) { v.player = 0; S.length = 0; S.push({ car: 0, name: 'Mira Okonkwo', short: 'OKO', number: 27, paint: '#c9cdd0', carId: '', position: 1, lap: 3, gapLeader: null, gapAhead: null, lapsDown: 0, lastLap: v.lastLap, bestLap: v.bestLap, inPit: false, pits: 0, penalty: 0, status: 'running', human: true, s: 0, compound: 'soft' }); v.config.kind = 'timetrial'; v.lapsTotal = null; }
  const scene: Scene = {
    apply(dt) {
      t += dt; const c = v.car, pace = v.bestLap ?? 70; if (name === 'menu') v.lap = 3;
      if (race) for (const q of S) {
        const i = q.position - 1, g = base[i] + off[q.car] * Math.sin(t * 0.2 + i), pg = i ? base[i - 1] + off[S.find(z => z.position === i)!.car] * Math.sin(t * 0.2 + i - 1) : 0; q.gapLeader = i ? g : null; q.gapAhead = i ? g - pg : null; q.compound = ['medium', 'soft', 'hard'][q.car % 3]; q.lapsDown = 0; q.lap = v.lap;
        const me = S.find(z => z.car === v.player)!, mg = base[me.position - 1] + off[me.car] * Math.sin(t * 0.2 + me.position - 1), beh = g - mg; q.s = mod(c.s - (beh / pace) * L, L); if (q === me) q.s = c.s; else if (beh < 0 && q.s < c.s) q.lap = v.lap + 1; else if (beh > 0 && q.s > c.s) q.lap = v.lap - 1;
        if (i === 11) { q.status = 'retired'; q.gapLeader = q.gapAhead = null; } if (i === 10) { q.lapsDown = 1; q.gapLeader = q.gapAhead = null; q.s = mod(c.s + 0.06 * L, L); q.lap = v.lap - (q.s < c.s ? 0 : 1); } if (i === 7) q.inPit = true;
        q.lat = Math.sin(t * 0.3 + i) * 3;
      }
      // Tyres with a story: the outside front works hardest, brakes heat in the stops
      const over = name === 'worn' ? 1.5 : 1; c.wheels.forEach((w, k) => {
        const front = k < 2, left = k % 2 === 0, load = clamp01((w.load - 1200) / 5200), tgt = 80 + (w.slip * 30 + load * 10) * over + (front ? 3 : 0); T[k] += (tgt - T[k]) * Math.min(1, dt * 0.16); w.tempMid = T[k] + 1 + w.slip * 5; w.tempIn = T[k] + 7 + (w.slip > 0.9 ? 5 : 0); w.tempOut = T[k] - 8 + load * 12; w.pressure = 178 + (T[k] - 80) * 0.6 + (front ? 4 : 0); w.steer = front ? c.steer * 0.28 : 0; w.slipAngle = clamp(w.slip * 0.13 * (c.gLat > 0 ? -1 : 1), -0.2, 0.2); w.slipRatio = c.brake > 0.05 ? -0.06 * c.brake - (w.slip > 1 ? 0.05 : 0) : front ? 0 : c.throttle * 0.05; w.wear = (name === 'worn' ? [0.92, 0.66, 0.71, 0.5] : [0.24, 0.17, 0.15, 0.13])[k] + t * 0.0004; void left;
      });
      if (name === 'race' || name === 'worn') { if (c.brake > 0.55) { const w = c.wheels[0]; w.slipRatio = -0.72; w.slip = 2.1; w.slideSpeed = 18; w.omega *= 0.1; } }
      if (name === 'close') { const a = S.find(q => q.position === S.find(z => z.car === v.player)!.position - 1)!, b = S.find(q => q.position === S.find(z => z.car === v.player)!.position + 1)!; a.s = mod(c.s + 1.6, L); a.lat = c.lat + 2.4; b.s = mod(c.s - 3, L); b.lat = c.lat - 3.6; }
      const ph = name === 'grid' ? 'grid' : name === 'lights' ? 'lights' : 'green'; if (ph !== 'green') { v.phase = ph; v.lights = ph === 'grid' ? 0 : 3; still(v); v.lap = 1; v.lapTime = 0; v.lastLap = v.bestLap = null; v.delta = null; v.sectors.times = [null, null, null]; v.sectors.best = [null, null, null]; for (const q of S) { q.gapLeader = q.gapAhead = q.lastLap = q.bestLap = null; q.inPit = false; q.status = 'running'; q.lapsDown = 0; } }
      if (name === 'go') { v.phase = 'green'; if (t > 13.95 && t < 13.99) v.events = [{ type: 'go' }]; }
      if (name === 'flags') { v.flag = 'yellow'; if (t < 0.1) v.events = [{ type: 'flag', flag: 'yellow', car: null, sector: 1 }]; } if (name === 'blue') v.flag = 'blue'; if (name === 'wrong') v.wrongWay = true;
      if (name === 'penalty' && t > 12 && t < 12.02) v.events = [{ type: 'penalty', car: v.player, seconds: 5, reason: 'Speeding in the pit lane' }]; if (name === 'penalty') S.find(q => q.car === v.player)!.penalty = 5;
      if (name === 'limits') { v.lapValid = false; if (t > 13 && t < 13.02) v.events = [{ type: 'offtrack', car: v.player, on: true }]; }
      if (name === 'lapdone') { if (t > 12 && t < 12.02) { v.sectors.times = [21.4, 26.1, null]; } if (t >= 12.02 && t < 12.035) { v.sectors.times = [null, null, null]; v.sectors.current = 0; v.lapTime = 0; v.lap++; v.lastLap = v.bestLap = pace - 0.214; v.events = [{ type: 'lap', car: v.player, lap: v.lap - 1, time: pace - 0.214, valid: true, personalBest: true, sessionBest: false }]; } }
      if (name === 'damage') { c.damage = { front: 0.62, rear: 0.1, left: 0.2, right: 0, aero: 0.4, engine: 0, suspension: 0.3 }; } if (name === 'wet') { v.env.rain = 0.55; v.env.wetness = 0.5; v.env.trackTemp = 19; v.env.airTemp = 15; for (const w of c.wheels) { w.tempIn -= 40; w.tempMid -= 42; w.tempOut -= 44; } }
      if (name === 'pit' || name === 'box') { v.pit.state = name === 'pit' ? 'lane' : 'box'; v.pit.limiter = true; v.speedLimit = 60 / 3.6; if (name === 'box') { still(v); v.pit.serviceLeft = Math.max(0, 16.2 - t); } else { c.speed = 16.5; c.gear = 2; c.rpm = 4200; } }
      if (name === 'ordered') v.pit.requested = true;
      if (name === 'done') { v.phase = 'finished'; v.flag = 'chequered'; } if (name === 'move') { if (t > 12 && t < 12.02) { const me = S.find(q => q.car === v.player)!, a = S.find(q => q.position === me.position - 1)!; const p = me.position; me.position = a.position; a.position = p; } }
      if (name === 'lowfuel') v.fuelLaps = 0.8;
    },
    act(h) { if (name === 'menu') { h.handle('pit'); h.handle('uiUp'); h.handle('uiUp'); } if (name === 'replay') { app.openReplay(); const q = app.replay()!; q.time = 214; } },
  };
  return scene;
}
function still(v: LiveView) { const c = v.car; c.speed = 0; c.gear = 1; c.rpm = 3900 + Math.sin(v.time * 9) * 150; c.throttle = 0.18; c.brake = 1; c.steer = 0; c.gLat = c.gLong = 0; c.limiter = false; for (const w of c.wheels) { w.load = 3500; w.slip = 0; w.slipRatio = 0; w.slipAngle = 0; w.omega = 0; w.slideSpeed = 0; } }
