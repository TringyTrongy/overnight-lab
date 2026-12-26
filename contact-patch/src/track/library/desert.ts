import { Surface as S } from '../../core/types';
import { bend, buildLayout, turn, type LayoutInfo, type LayoutSpec } from '../layout';
/** Zafraan: three long straights, three very big stops, and enough tarmac to try again next lap. Built for racing under lights. */
export const spec: LayoutSpec = {
  id: 'zafraan', name: 'Zafraan International', location: 'Qamra Flats', theme: 'desert', width: 14.5,
  blurb: 'Three long straights, three big stops, best under the lights.',
  scale: 1.24,
  corners: [
    turn('R', 400, -92, 26, { name: 'Falcon', y: 8, run: [S.RunoffTarmac, 34, 90, 60] }),
    bend(470, 80, 46, { name: 'Dune One', w: 13, wNext: 13, y: 10 }),
    bend(690, 130, 85, { name: 'Dune Two', w: 13, y: 17 }),
    bend(760, 350, 38, { name: 'Caravan', y: 13 }),
    bend(330, 380, 500, { y: 7 }),
    bend(-110, 450, 21, { name: 'Well', y: 3, run: [S.RunoffTarmac, 34, 90, 50] }),
    bend(-80, 220, 30, { name: 'Date Palm', w: 13, wNext: 13, y: 5 }),
    bend(-350, 320, 58, { name: 'Majlis', w: 13, wNext: 13, y: 9 }),
    turn('R', -480, 540, 118, { name: 'Crescent', y: 6, bank: 3 }),
    bend(-640, 360, 48, { name: 'Astrolabe', y: 5 }),
    bend(-830, 330, 34, { name: 'Lamplight', wNext: 15, y: 6 }),
  ],
  start: ['Lamplight', 1.5], sectors: [['Caravan', 1.3], ['Majlis', 0.5]],
  pit: { side: 'R', from: ['Lamplight', 1.12], to: ['Lamplight', 1.8], offset: 14, boxes: 12, speedLimit: 80 / 3.6 },
  defaultWall: { offset: 16, type: 'armco' }, outside: [S.RunoffTarmac, 24],
  grandstands: [{ at: ['Falcon', 0.5, -110], side: 'L', length: 110 }, { at: ['Well', 0.5, -110], side: 'L', length: 90 }, { at: ['Crescent', 0.5], side: 'L', length: 120 }, { at: ['Lamplight', 1.5], side: 'L', length: 260 }],
  terrain: { seed: 37, amplitude: 10, scale: 380, base: 4 }, scenery: { seed: 37, density: 0.35 },
  env: { timeOfDay: 20.5, airTemp: 29, trackTemp: 32, cloud: 0.05, windX: 3, windZ: 1.5, rubber: 0.75 },
};
export const build = (info?: Partial<LayoutInfo>) => buildLayout(spec, info);
