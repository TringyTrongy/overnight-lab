// Canvas painters shared by the HUD, the VR panel and nothing else. Units are HUD units; `u` is real pixels per unit (for the 13 px text floor).
import type { CarState, WheelState } from '../../core/types';
import { clamp, clamp01, damp, mod } from '../../core/math';
import { font, intText } from './dom';
import { BRAKE_WINDOW, tempColour, type Palette } from './scale';
import type { CarInfo } from './carinfo';

/** Smoothed picture of the four tyres. The numbers change 30 times a second; the eye wants shapes that glide. */
export class PatchView {
  readonly len = new Float32Array(4); readonly dx = new Float32Array(4); readonly dy = new Float32Array(4); readonly slip = new Float32Array(4);
  readonly roll = new Float32Array(4); readonly hold = new Float32Array(4); readonly kind = new Int8Array(4);   // kind: 0 rolling, 1 locked, 2 spinning
  private readonly tIn = new Int16Array(4); private readonly tMid = new Int16Array(4); private readonly tOut = new Int16Array(4);
  update(car: CarState, info: CarInfo, dt: number): void {
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i], fz0 = i < 2 ? info.fz0F : info.fz0R, l = w.contact ? clamp(30 + 38 * (w.load / fz0), 10, 104) : 0;
      this.len[i] = damp(this.len[i], l, 0.06, dt); this.slip[i] = damp(this.slip[i], w.slip, 0.05, dt);
      this.dx[i] = damp(this.dx[i], clamp(w.slipAngle * 60, -9, 9), 0.07, dt); this.dy[i] = damp(this.dy[i], clamp(w.slipRatio * 40, -9, 9), 0.07, dt);
      const v = Math.abs(car.speed), k = wheelKind(w, v, car.brake, car.throttle);
      if (k !== 0) { this.kind[i] = k; this.hold[i] = 0.35; } else if ((this.hold[i] -= dt) <= 0) this.kind[i] = 0;   // short lock-ups stay readable
      // The tread runs at a compressed pace: true speed would only shimmer
      const rim = w.omega * info.radius; this.roll[i] = mod(this.roll[i] + Math.sign(rim) * Math.min(90, Math.abs(rim) * 5) * dt, 14);
    }
  }
  /** False while the picture would come out the same, so a parked car costs no drawing. */
  changed(car: CarState): boolean {
    let c = false; for (let i = 0; i < 4; i++) {
      const w = car.wheels[i], a = Math.round(w.tempIn * 2), b = Math.round(w.tempMid * 2), d = Math.round(w.tempOut * 2);
      if (a !== this.tIn[i] || b !== this.tMid[i] || d !== this.tOut[i] || Math.abs(w.omega) > 0.2) { c = true; this.tIn[i] = a; this.tMid[i] = b; this.tOut[i] = d; }
    } return c;
  }
}
/** 1 = locked under braking, 2 = spinning up, 0 = rolling. */
export function wheelKind(w: WheelState, speed: number, brake: number, throttle: number): 0 | 1 | 2 {
  if (!w.contact) return 0; if (speed > 3 && brake > 0.05 && w.slipRatio < -0.3) return 1; if (throttle > 0.05 && w.slipRatio > 0.28) return 2; return 0;
}

export const PATCH_W = 392, PATCH_H = 346;
const CX = [78, 314, 78, 314], CY = [93, 93, 262, 262], TH = 112;
/** The four contact patches seen through the car from above: size is load, colour is temperature across the tread, the shape bulges with pressure, streaks are sliding rubber. */
export function drawPatches(g: CanvasRenderingContext2D, u: number, car: CarState, info: CarInfo, p: Palette, st: PatchView, brief = false): void {
  g.lineCap = 'butt'; g.lineJoin = 'miter'; g.textBaseline = 'alphabetic';
  drawBody(g, car, p);
  for (let i = 0; i < 4; i++) {
    const w = car.wheels[i], front = i < 2, left = (i & 1) === 0, o = left ? -1 : 1, cx = CX[i], cy = CY[i], tw = 72 * (front ? info.widthF : info.widthR) / Math.max(info.widthF, info.widthR), hw = tw / 2;
    const opt = front ? info.optF : info.optR, win = front ? info.winF : info.winR, slip = st.slip[i], kind = st.kind[i], L = st.len[i];
    g.save(); g.translate(cx, cy); if (front) g.rotate(clamp(w.steer, -0.5, 0.5));
    g.fillStyle = '#1b1e21'; g.fillRect(-hw, -TH / 2, tw, TH); g.strokeStyle = '#3a3f44'; g.lineWidth = 1; g.strokeRect(-hw + 0.5, -TH / 2 + 0.5, tw - 1, TH - 1);
    const dx = st.dx[i], dy = -st.dy[i];
    if (L > 1) {
      const over = clamp((w.pressure - info.optP) / info.optP, -0.16, 0.16), mid = L * (1 + over * 1.7) / 2, edge = L * (1 - over * 1.4) / 2 * 0.9;
      // Rubber left behind: streaks run away from the direction the patch slides in
      if (slip > 0.85 && w.slideSpeed > 0.3) {
        const sx = Math.sin(w.slipAngle), sy = -w.slipRatio, m = Math.hypot(sx, sy) || 1, ux = -sx / m, uy = sy / m, len = 14 + 44 * clamp01((slip - 0.85) / 1.2);
        g.strokeStyle = p.ink; g.lineWidth = 2; g.globalAlpha = 0.25 + 0.5 * clamp01((slip - 0.85) / 0.8); g.beginPath();
        for (let k = -3; k <= 3; k++) { const a = Math.abs(ux) > Math.abs(uy), ox = dx + (a ? Math.sign(ux) * hw : (k * hw) / 3.6), oy = dy + (a ? (k * L) / 7.5 : Math.sign(uy) * (mid - 3)), q = len * (k & 1 ? 0.7 : 1); g.moveTo(ox, oy); g.lineTo(ox + ux * q, oy + uy * q); }
        g.stroke(); g.globalAlpha = 1;
      }
      // Three zones, inner side of the car first
      const z = tw / 3;
      for (let k = 0; k < 3; k++) {
        const t = k === 1 ? w.tempMid : (k === 0) === left ? w.tempOut : w.tempIn, x0 = -hw + k * z + (k ? 1 : 2), x1 = -hw + (k + 1) * z - (k < 2 ? 1 : 2), h0 = bulge(x0 / hw, mid, edge), h1 = bulge(x1 / hw, mid, edge), hm = bulge((x0 + x1) / 2 / hw, mid, edge);
        g.fillStyle = tempColour(p, t, opt, win); g.beginPath(); g.moveTo(dx + x0, dy - h0); g.lineTo(dx + (x0 + x1) / 2, dy - hm); g.lineTo(dx + x1, dy - h1); g.lineTo(dx + x1, dy + h1); g.lineTo(dx + (x0 + x1) / 2, dy + hm); g.lineTo(dx + x0, dy + h0); g.fill();
      }
      // Tread cuts move with the wheel: a locked wheel stands still, a spinning one races
      const cut = Math.min(mid, edge) - 2; g.fillStyle = 'rgba(8,9,10,.34)';
      for (let y = -56 + st.roll[i]; y < 56; y += 14) if (Math.abs(y) < cut) g.fillRect(dx - hw + 2, dy + y, tw - 4, 1.6);
      if (slip > 0.55) { g.strokeStyle = p.ink; g.globalAlpha = clamp01((slip - 0.55) / 0.45); g.lineWidth = slip > 1 ? 3 : 2; g.beginPath(); g.moveTo(dx - hw, dy - edge); g.quadraticCurveTo(dx, dy - 2 * mid + edge, dx + hw, dy - edge); g.lineTo(dx + hw, dy + edge); g.quadraticCurveTo(dx, dy + 2 * mid - edge, dx - hw, dy + edge); g.closePath(); g.stroke(); g.globalAlpha = 1; }
    }
    g.restore();
    // Wear: what is left of the tread, on the outer side
    const left01 = clamp01(1 - w.wear), wx = cx + o * (hw + 15), wcol = w.wear > 0.8 ? p.bad : w.wear > 0.55 ? p.warn : p.dim;
    g.fillStyle = '#2a2e32'; g.fillRect(wx - 3, cy - TH / 2, 6, TH); g.fillStyle = wcol; g.fillRect(wx - 3, cy + TH / 2 - TH * left01, 6, TH * left01);
    // Brake disc, on the inner side
    const bx = cx - o * (hw + 11); g.fillStyle = tempColour(p, w.brakeTemp, info.optBrake, BRAKE_WINDOW); g.fillRect(bx - 4, cy - 25, 8, 50);
    // Numbers
    const avg = (w.tempIn + w.tempMid + w.tempOut) / 3; g.fillStyle = p.ink; g.font = font(25, u, 650); g.textAlign = 'center'; g.fillText(intText(avg), cx - 4, cy - TH / 2 - 7);
    const m = g.font; g.font = font(15, u, 500); g.fillStyle = p.dim; const half = avg >= 100 ? 20 : 14; g.textAlign = 'left'; g.fillText('°C', cx - 4 + half * Math.max(1, 13 / u / 25) + 1, cy - TH / 2 - 7); void m;
    if (!brief) {
      g.fillStyle = p.dim; g.textAlign = left ? 'left' : 'right'; g.font = font(16, u, 550); g.fillText(intText(w.brakeTemp), bx - o * 9, cy + 5);
      const by = cy + TH / 2 + 18; g.textAlign = left ? 'right' : 'left'; g.fillText(KPA[clamp(Math.round(w.pressure), 0, 599)], cx - o * (hw + 38), by);
      g.fillStyle = w.wear > 0.55 ? wcol : p.dim; g.textAlign = left ? 'left' : 'right'; g.fillText(PCT[Math.round(left01 * 100)], cx + o * (hw + 18), by);
    }
    if (kind !== 0) { const t = kind === 1 ? 'Lock' : 'Spin'; g.fillStyle = p.ink; g.fillRect(cx - 27, cy - 13, 54, 26); g.fillStyle = p.ground; g.font = font(20, u, 750); g.textAlign = 'center'; g.fillText(t, cx, cy + 7); }
  }
}
const KPA = Array.from({ length: 600 }, (_, i) => i + ' kPa');
const PCT = Array.from({ length: 101 }, (_, i) => i + '%');
const bulge = (x: number, mid: number, edge: number) => edge + (mid - edge) * (1 - x * x);
const dmg = (d: number, p: Palette) => (d > 0.45 ? p.bad : d > 0.06 ? p.warn : '#5a6066');
/** Car outline in four pieces, each coloured by its damage. */
function drawBody(g: CanvasRenderingContext2D, car: CarState, p: Palette): void {
  const x = PATCH_W / 2, y0 = 42, y1 = 316, w = 30, d = car.damage; g.lineWidth = 2;
  const seg = (v: number) => { g.strokeStyle = dmg(v, p); g.lineWidth = v > 0.06 ? 5 : 2; g.beginPath(); };
  seg(Math.max(d.front, d.aero * 0.8)); g.moveTo(x - w, y0 + 52); g.lineTo(x - w + 4, y0 + 14); g.lineTo(x - w + 14, y0); g.lineTo(x + w - 14, y0); g.lineTo(x + w - 4, y0 + 14); g.lineTo(x + w, y0 + 52); g.stroke();
  seg(d.left); g.moveTo(x - w, y0 + 58); g.lineTo(x - w, y1 - 56); g.stroke(); seg(d.right); g.moveTo(x + w, y0 + 58); g.lineTo(x + w, y1 - 56); g.stroke();
  seg(d.rear); g.moveTo(x - w, y1 - 50); g.lineTo(x - w + 2, y1 - 6); g.lineTo(x - w + 8, y1); g.lineTo(x + w - 8, y1); g.lineTo(x + w - 2, y1 - 6); g.lineTo(x + w, y1 - 50); g.stroke();
  g.strokeStyle = '#33383d'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 21, y0 + 104); g.lineTo(x - 17, y0 + 82); g.lineTo(x + 17, y0 + 82); g.lineTo(x + 21, y0 + 104); g.closePath(); g.moveTo(x - 20, y1 - 74); g.lineTo(x - 16, y1 - 58); g.lineTo(x + 16, y1 - 58); g.lineTo(x + 20, y1 - 74); g.closePath(); g.stroke();
}

export const SHIFT_N = 14;
/** How many of the shift lights are lit, 0..SHIFT_N. The last one lights at the shift point, just under the limiter. */
export const shiftLit = (rpm: number, limiter: number): number => { const a = limiter * 0.68, b = limiter * 0.965; return Math.round(clamp01((rpm - a) / (b - a)) * SHIFT_N); };
export function drawShift(g: CanvasRenderingContext2D, x: number, y: number, w: number, hgt: number, lit: number, flash: boolean, p: Palette): void {
  const gap = 4, sw = (w - gap * (SHIFT_N - 1)) / SHIFT_N;
  for (let i = 0; i < SHIFT_N; i++) { g.fillStyle = flash ? p.bad : i < lit ? (i < 8 ? p.ink : i < 12 ? p.warn : p.bad) : '#24282c'; g.fillRect(x + i * (sw + gap), y, sw, hgt); }
}
/** Pedal and steering history: rings of samples, drawn as lines. */
export class Traces {
  readonly n = 150; readonly thr = new Float32Array(150); readonly brk = new Float32Array(150); readonly st = new Float32Array(150); private at = 0;
  push(t: number, b: number, s: number): void { this.thr[this.at] = t; this.brk[this.at] = b; this.st[this.at] = s; this.at = (this.at + 1) % this.n; }
  draw(g: CanvasRenderingContext2D, x: number, y: number, w: number, hgt: number, p: Palette): void {
    g.strokeStyle = '#2b2f33'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y + 0.5); g.lineTo(x + w, y + 0.5); g.moveTo(x, y + hgt / 2); g.lineTo(x + w, y + hgt / 2); g.moveTo(x, y + hgt - 0.5); g.lineTo(x + w, y + hgt - 0.5); g.stroke(); g.lineJoin = 'round';
    this.line(g, this.st, x, y, w, hgt, 0.5, -0.5, p.dim, 1.5); this.line(g, this.thr, x, y, w, hgt, 1, 1, p.throttle, 2.5); this.line(g, this.brk, x, y, w, hgt, 1, 1, p.brake, 2.5);
  }
  private line(g: CanvasRenderingContext2D, a: Float32Array, x: number, y: number, w: number, hgt: number, base: number, amp: number, col: string, lw: number): void {
    g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); const n = this.n, h2 = hgt - 3;
    for (let i = 0; i < n; i++) { const v = a[(this.at + i) % n], px = x + (w * i) / (n - 1), py = y + 1.5 + h2 * (base - v * amp); if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.stroke();
  }
}
/** Pedal bars, bottom-up. Order: clutch, brake, throttle, as in the car. */
export function drawPedals(g: CanvasRenderingContext2D, x: number, y: number, hgt: number, car: CarState, p: Palette): void {
  for (let i = 0; i < 3; i++) { const v = clamp01(i === 0 ? car.clutch : i === 1 ? car.brake : car.throttle), bx = x + i * 17; g.fillStyle = '#24282c'; g.fillRect(bx, y, 12, hgt); g.fillStyle = i === 0 ? p.dim : i === 1 ? p.brake : p.throttle; g.fillRect(bx, y + hgt * (1 - v), 12, hgt * v); }
}
/** Steering: a marker on a rail. Full rail is full lock. */
export function drawSteer(g: CanvasRenderingContext2D, x: number, y: number, w: number, steer: number, p: Palette): void {
  g.fillStyle = '#24282c'; g.fillRect(x, y, w, 6); const c = x + w / 2, e = c + clamp(steer, -1, 1) * (w / 2 - 3); g.fillStyle = p.dim; g.fillRect(Math.min(c, e), y, Math.abs(e - c), 6); g.fillStyle = p.ink; g.fillRect(e - 2.5, y - 3, 5, 12);
}
