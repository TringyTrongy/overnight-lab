// The game: joins input, the race, the picture, the sound and the menus. One page loop drives all of it. See docs/app.md.
import type { AppApi, ReplayControl, Settings } from './api';
import { createSettingsStore } from './settings';
import { CARS, carById, findCar } from '../cars/index';
import { TRACKS, trackById } from '../track/library';
import { decodeTrack, encodeTrack } from '../track/share';
import { TrackError, validateTrack } from '../track/validate';
import { TrackModel } from '../track/model';
import { defaultEnvironment, type Assists, type Environment, type LapRecord, type RaceConfig, type RacingLine, type RaceResult, type SimEvent, type TrackDef } from '../core/types';
import { rotate, v3 } from '../core/math';
import { makeSnapshot } from '../core/snapshot';
import { InputManager } from '../input/index';
import { Renderer } from '../render/renderer';
import { detectQuality } from '../render/quality';
import type { CameraRig } from '../render/cameras';
import type { CameraMode, CarVisual, FrameInput } from '../render/types';
import { XrSession } from '../render/xr';
import { AudioEngine } from '../audio/index';
import type { AudioUpdate } from '../audio/engine';
import { Career } from '../race/career';
import { createRaceSession } from '../race/create';
import { ghostToRecord } from '../race/ghost';
import { ReplayPlayer } from '../race/replay';
import { codeToGhost, ghostToCode } from '../race/share-ghost';
import { DataStore, IMPORT_PREFIX } from '../race/store';
import type { RacingLines } from '../ai/lines';
import { createUi, type UiHandle } from '../ui/index';
import { clockAi, makeDriver } from './drivers';
import { makeFfbInput, readFeel } from './feel';
import { Follower } from './follower';
import { GhostPacker, type Packed } from './ghost-packer';
import { linesFor, specOf } from './lines';
import { Overlay } from './overlay';
import { LiveRun, type FinishedLap } from './run';
import { Stage } from './stage';
import { VrPanel } from './vr';

/** What stays of a session after it ends, until the next one starts: enough for results, telemetry and the replay. */
interface Kept { run: LiveRun; model: TrackModel; visuals: CarVisual[]; lines: RacingLines | null; config: RaceConfig; saves: boolean; result: RaceResult | null }
export interface AppOptions { /** Name of the database, for tests. */ store?: string; quality?: Settings['quality']['preset'] }
export interface App extends AppApi {
  readonly ui: UiHandle; readonly renderer: Renderer; readonly audio: AudioEngine; readonly store: DataStore; readonly stageState: Stage;
  /** One turn of the loop. The page loop and the headset call it; tests may too. */
  tick(dt: number, draw?: boolean): void;
  readonly run: LiveRun | null; readonly timings: Timings;
  /** Tests: replaces the player's controls for as long as it is set. */
  override: { steer: number; throttle: number; brake: number } | null;
  /** Lets the computer drive the player's car. */
  autopilot(on: boolean, pace?: number): void;
  dispose(): void;
}
/** Running averages, ms of script per frame. */
export interface Timings { sim: number; ai: number; hud: number; draw: number; frame: number; fps: number; steps: number }

const CYCLE: CameraMode[] = ['cockpit', 'hood', 'bumper', 'chase', 'far', 'tv'];
const LEVELS: Assists['tc'][] = ['off', 'factory', 'on'], NOTHING: readonly SimEvent[] = [];
const FLY = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'];
const pause0 = () => new Promise<void>(r => setTimeout(r, 0));
const plain = (e: unknown, or: string): Error => (e instanceof PlayerError ? e : (console.error(e), new PlayerError(or)));
/** An error whose text is meant for the player. */
class PlayerError extends Error { override name = 'PlayerError'; }

export async function createApp(root: HTMLElement, canvas: HTMLCanvasElement, opts: AppOptions = {}): Promise<App> {
  const settings = createSettingsStore({ quality: opts.quality ?? detectQuality().quality.preset }), renderer = new Renderer(canvas, settings.value.quality), input = new InputManager(), audio = new AudioEngine({ quality: PRESET_LOW.has(settings.value.quality.preset) ? 'low' : 'high' });
  /** Precise or simple placing of the other cars, when the player has chosen. */
  const setPlacing = () => { const q = (settings.value.audio as { quality?: 'low' | 'high' }).quality; if (q) audio.setQuality(q); }; setPlacing();
  input.load(settings.value.input); audio.setSettings(settings.value.audio); void input.ffb.resume();
  const store = await DataStore.open(opts.store ? { name: opts.store } as Parameters<typeof DataStore.open>[0] : undefined);
  const career = new Career({ cars: CARS, tracks: TRACKS, now: () => Date.now(), seed: () => (Math.random() * 2 ** 31) | 0, assists: () => settings.value.assists, player: () => settings.value.player }); await store.bindCareer(career);

  // ─── state
  let kept: Kept | null = null, run: LiveRun | null = null, paused = false, loading = 0, abort: AbortController | null = null, dead = false, faults = 0;
  let camera: CameraMode = settings.value.display.defaultCamera, replay: ReplayPlayer | null = null, scene: TrackModel | null = null, sceneCars: CarVisual[] | null = null, sceneGen = 0;
  let starting = false, last = 0, idleDraw = 0, resultsFor = 0, beginIn = 0, hold = 0, lastPreset = JSON.stringify(settings.value.quality), lastInput: unknown = settings.value.input, lastAssists = settings.value.assists, lastCam = settings.value.display.defaultCamera, override: App['override'] = null, seq = 0;
  const models = new WeakMap<TrackDef, TrackModel>(), ffb = makeFfbInput(), T: Timings = { sim: 0, ai: 0, hud: 0, draw: 0, frame: 0, fps: 0, steps: 0 }, panel = new VrPanel(), packer = new GhostPacker(), keys = new Set<string>();
  const view = { yaw: 0, pitch: 0, zoom: 1 }, look = { yaw: 0, pitch: 0, back: false, zoom: 1 }, line: { lat: Float32Array; speed: Float32Array; ds: number; mode: 'corners' | 'full' } = { lat: new Float32Array(0), speed: new Float32Array(0), ds: 1, mode: 'corners' };
  const f: FrameInput = { dt: 0, time: 0, snaps: makeSnapshot(), carCount: 0, focus: 0, camera, env: defaultEnvironment(), events: NOTHING, paused: false, look, line: null, startLights: -1 }, replayEnv = defaultEnvironment();
  const listener: AudioUpdate['listener'] = { pos: v3(), forward: v3(), up: v3(), vel: v3() }, sound: AudioUpdate = { listener, camera, focus: 0, snaps: f.snaps, carCount: 0, events: NOTHING, env: f.env, dt: 0, paused: false }; let heard = false; const pending: SimEvent[] = [];

  const model = (def: TrackDef): TrackModel => { let m = models.get(def); if (!m) models.set(def, (m = new TrackModel(def))); return m; };
  const rig = () => renderer.cameraRig as Partial<CameraRig>;
  function applyDisplay(): void { const s = rig().settings, d = settings.value.display; if (s) { s.fov = d.fov; s.cockpitFov = d.cockpitFov; s.headMotion = d.reducedMotion ? 0 : d.headMotion; s.shake = d.reducedMotion ? 0 : d.shake; s.lookToApex = d.lookToApex; s.director = replay ? 'battles' : 'focus'; } }
  async function ensureTrack(m: TrackModel, env: Environment, onProgress?: (l: string, f: number) => void): Promise<boolean> {
    if (scene === m) return true; const gen = ++sceneGen; scene = null; await renderer.loadTrack(m, env, onProgress); if (gen !== sceneGen) return false; scene = m; applyDisplay(); return true;
  }
  async function ensureCars(v: CarVisual[]): Promise<void> { if (sceneCars === v) return; sceneCars = v; await renderer.setCars(v); }

  // ─── the stage behind the menus
  const stage = new Stage({ renderer, model, reduced: () => settings.value.display.reducedMotion, studio() { sceneGen++; scene = null; renderer.openStudio(); }, error: e => console.error('Stage:', e), async ensureTrack(m, env) { sceneCars = null; return ensureTrack(m, env); } });
  const wakeStage = () => { sceneCars = null; stage.active = true; stage.forget(); };
  const sleepStage = () => { stage.active = false; renderer.camera.clearViewOffset(); };

  // ─── starting a session
  function resolve(t: RaceConfig['track']): TrackDef { const d = typeof t === 'string' ? api.tracks.get(t) : t; if (!d) throw new PlayerError('That circuit is no longer here. Choose another one.'); return d; }
  async function start(config: RaceConfig, onProgress: (label: string, f: number) => void = () => {}): Promise<void> {
    abort?.abort(); const ctl = (abort = new AbortController()), id = ++loading, check = () => { if (id !== loading || dead) throw new PlayerError('Another session was started instead.'); };
    try {
      starting = true; end(); kept = null; replay = null; sleepStage(); audio.setCars([]); const def = resolve(config.track); for (const e of config.entries) if (!findCar(e.carId)) throw new PlayerError('One of the cars in this session does not exist any more.'); if (!config.entries.length) throw new PlayerError('Nobody is on the grid.');
      onProgress('Reading the circuit', 0.01); await pause0(); let m: TrackModel;
      try { m = model(def); } catch (e) { const p = e instanceof TrackError ? null : validateTrack(def).find(i => i.level === 'error'); throw plain(e instanceof TrackError ? new PlayerError(e.message) : e, p ? `This circuit cannot be driven yet. ${p.message}` : 'This circuit cannot be driven yet. Open it in the editor and look at the checks.'); }
      check(); await pause0(); const env: Environment = { ...defaultEnvironment(), ...def.defaultEnv, ...config.env }, me = Math.max(0, config.entries.findIndex(e => !e.ai)), alone = config.entries.every(e => !e.ai);
      // Lines: built-in circuits have them stored. On a new circuit without opponents the work goes on in the background
      const builtIn = trackById(def.id) === def; let lines: RacingLines[] | null = null; const solve = (p?: (x: number) => void) => linesFor(m, config.entries, { wetness: env.wetness, onProgress: p, signal: ctl.signal, onPage: !!p });
      if (builtIn || !alone) { try { lines = await solve(x => onProgress('Working out the racing line', 0.08 + 0.2 * x)); } catch (e) { check(); if (!alone) throw plain(e, 'The racing line for this circuit could not be worked out, so nobody can race here yet.'); console.warn(e); } } check();
      while (!(await ensureTrack(m, env, (l, x) => onProgress(l, 0.28 + 0.5 * x)))) check(); check(); if (lines) renderer.setRubberLine(lines[me].ideal.lat, lines[me].ideal.ds);
      // Cars, and the ghost after them
      const ghost = config.kind === 'timetrial' && config.ghost !== null ? await pickGhost(config, def) : null; check();
      const visuals: CarVisual[] = config.entries.map(e => ({ spec: carById(e.carId), paint: e.paint ?? carById(e.carId).body.defaultPaint, number: e.number, name: e.name }));
      if (config.kind === 'timetrial' && config.ghost !== null) { const g = ghost?.ghost.meta, car = (g && findCar(g.carId)) || visuals[me].spec; visuals.push({ spec: car, paint: g?.paint || visuals[me].paint, number: g?.number ?? visuals[me].number, name: g?.driver ?? 'Ghost', ghost: true }); }
      onProgress('Rolling out the cars', 0.8); await pause0(); await ensureCars(visuals); check(); onProgress('Starting the engines', 0.9); await pause0();
      const specs = config.entries.map(specOf); audio.setCars(specs); audio.setCrowd(def.scenery.grandstands.map(g => { const s = m.sOfU(g.u), o = v3(); m.pointAt(s, (g.side === 'L' ? -1 : 1) * (m.wallAt(s, g.side) + 9), o); return { x: o.x, y: o.y + 4, z: o.z, size: Math.max(0.3, g.length / 100) }; }));
      const ses = createRaceSession(config, m, { waitForBegin: true, ai: r => makeDriver(r, lines![r.index]), line: i => lines?.[i].ideal ?? null }); ses.autoPit = config.assists.steerHelp > 0; check(); // whoever wants help steering gets the pit lane driven for them
      const k: Kept = (kept = { run: null as unknown as LiveRun, model: m, visuals, lines: lines?.[me] ?? null, config, saves: savesLaps(config, def), result: null }); k.run = new LiveRun(ses, { lapId: () => ({ id: `${Date.now().toString(36)}-${(seq++).toString(36)}`, date: Date.now() }), onLap: l => lapDone(k, l), onStep: q => input.ffb.sample(q) });
      if (ghost) k.run.setGhost(ghost.ghost, ghost.record, await store.telemetry(ghost.record.id)); check();
      if (!lines && alone) solve().then(l => { if (kept !== k) return; k.lines = l[0]; if (scene === m) renderer.setRubberLine(l[0].ideal.lat, l[0].ideal.ds); }, () => {});
      const spec = specs[me]; input.setCar({ steerLock: spec.steerLock, steerRatio: spec.steerRatio, wheelbase: spec.wheelbase }); lastAssists = settings.value.assists; view.yaw = view.pitch = 0; view.zoom = 1; paused = false; run = k.run; applyDisplay(); arm();
      // The first picture compiles whatever is left: better here than on the grid
      onProgress('Last checks', 0.96); await pause0(); check(); renderer.cut(); fill(0); renderer.frame(f); await pause0(); check(); starting = false; onProgress('Ready', 1);
    } catch (e) { if (id === loading) { starting = false; end(); kept = null; wakeStage(); } throw plain(e, 'The session could not start. Try again, or choose another circuit or car.'); }
  }
  /** Lights out only starts once the player can see the grid; a rolling start gets a moment to breathe. */
  function arm(): void { beginIn = 4; hold = kept?.config.kind === 'race' ? 0 : 0.9; resultsFor = 0; pending.length = 0; input.flushShifts(); audio.reset(); renderer.cut(); }
  function end(): void { if (run && kept) { if (kept.config.kind !== 'race' && run.telemetry.of(run.player).length) kept.result = run.ses.result(); else if (run.result) kept.result = run.result; else kept = null; } run = null; paused = false; input.ffb.stop(); }
  const savesLaps = (c: RaceConfig, def: TrackDef): boolean => { const own = api.tracks.get(def.id), me = c.entries.find(e => !e.ai); return !!me && (own === def || (!!own && JSON.stringify(own) === JSON.stringify(def))) && !Object.values(me.upgrades ?? {}).some(x => x > 0); };
  async function pickGhost(c: RaceConfig, def: TrackDef) {
    const me = c.entries.find(e => !e.ai); if (!me) return null; const fits = (r: LapRecord) => r.trackId === def.id && store.hasGhost(r.id), record = typeof c.ghost === 'string' ? store.lap(c.ghost) : store.list(def.id).find(r => r.valid && r.carId === me.carId && !r.id.startsWith(IMPORT_PREFIX) && fits(r)); if (!record || !fits(record)) return null;
    const ghost = await store.ghost(record.id); return ghost ? { ghost, record } : null;
  }
  /** Keeps a finished lap: record and telemetry at once, the ghost when the page has a quiet moment. */
  function lapDone(k: Kept, l: FinishedLap): void {
    const c = k.config, r = l.record; if (!k.saves || (c.kind === 'race' && k.run.ses.timing.cars[k.run.player].laps <= 1)) return;
    const rank = r.valid ? store.list(r.trackId).filter(x => x.valid && x.carId === r.carId && !x.id.startsWith(IMPORT_PREFIX) && x.time < r.time).length : 99, saved = { ...r, assists: aidsText(k.run.ses.entries[k.run.player].vehicle.assists) }, tel = l.telemetry ?? undefined, frames = rank < 3 && l.frames ? { a: l.frames.frames.slice(0, l.frames.n * makeSnapshot().length), n: l.frames.n } : null;
    void (async () => {
      let g: Packed | null = null; if (frames) try { const e = c.entries[k.run.player]; g = await packer.pack(k.model, frames.a, frames.n, { trackId: r.trackId, carId: r.carId, driver: r.driver, time: r.time, sectors: r.sectors, valid: true, date: r.date, paint: e.paint, number: e.number }); } catch (e) { console.warn('Ghost not kept:', e); }
      if (g && c.kind === 'timetrial' && c.ghost === undefined && rank === 0 && k === kept && r.time <= (k.run.ghostLap?.time ?? Infinity)) k.run.setGhost(g.ghost, saved, l.telemetry);
      await store.addLap(saved, { telemetry: tel, ghost: g?.ghost, ghostBytes: g?.bytes });
    })().catch(e => console.warn('Lap not kept:', e));
  }

  // ─── the contract with the menus
  const setCamera = (m: CameraMode) => { camera = m; if (replay) replay.camera = m; view.yaw = view.pitch = 0; view.zoom = 1; };
  const api: AppApi = {
    settings,
    tracks: { all: () => [...TRACKS, ...store.tracks()], builtIn: () => TRACKS, user: () => store.tracks(), get: id => trackById(id) ?? store.tracks().find(t => t.id === id) ?? null, save: d => store.saveTrack(d), remove: id => store.removeTrack(id), toCode: encodeTrack, fromCode: decodeTrack },
    laps: {
      best: (t, c) => store.best(t, c), list: t => store.list(t), telemetry: id => store.telemetry(id), remove: id => store.removeLap(id),
      async exportGhost(id) { const g = await store.ghost(id); if (!g) throw new Error('There is no ghost for this lap. Only the three fastest laps with each car keep theirs.'); return ghostToCode(g); },
      async importGhost(code) { const g = codeToGhost(code); if (!api.tracks.get(g.meta.trackId)) throw new Error('This ghost was driven on a circuit that is not here. Import the circuit first.'); if (!findCar(g.meta.carId)) throw new Error('This ghost drives a car that this version does not have.'); const r = ghostToRecord(g, `${IMPORT_PREFIX}${Date.now().toString(36)}-${(seq++).toString(36)}`); await store.addLap(r, { ghost: g }); return r; },
    },
    career, input, start,
    live: () => run?.view ?? (replay && kept ? kept.run.view : null),
    pause(on) { paused = on && !!run; if (!on) input.flushShifts(); }, get paused() { return paused; },
    restart() { if (!run || !kept) return; run.restart(); kept.result = null; paused = false; arm(); }, quit() { loading++; starting = false; abort?.abort(); replay = null; end(); wakeStage(); },
    setCamera, get camera() { return replay ? replay.camera : camera; },
    requestPit: p => run?.ses.requestPit(p), setAssists(a) { settings.patch({ assists: a }); },
    sessionTrack: () => kept?.model.def ?? null, lastResult: () => run?.result ?? kept?.result ?? null, sessionTelemetry: car => kept?.run.telemetry.of(car) ?? [],
    replay: () => replay as ReplayControl | null, openReplay, closeReplay() { if (!replay) return; replay = null; applyDisplay(); renderer.cut(); audio.reset(); if (!run) wakeStage(); },
    stage: { showCar: (c, p, n) => stage.showCar(c, p, n), showTrack: d => stage.showTrack(d), showEmpty: () => stage.showEmpty(), orbit: (x, y, z) => stage.orbit(x, y, z) },
    vr: { supported: () => XrSession.supported(), enter: enterVr, exit: () => renderer.xr.exit(), get active() { return renderer.xr.active; } },
    uiSound: k => audio.ui(k), get storageProblem() { return store.problem; }, get hasSound() { return audio.state !== 'failed'; },
    fullscreen() { void (async () => { try { if (document.fullscreenElement) { await document.exitFullscreen(); return; } await document.documentElement.requestFullscreen(); try { await (navigator as { keyboard?: { lock?(k: string[]): Promise<void> } }).keyboard?.lock?.(['Escape']); } catch { /* Esc leaves full screen then */ } } catch { ui.ui.toast('This page may not switch to full screen. Open the game in a tab of its own, or press F11.', true); } })(); },
  };
  function openReplay(): void {
    const k = kept; if (!k || k.run.replay.frames < 2) return; const p = new ReplayPlayer(k.run.replay); p.camera = 'tv'; p.playing = false; replay = p; sleepStage(); view.yaw = view.pitch = 0; view.zoom = 1; audio.setCars(k.config.entries.map(specOf));
    // After the menus the circuit has to come back first
    void (async () => { try { if (!(await ensureTrack(k.model, k.run.ses.world.env))) return; await ensureCars(k.visuals); if (replay !== p) return; applyDisplay(); renderer.cut(); audio.reset(); p.set({ playing: true }); } catch (e) { console.error(e); if (replay === p) { api.closeReplay(); ui.ui.toast('The replay could not be shown.', true); } } })();
  }
  async function enterVr(): Promise<void> { try { renderer.xr.size = [root.clientWidth || innerWidth, root.clientHeight || innerHeight, devicePixelRatio || 1]; await renderer.xr.enter(); } catch (e) { throw new Error(e instanceof Error && e.name === 'NotAllowedError' ? 'The headset was not allowed to start.' : 'The headset did not start. Check that it is connected and its software is running, then try again.', { cause: e }); } input.setImmersive(true); panel.open(renderer); }
  renderer.xr.onFrame = dt => guard(dt); renderer.xr.onEnd = () => { input.setImmersive(false); panel.close(renderer); last = 0; size(); };

  // ─── settings take effect at once
  const unsub = settings.subscribe(s => {
    const q = JSON.stringify(s.quality); if (q !== lastPreset) { lastPreset = q; renderer.setQuality(s.quality); stage.touch(); } audio.setSettings(s.audio); setPlacing(); applyDisplay(); stage.touch();
    if (s.assists !== lastAssists && JSON.stringify(s.assists) !== JSON.stringify(lastAssists)) { run?.setAssists(s.assists); if (run) run.ses.autoPit = s.assists.steerHelp > 0; } lastAssists = s.assists; if (s.display.defaultCamera !== lastCam) { lastCam = s.display.defaultCamera; camera = lastCam; }
    if (s.input !== lastInput) { lastInput = s.input; if (JSON.stringify(s.input) !== JSON.stringify(input.save())) input.load(s.input); }
  });

  const ui: UiHandle = createUi(root, api), overlay = new Overlay(root);

  // ─── one frame
  function fill(dt: number): void {
    const k = kept!, r = run ?? k.run; f.dt = dt; f.events = NOTHING; f.startLights = -1; f.line = null;
    if (replay) { const p = replay; f.time = p.sessionTime; f.snaps = p.snaps; f.carCount = p.replay.carCount; f.focus = p.focus; f.camera = p.camera; f.env = k.run.replay.envAt(p.sessionTime, replayEnv); f.paused = !p.playing; }
    else {
      const ses = r.ses; f.time = r.time; f.snaps = r.snaps; f.carCount = r.carCount; f.focus = r.player; f.camera = resultsFor > 0 ? 'tv' : camera; f.env = ses.world.env; f.paused = paused; f.startLights = ses.phase === 'lights' ? ses.lights : ses.phase === 'grid' ? 0 : -1;
      const mode = r.ses.entries[r.player].vehicle.assists.racingLine; if (mode !== 'off' && k.lines && resultsFor === 0) { line.lat = k.lines.ideal.lat; line.speed = k.lines.ideal.speed; line.ds = k.lines.ideal.ds; line.mode = mode; f.line = line; }
    }
    const L = input.look(), free = replay !== null; look.yaw = view.yaw + L.yaw; look.pitch = view.pitch + L.pitch; look.back = !free && L.back; look.zoom = view.zoom;
  }
  /** Hands the drawn moment to the sound, heard from where the camera is. */
  function hear(dt: number, events: readonly SimEvent[]): void {
    const e = renderer.camera.matrixWorld.elements, p = listener.pos, far = !heard || Math.abs(e[12] - p.x) + Math.abs(e[13] - p.y) + Math.abs(e[14] - p.z) > 12 + dt * 160, at = f.focus * makeStride, s = f.snaps;
    if (far || dt <= 0) { listener.vel.x = s[at + 7]; listener.vel.y = s[at + 8]; listener.vel.z = s[at + 9]; if (f.camera === 'tv' || f.camera === 'free') listener.vel.x = listener.vel.y = listener.vel.z = 0; } else { const q = Math.min(1, dt * 12) / dt; listener.vel.x += (e[12] - p.x) * q - listener.vel.x * q * dt; listener.vel.y += (e[13] - p.y) * q - listener.vel.y * q * dt; listener.vel.z += (e[14] - p.z) * q - listener.vel.z * q * dt; }
    p.x = e[12]; p.y = e[13]; p.z = e[14]; listener.forward.x = -e[8]; listener.forward.y = -e[9]; listener.forward.z = -e[10]; listener.up.x = e[4]; listener.up.y = e[5]; listener.up.z = e[6]; heard = true;
    sound.camera = f.camera; sound.focus = f.focus; sound.snaps = f.snaps; sound.carCount = Math.min(f.carCount, kept!.run.count); sound.events = events; sound.env = f.env; sound.dt = dt; sound.paused = f.paused; audio.update(sound);
  }
  const makeStride = makeSnapshot().length, tmp = v3();
  /** Angle from the nose to where the car is going, right positive. */
  const slide = (): number => { if (!run) return 0; const s = run.playerState; if (s.speed < 4) return 0; rotate(s.quat, { x: 0, y: 0, z: 1 }, tmp); return Math.atan2(s.vel.x * tmp.x + s.vel.y * tmp.y + s.vel.z * tmp.z, s.speed); };
  const cycle = (v: Assists['tc'], d: number) => LEVELS[Math.max(0, Math.min(2, LEVELS.indexOf(v) + d))], word = { off: 'off', factory: 'as built', on: 'on' };
  function hotkeys(): void {
    if (!run || replay || paused || ui.screen !== 'hud') return; const r = run, A = r.ses.entries[r.player].vehicle.assists;
    if (input.pressed('camera')) setCamera(CYCLE[(CYCLE.indexOf(camera) + 1) % CYCLE.length]);
    if (input.pressed('reset') && r.ses.phase === 'green') { r.resetToTrack(); renderer.cut(); audio.reset(); }
    if (input.pressed('pitLimiter')) r.ses.setPitLimiter(!r.view.pit.limiter); if (input.pressed('recenterVr') && renderer.xr.active) renderer.xr.recentreView();
    for (const [a, k, d, n] of AIDS) if (input.pressed(a)) { const v = cycle(A[k], d); if (v !== A[k]) { api.setAssists({ [k]: v }); ui.ui.toast(`${n} ${word[v]}`); } }
    const b = input.pressed('biasUp') ? 0.005 : input.pressed('biasDown') ? -0.005 : 0; if (b) { const p = (r.ses.entries[r.player].vehicle as unknown as { phys: { brakeBias: number } }).phys; p.brakeBias = Math.max(0.4, Math.min(0.8, p.brakeBias + b)); ui.ui.toast(`Brake bias ${(p.brakeBias * 100).toFixed(1)} % front`); }
  }
  function steerFreeCamera(): void {
    const fly = rig().fly; if (!fly) return; const on = replay?.camera === 'free', K = (a: string, b: string) => (on ? (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0) : 0); fly.x = K('KeyD', 'KeyA'); fly.z = K('KeyW', 'KeyS'); fly.y = K('KeyE', 'KeyQ'); fly.fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
    // The same letters move through the replay bar otherwise
    if (on && FLY.some(k => keys.has(k))) for (const a of ['uiUp', 'uiDown', 'uiLeft', 'uiRight', 'uiNextTab', 'uiPrevTab'] as const) input.swallow(a);
  }
  const smooth = (k: 'sim' | 'ai' | 'hud' | 'draw' | 'frame', v: number) => { T[k] += (v - T[k]) * 0.1; };

  function tick(dt: number, draw = true): void {
    const t0 = performance.now(), screen = ui.screen, driving = screen === 'hud'; let r = run, events: readonly SimEvent[] = NOTHING; if (dt > 0) T.fps += (1 / dt - T.fps) * 0.05; clockAi.ms = 0;
    input.poll(dt, r && !paused ? r.playerState.speed : 0, r && !paused ? slide() : 0); if (replay) steerFreeCamera(); hotkeys();
    if (gone && r && !starting && driving) { gone = false; away(); }
    // 1. The race moves on
    let moved = 0; if (r && !paused && !replay && (driving || screen === 'results')) {
      if (driving) resultsFor = 0; else { resultsFor += dt; if (!r.stand && kept?.lines) r.stand = new Follower({ track: r.track, line: kept.lines.ideal, pace: 0.7 }); }
      if (beginIn > 0) { if (driving && --beginIn === 0) r.ses.begin(); } else if (hold > 0) hold -= dt;
      else if (resultsFor < 90) { const p = r.ses.playerInput; input.writeControls(p); if (override) { p.steer = override.steer; p.throttle = override.throttle; p.brake = override.brake; } moved = r.advance(dt, now); smooth('sim', r.simMs - clockAi.ms); smooth('ai', clockAi.ms); T.steps = moved; }
    }
    if (r) { events = r.takeEvents(); r.refresh(events); }
    if (replay) events = replay.advance(dt); if (events.length) { for (const e of events) pending.push(e); if (pending.length > 300) pending.splice(0, pending.length - 300); }
    // 2. Menus and HUD. They may start, restart or leave the session
    const t1 = performance.now(); ui.update(dt); overlay.update(dt, numbers); const t2 = performance.now(); smooth('hud', t2 - t1); r = run;
    // 3. The picture
    const vr = renderer.xr.active; let drawn = false;
    if (draw && !starting) {
      if (kept && (replay ? scene === kept.model && sceneCars === kept.visuals : r && scene === kept.model)) {
        const top = ui.screen, rate = vr || (top === 'hud' && !paused) ? 0 : top === 'telemetry' ? 0.5 : top === 'results' ? 1 / 31 : 0.09; idleDraw -= dt;
        if (rate === 0 || idleDraw <= 0) { idleDraw = rate; f.paced = rate !== 0; fill(rate === 0 ? dt : Math.max(dt, rate)); f.events = pending; renderer.frame(f); pending.length = 0; drawn = true; }
        hear(dt, events);
      } else if (!kept || !r) { const g = stage.frame(dt, vr || !COVERED.has(ui.screen)); if (g) { stage.setArea(ui.stageArea(), root.clientWidth || 1, root.clientHeight || 1); renderer.frame(g); drawn = true; } }
    }
    if (vr) panel.update(dt, r ? r.view : null, ui.screen, root, settings.value);
    if (drawn) smooth('draw', performance.now() - t2);
    // 4. Hands
    if (r) { const e = r.ses.entries[r.player]; readFeel(r.playerState, events, r.player, e.spec.mass, paused || !!replay || ui.screen !== 'hud' || moved === 0, ffb); } else ffb.paused = true; input.ffb.update(ffb, dt);
    if (view.yaw !== 0 || view.pitch !== 0) if (!dragging && r && !replay && camera !== 'orbit') { const k = Math.exp(-dt * 4); view.yaw = Math.abs(view.yaw) < 1e-3 ? 0 : view.yaw * k; view.pitch = Math.abs(view.pitch) < 1e-3 ? 0 : view.pitch * k; }
    smooth('frame', performance.now() - t0);
  }
  const now = () => performance.now();
  const numbers = () => { const s = renderer.stats(); return { fps: T.fps, simMs: T.sim, aiMs: T.ai, steps: T.steps, hudMs: T.hud, drawMs: T.draw, scale: s.scale, drawCalls: s.drawCalls, triangles: s.triangles, geometries: s.geometries, textures: s.textures, gpuMs: s.gpuMs, cars: run?.count ?? 0, note: `sound ${audio.state}, ${settings.value.quality.preset}` }; };
  /** A fault in one frame must not stop the page. Three in a row end the session. */
  function guard(dt: number): void { try { tick(dt); faults = 0; } catch (e) { console.error(e); if (++faults === 3 && (run || replay)) { api.quit(); ui.show('title'); ui.ui.toast('The session had to stop because of an error. Your saved laps are safe.', true); } } }
  let news = store.problem, drawnOnce = 0; /* told once the page runs: the first pictures can take longer than a notice lasts */
  const loop = (t: number) => { if (dead) return; requestAnimationFrame(loop); if (news && ++drawnOnce > 20) { ui.ui.toast(news, true); news = null; } if (renderer.xr.active) { last = 0; return; } const dt = last ? Math.min(0.25, (t - last) / 1000) : 1 / 60; last = t; if (devicePixelRatio !== ratio) size(); /* dragged to another screen: the window keeps its size, its pixels do not */ guard(dt); };

  // ─── the window
  let ratio = devicePixelRatio; const ac = new AbortController(), on = { signal: ac.signal }, size = () => { ratio = devicePixelRatio; idleDraw = 0; const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight; renderer.xr.size = [w, h, devicePixelRatio || 1]; if (!renderer.xr.active) renderer.resize(w, h, devicePixelRatio || 1); stage.touch(); };
  const ro = new ResizeObserver(size); ro.observe(root); size();
  let gone = false; /* left for another window while the session was loading: it must not start without its driver */ const away = () => { keys.clear(); if (starting) gone = true; if (run && !paused && !replay && ui.screen === 'hud' && !renderer.xr.active) { paused = true; ui.ui.go('pause'); } if (replay && !renderer.xr.active) replay.set({ playing: false }); };
  // A flat battery or a pulled cable must not send the car into the wall
  window.addEventListener('gamepaddisconnected', () => { if (input.lastUsed === 'keyboard' || !run || paused || ui.screen !== 'hud') return; away(); ui.ui.toast('Your controller was disconnected. The game is paused.', true); }, on);
  window.addEventListener('blur', away, on); window.addEventListener('focus', () => { gone = false; }, on); document.addEventListener('visibilitychange', () => { if (document.hidden) { away(); audio.suspend(); settings.flush(); } else { last = 0; audio.resume(); } }, on); window.addEventListener('pagehide', () => settings.flush(), on);
  window.addEventListener('keydown', e => { stage.touch(); keys.add(e.code); if (e.code === 'F3') { e.preventDefault(); overlay.toggle(); clockAi.on = overlay.on; } }, on); window.addEventListener('keyup', e => keys.delete(e.code), on);
  // Looking round with the mouse or a finger while driving and in replays
  let dragging = false, px = 0, py = 0; const open = (t: EventTarget | null) => ui.screen === 'hud' && (run || replay) && t instanceof Element && !t.closest('button,input,[role=slider],.hud-replay .panel');
  window.addEventListener('pointerdown', e => { stage.touch(); if (open(e.target)) { dragging = true; px = e.clientX; py = e.clientY; } }, on); window.addEventListener('pointerup', () => { dragging = false; }, on); window.addEventListener('pointercancel', () => { dragging = false; }, on);
  window.addEventListener('pointermove', e => { stage.touch(); if (!dragging) return; const free = f.camera === 'free' || f.camera === 'cockpit' || f.camera === 'hood' || f.camera === 'bumper' ? 1 : -1; view.yaw -= (e.clientX - px) * 0.005; view.pitch = Math.max(-1.2, Math.min(1.2, view.pitch - (e.clientY - py) * 0.004 * free)); px = e.clientX; py = e.clientY; }, on);
  window.addEventListener('wheel', e => { if (!open(e.target)) return; if (!e.ctrlKey) e.preventDefault(); /* or the page around the game scrolls */ view.zoom = Math.max(0.5, Math.min(3, view.zoom * Math.exp(-Math.sign(e.deltaY) * 0.1))); }, { ...on, passive: false });
  renderer.onContext = lost => { if (lost) { if (run && !paused) away(); ui.ui.toast('The graphics card was reset. The picture comes back by itself.', true); } else stage.touch(); };

  const app = Object.create(api, Object.getOwnPropertyDescriptors({
    ui, renderer, audio, store, stageState: stage, tick, timings: T,
    get run() { return run; }, get override() { return override; }, set override(v: App['override']) { override = v; },
    autopilot(on: boolean, pace = 0.85) { if (run) run.stand = on && kept?.lines ? new Follower({ track: run.track, line: kept.lines.ideal, pace }) : null; },
    dispose() { dead = true; loading++; abort?.abort(); ac.abort(); ro.disconnect(); unsub(); settings.flush(); ui.dispose(); overlay.dispose(); input.dispose(); audio.dispose(); packer.dispose(); renderer.dispose(); store.close(); },
  })) as App;
  ui.show('title'); requestAnimationFrame(loop); return app;
}
const PRESET_LOW = new Set(['potato', 'low']);
/** Screens that hide the stage completely. */
const COVERED = new Set<string>(['telemetry', 'loading']);
const AIDS = [['tcUp', 'tc', 1, 'Traction control'], ['tcDown', 'tc', -1, 'Traction control'], ['absUp', 'abs', 1, 'ABS'], ['absDown', 'abs', -1, 'ABS']] as const;
const aidsText = (a: Assists): string => [a.autoGears ? 'automatic gears' : 'manual gears', a.abs === 'on' ? 'ABS' : '', a.tc === 'on' ? 'traction control' : '', a.stability ? 'stability' : '', a.steerHelp > 0 ? 'steering help' : ''].filter(Boolean).join(', ');
