// The only way UI makes elements. Children are always text nodes or elements, so names and codes typed by people can never become HTML.
export type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown> | null | undefined;
function put(el: Element, c: Child): void { if (c === null || c === undefined || c === false) return; if (Array.isArray(c)) { for (const x of c) put(el, x); return; } el.append(c instanceof Node ? c : document.createTextNode(String(c))); }
function props(el: Element, p: Props): void {
  for (const k in p) {
    const v = p[k]; if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'style') { for (const s in v as Record<string, string>) (el as HTMLElement).style.setProperty(s, (v as Record<string, string>)[s]); }
    else if (k === 'value') (el as HTMLInputElement).value = String(v);
    else if (k.startsWith('aria-')) el.setAttribute(k, String(v));
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}
const parse = (t: string) => { const [tag, ...cls] = t.split('.'); return { tag: tag || 'div', cls: cls.join(' ') }; };
/** h('button.cp-plate', { onclick }, 'Start') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, p?: Props, ...c: Child[]): HTMLElementTagNameMap[K];
export function h(tag: string, p?: Props, ...c: Child[]): HTMLElement;
export function h(tag: string, p?: Props, ...c: Child[]): HTMLElement { const { tag: t, cls } = parse(tag), el = document.createElement(t); if (cls) el.className = cls; props(el, p); put(el, c); return el; }
export function svg(tag: string, p?: Props, ...c: Child[]): SVGElement { const { tag: t, cls } = parse(tag), el = document.createElementNS('http://www.w3.org/2000/svg', t); if (cls) el.setAttribute('class', cls); props(el, p); put(el, c); return el; }
export function fill(el: Element, ...c: Child[]): void { el.replaceChildren(); put(el, c); }
/** Rebuilds a part of a screen, keeping focus (by data-key) and scroll where they were. */
export function rebuild(el: HTMLElement, ...c: Child[]): void {
  const a = document.activeElement as HTMLElement | null, key = a && el.contains(a) ? a.dataset.key : undefined, had = !!a && el.contains(a);
  const tops = [...el.querySelectorAll<HTMLElement>('[data-scroll]')].map(e => [e.dataset.scroll!, e.scrollTop] as const), own = el.scrollTop;
  fill(el, ...c); el.scrollTop = own; for (const [k, t] of tops) { const e = el.querySelector<HTMLElement>(`[data-scroll="${CSS.escape(k)}"]`); if (e) e.scrollTop = t; }
  if (had) { const t = (key && el.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]:not(:disabled)`)) || el.querySelector<HTMLElement>('.cp-f:not(:disabled)'); t?.focus({ preventScroll: true }); }
}
/** Ask the frame to change screen from anywhere inside it (HUD, telemetry and editor use this). */
export const goTo = (from: Element, screen: string, params?: Record<string, unknown>) => from.dispatchEvent(new CustomEvent('ui-go', { bubbles: true, detail: { screen, params } }));
export const goBack = (from: Element) => from.dispatchEvent(new CustomEvent('ui-go', { bubbles: true, detail: { screen: null } }));
