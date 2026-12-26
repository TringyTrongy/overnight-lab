# Contact Patch: architecture

A racing simulator that runs in a browser tab. TypeScript, three.js for drawing, no UI framework, no server.
The name is the four palm-sized pieces of rubber that decide everything: the design keeps coming back to them.

## Rules that hold everywhere
- **Axes.** World: X east, Y up, Z south, right-handed, metres. Car body: X forward, Y up, Z right. `quat` rotates body to world. Yaw about +Y turns LEFT.
- **Track coordinates.** `s` metres from the start line along the centreline, `lat` metres to the RIGHT. Curvature is positive in LEFT turns. (See `src/track/model.ts`, the single source of truth for the ground: physics, AI and drawing all use it.)
- **Steering** is positive to the RIGHT everywhere (input, wheels, torque).
- **Wheels** are ordered FL, FR, RL, RR.
- **Time.** Physics steps at a fixed 500 Hz (`PHYS_DT`). Everything in physics, track, ai and race is deterministic: no `Math.random()`, `Date.now()` or `performance.now()`. Use `Rng` with a seed.
- **No DOM and no three.js** in `core`, `physics`, `cars`, `track`, `ai`, `race`, so they run in Node tests and in workers.
- **No allocation** in per-step code: reuse objects and typed arrays.
- Types live in `src/core/types.ts`. Add optional fields if you must, never rename or remove, and log it in `docs/CONTRACT-CHANGES.md`.
- `erasableSyntaxOnly` is on: no `enum`, no parameter properties.

## Modules and what each one exports
| Folder | Exports | Uses |
|---|---|---|
| `core` | maths, `Rng`, types, snapshots | nothing |
| `track` | `TrackModel`, `library.ts` (`TRACKS: TrackDef[]`), `validate.ts`, `share.ts` | core |
| `physics` | `tyre.ts` (`Tyre`), `vehicle.ts` (`Vehicle`), `world.ts` (`RaceWorld`), `collision.ts` | core, track |
| `cars` | `CARS: CarSpec[]`, `carById`, `defaultSetup(spec)`, `applyUpgrades` | core |
| `ai` | `raceline.ts` (`solveRacingLine`), `driver.ts` (`AiDriver`) | core, track, physics state |
| `race` | `session.ts` (`RaceSession`), `timing.ts`, `ghost.ts`, `replay.ts`, `telemetry.ts`, `career.ts`, `store.ts` | core, track, physics, ai |
| `input` | `InputManager`, `ffb/` | core |
| `render` | `Renderer` and its parts | core, track, three |
| `audio` | `AudioEngine` | core |
| `ui` | menus, HUD, garage, telemetry graphs, editor, career screens | everything's types |
| `app` | the loop and the screens glue | everything |

### Key signatures (fixed)
```ts
// physics/tyre.ts
class Tyre { constructor(spec: TyreSpec, compound: CompoundId, side: -1 | 1);   // side: +1 right-hand wheel
  tempIn; tempMid; tempOut; tempCore; pressure; wear;                           // state, °C, kPa, 0..1
  reset(temp: number, pressureCold: number): void;
  /** Forces of one contact patch. Writes to `out`, advances relaxation. */
  step(i: TyreInput, out: TyreOutput, dt: number): void;
  /** Heat and wear. May be called at a lower rate. */
  heat(i: TyreInput, o: TyreOutput, airTemp: number, trackTemp: number, wearScale: number, dt: number): void }
// physics/vehicle.ts
class Vehicle { readonly spec; readonly setup; readonly state: CarState; readonly controls: DriverControls; assists: Assists;
  constructor(spec: CarSpec, setup: CarSetup, assists: Assists);
  place(track: TrackModel, pos: V3 /* on the ground */, quat: Quat, speed?: number): void;
  step(dt: number, track: TrackModel, env: Environment): void;
  applyImpulse(px, py, pz /* world point */, jx, jy, jz): void }
// physics/world.ts
class RaceWorld { readonly vehicles: Vehicle[]; readonly track: TrackModel; env: Environment; readonly events: SimEvent[]; time: number;
  constructor(track: TrackModel, env: Environment); add(v: Vehicle): number; step(): void /* one PHYS_DT: vehicles, collisions, slipstream, weather */ }
// ai/raceline.ts
function solveRacingLine(track: TrackModel, spec: CarSpec, setup: CarSetup, opts?): RacingLine
function speedProfile(track, spec, setup, line, opts?): void   // fills line.speed and lapTime for grip/wetness/fuel changes
// ai/driver.ts
class AiDriver { constructor(opts: { skill: number /*0..1*/; aggression: number; seed: number; line: RacingLine });
  drive(self: Vehicle, index: number, world: RaceWorld, dt: number): void /* writes self.controls */ }
// race/session.ts
class RaceSession { readonly world: RaceWorld; readonly entries: Entry[]; phase: 'grid' | 'lights' | 'green' | 'finished'; step(): void /* one PHYS_DT */; drainEvents(): SimEvent[]; ... }
// render/renderer.ts
class Renderer { constructor(canvas: HTMLCanvasElement, quality: QualitySettings);
  loadTrack(track: TrackModel, env: Environment, onProgress?): Promise<void>; setCars(cars: CarVisual[]): Promise<void>;
  /** Draws one frame from snapshots only, so live races, ghosts and replays look the same. */
  frame(f: FrameInput): void; resize(w, h, dpr): void; dispose(): void }
```

## Working on it
- Test pages for single parts are in `dev/`. Start `npm run dev` and open for example `http://localhost:5173/dev/car-view.html`.
- `node tools/shot.mjs dev/x.html out.png` takes a picture of one in headless Chromium. It draws on the CPU, so never judge frame rate from it.
- `npx vitest run tests/<name>.test.ts` runs one test file, `npx tsc --noEmit` checks types.
- Never weaken a test to make it pass. If a number is off, find the cause or write it down.
- Original names only: no real car makers, circuits, sponsors, drivers or logos, and no copy of a real circuit's layout.

## Look and feel (UI)
A pit wall at dusk: matt near-black panels like a pit board, big slotted numerals, and one meaningful colour scale: tyre temperature, from cold blue through working green and yellow to overheated red. Those four colours carry meaning everywhere (tyres, deltas, brakes, flags) and nothing is coloured just for decoration. Type is the Saira variable family, using its WIDTH axis: condensed for numbers and tables, expanded for titles. Corners are square-cut (2 px at most). No glass blur, no gradients on text, no glowing borders. Menus sit over the live 3D scene. Everything works with keyboard, gamepad and mouse, and text stays at 13 px or larger. UK English spelling (tyre, kerb), sentence case, plain words.
