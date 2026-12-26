// Page side, without Web Audio: turns car snapshots, the listener and events into the frame the audio thread reads.
import type { AudioSettings } from '../app/api.ts';
import { rotate, unrotate, type V3 } from '../core/math.ts';
import { Snap, type CarSpec, type Environment, type SimEvent } from '../core/types.ts';
import type { CameraMode } from '../render/types.ts';
import { calibrate } from './dsp/engine.ts';
import { clamp, sstep } from './dsp/util.ts';
import { F, MIX_KEYS, SL, SLOTS, type CameraMix, type Shot, type ShotKind } from './protocol.ts';
import { voiceFor, type VoiceSpec } from './voice.ts';

export interface Listener { pos: V3; forward: V3; up: V3; vel: V3 }
export interface AudioUpdate {
  listener: Listener; camera: CameraMode;
  /** Followed car, or -1 for none. */
  focus: number;
  /** carCount * Snap.SIZE floats, as in render FrameInput. */
  snaps: Float32Array; carCount: number; events: readonly SimEvent[]; env: Environment; dt: number; paused: boolean;
}

const near = (o: Partial<CameraMix>): CameraMix => ({ exhaust: 1, exhaustLp: 14000, intake: .35, gear: .4, cabin: 0, wind: .15, windLp: 9000, tyre: .38, tyreLp: 12000, width: .4, space: .10, outside: 1, outsideLp: 17000, roof: .12, ...o });
const CLOSED = near({ exhaust: .42, exhaustLp: 780, intake: .55, gear: 1, cabin: .7, wind: .30, windLp: 950, tyre: .42, tyreLp: 1500, width: .25, space: .02, outside: .7, outsideLp: 2800, roof: .5 });
const OPEN = near({ exhaust: .62, exhaustLp: 5200, intake: .9, gear: .8, cabin: .15, wind: .50, windLp: 6500, tyre: .55, tyreLp: 6000, width: .5, space: .03, outsideLp: 15000, roof: .06 });
export const CAMERA_MIX: Record<CameraMode, CameraMix> = {
  cockpit: CLOSED,
  hood: near({ exhaust: .5, exhaustLp: 3400, intake: 1, gear: .6, cabin: .15, wind: .42, tyre: .65, width: .4, space: .03, roof: .15 }),
  bumper: near({ exhaust: .34, exhaustLp: 2400, intake: .9, gear: .45, cabin: .1, wind: .60, tyre: .95, width: .3, space: .03 }),
  wheel: near({ exhaust: .5, exhaustLp: 6000, intake: .3, gear: .5, wind: .45, tyre: 1.3, tyreLp: 14000, space: .04 }),
  chase: near({}), far: near({ exhaust: .8, exhaustLp: 9000, wind: .11, tyre: .3, space: .13 }),
  tv: near({ wind: 0 }), orbit: near({ wind: 0 }), heli: near({ wind: 0 }), free: near({ wind: 0 }), showroom: near({ wind: 0, roof: 0 }),
};
/** Cameras that stand apart from the car hear it as a point in space, with travel time and Doppler shift. */
const APART: Record<CameraMode, 0 | 1> = { cockpit: 0, hood: 0, bumper: 0, wheel: 0, chase: 0, far: 0, tv: 1, orbit: 1, heli: 1, free: 1, showroom: 1 };
const INSIDE: Record<CameraMode, 0 | 1> = { cockpit: 1, hood: 0, bumper: 0, wheel: 0, chase: 0, far: 0, tv: 0, orbit: 0, heli: 0, free: 0, showroom: 0 };
export const mixFor = (c: CameraMode, v: VoiceSpec | undefined): CameraMix => (c === 'cockpit' && v?.open ? OPEN : CAMERA_MIX[c]);

/** Loudness with distance: level inside 6 m, then a little gentler than the inverse law, silent past 330 m. */
export const distanceGain = (d: number) => Math.pow(6 / Math.max(6, d), .85) * (1 - sstep(230, 330, d));
const curve = (v: number) => (v <= 0 ? 0 : Math.pow(clamp(v, 0, 1), 1.6)); // slider to gain: half way sounds about half as loud

const R3 = { x: 0, y: 0, z: 0 }, Q = { x: 0, y: 0, z: 0, w: 1 };
export class AudioScene {
  readonly frame = new Float32Array(F.SIZE); readonly shots: Shot[] = []; voices: VoiceSpec[] = [];
  /** Direction of each spatial source in listener axes (x right, y up, z behind), three floats each: followed car, then the opponents. */
  readonly dirs = new Float32Array(3 * (1 + SLOTS));
  /** Which car sits in which opponent slot, -1 = free. */
  readonly slotCar = new Int32Array(SLOTS).fill(-1);
  private dist = new Float64Array(64); private pick = new Int32Array(SLOTS); private pit: boolean[] = []; private scrape = 0; private scrapeT = 0; private lastHit: number[] = []; private lastBottom = 0; private time = 0; private count = 0; private stands: { x: number; y: number; z: number; size: number }[] = [];
  private static cache = new Map<string, VoiceSpec>();
  constructor() { this.setSettings({ master: .8, engine: .8, tyres: .8, effects: .8, opponents: .8, ui: .8, muted: false }); this.frame[F.CAR] = -1; for (let i = 0; i < SLOTS; i++) this.frame[F.SLOTS + i * F.SSTRIDE] = -1; }
  setCars(specs: readonly CarSpec[]): VoiceSpec[] {
    const C = AudioScene.cache; this.voices = specs.map(s => { const key = s.id + '|' + s.engine.cylinders + '|' + s.engine.limiter; let v = C.get(key); if (!v) C.set(key, (v = calibrate(voiceFor(s)))); return v; });
    if (specs.length > this.dist.length) this.dist = new Float64Array(specs.length); this.slotCar.fill(-1); this.pit = specs.map(() => false); this.lastHit = specs.map(() => -9); this.scrape = 0; return this.voices;
  }
  /** Places where a crowd murmurs (grandstands). */
  setCrowd(s: { x: number; y: number; z: number; size: number }[]) { this.stands = s; }
  setSettings(s: AudioSettings) { const v = F.VOL, f = this.frame; f[v] = s.muted ? 0 : curve(s.master) * 1.4; f[v + 1] = curve(s.engine) * 1.4; f[v + 2] = curve(s.tyres) * 1.4; f[v + 3] = curve(s.effects) * 1.4; f[v + 4] = curve(s.opponents) * 1.4; f[v + 5] = curve(s.ui) * 1.4; }
  update(u: AudioUpdate): Float32Array {
    const f = this.frame, L = u.listener, S = Snap, a = u.snaps, N = Math.min(u.carCount, this.voices.length), shots = this.shots, inside = INSIDE[u.camera]; shots.length = 0; this.time += u.dt;
    // Listener axes: right = forward x up, then up made square to forward.
    let fx = L.forward.x, fy = L.forward.y, fz = L.forward.z; const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
    let rx = fy * L.up.z - fz * L.up.y, ry = fz * L.up.x - fx * L.up.z, rz = fx * L.up.y - fy * L.up.x; const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl; const ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
    f[F.DT] = clamp(u.dt, .002, .25); f[F.PLAY] = u.paused ? 0 : 1; f[F.WET] = clamp(u.env.wetness, 0, 1); f[F.RAIN] = clamp(u.env.rain, 0, 1);
    const place = (o: number, slot: number, dAt: number, vAt: number, rAt: number, sAt: number) => { // distance, closing speed, direction, and how far behind the car we stand
      const x = a[o] - L.pos.x, y = a[o + 1] - L.pos.y, z = a[o + 2] - L.pos.z, d = Math.hypot(x, y, z), i = 1 / Math.max(d, .5), k = slot * 3; this.dirs[k] = (x * rx + y * ry + z * rz) * i; this.dirs[k + 1] = (x * ux + y * uy + z * uz) * i; this.dirs[k + 2] = -(x * fx + y * fy + z * fz) * i;
      f[dAt] = d; f[vAt] = ((a[o + S.VX] - L.vel.x) * x + (a[o + S.VY] - L.vel.y) * y + (a[o + S.VZ] - L.vel.z) * z) * i;
      f[sAt] = (a[o + S.VX] * x + a[o + S.VY] * y + a[o + S.VZ] * z) * i;
      Q.x = a[o + 3]; Q.y = a[o + 4]; Q.z = a[o + 5]; Q.w = a[o + 6]; R3.x = 1; R3.y = R3.z = 0; rotate(Q, R3, R3); f[rAt] = .5 + .5 * (R3.x * x + R3.y * y + R3.z * z) * i; return d;
    };
    const focus = u.focus >= 0 && u.focus < N ? u.focus : -1, v = this.voices[focus], mix = mixFor(u.camera, v); f[F.CAR] = focus; f[F.SPATIAL] = APART[u.camera]; for (let i = 0; i < MIX_KEYS.length; i++) f[F.MIX + i] = mix[MIX_KEYS[i]];
    if (focus >= 0) {
      const o = focus * S.SIZE; Q.x = a[o + 3]; Q.y = a[o + 4]; Q.z = a[o + 5]; Q.w = a[o + 6]; R3.x = a[o + S.VX]; R3.y = a[o + S.VY]; R3.z = a[o + S.VZ]; const gs = Math.hypot(R3.x, R3.y, R3.z), air = Math.hypot(R3.x - u.env.windX, R3.y, R3.z - u.env.windZ); unrotate(Q, R3, R3);
      f[F.RPM] = Math.abs(a[o + S.RPM]); f[F.THR] = a[o + S.THROTTLE]; f[F.BRK] = a[o + S.BRAKE]; f[F.BOOST] = a[o + S.BOOST]; f[F.LIM] = a[o + S.LIMITER]; f[F.GEAR] = Math.round(a[o + S.GEAR]); f[F.SPEED] = R3.x; f[F.AIR] = APART[u.camera] ? 0 : air; f[F.S] = a[o + S.S]; f[F.DAMAGE] = a[o + S.DAMAGE];
      for (let i = 0; i < 4; i++) { const w = o + S.WHEELS + i * S.WHEEL_STRIDE, q = F.WHEELS + i * F.WSTRIDE; f[q] = a[w + S.W_SLIP]; f[q + 1] = Math.abs(a[w + S.W_SLIDE]); f[q + 2] = a[w + S.W_LOAD] / v.wheelLoad; f[q + 3] = a[w + S.W_SURFACE]; f[q + 4] = gs > 1 ? Math.abs(a[w + S.W_OMEGA]) * v.wheelRadius / gs : 1; }
      const d = place(o, 0, F.DIST, F.RVEL, F.REAR, F.SVEL); f[F.FGAIN] = u.camera === 'showroom' ? .6 : Math.max(distanceGain(d), .10) * 1.15;   // a trackside microphone never loses the followed car
    } else f[F.RPM] = f[F.SPEED] = f[F.AIR] = 0;
    // ── nearest opponents, with some stickiness so that voices do not swap back and forth
    const D = this.dist, slot = this.slotCar, pick = this.pick; for (let i = 0; i < N; i++) { const o = i * S.SIZE; D[i] = i === focus || a[o + S.RPM] <= 0 && this.voices[i].kind === 'ice' ? Infinity : Math.hypot(a[o] - L.pos.x, a[o + 1] - L.pos.y, a[o + 2] - L.pos.z); if (D[i] > 330) D[i] = Infinity; }
    for (let k = 0; k < SLOTS; k++) { const c = slot[k]; if (c >= 0 && (c >= N || D[c] === Infinity)) slot[k] = -1; else if (c >= 0) D[c] = D[c] * .8 - 4; }
    for (let k = 0; k < SLOTS; k++) { let b = -1, bd = Infinity; for (let i = 0; i < N; i++) { if (D[i] >= bd) continue; let used = false; for (let j = 0; j < k; j++) if (pick[j] === i) used = true; if (!used) { b = i; bd = D[i]; } } pick[k] = b; }
    for (let k = 0; k < SLOTS; k++) { let keep = false; for (let j = 0; j < SLOTS; j++) if (pick[j] === slot[k] && slot[k] >= 0) { keep = true; pick[j] = -1; } if (!keep) slot[k] = -1; }
    for (let j = 0; j < SLOTS; j++) if (pick[j] >= 0) for (let k = 0; k < SLOTS; k++) if (slot[k] < 0) { slot[k] = pick[j]; break; }
    for (let k = 0; k < SLOTS; k++) {
      const q = F.SLOTS + k * F.SSTRIDE, c = slot[k]; f[q + SL.CAR] = c; if (c < 0) continue; const o = c * S.SIZE; let skid = 0, surf = -1;
      f[q + SL.RPM] = Math.abs(a[o + S.RPM]); f[q + SL.THR] = a[o + S.THROTTLE]; f[q + SL.BOOST] = a[o + S.BOOST]; f[q + SL.LIM] = a[o + S.LIMITER]; f[q + SL.SPEED] = Math.hypot(a[o + S.VX], a[o + S.VZ]); f[q + SL.WET] = f[F.WET];
      for (let i = 0; i < 4; i++) { const w = o + S.WHEELS + i * S.WHEEL_STRIDE; if (a[w + S.W_SLIP] >= skid) { skid = a[w + S.W_SLIP]; surf = a[w + S.W_SURFACE]; } } f[q + SL.SKID] = skid; f[q + SL.SURF] = surf;
      const d = place(o, 1 + k, q + SL.DIST, q + SL.RVEL, q + SL.REAR, q + SL.SVEL); f[q + SL.GAIN] = distanceGain(d) * (inside && !v?.open ? .5 : 1);
    }
    // ── crowd
    let cg = 0, cp = 0; for (const c of this.stands) { const x = c.x - L.pos.x, y = c.y - L.pos.y, z = c.z - L.pos.z, d = Math.hypot(x, y, z), g = .10 * c.size * Math.pow(25 / Math.max(25, d), 1.1); if (g > cg) { cg = g; cp = (x * rx + y * ry + z * rz) / Math.max(d, 1); } } f[F.CROWD] = cg * (inside ? .3 : 1); f[F.CROWD_PAN] = cp;
    if (!u.paused) this.events(u, focus, v, rx, ry, rz, N); this.scrapeT -= u.dt; f[F.PIT] = focus >= 0 && this.pit[focus] && Math.abs(f[F.SPEED]) > 4 && f[F.THR] > .25 ? 1 : 0; f[F.SCRAPE] = this.scrapeT > 0 ? this.scrape : 0; return f;
  }
  private events(u: AudioUpdate, focus: number, v: VoiceSpec | undefined, rx: number, ry: number, rz: number, N: number) {
    const L = u.listener, apart = APART[u.camera];
    for (const e of u.events) switch (e.type) {
      case 'hit': {
        if (e.impulse < 40 || this.time - (this.lastHit[e.car] ?? -9) < .05) break; if (e.other !== null && this.time - (this.lastHit[e.other] ?? -9) < .05) break; this.lastHit[e.car] = this.time;
        const x = e.x - L.pos.x, y = e.y - L.pos.y, z = e.z - L.pos.z, d = Math.hypot(x, y, z) || 1, own = !apart && (e.car === focus || e.other === focus), g = clamp(Math.pow(e.impulse / 9000, .55), .03, 1.1) * (own ? 1 : distanceGain(d) * .8);
        const kind: ShotKind = e.other !== null ? 'car' : e.wall === 'tyres' ? 'tyrewall' : e.wall === 'concrete' ? 'concrete' : e.wall === 'fence' ? 'fence' : 'armco'; this.shot(kind, g * .8, clamp((x * rx + y * ry + z * rz) / d, -1, 1) * .7, clamp(1.12 - .06 * Math.log2(1 + e.impulse / 1500), .8, 1.1) * (1 + .04 * Math.sin(++this.count * 2.4))); break;
      }
      case 'scrape': if (e.car === focus) { this.scrape = Math.max(this.scrapeT > 0 ? this.scrape * .9 : 0, clamp(e.strength, 0, 1)); this.scrapeT = .07; } break;
      case 'bottom': if (e.car === focus && this.time - this.lastBottom > .09) { this.lastBottom = this.time; this.shot('bottom', .15 + .5 * clamp(e.strength, 0, 1), 0, 1 + .05 * Math.sin(++this.count * 1.7)); } break;
      case 'shift': if (e.car === focus && v && !apart) this.shot(v.shift === 'h' ? 'shiftH' : v.shift === 'sequential' ? 'shiftSeq' : 'shiftDirect', INSIDE[u.camera] ? .4 : .1, 0, 1 + .03 * Math.sin(++this.count * 3.1)); break;
      case 'lights': if (e.count > 0) this.shot('light', .5, 0, 1); break;
      case 'go': this.shot('go', .6, 0, 1); break;
      case 'pit': if (e.car < N) this.pit[e.car] = e.phase !== 'exit'; break;
    }
  }
  private shot(kind: ShotKind, gain: number, pan: number, pitch: number) { this.shots.push({ kind, gain, pan, pitch, ui: false }); }
  /** After a restart or a jump in a replay: forget running states. */
  reset() { this.pit.fill(false); this.scrapeT = 0; this.slotCar.fill(-1); this.lastHit.fill(-9); }
}
