// A look inside the racing line solver: path by speed, traces, and how the lap time fell.
// ?track=arvenna&car=oriole-or12&line=attack&wet=0.4&solve=1 (solve=1 ignores stored lines and uses the worker)
import '@fontsource-variable/saira/wdth.css';
import { CARS, carById, defaultSetup } from '../src/cars';
import type { RacingLine } from '../src/core/types';
import { buildEnvelope } from '../src/ai/ggv';
import { solveInWorker, storedLines, type LineJob, type LineName, type RacingLines } from '../src/ai/lines';
import { brakingPoints, lineBounds, PathEvaluator, solveRacingLine, type LineOptions } from '../src/ai/raceline';
import { TRACKS, trackById } from '../src/track/library';
import { TrackModel } from '../src/track/model';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T, q = new URLSearchParams(location.search), sel = (id: string) => $<HTMLSelectElement>(id);
sel('track').innerHTML = TRACKS.map(t => `<option value="${t.id}">${t.name}</option>`).join(''); sel('car').innerHTML = CARS.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
sel('track').value = q.get('track') ?? TRACKS[1].id; sel('car').value = q.get('car') ?? 'brannock-bulwark-gt'; sel('which').value = q.get('line') ?? 'ideal'; sel('cond').value = q.get('wet') ?? '0';
// One blue, dark to light, checked against the dark panel
const RAMP = ['#1c5cab', '#256abf', '#2a78d6', '#3987e5', '#5598e7', '#6da7ec', '#86b6ef', '#9ec5f4', '#b7d3f6', '#cde2fb'];
let track: TrackModel, lines: RacingLines | null = null, history: NonNullable<LineOptions['history']> = [], job: LineJob | null = null, hover: ((s: number) => void)[] = [], run = 0;

/** A line chart against distance (or step). Series share one axis. */
function chart(id: string, H: number, xs: [number, number], series: { y: ArrayLike<number>; x: (i: number) => number; colour: string }[], range: [number, number], ticks: number[], xLabel: (x: number) => string, linked: boolean): void {
  const W = 900, L = 44, B = 20, X = (x: number) => L + ((x - xs[0]) / (xs[1] - xs[0])) * (W - L - 8), Y = (y: number) => 8 + (1 - (Math.min(range[1], Math.max(range[0], y)) - range[0]) / (range[1] - range[0])) * (H - B - 8);
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(q => (xs[1] - xs[0]) / q <= 8) ?? 2000; let g = '';
  for (const t of ticks) g += `<path class="grid" d="M${L} ${Y(t)}H${W - 8}"/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`; for (let x = Math.ceil(xs[0] / step) * step; x <= xs[1]; x += step) g += `<text x="${X(x)}" y="${H - 4}" text-anchor="${x === xs[0] ? 'start' : 'middle'}">${xLabel(x)}</text>`;
  for (const s of series) { let d = ''; for (let i = 0; i < s.y.length; i++) d += `${i ? 'L' : 'M'}${X(s.x(i)).toFixed(1)} ${Y(s.y[i]).toFixed(1)}`; g += `<path class="l" stroke="${s.colour}" d="${d}"/>`; }
  $(id).innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${id}">${g}<path class="x" stroke="#edebe4" d=""/></svg>`; if (!linked) return;
  const svg = $(id).firstElementChild as SVGSVGElement, cross = svg.querySelector('.x')!; hover.push(s => cross.setAttribute('d', `M${X(s)} 8V${H - B}`));
  svg.onpointermove = e => { const r = svg.getBoundingClientRect(), s = ((((e.clientX - r.left) / r.width) * W - L) / (W - L - 8)) * (xs[1] - xs[0]) + xs[0]; if (s >= 0 && s <= xs[1]) for (const h of hover) h(s); };
}
const nice = (lo: number, hi: number, n = 4) => { const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 5, 10].map(q => q * p).find(q => q >= raw)!, out: number[] = []; for (let t = Math.ceil(lo / st) * st; t <= hi + 1e-9; t += st) out.push(Math.round(t * 1000) / 1000); return out; };

function draw(): void {
  if (!lines) return; hover = []; const line: RacingLine = lines[sel('which').value as LineName], car = carById(sel('car').value), n = line.n, L = track.length, E = new PathEvaluator(track, buildEnvelope(car, defaultSetup(car), { wetness: Number(sel('cond').value) }), n); E.fill(line); const { path: P, sim } = E, b = lineBounds(track, n, car.body.width), vmax = Math.max(...line.speed), vmin = Math.min(...line.speed);
  $('time').textContent = `${Math.floor(line.lapTime / 60)}:${(line.lapTime % 60).toFixed(3).padStart(6, '0')}`;
  // Map
  const o = track.bounds, w = o.maxX - o.minX + 40, h = o.maxZ - o.minZ + 40, scale = Math.max(w, h * 1.1) / 700, pt = (i: number, lat: number) => `${(P.cx[i] + lat * P.rx[i]).toFixed(1)} ${(P.cz[i] + lat * P.rz[i]).toFixed(1)}`; let left = '', right = '', cars = '';
  for (let i = 0; i < n; i += 2) { left += (i ? 'L' : 'M') + pt(i, -track.interp(track.wl, i * line.ds)); right += (i ? 'L' : 'M') + pt(i, track.interp(track.wr, i * line.ds)); }
  for (let i = 0; i < n; i += 2) { const c = RAMP[Math.min(9, Math.floor(((line.speed[i] - vmin) / (vmax - vmin)) * 10))]; cars += `<path d="M${pt(i, line.lat[i])}L${pt((i + 1) % n, line.lat[(i + 1) % n])}L${pt((i + 2) % n, line.lat[(i + 2) % n])}" stroke="${c}"/>`; }
  const zoom = q.get('zoom')?.split(',').map(Number), box = zoom ? [zoom[0] - zoom[2], zoom[1] - zoom[2], 2 * zoom[2], 2 * zoom[2]] : [o.minX - 20, o.minZ - 20, w, h], lw = zoom ? 1.6 : 3 * scale;
  $('map').innerHTML = `<svg viewBox="${box.join(' ')}" style="max-height:640px" role="img" aria-label="Track map"><path d="${left}Z${right}Z" fill="#272c30" fill-rule="evenodd" stroke="#3b4247" stroke-width="${scale}"/><g fill="none" stroke-width="${lw}" stroke-linecap="round">${cars}</g><circle id="dot" r="${6 * scale}" fill="#edebe4" stroke="#121517" stroke-width="${2 * scale}"/></svg>`;
  $('ramp').innerHTML = `${(vmin * 3.6).toFixed(0)} km/h <span style="display:flex">${RAMP.map(c => `<b style="width:18px;height:10px;background:${c}"></b>`).join('')}</span> ${(vmax * 3.6).toFixed(0)} km/h`;
  const s = (i: number) => i * line.ds, kmh = Float64Array.from(line.speed, v => v * 3.6), lim = Float64Array.from(sim.vLim, v => v * 3.6), top = Math.ceil((vmax * 3.6 + 10) / 50) * 50, k = Float64Array.from(line.curvature, v => v * 1000), km = Math.max(...k.map(Math.abs)) * 1.05, lm = Math.max(...b.hi, ...b.lo.map(Math.abs)) + 0.3, x = (v: number) => `${v} m`;
  chart('speed', 210, [0, L], [{ y: lim, x: s, colour: '#5c656a' }, { y: kmh, x: s, colour: '#3987e5' }], [0, top], nice(0, top), x, true); chart('curv', 130, [0, L], [{ y: k, x: s, colour: '#3987e5' }], [-km, km], nice(-km, km), x, true);
  chart('lat', 130, [0, L], [{ y: b.lo, x: s, colour: '#5c656a' }, { y: b.hi, x: s, colour: '#5c656a' }, { y: line.lat, x: s, colour: '#3987e5' }], [-lm, lm], nice(-lm, lm), x, true);
  if (history.length) { const y = history.map(p => p.lapTime), a = Math.min(...y), z = Math.max(...y), pad = (z - a) * 0.08 + 0.01; chart('hist', 130, [0, y.length - 1], [{ y, x: i => i, colour: '#3987e5' }], [a - pad, z + pad], nice(a, z, 3), v => String(v), false); }
  $('zones').innerHTML = '<tr><th>Starts</th><th>Slowest at</th><th>From</th><th>To</th></tr>' + brakingPoints(line).map(p => `<tr><td>${p.s.toFixed(0)} m</td><td>${p.sEnd.toFixed(0)} m</td><td>${(p.vIn * 3.6).toFixed(0)}</td><td>${(p.vMin * 3.6).toFixed(0)} km/h</td></tr>`).join('');
  hover.push(at => { const i = Math.round(at / line.ds) % n, [cx, cy] = pt(i, line.lat[i]).split(' '), d = document.getElementById('dot')!; d.setAttribute('cx', cx); d.setAttribute('cy', cy); const r = Math.abs(1 / line.curvature[i]); $('read').textContent = `${at.toFixed(0)} m: ${(line.speed[i] * 3.6).toFixed(0)} km/h, ${r > 2000 ? 'straight' : `radius ${r.toFixed(0)} m`}, ${((line.speed[i] ** 2 * Math.abs(line.curvature[i])) / 9.81).toFixed(2)} g sideways`; }); for (const f of hover) f(Number(q.get('at') ?? 0));
}
async function load(fresh: boolean): Promise<void> {
  const me = ++run; job?.cancel(); (window as unknown as { __ready: boolean }).__ready = false; track = new TrackModel(trackById(sel('track').value)!, { terrain: false }); const spec = carById(sel('car').value), setup = defaultSetup(spec), options = { wetness: Number(sel('cond').value) };
  let l = fresh ? null : await storedLines(track, spec, setup, options), from = 'Stored line'; if (me !== run) return;
  if (!l) { const t0 = performance.now(); job = solveInWorker({ def: track.def, spec, setup, options }, (d, t) => { $('note').textContent = `Solving ${(d * 100).toFixed(0)} %, ${t.toFixed(2)} s`; }); $<HTMLButtonElement>('cancel').disabled = false; try { l = await job.promise; } catch (e) { if (me === run) $('note').textContent = (e as Error).name === 'AbortError' ? 'Stopped' : (e as Error).message; return; } finally { if (me === run) $<HTMLButtonElement>('cancel').disabled = true; } job = null; from = `Solved in ${((performance.now() - t0) / 1000).toFixed(1)} s`; }
  if (me !== run) return; lines = l; history = []; if (q.get('history') !== '0') solveRacingLine(track, spec, setup, { ...options, history }); $('note').textContent = from; draw(); (window as unknown as { __ready: boolean }).__ready = true;
}
for (const id of ['track', 'car', 'cond']) $(id).onchange = () => void load(false); $('which').onchange = draw; $('solve').onclick = () => void load(true); $('cancel').onclick = () => job?.cancel(); void load(q.get('solve') === '1');
