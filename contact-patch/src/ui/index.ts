// The menus: one screen at a time over the 3D stage, plus dialogs and notices on top. See docs/ui.md.
import './theme.css';
import './screens/screens.css';
import type { AppApi } from '../app/api';
import type { ActionId } from '../input/index';
import { ACTIONS } from '../input/actions';
import { act, focusFirst, focusOn, h, isText, plate, remember } from './kit/index';
import type { Params, Screen, ScreenId, SessionInfo, Ui, UiAction } from './types';
import { keypad, refreshKeys } from './screens/frame';
import { titleScreen } from './screens/title';
import { firstRunScreen } from './screens/firstrun';
import { raceScreen } from './screens/race';
import { timeTrialScreen } from './screens/timetrial';
import { garageScreen } from './screens/garage';
import { careerScreen } from './screens/career';
import { loadingScreen } from './screens/loading';
import { pauseScreen } from './screens/pause';
import { resultsScreen } from './screens/results';
import { settingsScreen } from './screens/settings';
import { lapsScreen } from './screens/laps';
import { moduleScreen } from './screens/host';
import { applyTextSize, isNewPlayer } from './screens/prefs';

export type { ScreenId, UiAction } from './types';
export interface UiHandle { show(screen: ScreenId, params?: Params): void; update(dt: number): void; dispose(): void; readonly screen: ScreenId; readonly ui: Ui;
  /** The part of the window, in CSS pixels, that no board covers. Centre the stage camera on it. Cheap enough to read when `screen` or the window size changes, not every frame. */
  stageArea(): { x: number; y: number; w: number; h: number } }

const SCREENS: Record<ScreenId, (ui: Ui) => Screen> = {
  title: titleScreen, firstrun: firstRunScreen, race: raceScreen, timetrial: timeTrialScreen, garage: garageScreen, career: careerScreen, loading: loadingScreen, pause: pauseScreen, results: resultsScreen, settings: settingsScreen, laps: lapsScreen,
  hud: moduleScreen('hud'), telemetry: moduleScreen('telemetry'), editor: moduleScreen('editor'),
};
const KEYS: Record<string, UiAction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'select', NumpadEnter: 'select', Escape: 'back', Space: 'select', PageDown: 'nextTab', PageUp: 'prevTab' };
const POLL: [ActionId, UiAction][] = [['uiUp', 'up'], ['uiDown', 'down'], ['uiLeft', 'left'], ['uiRight', 'right'], ['uiSelect', 'select'], ['uiBack', 'back'], ['uiNextTab', 'nextTab'], ['uiPrevTab', 'prevTab']];
const DRIVE = ACTIONS.filter(a => a.group === 'drive').map(a => a.id);
/** Screens that may sit on top of a running session without ending its HUD. */
const OVER_SESSION = new Set<ScreenId>(['hud', 'pause', 'settings', 'telemetry']);

export function createUi(root: HTMLElement, app: AppApi): UiHandle {
  const under = h('div', { style: { position: 'absolute', inset: '0' } }), hold = h('div', { style: { position: 'absolute', inset: '0' } }), layers = h('div'), toasts = h('div', { class: 'cp-toasts', role: 'status' }), el = h('div', { class: 'cp' }, under, hold, layers, toasts); root.append(el);
  let stack: { id: ScreenId; params: Params; key?: string }[] = [], cur: Screen | null = null, hud: Screen | null = null, params: Params = {}, session: SessionInfo | null = null, lastDevice = '', clock = 0, dead = false, /** Sessions asked for: the answer to one that was given up must not touch the next. */ races = 0;
  const open: { el: HTMLElement; back: () => void }[] = [], seen = new Map<UiAction, number>();
  const id = () => stack[stack.length - 1]?.id ?? 'title', scope = () => open[open.length - 1]?.el ?? cur?.el ?? hold;

  const ui: Ui = {
    app, get params() { return params; }, get session() { return session; }, set session(v) { session = v; },
    go(s, p = {}) { const top = stack[stack.length - 1]; if (top) top.key = (document.activeElement as HTMLElement | null)?.dataset?.key; if (s === 'title') stack = []; if (top?.id === s) stack.pop(); stack.push({ id: s, params: p }); mount(false); },
    back() { if (open.length) { open[open.length - 1].back(); return; } app.uiSound('back'); if (stack.length > 1) { stack.pop(); while (stack.length > 1 && (id() === 'loading' || (id() === 'hud' && !app.live()))) stack.pop(); mount(true); } else if (id() !== 'title') { stack = [{ id: 'title', params: {} }]; mount(true); } },
    home(s, p = {}) { stack = [{ id: 'title', params: {} }]; if (s !== 'title') stack.push({ id: s, params: p }); mount(false); },
    race(s) { const mine = ++races; session = s; ui.go('loading'); app.start(s.config, (label, f) => (cur as { progress?: (l: string, f: number) => void } | null)?.progress?.(label, f)).then(() => { if (dead || mine !== races) return; if (id() === 'loading') stack.pop(); ui.go('hud'); }, e => { if (dead || mine !== races || id() !== 'loading') return; ui.back(); ui.toast(e instanceof Error ? e.message : 'The session could not start.', true); }); },
    toast(text, bad = false) { const t = h('div', { class: 'cp-toast' + (bad ? ' cp-bad' : ''), role: bad ? 'alert' : undefined }, text); toasts.append(t); while (toasts.childElementCount > 3) toasts.firstElementChild!.remove(); if (bad) app.uiSound('error'); setTimeout(() => t.remove(), bad ? 6500 : 3200); },
    attempt(f, ok) { try { f(); if (ok) ui.toast(ok); return true; } catch (e) { ui.toast(e instanceof Error ? e.message : String(e), true); return false; } },
    confirm(o) { return new Promise(res => { const done = (v: boolean) => { close(); res(v); }, d = h('div', { class: 'cp-dialog', role: 'alertdialog', 'aria-label': o.title }, h('h2', { class: 'cp-h2' }, o.title), h('p', { class: 'cp-dim' }, o.body), h('div', { class: 'cp-actions' }, plate(o.yes, () => done(true)), plate(o.no ?? 'Cancel', () => done(false), { first: true }))), close = ui.openLayer(d, () => done(false)); }); },
    openLayer(d, onBack) {
      const from = document.activeElement as HTMLElement | null, shade = h('div', { class: 'cp-shade', onpointerdown: (e: Event) => { if (e.target === shade) onBack(); } }, d), me = { el: d, back: onBack }; hold.inert = true; for (const o of open) o.el.inert = true; d.setAttribute('aria-modal', 'true'); layers.append(shade); open.push(me); refreshKeys(ui, d); focusFirst(d); { const t = document.activeElement; if (t instanceof HTMLInputElement && isText(t)) t.select(); } /* a proposed name is there to be typed over */ let closed = false;
      return () => { if (closed) return; closed = true; const i = open.indexOf(me); if (i >= 0) open.splice(i, 1); shade.remove(); if (open.length) open[open.length - 1].el.inert = false; else hold.inert = false; if (from?.isConnected) focusOn(from); else focusFirst(scope()); };
    },
  };

  function mount(isBack: boolean): void {
    for (const l of open.splice(0)) l.el.parentElement?.remove(); hold.inert = false; const top = stack[stack.length - 1]; params = top.params; if (cur && cur !== hud) cur.dispose?.(); cur = null; hold.replaceChildren();
    if (top.id === 'title' && isNewPlayer(app)) top.id = 'firstrun';
    if (hud && !(OVER_SESSION.has(top.id) && app.live())) { hud.dispose?.(); hud = null; under.replaceChildren(); }
    hold.style.pointerEvents = top.id === 'hud' ? 'none' : ''; // empty while driving: the mouse must reach the replay bar and the pit menu under it
    if (top.id === 'hud') { if (!hud) { hud = SCREENS.hud(ui); under.replaceChildren(hud.el); } cur = hud; (app.input as { flushShifts?(): void }).flushShifts?.(); under.style.visibility = ''; under.inert = false; (document.activeElement as HTMLElement | null)?.blur(); return; }
    under.style.visibility = top.id === 'pause' ? '' : 'hidden'; under.inert = true;
    try { cur = SCREENS[top.id](ui); } catch (e) { console.error(e); cur = { el: h('div', { class: 'cp-screen' }, h('p', { class: 'cp-pad' }, 'This screen could not open. Press back to return.')) }; }
    hold.style.setProperty('--cp-from', isBack ? '-1.2rem' : '1.6rem'); hold.classList.remove('cp-enter'); void hold.offsetWidth; hold.classList.add('cp-enter'); hold.append(cur.el); refreshKeys(ui, cur.el); cur.el.querySelector('.cp-tab[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    const back = isBack && top.key ? cur.el.querySelector<HTMLElement>(`[data-key="${CSS.escape(top.key)}"]`) : null; if (!focusOn(back) && !cur.el.contains(document.activeElement)) focusFirst(cur.el);
    if (!back && el.clientWidth <= 860) { const m = cur.el.querySelector('.cp-main'); if (m) m.scrollTop = 0; } // phones start at the top
  }
  /** One meaning per press, whatever device it came from. */
  function run(a: UiAction, fromKeyboard: boolean): void {
    if (open.length) { if (a === 'back') { app.uiSound('back'); open[open.length - 1].back(); return; } sound(act(scope(), a)); return; }
    if (cur?.handle?.(a)) return; if (id() === 'hud') { if (a === 'back' && fromKeyboard) pause(); return; }
    if (a === 'back') { ui.back(); return; }
    if (a === 'select' && !fromKeyboard && isText(document.activeElement) && document.activeElement instanceof HTMLInputElement) { keypad(ui, document.activeElement); return; }
    sound(act(scope(), a));
  }
  const sound = (r: ReturnType<typeof act>) => { if (r === 'move' || r === 'change') app.uiSound('move'); };
  function pause(): void { if (app.replay()) { app.closeReplay(); return; } if (!app.live()) return; app.pause(true); ui.go('pause'); }

  /** After the flag the HUD stays up for a moment, then the result. Closing a replay goes back to the result too. */
  let over = 0, replaying = false;
  function sessionEnds(dt: number): void {
    if (id() !== 'hud' || open.length) { over = 0; replaying = false; return; } if (app.replay()) { replaying = true; return; } if (replaying) { replaying = false; ui.go(app.lastResult() ? 'results' : 'title'); return; }
    const v = app.live(); if (v?.phase === 'finished' && app.lastResult()) { if ((over += dt) > 4) { over = 0; ui.go('results'); } } else over = 0;
  }
  /** Editor and telemetry use letters and arrows of their own. The input module reports those keys as menu actions too, so a press one of them took must not count twice. */
  let spaced = false, taken = -9; const inner = new WeakSet<Event>(), onEarly = (e: KeyboardEvent) => { e.preventDefault = () => { if (e.currentTarget !== window) { taken = clock; inner.add(e); } Event.prototype.preventDefault.call(e); }; };
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || el.dataset.capture !== undefined) return; const a = KEYS[e.code] ?? KEYS[e.key]; if (!a) return;
    // A part of the screen took the press. The input module only stops the page from scrolling: its report is one per frame, so quick presses count here.
    if (inner.has(e)) return; const t = document.activeElement; if (e.code === 'Space' && isText(t)) return;
    if (t && t !== document.body && !el.contains(t)) return; if (id() === 'hud' && a !== 'back') return; // driving keys belong to the input module
    if (isText(t) && (t.tagName === 'TEXTAREA' ? a !== 'back' : a === 'left' || a === 'right')) { if (t.tagName === 'TEXTAREA' && (a === 'up' || a === 'down')) { const T = t as HTMLTextAreaElement; if (a === 'down' ? T.selectionEnd < T.value.length : T.selectionStart > 0) return; } else return; }
    if (e.repeat && (a === 'select' || a === 'back')) { e.preventDefault(); return; } e.preventDefault(); spaced = e.code === 'Space'; if (!e.repeat) seen.set(a, clock); run(a, true);
  };
  /** Whether a report of the input module is the echo of a key event. Each event answers for one report only: S right after the down arrow is a press of its own. */
  const answered = (a: UiAction): boolean => { const t = seen.get(a) ?? -9; if (clock - t >= 0.5) return false; if (a !== 'back') seen.delete(a); return true; };
  /** Space already pressed the button on the way down; the browser must not press it again on the way up. */
  const onKeyUp = (e: KeyboardEvent) => { if (e.code === 'Space' && spaced) { spaced = false; e.preventDefault(); } };
  const onClick = (e: Event) => { if ((e.target as HTMLElement).closest?.('button.cp-f')) app.uiSound('select'); };
  /** Hints that depend on what has focus: left and right only adjust sliders and switches. */
  const onFocus = (e: Event) => { const t = e.target as Element; remember(t); const on = !!t.closest?.('[role=slider],[role=switch],input[type=range],select'); for (const k of el.querySelectorAll<HTMLElement>('.cp-adjust')) k.hidden = !on; };
  const onGo = (e: Event) => { const d = (e as CustomEvent).detail as { screen: ScreenId | null; params?: Params }; if (d.screen === 'hud' && id() === 'editor') { const v = app.live(); session = v ? { config: v.config, source: 'editor' } : null; } if (d.screen) ui.go(d.screen, d.params); else ui.back(); };
  // Dragging anywhere that is not a board turns the car on the stage
  let drag: { x: number; y: number } | null = null; const bare = (t: EventTarget | null) => t instanceof HTMLElement && (t.matches('.cp-main,[data-stage]')) && id() !== 'hud';
  const onDown = (e: PointerEvent) => { if (bare(e.target)) drag = { x: e.clientX, y: e.clientY }; }, onMove = (e: PointerEvent) => { if (drag) { app.stage.orbit(e.clientX - drag.x, e.clientY - drag.y, 0); drag = { x: e.clientX, y: e.clientY }; } }, onUp = () => { drag = null; }, onWheel = (e: WheelEvent) => { if (!bare(e.target)) return; if (!e.ctrlKey) e.preventDefault(); app.stage.orbit(0, 0, Math.sign(e.deltaY)); };
  addEventListener('keydown', onEarly, true); addEventListener('keydown', onKey); addEventListener('keyup', onKeyUp); el.addEventListener('click', onClick); el.addEventListener('focusin', onFocus); el.addEventListener('ui-go', onGo); el.addEventListener('pointerdown', onDown); addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onUp); el.addEventListener('wheel', onWheel, { passive: false });
  const mq = matchMedia('(prefers-reduced-motion: reduce)'), look = () => { const d = app.settings.value.display; el.toggleAttribute('data-reduced', d.reducedMotion || mq.matches); document.documentElement.toggleAttribute('data-colour-safe', d.colourSafe); }; look(); applyTextSize(); const unsub = app.settings.subscribe(look); mq.addEventListener('change', look);

  const handle: UiHandle = {
    show(s, p) { ui.go(s, p); }, get screen() { return id(); }, ui,
    update(dt) {
      const inp = app.input;
      if (el.dataset.capture === undefined) {
        // Keyboard presses already arrived as key events; the same press reported by the input module is skipped
        for (const [i, a] of POLL) if (inp.pressed(i) && !(inp.lastUsed === 'keyboard' && id() !== 'hud' && (clock - taken < 0.3 || answered(a) || isText(document.activeElement)))) { if (id() === 'hud' && a === 'back' && inp.lastUsed === 'keyboard') continue; if (id() === 'hud' && !app.replay() && (a === 'nextTab' || a === 'prevTab') && DRIVE.some(d => inp.pressed(d))) continue; /* a paddle or E is a gear change out there */ run(a, inp.lastUsed === 'keyboard'); if (dead) return; }
        if (id() === 'hud' && !open.length && inp.pressed('pause') && clock - (seen.get('back') ?? -9) > 0.3) pause(); else if (id() === 'pause' && !open.length && inp.lastUsed !== 'keyboard' && inp.pressed('pause')) ui.back();
      }
      clock += dt; const raw = id() === 'hud' && !open.length ? (cur as { raw?: (a: ActionId) => boolean } | null)?.raw : undefined; if (raw) for (const a of ['pit', 'camera'] as const) if (inp.pressed(a)) raw(a);
      sessionEnds(dt); if (dead) return;
      if (inp.lastUsed !== lastDevice) { lastDevice = inp.lastUsed; refreshKeys(ui, el); }
      if (hud && hud !== cur) hud.update?.(dt); cur?.update?.(dt);
    },
    stageArea() {
      const W = el.clientWidth, H = el.clientHeight, m = hold.querySelector('[data-stage]') as HTMLElement | null; if (!m || !cur || cur === hud || W <= 860) return { x: 0, y: 0, w: W, h: H }; const o = el.getBoundingClientRect(), r = m.getBoundingClientRect(); let y1 = r.bottom;
      for (const c of m.children) { const q = c.getBoundingClientRect(); if (q.height > 1 && q.top > r.top + 80) y1 = Math.min(y1, q.top); } const a = { x: r.left - o.left, y: r.top - o.top, w: r.width, h: y1 - r.top }; return a.w > 120 && a.h > 80 ? a : { x: 0, y: 0, w: W, h: H };
    },
    dispose() { dead = true; removeEventListener('keydown', onEarly, true); removeEventListener('keydown', onKey); removeEventListener('keyup', onKeyUp); removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onUp); mq.removeEventListener('change', look); unsub(); if (cur !== hud) cur?.dispose?.(); hud?.dispose?.(); el.remove(); },
  };
  return handle;
}
