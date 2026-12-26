import { clamp } from '../../core/math';
import { h, svg, type Child } from './dom';

export const icon = (d: string) => svg('svg', { viewBox: '0 0 12 12', 'aria-hidden': 'true' }, svg('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'square' }));
export const ARROW_L = 'M8 2 4 6l4 4', ARROW_R = 'M4 2l4 4-4 4';
let ids = 0; export const uid = (p = 'cp') => `${p}${++ids}`;

export interface PlateOpts { big?: boolean; quiet?: boolean; first?: boolean; disabled?: boolean; key?: string; title?: string }
export const plate = (label: Child, run: () => void, o: PlateOpts = {}): HTMLButtonElement => h('button', { type: 'button', class: `cp-plate cp-f${o.big ? ' cp-big' : ''}${o.quiet ? ' cp-quiet' : ''}`, onclick: run, disabled: o.disabled, 'data-first': o.first, 'data-key': o.key ?? (typeof label === 'string' ? label : undefined), title: o.title }, label);

export interface RowOpts { title: string; sub?: Child; meta?: Child; selected?: boolean; key: string; first?: boolean; disabled?: boolean; onSelect: () => void; onFocus?: () => void; lead?: Child }
/** One plate in a list of choices. */
export function row(o: RowOpts): HTMLButtonElement {
  return h('button', { type: 'button', class: 'cp-row cp-f', 'aria-pressed': o.selected === undefined ? undefined : String(o.selected), 'aria-disabled': o.disabled ? 'true' : undefined, 'data-key': o.key, 'data-first': o.first, onclick: o.onSelect, onfocus: o.onFocus, style: o.lead ? { 'grid-template-columns': 'auto minmax(0, 1fr) auto' } : undefined }, o.lead ? h('span', null, o.lead) : null, h('span', { style: { 'min-width': '0' } }, h('b', null, o.title), o.sub ? h('small', null, o.sub) : null), o.meta ? h('span.cp-meta', null, o.meta) : null);
}
const label = (id: string, name: string, help?: Child) => h('span', null, h('span.cp-lab', { id }, name), help ? h('small', { id: id + 'h' }, help) : null);

export interface FieldBase { label: string; help?: Child; key?: string; disabled?: boolean; first?: boolean }
export type Field<T> = HTMLElement & { set(v: T): void };
/** Left and right step through named options. Pressing select also steps on, and wraps. */
export function choice<T>(o: FieldBase & { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }): Field<T> {
  const id = uid(); let i = Math.max(0, o.options.findIndex(x => x.value === o.value)); const text = h('span'), L = h('span.cp-arrow', null, icon(ARROW_L)), R = h('span.cp-arrow', null, icon(ARROW_R));
  const show = () => { const c = o.options[i]; text.textContent = c?.label ?? ''; el.setAttribute('aria-valuenow', String(i)); el.setAttribute('aria-valuetext', c?.label ?? ''); L.classList.toggle('cp-end', i === 0); R.classList.toggle('cp-end', i === o.options.length - 1); };
  const to = (k: number) => { if (o.disabled || k === i || !o.options[k]) return; i = k; show(); o.onChange(o.options[i].value); };
  const el = h('div', { class: 'cp-field cp-f', role: 'slider', tabindex: 0, 'aria-labelledby': id, 'aria-describedby': o.help ? id + 'h' : undefined, 'aria-valuemin': 0, 'aria-valuemax': o.options.length - 1, 'aria-disabled': o.disabled ? 'true' : undefined, 'data-key': o.key ?? o.label, 'data-first': o.first,
    onclick: (e: MouseEvent) => { const t = e.target as Node; if (L.contains(t)) to(i - 1); else if (R.contains(t)) to(i + 1); else if (!e.detail || text.contains(t)) to((i + 1) % o.options.length); },
    'onui-nav': (e: CustomEvent) => { if (e.detail === 'left' || e.detail === 'right') { e.preventDefault(); to(clamp(i + (e.detail === 'left' ? -1 : 1), 0, o.options.length - 1)); } } },
    label(id, o.label, o.help), h('span.cp-ctl', null, h('span.cp-choice', null, L, text, R))) as unknown as Field<T>;
  el.set = v => { const k = o.options.findIndex(x => x.value === v); if (k >= 0) { i = k; show(); } }; show(); return el;
}
/** A slider. `mark` draws a tick where the baseline is. Hold left or right to move faster. */
export function range(o: FieldBase & { min: number; max: number; step: number; value: number; format?: (v: number) => string; mark?: number; onChange: (v: number) => void }): Field<number> {
  const id = uid(), dec = Math.max(0, Math.ceil(-Math.log10(o.step) - 1e-9)) + 1, bar = h('i'), knob = h('b'), val = h('span.cp-val'), pct = (v: number) => clamp((v - o.min) / (o.max - o.min || 1), 0, 1) * 100, origin = o.mark !== undefined ? pct(o.mark) : 0;
  let v = o.value, run = 0, lastT = 0; const track = h('span.cp-track', null, o.mark !== undefined ? h('u', { style: { left: origin + '%' } }) : null, bar, knob);
  const show = () => { const p = pct(v); knob.style.left = p + '%'; bar.style.left = Math.min(p, origin) + '%'; bar.style.width = Math.abs(p - origin) + '%'; val.textContent = o.format ? o.format(v) : String(v); el.setAttribute('aria-valuenow', String(v)); el.setAttribute('aria-valuetext', val.textContent); };
  const to = (n: number) => { if (o.disabled) return; n = Number(clamp(o.min + Math.round((n - o.min) / o.step) * o.step, o.min, o.max).toFixed(dec)); if (n === v) return; v = n; show(); o.onChange(v); };
  const at = (e: PointerEvent) => { const r = track.getBoundingClientRect(); to(o.min + clamp((e.clientX - r.left) / r.width, 0, 1) * (o.max - o.min)); };
  track.addEventListener('pointerdown', e => { if (o.disabled) return; track.setPointerCapture(e.pointerId); at(e); }); track.addEventListener('pointermove', e => { if (track.hasPointerCapture(e.pointerId)) at(e); });
  const el = h('div', { class: 'cp-field cp-f', role: 'slider', tabindex: 0, 'aria-labelledby': id, 'aria-describedby': o.help ? id + 'h' : undefined, 'aria-valuemin': o.min, 'aria-valuemax': o.max, 'aria-disabled': o.disabled ? 'true' : undefined, 'data-key': o.key ?? o.label, 'data-first': o.first,
    'onui-nav': (e: CustomEvent) => { if (e.detail !== 'left' && e.detail !== 'right') return; e.preventDefault(); const now = performance.now(); run = now - lastT < 160 ? run + 1 : 0; lastT = now; const n = (o.max - o.min) / o.step, k = run > 8 ? Math.max(1, Math.round(n / 25)) : 1; to(v + (e.detail === 'left' ? -1 : 1) * o.step * k); } },
    label(id, o.label, o.help), h('span.cp-ctl', null, track, val)) as unknown as Field<number>;
  el.set = n => { v = n; show(); }; show(); return el;
}
export function toggle(o: FieldBase & { value: boolean; on?: string; off?: string; onChange: (v: boolean) => void }): Field<boolean> {
  let v = o.value; const a = h('span', null, o.off ?? 'Off'), b = h('span', null, o.on ?? 'On'), id = uid(); const show = () => { a.className = v ? '' : 'on'; b.className = v ? 'on' : ''; el.setAttribute('aria-checked', String(v)); };
  const to = (n: boolean) => { if (o.disabled || n === v) return; v = n; show(); o.onChange(v); };
  const el = h('button', { type: 'button', class: 'cp-field cp-field-inline cp-f', role: 'switch', 'aria-labelledby': id, 'aria-describedby': o.help ? id + 'h' : undefined, 'aria-disabled': o.disabled ? 'true' : undefined, 'data-key': o.key ?? o.label, 'data-first': o.first, style: { 'grid-template-columns': 'minmax(0, 1fr) auto' }, onclick: () => to(!v), 'onui-nav': (e: CustomEvent) => { if ((e.detail === 'left' || e.detail === 'right') && (e.detail === 'right') !== v) { e.preventDefault(); to(!v); } } }, label(id, o.label, o.help), h('span.cp-ctl', null, h('span.cp-switch', null, a, b))) as unknown as Field<boolean>;
  el.set = n => { v = n; show(); }; show(); return el;
}
export function textField(o: { label: string; value: string; max?: number; placeholder?: string; key?: string; first?: boolean; onChange: (v: string) => void; onEnter?: () => void }): HTMLElement & { input: HTMLInputElement } {
  const input = h('input', { class: 'cp-input cp-f', type: 'text', maxlength: o.max ?? 40, placeholder: o.placeholder, autocomplete: 'off', spellcheck: 'false', value: o.value, 'data-key': o.key ?? o.label, 'data-first': o.first, oninput: () => o.onChange(input.value) }) as HTMLInputElement;
  // Not a <form>: a sandboxed page without allow-forms swallows its submit event
  const f = h('div', { class: 'cp-labelled', 'onui-enter': () => o.onEnter?.() }, h('label', { class: 'cp-labelled' }, h('span', null, o.label), input)) as unknown as HTMLElement & { input: HTMLInputElement }; f.input = input; return f;
}
export function tabs<T extends string>(items: { id: T; label: string }[], value: T, onChange: (id: T) => void): HTMLElement & { step(k: number): void; set(id: T): void } {
  let cur = value; const bs = items.map(t => h('button', { type: 'button', role: 'tab', class: 'cp-tab cp-f', 'data-key': 'tab-' + t.id, onclick: () => to(t.id) }, t.label));
  const show = () => bs.forEach((b, i) => { b.setAttribute('aria-selected', String(items[i].id === cur)); if (items[i].id === cur) b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); });
  const to = (id: T) => { if (id === cur) return; cur = id; show(); onChange(id); }; const el = h('div', { class: 'cp-tabs', role: 'tablist', 'data-group': 'any' }, bs) as unknown as HTMLElement & { step(k: number): void; set(id: T): void };
  el.step = k => to(items[(items.findIndex(t => t.id === cur) + k + items.length) % items.length].id); el.set = id => { cur = id; show(); }; show(); return el;
}
/** Numerals in slots, like cards on a pit board. */
export function slots(text: string, size?: string): HTMLElement {
  return h('span', { class: 'cp-slots', role: 'img', 'aria-label': text, style: size ? { 'font-size': size } : undefined }, [...text].map(c => h('i', { class: /[.:,'’]/.test(c) ? 'p' : /\s/.test(c) ? 's' : undefined, 'aria-hidden': 'true' }, c === ' ' ? '\u00a0' : c)));
}
export const patches = (size = '1.6rem', heat?: (string | null)[]) => h('span', { class: 'cp-patches', style: { 'font-size': size }, 'aria-hidden': 'true' }, [0, 1, 2, 3].map(i => h('i', { style: heat?.[i] ? { background: heat[i]! } : undefined })));
export const stats = (list: [string, Child, string?][]) => h('dl', { class: 'cp-stats' }, list.map(([k, v, u]) => h('div', { class: 'cp-stat' }, h('dt', null, k), h('dd', null, v, u ? h('small', null, ' ' + u) : null))));
export const PAINTS: [string, string][] = [['Chalk', '#dcd9cf'], ['Silver', '#a9afb2'], ['Graphite', '#454b50'], ['Matt black', '#1b1e20'], ['Signal red', '#b3261c'], ['Rust', '#96502f'], ['Ochre', '#c9942b'], ['Citrus', '#cfc53a'], ['Moss', '#51663a'], ['Pine', '#1f4a3c'], ['Lagoon', '#1c7280'], ['Storm blue', '#2f4a6b'], ['Cobalt', '#2346a8'], ['Heather', '#6b5a86'], ['Plum', '#5a2440'], ['Rose', '#c47a86']];
export function swatches(value: string, onChange: (hex: string) => void): HTMLElement {
  const known = PAINTS.some(p => p[1] === value.toLowerCase()), list: [string, string][] = known ? PAINTS : [['Current', value], ...PAINTS];
  const bs = list.map(([n, c]) => h('button', { type: 'button', class: 'cp-swatch cp-f', title: n, 'aria-label': n, 'data-key': 'paint-' + c, 'aria-pressed': String(c === value.toLowerCase() || c === value), onclick: () => { bs.forEach((b, i) => b.setAttribute('aria-pressed', String(list[i][1] === c))); onChange(c); } }, h('i', { style: { background: c } })));
  return h('div', { class: 'cp-swatches', role: 'group', 'aria-label': 'Paint' }, bs);
}
