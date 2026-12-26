// The contracts every module builds against. Change them only by adding optional fields, and say so in docs/CONTRACT-CHANGES.md.
import type { V3, Quat } from './math';

export const PHYS_HZ = 500;
export const PHYS_DT = 1 / PHYS_HZ;
/** Wheel order everywhere: 0 front-left, 1 front-right, 2 rear-left, 3 rear-right. */
export const FL = 0, FR = 1, RL = 2, RR = 3;

// ───────────────────────────── Surfaces and environment
export const Surface = { Asphalt: 0, Concrete: 1, Kerb: 2, Grass: 3, Gravel: 4, Sand: 5, Paint: 6, RunoffTarmac: 7, Snow: 8, Dirt: 9 } as const;
export type SurfaceId = (typeof Surface)[keyof typeof Surface];

export interface Environment {
  /** Local clock, hours 0..24. Drives the sun. */
  timeOfDay: number;
  airTemp: number;      // °C
  trackTemp: number;    // °C
  /** 0 dry .. 1 standing water. Affects grip, spray and looks. */
  wetness: number;
  /** 0 none .. 1 downpour. */
  rain: number;
  /** 0 clear .. 1 overcast. */
  cloud: number;
  windX: number; windZ: number;  // m/s, world
  /** 0 green track .. 1 fully rubbered in. */
  rubber: number;
}
export const defaultEnvironment = (): Environment => ({ timeOfDay: 14, airTemp: 24, trackTemp: 34, wetness: 0, rain: 0, cloud: 0.25, windX: 1.5, windZ: 0.5, rubber: 0.6 });

// ───────────────────────────── Track definition (what the editor saves, plain JSON)
export type Side = 'L' | 'R';
export type ThemeId = 'coast' | 'teahills' | 'desert' | 'forest' | 'alpine' | 'city';
/** `u` is a position along the control polygon: point index + fraction, 0 <= u < points.length. Ranges may wrap past the end (to < from). */
export interface TrackPoint {
  x: number; z: number; y: number;
  /** Road half-widths, metres, to the left and right of the centreline. */
  wl: number; wr: number;
  /** Degrees. Positive raises the LEFT side (helps a right-hand corner). */
  bank: number;
}
export type KerbType = 'flat' | 'ripple' | 'sausage';
export interface KerbDef { from: number; to: number; side: Side; type: KerbType; width: number }
export interface RunoffDef { from: number; to: number; side: Side; surface: SurfaceId; width: number }
/** Barrier distance from the road EDGE. Sections without a def use the default offset. */
export type WallType = 'armco' | 'tyres' | 'concrete' | 'fence';
export interface WallDef { from: number; to: number; side: Side; offset: number; type: WallType }
/** A pit lane beside a straight. The lane runs parallel to the road, `offset` metres from the road edge to the lane centre. */
export interface PitDef { side: Side; from: number; to: number; offset: number; boxes: number; speedLimit: number }
export interface TrackDef {
  id: string; name: string; version: 1;
  /** One line about the place, shown in menus. */
  blurb: string;
  location: string;
  theme: ThemeId;
  points: TrackPoint[];
  startU: number;
  /** Two u values splitting the lap in three sectors. */
  sectors: [number, number];
  kerbs: KerbDef[];
  /** When true, kerbs are generated from curvature and `kerbs` is added on top. */
  autoKerbs: boolean;
  runoff: RunoffDef[];
  walls: WallDef[];
  defaultWall: { offset: number; type: WallType };
  pit?: PitDef;
  terrain: { seed: number; amplitude: number; scale: number; base: number };
  scenery: { seed: number; density: number; grandstands: { u: number; side: Side; length: number }[] };
  corners?: { u: number; name: string }[];
  defaultEnv?: Partial<Environment>;
  author?: string;
}

/** Result of a ground query. Reuse one object, never allocate per call. */
export interface GroundSample {
  height: number; nx: number; ny: number; nz: number;
  surface: SurfaceId;
  /** Multiplies tyre grip. Includes surface and rubber. Does NOT include wetness: the tyre model applies that per compound. */
  grip: number;
  /** Rolling drag coefficient, fraction of load (soft ground is high). */
  drag: number;
  /** Distance along the centreline from the start line, metres [0, length). */
  s: number;
  /** Signed offset from the centreline, metres, positive to the RIGHT of travel. */
  lat: number;
}

// ───────────────────────────── Car specification (static data)
export type Drive = 'RWD' | 'FWD' | 'AWD';
export type CarClassId = 'club' | 'sport' | 'gt' | 'proto' | 'formula';
export type CompoundId = 'road' | 'soft' | 'medium' | 'hard' | 'wet';

/** Magic Formula coefficients (a compact MF6.x subset) for one axle's tyre at reference temperature, pressure and zero wear. */
export interface TyreSpec {
  radius: number; width: number;           // m, unloaded radius
  mass: number; inertia: number;           // wheel + tyre + hub: kg, kg m^2 about the axle
  verticalRate: number; verticalDamping: number;  // N/m, N s/m
  fz0: number;                              // nominal load, N
  /** Peak friction at fz0 and its fall with load: mu = pDy1 + pDy2 * dfz. */
  pDx1: number; pDx2: number; pDy1: number; pDy2: number; pDy3: number;   // pDy3: camber effect
  pCx: number; pCy: number; pEx: number; pEy: number;
  pKx1: number; pKx2: number;               // longitudinal slip stiffness / Fz
  pKy1: number; pKy2: number; pKy3: number; // cornering stiffness: shape with load, camber
  pVy: number;                              // camber thrust
  /** Pneumatic trail at zero slip, m, at fz0. */
  trail: number;
  relaxLong: number; relaxLat: number;      // relaxation lengths, m
  optimalTemp: number; tempWindow: number;  // °C, half width of the useful window
  optimalPressure: number;                  // kPa hot
  wearRate: number;                         // 1 = reference
  /** Multiplies the heat a tyre makes (sliding and flexing). Default 1. */
  heatGain?: number;
}

export interface CarSpec {
  id: string; name: string; maker: string; class: CarClassId;
  /** One line for menus. */
  blurb: string;
  year: number; price: number;              // career credits
  mass: number;                             // kg, with driver, no fuel
  inertia: V3;                              // kg m^2 about body X (roll), Y (yaw), Z (pitch)
  /** Body collision box half extents and its centre relative to the CG, body axes. */
  halfExtents: V3; boxCentre: V3;
  wheelbase: number;
  /** Distance from CG back to the rear axle divided by the wheelbase = static front weight share. */
  frontWeight: number;
  cgHeight: number;                         // m above ground at static ride height
  trackFront: number; trackRear: number;    // m, wheel centre to wheel centre
  fuelCapacity: number;                     // kg
  steerLock: number;                        // rad, max road-wheel angle
  steerRatio: number;                       // steering wheel angle / road wheel angle
  ackermann: number;                        // 0 parallel .. 1 full
  tyres: { front: TyreSpec; rear: TyreSpec; compounds: CompoundId[] };
  suspension: {
    front: AxleSuspension; rear: AxleSuspension;
  };
  aero: {
    area: number;                           // reference area m^2
    cd: number;                             // drag coefficient at reference setup
    clFront: number; clRear: number;        // downforce coefficients (positive pushes down) at reference setup
    /** Gain of downforce per metre of ride height lost, per axle, and stall height. */
    groundEffect: number; refRideHeight: number;
    /** Change of cd / clFront / clRear for a full wing step (setup range -1..1). */
    wing: { cd: number; clFront: number; clRear: number };
    yawLoss: number;                        // fraction of downforce lost at 20 deg yaw
  };
  engine: {
    kind: 'ice' | 'electric';
    rpm: number[]; torque: number[];        // N m at full throttle
    idle: number; limiter: number;          // rpm
    inertia: number;                        // kg m^2 at the crank
    friction: number;                       // N m of engine braking at limiter rpm, closed throttle
    turboLag: number;                       // s, 0 = none
    fuelRate: number;                       // kg per kWh
    cylinders: number;                      // for the sound
  };
  gearbox: {
    ratios: number[]; reverse: number; final: number;
    shiftTime: number;                      // s of torque cut
    efficiency: number;
    kind: 'h' | 'sequential' | 'direct';
  };
  drive: Drive;
  /** AWD only: share of torque sent to the front. */
  frontTorque: number;
  diff: { preload: number; power: number; coast: number }; // N m, lock fractions 0..1
  brakes: { maxTorque: number; bias: number; discMass: number; optimalTemp: number }; // N m total at full pedal, front share
  assistsBuiltIn: { abs: boolean; tc: boolean };
  /** Free-form look description read by the car model builder. */
  body: CarBodySpec;
  /** Performance points shown in menus and used for career limits. */
  rating: number;
}
export interface AxleSuspension {
  spring: number;                           // N/m at the wheel
  bump: number; rebound: number;            // N s/m at the wheel
  arb: number;                              // N/m at the wheel
  travelBump: number; travelDroop: number;  // m from static
  bumpStop: number;                         // N/m
  rollCentre: number;                       // m above ground: share of lateral load transferred through links
  antiDive: number;                         // 0..1 (front: anti-dive, rear: anti-squat)
  camber: number; toe: number;              // rad static; camber negative leans in at the top; toe positive = toe-in
  camberGain: number;                       // rad per m of bump
}
export type BodyStyle = 'hatch' | 'roadster' | 'coupe' | 'gt' | 'proto' | 'formula' | 'ev';
export interface CarBodySpec { style: BodyStyle; length: number; width: number; height: number; defaultPaint: string; accent: string }

/** Garage adjustments. All normalised -1..1 around the car's baseline unless a unit is given. */
export interface CarSetup {
  compound: CompoundId; fuel: number;       // kg at start
  pressureFront: number; pressureRear: number;  // kPa cold
  springFront: number; springRear: number; damperFront: number; damperRear: number;
  arbFront: number; arbRear: number; rideFront: number; rideRear: number;
  camberFront: number; camberRear: number; toeFront: number; toeRear: number;
  wingFront: number; wingRear: number;
  finalDrive: number;                       // -1 short .. 1 tall
  diffPower: number; diffCoast: number; diffPreload: number;
  brakeBias: number; brakePressure: number;
}

// ───────────────────────────── Driving inputs
export interface DriverControls {
  steer: number;       // -1 left .. 1 right (fraction of steerLock)
  throttle: number; brake: number; clutch: number; handbrake: number; // 0..1, clutch 1 = pedal pressed
  /** Edge-triggered: the vehicle consumes and clears these. */
  shiftUp: boolean; shiftDown: boolean;
  /** H-pattern: desired gear, or null when not used. -1 reverse, 0 neutral. */
  gearSelect: number | null;
}
export const makeControls = (): DriverControls => ({ steer: 0, throttle: 0, brake: 0, clutch: 0, handbrake: 0, shiftUp: false, shiftDown: false, gearSelect: null });
export interface Assists {
  abs: 'off' | 'factory' | 'on'; tc: 'off' | 'factory' | 'on';
  stability: boolean; autoGears: boolean; autoClutch: boolean;
  /** 0..1 help with steering toward the line, for keyboards. */
  steerHelp: number;
  racingLine: 'off' | 'corners' | 'full';
  damage: boolean; tyreWear: number; fuelUse: number; // multipliers, 0 = off
}
export const defaultAssists = (): Assists => ({ abs: 'factory', tc: 'factory', stability: false, autoGears: true, autoClutch: true, steerHelp: 0, racingLine: 'corners', damage: true, tyreWear: 1, fuelUse: 1 });

// ───────────────────────────── Live car state (owned by physics, read by everyone)
export interface WheelState {
  /** Suspension travel from static, positive in bump (wheel moves up into the body), m. */
  travel: number; travelVel: number;
  omega: number;       // rad/s, positive rolling forward
  spin: number;        // integrated angle, rad
  steer: number;       // road-wheel angle, rad, positive to the RIGHT
  camber: number;      // rad relative to the ground, negative = top leans toward the car centre
  load: number;        // vertical load N
  fx: number; fy: number; mz: number;     // tyre forces in the wheel's contact frame: forward, right, about up. N, N m
  slipRatio: number; slipAngle: number;   // slipAngle positive when the patch slides to the right
  /** Combined slip divided by the slip at peak grip. 1 = at the limit, >1 sliding. */
  slip: number;
  slideSpeed: number;  // m/s of the contact patch over the ground
  tempIn: number; tempMid: number; tempOut: number; tempCore: number; // °C; In = side nearest the car centre
  pressure: number;    // kPa hot
  wear: number;        // 0 new .. 1 finished
  brakeTemp: number;   // °C
  contact: boolean; surface: SurfaceId;
  cx: number; cy: number; cz: number;     // contact point, world
}
export interface CarState {
  /** Centre of mass, world. */
  pos: V3; quat: Quat; vel: V3;
  angVel: V3;          // world axes
  wheels: [WheelState, WheelState, WheelState, WheelState];
  speed: number;       // m/s along the car's forward axis (signed)
  gLong: number; gLat: number; gVert: number; // body axes, in g, low-passed ~10 Hz; gLat positive = accelerating to the right
  rpm: number; gear: number;              // -1 reverse, 0 neutral
  shifting: boolean; limiter: boolean;
  throttle: number; brake: number; clutch: number; steer: number; handbrake: number; // what the car actually receives after assists
  absActive: boolean; tcActive: boolean; scActive: boolean;
  fuel: number;        // kg
  boost: number;       // 0..1 for turbos
  damage: CarDamage;
  /** Steering column torque felt by the driver, N m at the steering wheel, positive pushes the wheel to the right. */
  steerTorque: number;
  /** Track coordinates of the CG. */
  s: number; lat: number;
  downforce: number; drag: number; // N
  draft: number;       // 0..1 slipstream strength
}
export interface CarDamage { front: number; rear: number; left: number; right: number; aero: number; engine: number; suspension: number } // 0..1

// ───────────────────────────── Collisions and events
export type SimEvent =
  | { type: 'hit'; car: number; other: number | null; impulse: number; x: number; y: number; z: number; nx: number; nz: number; wall?: WallType }
  | { type: 'scrape'; car: number; strength: number; x: number; y: number; z: number }
  | { type: 'bottom'; car: number; strength: number; x: number; y: number; z: number }
  | { type: 'shift'; car: number; gear: number }
  | { type: 'lights'; count: number }            // red lights on
  | { type: 'go' }
  | { type: 'sector'; car: number; sector: number; time: number; delta: number | null }
  | { type: 'lap'; car: number; lap: number; time: number; valid: boolean; personalBest: boolean; sessionBest: boolean }
  | { type: 'offtrack'; car: number; on: boolean }
  | { type: 'position'; car: number; from: number; to: number }
  | { type: 'penalty'; car: number; seconds: number; reason: string }
  | { type: 'flag'; flag: 'green' | 'yellow' | 'blue' | 'white' | 'chequered'; car: number | null; sector: number | null }
  | { type: 'pit'; car: number; phase: 'enter' | 'box' | 'leave' | 'exit' }
  | { type: 'finish'; car: number; position: number; time: number }
  | { type: 'retire'; car: number; reason: string };

// ───────────────────────────── Snapshot: one car, one instant. Used for interpolation, ghosts, replays, rendering and sound.
/** Float32 layout of one car. Written by src/core/snapshot.ts. */
export const Snap = {
  PX: 0, PY: 1, PZ: 2, QX: 3, QY: 4, QZ: 5, QW: 6,
  VX: 7, VY: 8, VZ: 9,
  RPM: 10, GEAR: 11, THROTTLE: 12, BRAKE: 13, STEER: 14,       // STEER -1..1
  S: 15, LAT: 16, BOOST: 17, LIMITER: 18, DAMAGE: 19,          // DAMAGE = worst body damage 0..1
  /** Per wheel blocks start here, WHEEL_STRIDE floats each. */
  WHEELS: 20, WHEEL_STRIDE: 8,
  W_TRAVEL: 0, W_SPIN: 1, W_STEER: 2, W_SLIP: 3, W_SLIDE: 4, W_LOAD: 5, W_SURFACE: 6, W_OMEGA: 7,
  SIZE: 52,
} as const;

// ───────────────────────────── AI line
export interface RacingLine {
  /** Samples at even spacing along the centreline; index i is at s = i * ds. Closed. */
  ds: number; n: number;
  lat: Float32Array;       // offset from the centreline, m, right positive
  curvature: Float32Array; // of the line itself, 1/m, positive = LEFT turn
  speed: Float32Array;     // target speed m/s for the car it was solved for
  /** Predicted lap time, s. */
  lapTime: number;
}

// ───────────────────────────── Ghosts, laps, telemetry
export interface LapRecord {
  id: string; trackId: string; carId: string; driver: string; time: number; sectors: number[]; valid: boolean; date: number;
  setup?: CarSetup; env?: Partial<Environment>; assists?: string;
}
/** Telemetry channels sampled every TELEMETRY_DS metres of track, so laps compare directly by index. */
export const TELEMETRY_DS = 5;
export type TelemetryChannel = 'time' | 'speed' | 'throttle' | 'brake' | 'steer' | 'gear' | 'rpm' | 'gLat' | 'gLong' | 'lat' | 'tyreTempFL' | 'tyreTempFR' | 'tyreTempRL' | 'tyreTempRR' | 'slipF' | 'slipR' | 'rideF' | 'rideR' | 'fuel';
export interface LapTelemetry { record: LapRecord; n: number; ds: number; channels: Record<TelemetryChannel, Float32Array> }

// ───────────────────────────── What a race is (menus and career create it, the session runs it, the app glues it)
export interface GridEntry {
  name: string;            // driver name, invented
  carId: string; setup?: CarSetup; paint?: string; number: number;
  /** null for the human. */
  ai: { skill: number; aggression: number; seed: number } | null;
  /** Career car upgrades, multipliers applied by cars/applyUpgrades. */
  upgrades?: CarUpgrades;
  team?: string;
}
/** Levels 0..3 bought in the career. */
export interface CarUpgrades { engine: number; brakes: number; weight: number; aero: number; tyres: number; gearbox: number }
export type SessionKind = 'practice' | 'timetrial' | 'race';
export interface RaceConfig {
  kind: SessionKind;
  /** A built-in id, or a full definition for user circuits. */
  track: string | TrackDef;
  laps: number;            // race only
  entries: GridEntry[];    // grid order, index 0 on pole
  env: Partial<Environment>;
  /** How the weather changes: interpolated keyframes over session time in seconds. */
  weather?: { t: number; rain: number; cloud: number }[];
  rules: { trackLimits: boolean; penalties: boolean; jumpStart: boolean; mandatoryPit: boolean; flags: boolean };
  assists: Assists;
  /** Hours of game time per real hour; 1 = real time. */
  timeScale: number;
  seed: number;
  /** Time trial: id of the LapRecord to drive against. null = no ghost, left out = the fastest valid lap with this car. */
  ghost?: string | null;
}
export interface RaceResultRow { entry: number; name: string; carId: string; position: number; grid: number; laps: number; time: number; bestLap: number; penalty: number; status: 'finished' | 'running' | 'retired'; pits: number; human: boolean }
export interface RaceResult { trackId: string; kind: SessionKind; laps: number; rows: RaceResultRow[]; fastestLap: { entry: number; time: number } | null }
