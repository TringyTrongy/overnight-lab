// A complete stand-in for AppApi with believable data, for building UI without the game.
//   const app = createMockApp({ live: true });          // live: a race is running, app.live() moves when you call app.mock.tick(dt)
// Real cars and circuits are used as soon as src/cars and src/track/library.ts exist.
import type { AppApi, DeepPartial, LiveView, ReplayControl, Settings, StandingRow } from '../src/app/api';
import { defaultAssists, defaultEnvironment, TELEMETRY_DS, type CarSetup, type CarSpec, type CarState, type LapRecord, type LapTelemetry, type RaceConfig, type RaceResult, type TelemetryChannel, type TrackDef, type WheelState } from '../src/core/types';
import { Rng } from '../src/core/rng';
import { clamp01, mod } from '../src/core/math';
import type { CameraMode } from '../src/render/types';
import { TrackModel } from '../src/track/model';
import { PRESETS } from '../src/render/quality';
import { createMockCareer, mockResult as resultFor } from './mock-career';
import { createMockInput, type MockInput } from './mock-input';
import { MOCK_CARS, mockSetup } from './mock-cars';
import { MOCK_TRACKS } from './mock-tracks';

const carsMod = Object.values(import.meta.glob('../src/cars/index.ts', { eager: true }))[0] as { CARS?: CarSpec[]; defaultSetup?: (s: CarSpec) => CarSetup } | undefined;
const libMod = Object.values(import.meta.glob('../src/track/library.ts', { eager: true }))[0] as { TRACKS?: TrackDef[] } | undefined;
export const mockCars: CarSpec[] = carsMod?.CARS?.length ? carsMod.CARS : MOCK_CARS;
export const mockTracks: TrackDef[] = libMod?.TRACKS?.length ? libMod.TRACKS : MOCK_TRACKS;
export const mockDefaultSetup = (s: CarSpec): CarSetup => (carsMod?.defaultSetup ?? mockSetup)(s);

export interface MockOptions { live?: boolean; firstRun?: boolean; career?: boolean; settings?: DeepPartial<Settings>; laps?: LapRecord[]; config?: RaceConfig }
export interface MockApp extends AppApi {
  input: MockInput;
  mock: { tick(dt: number): void; log: string[]; started: RaceConfig[]; setLive(c: RaceConfig | null): void; setResult(r: RaceResult | null): void; stageCanvas(c: HTMLCanvasElement): void };
}
export const mockSettings = (): Settings => ({
  version: 1, player: { name: 'Mira Okonkwo', number: 27, paint: '#c9cdd0' },
  quality: { ...PRESETS.high },
  audio: { master: 0.8, engine: 0.9, tyres: 0.9, effects: 0.8, opponents: 0.7, ui: 0.6, muted: false },
  display: { units: 'kmh', fov: 60, cockpitFov: 68, headMotion: 0.5, shake: 0.5, lookToApex: 0.3, hud: { standings: true, map: true, tyres: true, delta: true, inputs: true, telemetry: false, radio: true, scale: 1 }, colourSafe: false, reducedMotion: false, defaultCamera: 'chase' },
  assists: defaultAssists(), input: {}, setups: {}, opponents: { count: 11, skill: 0.55, aggression: 0.45 },
});
const merge = (a: any, b: any) => { for (const k of Object.keys(b)) if (b[k] !== undefined) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') merge(a[k], b[k]); else a[k] = b[k]; } return a; };
const NAMES = ['Tomas Rehn', 'Ayla Demirci', 'Jonas Brandt', 'Mira Okonkwo', 'Sofia Lindqvist', 'Kwame Asante', 'Lucía Ferrer', 'Piotr Zielak', 'Hana Mizushima', 'Owen Pryce', 'Noor Haddad', 'Matteo Rusk'];
const PAINTS = ['#8a4b3c', '#d8d3c4', '#2f4a5c', '#c9cdd0', '#5b6b4a', '#22282c', '#a89a6b', '#6a6f86', '#e0e0e0', '#3a4a45', '#7a5a6a', '#4c5a66'];
export function mockRaceConfig(track?: string, carId?: string): RaceConfig {
  const car = carId ?? (mockCars.find(c => c.class === 'gt') ?? mockCars[0]).id;
  return { kind: 'race', track: track ?? mockTracks[0].id, laps: 8, entries: NAMES.map((name, i) => ({ name, carId: car, number: 3 + i * 8, paint: PAINTS[i], ai: i === 3 ? null : { skill: 0.55, aggression: 0.45, seed: i + 1 } })), env: { ...defaultEnvironment(), timeOfDay: 18.4 }, rules: { trackLimits: true, penalties: true, jumpStart: true, mandatoryPit: false, flags: true }, assists: defaultAssists(), timeScale: 1, seed: 1 };
}
const makeWheel = (): WheelState => ({ travel: 0, travelVel: 0, omega: 0, spin: 0, steer: 0, camber: 0, load: 3500, fx: 0, fy: 0, mz: 0, slipRatio: 0, slipAngle: 0, slip: 0, slideSpeed: 0, tempIn: 88, tempMid: 85, tempOut: 80, tempCore: 82, pressure: 188, wear: 0.12, brakeTemp: 320, contact: true, surface: 0, cx: 0, cy: 0, cz: 0 });
export const mockCarState = (): CarState => ({ pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, vel: { x: 0, y: 0, z: 0 }, angVel: { x: 0, y: 0, z: 0 }, wheels: [makeWheel(), makeWheel(), makeWheel(), makeWheel()], speed: 0, gLong: 0, gLat: 0, gVert: 1, rpm: 1000, gear: 1, shifting: false, limiter: false, throttle: 0, brake: 0, clutch: 0, steer: 0, handbrake: 0, absActive: false, tcActive: false, scActive: false, fuel: 30, boost: 0, damage: { front: 0.12, rear: 0, left: 0, right: 0, aero: 0.05, engine: 0, suspension: 0 }, steerTorque: 0, s: 0, lat: 0, downforce: 0, drag: 0, draft: 0 });

/** A rough speed profile from curvature: grip-limited corners, then acceleration and braking limits. */
function profile(tr: TrackModel, k = 1): { v: Float32Array; t: Float32Array; lap: number } {
  const n = tr.n, v = new Float32Array(n), t = new Float32Array(n + 1);
  for (let i = 0; i < n; i++) v[i] = Math.min(74, Math.sqrt((15.5 * k) / Math.max(1e-4, Math.abs(tr.curvature[i]))));
  for (let p = 0; p < 2; p++) { for (let i = 1; i <= n; i++) v[i % n] = Math.min(v[i % n], Math.sqrt(v[i - 1] ** 2 + 2 * tr.ds * k * Math.max(0.6, 8.5 - v[i - 1] * 0.1))); for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % n] ** 2 + 2 * tr.ds * 13 * k)); }
  for (let i = 0; i < n; i++) t[i + 1] = t[i] + tr.ds / Math.max(3, v[i]); return { v, t, lap: t[n] };
}
const CH: TelemetryChannel[] = ['time', 'speed', 'throttle', 'brake', 'steer', 'gear', 'rpm', 'gLat', 'gLong', 'lat', 'tyreTempFL', 'tyreTempFR', 'tyreTempRL', 'tyreTempRR', 'slipF', 'slipR', 'rideF', 'rideR', 'fuel'];
export function mockTelemetry(record: LapRecord, tr: TrackModel, seed = 1): LapTelemetry {
  const p = profile(tr, 1), n = Math.floor(tr.length / TELEMETRY_DS), c = Object.fromEntries(CH.map(k => [k, new Float32Array(n)])) as LapTelemetry['channels'], r = new Rng(seed), scale = record.time / p.lap, ph = r.range(0, 6);
  for (let i = 0; i < n; i++) {
    const j = Math.min(tr.n - 1, Math.round((i * TELEMETRY_DS) / tr.ds)), v = p.v[j] / scale + Math.sin(i / 17 + ph) * 0.8, v2 = p.v[(j + 3) % tr.n] / scale, acc = ((v2 * v2 - p.v[j] * p.v[j] / scale / scale) / 2) / (3 * tr.ds), kv = tr.curvature[j], gear = Math.max(1, Math.min(6, Math.ceil(v / 12.5)));
    c.time[i] = p.t[j] * scale + Math.sin(i / 40 + ph) * 0.05; c.speed[i] = v; c.throttle[i] = clamp01(acc > -0.5 ? 0.35 + acc / 6 + (v > 70 ? 1 : 0) : 0); c.brake[i] = clamp01(-acc / 12); c.steer[i] = -kv * 14; c.gear[i] = gear; c.rpm[i] = 3800 + ((v / 12.5) % 1) * 4200;
    c.gLat[i] = (-kv * v * v) / 9.81; c.gLong[i] = acc / 9.81; c.lat[i] = Math.sin(i / 23 + ph * 0.1) * 3; const h = 78 + Math.min(26, Math.abs(c.gLat[i]) * 14); c.tyreTempFL[i] = h + (kv < 0 ? 8 : 0); c.tyreTempFR[i] = h + (kv > 0 ? 6 : 0); c.tyreTempRL[i] = h - 3; c.tyreTempRR[i] = h - 4; c.slipF[i] = Math.abs(c.gLat[i]) * 0.55; c.slipR[i] = Math.abs(c.gLat[i]) * 0.5 + c.throttle[i] * 0.2; c.rideF[i] = 0.062 - v * 0.0003; c.rideR[i] = 0.07 - v * 0.00025; c.fuel[i] = 32 - (i / n) * 1.9;
  }
  return { record, n, ds: TELEMETRY_DS, channels: c };
}
export function createMockApp(o: MockOptions = {}): MockApp {
  const log: string[] = [], started: RaceConfig[] = [], input = createMockInput(), subs = new Set<(s: Settings) => void>(), models = new Map<string, TrackModel>();
  // What the real InputManager adds to the contract
  { let rot = 900, at = 0, on = false, passed = false; const c = input.calibrate, start = c.start, next = c.next; Object.assign(input, { conflictsFor: (a: string) => (a === 'pit' ? [{ action: 'uiDown', label: 'Menu down' }] : []), removeBinding() {}, deviceInfo: (id: string) => (id === 'whl0' ? { calibrated: on, confidence: 'family', rotation: rot } : null), setDeviceRotation: (_: string, d: number) => { rot = d; }, diagnostics: async () => 'platform windows\npad 1 "T248 (Vendor: 044f Product: b696)" read as wheel T248, family\nstatus off: Force feedback is off.' }); c.start = d => { at = 0; start(d); }; c.next = () => { at++; next(); on = c.step === null; }; Object.defineProperty(c, 'progress', { get: () => at / 6 }); Object.defineProperties(input.ffb, { force: { get: () => (input.ffb.status === 'force' ? 0.35 : 0) }, clip: { get: () => 0 }, tested: { get: () => passed } }); const t = input.ffb.test; input.ffb.test = () => { passed = true; t(); }; }
  let settings = merge(mockSettings(), o.settings ?? {}) as Settings; if (o.firstRun) settings.player.name = '';
  const user: TrackDef[] = [{ ...mockTracks[1], id: 'user-1', name: 'Back garden GP', author: 'Mira Okonkwo', blurb: 'My first try at a hill climb with a sharp left at the top.' }];
  const get = (id: string) => [...mockTracks, ...user].find(t => t.id === id) ?? null, model = (d: TrackDef) => { let m = models.get(d.id); if (!m || m.def !== d) models.set(d.id, (m = new TrackModel(d))); return m; };
  const gt = (mockCars.find(c => c.class === 'gt') ?? mockCars[0]).id, club = (mockCars.find(c => c.class === 'club') ?? mockCars[0]).id;
  const mkLap = (id: string, tr: TrackDef, carId: string, dt: number, driver = settings.player.name || 'You', valid = true, i = 0): LapRecord => { const t = profile(new TrackModel(tr, { terrain: false, ds: 4 })).lap + dt; return { id, trackId: tr.id, carId, driver, time: t, sectors: [t * 0.31, t * 0.36, t * 0.33], valid, date: Date.UTC(2026, 11, 12 + i, 18, 20) }; };
  let laps: LapRecord[] = o.laps ?? [mkLap('l1', mockTracks[0], gt, 1.182), mkLap('l2', mockTracks[0], gt, 0.347, undefined, true, 1), mkLap('l3', mockTracks[0], gt, 0.92, undefined, false, 2), mkLap('l4', mockTracks[0], gt, -0.41, 'Hana Mizushima', true, 3), mkLap('l5', mockTracks[0], club, 14.2, undefined, true, 4), mkLap('l6', mockTracks[1], club, 9.6, undefined, true, 5)];
  let live: (LiveView & { _p: ReturnType<typeof profile> }) | null = null, paused = false, camera: CameraMode = settings.display.defaultCamera, result: RaceResult | null = null, replay: ReplayControl | null = null, stage: HTMLCanvasElement | null = null, stageNote = { car: null as string | null, paint: '#888', track: null as TrackDef | null };
  const shorts = (n: string) => n.split(' ').pop()!.normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
  const makeLive = (cfg: RaceConfig) => {
    const def = typeof cfg.track === 'string' ? get(cfg.track) ?? mockTracks[0] : cfg.track, tr = model(def), p = profile(tr), me = Math.max(0, cfg.entries.findIndex(e => !e.ai));
    const standings: StandingRow[] = cfg.entries.map((e, i) => ({ car: i, name: e.name, short: shorts(e.name), number: e.number, paint: e.paint ?? '#888', carId: e.carId, position: i + 1, lap: 3, gapLeader: i ? i * 1.37 : null, gapAhead: i ? 1.37 : null, lapsDown: 0, lastLap: p.lap + 0.4 + i * 0.13, bestLap: p.lap + 0.1 + i * 0.11, inPit: false, pits: 0, penalty: i === 5 ? 5 : 0, status: 'running', human: !e.ai, s: 0, compound: 'medium' }));
    live = { _p: p, config: cfg, track: tr, phase: 'green', time: p.lap * 2.3, lights: -1, player: me, car: mockCarState(), standings, lap: 3, lapsTotal: cfg.kind === 'race' ? cfg.laps : null, lapTime: p.lap * 0.3, lapValid: true, lastLap: p.lap + 0.72, bestLap: p.lap + 0.31, sessionBest: p.lap + 0.1, sectors: { current: 0, times: [null, null, null], best: [p.lap * 0.31, p.lap * 0.36, p.lap * 0.33] }, delta: -0.12, deltaTrend: 0, wrongWay: false, flag: 'green', env: { ...defaultEnvironment(), ...cfg.env }, pit: { state: 'none', limiter: false, requested: false, serviceLeft: 0, plan: { fuel: 20, compound: 'medium', changeTyres: true, repair: true } }, fuelLaps: 6.4, speedLimit: null, assistsActive: { abs: false, tc: false, sc: false }, events: [] };
    step(0);
  };
  const step = (dt: number) => {
    const L = live; if (!L) return; const tr = L.track, p = L._p; L.time += dt; L.lapTime += dt; const ev: any[] = [];
    if (L.lapTime >= p.lap) { L.lapTime -= p.lap; L.lap++; L.lastLap = p.lap + 0.4; L.sectors.times = [null, null, null]; ev.push({ type: 'lap', car: L.player, lap: L.lap - 1, time: L.lastLap, valid: true, personalBest: false, sessionBest: false }); }
    const at = (tt: number) => { tt = mod(tt, p.lap); let a = 0, b = tr.n; while (b - a > 1) { const m = (a + b) >> 1; if (p.t[m] <= tt) a = m; else b = m; } return a + (tt - p.t[a]) / Math.max(1e-6, p.t[a + 1] - p.t[a]); };
    for (const r of L.standings) r.s = mod(at(L.lapTime - (r.position - L.standings[L.player].position) * 1.37) * tr.ds, tr.length);
    const q = at(L.lapTime), i = Math.floor(q) % tr.n, v = p.v[i], a = (p.v[(i + 3) % tr.n] ** 2 - v * v) / (6 * tr.ds), kv = tr.curvature[i], c = L.car, lat = Math.sin(L.time * 0.5) * 2;
    c.s = q * tr.ds; c.lat = lat; const o2 = { pos: c.pos, quat: c.quat }; tr.poseAt(c.s, lat, o2); c.vel.x = tr.tx[i] * v; c.vel.z = tr.tz[i] * v; c.speed = v; c.gLat += ((-kv * v * v) / 9.81 - c.gLat) * 0.3; c.gLong += (a / 9.81 - c.gLong) * 0.3; c.throttle = clamp01(a > -0.5 ? 0.35 + a / 6 + (v > 70 ? 1 : 0) : 0); c.brake = clamp01(-a / 12); c.steer = Math.max(-1, Math.min(1, -kv * 22)); c.gear = Math.max(1, Math.min(6, Math.ceil(v / 12.5))); c.rpm = 3800 + ((v / 12.5) % 1) * 4300; c.limiter = c.rpm > 8000; c.downforce = v * v * 2.2; c.drag = v * v * 0.7; c.fuel = Math.max(0, c.fuel - dt * 0.02); c.steerTorque = -kv * 180; c.draft = 0.2;
    c.wheels.forEach((w, k) => { const left = k % 2 === 0, out = (kv < 0) === left, l = 3400 + (out ? 1 : -1) * Math.abs(c.gLat) * 1100 + (k < 2 ? -1 : 1) * c.gLong * 500; w.load = Math.max(0, l); w.slip = Math.min(1.4, Math.abs(c.gLat) * (out ? 0.62 : 0.4) + c.brake * 0.4); w.slipAngle = -c.gLat * 0.05; w.omega = v / 0.33; w.spin += w.omega * dt; w.travel = (l - 3500) / 150000; const tgt = 76 + w.slip * 26; w.tempMid += (tgt - w.tempMid) * Math.min(1, dt * 0.4); w.tempIn = w.tempMid + 5; w.tempOut = w.tempMid - 5 + (out ? 6 : 0); w.tempCore = w.tempMid - 3; w.brakeTemp += (240 + c.brake * 520 - w.brakeTemp) * Math.min(1, dt * 0.8); w.wear = Math.min(1, w.wear + dt * 0.0004); w.slideSpeed = Math.max(0, w.slip - 0.9) * 6; });
    const f = c.s / tr.length, cur = f < tr.sectors[1] / tr.length ? 0 : f < tr.sectors[2] / tr.length ? 1 : 2; if (cur !== L.sectors.current) { if (cur > 0) L.sectors.times[cur - 1] = L.sectors.best[cur - 1]! + (cur === 1 ? -0.083 : 0.127); ev.push({ type: 'sector', car: L.player, sector: L.sectors.current, time: 30, delta: -0.083 }); L.sectors.current = cur; }
    const d = Math.sin(L.time * 0.23) * 0.45; L.deltaTrend = L.delta === null ? 0 : d - L.delta; L.delta = d; L.assistsActive.abs = c.absActive = c.brake > 0.9; L.events = ev;
  };
  const drawStage = () => { // a dusk pit wall: only so that menus can be judged over something
    if (!stage) return; const w = (stage.width = innerWidth), h = (stage.height = innerHeight), g = stage.getContext('2d')!, H = h * 0.52, sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#1b2732'); sky.addColorStop(0.7, '#4c5a63'); sky.addColorStop(1, '#a3978a'); g.fillStyle = sky; g.fillRect(0, 0, w, H);
    g.fillStyle = '#20262a'; for (let x = 0, r = new Rng(4); x < w; x += 60) g.fillRect(x, H - r.range(6, 34), 61, 60); const gr = g.createLinearGradient(0, H, 0, h); gr.addColorStop(0, '#3a3d3e'); gr.addColorStop(1, '#191b1c'); g.fillStyle = gr; g.fillRect(0, H, w, h);
    g.strokeStyle = '#8d908c'; g.lineWidth = 3; for (const k of [-0.9, -0.1, 0.7, 1.6]) { g.beginPath(); g.moveTo(w * 0.62, H); g.lineTo(w * (0.5 + k), h); g.stroke(); }
    if (stageNote.car) { const cx = w * 0.56, cy = h * 0.6, s = Math.min(w, h) / 900; g.save(); g.translate(cx, cy); g.scale(s, s); g.fillStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.ellipse(0, 62, 270, 20, 0, 0, 7); g.fill(); g.fillStyle = stageNote.paint; g.beginPath(); g.moveTo(-250, 45); g.lineTo(-250, -5); g.quadraticCurveTo(-190, -30, -110, -38); g.quadraticCurveTo(-50, -88, 40, -86); g.quadraticCurveTo(120, -80, 160, -34); g.lineTo(245, -28); g.lineTo(252, 45); g.fill(); g.fillStyle = '#14181b'; g.beginPath(); g.moveTo(-90, -38); g.quadraticCurveTo(-45, -76, 35, -76); g.quadraticCurveTo(95, -72, 125, -36); g.fill(); for (const x of [-160, 165]) { g.fillStyle = '#0c0e0f'; g.beginPath(); g.arc(x, 38, 42, 0, 7); g.fill(); g.fillStyle = '#6b7073'; g.beginPath(); g.arc(x, 38, 24, 0, 7); g.fill(); } g.restore(); }
  };
  const app: MockApp = {
    settings: { get value() { return settings; }, patch(p) { settings = merge(structuredClone(settings), p); log.push('patch ' + JSON.stringify(p)); subs.forEach(f => f(settings)); }, reset(s) { const d = mockSettings(); settings = s ? { ...settings, [s]: d[s] } : d; log.push('reset ' + (s ?? 'all')); subs.forEach(f => f(settings)); }, subscribe(f) { subs.add(f); return () => subs.delete(f); } },
    tracks: { all: () => [...mockTracks, ...user], builtIn: () => mockTracks, user: () => user, get, async save(d) { const i = user.findIndex(t => t.id === d.id); if (i < 0) user.push(d); else user[i] = d; }, async remove(id) { const i = user.findIndex(t => t.id === id); if (i >= 0) user.splice(i, 1); }, toCode: d => 'CP1.' + btoa(unescape(encodeURIComponent(JSON.stringify(d)))), fromCode(c) { if (!c.trim().startsWith('CP1.')) throw new Error('That is not a circuit code. Circuit codes start with "CP1.".'); try { return JSON.parse(decodeURIComponent(escape(atob(c.trim().slice(4))))); } catch { throw new Error('The circuit code is damaged or cut short. Copy the whole code and try again.'); } } },
    laps: { best: (t, c) => laps.filter(l => l.trackId === t && l.valid && (!c || l.carId === c)).sort((a, b) => a.time - b.time)[0] ?? null, list: t => laps.filter(l => !t || l.trackId === t), async telemetry(id) { const r = laps.find(l => l.id === id), d = r && get(r.trackId); return r && d ? mockTelemetry(r, model(d), id.length + id.charCodeAt(1)) : null; }, async remove(id) { laps = laps.filter(l => l.id !== id); }, async exportGhost(id) { const l = laps.find(x => x.id === id); if (!l) throw new Error('That lap no longer exists.'); return 'CPG1.' + btoa(unescape(encodeURIComponent(JSON.stringify(l)))); }, async importGhost(code) { if (!code.trim().startsWith('CPG1.')) throw new Error('That is not a ghost code. Ghost codes start with "CPG1.".'); let l: LapRecord; try { l = JSON.parse(decodeURIComponent(escape(atob(code.trim().slice(5))))); } catch { throw new Error('The ghost code is damaged or cut short. Copy the whole code and try again.'); } l = { ...l, id: 'g' + laps.length }; laps.push(l); return l; } },
    career: createMockCareer(mockCars, mockTracks, o.career !== false), input,
    async start(c, prog) { started.push(c); log.push('start ' + c.kind); const st: [string, number][] = [['Reading the circuit', 0.1], ['Building the ground', 0.35], ['Planting the scenery', 0.6], ['Preparing the cars', 0.85], ['Warming the tyres', 1]]; for (const [l, f] of st) { prog?.(l, f); await new Promise(r => setTimeout(r, (globalThis as any).__mockLoad ?? 60)); } result = null; makeLive(c); },
    live: () => live, pause(on) { paused = on; log.push('pause ' + on); }, get paused() { return paused; }, restart() { log.push('restart'); if (live) makeLive(live.config); paused = false; }, quit() { log.push('quit'); live = null; paused = false; },
    setCamera(m) { camera = m; }, get camera() { return camera; }, requestPit(p) { if (live) { live.pit.requested = !!p; if (p) live.pit.plan = p; } }, setAssists(a) { settings = merge(structuredClone(settings), { assists: a }); subs.forEach(f => f(settings)); },
    lastResult: () => result, sessionTelemetry(car) { const L = live; const d = L ? L.track : model(mockTracks[0]); return [0, 1, 2].map(i => mockTelemetry({ id: `s${car}-${i}`, trackId: d.def.id, carId: gt, driver: NAMES[car] ?? 'You', time: profile(d).lap + 0.9 - i * 0.24, sectors: [30, 34, 31], valid: i !== 1, date: 0 }, d, i + car * 5)); },
    replay: () => replay, openReplay() { log.push('openReplay'); replay = { playing: true, speed: 1, time: 0, duration: 612, focus: 3, camera: 'tv', seek(t) { replay!.time = t; }, set(p) { Object.assign(replay!, p); }, highlights: [{ t: 0, label: 'Start' }, { t: 148, label: 'Contact at Heron' }, { t: 402, label: 'Pass for third' }] }; }, closeReplay() { replay = null; },
    stage: { showCar(c, p) { log.push('stage car ' + c); stageNote = { car: c, paint: p, track: null }; drawStage(); }, showTrack(t) { stageNote = { car: null, paint: '', track: t }; drawStage(); }, showEmpty() { stageNote = { car: null, paint: '', track: null }; drawStage(); }, orbit() {} },
    vr: { supported: async () => false, async enter() {}, exit() {}, active: false }, uiSound(k) { log.push('sound ' + k); }, fullscreen() { log.push('fullscreen'); },
    mock: { log, started, tick(dt) { app.input.poll(dt, live?.car.speed ?? 0); if (!paused) step(dt); if (replay?.playing) replay.time = Math.min(replay.duration, replay.time + dt * replay.speed); }, setLive(c) { if (c) makeLive(c); else live = null; }, setResult(r) { result = r; }, stageCanvas(c) { stage = c; drawStage(); addEventListener('resize', drawStage); } },
  };
  if (o.live || o.config) makeLive(o.config ?? mockRaceConfig()); return app;
}
export const mockResult = (cfg: RaceConfig = mockRaceConfig(), playerPos = 3): RaceResult => resultFor(cfg, playerPos);
