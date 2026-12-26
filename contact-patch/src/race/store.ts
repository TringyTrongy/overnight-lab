// Saved data: laps, telemetry, ghosts, own circuits and the career, in IndexedDB. When the browser refuses (private window, no space,
// blocked), everything keeps working from memory for this visit and `persistent` says so. Nothing read back is trusted.
import type { Environment, LapRecord, LapTelemetry, TrackDef } from '../core/types';
import { decodeGhost, encodeGhost, type Ghost } from './ghost';
import { packTelemetry, unpackTelemetry } from './telemetry';

// ─── backends
export type StoreName = 'laps' | 'telemetry' | 'ghosts' | 'tracks' | 'misc';
export const STORES: readonly StoreName[] = ['laps', 'telemetry', 'ghosts', 'tracks', 'misc'];
export type WriteOp = { store: StoreName; key: string; value?: unknown; remove?: true };
/** The little that is needed of a database. All writes of one call succeed or fail together. */
export interface Backend { readonly persistent: boolean; all(s: StoreName): Promise<unknown[]>; keys(s: StoreName): Promise<string[]>; get(s: StoreName, key: string): Promise<unknown>; write(ops: WriteOp[]): Promise<void>; close(): void }

export class MemoryBackend implements Backend {
  readonly persistent = false; private m = new Map<StoreName, Map<string, unknown>>(STORES.map(s => [s, new Map()]));
  async all(s: StoreName) { return [...this.m.get(s)!.values()].map(v => structuredClone(v)); }
  async keys(s: StoreName) { return [...this.m.get(s)!.keys()]; }
  async get(s: StoreName, k: string) { return structuredClone(this.m.get(s)!.get(k)); }
  async write(ops: WriteOp[]) { for (const o of ops) if (o.remove) this.m.get(o.store)!.delete(o.key); else this.m.get(o.store)!.set(o.key, structuredClone(o.value)); }
  close() {}
}
const wait = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error ?? new Error('Database error')); });
export class IdbBackend implements Backend {
  readonly persistent = true; private db: IDBDatabase; private constructor(db: IDBDatabase) { this.db = db; db.onversionchange = () => db.close(); }
  static open(name: string, factory: IDBFactory, timeoutMs = 4000): Promise<IdbBackend> {
    return new Promise((ok, no) => {
      let done = false; const timer = setTimeout(() => { done = true; no(new Error('The database did not open in time')); }, timeoutMs), r = factory.open(name, 1);
      r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => { clearTimeout(timer); if (done) r.result.close(); else if (STORES.some(s => !r.result.objectStoreNames.contains(s))) { r.result.close(); no(new Error('The database has an unknown shape')); } else ok(new IdbBackend(r.result)); }; r.onerror = () => { clearTimeout(timer); if (!done) no(r.error ?? new Error('Database error')); };
    });
  }
  private s(s: StoreName) { return this.db.transaction(s, 'readonly').objectStore(s); }
  all(s: StoreName) { return wait(this.s(s).getAll()); }
  async keys(s: StoreName) { return (await wait(this.s(s).getAllKeys())).map(String); }
  get(s: StoreName, k: string) { return wait(this.s(s).get(k)); }
  write(ops: WriteOp[]): Promise<void> {
    if (!ops.length) return Promise.resolve();
    return new Promise((ok, no) => { const t = this.db.transaction([...new Set(ops.map(o => o.store))], 'readwrite'); t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error ?? new Error('The data could not be saved')); try { for (const o of ops) if (o.remove) t.objectStore(o.store).delete(o.key); else t.objectStore(o.store).put(o.value, o.key); } catch (e) { try { t.abort(); } catch { /* already over */ } no(e); } });
  }
  close() { this.db.close(); }
}

// ─── validation
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v), num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi, str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const ENV: Record<keyof Environment, [number, number]> = { timeOfDay: [0, 24], airTemp: [-40, 60], trackTemp: [-40, 90], wetness: [0, 1], rain: [0, 1], cloud: [0, 1], windX: [-60, 60], windZ: [-60, 60], rubber: [0, 1] };
/** A clean copy with known fields only, or null. */
export function validLap(v: unknown): LapRecord | null {
  if (!isObj(v) || !str(v.id, 120) || !str(v.trackId, 120) || !str(v.carId, 120) || typeof v.driver !== 'string' || !num(v.time, 1, 7200) || !Array.isArray(v.sectors) || !v.sectors.every(x => num(x, 0, 7200)) || typeof v.valid !== 'boolean' || !num(v.date, 0, 8.64e15)) return null;
  const o: LapRecord = { id: v.id, trackId: v.trackId, carId: v.carId, driver: v.driver.slice(0, 40), time: v.time, sectors: v.sectors.slice(0, 3) as number[], valid: v.valid, date: v.date };
  if (isObj(v.setup) && str(v.setup.compound, 12) && Object.entries(v.setup).length < 40 && Object.entries(v.setup).every(([k, x]) => k === 'compound' || num(x, -1000, 1000))) o.setup = { ...v.setup } as unknown as LapRecord['setup'];
  if (isObj(v.env)) { const e: Partial<Environment> = {}; for (const k of Object.keys(ENV) as (keyof Environment)[]) if (num(v.env[k], ...ENV[k])) e[k] = v.env[k] as number; o.env = e; } if (str(v.assists, 200)) o.assists = v.assists; return o;
}
/** Shape check of a saved circuit. Whether it can be driven is the editor's question (src/track/validate.ts). */
export function validTrackShape(v: unknown): v is TrackDef {
  const pt = (p: unknown) => isObj(p) && num(p.x, -2e4, 2e4) && num(p.z, -2e4, 2e4) && num(p.y, -2000, 5000) && num(p.wl, 0.5, 60) && num(p.wr, 0.5, 60) && num(p.bank, -60, 60);
  return isObj(v) && str(v.id, 120) && str(v.name, 120) && v.version === 1 && Array.isArray(v.points) && v.points.length >= 4 && v.points.length <= 1000 && v.points.every(pt) && num(v.startU, 0, 1000) && Array.isArray(v.sectors) && v.sectors.length === 2 && v.sectors.every(x => num(x, 0, 1000)) && ['kerbs', 'runoff', 'walls'].every(k => Array.isArray(v[k]) && (v[k] as unknown[]).length <= 2000 && (v[k] as unknown[]).every(isObj)) && isObj(v.defaultWall) && isObj(v.terrain) && isObj(v.scenery) && typeof v.theme === 'string';
}

// ─── caps
export interface StoreCaps { laps: number; bestPerCombo: number; recentPerCombo: number; telemetryBest: number; telemetryRecent: number; telemetry: number; ghostsBest: number; ghosts: number; imports: number }
export const DEFAULT_CAPS: StoreCaps = { laps: 1500, bestPerCombo: 10, recentPerCombo: 25, telemetryBest: 3, telemetryRecent: 4, telemetry: 80, ghostsBest: 3, ghosts: 150, imports: 60 };
/** Laps from other people's ghost codes have ids that begin with this. They never count as the player's own best. */
export const IMPORT_PREFIX = 'imp-';
const isImport = (r: LapRecord) => r.id.startsWith(IMPORT_PREFIX);
/** What to delete so that everything stays within `caps`. The best lap of every car on every circuit goes last. Pure. */
export function planPrune(laps: readonly LapRecord[], telemetry: ReadonlySet<string>, ghosts: ReadonlySet<string>, caps: StoreCaps): { laps: string[]; telemetry: string[]; ghosts: string[] } {
  const combos = new Map<string, LapRecord[]>(), keep = new Set<string>(), tel: { id: string; rank: number; date: number }[] = [], gh: typeof tel = [], rank = new Map<string, number>();
  for (const r of laps) if (!isImport(r)) { const k = r.trackId + '\n' + r.carId, a = combos.get(k); if (a) a.push(r); else combos.set(k, [r]); }
  for (const a of combos.values()) {
    const best = a.filter(r => r.valid).sort((x, y) => x.time - y.time || y.date - x.date), late = [...a].sort((x, y) => y.date - x.date);
    best.slice(0, caps.bestPerCombo).forEach((r, i) => { keep.add(r.id); rank.set(r.id, i); }); late.slice(0, caps.recentPerCombo).forEach((r, i) => { keep.add(r.id); if (!rank.has(r.id)) rank.set(r.id, 100 + i); });
    best.forEach((r, i) => { if (i < caps.telemetryBest) tel.push({ id: r.id, rank: i, date: r.date }); if (i < caps.ghostsBest) gh.push({ id: r.id, rank: i, date: r.date }); }); late.slice(0, caps.telemetryRecent).forEach((r, i) => { if (!tel.some(t => t.id === r.id)) tel.push({ id: r.id, rank: 10 + i, date: r.date }); });
  }
  for (const r of laps.filter(isImport).sort((a, b) => b.date - a.date).slice(0, caps.imports)) { keep.add(r.id); rank.set(r.id, 1); gh.push({ id: r.id, rank: 0, date: r.date }); }
  let kept = laps.filter(r => keep.has(r.id)); if (kept.length > caps.laps) kept = kept.sort((a, b) => (rank.get(a.id)! > 0 ? 1 : 0) - (rank.get(b.id)! > 0 ? 1 : 0) || b.date - a.date).slice(0, caps.laps);
  const alive = new Set(kept.map(r => r.id)), top = (a: typeof tel, n: number, have: ReadonlySet<string>) => new Set(a.filter(x => have.has(x.id) && alive.has(x.id)).sort((x, y) => (x.rank > 0 ? 1 : 0) - (y.rank > 0 ? 1 : 0) || y.date - x.date).slice(0, n).map(x => x.id)), T = top(tel, caps.telemetry, telemetry), G = top(gh, caps.ghosts, ghosts);
  return { laps: laps.filter(r => !alive.has(r.id)).map(r => r.id), telemetry: [...telemetry].filter(id => !T.has(id)), ghosts: [...ghosts].filter(id => !G.has(id)) };
}

/** Everything the game remembers. Lap records and circuits are kept in memory too, so lists and best laps are immediate. */
export class DataStore {
  private b: Backend; private recs = new Map<string, LapRecord>(); private tel = new Set<string>(); private gh = new Set<string>(); private trk = new Map<string, TrackDef>(); private caps: StoreCaps; private queue: Promise<unknown> = Promise.resolve();
  /** A sentence for the player when saving does not work, else null. */
  problem: string | null = null; onChange: () => void = () => {};
  private constructor(b: Backend, caps: StoreCaps) { this.b = b; this.caps = caps; }
  get persistent() { return this.b.persistent; }
  /** Opens the database, or memory when that fails. Never rejects. */
  static async open(o: { name?: string; factory?: IDBFactory | null; caps?: Partial<StoreCaps>; timeoutMs?: number; backend?: Backend } = {}): Promise<DataStore> {
    let b: Backend | null = o.backend ?? null, problem: string | null = null; 
    try { const f = b ? null : o.factory === undefined ? (typeof indexedDB === 'undefined' ? null : indexedDB) : o.factory; /* some browsers throw at the name alone */ if (f && !b) b = await IdbBackend.open(o.name ?? 'contact-patch', f, o.timeoutMs); } catch { /* reported below */ }
    if (!b) problem = 'This browser does not let the game save data here. Laps and progress last until you close the page.'; const s = new DataStore(b ?? new MemoryBackend(), { ...DEFAULT_CAPS, ...o.caps });
    try { await s.load(); } catch { s.b.close(); s.b = new MemoryBackend(); s.recs.clear(); s.trk.clear(); s.tel.clear(); s.gh.clear(); problem = 'Saved data could not be read. Laps and progress last until you close the page.'; } s.problem = problem; return s;
  }
  private async load(): Promise<void> {
    const [laps, tel, gh, trk, lapKeys] = await Promise.all([this.b.all('laps'), this.b.keys('telemetry'), this.b.keys('ghosts'), this.b.all('tracks'), this.b.keys('laps')]);
    for (const v of laps) { const r = validLap(v); if (r) this.recs.set(r.id, r); } for (const v of trk) if (validTrackShape(v)) this.trk.set(v.id, v);
    const bad: WriteOp[] = lapKeys.filter(k => !this.recs.has(k)).map(key => ({ store: 'laps', key, remove: true })); for (const k of tel) if (this.recs.has(k)) this.tel.add(k); else bad.push({ store: 'telemetry', key: k, remove: true }); for (const k of gh) if (this.recs.has(k)) this.gh.add(k); else bad.push({ store: 'ghosts', key: k, remove: true });
    if (bad.length) await this.b.write(bad).catch(() => {}); // broken and orphaned entries only; circuits are left alone, they are the player's work
  }
  /** Writes one after the other. When space runs out, old laps make room and the write is tried again. */
  private save(ops: WriteOp[]): Promise<void> {
    const job = this.queue.then(async () => {
      try { await this.b.write(ops); this.problem = this.persistent ? null : this.problem; } catch {
        const c = this.caps, half = (n: number) => Math.max(1, n >> 1), p = planPrune([...this.recs.values()], this.tel, this.gh, { ...c, telemetry: half(this.tel.size), ghosts: half(this.gh.size), telemetryRecent: 1, telemetryBest: 1, ghostsBest: 1, laps: Math.max(50, half(this.recs.size)) }), mine = new Set(ops.map(o => o.key));
        try { await this.b.write(this.drop({ laps: p.laps.filter(k => !mine.has(k)), telemetry: p.telemetry.filter(k => !mine.has(k)), ghosts: p.ghosts.filter(k => !mine.has(k)) })); await this.b.write(ops); this.problem = null; } catch { this.problem = 'There is no room to save. New laps last until you close the page.'; }
      }
    }); this.queue = job; return job;
  }
  private drop(p: { laps: string[]; telemetry: string[]; ghosts: string[] }): WriteOp[] {
    const o: WriteOp[] = [], tel = new Set(p.telemetry), gh = new Set(p.ghosts); for (const k of p.laps) { this.recs.delete(k); o.push({ store: 'laps', key: k, remove: true }); if (this.tel.has(k)) tel.add(k); if (this.gh.has(k)) gh.add(k); } for (const k of tel) { this.tel.delete(k); o.push({ store: 'telemetry', key: k, remove: true }); } for (const k of gh) { this.gh.delete(k); o.push({ store: 'ghosts', key: k, remove: true }); } return o;
  }
  /** Resolves when everything asked for so far is written. */
  async flush(): Promise<void> { await this.queue; }

  // ─── laps
  list(trackId?: string): LapRecord[] { return [...this.recs.values()].filter(r => !trackId || r.trackId === trackId).sort((a, b) => a.time - b.time); }
  /** The player's fastest valid lap. */
  best(trackId: string, carId?: string): LapRecord | null { let b: LapRecord | null = null; for (const r of this.recs.values()) if (r.valid && !isImport(r) && r.trackId === trackId && (!carId || r.carId === carId) && (!b || r.time < b.time)) b = r; return b; }
  lap(id: string): LapRecord | null { return this.recs.get(id) ?? null; }
  hasGhost(id: string) { return this.gh.has(id); } hasTelemetry(id: string) { return this.tel.has(id); }
  async addLap(record: LapRecord, extra: { telemetry?: LapTelemetry; ghost?: Ghost; /** The same ghost from encodeGhost, when it was packed elsewhere. */ ghostBytes?: Uint8Array } = {}): Promise<void> {
    const r = validLap(record); if (!r) throw new Error('That lap record is not complete'); this.recs.set(r.id, r); const ops: WriteOp[] = [{ store: 'laps', key: r.id, value: r }];
    if (extra.telemetry) { this.tel.add(r.id); ops.push({ store: 'telemetry', key: r.id, value: packTelemetry(extra.telemetry) }); } if (extra.ghost) { this.gh.add(r.id); ops.push({ store: 'ghosts', key: r.id, value: extra.ghostBytes ?? encodeGhost(extra.ghost) }); }
    const cut = this.drop(planPrune([...this.recs.values()], this.tel, this.gh, this.caps)), gone = new Set(cut.map(o => o.store + o.key)); this.onChange(); await this.save([...ops.filter(o => !gone.has(o.store + o.key)), ...cut]);
  }
  async removeLap(id: string): Promise<void> { if (!this.recs.has(id)) return; const o = this.drop({ laps: [id], telemetry: [], ghosts: [] }); this.onChange(); await this.save(o); }
  async telemetry(id: string): Promise<LapTelemetry | null> { const r = this.recs.get(id); if (!r || !this.tel.has(id)) return null; await this.queue; try { return unpackTelemetry(await this.b.get('telemetry', id), r); } catch { return null; } }
  async ghost(id: string): Promise<Ghost | null> { if (!this.gh.has(id)) return null; await this.queue; try { const v = await this.b.get('ghosts', id); return v instanceof Uint8Array ? decodeGhost(v) : null; } catch { return null; } }

  // ─── own circuits
  tracks(): TrackDef[] { return [...this.trk.values()].sort((a, b) => a.name.localeCompare(b.name)); }
  async saveTrack(d: TrackDef): Promise<void> { if (!validTrackShape(d)) throw new Error('That circuit is not complete'); if (!this.trk.has(d.id) && this.trk.size >= 300) throw new Error('300 circuits is the limit. Delete one first.'); const c = structuredClone(d); this.trk.set(d.id, c); this.onChange(); await this.save([{ store: 'tracks', key: d.id, value: c }]); }
  async removeTrack(id: string): Promise<void> { if (this.trk.delete(id)) { this.onChange(); await this.save([{ store: 'tracks', key: id, remove: true }]); } }

  // ─── career and other single documents. Read them through their own validators.
  async doc(key: string): Promise<unknown> { await this.queue; try { return (await this.b.get('misc', key)) ?? null; } catch { return null; } }
  saveDoc(key: string, value: unknown): Promise<void> { return this.save([{ store: 'misc', key, value }]); }
  /** Loads the career and saves it after every change. A save this version cannot read is set aside under 'career-unreadable' before anything can replace it. Returns a function that stops saving. */
  async bindCareer(c: { load(v: unknown): boolean; serialize(): unknown; subscribe(f: () => void): () => void }): Promise<() => void> { const v = await this.doc('career'); if (v !== null && !c.load(v)) await this.saveDoc('career-unreadable', v); let due = false; return c.subscribe(() => { if (due) return; due = true; queueMicrotask(() => { due = false; void this.saveDoc('career', c.serialize()); }); }); }
  close(): void { this.b.close(); }
}
