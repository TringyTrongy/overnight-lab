import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Stage, type StageHost } from '../src/app/stage';
import { TRACKS } from '../src/track/library';
import { TrackModel } from '../src/track/model';

const make = (reduced = false) => {
  const log: string[] = [], camera = new THREE.PerspectiveCamera(), renderer = { camera, cut() {}, async setCars(c: unknown[]) { log.push('cars ' + c.length); } } as unknown as StageHost['renderer'];
  const s = new Stage({ renderer, model: d => new TrackModel(d, { terrain: false, ds: 4 }), async ensureTrack(m) { log.push('track ' + m.def.id); return true; }, studio() { log.push('studio'); }, reduced: () => reduced, error: e => { throw e; } }); return { s, log };
};
const wait = () => new Promise(r => setTimeout(r, 15)), run = async (s: Stage, sec: number, visible = true) => { let n = 0; for (let t = 0; t < sec; t += 1 / 60) { if (s.frame(1 / 60, visible)) n++; if (!s.ready) await wait(); } return n; };
describe('the stage behind the menus', () => {
  it('builds only the last of many wishes', async () => { const { s, log } = make(); for (const t of TRACKS.slice(0, 5)) { s.showTrack(t); for (let i = 0; i < 6; i++) s.frame(1 / 60, true); } await run(s, 1); expect(log.filter(l => l.startsWith('track'))).toEqual(['track ' + TRACKS[4].id]); expect(s.kind).toBe('track'); });
  it('draws 30 pictures a second, fewer when nobody is there, none when covered or empty', async () => {
    const { s } = make(); s.showCar('tamarin-kite', '#ff0000', 5); await run(s, 1); const busy = await run(s, 2); expect(busy).toBeGreaterThan(50); expect(busy).toBeLessThan(66); expect(await run(s, 1, false)).toBe(0); await run(s, 60); expect(await run(s, 2)).toBeLessThan(25); s.touch(); expect(await run(s, 1)).toBeGreaterThan(25); s.showEmpty(); await run(s, 1); expect(await run(s, 2)).toBe(0);
  });
  it('stands still with reduced motion but follows the hand', async () => { const { s } = make(true); s.showCar('tamarin-kite', '#ff0000', 5); await run(s, 1); expect(await run(s, 1)).toBe(0); s.orbit(40, 0, 0); expect(await run(s, 0.5)).toBeGreaterThan(0); });
  it('does nothing while a session owns the renderer, and comes back after it', async () => { const { s, log } = make(); s.showCar('tamarin-kite', '#ff0000', 5); await run(s, 1); s.active = false; log.length = 0; s.showTrack(TRACKS[0]); expect(await run(s, 1)).toBe(0); expect(log).toEqual([]); s.active = true; s.forget(); await run(s, 1); expect(log).toContain('track ' + TRACKS[0].id); });
  it('pulls back on slow machines', async () => { const { s } = make(); s.showCar('tamarin-kite', '#ff0000', 5); await run(s, 1); let n = 0; for (let i = 0; i < 20; i++) if (s.frame(0.2, true)) n++; expect(n).toBeLessThan(12); });
});
