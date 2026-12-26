# UI

`createUi(root, app)` in `src/ui/index.ts` returns `{ show(screen, params?), update(dt), dispose(), screen, stageArea(), ui }`.

- Call `show('title')` once. While nobody has given a name it opens the first run instead. The name `Driver`, which fresh settings come with, counts as no name until the first run has been finished once.
- Call `update(dt)` every frame, after `app.input.poll()` and after refreshing `app.live()`. It reads presses, moves focus and updates the visible screen.
- `stageArea()` is the part of the window that no board covers. Aim the stage camera at its centre so the car is not hidden. Read it when `screen` or the window size changes, and a moment after `showCar` / `showTrack`.
- Screens: `title firstrun race timetrial garage career laps settings loading hud pause results telemetry editor`.
- Useful params: race `{track, car, setup, tab}`, timetrial `{track, car, ghost, setup, tab}`, garage `{car, track, setup, tab}`, settings and career `{tab}`, laps `{lap}`, telemetry `{lap}` or `{session: true}`.

## A session, step by step
1. A setup screen builds a `RaceConfig` and calls `ui.race({ config, source })`. The loading screen shows and `app.start(config, onProgress)` runs.
2. When `start()` resolves the HUD opens. If it rejects, the player returns to the setup screen and reads the error message, so throw errors with plain sentences.
3. `pause` (or Esc) calls `app.pause(true)` and opens the pause menu over the HUD, which stays mounted. Settings and telemetry can be opened from there.
4. Four seconds after `live().phase === 'finished'` with `lastResult()` set, the results open. The app may call `show('results')` sooner. For a career race the results screen calls `career.finishRace()` itself, once per result object, with the damage in `live().car`: the app must not call it.
5. Buttons on the results call `openReplay()` (then the HUD, which draws the replay bar; closing the replay returns here), `start()` again, or `quit()`. "Race again" is the same race with a new seed, "Next: …" the next built-in circuit with the same rules, "Next race: …" the next career round.
6. A session that came from the track editor (`source: 'editor'`) returns there, from the pause menu and from the result.

## What the app must do
- Keep `lastResult()`, `sessionTelemetry()` and the replay until the next `start()`, also after `quit()`.
- Set `lastResult()` back to null in `start()`.
- Honour `RaceConfig.ghost`: undefined = fastest valid lap with this car, null = none, else a `LapRecord.id`.
- Persist settings on every `patch()`. Arrays are replaced, objects merged. `settings.input` is written by the UI from `input.save()` after each change and must be replaced whole, not merged, or cleared bindings come back.
- Apply `settings.assists` changes live through `setAssists()`.
- Have `import '../ui/index'` bring in its own CSS; nothing else is needed.
- Keep these optional settings, which the UI writes and reads back: `display.hud.speed | relative | weather | proximity | alerts` (missing = on), `display.hud.everyone` (missing = off) and `audio.quality` (`'low' | 'high'`, missing = high, for `AudioEngine.setQuality`). A store that drops unknown keys makes those switches jump back.
- Let `sessionTelemetry(entry)` answer for rivals too if it can. The result then compares the player's best lap with the fastest rival or the car ahead. Without it, the player's saved best or own typical lap is used.
- `lastResult()` must return the same object until the next `start()`: the career payout is remembered per object.
- `InputManager` extras are used when present: `conflictsFor`, `removeBinding`, `deviceInfo`, `setDeviceRotation`, `calibrate.progress`, `ffb.force | clip | tested`, `diagnostics()`, `flushShifts()`.

## Player journey
- First run: name, device, help. "Drive now" starts a solo time trial on the first circuit in the first car. Defaults follow the device (`deviceDefaults`): chase camera and full help for a keyboard, cockpit for a wheel. Units: km/h, except where road signs are in miles (`homeUnits`: region of the browser's language, and for `en-US` the clock must be American too, since browsers everywhere are delivered in that language). `distance()`, `shortLength()` and `REF_SPEED` write every length and speed in the chosen units. The track editor builds in metres.
- Loading and pause show the controls of the device in use (`controlStrip`). `tyreHelp` explains the contact patches, from the pause menu, the display settings and the garage.
- Choosing a circuit, car, weather or ghost a second time moves focus to Start.
- `story.ts` turns a result into sentences and finds the corners where time was lost. Pure and tested.
- Career: the Season tab always holds the next step. Between seasons it lists what is open, and what the nearest locked championship still needs.

## Look
The tokens are at the top of `src/ui/theme.css`. Sizes are in rem: the root font size follows the window, so do not set one elsewhere. The player's text size (`prefs.ts`) multiplies it.
- **The light plate is the cursor.** Whatever has focus turns the colour of chalk with dark text (`.cp-f:focus`). It also swaps the ink and temperature tokens to dark versions, so use tokens and `currentColor` inside controls.
- **Colour means temperature**: `--cp-cold`, `--cp-work`, `--cp-warm`, `--cp-hot`. Never use them for decoration. A paint chip beside a driver is the car's own paint, not a UI colour.
- **Width carries hierarchy**: titles 118 to 125 %, text 100 %, tables 72 to 88 %, numerals 66 %.
- **Slotted numerals** (`slots('1:31.482', '3rem')`) are for the one number a screen is about.
- Nothing under 13 px. Corners stay square. No glows, no blur, no gradients on text.

## Kit (`src/ui/kit`)
- `h(tag, props, ...children)`, `svg()`, `fill()`, `rebuild()` (redraws a part and keeps focus by `data-key`, and scroll). Children become text nodes: typed names can never become HTML. Never use `innerHTML`.
- `plate row choice range toggle textField tabs swatches slots patches stats strips`, `plot()` for canvases that follow their box, `trackMap elevation trackIcon skyView gearChart`.
- `frame()` in `screens/frame.ts` makes the top rail, body and hint rail; `key(ui, action)` shows the label of the last used device; `exportCode`, `importCode` and `keypad` are ready dialogs.

## Inside another page
The game may run in a frame that refuses things, and every refusal needs an answer in words.
- No `<form>`: a frame without `allow-forms` swallows the submit event. Enter in a text box arrives as `ui-enter` (`textField` has `onEnter`).
- Files go through `saveFile(name, blob)`: it uses the page's own way where there is one and returns a sentence to show when nobody can tell whether the file arrived.
- `new Worker` may throw. `loadLines`, `GhostPacker` and the editor's checks then work on the page; the editor's lap estimate says that there is none.
- Wheel events used for zooming call `preventDefault()`, or the page around the game scrolls.

## Focus
`stepFocus()` looks at where things are on the page. Sliders keep left and right for themselves, so at the bottom of a column "down" goes on to the next column in document order. That makes every control reachable with four directions, which `tests/ui-browser.test.ts` checks on each screen. A list marked `data-group` gets its last or selected item back when you enter it from the side.

## Modules hosted by the frame
`src/ui/{hud,telemetry,editor}/index.ts` export `createHud | createTelemetryScreen | createEditor (root, app, params?)` returning `{ update(dt), handle(action), dispose() }`.
- `action` is an `ActionId` of `src/input`: `uiUp uiDown uiLeft uiRight uiSelect uiBack uiNextTab uiPrevTab`.
- Return `true` when you used the action. Anything else lets the frame act: move focus between your real buttons, inputs and `tabindex=0` elements, press the focused one, or leave the screen on `uiBack`.
- A focused element may listen for the cancelable event `ui-nav` (`detail` = `'left' | 'right' | 'up' | 'down'`) and call `preventDefault()` to keep the arrows for itself, as sliders do.
- The input module reports letters and arrows as menu actions too. When a module calls `preventDefault()` on a key, the frame drops that report, so nothing happens twice.
- To change screen, call `goTo(el, 'telemetry', { lap: id })` or `goBack(el)` from `src/ui/kit`.
- While the HUD is up the empty menu layer above it lets the mouse through, so the pit menu and the replay bar can be clicked.
- Arrows, Enter, Escape, Space and Page keys act on the key event itself. The input module reports the same press once a frame; that echo is skipped once per event, so quick presses are never lost and none counts twice.
- Key presses reach you as `handle()` calls. If you listen to `keydown` yourself, call `preventDefault()` on keys you use and the frame leaves them alone.
- Put `data-capture` on the `.cp` element while you need every key raw (the binding editor does).

## Trying it
- `dev/ui.html?screen=race&tab=car` shows any screen over the mock app (`first=1`, `career=0`, `fresh=1`, `source=career`, `device=gamepad`, `pos=1`, `safe=1`, `text=1.25`, `input=real`, `press=key,key`).
- `node dev/ui-shots.mjs [filter] [1440x900,1024x640,390x844]` takes pictures into `shots/ui` and reports overflow, clipped or small text and overlapping controls.
- `npx vitest run tests/ui.test.ts tests/ui-story.test.ts` is quick. `tests/ui-browser.test.ts` needs a browser slot and a few minutes.
