// The editor alone, on the mock app. Query: ?track=<id> opens a copy of a built-in circuit, ?fresh clears drafts and saved circuits.
import { createEditor, forgetSession, type EditorHandle } from '../src/ui/editor/index';
import { duplicate } from '../src/ui/editor/doc';
import { createMockApp } from './mock-app';
const q = new URLSearchParams(location.search), app = createMockApp(), root = document.getElementById('ui')!; if (q.has('fresh')) localStorage.clear();
let ed: EditorHandle; const open = () => { ed = createEditor(root, app); (window as any).ed = ed; }; open();
Object.assign(window as any, { app, forgetSession, reopen: () => { ed.dispose(); open(); } });
const id = q.get('track'); if (id) { const d = app.tracks.get(id) ?? app.tracks.all()[0]; document.querySelector<HTMLElement>('[data-key="card-' + d.name + '"]')?.click(); void duplicate; }
let last = performance.now(), slow = 0; const loop = (t: number) => { const a = performance.now(); ed.update(Math.min(0.1, (t - last) / 1000)); last = t; slow = Math.max(slow, performance.now() - a); (window as any).__slow = slow; requestAnimationFrame(loop); }; (window as any).resetSlow = () => { slow = 0; };
requestAnimationFrame(t => { last = t; loop(t); document.fonts.ready.then(() => setTimeout(() => { (window as any).__ready = true; }, 300)); });
