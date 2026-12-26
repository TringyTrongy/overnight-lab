// The panel in front of the driver in VR: the essential HUD while driving, a plain list of the open menu otherwise.
import type { LiveView, Settings } from './api';
import { drawVrHud, VR_H, VR_W } from '../ui/hud/index';
import type { Renderer } from '../render/renderer';

export class VrPanel {
  private readonly c = document.createElement('canvas'); private readonly g: CanvasRenderingContext2D; private tex: { needsUpdate: boolean } | null = null; private left = 0; private sheet: Renderer['xr']['rig']['children'][number] | null = null;
  constructor() { this.c.width = VR_W; this.c.height = VR_H; this.g = this.c.getContext('2d')!; }
  open(r: Renderer): void { this.tex = r.xr.showPanel(this.c); this.sheet = r.xr.rig.children[r.xr.rig.children.length - 1] ?? null; this.left = 0; }
  close(r: Renderer): void { r.xr.closePanel(); this.tex = this.sheet = null; }
  update(dt: number, live: LiveView | null, screen: string, root: HTMLElement, s: Settings): void {
    if (!this.tex || (this.left -= dt) > 0) return; this.left = 0.045;
    // While driving it lies low over the dashboard, clear of the road; a menu comes up to eye level
    const drive = screen === 'hud', m = this.sheet; if (m) { m.position.set(0, drive ? -0.44 : 0.02, drive ? -1.15 : -1.3); m.rotation.x = drive ? -0.35 : 0; m.scale.setScalar(drive ? 0.55 : 1); }
    if (screen === 'hud' && live) drawVrHud(this.g, live, { units: s.display.units, colourSafe: s.display.colourSafe }); else this.menu(root); this.tex.needsUpdate = true;
  }
  /** The page's own menu, read off its controls: the focused one and those around it. */
  private menu(root: HTMLElement): void {
    const g = this.g, all = [...root.querySelectorAll<HTMLElement>('.cp-f')].filter(e => e.offsetParent && !e.closest('[inert]')), at = Math.max(0, all.indexOf(document.activeElement as HTMLElement)), n = 6, from = Math.max(0, Math.min(at - 2, all.length - n));
    g.clearRect(0, 0, VR_W, VR_H); g.fillStyle = '#101315f2'; g.fillRect(0, 0, VR_W, VR_H); g.textBaseline = 'middle'; g.fillStyle = '#d8d9d2'; g.font = '700 38px "Saira Variable", sans-serif'; g.fillText((root.querySelector('h1')?.textContent ?? 'Contact Patch').slice(0, 40), 30, 40);
    g.font = '500 30px "Saira Variable", sans-serif'; for (let i = 0; i < n && from + i < all.length; i++) { const e = all[from + i], y = 100 + i * 52, on = from + i === at; if (on) { g.fillStyle = '#e4e2d8'; g.fillRect(20, y - 24, VR_W - 40, 48); } g.fillStyle = on ? '#14171a' : '#b9bbb4'; g.fillText(((e.getAttribute('aria-label') ?? e.innerText ?? '') + '').replace(/\s+/g, ' ').trim().slice(0, 60), 36, y, VR_W - 72); }
  }
}
