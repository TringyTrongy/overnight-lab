# The race world

`RaceWorld.step()` is one `PHYS_DT`: slipstream (every 5th step) and weather (every 20th) → every vehicle → contacts → track limits (every 10th).
Files: `world.ts` (the loop, cars coming and going), `collision.ts`, `damage.ts`, `draft.ts`, `weather.ts`.

## Using it
```ts
const world = new RaceWorld(track, env, { weather: config.weather, timeScale: config.timeScale, seed: config.seed });
const i = world.add(vehicle);              // the index stays valid for good
world.step();
for (const e of world.events) …; world.events.length = 0;   // the reader empties it; it keeps the newest 512
```
- `teleport(i, s, lat, speed)`, `resetToTrack(i, ghostSeconds = 3)` (nearest free place at or behind the car), `remove(i)` / `restore(i)` (a removed car is frozen and cannot be hit), `active[i]`.
- `setGhost(i, on)`, `ghostFor(i, seconds)`, `isGhost(i)`. A ghost passes through cars and gives and gets no tow, but hits barriers. It turns solid only once it overlaps nobody.
- `offTrack[i]` (no tyre on or inside the white line, pit lane excepted), `rolledFor[i]` (seconds on its side or roof).
- `weather.forecast(aheadSeconds, out)`, `weather.film` (mm of water).
- `env` is changed in place. Do not swap it for another object: the weather keeps the one it was given.
- `pitWallAt(track, s)`: signed `lat` of the pit wall or null. `pitWallSpan(track)`, `PIT_WALL_HALF`, `PIT_WALL_HEIGHT`, `PIT_POST_RADIUS` complete the shape. Tyre-wrapped posts stand at both ends.

The world reads `state.s` and `state.lat` from each vehicle, so a vehicle must keep them current. It writes `state.vel`, `angVel`, `pos`, `damage`, `draft`, `gLong`, `gLat` and `draftDrag / draftFront / draftRear`.

## Events
| Event | When | Values |
|---|---|---|
| `hit` | first touch faster than 0.35 m/s, once per contact (0.15 s apart to count again) | `impulse` N s (total to be absorbed), normal from the obstacle to `car`, `wall` for barriers. A car pair gives one event: `other` is the second car |
| `scrape` | sliding contact, at most 20 a second per car | `strength` 0..1, square root of friction power over 250 kW |
| `bottom` | floor or roof on the ground, at most 16 a second | from impact speed and rubbing power |
| `offtrack` | on leaving and on rejoining | |

## Contacts
**Shapes.** A car is an upright box with 0.28 m round corners: the outline of its real box as it lies in the world, so a car on its side gets the right shape. The round corners matter most in wheel-to-wheel racing, because the normal turns smoothly when a corner clips a corner instead of flipping between "beside" and "in front".

**Barriers** are tested in track coordinates with the slope of the wall and the stretch of the inside or outside of a bend. The far side counts as solid however deep a car gets, so there is nothing to tunnel through. The pit wall is thin, so each car remembers which side it is on for as long as it is beside the wall.

| Wall | Friction | Restitution (slow → fast) | Gives | Counts for damage |
|---|---|---|---|---|
| armco | 0.28 | 0.22 → 0.06 | 0.25 m | 85 % |
| tyres | 0.60 | 0.12 → 0.03 | 0.80 m | 50 % |
| concrete | 0.42 | 0.30 → 0.08 | rigid | 100 % |
| fence | 0.50 | 0.15 → 0.04 | 0.40 m | 75 % |

A wall that gives pushes with a limited force (26 kN + k × depth per contact point) until its depth is used up, then acts rigid. It does not spring back: a stopped car is eased out at up to 0.8 m/s. Draw tyre stacks with the face at the wall line and at least 0.8 m deep.

**Solver.** Touching cars form islands. Each island gets up to 10 rounds of sequential impulses with accumulated clamping. Kinetic energy before and after is compared: if a solution gained any, it is solved again without bounce, and if that still gains, all its impulses are scaled to the energy minimum. Momentum is untouched by either. Overlap is taken out by moving bodies, never by adding speed. Contact points lie near CG height, so barriers hardly roll a car.

**Ground.** The vehicle handles its own floor and roof (`Vehicle.floor`). The world turns that into `bottom` events and landing damage.

## Damage
Severity follows delta-v: 0 below 1.2 m/s, about 0.12 at 5, 0.35 at 10, 0.9 at 20. A running sum with a 0.1 s memory makes one crash count once, whether it lasts one step or fifty. Place and direction split it over front, rear, sides, wings, suspension and engine (engine only once the front has gone). `repairDamage(d, amount, full?)` and `repairSeconds(d)` serve the pits. Engine damage is half repaired unless `full`.

## Slipstream
Wake speed deficit: 20 % of the leader's speed at the bumper, falling with distance as 1 / (1 + d / 26 m), a bell curve sideways that starts 1.05 m wide and grows 4.5 cm per metre, scaled by the root of the leader's drag area. Gaps are measured along the road, so the wake bends with it.

**Where it lies.** Behind the place where the leader drove, not beside where it is now. Each car leaves a trail of its position across the road every 4 m, 256 m long. A leader that swaps sides leaves its hole in the old place.

**Downforce comes back sooner than drag.** A car with downforce throws its wake upwards, over the follower's front wing and floor. Loss of downforce = loss of drag × 1 / (1 + d × (leader's cl × area) / 135 m²), front in full, rear 0.77 of it.

| Behind an OR-12, same speed | 2 m | 5 m | 10 m | 20 m | 40 m | 80 m |
|---|---|---|---|---|---|---|
| Drag lost | 38 % | 38 % | 33 % | 27 % | 19 % | 12 % |
| Downforce lost, front / rear | 35 / 27 % | 32 / 25 % | 24 / 19 % | 15 / 12 % | 8 / 6 % | 3 / 2 % |
| Downforce lost, whole car | 31 % | 28 % | 21 % | 13 % | 7 % | 3 % |
| The same before 25 December 2026 | 38 % | 38 % | 34 % | 27 % | 19 % | 12 % |

For comparison, from general knowledge and not looked up: figures quoted for top single-seaters before 2022 are about 45 % lost at 10 m and 35 % at 20 m. For ground-effect cars they are about 18 % and 4 % when new, and nearer 35 % and 20 % after some years of development. The old model sat between the two at 10 m and close to the old cars at 20 m, with a front loss of up to 1.6 times the rear. The new one is a ground-effect car in its middle years. One simplification: every car reacts alike, whether its downforce comes from wings or from the floor.

A car pushed along by a nose close behind loses up to 5 % drag. All of it is smoothed over 0.12 s. `state.draft` is the drag lost, 1 = 35 %.

## Weather
Water is a film in mm: rain (1 = 66 mm/h) fills it, it drains with film^1.5, evaporates with road temperature, wind and sun, and each passing car throws off 2 %. `wetness = 1 - exp(-film / 0.7)`. A downpour reaches 0.73 in one minute and 0.93 at balance; light rain (0.2) settles near 0.35. From 0.9 a warm road is dry in 7 minutes with 6 cars a minute passing, a cold one in 17.
Temperatures start at balance, so constant weather keeps them. Sun, cloud, water and the clock move them, and `timeScale` speeds that up. Rain, drying and `weather` keyframes run in session seconds whatever the time scale. Rubber builds in the dry and washes off in rain. Gusts are smooth seeded noise around the starting wind.

## Limits
- One wetness for the whole circuit: no drying line.
- No car-to-car vertical friction and no wheel-over-wheel climbing: open wheels do not launch each other.
- Barriers have no top. A flying car is stopped by an invisible wall above them.
- A car more than 8 m outside a barrier is treated as lost: only `resetToTrack` brings it back.
- Cost, bundled, 12 cars, CPU time on a busy 4-core machine: 2 to 4 µs in normal running, about 25 µs with all twelve in one scrum, about 30 µs with all twelve hitting a wall in the same step (`tests/world-bench.ts`).
