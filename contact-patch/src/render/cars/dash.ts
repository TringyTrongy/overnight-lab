// The live display: a small canvas redrawn a few times a second, and the lap clock behind it.
import * as THREE from 'three';
import { Snap, type CarSpec } from '../../core/types';
import type { FrameInput } from '../types';
import type { CockpitSpec } from './common';

const STEP = 10, MAX = 3000; // one time mark every 10 m, laps up to 30 km
/** Lap time and the gap to this car's best lap, worked out from snapshots alone, so replays and other cars have it too. */
export class LapClock {
  /** Seconds since the line, the last and best full laps (0 = none), and the gap to the best at this point of the track. */
  now = 0; last = 0; best = 0; delta: number | null = null;
  private cur = new Float32Array(MAX); private ref = new Float32Array(MAX); private refN = 0; private n = 0; private start = 0; private s = -1; private t = -1; private whole = false;
  update(s: number, time: number): void {
    const ds = s - this.s, jump = this.s < 0 || time < this.t || time - this.t > 1.5;
    if (!jump && ds < -200) { // over the line
      const lap = time - this.start; if (this.whole && this.n > 20) { this.last = lap; if (!this.best || lap < this.best) { this.best = lap; const q = this.ref; this.ref = this.cur; this.cur = q; this.refN = this.n; } } this.whole = true; this.start = time; this.n = 0;
    } else if (jump || ds > 200) { this.whole = false; this.start = time; this.n = 0; if (time < this.t) { this.refN = 0; this.best = this.last = 0; } } // the replay was wound, or the car was put somewhere else
    this.s = s; this.t = time; this.now = time - this.start; const f = s / STEP, i = f | 0; if (this.whole) while (this.n <= i && this.n < MAX) this.cur[this.n++] = this.now;
    this.delta = this.whole && i + 1 < this.refN ? this.now - (this.ref[i] + (this.ref[i + 1] - this.ref[i]) * (f - i)) : null;
  }
}
const clock = (t: number, d: number) => `${(t / 60) | 0}:${(t % 60).toFixed(d).padStart(d + 3, '0')}`;
const F = '"Saira Variable", "Saira", "Arial Narrow", Arial, sans-serif', OK = '#35d15b', WARN = '#ffb020', HOT = '#ff3b30', DIM = '#98a1a9', INK = '#f4f6f7';
export class DashDisplay {
  readonly mesh: THREE.Mesh; readonly lap = new LapClock(); private g: CanvasRenderingContext2D | null = null; private tex: THREE.CanvasTexture | null = null; private t = 1; private last = ''; private spec: CarSpec; private W = 640; private H: number; private analog: boolean;
  /** Set to a number to show the game's own gap instead of the one this display works out. */
  delta: number | null = null;
  constructor(ck: CockpitSpec, spec: CarSpec, analog = false) {
    this.analog = analog; this.spec = spec; this.H = Math.round((this.W * ck.dash.h) / ck.dash.w); let map: THREE.Texture | null = null;
    if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = this.W; c.height = this.H; this.g = c.getContext('2d'); this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4; map = this.tex; }
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(ck.dash.w, ck.dash.h), new THREE.MeshBasicMaterial({ map, color: map ? 0xffffff : 0x111111, toneMapped: true }));
  }
  /** Screens are bright by day and turned down at night. */
  light(night: number) { (this.mesh.material as THREE.MeshBasicMaterial).color.setScalar(this.tex ? 1.25 - 0.7 * night : 0.07); }
  update(s: Float32Array, at: number, f: FrameInput, on: boolean) {
    this.t += f.dt; const g = this.g; if (!g || !on || this.t < 0.05) return; this.t = 0;
    const v = Math.hypot(s[at + 7], s[at + 8], s[at + 9]) * 3.6, rpm = s[at + Snap.RPM], gear = Math.round(s[at + Snap.GEAR]), lim = this.spec.engine.limiter, W = this.W, H = this.H, gs = gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear), L = this.lap, dl = this.delta ?? L.delta, thr = s[at + Snap.THROTTLE], brk = s[at + Snap.BRAKE]; let slide = 0; for (let w = 0; w < 4; w++) slide = slide * 4 + Math.min(3, (s[at + Snap.WHEELS + w * Snap.WHEEL_STRIDE + Snap.W_SLIDE] * 4) | 0);
    const k = `${gs}|${v | 0}|${(rpm / 60) | 0}|${(L.now * 10) | 0}|${dl === null ? '' : dl.toFixed(2)}|${(thr * 20) | 0}|${(brk * 20) | 0}|${slide}`; if (k === this.last) return; this.last = k; const u = H / 100, w = W / u, font = (px: number, wt = 600) => { g.font = `${wt} ${px * u}px ${F}`; }, put = (t: string, x: number, y: number, c: string) => { g.fillStyle = c; g.fillText(t, x * u, y * u); }, box = (x: number, y: number, a: number, b: number, c: string) => { g.fillStyle = c; g.fillRect(x * u, y * u, a * u, b * u); };
    g.textBaseline = 'middle'; g.textAlign = 'center'; const gap = dl === null ? '–.––' : `${dl > 0 ? '+' : '−'}${Math.min(99, Math.abs(dl)).toFixed(2)}`, gapC = dl === null ? DIM : dl <= 0 ? OK : '#ff6a5c', cut = rpm > lim * 0.985 && (((f.time * 14) | 0) & 1) === 1, p = (rpm / lim - 0.62) / 0.36;
    if (this.analog) { // two round clocks with a small window between them
      box(0, 0, w, 100, '#0a0a0b'); const dial = (cx: number, max: number, step: number, val: number, label: string, red = 1e9) => { const r = 47, cy = 50, an = (q: number) => (0.75 + 1.5 * Math.min(1.02, q / max)) * Math.PI, arm = (a: number, r0: number, r1: number, wd: number, c: string) => { g.strokeStyle = c; g.lineWidth = wd * u; g.beginPath(); g.moveTo((cx + Math.cos(a) * r * r0) * u, (cy + Math.sin(a) * r * r0) * u); g.lineTo((cx + Math.cos(a) * r * r1) * u, (cy + Math.sin(a) * r * r1) * u); g.stroke(); }; g.fillStyle = '#101113'; g.beginPath(); g.arc(cx * u, cy * u, r * u, 0, 7); g.fill(); g.strokeStyle = '#c6c9cb'; g.lineWidth = 2 * u; g.stroke(); for (let q = 0; q <= max; q += step / 2) { const a = an(q), big = q % step === 0; arm(a, big ? 0.78 : 0.85, 0.93, big ? 1.7 : 0.8, q >= red ? '#ff5038' : '#f0ead8'); if (big) { font(12); put(String(q), cx + Math.cos(a) * r * 0.61, cy + Math.sin(a) * r * 0.61, '#f0ead8'); } } font(8); put(label, cx, cy - r * 0.26, '#c9c2ae'); arm(an(val), -0.14, 0.86, 2.4, '#ff7a2a'); g.fillStyle = '#26272a'; g.beginPath(); g.arc(cx * u, cy * u, r * 0.1 * u, 0, 7); g.fill(); };
      dial(48, Math.ceil(lim / 1000) + 1, 1, rpm / 1000, 'rpm x1000', lim / 1000 - 0.25); dial(w - 48, 280, 40, v, 'km/h'); font(34, 700); put(gs, w / 2, 40, cut || p > 0.92 ? HOT : '#f0ead8'); font(15, 600); put(gap, w / 2, 70, gapC); font(10, 600); put(clock(L.now, 1), w / 2, 86, '#c9c2ae'); this.tex!.needsUpdate = true; return;
    }
    box(0, 0, w, 100, '#050607'); // shift lights, filling from both ends to the middle
    const n = 14, cw = (w - 6) / n; for (let i = 0; i < n; i++) { const d = Math.min(i, n - 1 - i) / (n / 2 - 1), lit = p > 0.02 + d * 0.86; box(3 + i * cw + 0.6, 3, cw - 1.2, 10, cut ? '#5c8dff' : lit ? (d < 0.4 ? OK : d < 0.75 ? WARN : HOT) : '#1a1d21'); }
    const cx = w / 2, gw = 21; box(cx - gw, 17, gw * 2, 62, p > 0.9 ? HOT : '#15181b'); font(68, 800); put(gs, cx, 51, INK); const lx = (cx - gw + 6) / 2, rx = w - lx; font(34, 750); put(String(v | 0), lx, 34, INK); font(9.5); put('km/h', lx, 53, DIM); font(16, 650); put(clock(L.now, 1), lx, 69, INK);
    box(cx + gw + 3, 19, w - 9 - (cx + gw), 30, dl === null ? '#15181b' : dl <= 0 ? '#0f4a22' : '#64140f'); font(Math.min(25, (w - cx - gw - 12) * 0.42), 750); put(gap, rx, 35, dl === null ? DIM : INK); font(9.5); put(L.best ? `best ${clock(L.best, 2)}` : 'gap to best', rx, 57, DIM); put(L.last ? `last ${clock(L.last, 2)}` : `${Math.round(rpm / 100) * 100} rpm`, rx, 69, DIM);
    // pedals along the foot, a patch for each tyre between them: it lights up as the tyre slides
    const bw = cx - gw - 6; box(4, 85, bw, 9, '#15181b'); box(4 + bw * (1 - brk), 85, bw * brk, 9, HOT); box(w - 4 - bw, 85, bw, 9, '#15181b'); box(w - 4 - bw, 85, bw * thr, 9, OK); for (let q = 0; q < 4; q++) { const a = s[at + Snap.WHEELS + q * Snap.WHEEL_STRIDE + Snap.W_SLIDE]; box(cx - 17 + (q & 1 ? 19 : 0), q < 2 ? 83 : 91, 15, 5.5, a > 0.75 ? HOT : a > 0.35 ? WARN : '#3a4148'); }
    this.tex!.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.tex?.dispose(); }
}
