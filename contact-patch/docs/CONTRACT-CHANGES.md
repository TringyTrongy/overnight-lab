# Contract changes
Newest first. One line each: date, who, what, why.
- 2026-12-25, quality: `LiveView.fuelGuessed?` (the fuel figure is worked out, not measured yet) and `LiveView.record?` (stored lap being driven against, s). `RaceSession.fuelGuess(entry)` and `race/fuel.ts`. `settings.display.hud.everyone?`.
- 2026-12-25, app: `DataStore.addLap(..., { ghostBytes })` takes a ghost that was already encoded in a worker. A rolling start (`race/session.ts`) moves on to the next straight piece of road instead of beginning in a bend.
- 2026-12-25, app: `StandingRow.lat?` (metres right of the centreline, filled by `fillLiveView`) for the map and the proximity display. `InputManager.swallow(action)` hides this frame's press from later readers, because the free replay camera flies with letters that also move the menus.
- 2026-12-25, UI menus: `RaceConfig.ghost?: string | null` (LapRecord id for time trials, null = none, left out = fastest valid lap with the same car), because the time trial screen lets you choose the ghost.
- 2026-12-25, tyre: `TyreSpec.heatGain?` (heat multiplier, default 1). `TyreOutput` gains `dFxdOmega`, `muX`, `muY` (always filled; make outputs with `makeTyreOutput()`). New exports `makeTyreInput`, `stepWheelSpin`, `hotPressure`, `coldPressure`.
- `FrameInput.paced?` (render/types.ts): the app draws less often on purpose, so dynamic resolution ignores the time between frames.
- `AppApi.hasSound?`, `AppApi.storageProblem?`, `AppApi.sessionTrack?()` (app/api.ts): whether sound could start; why nothing can be stored; the circuit of the last session, drafts included.
- `loadLines({ onPage })`, `NoWorker` (ai/lines.ts): solving on the page where no worker may start.
