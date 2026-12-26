# Effects and cameras

## Effects: `src/render/effects`
`createEffects(track, ctx, carCount, cars?, models?): EffectsPart`. A `ScenePart` with three extras:
- `setCars(visuals, models?)`: real wheel places, exhausts, paint. Without it every car is a typical GT.
- `clear()`: empties the air and the road. Time jumps (backwards, or more than 0.6 s forward) do it by themselves.
- `stats(now)`: living instances, buffer sizes and draw calls. Slow, for tests and overlays.

Update it after the camera. It reads `snaps`, `events`, `env`, `time`, `camera`, `focus`, plus `ctx.camera`, sun, `night`, `uniforms.uSkyIrradiance`, `uniforms.uExposure` and `quality.particles`.

| Draw call | What | Buffer at particles = 1 |
|---|---|---|
| `fx-puffs` | smoke, dust, spray mist, lit by sun, sky and car lamps | 5000 |
| `fx-streaks` | sparks, thrown water, exhaust flames | 2600 |
| `fx-chunks` | stones, turf, broken bodywork | 700 |
| `fx-skids` | rubber marks and ruts | 9000 pieces |
| `fx-rain`, `fx-splashes`, `fx-lens` | only in rain | 9000, 3500, 70 |

At most seven draw calls, none for a kind with nothing alive.

How it works:
- **Particles are written once.** Each is one slot in a ring buffer (`ring.ts`): start, velocity, life, look. The vertex shader works out where it is now from `time`, so slow motion and pause need nothing, and only new slots are uploaded.
- **Budget.** Every rate is scaled by what the last frame asked for against the size of the ring, and falls with distance on screen. Emission is spread along the path between frames, so 30 and 144 fps look alike.
- **Soft ground.** A puff knows the ground height under it and fades there. No depth texture is needed.
- **Marks** share their end points and take their height from `TrackModel`. The shader moves only their depth toward the eye, so they win over the road at any distance. They fade over 260 s, and the oldest 14 % fade before being overwritten.
- **Rain** has no per-drop CPU work. Splashes find the road through two small textures of centreline samples.
- **Colours are linear and in the scene's light units.** Output goes through three's fog, tone mapping and encoding, then is premultiplied, so it works both into an HDR target and straight to the canvas.

## Cameras: `src/render/cameras.ts`, `src/render/camera`
`new CameraRig(track)`, `update(f, ctx, cars)` sets position, direction, field of view and near plane of `ctx.camera`.
- `settings`: `fov`, `cockpitFov` (degrees, vertical), `headMotion`, `shake`, `lookToApex`, `director: 'focus' | 'battles'`. The first five match `DisplaySettings`. Use `battles` in replays: the director then picks the closest fight.
- `setCars(visuals)`: exact sizes. Without it they are read from the model's anchors.
- `prepare()`: places the TV cameras now (about half a second) instead of on the first TV frame. Call it while loading.
- `cut`, `interior`, `subject` (car on screen in TV mode): read after `update`.
- `fly {x, y, z, fast}`: movement for the free camera, written by the app each frame.
- `f.look.zoom` is a factor: 1 is neutral, 2 is twice as near. 0 counts as 1.

Rules: a camera is always this frame's car position plus a smooth offset, so the car stands still in the picture at any speed. Springs use exact solutions and session time, so the frame rate does not matter.

TV: `generateTvCameras(track)` is a pure function. It places cameras outside corners, at exits and along straights, behind the barriers, checks each sight line against the ground and what `barriers.ts` draws, and fills gaps with towers. **Scenery can call it to keep trees and boards out of the way**; the generator itself knows only pits and grandstands. `Director` cuts when a car leaves a camera's view or has clearly passed it, holds a shot at least 3.2 s unless the picture is lost, and adds a helicopter or onboard shot now and then.

## Look at it
- `dev/effects-lab.html?act=lockup&corner=0&cam=tv&strip=6`: box cars, quick to draw. Parameters are listed at the top of `effects-lab.ts`.
- `node dev/effects-shots.mjs 960x540 "ti=1&cars=4" name="cam=tv&t=5&strip=4"`: the real renderer, one page load for many pictures, into `shots/effects/`.
