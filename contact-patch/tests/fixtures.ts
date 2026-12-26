import type { TrackDef } from '../src/core/types';
/** A plain test circuit: two straights, two 90 m radius ends, gentle hills and banking. */
export function testOval(over: Partial<TrackDef> = {}): TrackDef {
  const pts: TrackDef['points'] = [], R = 90, H = 260, add = (x: number, z: number, y: number, bank = 0) => pts.push({ x, z, y, wl: 6, wr: 6, bank });
  for (let i = 0; i <= 6; i++) add(-H + (i * 2 * H) / 6, R, Math.sin(i) * 2);
  for (let i = 1; i < 8; i++) { const a = Math.PI / 2 - (i * Math.PI) / 8; add(H + R * Math.cos(a), R * Math.sin(a), 3, 4); }
  for (let i = 0; i <= 6; i++) add(H - (i * 2 * H) / 6, -R, 3 + Math.cos(i));
  for (let i = 1; i < 8; i++) { const a = -Math.PI / 2 - (i * Math.PI) / 8; add(-H + R * Math.cos(a), R * Math.sin(a), 1, 4); }
  return { id: 'test-oval', name: 'Test Oval', version: 1, blurb: '', location: '', theme: 'forest', points: pts, startU: 2.5, sectors: [8, 16], kerbs: [], autoKerbs: true, runoff: [], walls: [], defaultWall: { offset: 14, type: 'armco' }, pit: { side: 'R', from: 0.8, to: 5.6, offset: 12, boxes: 8, speedLimit: 60 / 3.6 }, terrain: { seed: 3, amplitude: 14, scale: 300, base: 0 }, scenery: { seed: 1, density: 1, grandstands: [] }, ...over };
}
