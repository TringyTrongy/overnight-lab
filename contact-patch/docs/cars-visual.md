# Car models

`src/render/cars` turns any `CarSpec` into a finished car: body, glass, lamps, wheels, cabin, driver, livery and three levels of detail. No model files, everything is computed.

```ts
prepareCars(specs, progress?)          // builds the shapes ahead of time, pausing between them
createCar(visual, ctx): CarInstance    // CarModel plus: anchors.headlights, anchors.taillights, lod, forceLod, setDelta(seconds | null)
geometryFor(spec, lod), carStats(spec, lod)
```

## How a body is made
1. A style (`styles/*.ts`) hands in character curves (plan, deck, nose, tail, roof, belt) scaled to the real length, width, height, axles and tyres of the spec. `closed.ts` joins them with smooth maxima and minima into one field `F(x, y, z)`, negative inside.
2. `skin.ts` finds the surface with rays from a box, refines it where it bends, lines it up with creases, then cuts it exactly along the outlines of glass, lamps, grilles and wheel arches. Only half a car is made, `emit` writes both.
3. Normals come from the field, not from the triangles. `thin` removes points the shape does not need, but only while the shading at the removed point stays within 0.006 rad: flat panels show errors of a hundredth as jagged reflections.
4. Parts are bolted on: mirrors, spoilers, diffusers, exhausts, plates, wipers, cage, seats, driver.

`body.style` picks the style. `coupe` becomes `muscle` before 1985 and `mid` when less than 47% of the weight is on the front. `gt` follows the same rule. Lamp, grille and rim variants are drawn from the car's id.

## Things worth knowing
- **One trim material.** Everything that is not paint, glass or a wheel shares one shader. Colour, roughness, metalness, pattern (`Pat`) and lamp channel (`Em`) sit in the vertices, so a near car is about 22 draws.
- **Shut lines** are strips in the glass mesh, four times as wide as the gap. The shader works out the coverage, so they do not break into dashes.
- **Livery charts** (left, right, top, nose, tail) are blended with weights. Do not put the texture reads behind branches: the mip level goes wrong along the join and draws a dotted line.
- **Shadows** are one draw per car: body, trim and wheels of the middle level (far cars: far level) in one mesh of places only (`castFor`, objects called `shadow`, layer `SHADOW_ONLY`, empty draw range outside the shadow pass).
- **The cabin lining** (`TrimMaterial`, `interior`) sees the dark cabin, not the road below: light from the surroundings falls off toward the roof. Race cars are lined with bare carbon.
- **What is behind another car's glass** (steering wheel, arms, dials, mirror) is skipped beyond about 13 m. In mirrors near cars show their middle level (`plain`).
- **The cabin blend** of `closedField` fades in from below. A hard start leaves a step along the flank.
- **Eye and view.** `CockpitSpec.eye` is the helmet, `view` is the camera, 5 cm ahead and 2 cm up. `anchors.eye` is `view`.
- **Wipers** are worked out at 11 angles and blended. `uWipe*` tell the glass where a blade last passed, so drops come back slowly behind it. About one stroke a second in heavy rain, with pauses in light rain.
- **Dash.** Gear, speed, shift lights, lap time, gap to the car's best lap, pedals and a patch per tyre that lights up as it slides. The lap clock reads snapshots only (`LapClock`), so replays have it too. `setDelta` replaces its gap with the game's.
- **Brake discs** glow from brake use, wheel speed and bias. **Dirt** gathers off the road and rain washes it off. **Damage** crumples ends and corners in the vertex shader and shows bare metal; the glass cracks from 55%.

## Budgets (checked in `tests/carmodel.test.ts`)
| Level | Triangles | Draws |
|---|---|---|
| near | 61,000 to 84,000 | 21 or 22 |
| middle | 11,000 to 17,000 | 5 |
| far | 2,800 to 4,300 | 2 |

Levels switch by apparent size: near up to 30 m, middle up to 130 m at `carDetail` 2 (16 and 80 at 1, never near and 45 at 0). A ghost never uses the near level.

## Tools
- `node dev/car-raster.mjs 1000x560 "car=kite&view=rear34" out.png ...` draws shapes and cockpits in plain Node in about three seconds, no browser. In cockpit views the orange line on the ground is 6 m ahead of the nose. No liveries, no shadows.
- `node dev/car-shot.mjs 1600x900 "car=<id>&view=front34&night=1&rain=0.8&damage=0.6&steer=0.4" out.jpg ...` uses the real shaders (`dev/car-view.html`, also interactive).
- `node dev/car-studio-shots.mjs 1600x900 "car=<id>&yaw=0.6" out.jpg ...` uses the renderer's studio.
- `node dev/car-bench.mjs [id]` prints build times and triangles per part.
