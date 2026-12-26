import { Surface as S } from '../../core/types';
import { bend, buildLayout, turn, type LayoutInfo, type LayoutSpec } from '../layout';
/** Saltmarrow Head: third and fourth gear along the cliffs of a small island. One corner sets up the next all the way round, and the lap turns on the long right-hander round the lighthouse. */
export const spec: LayoutSpec = {
  id: 'saltmarrow', name: 'Saltmarrow Head', location: 'Corrane Island', theme: 'coast', width: 11.5,
  blurb: 'Clifftop sweepers, and one long corner round a lighthouse.',
  scale: 1.08, rotate: 24,
  corners: [
    bend(400, 0, 42, { name: 'Lantern', y: 26, bank: 2, run: [S.Gravel, 22, 50] }),
    bend(445, 165, 78, { name: 'Gannet', y: 33 }),
    bend(640, 215, 105, { name: 'Shearwater', y: 41 }),
    bend(705, 400, 72, { name: 'Cliff Edge', y: 38 }),
    bend(485, 520, 130, { name: 'Thrift', y: 27 }),
    turn('R', 330, 850, 78, { name: 'Lighthouse', y: 10, bank: 3 }),
    turn('L', 215, 640, 21, { name: 'Fog Bell', y: 17 }),
    bend(-40, 700, 85, { name: 'Marram', y: 28 }),
    bend(-170, 520, 95, { name: 'Shingle', y: 38 }),
    bend(-400, 500, 170, { name: 'Long Drop', y: 40 }),
    bend(-610, 280, 70, { name: 'Harbour View', y: 26 }),
    bend(-520, 0, 52, { name: 'Chapel', wNext: 13, y: 19 }),
  ],
  start: ['Chapel', 1.45], sectors: [['Thrift', 0.2], ['Marram', 0.5]],
  pit: { side: 'R', from: ['Chapel', 1.1], to: ['Chapel', 1.82], offset: 12, boxes: 12, speedLimit: 60 / 3.6 },
  defaultWall: { offset: 9, type: 'armco' }, outside: [S.Gravel, 12],
  grandstands: [{ at: ['Lantern', 0.4, -70], side: 'L', length: 70 }, { at: ['Fog Bell', 0.5, 45], side: 'R', length: 40 }, { at: ['Chapel', 1.4], side: 'L', length: 120 }],
  terrain: { seed: 11, amplitude: 16, scale: 420, base: -6 }, scenery: { seed: 11, density: 0.7 },
  env: { timeOfDay: 16.5, airTemp: 21, trackTemp: 30, cloud: 0.25, windX: 5, windZ: -2 },
};
export const build = (info?: Partial<LayoutInfo>) => buildLayout(spec, info);
