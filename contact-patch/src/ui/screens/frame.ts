import type { ActionId } from '../../input/index';
import type { Ui } from '../types';
import { ARROW_L, h, icon, plate, saveFile, type Child } from '../kit/index';

const FALLBACK: Partial<Record<ActionId, string>> = { uiSelect: 'Enter', uiBack: 'Esc', uiNextTab: 'Page down', uiPrevTab: 'Page up', uiLeft: '←', uiRight: '→', uiUp: '↑', uiDown: '↓', pause: 'Esc' };
export const keyText = (ui: Ui, a: ActionId) => ui.app.input.labelFor(a) || (ui.app.input.lastUsed === 'keyboard' ? FALLBACK[a] ?? '' : '');
/** The name of a button on whatever the player used last. The frame keeps it up to date. */
export function key(ui: Ui, a: ActionId): HTMLElement { const t = keyText(ui, a); return h('span', { class: 'cp-key', 'data-action': a, hidden: !t }, t); }
export function refreshKeys(ui: Ui, root: HTMLElement): void { for (const k of root.querySelectorAll<HTMLElement>('.cp-key[data-action]')) { const t = keyText(ui, k.dataset.action as ActionId); k.textContent = t; k.hidden = !t; } }

export interface FrameOpts { title: string; tabs?: (HTMLElement & { step(k: number): void }) | null; right?: Child; cls?: string; adjust?: boolean; back?: boolean; hints?: Child }
/** Top rail, body, bottom rail. The body is a grid whose columns the screen's own class sets. */
export function frame(ui: Ui, o: FrameOpts, ...main: Child[]): HTMLElement & { main: HTMLElement } {
  const m = h('div', { class: 'cp-main ' + (o.cls ?? '') }, main);
  const el = h('section', { class: 'cp-screen', 'aria-label': o.title },
    h('header', { class: 'cp-top' }, o.back === false ? null : h('button', { type: 'button', class: 'cp-back cp-f', 'aria-label': 'Back', 'data-key': 'back', onclick: () => ui.back() }, icon(ARROW_L)), h('h1', { class: 'cp-title' }, o.title), o.tabs, o.right ? h('div', { class: 'cp-right' }, o.right) : null), m,
    h('footer', { class: 'cp-foot cp-foot-keys' }, h('span', null, key(ui, 'uiSelect'), ' Choose'), o.back === false ? null : h('button', { type: 'button', tabindex: -1, onclick: () => ui.back() }, key(ui, 'uiBack'), 'Back'), o.adjust ? h('span', { class: 'cp-adjust', hidden: true }, key(ui, 'uiLeft'), ' ', key(ui, 'uiRight'), ' Adjust') : null, o.tabs ? h('span', null, key(ui, 'uiPrevTab'), ' ', key(ui, 'uiNextTab'), ' Change tab') : null, o.hints)) as unknown as HTMLElement & { main: HTMLElement };
  el.main = m; return el;
}
/** Handles next and previous tab for a screen. */
export const tabKeys = (t: { step(k: number): void }) => (a: string): boolean => { if (a === 'nextTab') t.step(1); else if (a === 'prevTab') t.step(-1); else return false; return true; };

/** Letters for players without a keyboard in reach. Opens when a text box is chosen with a pad or wheel. */
export function keypad(ui: Ui, input: HTMLInputElement): void {
  const show = h('div', { class: 'cp-input', 'aria-live': 'polite' }), write = (v: string) => { input.value = v.slice(0, input.maxLength > 0 ? input.maxLength : 60); input.dispatchEvent(new Event('input', { bubbles: true })); show.textContent = input.value || '\u00a0'; };
  let upper = true; const letters = [...'1234567890QWERTYUIOPASDFGHJKL-ZXCVBNM.\u2019 ']; const keys = letters.map(c => plate(c === ' ' ? 'Space' : c, () => { write(input.value + (upper || /[^A-Z]/.test(c) ? c : c.toLowerCase())); upper = c === ' ' || c === '-'; }, { key: 'k' + c })); const sp = keys[keys.length - 1]; sp.style.gridColumn = 'span 2'; sp.style.fontSize = 'var(--cp-s0)';
  const el = h('div', { class: 'cp-dialog', role: 'dialog', 'aria-label': 'Type with buttons' }, show, h('div', { class: 'cp-keypad' }, keys), h('div', { class: 'cp-actions' }, plate('Delete last', () => write([...input.value].slice(0, -1).join(''))), plate('Done', () => close(), { first: true })));
  const close = ui.openLayer(el, () => close()); write(input.value); upper = !input.value;
}
/** Shows a long code to copy or save. */
export function exportCode(ui: Ui, o: { title: string; body: string; code: string; file: string; what?: string }): void {
  const what = o.what ?? 'Code';
  const area = h('textarea', { class: 'cp-input cp-f', readonly: true, value: o.code, 'aria-label': o.title, onfocus: () => area.select() }) as HTMLTextAreaElement;
  const el = h('div', { class: 'cp-dialog cp-wide', role: 'dialog', 'aria-label': o.title }, h('h2', { class: 'cp-h2' }, o.title), h('p', { class: 'cp-dim' }, o.body), area, h('div', { class: 'cp-actions' },
    plate(`Copy ${what.toLowerCase()}`, async () => { try { await navigator.clipboard.writeText(o.code); ui.toast(`${what} copied`); } catch { area.focus(); area.select(); ui.toast(document.execCommand('copy') ? `${what} copied` : 'The browser blocked copying. Select the text and copy it yourself.', false); } }, { first: true }),
    plate('Save as file', async () => { const hint = await saveFile(o.file, new Blob([o.code], { type: 'text/plain' })); if (hint) ui.toast(`${hint} You can also copy the text.`); }), plate('Close', () => close(), { quiet: true })));
  const close = ui.openLayer(el, () => close());
}
/** Asks for a code. `take` throws an Error with a plain message when the code is no good; the message is shown and the box stays open. */
export function importCode(ui: Ui, o: { title: string; body: string; yes: string; take: (code: string) => unknown }): void {
  const err = h('p', { class: 'cp-error', role: 'alert' }), area = h('textarea', { class: 'cp-input cp-f', 'aria-label': 'Code', placeholder: 'Paste the code here', 'data-first': true, oninput: () => { err.textContent = ''; area.removeAttribute('aria-invalid'); } }) as HTMLTextAreaElement;
  const bad = (m: string) => { err.textContent = m; area.setAttribute('aria-invalid', 'true'); ui.app.uiSound('error'); };
  const go = async () => { const c = area.value.trim(); if (!c) return bad('Paste a code first, or open a saved file.'); try { await o.take(c); close(); } catch (e) { bad(e instanceof Error && e.message ? e.message : 'That code could not be read.'); } };
  const file = h('input', { type: 'file', accept: '.txt,.json,text/plain', hidden: true, onchange: async () => { const f = file.files?.[0]; if (!f) return; if (f.size > 8e6) return bad('That file is too large to be a code.'); area.value = await f.text(); err.textContent = ''; } }) as HTMLInputElement;
  const el = h('div', { class: 'cp-dialog cp-wide', role: 'dialog', 'aria-label': o.title }, h('h2', { class: 'cp-h2' }, o.title), h('p', { class: 'cp-dim' }, o.body), area, err, file, h('div', { class: 'cp-actions' }, plate(o.yes, go),
    plate('Paste', async () => { try { area.value = await navigator.clipboard.readText(); err.textContent = ''; } catch { bad('The browser blocked reading the clipboard. Press Ctrl+V in the box instead.'); } }), plate('Open file', () => file.click()), plate('Cancel', () => close(), { quiet: true })));
  const close = ui.openLayer(el, () => close());
}
