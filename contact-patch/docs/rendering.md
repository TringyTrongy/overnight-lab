# Rendering

three.js r188, WebGL2, no image files: every texture is drawn on the GPU at start-up (`textures/bake.ts`).

## Using it
```ts
const { quality } = detectQuality();                    // GPU name, short benchmark, device memory
const r = new Renderer(canvas, quality);
r.resize(innerWidth, innerHeight, devicePixelRatio);
await r.loadTrack(track, env, (label, f) => {});        // last call wins, safe to call again while loading
await r.setCars(cars);                                  // before or after loadTrack
r.frame(frameInput);                                    // once per animation frame
r.setQuality(presetQuality('high'));                    // at once, nothing reloads
r.setRubberLine(line.lat, line.ds);                     // puts the dark groove on the solved racing line
r.cut();                                                // the next frame is unrelated: no blur or shadow carry-over
r.stats();                                              // draw calls, triangles (shadows included), ms, scale
r.openStudio();                                         // dark floor for the garage; use camera 'showroom'
r.onContext = lost => {};                               // GPU context lost / restored (it rebuilds itself)
r.unloadTrack(); r.dispose();
```
`frame()` depends on its input only. Cloud drift follows `f.time`; exposure is the one thing that carries over (0.9 s eye adaptation), and `cut` on load resets it.

## What a part gets (`RenderContext`)
| Field | Meaning |
|---|---|
| `sunDir`, `sunColor`, `sunIntensity` | The one shadow-casting light. The sun, or the moon after dusk. Zero while they change places. |
| `night` | 0 above about 5 degrees of sun, 1 below -7. |
| `uniforms` | `uTime uWetness uRain uNight uSunDir uSkyIrradiance uExposure`. Share the objects, do not copy them. |
| `envMap` | Blurred sky (PMREM); on ultra a live cube round the followed car. `scene.environment` always holds the sky. |

Rules for materials made elsewhere:
- **Units.** Noon sun is about 5, a white wall in it about 1.4, clear sky 0.1 to 0.5. Night is only about 40 times darker, not a million, and exposure goes from 0.9 to 3.6. So a lamp that should glow at night and just be visible by day has emissive 2 to 8.
- **Fog and shadows need nothing.** `patchShaders()` rewrites three's fog and light chunks before anything compiles, so every built-in material gets aerial perspective that matches the sky in each direction, and cascaded shadows. A `ShaderMaterial` with `fog: true` that merges `UniformsLib.fog` gets it too.
- **Do not add a `DirectionalLight` that casts a shadow.** The shadow-casting ones are the cascades of the sun.
- **Stand-ins that only cast** go on layer `SHADOW_ONLY` (`lighting.ts`). The renderer opens that layer while the shadow maps are drawn, so they cost no draw call in the picture, mirrors and reflections. A page with its own renderer must enable it on its camera (`dev/car-view.ts`).
- Draw order: opaque, sky (`renderOrder` 1000), then transparent. Skid marks 1, racing line 2, fences 5.

## Files
| File | Job |
|---|---|
| `renderer.ts` | Owns everything, the frame's order, mirrors, live reflections, timing, dynamic resolution |
| `atmosphere.ts` | Sky colours on the CPU: single scattering plus an estimate for the rest. Dome, fog, sun colour, image-based light and exposure all read it |
| `sky.ts` | Dome (clouds marched through a tiling noise, stars, moon) and the environment map |
| `lighting.ts` | Shader patches, sun and moon, cascades, exposure |
| `corridor.ts` | How far the road's mesh reaches, its height out there, where rubber lies and water stands |
| `road.ts` | Chunks of road, kerbs, runoff, pit lane and verge at three levels of detail |
| `terrain.ts` | Terrain clipped to the road mesh's edge, and the land out to 7 km |
| `barriers.ts` | Armco, concrete, tyre walls, fences, pit wall, braking boards |
| `materials.ts` | Asphalt, ground, barrier and chain-link shaders |
| `post/` | Film curve, bloom, ambient occlusion, motion blur, FXAA |
| `line.ts`, `studio.ts`, `fallback.ts`, `xr.ts`, `quality.ts` | As named |

## Decisions
- **The road is the physics.** Mesh vertices sit on `TrackModel.heightAt` exactly, out to the barriers. Paint, seams, puddles and rubber are drawn in the shader from track coordinates, so there are no overlapping layers and nothing to z-fight.
- **No crack to the terrain.** The road mesh eases into the terrain's height behind the barriers. The terrain is cut along that edge, runs 0.9 m under it at the same height, and uses the same material and normals.
- **Cascades by coverage.** A pixel uses the first shadow map that contains it, with a soft border. Far maps are redrawn every second or sixth frame. All snap to whole texels.
- **One half-size pass** makes the source for bloom, ambient occlusion, motion blur and wet reflections. Wet asphalt marches through the previous frame, so reflections cost no draw calls.
- **Dynamic resolution** uses GPU time where the browser reports it, else the frame interval. It never lowers resolution when the CPU is the bottleneck. An interval that stays the same all the way down is the screen's own (battery saver, 50 Hz): full resolution comes back. Frames marked `paced` (menus, pause) are left out.
- **Everything compiles while loading.** `warm()` draws one tiny frame with everything in view, by day and with the lamps on, shadow maps both times (three makes other shadow programs for another number of lamps). Cars that join later warm up without the circuit. `node dev/render-load.mjs <race> --links` drives through rain, dusk, night and a crash and lists programs linked after loading.
- **Ambient shade fades with the full-size depth** (35 to 80 m), so the half-size shade of a leaf does not leave black dots on the sky behind it.
- **Nothing smaller than a pixel may bend a reflection.** Rain rings on the road and drops on paint fade out by their size on screen; otherwise single pixels turn black or white.
- **Television shows no racing line**, and the followed car's headlights are no stronger there than the others'.
- **Potato and VR** skip post: the same film curve is compiled into the materials.

## VR
`await r.xr.enter()` from a click; `r.xr.onFrame = (dt) => r.frame(...)` replaces the page's own loop until `r.xr.onEnd`. Set `r.xr.size` to the canvas size so the flat picture comes back right. Seated `local` space: the first pose becomes the seat (`recentreView()` to repeat it). The view follows the car's heading at once, while only a quarter of its roll and pitch comes through (`options.level`). `showPanel(canvas)` floats an interface in front of the driver.
`dev/render-xr.html` runs all this against the iwer emulator.

## Looking at it
`dev/render-scene.html?track=saltmarrow&cam=chase&s=150&t=18&wet=0.8&q=high&cars=8`. In the page, `show('query')` draws another view without reloading and `preset('ultra')` switches quality.

## Measured cost
Whole frame, shadows and post included, 12 GT cars rolling 60 m behind the start of a race in a pack, followed car last. Averages over eight frames (highest single frame in brackets: far shadow maps and the mirror are not drawn every frame). `node dev/render-perf.mjs '{"track":"varnholt","preset":"medium","cam":"chase","s":60}'`; draw calls and triangles do not depend on the window's size. Budget for medium: 350 calls, 900k triangles.

| Preset | Varnholt (forest), chase | Varnholt, cockpit with mirror | Panimalai (tea hills), chase | of which shadows | Render targets at 1080p |
|---|---|---|---|---|---|
| potato | 169 (170) / 267k | | | none | 0 |
| low | 196 (196) / 411k | | | 22 / 121k | 27 MB |
| medium | 243 (259) / 667k (778k) | 274 (318) / 795k (979k) | 224 (238) / 673k (764k) | 31 / 220k | 69 MB |
| high | 275 (292) / 934k (1050k) | 304 (346) / 1039k (1242k) | 256 (286) / 905k (1032k) | 33 / 297k | 176 MB |
| ultra | 359 (463) / 1163k (1279k) | | | 33 / 272k | 277 MB |

A near car is about 15 draws and 61,000 to 84,000 triangles, a middle one 5 and 15,000, a far one 2 and 3,000, plus one draw in each shadow map that reaches it. Uploads are 2 KB a frame on potato, 12 on medium, 23 on high (particles, wheels, trees that change their level). Nothing is read back.

| | potato | low | medium | high | ultra |
|---|---|---|---|---|---|
| Full-screen passes after the scene | 0 | 2 (curve, FXAA) | 2 + 1 half-size + 9 small (bloom) | 1 + 3 half-size + 9 small | as high |
| Texture reads per road pixel, dry | 5 | 5 + 5 shadow | 6 + 5 to 10 | 6 + 5 to 10 | 6 + 5 to 10 |
| more on a wet road (reflections) | 0 | 0 | up to 22 | up to 27 | up to 35 |
| Texture reads per pixel of open ground | 6 | 6 + 5 | 8 + 5 to 10 | 8 + 5 to 10 | 8 + 5 to 10 |

Every lit pixel adds two reads of the environment map. Beyond 60 m the ground adds two reads for gullies.

### Loading
Processor time of the page's thread, which leaves out waiting for the graphics card and other work on the machine: 4.5 s for a race of twelve GT cars at Saltmarrow on medium, with the CPU profiler running (`node dev/render-load.mjs`). About a third of that is car models (one for the race, one for the menu), then the circuit's road, scenery and painted textures.
`node --import ./tools/drive-ts.mjs dev/render-bench.mjs` measures the parts in plain Node: circuit 0.08 s, road and terrain 0.35 to 0.5, television cameras 0.15, scenery plan 0.2 to 0.35, one car model at all levels 0.5 to 0.7. A model is built once however many cars use it.

## Known limits
- Headlight beams cast no shadows, so they reach through the car in front.
- Wet reflections only know what the last frame showed: things above the top of the screen fade to sky.
- Motion blur comes from the camera's movement. Nearby cars are kept sharp, wheels blur by themselves (car model).
- Terrain casts no shadows on itself.
- Dynamic resolution without a GPU timer (Safari, Firefox by default) can only see missed frames, so it climbs back slowly.
