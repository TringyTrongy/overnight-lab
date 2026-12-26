// The essentials on one small canvas, for a panel that floats in the cockpit in VR. Big shapes, little text: headsets blur small type.
import type { LiveView } from '../../app/api';
import { clamp, clamp01 } from '../../core/math';
import { infoFor } from './cars';
import type { CarInfo } from './carinfo';
import { font, intText } from './dom';
import { KMH, MPH, fmtClock, fmtDelta, fmtFuelLaps, fmtGear } from './format';
import { PATCH_H, PATCH_W, PatchView, drawPatches, drawShift, shiftLit } from './paint';
import { paletteFor } from './scale';
import { deltaBar } from './timing';
import { rowOf } from './ctx';
export const VR_W = 1000, VR_H = 420;
interface VrState { patches: PatchView; t: number; key: number[]; txt: string[]; info: CarInfo | null; id: string; cmp: string }
const states = new WeakMap<CanvasRenderingContext2D, VrState>();
export interface VrOptions { units?: 'kmh' | 'mph'; colourSafe?: boolean }
/** Draws the whole panel, scaled to fit `ctx.canvas` (best at 1000 x 420 or a multiple). Call it at 20 to 30 Hz, then flag the texture for upload. */
export function drawVrHud(ctx: CanvasRenderingContext2D, v: LiveView, o: VrOptions = {}): void {
  let st = states.get(ctx); if (!st) states.set(ctx, (st = { patches: new PatchView(), t: v.time, key: [], txt: [], info: null, id: '', cmp: '' })); const dt = clamp(v.time - st.t, 0, 0.2); st.t = v.time;
  const W = ctx.canvas.width, H = ctx.canvas.height, k = Math.min(W / VR_W, H / VR_H), p = paletteFor(!!o.colourSafe), car = v.car, g = ctx, me = rowOf(v.standings, v.player), id = v.config.entries[v.player]?.carId ?? '', cmp = me?.compound ?? ''; if (!st.info || st.id !== id || st.cmp !== cmp) { st.info = infoFor(id, cmp); st.id = id; st.cmp = cmp; } const info = st.info, S = st;
  const text = (i: number, key: number, f: (n: number) => string) => { if (S.key[i] !== key) { S.key[i] = key; S.txt[i] = f(key); } return S.txt[i]; };
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.setTransform(k, 0, 0, k, (W - VR_W * k) / 2, (H - VR_H * k) / 2); g.fillStyle = 'rgba(15,17,19,.88)'; g.fillRect(0, 0, VR_W, VR_H); g.textBaseline = 'alphabetic';
  const flag = v.wrongWay ? 'Wrong way' : v.flag === 'yellow' ? 'Yellow flag' : v.flag === 'blue' ? 'Blue flag' : v.speedLimit != null ? (car.speed > v.speedLimit + 0.4 ? 'Too fast for the pit lane' : 'Pit lane') : '';
  drawShift(g, 24, 20, 952, 24, shiftLit(car.rpm, info.limiter), car.limiter, p);
  // Left: gear and speed
  g.fillStyle = p.ground; g.fillRect(24, 64, 150, 190); g.fillStyle = '#2a2e32'; g.fillRect(24, 74, 150, 3); g.fillRect(24, 241, 150, 3); g.fillStyle = p.ink; g.textAlign = 'center'; g.font = font(190, 1, 700); g.fillText(text(0, car.gear, fmtGear), 99, 226);
  g.textAlign = 'left'; g.font = font(130, 1, 650); g.fillText(intText(Math.abs(car.speed * (o.units === 'mph' ? MPH : KMH))), 196, 168); g.font = font(34, 1, 500); g.fillStyle = p.dim; g.fillText(o.units === 'mph' ? 'mph' : 'km/h', 198, 212);
  if (me) { g.font = font(60, 1, 650); g.fillStyle = p.ink; g.fillText(text(1, me.position, n => 'P' + n), 330, 224); }
  // Delta and lap time
  const y = 280; g.fillStyle = '#24282c'; g.fillRect(24, y, 440, 22); if (v.delta != null) { const f = deltaBar(v.delta) * 220; g.fillStyle = v.delta < 0 ? p.faster : p.slower; g.fillRect(Math.min(244, 244 + f), y, Math.abs(f), 22); } g.fillStyle = p.ink; g.fillRect(242, y - 5, 4, 32);
  g.font = font(62, 1, 650); g.fillStyle = v.lapValid ? p.ink : p.dim; g.fillText(text(2, Math.floor(Math.max(0, v.lapTime) * 10), fmtClock), 24, 372); if (v.delta != null) { g.textAlign = 'right'; g.fillStyle = v.delta < 0 ? p.faster : p.slower; g.fillText(text(3, Math.round(v.delta * 100), n => fmtDelta(n / 100)), 464, 372); }
  g.textAlign = 'left'; g.font = font(28, 1, 500); g.fillStyle = p.dim; g.fillText(text(4, v.lap * 1000 + (v.lapsTotal ?? 0), n => 'Lap ' + Math.floor(n / 1000) + (n % 1000 ? ' of ' + (n % 1000) : '')), 24, 406); if (v.fuelLaps != null) { g.textAlign = 'right'; g.fillStyle = v.fuelLaps < 2 ? p.warn : p.dim; g.fillText(text(5, Math.floor(v.fuelLaps * 10), n => 'Fuel ' + fmtFuelLaps(n) + ' laps'), 464, 406); }
  // Right: the four patches
  g.save(); g.translate(520, 62); g.scale(1.04, 1.04); st.patches.update(car, info, dt); drawPatches(g, 1.04, car, info, p, st.patches, true); g.restore(); void PATCH_W; void PATCH_H; void clamp01;
  if (flag) { const blue = v.flag === 'blue' && !v.wrongWay, bad = v.wrongWay || flag.startsWith('Too'); g.fillStyle = bad ? p.bad : blue ? p.cold : flag === 'Pit lane' ? p.ink : p.warn; g.fillRect(24, 64, 952, 66); g.fillStyle = p.ground; g.textAlign = 'center'; g.font = font(50, 1, 700); g.fillText(flag, 500, 115); }
}
