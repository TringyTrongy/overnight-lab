# Data: ghosts, replays, telemetry, storage, settings

All of this is plain TypeScript without DOM or three.js, except the browser APIs named below. Everything read from outside (codes, files, IndexedDB, localStorage) is checked, and bad input gives a `CodecError` or `null`, never a crash. Its message is a sentence for the player.

## Ghost (`race/ghost.ts`, `race/share-ghost.ts`)
```ts
const rec = new GhostRecorder(track.length);
rec.push(time, snap);                         // every step or every frame
const lap = rec.line(crossingTime);           // at the line; also call it at the green light, to begin lap 1
if (lap) { const g = quantiseGhost(lap.frames, lap.n, track, { trackId, carId, driver, time, sectors, valid, date, paint, number });
  const code = ghostToCode(g); }              // 'CPG1.…'
const p = new GhostPlayer(codeToGhost(code), track); p.sample(lapTime, out);   // Snap layout, no allocation
```
- 30 frames per second of lap time plus one at the finish. The recorder interpolates, so the frame rate of the caller does not matter.
- Stored in track coordinates (`s`, `lat`, height over the centreline) in 4 mm steps, rotation as smallest three. Wheel travel, steer, speed, slip and slide are at 15 Hz. Wheel angle is integrated from wheel speed, velocity comes from position, load is a constant while the wheel touches the ground.
- Codes: prediction per channel (order 0 to 3, picked by the encoder), adaptive range coder, CRC32, URL-safe base64. `codec.ts` holds the coder.
- Limits: 15 minute lap, 700,000 characters. The frame count must match the lap time and the size of the data before memory is taken.
- A ghost needs its circuit. If the circuit's length changed a little, the ghost is stretched to fit.

## Replay (`race/replay.ts`)
```ts
const r = new Replay({ track, trackLength, cars });
if (r.wants(t)) r.record(t, snaps);  r.event(t, e);  r.environment(t, env);
const p = new ReplayPlayer(r); const events = p.advance(dt); draw(p.snaps, p.sessionTime);   // implements ReplayControl
const bytes = await exportReplay(r); const again = await importReplay(bytes);                // or replayBlob(r)
```
- 88 bytes per car and frame at 30 Hz, in chunks of 10 s, plus 8 bytes per frame for its time. Any moment is read directly, so seeking gives exactly the frame that playing gives.
- `maxBytes` (60 MB) is a hard limit: the oldest chunks drop to 15 Hz, then 7.5 Hz, then disappear.
- Positions follow a cubic through position and velocity. A car that was picked up and put down elsewhere cuts instead of sliding.
- `advance` returns the events passed on the way, but none when running backwards or faster than 4x.
- Highlights: start, overtakes (only when the two cars are close on the road and neither is in the pits), contacts, fastest lap, win and close finishes, slides, spins, retirements.
- Times in `ReplayPlayer` (`time`, `highlights[].t`) count from the beginning of the recording. `sessionTime` is the session clock.
- Files are read back with every event checked field by field, and at most 6 hours of session time.
- Files need `CompressionStream` for packing; without it they are written unpacked.

## Telemetry (`race/telemetry.ts`)
- `LapRecorder` or `SessionTelemetry`: `push(time, car, state)` every step. Sample `k` is at exactly `s = k * TELEMETRY_DS`, interpolated inside the step. `start(time)` at the green light. Laps that began half way or contain a jump of more than 25 m are not reported.
- `deltaTime(a, b)`: positive = `a` is slower. `toReference(lap)` feeds `Timing.setReference`.
- `cornerTable(lap, track, ref)`: entry, minimum and exit speed, braking point, and time lost in the corner (`delta`, with its braking zone) and on the straight after it (`deltaExit`). All of them together add up to the lap time difference.
- `brakeBefore` is metres before turn-in; negative means braking began inside the corner.
- `rideF` / `rideR` are the body's height change from static in metres, taken from suspension travel. `CHANNEL_INFO` has labels, units and scale.
- `gg(lap)`, `toCsv(lap)`.

## Store (`race/store.ts`)
`await DataStore.open()` never rejects. Without a usable IndexedDB it works from memory, `persistent` is false and `problem` holds a sentence to show.
- Lap records and circuits are also in memory, so `list` and `best` are immediate. Telemetry and ghosts load on request.
- Per car and circuit: the 10 best and 25 latest laps, telemetry of the 3 best and 4 latest, ghosts of the 3 best. In total 1500 laps, 80 telemetry laps, 150 ghosts, 60 imported ghosts. The best lap of a car on a circuit goes last.
- Laps from other people's ghosts must have an id that starts with `IMPORT_PREFIX`; they never count as the player's best.
- `await store.bindCareer(career)` loads the career and saves it after every change.

## Settings (`app/settings.ts`)
`createSettingsStore()` gives the `SettingsStore` of `app/api.ts`. `patch` merges deeply; `input` and arrays are replaced whole; a new `quality.preset` brings all its details. `reset()` keeps the player and the saved setups. Call `flush()` on `pagehide`: writes are otherwise delayed by 250 ms.
