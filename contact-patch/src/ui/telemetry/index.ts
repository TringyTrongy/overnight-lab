// Telemetry: compare laps, see where the time goes, corner by corner.
import '../theme.css';
import './telemetry.css';
import type { AppApi } from '../../app/api';
import type { LapRecord, LapTelemetry, TrackDef } from '../../core/types';
import type { ActionId } from '../../input/index';
import type { TrackModel } from '../../track/model';
import { cornerTable, toCsv, type CornerRow } from '../../race/telemetry';
import { clamp, loopDelta, mod } from '../../core/math';
import { ARROW_L, fill, goBack, h, icon, plate, row, saveFile, track as builtTrack } from '../kit/index';
import { findCar } from '../../cars/index';
import { infoFor } from '../hud/cars';
import { fmtDelta, fmtLap } from '../hud/format';
import { paletteFor } from '../hud/scale';
import { GraphStack, ROWS, type GraphModel, type RowId, type Slot } from './graphs';
import { GripPanel, MAP_MODES, MapPanel, type MapMode } from './panels';
import { byLoss, clampRange, findings, isWhole, lost, panBy, sameRoad, zoomAt, type Range } from './math';

export interface TelemetryScreen { update(dt: number): void; handle(action: ActionId): boolean; dispose(): void }
/** A lap that can be chosen: its data is fetched only when it is. */
interface Pick { id: string; rec: LapRecord; note: string; mine: boolean; get(): Promise<LapTelemetry | null> }
const LOOKS: { colour: string; dash: number[]; width: number }[] = [{ colour: '#edebe4', dash: [], width: 2 }, { colour: '#9a86e8', dash: [], width: 2 }, { colour: '#c98a48', dash: [7, 3], width: 1.75 }, { colour: '#7d878c', dash: [2, 3], width: 1.75 }];
const DEFAULT_ROWS: RowId[] = ['speed', 'delta', 'throttle', 'brake', 'steer', 'gear', 'gLat', 'temps', 'slipF', 'slipR'], SMALL_ROWS: RowId[] = ['speed', 'delta', 'throttle', 'brake'];
let keptRows: Set<RowId> | null = null, keptMode: MapMode = 'loss';
type Pane = 'graphs' | 'map' | 'corners' | 'grip';

export function createTelemetryScreen(root: HTMLElement, app: AppApi, params: Record<string, unknown> = {}): TelemetryScreen {
  const mph = app.settings.value.display.units === 'mph', pal = paletteFor(app.settings.value.display.colourSafe), me = app.settings.value.player.name.trim(); let dead = false, small = false, wide = false, pane: Pane = 'graphs', raf = 0, dirty = 0, order: 'loss' | 'road' = 'loss', message = 'Loading laps';
  const el = h('section', { class: 'cp-screen tl', 'aria-label': 'Telemetry' }); root.append(el);
  let def: TrackDef | null = null, picks: Pick[] = [], ids: (string | null)[] = [], rows: CornerRow[] = [], pop: HTMLElement | null = null, popFrom: HTMLElement | null = null;
  const m: GraphModel = { track: null as unknown as TrackModel, slots: [], range: { a: 0, b: 1 }, cursor: null, rows: keptRows ?? new Set(DEFAULT_ROWS), pal, info: infoFor(''), mph };
  // Drawing happens once per frame however many things changed: bit 1 lines, bit 2 cursor
  const need = (bits: number) => { dirty |= bits; if (!raf && !dead) raf = requestAnimationFrame(() => { raf = 0; flush(); }); };
  const flush = () => { const d = dirty; dirty = 0; if (dead || !m.track || !m.slots.length) return; if (d & 1) { stack.draw(); map.draw(); grip.draw(); } else if (d & 2) { stack.drawCursor(); map.drawCursor(); grip.drawCursor(); } };
  const setRange = (r: Range) => { const q = clampRange(r, m.track.length); if (q.a === m.range.a && q.b === m.range.b) return; m.range = q; reset.disabled = isWhole(q, m.track.length); need(1); }, setCursor = (s: number | null) => { if (s === m.cursor) return; m.cursor = s; need(2); markRow(); };
  const stack = new GraphStack(() => m, { range: setRange, cursor: setCursor }, () => need(1)), map = new MapPanel(() => m, stack, () => need(1)), grip = new GripPanel(() => m, () => need(1)); map.mode = keptMode;
  map.el.addEventListener('pointermove', e => { const b = map.el.getBoundingClientRect(), s = map.pick(e.clientX - b.left, e.clientY - b.top); if (s !== null) setCursor(s); }); map.el.addEventListener('dblclick', () => setRange({ a: 0, b: m.track.length }));

  // ─── parts of the page
  const reset = plate('Whole lap', () => setRange({ a: 0, b: m.track.length }), { quiet: true, disabled: true, key: 'whole' }), csv = plate('Save CSV', () => saveCsv(), { quiet: true, key: 'csv' });
  const title = h('span', { class: 'cp-dim tl-where' }), lapsBar = h('div', { class: 'tl-laps' }), chips = h('div', { class: 'tl-chips', role: 'group', 'aria-label': 'Graphs shown' }), modes = h('div', { class: 'tl-chips', role: 'group', 'aria-label': 'Colour the map by' }), found = h('ul', { class: 'tl-found' }), table = h('div', { class: 'cp-scroll tl-table', 'data-scroll': 'corners' }), tabs = h('div', { class: 'tl-chips tl-panes' }), body = h('div', { class: 'tl-body' }), empty = h('div', { class: 'tl-empty' });
  const left = h('div', { class: 'tl-left cp-board' }, h('div', { class: 'tl-bar' }, chips, reset), stack.el), mapBox = h('div', { class: 'tl-mapbox cp-board' }, modes, map.el), gripBox = h('div', { class: 'tl-gripbox cp-board' }, h('h2', { class: 'cp-h3' }, 'Grip used'), grip.el), why = h('div', { class: 'tl-why cp-board' }, h('h2', { class: 'cp-h3' }, 'Where the time goes'), found), corners = h('div', { class: 'tl-corners cp-board' }, table);
  body.append(left, h('div', { class: 'tl-right' }, why, h('div', { class: 'tl-pics' }, mapBox, gripBox), corners));
  el.append(h('header', { class: 'cp-top' }, h('button', { type: 'button', class: 'cp-back cp-f', 'aria-label': 'Back', 'data-key': 'back', onclick: () => goBack(el) }, icon(ARROW_L)), h('h1', { class: 'cp-title' }, 'Telemetry'), title, h('div', { class: 'cp-right' }, csv)), h('div', { class: 'tl-main' }, lapsBar, tabs, body, empty));
  const chip = (label: string, on: boolean, run: () => void, key: string) => h('button', { type: 'button', class: 'tl-chip', 'aria-pressed': String(on), 'data-key': key, onclick: run }, label);
  const drawChips = () => { const focus = (document.activeElement as HTMLElement | null)?.dataset?.key; fill(chips, ROWS.map(r => chip(r.name, m.rows.has(r.id), () => { if (m.rows.has(r.id)) { if (m.rows.size > 1) m.rows.delete(r.id); } else m.rows.add(r.id); keptRows = m.rows; drawChips(); need(1); }, 'g-' + r.id))); fill(modes, MAP_MODES.map(q => chip(q.name, map.mode === q.id, () => { map.mode = keptMode = q.id; drawChips(); need(1); }, 'm-' + q.id))); fill(tabs, ([['graphs', 'Graphs'], ['map', 'Map'], ['corners', 'Corners'], ['grip', 'Grip']] as [Pane, string][]).map(([p, n]) => chip(n, pane === p, () => { pane = p; el.dataset.pane = p; drawChips(); need(1); }, 'p-' + p))); if (focus) el.querySelector<HTMLElement>(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true }); };
  const nameOf = (r: LapRecord) => (r.driver === me ? 'You' : r.driver), carOf = (r: LapRecord) => findCar(r.carId)?.name ?? 'Unknown car';
  const drawLaps = () => {
    const slot = (i: number) => { const s = m.slots[i], r = s?.lap.record, L = LOOKS[i], main = m.slots[0]?.lap.record, b = h('button', { type: 'button', class: 'tl-slot cp-f', 'data-key': 'slot-' + i, 'data-first': i === 0, 'aria-haspopup': 'true', onclick: (e: Event) => choose(i, e.currentTarget as HTMLElement) }, h('i', { style: { 'border-top': `3px ${L.dash.length ? 'dashed' : 'solid'} ${L.colour}` } }), h('span', { class: 'who' }, i === 0 ? 'Lap' : i === 1 ? 'Against' : 'Also'), r ? [h('b', { class: 'cp-num' }, fmtLap(r.time)), h('span', { class: 'cp-clip' }, nameOf(r) + (main && r.carId !== main.carId ? ', ' + carOf(r) : '')), i && main ? h('span', { class: 'cp-num gapn' }, fmtDelta(main.time - r.time, 3)) : null] : h('span', null, 'Choose a lap')); return i > 1 ? h('span', { class: 'tl-pair' }, b, h('button', { type: 'button', class: 'tl-x cp-f', 'aria-label': 'Remove this lap', 'data-key': 'x-' + i, onclick: () => { ids.splice(i, 1); void load(); } }, '\u00d7')) : b; };
    const n = m.slots.length, out: HTMLElement[] = []; for (let i = 0; i < Math.max(2, n); i++) out.push(slot(i)); if (n >= 2 && n < 4 && picks.length > n) out.push(h('button', { type: 'button', class: 'tl-slot tl-add cp-f', 'data-key': 'slot-add', onclick: (e: Event) => choose(n, e.currentTarget as HTMLElement) }, 'Add a lap')); fill(lapsBar, out);
  };
  const closePop = () => { if (!pop) return; pop.remove(); pop = null; (el.querySelector<HTMLElement>(`[data-key="${popFrom?.dataset.key}"]`) ?? stack.el).focus({ preventScroll: true }); };
  const choose = (i: number, from: HTMLElement) => {
    if (pop) { closePop(); return; } popFrom = from; const b = from.getBoundingClientRect(), o = el.getBoundingClientRect(), circuits = i === 0 ? tracksWithLaps() : [];
    pop = h('div', { class: 'tl-pop cp-board cp-pad', role: 'dialog', 'aria-label': 'Choose a lap', style: { left: Math.min(b.left - o.left, Math.max(8, o.width - 400)) + 'px', top: b.bottom - o.top + 4 + 'px' } }, h('div', { class: 'cp-list cp-scroll' }, i === 1 && ids[1] ? row({ title: 'No comparison', key: 'pick-none', onSelect: () => { ids = [ids[0]]; closePop(); void load(); } }) : null, picks.map((p, k) => row({ title: fmtLap(p.rec.time), sub: `${nameOf(p.rec)}, ${carOf(p.rec)}`, meta: h('small', null, p.rec.valid ? p.note : p.note + ', deleted'), key: 'pick-' + p.id, first: k === 0, selected: ids[i] === p.id, onSelect: () => { const at = ids.indexOf(p.id); if (at >= 0 && at !== i && i < ids.length) ids[at] = ids[i]; else if (at >= 0 && at !== i) return; ids[i] = p.id; closePop(); void load(); } })), circuits.length > 1 ? [h('h2', { class: 'cp-h3 tl-other' }, 'Another circuit'), circuits.filter(t => t.id !== def?.id).map(t => row({ title: t.name, sub: t.n + (t.n === 1 ? ' lap' : ' laps'), key: 'track-' + t.id, onSelect: () => { closePop(); gather(t.id, null); void load(); } }))] : null));
    el.append(pop); (pop.querySelector<HTMLElement>('[aria-pressed=true]') ?? pop.querySelector<HTMLElement>('.cp-row'))?.focus();
  };
  const away = (e: PointerEvent) => { if (pop && !pop.contains(e.target as Node) && !popFrom?.contains(e.target as Node)) closePop(); }; el.addEventListener('pointerdown', away);
  const kph = (v: number) => Math.round(v * (mph ? 2.23694 : 3.6)), toCorner = (r: CornerRow) => { const L = m.track.length, a = r.brakeAt != null ? Math.min(loopDelta(r.s0, r.brakeAt, L), 0) - 40 : -120, b = mod(r.s1 - r.s0, L) + 120; setRange({ a: r.s0 + a, b: r.s0 + b }); setCursor(clamp(r.minAt, m.range.a, m.range.b)); };
  const drawTable = () => {
    const ref = m.slots.length > 1, list = order === 'loss' && ref ? byLoss(rows) : rows, worst = Math.max(0.05, ...rows.map(r => Math.abs(lost(r)))), cell = (a: number, b: number | undefined) => h('td', null, String(kph(a)), ref && b !== undefined ? h('small', null, kph(a) === kph(b) ? '=' : fmtDelta(kph(a) - kph(b), 0)) : null);
    fill(table, h('table', { class: 'cp-table' }, h('thead', null, h('tr', null, h('th', { class: 'l' }, ref ? h('button', { type: 'button', class: 'tl-sort', 'data-key': 'sort', onclick: () => { order = order === 'loss' ? 'road' : 'loss'; drawTable(); el.querySelector<HTMLElement>('[data-key=sort]')?.focus(); } }, order === 'loss' ? 'Most lost first' : 'In road order') : 'Corner'), ref ? h('th', { colspan: 2 }, 'Lost (s)') : h('th', null, 'Time (s)'), h('th', null, mph ? 'Entry mph' : 'Entry km/h'), h('th', null, 'Slowest'), h('th', null, 'Exit'), ref ? h('th', { title: 'How much later or earlier on the brakes than the other lap' }, 'Brakes') : null)),
      h('tbody', null, list.map(r => { const l = lost(r), br = r.ref && r.brakeAt != null && r.ref.brakeAt != null ? Math.round(loopDelta(r.ref.brakeAt, r.brakeAt, m.track.length)) : null; return h('tr', { tabindex: 0, 'data-key': 'c-' + r.name + Math.round(r.apex), 'data-s': r.apex, onclick: () => toCorner(r) }, h('td', { class: 'l' }, r.name), ref ? [h('td', { class: 'tl-lost' }, fmtDelta(l, 3)), h('td', { class: 'tl-bars' }, h('i', { style: { width: (Math.abs(l) / worst) * 50 + '%', background: l > 0 ? pal.slower : pal.faster, [l > 0 ? 'left' : 'right']: '50%' } }))] : h('td', null, r.time.toFixed(2)), cell(r.entrySpeed, r.ref?.entrySpeed), cell(r.minSpeed, r.ref?.minSpeed), cell(r.exitSpeed, r.ref?.exitSpeed), ref ? h('td', null, br === null ? '\u2013' : br === 0 ? 'Same' : (mph ? Math.round(Math.abs(br) * 3.28084) + ' ft' : Math.abs(br) + ' m') + (br < 0 ? ' early' : ' late')) : null); }))));
    markRow();
  };
  let marked: HTMLElement | null = null; const markRow = () => { let best: HTMLElement | null = null; if (m.cursor !== null) { const c = m.track.corners.find(q => mod(m.cursor! - q.s0, m.track.length) <= mod(q.s1 - q.s0, m.track.length)); if (c) best = table.querySelector<HTMLElement>(`tr[data-s="${c.apex}"]`); } if (best !== marked) { marked?.classList.remove('cp-me'); best?.classList.add('cp-me'); marked = best; } };
  const drawFound = () => { const r0 = m.slots[0]?.lap.record, r1 = m.slots[1]?.lap.record; if (!r0 || !r1) { fill(found, h('li', { class: 'cp-dim' }, 'Choose a second lap to see where the difference is.')); return; } const mine = r0.driver === me || !me, f = findings(rows, m.track.length, { mph, who: mine ? null : r0.driver.split(' ')[0], max: 4 }); fill(found, f.length ? f.map(q => h('li', null, h('button', { type: 'button', class: 'cp-f', 'data-key': 'f-' + q.corner, onclick: () => { const r = rows.find(x => x.name === q.corner); if (r) toCorner(r); } }, h('i', { style: { background: q.loss > 0 ? pal.slower : pal.faster } }), q.text))) : h('li', { class: 'cp-dim' }, 'These two laps are as good as the same.')); };
  async function saveCsv(): Promise<void> {
    const l = m.slots[0]?.lap; if (!l) return; const filename = `${l.record.trackId}-${fmtLap(l.record.time).replace(/[:.]/g, '-')}.csv`, text = '\ufeff' + toCsv(l);
    await saveFile(filename, new Blob([text], { type: 'text/csv' }));
  }

  // ─── which laps there are
  const session = (): { trackId: string; def: TrackDef | null; cars: number[]; player: number } | null => { const v = app.live(), r = app.lastResult(); if (v) return { trackId: v.track.def.id, def: v.track.def, cars: v.standings.map(s => s.car), player: v.player }; if (r) return { trackId: r.trackId, def: app.sessionTrack?.() ?? app.tracks.get(r.trackId), cars: r.rows.map(q => q.entry), player: r.rows.find(q => q.human)?.entry ?? 0 }; return null; };
  const tracksWithLaps = (): { id: string; name: string; n: number }[] => { const n = new Map<string, number>(); for (const l of app.laps.list()) n.set(l.trackId, (n.get(l.trackId) ?? 0) + 1); const s = session(); if (s && !n.has(s.trackId)) n.set(s.trackId, 0); return [...n].map(([id, k]) => ({ id, n: k, name: app.tracks.get(id)?.name ?? (s?.trackId === id ? s.def?.name : '') ?? '' })).filter(t => t.name && (t.n || t.id === s?.trackId)); };
  /** Lists the laps of a circuit and proposes the pair to look at first. */
  function gather(trackId: string | null, lapId: string | null): void {
    const s = session(), saved = app.laps.list(); if (lapId) trackId = saved.find(l => l.id === lapId)?.trackId ?? trackId; trackId ??= s?.trackId ?? saved[0]?.trackId ?? app.tracks.all()[0]?.id ?? null; def = trackId ? (s?.trackId === trackId ? s.def : null) ?? app.tracks.get(trackId) : null; /* a session on a draft may differ from the saved circuit */ picks = []; const seen = new Set<string>();
    const add = (p: Pick) => { if (!seen.has(p.id)) { seen.add(p.id); picks.push(p); } };
    if (s && s.trackId === trackId) for (const c of [s.player, ...s.cars.filter(c => c !== s.player)]) { const T = app.sessionTelemetry(c), mine = c === s.player; let best: LapTelemetry | null = null; for (const t of T) if (t.record.valid && (!best || t.record.time < best.record.time)) best = t; (mine ? [...T].reverse() : best ? [best] : []).forEach((t, i) => add({ id: t.record.id || `session-${c}-${T.indexOf(t)}`, rec: t.record, note: mine ? 'Lap ' + (T.length - i) + (t === best ? ', best today' : '') : 'Best today', mine, get: async () => t })); }
    for (const r of saved.filter(l => l.trackId === trackId).sort((a, b) => a.time - b.time)) add({ id: r.id, rec: r, note: new Date(r.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), mine: r.driver === me, get: () => app.laps.telemetry(r.id) });
    const main = picks.find(p => p.id === lapId) ?? picks.find(p => p.mine && p.rec.valid) ?? picks[0], rest = picks.filter(p => p !== main && p.rec.valid).sort((a, b) => Number(b.rec.carId === main.rec.carId) - Number(a.rec.carId === main.rec.carId) || a.rec.time - b.rec.time); ids = main ? [main.id, ...(rest[0] ? [rest[0].id] : [])] : [];
  }
  let turn = 0;
  async function load(): Promise<void> {
    const my = ++turn; if (!def || !picks.length) { message = def ? 'No laps here yet. Finish a lap and it will be waiting.' : 'No laps saved yet. Finish a lap and it will be waiting here.'; m.slots = []; show(); return; }
    const built = builtTrack(def).model, got = await Promise.all(ids.map(async id => { const p = picks.find(q => q.id === id); try { const t = p ? await p.get() : null; return t && t.n > 8 && sameRoad(t, built.length) ? { id, t } : { id, t: null }; } catch { return { id, t: null }; } })); if (dead || my !== turn) return;
    const ok = got.filter(g => g.t), bad = got.length - ok.length; if (!ok.length) { message = 'This lap has no telemetry, or the circuit has changed since it was driven.'; m.slots = []; ids = ids.slice(0, 1); show(); return; } ids = ok.map(g => g.id); const newTrack = m.track !== built; m.track = built; m.slots = ok.map((g, i): Slot => ({ lap: g.t!, ...LOOKS[i], label: fmtLap(g.t!.record.time) })); if (newTrack) { m.range = { a: 0, b: built.length }; m.cursor = null; reset.disabled = true; }
    const r0 = ok[0].t!.record; m.info = infoFor(r0.carId, r0.setup?.compound ?? ''); rows = cornerTable(ok[0].t!, built, ok[1]?.t ?? null); message = bad ? 'One lap was left out: it has no telemetry or the circuit has changed.' : ''; if (m.cursor === null) { const w = byLoss(rows)[0]; m.cursor = w ? w.minAt : 0; } show();
  }
  function show(): void { const ok = m.slots.length > 0; el.classList.toggle('tl-none', !ok); csv.disabled = !ok; fill(title, def ? def.name + (m.slots[0] ? ', ' + carOf(m.slots[0].lap.record) : '') : ''); drawLaps(); fill(empty, h('p', { class: 'cp-dim' }, message)); if (!ok) return; drawTable(); drawFound(); need(1); }
  const measure = () => { const b = el.getBoundingClientRect(), s = b.width < 900 || b.height < 520; wide = b.width >= 1500; if (s !== small && !keptRows) m.rows = new Set(s ? SMALL_ROWS : DEFAULT_ROWS); small = s; el.classList.toggle('tl-small', small); el.classList.toggle('tl-wide', wide); drawChips(); need(1); }; const ro = new ResizeObserver(measure); ro.observe(el); el.dataset.pane = pane;

  // ─── keys, wheels and pads
  const nudge = (d: number) => { if (!m.slots.length) return; const ds = m.slots[0].lap.ds, s = clamp((m.cursor ?? m.range.a) + d * ds, 0, (m.slots[0].lap.n - 1) * ds); setCursor(s); const r = m.range, span = r.b - r.a; if (s < r.a + span * 0.04 || s > r.b - span * 0.04) setRange(panBy(r, s < r.a + span * 0.04 ? s - r.a - span * 0.04 : s - r.b + span * 0.04, m.track.length)); };
  const zoom = (f: number) => { if (m.slots.length) setRange(zoomAt(m.range, m.cursor ?? (m.range.a + m.range.b) / 2, f, m.track.length)); }, hop = (d: 1 | -1) => { if (!rows.length) return; const s = m.cursor ?? 0, L = [...rows].sort((a, b) => a.apex - b.apex), n = d > 0 ? L.find(r => r.apex > s + 6) ?? L[0] : [...L].reverse().find(r => r.apex < s - 6) ?? L[L.length - 1]; toCorner(n); setCursor(n.apex); };
  const onKey = (e: KeyboardEvent) => { if (e.ctrlKey || e.metaKey || e.altKey || pop || !el.contains(document.activeElement)) return; const g = document.activeElement === stack.el, k = e.key; let used = true; if (k === '+' || k === '=') zoom(0.7); else if (k === '-' || k === '_') zoom(1 / 0.7); else if (k === '0' || (g && k === 'Home')) setRange({ a: 0, b: m.track.length }); else if (g && k === 'ArrowLeft') nudge(e.shiftKey ? -10 : -1); else if (g && k === 'ArrowRight') nudge(e.shiftKey ? 10 : 1); else if (k === 'Enter' && document.activeElement instanceof HTMLTableRowElement) (document.activeElement as HTMLElement).click(); else used = false; if (used) { e.preventDefault(); e.stopPropagation(); } }; el.addEventListener('keydown', onKey);
  drawChips(); gather((params.track as string | undefined) ?? null, (params.lap as string | undefined) ?? null); void load();
  const api: TelemetryScreen & { parts: unknown } = {
    /** For the test page's timing only. */ parts: { stack, map, grip },
    update(): void { /* everything is drawn when it changes */ },
    handle(a: ActionId): boolean {
      if (pop) { if (a === 'uiBack') { closePop(); return true; } if (a === 'uiNextTab' || a === 'uiPrevTab') return true; return false; } const g = document.activeElement === stack.el;
      if (a === 'uiNextTab') { hop(1); return true; } if (a === 'uiPrevTab') { hop(-1); return true; } if (g && a === 'uiLeft') { nudge(-2); return true; } if (g && a === 'uiRight') { nudge(2); return true; } if (g && a === 'uiSelect') { if (isWhole(m.range, m.track.length)) zoom(0.25); else setRange({ a: 0, b: m.track.length }); return true; }
      if (a === 'uiBack' && m.track && !isWhole(m.range, m.track.length)) { setRange({ a: 0, b: m.track.length }); return true; } return false;
    },
    dispose(): void { dead = true; if (raf) cancelAnimationFrame(raf); ro.disconnect(); stack.dispose(); map.dispose(); grip.dispose(); el.remove(); },
  };
  return api;
}
