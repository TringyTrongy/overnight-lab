// Moves focus around any screen by looking at where things are, so keyboard, pad and wheel buttons all reach every control.
import type { UiAction } from '../types';
export interface Box { left: number; top: number; right: number; bottom: number }
export type Dir = 'up' | 'down' | 'left' | 'right';
/** Pure: index of the best candidate in a direction, or -1. Lower cost wins: distance along the way, plus a heavier price for being off to the side. */
export function pickNext(from: Box, list: readonly Box[], dir: Dir, extra?: readonly number[]): number {
  let best = -1, bc = Infinity; const vert = dir === 'up' || dir === 'down', sgn = dir === 'down' || dir === 'right' ? 1 : -1;
  const a0 = vert ? from.top : from.left, a1 = vert ? from.bottom : from.right, c0 = vert ? from.left : from.top, c1 = vert ? from.right : from.bottom, am = (a0 + a1) / 2, cm = (c0 + c1) / 2;
  for (let i = 0; i < list.length; i++) {
    const b = list[i], b0 = vert ? b.top : b.left, b1 = vert ? b.bottom : b.right, d0 = vert ? b.left : b.top, d1 = vert ? b.right : b.bottom, bm = (b0 + b1) / 2;
    if ((bm - am) * sgn <= 1) continue;
    const gap = sgn > 0 ? b0 - a1 : a0 - b1; if (gap < -Math.min(a1 - a0, b1 - b0) * 0.5) continue;
    const side = Math.max(0, d0 - c1, c0 - d1), overlap = side === 0;
    // Sideways moves must land roughly level; vertical moves may drift further
    const cost = Math.max(0, gap) + side * (vert ? 2.2 : 4) + (overlap ? 0 : vert ? 30 : 90) + Math.abs((d0 + d1) / 2 - cm) * (vert ? 0.06 : 0.35) + (extra?.[i] ?? 0);
    if (cost < bc) { bc = cost; best = i; }
  }
  return best;
}
const SEL = 'button,a[href],input,select,textarea,[tabindex]';
export function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(SEL)].filter(e => !(e as HTMLButtonElement).disabled && e.tabIndex >= 0 && !e.closest('[inert],[hidden]') && e.getClientRects().length > 0 && e.getAttribute('aria-hidden') !== 'true' && getComputedStyle(e).visibility !== 'hidden');
}
function clipOf(e: HTMLElement, root: HTMLElement): HTMLElement | null { for (let p = e.parentElement; p && p !== root.parentElement; p = p.parentElement) { const o = getComputedStyle(p); if (/(auto|scroll)/.test(o.overflowY + o.overflowX)) return p; } return null; }
const memory = new WeakMap<Element, HTMLElement>();
export function remember(e: Element | null): void { const g = e?.closest('[data-group]'); if (g) memory.set(g, e as HTMLElement); }
/** The next element in a direction, or null at an edge. */
export function nextFocus(root: HTMLElement, from: HTMLElement, dir: Dir): HTMLElement | null {
  const all = focusables(root).filter(e => e !== from && !e.contains(from)); const clip = clipOf(from, root);
  const extra = all.map(e => { const c = clipOf(e, root); if (!c || c === clip) return 0; const r = e.getBoundingClientRect(), k = c.getBoundingClientRect(); return r.bottom < k.top + 4 || r.top > k.bottom - 4 || r.right < k.left + 4 || r.left > k.right - 4 ? 5000 : 0; });
  const i = pickNext(from.getBoundingClientRect(), all.map(e => e.getBoundingClientRect()), dir, extra); if (i < 0) return null; const to = all[i];
  const g = to.closest('[data-group]'); if (g && !g.contains(from) && (dir === 'left' || dir === 'right' || g.getAttribute('data-group') === 'any')) { const m = memory.get(g); if (m && g.contains(m) && all.includes(m)) return m; const s = g.querySelector<HTMLElement>('[aria-pressed=true],[aria-selected=true]'); if (s && all.includes(s)) return s; }
  return to;
}
/** Where a direction leads. Below the last control of a column the next column follows, so everything can be reached even past sliders that keep left and right. */
export function stepFocus(root: HTMLElement, from: HTMLElement, dir: Dir): HTMLElement | null {
  const n = nextFocus(root, from, dir); if (n || dir === 'left' || dir === 'right') return n; const all = focusables(root), i = all.indexOf(from); return i < 0 ? all[0] ?? null : all[i + (dir === 'down' ? 1 : -1)] ?? null;
}
export function focusOn(e: HTMLElement | null | undefined): boolean { if (!e) return false; e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); remember(e); return document.activeElement === e; }
export function focusFirst(root: HTMLElement): boolean { return focusOn(root.querySelector<HTMLElement>('[data-first]:not(:disabled)') ?? root.querySelector<HTMLElement>('.cp-main [aria-pressed=true]:not(:disabled)') ?? root.querySelector<HTMLElement>('.cp-main .cp-f:not(:disabled)') ?? focusables(root)[0]); }
export const isText = (e: Element | null): e is HTMLInputElement | HTMLTextAreaElement => !!e && (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !/^(button|checkbox|radio|range|color|file)$/.test((e as HTMLInputElement).type)));
/** Default meaning of an action inside `root`. Returns what happened so the frame can play the right sound. */
export function act(root: HTMLElement, a: UiAction): 'move' | 'select' | 'change' | 'edge' | null {
  if (a === 'back' || a === 'nextTab' || a === 'prevTab') return null; const cur = document.activeElement as HTMLElement | null;
  if (!cur || cur === document.body || !root.contains(cur)) { focusFirst(root); return 'move'; }
  if (a === 'select') { if (isText(cur)) { cur.dispatchEvent(new CustomEvent('ui-enter', { bubbles: true })); return 'select'; } cur.click(); return 'select'; }
  if (!cur.dispatchEvent(new CustomEvent('ui-nav', { bubbles: true, cancelable: true, detail: a }))) return 'change';
  if (a === 'left' || a === 'right') { // plain form controls made by other modules
    const k = a === 'right' ? 1 : -1; if (cur instanceof HTMLInputElement && cur.type === 'range') { const b = cur.value; if (k > 0) cur.stepUp(); else cur.stepDown(); if (cur.value !== b) { cur.dispatchEvent(new Event('input', { bubbles: true })); cur.dispatchEvent(new Event('change', { bubbles: true })); } return 'change'; }
    if (cur instanceof HTMLSelectElement) { const i = cur.selectedIndex + k; if (i >= 0 && i < cur.length) { cur.selectedIndex = i; cur.dispatchEvent(new Event('input', { bubbles: true })); cur.dispatchEvent(new Event('change', { bubbles: true })); } return 'change'; }
  }
  const n = stepFocus(root, cur, a as Dir); if (!n) return 'edge'; focusOn(n); return 'move';
}
