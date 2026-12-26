// The smallest page the HUD can live in, for Node: elements that count what is written to them, and a canvas that only counts strokes.
export const wrote = { text: 0, attr: 0, cls: 0, style: 0, nodes: 0, canvas: 0 };
export const writes = () => wrote.text + wrote.attr + wrote.cls + wrote.style + wrote.nodes;
class FakeStyle { [k: string]: unknown; setProperty() { wrote.style++; } }
const styled = () => new Proxy(new FakeStyle(), { set(t, k, v) { wrote.style++; t[k as string] = v; return true; } });
const ctx2d = (canvas: unknown) => new Proxy({ canvas, measureText: (t: string) => ({ width: t.length * 7 }), createLinearGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get(t, k) { return k in t ? t[k as string] : () => { wrote.canvas++; }; }, set(t, k, v) { t[k as string] = v; return true; } });
export class FakeEl {
  tag: string; children: FakeEl[] = []; parent: FakeEl | null = null; private txt = ''; className = ''; style = styled(); dataset: Record<string, string> = {}; attrs = new Map<string, string>(); clientWidth = 1920; clientHeight = 1080; width = 300; height = 150; tabIndex = 0; type = ''; title = ''; onclick: unknown = null; private readonly cls = new Set<string>(); private g: unknown = null;
  constructor(tag: string) { this.tag = tag; }
  get textContent(): string { return this.txt || this.children.map(c => c.textContent).join(''); } set textContent(v: string) { wrote.text++; this.txt = v; this.children = []; }
  appendChild(c: FakeEl) { wrote.nodes++; c.parent = this; this.children.push(c); return c; } append(...c: FakeEl[]) { c.forEach(x => this.appendChild(x)); } remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); }
  setAttribute(k: string, v: string) { wrote.attr++; this.attrs.set(k, v); } getAttribute(k: string) { return this.attrs.get(k) ?? null; } addEventListener() {} removeEventListener() {} getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; } getContext() { return (this.g ??= ctx2d(this)); }
  classList = { toggle: (c: string, on?: boolean) => { wrote.cls++; if (on ?? !this.cls.has(c)) this.cls.add(c); else this.cls.delete(c); }, contains: (c: string) => this.cls.has(c) || this.className.split(' ').includes(c), add: (c: string) => { wrote.cls++; this.cls.add(c); }, remove: (c: string) => { wrote.cls++; this.cls.delete(c); } };
  /** First element with a class, depth first. */
  q(cls: string): FakeEl { const f = this.all(cls)[0]; if (!f) throw new Error('no .' + cls); return f; } all(cls: string): FakeEl[] { const o: FakeEl[] = []; for (const c of this.children) { if (c.classList.contains(cls)) o.push(c); o.push(...c.all(cls)); } return o; }
}
export function installDom(): void { const g = globalThis as Record<string, unknown>; g.document = { createElement: (t: string) => new FakeEl(t) }; g.window = g; g.addEventListener ??= () => {}; g.removeEventListener ??= () => {}; g.innerWidth = 1920; g.innerHeight = 1080; g.devicePixelRatio = 1; }
