// F3: what the machine is doing. Plain text in a corner, refreshed four times a second.
export interface OverlayNumbers { fps: number; simMs: number; aiMs: number; steps: number; hudMs: number; drawMs: number; scale: number; drawCalls: number; triangles: number; geometries: number; textures: number; gpuMs: number | null; cars: number; note: string }
export class Overlay {
  private readonly el: HTMLPreElement; private left = 0; on = false;
  constructor(root: HTMLElement) { this.el = document.createElement('pre'); this.el.hidden = true; this.el.setAttribute('aria-hidden', 'true'); this.el.style.cssText = 'position:absolute;right:8px;top:8px;margin:0;padding:8px 10px;background:#0d1012e6;color:#d8d9d2;font:13px/1.45 ui-monospace,Consolas,monospace;pointer-events:none;z-index:50;font-variant-numeric:tabular-nums'; root.append(this.el); }
  toggle(): void { this.on = !this.on; this.el.hidden = !this.on; this.left = 0; }
  update(dt: number, read: () => OverlayNumbers): void {
    if (!this.on || (this.left -= dt) > 0) return; this.left = 0.25; const n = read(), f = (x: number, d = 2) => x.toFixed(d).padStart(7);
    this.el.textContent = [`frames/s ${f(n.fps, 0)}`, `physics  ${f(n.simMs)} ms  ${n.steps} steps, ${n.cars} cars`, `drivers  ${f(n.aiMs)} ms`, `screen   ${f(n.hudMs)} ms`, `drawing  ${f(n.drawMs)} ms`, `gpu      ${n.gpuMs === null ? '      -' : f(n.gpuMs)} ms`, `calls    ${f(n.drawCalls, 0)}`, `triangles${f(n.triangles / 1000, 0)} k`, `size     ${f(n.scale * 100, 0)} %`, `memory   ${n.geometries} geometries, ${n.textures} textures`, n.note].join('\n');
  }
  dispose(): void { this.el.remove(); }
}
