# Scenery

`createScenery(track, ctx): SceneryPart` in `src/render/scenery/index.ts`. A `ScenePart` plus `plan` (where everything stands), `seaLevel` (metres or null) and `stats()` (draw calls and triangles in the main view, load times).
Everything is made in code at load from `TrackDef.scenery.seed`. Same definition, same place, always.

## How it fits together
| File | Job |
|---|---|
| `field.ts` | Distance beyond the barriers, sight lines through corners, what is already occupied, `seaLevel(track)` |
| `plan.ts` | `planScenery(track): Plan`. Pure data, no DOM. `Planner.put()` and `plant()` are the only two gates: nothing gets in that breaks the rules |
| `themes.ts` | One function per theme that composes the place |
| `tea.ts` | Tea hedges as evenly spaced streamlines along the contour lines |
| `props.ts`, `builder.ts` | Shapes of all buildings and furniture, written into one compact vertex format |
| `textures.ts`, `brands.ts` | Painted layers (walls, roofs, facades, boards) in one array texture. Alpha is the night light mask |
| `plants.ts`, `veg.ts` | Plant shapes at two levels of detail, painted leaves, baked eight-sided pictures for the distance |
| `extras.ts` | Sea, spectators, flags, start lights, lamp glow, mist, birds, tea, grass |
| `materials.ts` | Shader patches on `MeshStandardMaterial`, so sun, shadows, fog and environment light come from the renderer |

## Rules that placement keeps
- Built things lie at least their margin (0.12 to 14 m) beyond the exact barrier line of the nearest piece of road, checked along the whole footprint.
- Plants stay 0.5 m or more beyond it. Anything tall also stays out of the sight mask: straight lines from the road to the road 40 to 140 m ahead.
- Only the start gantry and footbridges span the road. Both keep 6 m or more of free height; legs stand beyond the barriers.
- Short grass tufts are the one thing inside the barriers, on grass only: never on road, kerb, runoff or pit lane.
- Buildings test their exact rectangles against each other. Houses stand on plinths that reach down to the lowest ground under them.

## Drawing
- **Built things** are merged by 280 m squares and share one material. Windows light up one by one at night: each facade layer is a 4 x 4 grid and the shader decides per cell from the building's seed. A lit window is a room: brighter under the ceiling, furniture along the sill, its own blind or curtain.
- **Trees**: near mesh, middle mesh, then a card with eight baked views (colour and normal), dithered from one to the next over 6 m (a longer band shows as a dot pattern on many trees at once). Near instances are refilled when the camera moves, inside a wedge as wide as the view plus a ring around the camera for shadows and mirrors. Cards sit in static buffers per 512 m square; their vertex shader hides trees that are drawn as meshes.
- **Night**: emissive masks and glow cards for every lamp, plus 2, 4 or 6 real point lights that hop to the lamps nearest the camera.
- `setQuality` works live: `scenery` scales density, detail distances, spectators, grass and lights; `drawDistance` cuts off far squares.

## Bench
`dev/scenery-view.html?track=<id or theme>&t=<hour>&s=<metres>&h=<height>&yaw=&pitch=&q=<preset>`; many pictures in one page load: `node dev/scenery-shots.mjs <track> <dir> name=query ...`.
Tests: `tests/scenery.test.ts` (`STATS=1` prints counts per circuit).
