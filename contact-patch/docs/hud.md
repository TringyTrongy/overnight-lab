# HUD and telemetry screen

## HUD (`src/ui/hud`)
```ts
createHud(root, app): { update(dt); handle(action): boolean; setVisible(on); dispose() }
drawVrHud(ctx2d, live, { units?, colourSafe? })   // the essentials on one canvas, best at 1000 x 420 (VR_W, VR_H), 20 to 30 Hz
registerCars(specs)                                // only for pages and tests with their own cars
```
- `root` must be positioned and fill the view. The HUD never takes the pointer, except the pit menu and the replay bar.
- Call `update(dt)` every rendered frame, after `fillLiveView`. `live.events` must hold the events since the last frame: lap summaries, "Go", penalties and engineer lines come from them.
- `handle(action)` returns true when the HUD used the press. `pit` opens the quick menu (then ui arrows, select, back). `uiNextTab` changes the tower column: gap ahead, gap to leader, last lap. In a replay: select = play, left and right = 5 s, up and down = car, tabs = speed, camera = camera.
- `app.requestPit(plan)`: `plan.fuel` is kilos to add. The menu proposes enough to finish plus 0.6 lap.

### The four contact patches
Seen through the car from above. Each patch is the real footprint: **size** is load (it grows as weight arrives), **colour** is temperature in three zones across the tread, the **shape** bulges in the middle when pressure is too high and at the edges when too low, a **light outline** appears as the tyre nears its limit, **streaks** are rubber left behind once it slides, and the tread cuts move with the wheel, so a locked wheel stands still and says "Lock". Bars: tread left (outer side), brake disc temperature (inner side). Temperature windows follow the car and the compound fitted.

### Switches (`settings.display.hud`)
| Key | Shows |
|---|---|
| `standings` | position and lap plates, tower, nearest cars. With more than eight cars the tower shows the top three and the cars around the player (`towerRows`) |
| `delta` | lap time, last, best, delta bar, sectors |
| `map` | map, weather line |
| `tyres` | contact patches, fuel, damage |
| `inputs` | pedal and steering traces |
| `telemetry` | g circle, downforce, slipstream |
| `radio` | engineer |
| `scale` | 0.6 to 1.6 |

Optional extra keys the HUD already reads, on unless `false`: `speed`, `relative`, `weather`, `proximity`, `alerts` (`HudSwitches`). `everyone` is off unless `true`: the whole field in the tower.

### Layout
One unit `--u` is 1/1080 of the height at 16:9. Text never goes under 13 px. The HUD keeps to the centre 21:9 area. Under 560 px of height or 1000 px of width it switches to a compact set.

The start lights sit under the timing panel. "Go" stays 0.9 s, then the panel is gone at once. Below 860 px of height the tyre panel is smaller and leaves out its fine print, and compact windows show one alert at a time.

Before a third of a lap is measured, `fuelLaps` comes from the car's data (`race/fuel.ts`) with `fuelGuessed` set: the HUD writes "about" and the engineer says nothing about it. `proposeStop` fills the pit menu: fuel to the end, tyres for the road as it is, repairs when something is broken.

### Cost
Everything on the page is written through `dom.ts`, which compares first: an unchanged view writes nothing (tested). Numbers are formatted only when the rounded value changes. The tower runs at 5 Hz, tyres and traces at 30, the map at 20. `bench()` on `dev/hud-main.html` prints script time and writes per frame.

### Engineer
`engineer.ts` is pure logic. At least 5 s between lines, a silence per topic, stale lines are dropped, urgent ones may cut in on ordinary ones.

## Telemetry (`src/ui/telemetry`)
```ts
createTelemetryScreen(root, app, { lap?: lapId, track?: trackId }): { update(dt); handle(action); dispose() }
```
- Laps come from `app.sessionTelemetry(car)` and `app.laps`. Up to four at once: the lap, the one it is measured against, two more.
- `math.ts`: ranges, ticks, per-pixel minimum and maximum, findings. `graphs.ts`: the stack, with the cursor on its own canvas. `panels.ts`: map and grip circle. Corner numbers and CSV are `src/race/telemetry.ts`.
- Zoomed in, the map shows the road and both driven lines.
- Wheel zooms, drag pans (or selects a stretch when the whole lap shows), shift and wheel pans, double click resets. Keys: left and right move the cursor, + and − zoom, 0 whole lap, page up and down go from corner to corner.
- Lap colours are not from the temperature scale: chalk, violet, tan, grey, the last two dashed.

## Test pages
`dev/hud-main.html?s=race|grid|lights|go|close|pit|box|menu|ordered|flags|blue|wrong|penalty|limits|lapdone|damage|wet|worn|trial|replay|done&t=14&bg=day|dusk|night&safe=1&tele=1&vr=1&run=1`
`dev/telemetry-main.html?ti=0&corner=0&mode=speed|loss|pedals|heat|slip&pane=graphs|map|corners|grip&all=1&safe=1`
