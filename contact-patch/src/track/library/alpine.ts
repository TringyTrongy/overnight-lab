import { Surface as S } from '../../core/types';
import { bend, buildLayout, turn, type LayoutInfo, type LayoutSpec } from '../layout';
/** Arvenna: a short lap on a mountain shelf. Hardly a level metre: some corners hold the car up, others tip it off. */
export const spec: LayoutSpec = {
  id: 'arvenna', name: 'Arvenna', location: 'Val Morvane', theme: 'alpine', width: 10,
  blurb: 'Short, steep and busy, where the camber matters as much as the corner.',
  scale: 1.16, rotate: -18,
  corners: [
    turn('L', -190, 28, 28, { name: 'Belfry', y: 38, bank: 4 }),
    bend(-110, 150, 45, { name: 'Larch', y: 28 }),
    turn('L', -190, 285, 19, { name: 'Trough', y: 15, bank: 6 }),
    bend(-30, 220, 60, { name: 'Meadow', y: 21, bank: -2 }),
    bend(60, 270, 34, { name: 'Off Camber', y: 17, bank: -3, bankRamp: 30 }),
    turn('L', 110, 370, 17, { name: 'Goat Bend', y: 6, bank: 4 }),
    bend(160, 210, 42, { name: 'Woodshed', y: 22 }),
    bend(262, 190, 26, { name: 'Cowbell', y: 29, bank: -3 }),
    turn('L', 325, 300, 21, { name: 'Waterfall', y: 21, bank: 5 }),
    bend(390, 150, 52, { name: 'Shelf', y: 37 }),
    turn('L', 290, 38, 38, { name: 'Glacier', wNext: 11.5, y: 48, bank: 2 }),
  ],
  start: ['Glacier', 1.5], sectors: [['Meadow', 0.2], ['Woodshed', 0.8]],
  pit: { side: 'R', from: ['Glacier', 1.1], to: ['Glacier', 1.85], offset: 9.5, boxes: 10, speedLimit: 50 / 3.6 },
  defaultWall: { offset: 6, type: 'armco' }, outside: [S.Gravel, 9],
  grandstands: [{ at: ['Goat Bend', 0.5], side: 'R', length: 36 }, { at: ['Glacier', 1.5], side: 'L', length: 70 }],
  terrain: { seed: 61, amplitude: 90, scale: 700, base: 50 }, scenery: { seed: 61, density: 0.8 },
  env: { timeOfDay: 11, airTemp: 12, trackTemp: 24, cloud: 0.15, windX: 1.5, windZ: -1 },
};
export const build = (info?: Partial<LayoutInfo>) => buildLayout(spec, info);
