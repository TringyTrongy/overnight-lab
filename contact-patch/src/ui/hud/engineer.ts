// What the engineer says, and above all when to stay quiet. Pure logic: no page, no clock of its own, so it can be tested.
import type { LiveView } from '../../app/api';
import type { CarInfo } from './carinfo';
import { tempUnits } from './scale';
import { rowOf } from './ctx';
import { COMPOUND, fmtLap } from './format';

export interface RadioLine { text: string; urgent: boolean; t: number }
interface Pending { topic: string; text: string; prio: number; at: number }
/** Seconds of silence after any message, and how long a message may wait before it is stale. */
export const QUIET = 5, STALE = 7, SHOW = 5.5;
const WHEEL = ['Front left', 'Front right', 'Rear left', 'Rear right'];
const num1 = (g: number) => (Math.abs(g) >= 60 ? fmtLap(Math.abs(g), 0) : Math.abs(g).toFixed(1));

export class Engineer {
  /** What is on the radio now, or null. */
  line: RadioLine | null = null;
  private t = 0; private lastAt = -1e9; private lastPrio = 0; private readonly spoken = new Map<string, number>(); private readonly queue: Pending[] = [];
  private lap = -1; private wet = -1; private rain = false; private hot = 0; private cold = 0; private brakes = 0; private dmg = 0; private requested = false; private boxed = false; private over = false;
  reset(): void { this.line = null; this.queue.length = 0; this.spoken.clear(); this.lastAt = -1e9; this.lap = -1; this.wet = -1; this.rain = false; this.hot = this.cold = this.brakes = this.dmg = 0; this.requested = false; this.boxed = false; this.over = false; }
  /** Offers a message. `every` is how long the topic then stays quiet. prio 3 = now, 2 = soon, 1 = if there is nothing else. */
  say(topic: string, text: string, prio: number, every: number): void {
    const s = this.spoken.get(topic); if (s !== undefined && this.t - s < every) return;
    for (const q of this.queue) if (q.topic === topic) { q.text = text; return; }
    this.queue.push({ topic, text, prio, at: this.t });
  }
  update(v: LiveView, info: CarInfo, dt: number): RadioLine | null {
    this.t += dt; this.listen(v, info, dt);
    if (this.line && this.t - this.line.t > SHOW) this.line = null;
    if (this.queue.length) {
      for (let i = this.queue.length - 1; i >= 0; i--) if (this.t - this.queue[i].at > STALE) this.queue.splice(i, 1);
      let b = -1; for (let i = 0; i < this.queue.length; i++) if (b < 0 || this.queue[i].prio > this.queue[b].prio) b = i;
      // Urgent news may cut a chat short, but never another urgent message that has just begun
      if (b >= 0) { const q = this.queue[b], wait = q.prio === 3 && this.lastPrio < 3 ? 1.2 : QUIET; if (this.t - this.lastAt >= wait) { this.queue.splice(b, 1); this.spoken.set(q.topic, this.t); this.lastAt = this.t; this.lastPrio = q.prio; this.line = { text: q.text, urgent: q.prio === 3, t: this.t }; } }
    }
    return this.line;
  }
  private listen(v: LiveView, info: CarInfo, dt: number): void {
    const car = v.car, me = rowOf(v.standings, v.player), race = v.config.kind === 'race', toGo = v.lapsTotal == null ? null : v.lapsTotal - v.lap + 1 - car.s / v.track.length;
    const over = v.phase === 'finished' || me?.status === 'finished'; if (over && !this.over && me && race && me.status !== 'retired') this.say('finish', me.position === 1 ? 'You won it. Bring it home.' : `That is P${me.position}. Bring it home.`, 3, 1e9); this.over = over;
    for (let i = 0; i < v.events.length; i++) {
      const e = v.events[i];
      if (e.type === 'penalty' && e.car === v.player) this.say('penalty', e.seconds > 0 ? `That costs us ${Math.round(e.seconds)} seconds. Keep going.` : "That was a warning. Keep it clean.", 3, 1);
      else if (e.type === 'position' && e.car === v.player && race && v.phase === 'green' && v.lap > 1) this.say('place', e.to < e.from ? `P${e.to}. Good move.` : `Down to P${e.to}.`, 2, 12);
      else if (e.type === 'offtrack' && e.car === v.player && e.on) this.say('limits', 'Watch the track limits.', 1, 60);
      else if (e.type === 'lap' && e.car === v.player && e.valid && (e.sessionBest || e.personalBest) && e.lap > 1) this.say('lap', e.sessionBest ? `${fmtLap(e.time, 1)}. Fastest lap of anyone.` : `${fmtLap(e.time, 1)}. Your best so far.`, 2, 1);
    }
    if (v.phase !== 'green' || over || me?.status === 'retired') return;
    if (this.lap < 0) this.lap = v.lap;
    if (v.lap !== this.lap) {
      this.lap = v.lap; this.boxed = false;
      if (race && v.lapsTotal != null && v.lap === v.lapsTotal) this.say('last', 'Last lap.', 2, 1e9); else if (race && v.lapsTotal != null && v.lapsTotal - v.lap === 4) this.say('five', 'Five laps to go.', 1, 1e9);
      if (race && me) this.gaps(v, me.gapAhead);
    }
    // Pit wall
    if (v.pit.requested && !this.requested && v.pit.state === 'none') this.say('box?', 'Copy, box this lap.', 3, 4); if (!v.pit.requested && this.requested && v.pit.state === 'none') this.say('stay', 'Stop cancelled. Stay out.', 3, 4); this.requested = v.pit.requested;
    const pit = v.track.pit; if (pit && v.pit.requested && v.pit.state === 'none' && !this.boxed) { let d = pit.sEntry - car.s; if (d < 0) d += v.track.length; if (d < Math.max(250, car.speed * 7)) { this.boxed = true; this.say('box', 'Box, box. Pit entry is next.', 3, 20); } }
    // Fuel
    if (v.fuelLaps != null && !v.fuelGuessed) { if (v.fuelLaps < 1.05 && (toGo == null || toGo > v.fuelLaps)) this.say('fuel1', `${info.electric ? 'Charge' : 'Fuel'} for one more lap. Box now.`, 3, 90); else if (toGo != null && race && v.lap > 1 && toGo > 1.5 && v.fuelLaps < toGo - 0.15) this.say('fuel', `${info.electric ? 'Charge' : 'Fuel'} is ${num1(toGo - v.fuelLaps)} laps short.`, 2, 200); }
    // Tyres and brakes
    let worst = 0, wi = 0, x = 0, bt = 0; for (let i = 0; i < 4; i++) { const w = car.wheels[i]; if (w.wear > worst) { worst = w.wear; wi = i; } x += tempUnits((w.tempIn + w.tempMid + w.tempOut) / 3, i < 2 ? info.optF : info.optR, i < 2 ? info.winF : info.winR) / 4; if (w.brakeTemp > bt) bt = w.brakeTemp; }
    if (worst > 0.85) this.say('gone', 'Tyres are gone.', 3, 150); else if (worst > 0.62) this.say('worn', `${WHEEL[wi]} is wearing out.`, 2, 1e9);
    this.hot = x > 1.4 ? this.hot + dt : 0; this.cold = x < -1.6 && v.lap > 1 && car.speed > 15 ? this.cold + dt : 0; this.brakes = bt > info.optBrake * 1.75 ? this.brakes + dt : 0;
    if (this.hot > 8) this.say('hot', 'Tyres are overheating. Slide less.', 2, 120); if (this.cold > 10) this.say('cold', 'Tyres are cold. Push a little.', 1, 180); if (this.brakes > 3) this.say('brakes', 'Brakes are very hot. Lift earlier.', 2, 120);
    // Weather
    if (this.wet < 0) { this.wet = v.env.wetness; this.rain = v.env.rain > 0.08; } const rain = v.env.rain > 0.08; if (rain !== this.rain) { this.rain = rain; this.say('rain', rain ? 'Rain on the way in.' : 'Rain is stopping.', 2, 60); }
    if (me && race) { if (v.env.wetness > 0.45 && me.compound !== 'wet' && info.compounds.includes('wet')) this.say('wets', 'It is wet enough for wet tyres.', 2, 150); else if (v.env.wetness < 0.12 && me.compound === 'wet') this.say('dries', 'Track is drying. Wets will not last.', 2, 150); }
    // Damage
    const d = car.damage, dm = Math.max(d.front, d.rear, d.left, d.right, d.engine, d.suspension); if (dm > this.dmg + 0.18) { this.dmg = dm; this.say('damage', d.engine > 0.2 ? (info.electric ? 'Motor is hurt. Go easy on it.' : 'Engine is hurt. Short shift.') : d.suspension > 0.2 ? 'Suspension is bent. Take care.' : 'We see damage. Can you carry on?', 2, 20); }
    if (me && race && v.lap > 1) { let behind: number | null = null; for (let i = 0; i < v.standings.length; i++) if (v.standings[i].position === me.position + 1 && !v.standings[i].inPit) behind = v.standings[i].gapAhead; if (behind != null && behind < 0.45) this.say('behind', 'Car right behind.', 1, 90); }
    if (me && race && v.lap > 1 && v.pit.state === 'none' && me.gapAhead != null && me.gapAhead < 0.9 && me.lapsDown === 0) this.say('close', 'You are close enough to try a pass.', 1, 150);
  }
  private gaps(v: LiveView, ahead: number | null): void {
    const me = rowOf(v.standings, v.player)!; let behind: number | null = null; for (const r of v.standings) if (r.position === me.position + 1 && r.status === 'running') behind = r.gapAhead;
    const a = ahead != null && me.position > 1 ? `Gap ahead ${num1(ahead)}` : '', b = behind != null ? `${a ? 'behind' : 'Gap behind'} ${num1(behind)}` : ''; if (a || b) this.say('gaps', a && b ? `${a}, ${b}.` : (a || b) + '.', 1, 30);
  }
  /** Spoken name of a compound, for the pit panel. */
  static tyre(id: string): string { return COMPOUND[id]?.name ?? id; }
}
