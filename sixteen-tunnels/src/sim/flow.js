// JavaScript side of the solver: owns one WebAssembly tunnel and places shapes in it.
const CX = [0, 1, 0, -1, 0, 1, -1, -1, 1];
const CY = [0, 0, 1, 0, -1, 1, 1, -1, -1];
const W = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36];

export class Flow {
  /**
   * @param module  compiled flow.wasm
   * @param w,h     cells, w a multiple of 4
   * @param options speed, viscosity, smagorinsky; floor and ceiling belt speeds as a
   *                fraction of the wind; profile(y) shapes the inflow;
   *                soak damps sound at both ends (uniform wind only)
   */
  constructor(module, w, h, { speed = 0.08, viscosity = 0.01, smagorinsky = 0.1, floor = 1, ceiling = 1, profile = () => 1, soak = 0 } = {}) {
    this.wasm = new WebAssembly.Instance(module, {}).exports;
    Object.assign(this, { w, h, n: w * h, speed, viscosity });
    this.wasm.init(w, h);
    this.wasm.setup(viscosity, smagorinsky, floor * speed, ceiling * speed, soak, speed);
    const m = (this.memory = this.wasm.memory.buffer);
    this.ux = new Float32Array(m, this.wasm.ptrUx(), this.n);
    this.uy = new Float32Array(m, this.wasm.ptrUy(), this.n);
    this.inflow = new Float32Array(m, this.wasm.ptrInflow(), h);
    for (let y = 0; y < h; y++) this.inflow[y] = speed * profile(y);
    this.linkInts = new Int32Array(m, this.wasm.ptrLinks(), this.wasm.maxLinks() * 4);
    this.linkFloats = new Float32Array(m, this.wasm.ptrLinks(), this.wasm.maxLinks() * 4);
    this.solid = new Uint8Array(this.n);
    this.reset();
  }

  /** Set everything moving at the inflow speed. */
  reset() {
    const { w, h, n, solid } = this;
    for (let i = 0; i < 9; i++) {
      const f = new Float32Array(this.memory, this.wasm.ptrF(i), n);
      for (let y = 0; y < h; y++) {
        const u = this.inflow[y];
        for (let x = 0; x < w; x++) {
          const v = solid[x + y * w] ? 0 : u, cu = 3 * CX[i] * v;
          f[x + y * w] = W[i] * (cu + 0.5 * cu * cu - 1.5 * v * v);
        }
      }
    }
  }

  /**
   * Swap the obstacle without restarting the air.
   * @param inside (x, y) => boolean, in cells, cell centres at half integers
   */
  setShape(inside) {
    const { w, h, n, solid, wasm, linkInts, linkFloats } = this;
    const before = solid.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) solid[x + y * w] = inside(x + 0.5, y + 0.5) ? 1 : 0;
    for (let i = 0; i < 9; i++) {
      const f = new Float32Array(this.memory, wasm.ptrF(i), n);
      for (let k = 0; k < n; k++) if (solid[k] || before[k]) f[k] = 0; // still air
    }
    let count = 0;
    const max = wasm.maxLinks();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const k = x + y * w;
      if (solid[k]) continue;
      for (let i = 1; i < 9; i++) {
        const cx = CX[i], cy = CY[i];
        if (!solid[k + cx + cy * w] || count >= max) continue;
        // how far along the link the wall is, to a sixty-fourth of a cell
        let lo = 0, hi = 1;
        for (let s = 0; s < 6; s++) {
          const m = (lo + hi) / 2;
          if (inside(x + 0.5 + cx * m, y + 0.5 + cy * m)) hi = m; else lo = m;
        }
        let q = (lo + hi) / 2;
        const bx = x - cx, by = y - cy;
        if (q < 0.5 && (bx < 0 || by < 0 || bx >= w || by >= h || solid[bx + by * w])) q = 0.5;
        linkInts[count * 4] = k;
        linkInts[count * 4 + 1] = i;
        linkFloats[count * 4 + 2] = Math.max(0.02, q);
        count++;
      }
    }
    wasm.setLinks(count);
    this.links = count;
  }

  /** Run and return the mean force on the obstacle, in lattice units. */
  run(steps) {
    const { wasm } = this;
    wasm.clearForce();
    wasm.run(steps);
    return { x: wasm.forceX() / steps, y: wasm.forceY() / steps };
  }
}
