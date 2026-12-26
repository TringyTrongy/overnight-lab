// Every write to the page goes through here, and only happens when the value changed. `stats` lets tests and the dev page count them.
export const stats = { writes: 0, draws: 0 };
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: Node | null, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (parent) parent.appendChild(e); return e;
}
/** Text that is formatted and written only when its key changes. */
export class Cell {
  readonly el: HTMLElement; private k = NaN; private v: string;
  constructor(el: HTMLElement) { this.el = el; this.v = el.textContent ?? ''; }
  /** `key` is the value already rounded to what is shown; `f` must be a constant function, not a fresh closure. */
  num(key: number, f: (key: number) => string): void { if (key === this.k) return; this.k = key; this.put(f(key)); }
  str(s: string): void { this.k = NaN; this.put(s); }
  private put(s: string): void { if (s === this.v) return; this.v = s; this.el.textContent = s; stats.writes++; }
}
/** A class that is on or off. */
export class Flag {
  private readonly el: Element; private readonly cls: string; private v = false;
  constructor(el: Element, cls: string) { this.el = el; this.cls = cls; }
  set(on: boolean): void { if (on === this.v) return; this.v = on; this.el.classList.toggle(this.cls, on); stats.writes++; }
  get on(): boolean { return this.v; }
}
/** One of several exclusive states, written as data-<name>. */
export class State {
  private readonly el: HTMLElement; private readonly name: string; private v: string | null = null;
  constructor(el: HTMLElement, name: string) { this.el = el; this.name = name; }
  set(v: string): void { if (v === this.v) return; this.v = v; this.el.setAttribute('data-' + this.name, v); stats.writes++; }
}
/** Moves or stretches an element with a transform. Values are compared after rounding, so jitter below a third of a pixel costs nothing. */
export class Mover {
  private readonly el: HTMLElement; private a = NaN; private b = NaN; private sx = NaN;
  constructor(el: HTMLElement) { this.el = el; }
  to(x: number, y: number): void { x = Math.round(x * 3) / 3; y = Math.round(y * 3) / 3; if (x === this.a && y === this.b) return; this.a = x; this.b = y; this.el.style.transform = `translate(${x}px,${y}px)`; stats.writes++; }
  scaleX(f: number): void { f = Math.round(f * 500) / 500; if (f === this.sx) return; this.sx = f; this.el.style.transform = `scaleX(${f})`; stats.writes++; }
}
export class Style {
  private readonly el: HTMLElement; private readonly prop: string; private v = '';
  constructor(el: HTMLElement, prop: string) { this.el = el; this.prop = prop; }
  set(v: string): void { if (v === this.v) return; this.v = v; this.el.style.setProperty(this.prop, v); stats.writes++; }
}
/** A canvas drawn in HUD units (1 unit = 1/1080 of the reference height), sharp at any pixel ratio. */
export class Surface2D {
  readonly canvas: HTMLCanvasElement; readonly g: CanvasRenderingContext2D; readonly w: number; hgt: number; u = 1; private k = 0;
  constructor(parent: HTMLElement, w: number, hgt: number, cls = '') { this.canvas = h('canvas', cls, parent); this.g = this.canvas.getContext('2d')!; this.w = w; this.hgt = hgt; }
  size(u: number, dpr: number): boolean {
    const k = u * dpr; if (k === this.k) return false; this.k = k; this.u = u;
    this.canvas.width = Math.round(this.w * k); this.canvas.height = Math.round(this.hgt * k); this.canvas.style.width = this.w * u + 'px'; this.canvas.style.height = this.hgt * u + 'px'; return true;
  }
  setHeight(hgt: number, dpr: number): void { if (hgt === this.hgt) return; this.hgt = hgt; this.k = 0; this.size(this.u, dpr); }
  begin(): CanvasRenderingContext2D { const g = this.g; g.setTransform(this.k, 0, 0, this.k, 0, 0); g.clearRect(0, 0, this.w, this.hgt); stats.draws++; return g; }
}
/** Canvas fonts, cached by size so no string is built per frame. Never below 13 real pixels. */
const fonts = new Map<number, string>();
export function font(units: number, u: number, weight = 600, stretch: 'condensed' | 'normal' | 'expanded' | 'extra-condensed' = 'condensed'): string {
  const px = Math.max(units, 13 / u), key = Math.round(px * 50) * 100 + (weight / 100) * 10 + (stretch === 'condensed' ? 0 : stretch === 'normal' ? 1 : stretch === 'expanded' ? 2 : 3); let f = fonts.get(key);
  if (!f) fonts.set(key, (f = `${weight} ${stretch} ${px.toFixed(2)}px "Saira Variable", Saira, sans-serif`)); return f;
}
/** Small integers as text without building strings each frame. */
const ints: string[] = []; for (let i = 0; i < 1600; i++) ints.push('' + i);
export const intText = (n: number): string => { n = Math.round(n); return n >= 0 && n < 1600 ? ints[n] : '' + n; };
