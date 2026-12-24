// A small voxel-space renderer: march each screen column away from the camera
// and keep the terrain that rises above everything nearer.
import { clamp } from './noise.js';

// Marker written where the lake or sea shows; paintWater() fills it in.
export const WATER = 0;

export function project(cam, X, Y, Z) {
  return [cam.cx + (X / Z) * cam.f, cam.hy - ((Y - cam.y) / Z) * cam.f];
}

// height(X, Z) -> metres. paint(x, y, X, Y, Z, nx, up, nz) -> slot id or -1.
export function renderTerrain(pic, cam, height, paint, { near = 14, far = 6000, step = 1.011, water = 0 } = {}) {
  const { w, h } = pic;
  const top = new Int16Array(w).fill(h);
  for (let x = 0; x < w; x++) {
    const rx = (x + 0.5 - cam.cx) / cam.f;
    let yb = h, z = near, pY = 0, pz = 0, first = true;
    while (z < far && yb > 0) {
      const X = cam.x + rx * z;
      let Y = height(X, z);
      if (Y > water) {
        const sy = cam.hy - ((Y - cam.y) / z) * cam.f;
        if (sy < yb) {
          const y0 = Math.max(0, Math.ceil(sy));
          for (let y = y0; y < yb && y < h; y++) {
            // Where on the segment between the last sample and this one are we?
            let t = 1;
            if (!first && yb - sy > 1) t = clamp((yb - y) / (yb - sy));
            const Z = first ? z : pz + (z - pz) * t, XX = cam.x + rx * Z;
            const e = Math.max(0.6, Z * 0.0035);
            const hx = height(XX + e, Z) - height(XX - e, Z), hz = height(XX, Z + e) - height(XX, Z - e);
            const nx = -hx / (2 * e), nz = -hz / (2 * e), l = 1 / Math.sqrt(nx * nx + nz * nz + 1);
            const YY = cam.y + ((cam.hy - y) / cam.f) * Z;
            const id = paint(x, y, XX, YY, Z, nx * l, l, nz * l);
            if (id >= 0) { pic.px[y * w + x] = id; pic.z[y * w + x] = Z; }
          }
          yb = Math.min(yb, y0);
        }
        pY = Y; first = false;
      } else {
        // Water: the surface is flat, so its screen row depends only on distance.
        const y0 = Math.max(0, Math.ceil(cam.hy - ((water - cam.y) / z) * cam.f));
        for (let y = y0; y < yb && y < h; y++) { pic.px[y * w + x] = WATER; pic.z[y * w + x] = z; }
        yb = Math.min(yb, y0); first = true;
      }
      pz = z; z *= step;
    }
    top[x] = yb;
  }
  return top;
}
