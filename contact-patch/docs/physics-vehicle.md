# Vehicle dynamics

`src/physics/vehicle.ts` with `suspension`, `aero`, `drivetrain`, `brakes`, `assists`. One `step(dt, track, env)` at 500 Hz, all in body axes (X forward, Y up, Z right), no allocation, no randomness.

## Model
**Chassis.** Rigid body with six degrees of freedom. `state.pos` is the centre of gravity of the whole car, fuel included (burning fuel moves it by up to 2 cm). Along the body's up axis only the sprung mass moves; each wheel has its own equation there: `m_w x'' = N - S - J + m_w (g_up - a_body)`. In the other two directions wheels and body move as one mass. Moments use the principal inertias less the wheels' vertical share, plus `w x (I w + H_wheels)`: the spinning wheels' angular momentum is in it, and so is their spin-up reaction.

**Wheels on the ground.** Four `track.sample` calls per step. The contact point lies down the wheel plane from the hub, forward is `normal x axle`, right is `forward x normal`, so banking, slopes, camber and kerbs need no special case. Load = tyre spring and damper on the deflection. Asphalt grip gets `1 + 0.05 (rubber - 0.6)`; soft ground adds a ploughing force along the direction of travel.

**Suspension.** Spring that cannot pull, digressive damper (knee at 0.14 m/s, 42 % of the rate above it), anti-roll bar, progressive bump stop, droop stop. Side force times roll-centre height / half track, and longitudinal force times the anti-dive or anti-squat share of `h / L`, go through the links as a vertical force `J`, not through the springs. Camber changes with travel, and with steering through 6.5 degrees of caster. `travel` 0 is the stance at the setup's starting fuel.

**Steering torque.** Sum over the front wheels of aligning moment + lateral force x caster trail + scrub radius x drive or brake force + a little weight return, scaled per car so that 0.9 of peak grip at 180 km/h gives 8 N m, low-passed at 6 ms. It fades past the limit because the pneumatic trail does. Positive pushes the wheel to the right. Turning the wheels on the spot twists the contact patches: a friction torque of up to 0.03 m x grip x load per wheel, which rolling 7 cm lets go. It acts on the steering torque only.

**Air.** Drag, side force, downforce per axle. Downforce grows as the floor nears the road (`1 + x / (1 + 0.6 x)`, x = gain x height lost) and collapses below about 40 % of the reference height. Yaw takes `yawLoss` of it at 20 degrees; running backwards leaves 15 %. The world sets `draftDrag`, `draftFront`, `draftRear`.

**Drivetrain.** Engine and four wheels are the only rotating bodies. Clutch, diff locks (axle and centre) and brakes are friction constraints solved together with projected Gauss-Seidel (5 sweeps), each clamped to its torque; the tyre's `dFxdOmega` makes wheel spin implicit. So locking, slipping and sticking never chatter. Diff lock torque = (preload + ramp x axle torque) / 2 per side. Shifts open the clutch for half the shift time, swap, then close it while a rev match runs. The automatic clutch closes with rising revs and lets go near idle. Sequential boxes refuse a downshift past 103 % of the limiter; an H gate refuses a gear without the clutch unless the revs match. Dragging the engine past 106 % damages it.
Turbo: the torque curve is the settled value, half of the boosted part arrives with a lag. Electric cars: `fuel` is kWh, weight stays constant, lifting off regenerates.

**Aids.** ABS and traction control work with torque: they allow what the tyre can take after cornering (`mu N R`), a bit more below the target slip, less above it, through an actuator lag. `factory` runs deeper into the slide and ABS pulses at 11 Hz; `on` holds the peak. They act on brake pressure per wheel and engine torque only. Stability control brakes single wheels against a yaw reference and cuts the engine. It steps in sooner when the car turns against the steering.

**Damage.** `aero`, `front`, `rear` cost downforce and add drag, `engine` costs power, `suspension` bends toe on the side that was hit.

**Starting again.** `reset()` then `place()` gives the same car as a new `Vehicle`, to the last bit. Zero `controls` yourself.

## Measured (default setup, flat pad, warm tyres, 24 degC, ABS and TC on)
`node --import ./tools/drive-ts.mjs tools/drive-table.mjs`

| Car | Class, drive | 0-100 s | 0-200 s | Top km/h (gear) | 100-0 m | 200-0 m | g, 50 m | g, 150 m | Understeer deg/g |
|---|---|---|---|---|---|---|---|---|---|
| Tamarin Kite R16 | club, FWD | 6.93 | 26.75 | 234 (6) | 37.6 | 144.1 | 0.98 | 0.96 | 1.61 |
| Wrenfield Wisp 20 | club, RWD | 6.32 | 26.16 | 229 (6) | 37.7 | 143.1 | 0.97 | 0.97 | 1.36 |
| Dunmore Stallard 428 | club, RWD | 6.72 | 19.70 | 242 (4) | 43.9 | 168.3 | 0.83 | 0.83 | 2.00 |
| Corvane Sabrine S | sport, RWD | 4.71 | 13.61 | 294 (7) | 34.0 | 129.2 | 1.09 | 1.09 | 0.75 |
| Lumen Arc Quad | sport, AWD | 3.33 | 9.97 | 260 (1) | 33.5 | 131.1 | 1.06 | 1.10 | 0.50 |
| Vespera Tramontane | sport, RWD | 3.41 | 8.27 | 337 (7) | 30.2 | 112.0 | 1.23 | 1.19 | 0.30 |
| Linnet FJ4 | formula, RWD | 3.22 | 12.16 | 236 (6) | 24.6 | 78.3 | 1.66 | 1.97 | 0.33 |
| Brannock Bulwark GT | gt, RWD | 3.16 | 9.10 | 285 (6) | 25.4 | 86.2 | 1.52 | 1.87 | 0.32 |
| Vespera Tramontane GT | gt, RWD | 2.92 | 8.80 | 284 (6) | 25.3 | 85.2 | 1.43 | 1.87 | 0.30 |
| Meridian Nightjar P1 | proto, RWD | 2.75 | 6.18 | 315 (7) | 21.5 | 65.6 | 2.03 | 3.57 | 0.15 |
| Oriole OR-12 | formula, RWD | 2.37 | 4.32 | 342 (8) | 18.9 | 52.0 | 2.70 | 4.77 | 0.12 |

US gradient: front minus rear slip angle between 0.3 and 0.6 g. Every car understeers a little below the limit. From steady cornering: lifting off tightens the line by 4 to 28 %, full power widens it in the front-drive and four-wheel-drive cars and spins the rear-drive ones without traction control, trail braking rotates all of them.

Setup changes checked by test on the Bulwark GT and by hand on three more: stiffer front bar or spring, less front wing, more rear wing and rear toe-in all add understeer; stiffer rear bar or spring does the opposite.

Cost: 5 to 13 us of CPU per step per car in Node, mean 7 to 10, always measured while other work kept all cores busy (`tools/drive-speed.mjs`); an idle machine has not been measured. A whole world step with 12 cars, bundled: 42 to 70 us (`tools/feel-speed.mjs`). Four ground queries are 1.3 to 2.2 us of it. No objects are made per step, but V8 boxes numbers handed between functions, some 30 kB per step for 12 cars.

## Known limits
- No drivetrain or steering-column twist, no bump steer, no tyre enveloping: the wheel follows the ground under its centre, so sharp kerbs are slightly harsher than they should be (measured in `feel.md`).
- Links are three numbers (roll centre, anti share, camber gain) that do not move with travel.
- The body touches the ground at eight points against the plane under the nearest wheel: good for bottoming and rollovers, rough on broken terrain.
- The two turbo GT and road cars share one simple lag model, no wastegate or anti-lag.
- A constant-radius run near the limit depends on the test driver: treat the lateral g figures as +-0.05.
