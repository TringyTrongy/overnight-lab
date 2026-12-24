// One wind tunnel with a car in it, in the units the rest of the app uses.
import { Flow } from './flow.js';
import { shape, LENGTH } from './car.js';

export const TUNNEL = { w: 208, h: 96, scale: 15, nose: 46 }; // cells, cells per metre, cells ahead of the nose
const SPEED = 0.1;
export const REYNOLDS = 5000; // on car length
const REF_HEIGHT = 1.5; // metres, the brick

export class Tunnel {
  constructor(module) {
    this.flow = new Flow(module, TUNNEL.w, TUNNEL.h, {
      speed: SPEED, viscosity: (SPEED * LENGTH * TUNNEL.scale) / REYNOLDS, smagorinsky: 0.14, soak: 0.12,
    });
  }

  load(genes) {
    const body = (this.body = shape(genes));
    const { scale, nose } = TUNNEL;
    this.flow.setShape((cx, cy) => {
      const x = (cx - nose) / scale;
      if (x < 0 || x > LENGTH) return false;
      const y = cy / scale;
      return y > body.floor(x) && y < body.roof(x);
    });
  }

  /** Drag and lift coefficients averaged over some steps, on a 1.5 m frontal height. */
  run(steps) {
    const f = this.flow.run(steps);
    const q = 0.5 * SPEED * SPEED * REF_HEIGHT * TUNNEL.scale;
    return { drag: f.x / q, lift: f.y / q };
  }
}
