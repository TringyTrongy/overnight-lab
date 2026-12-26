import { Surface as S } from '../../core/types';
import { bend, buildLayout, turn, type LayoutInfo, type LayoutSpec } from '../layout';
/** Kestrel Quay: right angles between concrete walls, then half a kilometre flat out round the harbour. */
export const spec: LayoutSpec = {
  id: 'kestrelquay', name: 'Kestrel Quay', location: 'Marrowgate docks', theme: 'city', width: 11,
  blurb: 'Right angles between concrete walls, then flat out round the harbour.',
  scale: 1.12, rotate: -14,
  corners: [
    bend(300, 0, 17, { name: 'Exchange', y: 6, wall: [4, 'tyres'], run: [S.Concrete, 2.5, 60, 6] }),
    bend(300, 150, 18, { name: 'Tram Stop', y: 5 }),
    bend(520, 150, 20, { name: 'Library', y: 8 }),
    bend(520, 320, 16, { name: 'Fishmarket', y: 5 }),
    bend(400, 330, 19, { name: 'Ropewalk', y: 4 }),
    bend(410, 470, 21, { name: 'Weir', y: 3 }),
    turn('R', 650, 500, 13, { name: 'Turntable', y: 3, w: 12.5, wall: [3, 'tyres'] }),
    bend(330, 590, 60, { name: 'Slipway', y: 2, wNext: 12.5 }),
    turn('R', -190, 300, 310, { name: 'Harbour Curve', y: 2, w: 12.5, wNext: 12 }),
    bend(-488, 190, 19, { name: 'Customs', y: 3, kerb: ['sausage', 0.9], wall: [4, 'tyres'], run: [S.Concrete, 2.5, 50, 4] }),
    bend(-438, 152, 21, { name: 'Bonded Store', y: 3, kerb: ['sausage', 0.9] }),
    bend(-438, 0, 18, { name: 'Clock Tower', y: 5 }),
  ],
  start: ['Clock Tower', 1.5], sectors: [['Ropewalk', 0.5], ['Slipway', 1.5]],
  pit: { side: 'R', from: ['Clock Tower', 1.08], to: ['Clock Tower', 1.8], offset: 10, boxes: 10, speedLimit: 60 / 3.6 },
  defaultWall: { offset: 1.6, type: 'concrete' }, outside: [S.Concrete, 0],
  grandstands: [{ at: ['Customs', 0.5, -60], side: 'L', length: 50 }, { at: ['Turntable', 0.5], side: 'L', length: 30 }, { at: ['Clock Tower', 1.45], side: 'L', length: 120 }],
  terrain: { seed: 83, amplitude: 2, scale: 500, base: 2 }, scenery: { seed: 83, density: 1 },
  env: { timeOfDay: 19.3, airTemp: 20, trackTemp: 24, cloud: 0.4, windX: 1, windZ: 0.5, rubber: 0.55 },
};
export const build = (info?: Partial<LayoutInfo>) => buildLayout(spec, info);
