import { Surface as S } from '../../core/types';
import { bend, buildLayout, turn, type LayoutInfo, type LayoutSpec } from '../layout';
/** Panimalai: a narrow estate road. Six hairpins stacked up a tea slope, a run along the ridge in the mist, then a long fast fall back to the factory. */
export const spec: LayoutSpec = {
  id: 'panimalai', name: 'Panimalai Ghat', location: 'Velikad Hills', theme: 'teahills', width: 9.4,
  blurb: 'Six stacked hairpins up through the tea, then a fast fall through the mist.',
  corners: [
    turn('L', 250, -38, 38, { name: 'Factory Gate', y: 6 }),
    turn('L', 262, -140, 17, { name: 'First Bend', y: 14 }),
    turn('R', 60, -172, 14, { name: 'Weighbridge', y: 31, w: 10.6, bank: 3 }),
    bend(170, -216, 400),
    turn('L', 285, -232, 14, { name: 'Second Bend', y: 49, w: 10.6, bank: 3 }),
    bend(160, -251, 400),
    turn('R', 40, -290, 13, { name: 'Pluckers', y: 68, w: 10.6, bank: 3 }),
    bend(150, -331, 400),
    turn('L', 275, -350, 14, { name: 'Shola', y: 87, w: 10.6, bank: 3 }),
    bend(190, -367, 400),
    turn('R', 85, -405, 13, { name: 'Kuyil', y: 102, w: 10.6, bank: 3 }),
    bend(200, -450, 400),
    turn('L', 330, -470, 24, { name: 'Summit', y: 121 }),
    bend(90, -515, 130, { name: 'Cloud Line', y: 124 }),
    bend(-90, -470, 110, { name: 'Shrine', y: 119 }),
    bend(-260, -525, 90, { name: 'Ridge', y: 113 }),
    turn('L', -450, -440, 48, { name: 'Lookout', y: 97 }),
    bend(-320, -400, 80, { name: 'Flume', y: 85 }),
    turn('R', -190, -290, 28, { name: 'Silver Oak', y: 69, bank: -2 }),
    bend(-300, -240, 85, { name: 'Upper Drop', y: 55 }),
    bend(-390, -150, 70, { name: 'Lower Drop', y: 42 }),
    turn('L', -500, -62, 62, { name: 'Long Bungalow', y: 20 }),
  ],
  start: ['Long Bungalow', 1.45], sectors: [['Second Bend', 0.5], ['Shrine', 0.5]],
  pit: { side: 'R', from: ['Long Bungalow', 1.1], to: ['Long Bungalow', 1.85], offset: 9.5, boxes: 10, speedLimit: 50 / 3.6 },
  defaultWall: { offset: 3.2, type: 'armco' }, outside: [S.Grass, 0],
  grandstands: [{ at: ['Summit', 0.5, 60], side: 'R', length: 30 }, { at: ['Long Bungalow', 1.4], side: 'L', length: 50 }],
  terrain: { seed: 23, amplitude: 70, scale: 620, base: 40 }, scenery: { seed: 23, density: 1 },
  env: { timeOfDay: 7.6, airTemp: 16, trackTemp: 18, wetness: 0.08, cloud: 0.7, windX: 0.8, windZ: 0.4, rubber: 0.35 },
};
export const build = (info?: Partial<LayoutInfo>) => buildLayout(spec, info);
