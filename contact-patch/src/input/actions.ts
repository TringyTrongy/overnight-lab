import type { ActionId } from './index';

/** `axis`: signed -1..1. `analog`: 0..1. `button`: on or off. */
export type ActionKind = 'axis' | 'analog' | 'button';
/** Two bindings only clash inside one group: the menus and the car never listen at the same time. */
export type ActionGroup = 'drive' | 'ui';
export interface ActionInfo { id: ActionId; label: string; kind: ActionKind; group: ActionGroup }

const row = (id: ActionId, label: string, kind: ActionKind = 'button', group: ActionGroup = 'drive'): ActionInfo => ({ id, label, kind, group });
export const ACTIONS: readonly ActionInfo[] = [
  row('steer', 'Steering', 'axis'), row('steerLeft', 'Steer left', 'analog'), row('steerRight', 'Steer right', 'analog'),
  row('throttle', 'Throttle', 'analog'), row('brake', 'Brake', 'analog'), row('clutch', 'Clutch', 'analog'), row('handbrake', 'Handbrake', 'analog'),
  row('shiftUp', 'Shift up'), row('shiftDown', 'Shift down'),
  row('gear1', '1st gear'), row('gear2', '2nd gear'), row('gear3', '3rd gear'), row('gear4', '4th gear'), row('gear5', '5th gear'), row('gear6', '6th gear'), row('gear7', '7th gear'), row('gearR', 'Reverse gear'),
  row('camera', 'Change camera'), row('lookBack', 'Look back'), row('lookLeft', 'Look left', 'analog'), row('lookRight', 'Look right', 'analog'),
  row('pause', 'Pause'), row('reset', 'Put car back on track'), row('pit', 'Request pit stop'), row('pitLimiter', 'Pit limiter'),
  row('headlights', 'Headlights'), row('wipers', 'Wipers'), row('biasUp', 'Brake bias forward'), row('biasDown', 'Brake bias rearward'),
  row('tcUp', 'Traction control up'), row('tcDown', 'Traction control down'), row('absUp', 'ABS up'), row('absDown', 'ABS down'), row('recenterVr', 'Recentre VR view'),
  row('uiUp', 'Menu up', 'button', 'ui'), row('uiDown', 'Menu down', 'button', 'ui'), row('uiLeft', 'Menu left', 'button', 'ui'), row('uiRight', 'Menu right', 'button', 'ui'),
  row('uiSelect', 'Menu select', 'button', 'ui'), row('uiBack', 'Menu back', 'button', 'ui'), row('uiNextTab', 'Next tab', 'button', 'ui'), row('uiPrevTab', 'Previous tab', 'button', 'ui'),
];
const byId = new Map<string, ActionInfo>(ACTIONS.map(a => [a.id, a]));
export const actionInfo = (id: ActionId): ActionInfo => byId.get(id)!;
export const isAction = (id: string): id is ActionId => byId.has(id);
export const REPEATING: ReadonlySet<ActionId> = new Set<ActionId>(['uiUp', 'uiDown', 'uiLeft', 'uiRight', 'uiNextTab', 'uiPrevTab']);
export const GEARS: readonly (readonly [ActionId, number])[] = [['gear1', 1], ['gear2', 2], ['gear3', 3], ['gear4', 4], ['gear5', 5], ['gear6', 6], ['gear7', 7], ['gearR', -1]];
