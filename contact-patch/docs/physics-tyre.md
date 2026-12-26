# Tyre model

Code: `src/physics/tyre.ts` (model), `tyre-compounds.ts` (compounds, water, loose ground), `tyre-math.ts` (polynomial atan/sin, so results are the same in every browser), `src/cars/tyres.ts` (presets). Curves: open `dev/tyre.html`. The forms are the well-known Magic Formula (Pacejka), brush-model reasoning and the NASA hydroplaning rule, written from general knowledge. Coefficients are typical values rounded to taste, not a fit of any one tyre.

## Conventions
- `fx` forward, `fy` to the right, `vy` > 0 = patch slides right, which gives `fy` < 0. `omega * radius > vx` gives `fx` > 0. Use `spec.radius` as the torque arm too, otherwise energy does not add up.
- `mz` is about UP, so positive turns the wheel LEFT. Steering torque that is positive to the right is `-mz` (plus caster: `fy` times mechanical trail, same sign rule).
- `camber` is in car axes: positive leans right for every wheel. `WheelState.camber` (negative = top toward the car) must be turned into it: `camber = side * wheelState.camber`.
- `In` temperatures are on the side nearest the car centre, on both sides.

## Forces
With `q = load / fz0`, `dfz = q - 1`:
- Peak grip `mu = (pD1 + pD2 dfz) * surface * condition * water`. `condition` = compound, temperature, pressure, wear, graining.
- Stiffness per newton: `Kx = pKx1 + pKx2 dfz`, `Ky = pKy1 sin(2 atan(q / pKy2)) / q * (1 - pKy3 camber^2)`.
- The curve `sin(C atan(x - E(x - atan x)))` peaks at a fixed `x = X(C, E)`, found once in the constructor. So the slip at peak is `X C mu / K`, for each axis.
- **Combined slip (similarity).** `n = |(slipRatio / peak, tan(slipAngle) / peak)|`. Each axis takes its own pure curve at `n`, times the direction. Hence `(fx/Dx)^2 + (fy/Dy)^2 <= 1` always, every force component opposes its slip, and `slip` = 1 is the limit. Far past the peak the direction turns into the true sliding direction.
- **Camber** acts as a slip-angle offset worth `pVy * camber * load` of side force, and as `1 - pDy3 (camber^2 - 2 * 0.055 * lean into the corner)` on peak side grip: best at about 3 degrees of lean into the corner.
- **Aligning moment** `mz = trail(n) * fy`, `trail = spec.trail sqrt(q) / (1 + 2.1 n^2 + 5.2 n^4)`. It peaks at about 0.35 of peak slip, has lost 70 to 80 % at the limit and is nothing beyond: that is the wheel going light.
- **Loose ground** uses C = 1.12 with peak slip 1.9 times later than on tarmac.

## Transients and standstill
The state is the carcass deflection `u` in metres: `du/dt = slip velocity - |vx| u / sigma`, slip = `u / sigma`, solved implicitly.
- At speed this is the normal relaxation length. At `vx = 0` it is a plain spring of stiffness `K / sigma`, so a parked car hangs on its tyres without creeping. No division by speed anywhere.
- `n` is capped at `1 + slide speed`. A slide at walking pace stays at peak grip and stores only a few centimetres, so nothing springs back when the car stops.
- Carcass damping (`TAU_X`, `TAU_Y`) works below about 10 m/s, inside the slip, so it can never push the force past the peak.

**How the vehicle should turn its wheels** each `dt`:
1. `tyre.step(input with current omega, out, dt)`
2. `omega = stepWheelSpin(omega, driveTorque, brakeTorque + out.rollingResistance, inertia, spec.radius, out, dt)`

`stepWheelSpin` divides by `inertia + dt * radius * out.dFxdOmega` (implicit in the tyre) and treats brakes as friction that can stop and hold a wheel but not turn it. Never apply brake torque as `-sign(omega) * T`: it chatters. If a drivetrain solver sets omega itself, use the same enlarged inertia. `inertia` should include whatever is geared to the wheel.

`rollingResistance` is the tyre's own loss (0.0105 of load, rising with speed). `GroundSample.drag` also counts about 0.012 for tarmac, so add only `max(0, drag - 0.012) * load` for soft ground.

Call `settle()` after teleporting a car.

## Heat, pressure, wear
- Three tread zones (3 mm deep) and one carcass. Contact shares move with camber, side force (outer shoulder) and pressure (middle).
- In: half the sliding power, spread by share squared, plus flexing. Out: air by speed, road by load and speed, both several times stronger in water. Zones and carcass exchange heat.
- Grip against temperature: 1 at the optimum, 0.97 at the edge of the window, 0.8 for a slick at 25 °C. Uses 65 % tread, 35 % carcass.
- Pressure follows the gas law from the cold fill at 20 °C. `reset(temp, cold)` shows the hot value at once. `coldPressureFor(spec)` gives the fill that lands on the best hot pressure.
- Wear counts sliding energy as metres slid at nominal force: `WEAR_DISTANCE` = 2800 m finishes a medium. Overheating raises it up to 2.5 times. Grip loses 5 % over the life and another 20 % in the last fifth.
- `grain` (0..1, at most 4.5 % grip) grows when a cold tyre is pushed and cleans up when warm.

- On a circuit (`feel.md`): 14 to 24 laps of 4 km to 78 % wear, on average within 0.9 of a window of the optimum. From 30 °C road tyres need 0.4 to 1.7 laps to reach their window, race tyres three or more.

## Water
Slicks fall quickly when damp (`lo + (1 - lo)(1 - w)^2`), wets rise to about 0.4 wetness and then fall slowly. They cross near 0.2. Above 0.45 there is standing water: contact is lost with `(v / V)^4`, `V = 1.76 sqrt(pressure kPa) * tread * (load / fz0)^0.25` m/s.

## Knobs
| Want | Turn |
|---|---|
| More or less grip | `pDx1`, `pDy1` |
| Heavier cars punished more | `pDy2`, `pDx2` more negative |
| Sharper or lazier turn-in | `pKy1`, `relaxLat` |
| Snappier past the limit | `pCy`, `pCx` higher |
| More warning in the wheel | bigger `trail`, or the 2.1 and 5.2 in `mz` |
| Runs too hot or cold | `heatGain` on the spec |
| Longer or shorter life | `wearRate` on the spec, `WEAR_DISTANCE` for all |
| Compound balance, rain crossover | `COMPOUNDS` |

## Known limits
No turn-slip: the vehicle adds the steering weight of a parked car itself. No flat spots, no per-zone wear, no brake heat into the rim. Temperature and wear come from one lumped patch, so they are plausible rather than predictive.
