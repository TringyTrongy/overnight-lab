import { Surface as S } from '../../core/types';
import { bend, buildLayout, turn, type LayoutInfo, type LayoutSpec } from '../layout';
/** Varnholt: drawn with a pencil and a brave pen through a hilly beech wood. Fast corners you cannot see round, and no room to be wrong. */
export const spec: LayoutSpec = {
  id: 'varnholt', name: 'Varnholt Ring', location: 'Skarne Forest', theme: 'forest', width: 10.5,
  blurb: 'Fast, blind and hilly, with trees where the runoff should be.',
  scale: 1.42, rotate: -34,
  corners: [
    bend(530, -60, 190, { name: 'Gallows Oak', y: 60, vc: 130, rise: [[0.55, 38]] }),
    bend(300, -250, 230, { name: 'Fern Dip', y: 27, vc: 150 }),
    bend(230, -500, 120, { name: 'Millrace', y: 33, rise: [[0.5, 40, 70]] }),
    bend(20, -610, 170, { name: 'Tanner', y: 52, rise: [[0.62, 68, 110]] }),
    bend(-230, -560, 210, { name: 'Blind Brow', y: 64 }),
    bend(-480, -640, 68, { name: 'Kettle', y: 45, vc: 130 }),
    bend(-530, -430, 120, { name: 'Adder', y: 46 }),
    bend(-430, -260, 110, { name: 'Adder Tail', y: 36 }),
    bend(-560, -100, 140, { name: 'Woodcutter', y: 25 }),
    turn('L', -610, 40, 24, { name: 'Forester', y: 20, rise: [[0.6, 32]] }),
    bend(-330, 100, 340, { name: 'Long Beech', y: 36, rise: [[0.5, 55, 130]] }),
    bend(-60, 10, 300, { name: 'Raven', y: 56 }),
    bend(190, 70, 72, { name: 'Quarry', y: 42, vc: 120 }),
    bend(130, 290, 120, { name: 'Owl', y: 28 }),
    bend(290, 470, 150, { name: 'Sawmill', y: 34, rise: [[0.4, 42, 100]] }),
    bend(660, 590, 64, { name: 'Station', wNext: 12, y: 40, rise: [[0.8, 58]] }),
  ],
  start: ['Station', 1.45], sectors: [['Kettle', 0.5], ['Raven', 0.5]],
  pit: { side: 'L', from: ['Station', 1.1], to: ['Station', 1.75], offset: 10, boxes: 12, speedLimit: 60 / 3.6 },
  defaultWall: { offset: 6, type: 'armco' }, outside: [S.Grass, 0],
  grandstands: [{ at: ['Forester', 0.5, 70], side: 'R', length: 50 }, { at: ['Quarry', 0.5, -60], side: 'L', length: 40 }, { at: ['Station', 1.45], side: 'R', length: 140 }],
  terrain: { seed: 53, amplitude: 34, scale: 520, base: 40 }, scenery: { seed: 53, density: 1 },
  env: { timeOfDay: 15.2, airTemp: 17, trackTemp: 22, cloud: 0.45, windX: 1, windZ: 1, rubber: 0.5 },
};
export const build = (info?: Partial<LayoutInfo>) => buildLayout(spec, info);
