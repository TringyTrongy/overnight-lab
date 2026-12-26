// Things the driver must not miss: lights, flags, penalties, wrong way. One place, the middle of the view, at most two at a time.
import type { LiveView } from '../../app/api';
import { Cell, Flag, State, h } from './dom';
import { rowOf, type HudCtx, type Widget } from './ctx';
import { Engineer } from './engineer';

const KINDS = ['wrong', 'penalty', 'yellow', 'blue', 'limits', 'white', 'chequered'] as const; type Kind = (typeof KINDS)[number];
const TEXT: Record<Kind, [string, string]> = { wrong: ['Wrong way', 'Turn round when it is clear'], penalty: ['Penalty', ''], yellow: ['Yellow flag', 'Slow down, no passing'], blue: ['Blue flag', 'Let the faster car by'], limits: ['Off the track', ''], white: ['Last lap', ''], chequered: ['Finished', ''] };
/** Seconds "Go" stays up: long enough to see, gone before the first corner. */
export const GO = 0.9;
export class Alerts implements Widget {
  readonly el: HTMLElement; private readonly band: Record<Kind, { on: Flag; head: Cell; sub: Cell; until: number }>; private lapWhite = -1;
  private readonly gantry: HTMLElement; private readonly gOn: Flag; private readonly lamps: Flag[] = []; private readonly go: Flag; private goUntil = -1; private phase = '';
  constructor(column: HTMLElement) {
    this.gantry = h('div', 'hud-lights', column); this.gOn = new Flag(this.gantry, 'on'); this.go = new Flag(this.gantry, 'go'); for (let i = 0; i < 5; i++) { const c = h('span', 'lamp', this.gantry); h('i', '', c); this.lamps.push(new Flag(c, 'lit')); } h('b', '', this.gantry, 'Go');
    this.el = h('div', 'hud-alerts', column); const b = {} as Alerts['band']; for (const k of KINDS) { const e = h('div', 'alert ' + k, this.el); b[k] = { on: new Flag(e, 'on'), head: new Cell(h('b', '', e, TEXT[k][0])), sub: new Cell(h('span', '', e, TEXT[k][1])), until: -1 }; } this.band = b;
  }
  update(v: LiveView, c: HudCtx): void {
    const B = this.band, me = v.player;
    for (let i = 0; i < v.events.length; i++) {
      const e = v.events[i];
      if (e.type === 'go') this.goUntil = c.t + GO;
      else if (e.type === 'penalty' && e.car === me) { B.penalty.until = c.t + 6; B.penalty.head.str(e.seconds > 0 ? '+' + Math.round(e.seconds) + ' s penalty' : 'Warning'); B.penalty.sub.str(e.reason); }
      else if (e.type === 'offtrack' && e.car === me && e.on) B.limits.until = c.t + 3;
    }
    if (v.phase !== this.phase) { if (this.phase === 'lights' && v.phase === 'green' && this.goUntil < c.t) this.goUntil = c.t + GO; this.phase = v.phase; }
    const lights = v.phase === 'grid' || v.phase === 'lights', go = c.t < this.goUntil; this.gOn.set(lights || go); this.go.set(go && !lights); for (let i = 0; i < 5; i++) this.lamps[i].set(lights && i < v.lights);
    if (v.flag === 'white') { if (this.lapWhite !== v.lap) { this.lapWhite = v.lap; B.white.until = c.t + 6; } } else this.lapWhite = -1;
    if (B.limits.until > c.t) B.limits.sub.str(v.lapValid ? 'Track limits' : 'This lap will not count');
    // The flag may come out while we still have road to cover
    const mine = rowOf(v.standings, me), race = v.config.kind === 'race', done = v.phase === 'finished' || mine?.status === 'finished', cheq = done || v.flag === 'chequered';
    if (cheq) { B.chequered.head.str(done ? 'Finished' : 'Chequered flag'); B.chequered.sub.str(!done ? 'Finish this lap' : mine && race ? place(mine.position) : ''); }
    // A penalty for it says more than "Off the track", and after the flag neither matters. Small windows have room for one
    let left = c.compact ? 1 : 2; for (let i = 0; i < KINDS.length; i++) {
      const k = KINDS[i], want = k === 'wrong' ? v.wrongWay : k === 'yellow' ? v.flag === 'yellow' : k === 'blue' ? v.flag === 'blue' : k === 'chequered' ? cheq : k === 'limits' ? c.t < B.limits.until && c.t >= B.penalty.until && !done : c.t < B[k].until && !(done && c.compact), on = want && left > 0; if (on) left--; B[k].on.set(on);
    }
  }
}
export function place(p: number): string { const t = p % 100, s = t > 10 && t < 14 ? 'th' : p % 10 === 1 ? 'st' : p % 10 === 2 ? 'nd' : p % 10 === 3 ? 'rd' : 'th'; return 'You finished ' + p + s; }

export class Radio implements Widget {
  readonly el: HTMLElement; readonly eng = new Engineer(); private readonly text: Cell; private readonly on: Flag; private readonly tone: State;
  constructor(root: HTMLElement) { this.el = h('div', 'hud-radio panel', root); h('small', '', this.el, 'Engineer'); this.text = new Cell(h('span', '', this.el)); this.on = new Flag(this.el, 'on'); this.tone = new State(this.el, 'tone'); }
  update(v: LiveView, c: HudCtx): void { const l = this.eng.update(v, c.info, c.dt); this.on.set(!!l); if (l) { this.text.str(l.text); this.tone.set(l.urgent ? 'urgent' : ''); } }
}
