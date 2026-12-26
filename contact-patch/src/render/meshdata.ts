import * as THREE from 'three';

/** Growable vertex store: position, normal and any number of extra attributes. Plain arrays, so tests can read them. */
export class MeshData {
  pos: number[] = []; nor: number[] = []; idx: number[] = []; readonly extra: Record<string, { size: number; data: number[] }> = {};
  constructor(extra: Record<string, number>) { for (const k in extra) this.extra[k] = { size: extra[k], data: [] }; }
  /** Adds another store of the same layout. */
  append(o: MeshData): void { const b = this.count; for (const v of o.pos) this.pos.push(v); for (const v of o.nor) this.nor.push(v); for (const k in this.extra) for (const v of o.extra[k].data) this.extra[k].data.push(v); for (const i of o.idx) this.idx.push(i + b); }
  get count() { return this.pos.length / 3; }
  geometry(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    for (const k in this.extra) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(this.extra[k].data), this.extra[k].size));
    g.setIndex(new THREE.BufferAttribute(this.count > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
