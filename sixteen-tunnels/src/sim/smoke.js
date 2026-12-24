// What you see: threads of smoke carried by the computed wind, over a picture
// of how fast the air is moving.
import { TUNNEL } from './tunnel.js';

/** The part of the tunnel on show, in cells, and smoke pixels per cell. */
export const VIEW = { x: 14, y: 0, w: 160, h: 90, fine: 2 };
const THREADS = 15;
const EVERY = 3; // steps between puffs

export class Smoke {
  constructor(flow, seed) {
    this.flow = flow;
    this.max = 16000;
    this.x = new Float32Array(this.max);
    this.y = new Float32Array(this.max);
    this.on = new Uint8Array(this.max);
    this.next = 0;
    this.seed = seed * 7919 + 1;
    this.owed = 0;
    this.tail = [];
    this.light = new Float32Array(VIEW.w * VIEW.h * VIEW.fine * VIEW.fine);
  }

  rand() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0; return (this.seed >>> 0) / 4294967296; }

  move(steps) {
    const { flow, x, y, on, max } = this;
    const { w, h, ux, uy } = flow;
    for (let p = 0; p < max; p++) {
      if (!on[p]) continue;
      const fx = x[p] - 0.5, fy = y[p] - 0.5;
      const i = Math.floor(fx), j = Math.max(0, Math.min(h - 2, Math.floor(fy)));
      if (i < 0 || i >= w - 2) { on[p] = 0; continue; }
      const a = fx - i, b = fy - j, k = i + j * w;
      const w00 = (1 - a) * (1 - b), w10 = a * (1 - b), w01 = (1 - a) * b, w11 = a * b;
      const u = ux[k] * w00 + ux[k + 1] * w10 + ux[k + w] * w01 + ux[k + w + 1] * w11;
      const v = uy[k] * w00 + uy[k + 1] * w10 + uy[k + w] * w01 + uy[k + w + 1] * w11;
      x[p] += u * steps + (this.rand() - 0.5) * 0.09;
      y[p] += v * steps + (this.rand() - 0.5) * 0.09;
      if (x[p] > VIEW.x + VIEW.w + 2 || y[p] < 0.2 || flow.solid[Math.floor(x[p]) + Math.floor(y[p]) * w]) on[p] = 0;
    }
    this.owed += steps;
    while (this.owed >= EVERY) {
      this.owed -= EVERY;
      for (let t = 0; t < THREADS; t++) {
        const p = this.next;
        this.next = (p + 1) % max;
        x[p] = VIEW.x + this.owed * flow.speed;
        y[p] = 2.6 + t * 4.4;
        on[p] = 1;
      }
      // two more threads let go at the tail, to show how the wake rolls up
      for (const [tx, ty] of this.tail) {
        const p = this.next;
        this.next = (p + 1) % max;
        x[p] = tx + 0.6; y[p] = ty + (this.rand() - 0.5) * 0.5;
        on[p] = 1;
      }
    }
  }

  /** Soft white dots, brighter where they pile up. */
  paint(out) {
    const { x, y, on, max, light } = this;
    const F = VIEW.fine, W = VIEW.w * F, H = VIEW.h * F;
    light.fill(0);
    for (let p = 0; p < max; p++) {
      if (!on[p]) continue;
      const px = (x[p] - VIEW.x) * F - 0.5, py = H - 1 - ((y[p] - VIEW.y) * F - 0.5);
      const i = Math.floor(px), j = Math.floor(py);
      if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) continue;
      const a = px - i, b = py - j, k = i + j * W;
      light[k] += (1 - a) * (1 - b); light[k + 1] += a * (1 - b);
      light[k + W] += (1 - a) * b; light[k + W + 1] += a * b;
    }
    for (let k = 0, q = 0; k < light.length; k++, q += 4) {
      const v = light[k];
      if (v <= 0) continue;
      out[q] = 244; out[q + 1] = 250; out[q + 2] = 248;
      out[q + 3] = 255 * (1 - Math.exp(-v * 0.5));
    }
  }
}

const SLOW = [9, 38, 47], MID = [23, 78, 90], FAST = [64, 140, 146];

/** Dark where the air is slow, lighter where it is squeezed and fast. */
export function paintField(flow, out) {
  const { ux, uy, w, speed } = flow;
  for (let r = 0, q = 0; r < VIEW.h; r++) {
    const row = (VIEW.y + VIEW.h - 1 - r) * w + VIEW.x;
    for (let c = 0; c < VIEW.w; c++, q += 4) {
      const k = row + c;
      const s = Math.sqrt(ux[k] * ux[k] + uy[k] * uy[k]) / speed;
      const [a, b, t] = s < 1 ? [SLOW, MID, s] : [MID, FAST, Math.min(1, (s - 1) / 0.9)];
      out[q] = a[0] + (b[0] - a[0]) * t;
      out[q + 1] = a[1] + (b[1] - a[1]) * t;
      out[q + 2] = a[2] + (b[2] - a[2]) * t;
      out[q + 3] = 255;
    }
  }
}
