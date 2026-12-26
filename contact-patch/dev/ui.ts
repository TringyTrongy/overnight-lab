// All menu screens over the mock app: dev/ui.html?screen=race&tab=car   Extra: first=1, career=0 (none started), fresh=1 (career begun, nothing entered), device=gamepad, safe=1, text=1.25, input=real (the real InputManager), press=a,b (clicks these data-keys once drawn)
import { createUi, type ScreenId } from '../src/ui/index';
import { createMockApp, mockRaceConfig, mockResult } from './mock-app';
import * as kit from '../src/ui/kit/index';
import { CARS } from '../src/cars/index';
import { InputManager } from '../src/input/index';
const q = new URLSearchParams(location.search), screen = (q.get('screen') ?? 'title') as ScreenId, params: Record<string, unknown> = Object.fromEntries([...q].filter(([k]) => k !== 'screen'));
if (!q.has('keep')) try { localStorage.clear(); } catch { /* fine */ }
const live = q.has('live') || ['hud', 'pause'].includes(screen), app = createMockApp({ firstRun: q.has('first'), career: q.get('career') !== '0', live });
app.mock.stageCanvas(document.getElementById('stage') as HTMLCanvasElement); if (q.has('device')) app.input.use(q.get('device') as 'gamepad');
if (q.has('safe')) app.settings.patch({ display: { colourSafe: true } }); if (q.has('text')) localStorage.setItem('cp.ui.look', JSON.stringify({ text: Number(q.get('text')) })); if (q.has('fresh')) { app.career.reset(); app.career.begin('Mira Okonkwo'); } if (q.has('vr')) app.vr.supported = async () => true; if (q.has('fail')) app.start = async () => { throw new Error('This circuit has a gap in it. Open it in the track editor to close it.'); };
if (q.get('input') === 'real') { const real = new InputManager(), poll = app.input.poll; void poll; Object.defineProperty(app, 'input', { value: real }); }
const ui = createUi(document.getElementById('ui')!, app), w = window as unknown as Record<string, unknown>;
if (['results', 'loading', 'pause', 'hud', 'laps'].includes(screen)) { const src = (q.get('source') ?? 'race') as 'race' | 'career' | 'timetrial', cfg = src === 'career' ? app.career.nextRace()! : mockRaceConfig(); if (src === 'timetrial') { cfg.kind = 'timetrial'; cfg.entries = cfg.entries.filter(e => !e.ai); } ui.ui.session = { config: cfg, source: src }; if (screen === 'results') app.mock.setResult(mockResult(cfg, Number(q.get('pos') ?? 3))); }
if (screen !== 'title' && screen !== 'firstrun') ui.show('title'); ui.show(screen, params);
Object.assign(w, { app, ui, kit, CARS }); let last = performance.now(), n = 0;
const loop = (t: number) => { const dt = Math.min(0.1, (t - last) / 1000); last = t; app.mock.tick(dt); ui.update(dt); if (++n === 3) document.fonts.ready.then(() => setTimeout(async () => { for (const k of (q.get('press') ?? '').split(',').filter(Boolean)) { const name = document.querySelector<HTMLInputElement>('[data-key="Name on the board"]'); if (name && !name.value) { name.value = 'Tess Arden'; name.dispatchEvent(new Event('input')); } const t = document.querySelector<HTMLElement>(`[data-key="${k}"]`); t?.focus(); t?.click(); document.querySelector<HTMLElement>(`[data-key="${k}"]`)?.scrollIntoView({ block: 'start' }); await new Promise(r => setTimeout(r, 250)); } w.__ready = true; }, 450)); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
