import { Surface as S } from '../../core/types';
import { bend, buildLayout, turn, type LayoutInfo, type LayoutSpec } from '../layout';
/**
 * Thistledown: a flat old airfield where every corner teaches one thing. Everything outside the road is mown grass
 * or tarmac, nothing solid is near, and the order goes from easy to hard.
 */
export const spec: LayoutSpec = {
  id: 'thistledown', name: 'Thistledown Proving Ground', location: 'Thistledown airfield', theme: 'forest', width: 12,
  blurb: 'A flat airfield loop where each corner teaches one thing. Start here.',
  rotate: 8,
  corners: [
    turn('R', 330, 62, 62, { name: 'Long Right', y: 2, run: [S.RunoffTarmac, 16] }),
    bend(150, 124, 55, { name: 'Switch left', y: 2 }),
    bend(70, 205, 48, { name: 'Switch right', y: 2 }),
    bend(-150, 225, 22, { name: 'Square', y: 4, run: [S.RunoffTarmac, 18, 40] }),
    bend(-160, 100, 28, { name: 'Late Apex', y: 3 }),
    turn('R', -360, 46, 46, { name: 'Patience', y: 2, run: [S.RunoffTarmac, 14] }),
  ],
  start: ['Patience', 1.42], sectors: [['Long Right', 1.4], ['Square', 1.5]],
  pit: { side: 'R', from: ['Patience', 1.08], to: ['Patience', 1.93], offset: 12, boxes: 10, speedLimit: 60 / 3.6 },
  defaultWall: { offset: 18, type: 'tyres' }, outside: [S.Grass, 0],
  grandstands: [{ at: ['Patience', 1.4], side: 'L', length: 60 }],
  terrain: { seed: 71, amplitude: 9, scale: 520, base: 3 }, scenery: { seed: 71, density: 0.45 },
  env: { timeOfDay: 10.5, airTemp: 19, trackTemp: 26, cloud: 0.3, windX: 2.5, windZ: 1 },
};
export const build = (info?: Partial<LayoutInfo>) => buildLayout(spec, info);
