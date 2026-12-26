import * as THREE from 'three';

/**
 * A ring buffer of instances. Particles are written once at birth and moved by the vertex shader from closed-form motion,
 * so the CPU only uploads what is new. Writing past the end overwrites the oldest.
 */
export class Ring {
  readonly data: Float32Array;
  readonly buffer: THREE.InstancedInterleavedBuffer;
  readonly geometry = new THREE.InstancedBufferGeometry();
  /** Slots in use: quality lowers it below `capacity`. */
  limit: number;
  /** Next slot to write. */
  head = 0;
  /** Session time when the last living instance dies; nothing is drawn after it. */
  lastDeath = -Infinity;
  /** Total ever written, for tests and the budget. */
  written = 0;
  private high = 0;                                   // slots ever written since the last clear
  private dirtyA = 0; private dirtyN = 0;             // contiguous dirty run (may wrap), in slots
  private readonly r0 = { start: 0, count: 0 }; private readonly r1 = { start: 0, count: 0 };
  readonly capacity: number; readonly stride: number;

  constructor(capacity: number, names: string[], base: THREE.BufferGeometry) {
    this.capacity = this.limit = capacity; this.stride = names.length * 4;
    this.data = new Float32Array(capacity * this.stride);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, this.stride, 1).setUsage(THREE.DynamicDrawUsage);
    for (const k of Object.keys(base.attributes)) this.geometry.setAttribute(k, base.attributes[k]);
    if (base.index) this.geometry.setIndex(base.index);
    names.forEach((n, i) => this.geometry.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    this.geometry.instanceCount = 0;
  }
  /** Reserves the next slot and returns its offset in `data`. */
  alloc(death: number): number {
    const i = this.head; this.head = i + 1 >= this.limit ? 0 : i + 1; this.written++;
    if (i + 1 > this.high) this.high = i + 1;
    if (death > this.lastDeath) this.lastDeath = death;
    this.touch(i); return i * this.stride;
  }
  /** Marks a slot for upload. Slots normally arrive in order; anything else widens to a full upload. */
  touch(i: number): void {
    if (this.dirtyN === 0) { this.dirtyA = i; this.dirtyN = 1; return; }
    let rel = i - this.dirtyA; if (rel < 0) rel += this.limit;
    if (rel < this.dirtyN) return;
    this.dirtyN = Math.min(this.limit, rel + 1);
  }
  /** Publishes the frame's changes. Returns true when there is something to draw. */
  flush(now: number): boolean {
    this.geometry.instanceCount = this.high;
    if (this.dirtyN > 0) {
      const b = this.buffer, st = this.stride, ur = b.updateRanges, a = this.dirtyA, n = this.dirtyN;
      // Ranges still queued mean the buffer was not drawn since: send everything once instead of piling up
      if (ur.length > 0 || n >= this.limit) { ur.length = 0; this.r0.start = 0; this.r0.count = this.limit * st; ur.push(this.r0); }
      else {
        const first = Math.min(n, this.limit - a); this.r0.start = a * st; this.r0.count = first * st; ur.push(this.r0);
        if (first < n) { this.r1.start = 0; this.r1.count = (n - first) * st; ur.push(this.r1); }
      }
      b.needsUpdate = true; this.dirtyN = 0;
    }
    return this.high > 0 && now < this.lastDeath;
  }
  clear(): void { this.head = this.high = 0; this.lastDeath = -Infinity; this.dirtyN = 0; this.geometry.instanceCount = 0; }
  setLimit(n: number): void { n = Math.max(1, Math.min(this.capacity, Math.floor(n))); if (n !== this.limit) { this.limit = n; this.clear(); } }
  /** Living instances at `now`, given where birth and life are stored. Slow: tests and debugging only. */
  countAlive(now: number, birthAt = 3, lifeAt = 7): number { let c = 0; for (let i = 0; i < this.high; i++) { const o = i * this.stride, t = now - this.data[o + birthAt]; if (t >= 0 && t < this.data[o + lifeAt]) c++; } return c; }
  dispose(): void { this.geometry.dispose(); }
}

/** Unit quad, corners at -1..1. */
export function quad(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g;
}
