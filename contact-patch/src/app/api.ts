// What the UI can ask of the game, and what the HUD can read. The app implements it; UI workers build against it with a mock (dev/mock-app.ts).
import type { Assists, CarSetup, CarState, LapRecord, LapTelemetry, RaceConfig, RaceResult, SimEvent, TrackDef, Environment } from '../core/types';
import type { QualitySettings, CameraMode } from '../render/types';
import type { TrackModel } from '../track/model';

export interface AudioSettings { master: number; engine: number; tyres: number; effects: number; opponents: number; ui: number; muted: boolean }
export interface DisplaySettings {
  units: 'kmh' | 'mph'; fov: number; cockpitFov: number; headMotion: number; shake: number; lookToApex: number;
  hud: { standings: boolean; map: boolean; tyres: boolean; delta: boolean; inputs: boolean; telemetry: boolean; radio: boolean; scale: number };
  colourSafe: boolean; reducedMotion: boolean; defaultCamera: CameraMode;
}
export interface PlayerProfile { name: string; number: number; paint: string }
export interface Settings {
  version: 1; player: PlayerProfile; quality: QualitySettings; audio: AudioSettings; display: DisplaySettings; assists: Assists;
  /** Owned by src/input: bindings, dead zones, steering range, force feedback. Opaque to the rest. */
  input: unknown;
  /** Saved garage setups: key `${carId}/${trackId}`. */
  setups: Record<string, { name: string; setup: CarSetup }[]>;
  opponents: { count: number; skill: number; aggression: number };
}
export interface SettingsStore { readonly value: Settings; patch(p: DeepPartial<Settings>): void; reset(section?: keyof Settings): void; subscribe(f: (s: Settings) => void): () => void }
export type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** One row of the live timing tower. */
export interface StandingRow { car: number; name: string; short: string; number: number; paint: string; carId: string; position: number; lap: number; gapLeader: number | null; gapAhead: number | null; lapsDown: number; lastLap: number | null; bestLap: number | null; inPit: boolean; pits: number; penalty: number; status: 'running' | 'finished' | 'retired'; human: boolean; s: number; /** Metres right of the centreline. */ lat?: number; compound: string }
/** Everything the HUD shows, refreshed by the app before every ui.update(). Objects are reused between frames: read, never keep. */
export interface LiveView {
  config: RaceConfig; track: TrackModel; phase: 'grid' | 'lights' | 'green' | 'finished'; time: number; lights: number;
  player: number; car: CarState; standings: StandingRow[];
  lap: number; lapsTotal: number | null; lapTime: number; lapValid: boolean; lastLap: number | null; bestLap: number | null; sessionBest: number | null; /** The stored lap being driven against, s. */ record?: number | null;
  sectors: { current: number; times: (number | null)[]; best: (number | null)[] };
  /** Seconds against the reference lap at this point on the road, negative = faster. */
  delta: number | null; deltaTrend: number;
  wrongWay: boolean; flag: 'green' | 'yellow' | 'blue' | 'white' | 'chequered'; env: Environment;
  pit: { state: 'none' | 'lane' | 'box'; limiter: boolean; requested: boolean; serviceLeft: number; plan: PitPlan };
  fuelLaps: number | null; /** True until a third of a lap is measured: `fuelLaps` is then worked out from the car's data. */ fuelGuessed?: boolean; speedLimit: number | null;
  assistsActive: { abs: boolean; tc: boolean; sc: boolean };
  events: readonly SimEvent[];
}
export interface PitPlan { fuel: number; compound: string; changeTyres: boolean; repair: boolean }
export interface ReplayControl { playing: boolean; speed: number; time: number; duration: number; focus: number; camera: CameraMode; seek(t: number): void; set(p: Partial<{ playing: boolean; speed: number; focus: number; camera: CameraMode }>): void; highlights: { t: number; label: string }[] }

export interface AppApi {
  settings: SettingsStore;
  tracks: { all(): TrackDef[]; builtIn(): TrackDef[]; user(): TrackDef[]; get(id: string): TrackDef | null; save(d: TrackDef): Promise<void>; remove(id: string): Promise<void>; toCode(d: TrackDef): string; fromCode(code: string): TrackDef };
  laps: { best(trackId: string, carId?: string): LapRecord | null; list(trackId?: string): LapRecord[]; telemetry(id: string): Promise<LapTelemetry | null>; remove(id: string): Promise<void>; exportGhost(id: string): Promise<string>; importGhost(code: string): Promise<LapRecord> };
  /** src/race/career.ts object. */
  career: import('../race/career').CareerApi;
  input: import('../input/index').InputApi;
  /** Session control. start() resolves when the session is on screen. */
  start(config: RaceConfig, onProgress?: (label: string, f: number) => void): Promise<void>;
  live(): LiveView | null;
  pause(on: boolean): void; readonly paused: boolean; restart(): void; quit(): void;
  setCamera(m: CameraMode): void; readonly camera: CameraMode;
  requestPit(plan: PitPlan | null): void;
  setAssists(a: Partial<Assists>): void;
  /** Last finished session, for the results and telemetry screens. */
  /** The circuit of the running or last session, also when it was only a draft in the editor. */
  sessionTrack?(): TrackDef | null;
  lastResult(): RaceResult | null; sessionTelemetry(car: number): LapTelemetry[];
  replay(): ReplayControl | null; openReplay(): void; closeReplay(): void;
  /** The 3D stage behind the menus. */
  stage: { showCar(carId: string, paint: string, number: number): void; showTrack(def: TrackDef): void; showEmpty(): void; orbit(dx: number, dy: number, zoom: number): void };
  vr: { supported(): Promise<boolean>; enter(): Promise<void>; exit(): void; readonly active: boolean };
  uiSound(kind: 'move' | 'select' | 'back' | 'error' | 'confirm' | 'buy'): void;
  fullscreen(): void;
  /** Why nothing can be stored here, in words, or null. */
  readonly storageProblem?: string | null;
  /** False when the browser or the page around the game refused to make sound. */
  readonly hasSound?: boolean;
}
