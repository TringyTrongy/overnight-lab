import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { Core, newSession, type Doc } from '../src/ui/editor/core';
import * as D from '../src/ui/editor/doc';
const make = () => { const c = new Core(newSession({ def: D.placeLines(D.blank('t', D.oval(90, 330))), path: null, empty: false } satisfies Doc, 'x')); c.now = 0; return c; };
describe('editor state', () => {
  it('a drag is one step, and undo gives back the same object', () => { const c = make(), a = c.doc; c.selectPoints([2]); c.dragging = true; for (let i = 1; i < 30; i++) c.preview(D.movePoints(c.origin, [2], i, 0)); c.commit('Move point'); expect(c.s.history.depth).toBe(1); expect(c.def.points[2].x).toBe(a.def.points[2].x + 29); expect(c.undo()).toBe('Move point'); expect(c.doc).toBe(a); expect(c.redo()).toBe('Move point'); });
  it('a cancelled drag leaves nothing behind', () => { const c = make(), a = c.doc; c.preview(D.movePoints(c.origin, [2], 9, 9)); c.cancel(); expect(c.doc).toBe(a); expect(c.s.history.depth).toBe(0); expect(c.s.touched).toBe(false); });
  it('the selection never points at something that is gone', () => { const r = new Rng(8), c = make(); for (let i = 0; i < 400; i++) { c.now += 2000; const k = r.int(0, 6), m = c.m, u = r.range(0, m); if (k === 0) c.edit(D.insertAt(c.def, u).def, 'i'); else if (k === 1) c.edit(D.removePoints(c.def, [r.int(0, m - 1)]), 'd'); else if (k === 2) { const p = D.paint(c.def, 'kerbs', { from: u, to: r.range(0, m), side: 'L', type: 'flat', width: 1 }); c.edit(p.def, 'k'); c.select({ kind: 'range', type: 'kerbs', index: p.index }); } else if (k === 3) c.selectPoints([r.int(0, m - 1), r.int(0, m - 1)]); else if (k === 4) c.undo(); else if (k === 5) c.redo(); else c.edit(D.erase(c.def, 'kerbs', 'L', 0, 0), 'e');
    const s = c.sel; if (s.kind === 'points') for (const q of s.ids) expect(q).toBeLessThan(c.m); if (s.kind === 'range') expect(c.def[s.type][s.index]).toBeDefined(); expect(c.dressing.m).toBe(c.m); } }, 60000);
  it('an unfinished circuit is part of undo', () => { const c = make(); c.set({ ...c.doc, path: [{ x: 0, z: 0 }] }, 'Place a point'); c.set({ ...c.doc, path: [...c.doc.path!, { x: 90, z: 0 }] }, 'Place a point'); c.undo(); expect(c.doc.path).toHaveLength(1); c.undo(); expect(c.doc.path).toBeNull(); });
});
