# Racing line

Files: `src/ai/ggv.ts` (envelope), `lapsim.ts` (lap time of a path and its slopes), `mintime.ts` (optimiser), `banded.ts` (linear algebra), `raceline.ts` (public functions), `lines.ts` (stored lines and the worker), `line-worker.ts`, `src/data/lines/*.json`.

## Use
```ts
import { loadLines } from './ai/lines';
const { ideal, defend, attack } = await loadLines(track, spec, setup, { conditions: { wetness: 0.3 }, onProgress, signal });
```
Built-in circuits load in about 0.1 s: the path is stored, and speeds are worked out for the exact car, setup and conditions. Anything else, a user circuit or an edited one, is solved in a worker. `signal` stops it.

| Function | What it does |
|---|---|
| `solveRacingLine(track, spec, setup, opts)` | Fastest line, on the calling thread |
| `speedProfile(track, spec, setup, line, { grip, wetness, fuel, cap })` | New speeds, curvature and lap time on the same path. `cap` limits speed per sample |
| `alternativeLines(track, spec, setup, ideal)` | `defend`: inside third of the road from the braking zone to the apex. `attack`: outside third until just past it |
| `new PathEvaluator(track, envelope)` then `.lapTime(lat)` | Times any path in about 2 ms. Speeds in `.sim.v` |
| `overtakingZones(track, line)` | Corners that need brakes, with hold, brake, apex and exit distances |
| `brakingPoints(line)`, `nextBraking(points, s, length)`, `brakingDistance(envelope, v0, v1)` | Braking helpers |
| `pitPath(track, base, { box, spec, setup })` | A lap through the pit lane, on the samples of the base line, with limiter speeds and a stop at the box |
| `buildEnvelope(spec, setup, { grip, wetness, fuel, airTemp })` | The limits themselves. `envAt(e, e.lat, v, 9.81)` |

The car's side stays 0.35 m inside the road edge, plus a fifth of a flat or ripple kerb where there is one (`margin`, `kerbs`).

## How it works
**Envelope.** For each speed and each apparent weight: the most the car can corner, brake and drive. Peak tyre forces are read off the real `Tyre` in steady state. Loads come from mass, downforce with ground effect, and weight transfer split by roll stiffness and roll centres. The first axle to run out sets the limit. Braking and driving share grip with cornering along (a/a_max)^e + (b/b_max)^e = 1, where e comes from the axle balance at half effort (1.3 to 1.5 for braking, 1.6 to 2.5 for driving). While braking the rear axle keeps 7 % of its side grip in hand (`REAR_RESERVE`), an engineering choice, not a measurement.

**Correction.** `tools/line-calibrate.ts` drives every car on a flat pad with the real `Vehicle`: circles of six radii in neutral under tow, a full stop and a full-throttle run. `ggv-calibration.ts` holds measured / theoretical by speed. Cornering is 0.93 to 1.03. Braking is 0.79 to 1.15, lowest below 10 m/s. Traction is 0.79 to 0.99, engine 0.92 to 1.01.

**Lap time.** Forward and backward passes over the path with banking, slope, crests, dips and drag from cornering.

**Path.** Minimum curvature first, a sequence of banded least-squares problems. Then lap time directly. Path and speed are unknowns together, the limits are replaced by their tangents plus the curvature of the ellipse, and an interior point method solves the result. The lap simulator judges each step, and only faster ones are kept. First at 6 m spacing, then at 3 m. A small cost on change of curvature (about 0.02 s a lap) keeps the steering calm.

An earlier version followed the gradient of the lap time alone. It got stuck about 1 s a lap slower on the 5 km test circuit, because lap time has a kink wherever the slowest point of a corner moves.

## Check against the real car
`tools/line-drive.ts` steers the real `Vehicle` round the line with a simple controller, speeds planned at 92 % grip. Laps it completed took 0 to 1.3 % longer than planned (27 car and circuit pairs, 18 completed). The rest spun, mostly the Tramontane road car, the Arc Quad, and the GT cars at Arvenna. That controller is a test tool, not the game's driver.

## Commands
```
node tools/line-run.mjs tools/line-calibrate.ts [carId ...]     after changes to cars, tyres or the vehicle (30 s)
node tools/line-run.mjs tools/line-build.ts [trackId ...]       after changes to circuits, or a new car (about 1 min per circuit)
node tools/line-run.mjs tools/line-build.ts --check             are the stored lines up to date?
node tools/line-run.mjs tools/line-build.ts --table             predicted lap times
node tools/line-run.mjs tools/line-drive.ts arvenna oriole-or12 pace=0.92
```
Viewer: `dev/line-view.html?track=arvenna&car=oriole-or12&line=attack&wet=0.4&solve=1`.

The fingerprint in a stored file covers the road, not the cars. After a change to a car the stored path still works, a little off its best, and speeds are always fresh.

## Predicted lap times
Default setup and fuel, dry, no margin for the driver. Planning with 92 % of the grip adds 2 to 5 %.

| Circuit | Length | Kite R16 | Wisp 20 | Stallard 428 | Sabrine S | Arc Quad | Tramontane | FJ4 | Bulwark GT | Tramontane GT | Nightjar P1 | OR-12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Thistledown Proving Ground | 1.85 km | 0:59.10 | 0:57.75 | 0:59.54 | 0:52.37 | 0:50.41 | 0:47.22 | 0:44.37 | 0:43.61 | 0:43.50 | 0:37.34 | 0:31.71 |
| Saltmarrow Head | 4.08 km | 1:51.64 | 1:49.78 | 1:52.75 | 1:38.62 | 1:35.69 | 1:28.66 | 1:22.84 | 1:20.57 | 1:20.49 | 1:05.63 | 0:53.73 |
| Zafraan International | 5.02 km | 2:16.93 | 2:14.76 | 2:16.06 | 1:59.90 | 1:55.02 | 1:46.68 | 1:44.84 | 1:40.96 | 1:40.79 | 1:24.73 | 1:12.08 |
| Arvenna | 2.39 km | 1:26.10 | 1:24.09 | 1:27.09 | 1:16.50 | 1:13.44 | 1:09.27 | 1:03.57 | 1:03.62 | 1:03.43 | 0:54.14 | 0:46.04 |
| Kestrel Quay | 3.78 km | 1:56.68 | 1:54.51 | 1:56.17 | 1:42.25 | 1:37.61 | 1:31.21 | 1:30.08 | 1:27.36 | 1:26.95 | 1:15.71 | 1:05.36 |
| Varnholt Ring | 6.11 km | 2:27.94 | 2:26.07 | 2:26.76 | 2:08.35 | 2:03.80 | 1:53.31 | 1:54.72 | 1:46.69 | 1:46.18 | 1:29.54 | 1:15.85 |
| Panimalai Ghat | 4.45 km | 2:42.42 | 2:37.71 | 2:41.95 | 2:21.62 | 2:14.01 | 2:06.59 | 2:01.31 | 1:59.33 | 1:58.58 | 1:43.67 | 1:30.19 |

## Known limits
- Quasi-steady: no yaw inertia, no tyre heat or wear within the lap. Very quick direction changes are a little optimistic.
- Kerbs count as smooth road.
- `defend` and `attack` are stored for the quickest car of each class.
- Lap times depend on grid spacing by a few tenths of a percent. Compare lines on the same spacing.
