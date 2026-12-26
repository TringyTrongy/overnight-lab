# The app

`src/app` joins everything. `main.ts` finds the canvas and the root element and calls `createApp(root, canvas)`, which returns the `AppApi` of `api.ts` plus a few handles for tests.

| File | Job |
|---|---|
| `app.ts` | Implements `AppApi`, the page loop, starting and ending sessions, settings, window events, VR |
| `run.ts` | `LiveRun`: one session being played, with its view, telemetry, ghost and replay. No DOM, tested in Node |
| `stage.ts` | The picture behind the menus |
| `lines.ts` | Racing lines per entry. On a new circuit the first car's paths serve everybody |
| `drivers.ts`, `follower.ts` | Computer drivers; a plain follower that drives the player home after the flag, plays scripted tests, and stands in if a driver cannot be made |
| `ghost-packer.ts`, `ghost-worker.ts` | Pack a finished lap into a ghost off the page |
| `feel.ts` | Wheel states and hits turned into the numbers force feedback uses |
| `overlay.ts` | F3 |
| `vr.ts` | The panel in the headset: HUD while driving, a list of the open menu otherwise |
| `hooks.ts` | `?test=1` only |
| `settings.ts` | Defaults, checks and storage |

## One frame
1. `input.poll`, then shortcuts (camera, reset, pit limiter, brake bias, traction control and ABS steps, VR recentre).
2. `LiveRun.advance(dt)`: as many 2 ms steps as fit. Inputs are written once, before the steps. More than 40 ms of work gives up the rest: a slow machine gets slower game time, never a frozen page.
3. Events are taken once and shared: HUD, sound, picture (kept until the next drawn frame), force feedback. The replay gets each event with its exact step time.
4. `fillLiveView`, then `ui.update`. The menus may start, restart or leave a session here.
5. `renderer.frame` with snapshots interpolated between the last two steps. While driving every frame is drawn. The pause menu gets 11 pictures a second, results 30, telemetry 2.
6. Sound, then force feedback.

In VR the headset calls the same `tick` through `renderer.xr.onFrame`, and the page loop only waits.

## A session
`start(config)` finds the circuit, builds the `TrackModel` (kept per definition), gets the lines, loads circuit and cars into the renderer, makes the session and draws the first picture behind the loading screen. A second `start()` or a `quit()` cancels one that is still loading.
- A circuit without stored lines and without opponents starts at once. The line is solved in the background and appears when it is ready.
- The grid waits (`waitForBegin`) until the HUD has been up for four frames. A rolling start waits 0.9 s.
- `lastResult()` is one object per race. While others are still driving it is updated in place, because the results screen pays career money once per object.
- After the player's flag and once the results are open, the follower drives the player's car for up to 90 s, seen by the TV cameras.
- Losing focus pauses. Lost while loading, the session opens in the pause menu and waits on the grid. So does unplugging the controller that is being used.
- What `quit()` leaves behind until the next `start()`: result, telemetry, replay. `openReplay()` loads the circuit again if the stage has replaced it.

**Laps.** Every lap of the player on a circuit from the list is stored, except lap 1 of a race and laps with career upgrades. The three fastest per car also get a ghost, packed in a worker. In a time trial with `ghost` left out, a new best lap becomes the ghost straight away.

**Pit lane.** With steering help on, a requested stop is driven by the computer (`autoPit`). Otherwise the player drives and the limiter switches itself on.

## The stage
`showCar` opens the renderer's studio, `showTrack` loads the circuit and flies along it, `showEmpty` draws one frame of the empty floor. Wishes wait a moment (0.12 s for a car, 0.45 s for a circuit), so running down a list builds only the last one. 30 pictures a second, 10 after a minute without input, none when a screen covers it, fewer on a machine that cannot keep up. The camera is shifted so that the car stands in the part of the window no board covers. A circuit shown here is reused when the session starts.

## Test hooks
`?test=1` (optional `&q=potato&store=name`) sets `window.__ready` when the menu is up and `window.__app`:
```js
await __app.race(config, 'race' | 'timetrial' | 'career' | 'editor')   // as the menus do it
await __app.step(seconds, app => app.run.ses.phase === 'finished')      // fast, without drawing
__app.autopilot(true, 0.9); __app.drive({ steer: 0, throttle: 1, brake: 0 }); __app.bench(300); __app.state()
```
`__ready` is set without the parameter too, nothing else is.

## Scripts
| Command | Plays |
|---|---|
| `node tools/play-menu.mjs` | first visit with real keys, first drive, pause, restart, leaving, race screens |
| `node tools/play-race.mjs [track:car:cars ...]` | grid, race, results, telemetry, replay |
| `node tools/play-more.mjs [trial garage settings editor career switch]` | the rest |
| `node tools/play-frame.mjs [same\|opaque]` | the build in a sandboxed frame with a strict content policy and every permission refused; `opaque` also takes away storage and workers |
| `node tools/play-leaks.mjs --dist [starts\|hasty]` | ten sessions and what they leave behind; hasty menus, drafts, odd settings |
| `node tools/play-vr.mjs` | VR on the iwer emulator |
| `node tools/line-run.mjs tools/play-bench.ts [track]` | CPU time per frame with 1 and 12 cars |

Add `--dist` to play the production build in `dist/`, served from `/some/sub/path/`. `CP_DIST=/folder` picks another copy, `CP_SITE=https://…/` plays a published page. Pictures go to `shots/play`.

`node tools/line-run.mjs tools/fuel-guess.ts [track]` compares the fuel figure shown before anything is measured with driven laps.

On a busy machine a frame can take a second. Wait for a state (`until`), not for a time, and hold `requestAnimationFrame` while stepping fast, as `tools/look.mjs` does, but not while a session loads: loading waits for frames.

## Known limits
- Pads are read once a frame, so a press shorter than a frame is not seen. Keys are kept.
- Headlight and wiper keys do nothing: the renderer switches both by itself.
- Menus in VR are a flat list of the page's controls, for keyboard, pad or wheel. There are no pointer rays.
