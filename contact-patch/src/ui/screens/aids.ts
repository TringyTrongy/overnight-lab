import type { Assists } from '../../core/types';
export type AidLevel = 'full' | 'some' | 'none';
export const AID_LEVELS: { id: AidLevel; label: string; help: string; set: Omit<Assists, 'tyreWear' | 'fuelUse'> }[] = [
  { id: 'full', label: 'Help me drive', help: 'Automatic gears, a line to follow, and the car catches most slides for you. No damage.', set: { abs: 'on', tc: 'on', stability: true, autoGears: true, autoClutch: true, steerHelp: 0.4, racingLine: 'full', damage: false } },
  { id: 'some', label: 'Some help', help: 'Automatic gears and braking markers. Otherwise the car as its maker built it.', set: { abs: 'factory', tc: 'factory', stability: false, autoGears: true, autoClutch: true, steerHelp: 0, racingLine: 'corners', damage: true } },
  { id: 'none', label: 'Leave it to me', help: 'You change gear, there is no line, and only the aids the real car has.', set: { abs: 'factory', tc: 'factory', stability: false, autoGears: false, autoClutch: true, steerHelp: 0, racingLine: 'off', damage: true } },
];
export const aidLevel = (a: Assists): AidLevel | null => AID_LEVELS.find(l => (Object.keys(l.set) as (keyof typeof l.set)[]).every(k => l.set[k] === a[k]))?.id ?? null;
