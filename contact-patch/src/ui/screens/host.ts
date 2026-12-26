import type { AppApi } from '../../app/api';
import type { ActionId } from '../../input/index';
import type { Params, Screen, Ui, UiAction } from '../types';
import { h, plate } from '../kit/index';
/** What the HUD, telemetry and editor modules return. See docs/ui.md. */
export interface HostedModule { update(dt: number): void; handle(action: ActionId): boolean | void; dispose(): void }
type Make = (root: HTMLElement, app: AppApi, params?: Params) => HostedModule;
const FILES = import.meta.glob(['../hud/index.ts', '../telemetry/index.ts', '../editor/index.ts']) as Record<string, () => Promise<Record<string, unknown>>>;
const NAMES = { hud: ['../hud/index.ts', 'createHud', 'Heads-up display'], telemetry: ['../telemetry/index.ts', 'createTelemetryScreen', 'Telemetry'], editor: ['../editor/index.ts', 'createEditor', 'Track editor'] } as const;
const ACTION: Record<UiAction, ActionId> = { up: 'uiUp', down: 'uiDown', left: 'uiLeft', right: 'uiRight', select: 'uiSelect', back: 'uiBack', nextTab: 'uiNextTab', prevTab: 'uiPrevTab' };
export const moduleScreen = (id: keyof typeof NAMES) => (ui: Ui): Screen & { raw(a: ActionId): boolean } => {
  const [file, fn, title] = NAMES[id], el = h('div', { style: { position: 'absolute', inset: '0' }, 'aria-label': title }); let mod: HostedModule | null = null, gone = false;
  const fail = (why: string) => { if (id === 'hud') { console.error('HUD:', why); return; } el.replaceChildren(h('div', { class: 'cp-screen cp-first' }, h('div', { class: 'cp-board cp-firstcard' }, h('h1', { class: 'cp-title' }, title), h('p', { class: 'cp-dim' }, why), h('div', { class: 'cp-actions' }, plate('Back', () => ui.back(), { first: true }))))); el.querySelector<HTMLElement>('button')?.focus(); };
  const load = FILES[file]; if (!load) fail('This part of the game is missing from this build.');
  else load().then(m => { if (gone) return; const make = m[fn] as Make | undefined; if (typeof make !== 'function') throw new Error(`${fn} is missing`); mod = make(el, ui.app, ui.params); if (id !== 'hud' && !el.contains(document.activeElement)) { const f = el.querySelector<HTMLElement>('[data-first],[autofocus],button:not(:disabled),[tabindex="0"]'); f?.focus({ preventScroll: true }); } }).catch(e => { console.error(e); if (!gone) fail('This screen could not open. Reload the page and try again; your saved data is safe.'); });
  return { el, update: dt => mod?.update(dt), handle: a => mod?.handle(ACTION[a]) === true, raw: a => mod?.handle(a) === true, dispose() { gone = true; mod?.dispose(); mod = null; } };
};
