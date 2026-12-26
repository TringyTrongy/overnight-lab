// Work in progress, kept in this browser until it is saved as a circuit. Anything read back is treated as untrusted.
import type { Doc } from './core';
import type { TrackDef } from '../../core/types';
import { sanitiseTrack } from './checks';
const KEY = 'contact-patch.editor.drafts', MAX = 8;
export interface Draft { id: string; at: number; def: TrackDef; path: { x: number; z: number }[] | null; empty: boolean }
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const store = (): Store | null => { try { return window.localStorage; } catch { return null; } };
export function readDrafts(s: Store | null = store()): Draft[] {
  let raw: unknown; try { raw = JSON.parse(s?.getItem(KEY) ?? '[]'); } catch { return []; } if (!Array.isArray(raw)) return []; const out: Draft[] = [];
  for (const r of raw.slice(0, MAX)) { try { if (typeof r?.id !== 'string' || typeof r.at !== 'number') continue; const path = Array.isArray(r.path) ? r.path.filter((p: any) => Number.isFinite(p?.x) && Number.isFinite(p?.z)).map((p: any) => ({ x: p.x, z: p.z })) : null; out.push({ id: r.id, at: r.at, def: sanitiseTrack(r.def), path, empty: r.empty === true }); } catch { /* one bad draft must not hide the others */ } }
  return out.sort((a, b) => b.at - a.at);
}
/** False when the browser has no room or no storage. */
export function writeDraft(id: string, doc: Doc, at: number, s: Store | null = store()): boolean { try { const list = readDrafts(s).filter(d => d.id !== id); list.unshift({ id, at, def: doc.def, path: doc.path, empty: doc.empty }); s?.setItem(KEY, JSON.stringify(list.slice(0, MAX))); return !!s; } catch { return false; } }
export function dropDraft(id: string, s: Store | null = store()): void { try { s?.setItem(KEY, JSON.stringify(readDrafts(s).filter(d => d.id !== id))); } catch { /* nothing stored, nothing to drop */ } }
