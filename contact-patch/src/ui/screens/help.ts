// Short explanations for people who are new to this: how to read the tyres, and which button does what right now.
import type { Ui } from '../types';
import type { ActionId } from '../../input/index';
import { h, plate, svg, type Child } from '../kit/index';
import { key } from './frame';

const U = 'cp-tyre';
/** One contact patch, front view: width = footprint, colour = temperature. */
const patch = (o: { heat?: string; size?: number; shape?: 'flat' | 'middle' | 'edges'; line?: boolean; streak?: boolean; still?: boolean }): SVGElement => {
  const w = 26 * (o.size ?? 1), ht = 34 * (o.size ?? 1), x = 36 - w / 2, y = 27 - ht / 2, b = o.shape === 'middle' ? 7 : o.shape === 'edges' ? -6 : 0, d = `M${x} ${y}Q36 ${y - b} ${x + w} ${y}V${y + ht}Q36 ${y + ht + b} ${x} ${y + ht}Z`;
  return svg('svg', { viewBox: '16 2 40 50', class: U, 'aria-hidden': 'true' }, o.streak ? [-9, -3, 4, 9].map((k, i) => svg('path', { d: `M${36 + k} ${y + ht + 1}V${50 - (i % 2) * 5}`, stroke: 'currentColor', 'stroke-width': 1.6, opacity: 0.6 })) : null,
    svg('path', { d, fill: o.heat ?? 'var(--cp-work)' }), [0.3, 0.7].map(k => svg('path', { d: `M${x} ${y + ht * k}h${w}`, stroke: 'var(--cp-board)', 'stroke-width': 2 })), o.line ? svg('path', { d, fill: 'none', stroke: 'var(--cp-ink)', 'stroke-width': 2.4 }) : null);
};
export const TYRE_WORDS: { name: string; text: (safe: boolean) => string; draw: () => SVGElement[] }[] = [
  { name: 'Colour is temperature', text: s => `Cold tyres slide early. ${s ? 'Pale blue' : 'Green'} is where they grip best. Yellow is a warning, ${s ? 'orange' : 'red'} is overheated: steer and brake more gently for half a lap.`, draw: () => ['cold', 'work', 'warm', 'hot'].map(c => patch({ heat: `var(--cp-${c})`, size: 0.86 })) },
  { name: 'Size is weight', text: () => 'The more load a tyre carries, the bigger its patch and the more it can do. Braking moves weight to the front, turning moves it to the outside.', draw: () => [patch({ size: 0.62 }), patch({ size: 1.12 })] },
  { name: 'A light outline means the limit', text: () => 'The tyre is giving all it has. Ask for more and it slides, leaving streaks behind it.', draw: () => [patch({ line: true }), patch({ line: true, streak: true })] },
  { name: 'Shape is pressure', text: () => 'Bulging in the middle: too much air. Hollow in the middle: too little. Change it in the garage.', draw: () => [patch({ shape: 'middle' }), patch({ shape: 'edges' })] },
];
export function tyreHelp(ui: Ui): void {
  const el = h('div', { class: 'cp-dialog cp-wide', role: 'dialog', 'aria-label': 'How to read the tyres' }, h('h2', { class: 'cp-title' }, 'How to read the tyres'), h('p', { class: 'cp-dim cp-prose' }, 'The four shapes on screen are your contact patches: the only parts of the car that touch the road, seen from above.'),
    h('dl', { class: 'cp-tyrelist' }, TYRE_WORDS.map(t => h('div', null, h('dd', { class: 'cp-tyrepics' }, t.draw()), h('div', null, h('dt', { class: 'cp-h3' }, t.name), h('dd', { class: 'cp-dim' }, t.text(ui.app.settings.value.display.colourSafe)))))), h('p', { class: 'cp-small cp-dim' }, 'The bar on the outer side of each tyre is the tread that is left, the one on the inner side is the brake disc.'), h('div', { class: 'cp-actions' }, plate('Close', () => close(), { first: true })));
  const close = ui.openLayer(el, () => close());
}

/** A row that starts or ends VR. It stays hidden until the browser says it can. */
export function vrButton(ui: Ui, make: (label: string, run: () => void) => HTMLElement, found?: (ok: boolean) => void): HTMLElement {
  const { vr } = ui.app, box = h('div', { hidden: true }), go = () => { if (vr.active) vr.exit(); else vr.enter().catch(e => ui.toast(e instanceof Error && e.message ? e.message : 'The headset did not start. Check that it is connected and awake.', true)); };
  vr.supported().then(ok => { box.hidden = !ok; if (ok) box.replaceChildren(make(vr.active ? 'Leave VR' : 'Enter VR', go)); found?.(ok); }, () => found?.(false)); return box;
}

/** The controls that matter for a first lap, named for whatever the player used last. */
export function controlStrip(ui: Ui): HTMLElement {
  const el = h('ul', { class: 'cp-controls', 'aria-label': 'Controls' }), i = ui.app.input; let last = '';
  const draw = () => {
    last = i.lastUsed; const kb = last === 'keyboard', manual = !ui.app.settings.value.assists.autoGears, L: [string, ActionId[]][] = [['Throttle', ['throttle']], ['Brake', ['brake']], ['Steer', kb ? ['steerLeft', 'steerRight'] : ['steer']], ...(manual ? ([['Gears', ['shiftDown', 'shiftUp']]] as [string, ActionId[]][]) : []), ['Camera', ['camera']], ...(ui.session?.config.kind === 'race' ? ([['Pit stop', ['pit']]] as [string, ActionId[]][]) : []), ['Back on the road', ['reset']], ['Pause', ['pause']]];
    el.replaceChildren(...L.map(([name, a]) => { const keys = a.map(x => key(ui, x)).filter(k => !k.hidden); return keys.length ? h('li', null, keys.map((k, n) => [n ? ' ' : null, k]) as Child, h('span', { class: 'cp-dim' }, name)) : null; }).filter((x): x is HTMLLIElement => !!x));
  };
  draw(); return Object.assign(el, { refresh() { if (i.lastUsed !== last) draw(); } });
}
