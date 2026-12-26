# How the cars feel to drive

A simulator can be right in every equation and still be impossible to drive with arrow keys. So simulated people drive it: a keyboard, a pad and a wheel player, through the real `InputManager`, with made-up browser events at 60 frames a second. No real person has tested any of this.

## The people (`tests/feel-humans.ts`)
| | Beginner | Expert |
|---|---|---|
| Plans to use | 74 % of the grip | 80 % |
| Eye to brain, brain to hand | 0.13 + 0.075 s | 0.11 + 0.05 s |
| Steers by | mostly aiming at the road ahead | the bend, known by heart, plus calm corrections |
| Wanders off the line by | 0.5 m | 0.15 m |
| Notices a slide | 15 % past best grip, after 0.12 s | just before it, after 0.03 s |

They guess where the car will be when their hands have moved, with a two-axle idea of the car. Feet share the grip with the cornering. Keyboard fingers press, release or dab, cannot flutter faster than 55 ms, and leave small errors alone. They have no fear, no learning from lap to lap, and they come back on to the road at racing speed, which causes many of the second accidents below.

Aids: `full` = ABS, traction and stability control on, steering help 0.4. `some` = what the car was built with. `off` = nothing.

## Results
Standing start and two laps (one on Thistledown Proving Ground, Arvenna and Saltmarrow Head each, 11 cars, 33 runs a column). Lap time is against the solver's ideal lap.

Totals:

| Player, aids | Spins | Off the road | Time off | Hits | Resets | Lap / ideal |
|---|---|---|---|---|---|---|
| Beginner, keyboard, full | 0 | 68 | 93 s | 8 | 1 | 1.19 |
| Beginner, pad, full | 0 | 95 | 120 s | 8 | 0 | 1.19 |
| Beginner, wheel, full | 0 | 92 | 168 s | 12 | 0 | 1.19 |
| Expert, keyboard, full | 0 | 64 | 173 s | 13 | 2 | 1.16 |
| Expert, wheel, full | 0 | 73 | 107 s | 9 | 0 | 1.15 |
| Expert, pad, some | 32 | 57 | 146 s | 34 | 28 | 1.15 |
| Expert, wheel, some | 12 | 51 | 157 s | 22 | 11 | 1.14 |
| Expert, wheel, off | 11 | 51 | 225 s | 41 | 15 | 1.14 |

Per car: lap / spins / times off the road (seconds off), all three circuits together. A dash means no clean flying lap.

| Car | Beginner keyboard, full | Beginner pad, full | Beginner wheel, full | Expert keyboard, full | Expert wheel, full | Expert pad, some | Expert wheel, some | Expert wheel, off |
|---|---|---|---|---|---|---|---|---|
| Kite R16 | 1.15 / 0 / 2 (5) | 1.13 / 0 / 0 (0) | 1.13 / 0 / 0 (0) | 1.11 / 0 / 1 (2) | 1.10 / 0 / 0 (0) | 1.10 / 0 / 0 (0) | 1.10 / 0 / 0 (0) | 1.10 / 0 / 0 (0) |
| Wisp 20 | 1.14 / 0 / 3 (4) | 1.13 / 0 / 2 (2) | 1.13 / 0 / 3 (2) | 1.13 / 0 / 6 (24) | 1.11 / 0 / 2 (2) | 1.10 / 0 / 2 (12) | 1.13 / 0 / 6 (28) | 1.11 / 0 / 4 (15) |
| Stallard 428 | 1.19 / 0 / 1 (12) | 1.16 / 0 / 0 (0) | 1.16 / 0 / 0 (0) | 1.15 / 0 / 5 (20) | 1.12 / 0 / 0 (0) | 1.14 / 5 / 5 (14) | 1.13 / 5 / 6 (9) | 1.13 / 5 / 6 (9) |
| Sabrine S | 1.17 / 0 / 3 (13) | 1.19 / 0 / 2 (16) | 1.18 / 0 / 2 (16) | 1.11 / 0 / 3 (9) | 1.12 / 0 / 0 (0) | 1.11 / 4 / 7 (14) | 1.12 / 1 / 7 (21) | 1.11 / 4 / 10 (54) |
| Arc Quad | 1.14 / 0 / 5 (10) | 1.16 / 0 / 3 (5) | 1.15 / 0 / 4 (30) | 1.13 / 0 / 7 (19) | 1.14 / 0 / 6 (15) | - / 4 / 6 (15) | 1.17 / 0 / 6 (27) | 1.22 / 0 / 7 (46) |
| Tramontane | 1.21 / 0 / 11 (16) | 1.19 / 0 / 12 (41) | 1.23 / 0 / 12 (68) | 1.19 / 0 / 10 (34) | 1.16 / 0 / 15 (23) | 1.14 / 4 / 9 (26) | 1.15 / 2 / 11 (49) | 1.12 / 2 / 12 (69) |
| Linnet FJ4 | 1.17 / 0 / 4 (4) | 1.18 / 0 / 7 (5) | 1.18 / 0 / 5 (3) | 1.14 / 0 / 4 (13) | 1.13 / 0 / 1 (1) | 1.12 / 1 / 0 (0) | 1.12 / 0 / 0 (0) | 1.12 / 0 / 0 (0) |
| Bulwark GT | 1.17 / 0 / 0 (0) | 1.20 / 0 / 9 (6) | 1.20 / 0 / 10 (5) | 1.14 / 0 / 4 (6) | 1.16 / 0 / 9 (12) | 1.14 / 3 / 6 (11) | 1.12 / 2 / 5 (14) | 1.12 / 0 / 2 (2) |
| Tramontane GT | 1.19 / 0 / 6 (7) | 1.22 / 0 / 21 (20) | 1.22 / 0 / 21 (19) | 1.16 / 0 / 15 (31) | 1.20 / 0 / 25 (45) | 1.13 / 7 / 11 (29) | 1.14 / 2 / 6 (8) | 1.14 / 0 / 6 (27) |
| Nightjar P1 | 1.25 / 0 / 13 (8) | 1.23 / 0 / 13 (5) | 1.23 / 0 / 12 (6) | 1.19 / 0 / 4 (6) | 1.20 / 0 / 9 (8) | 1.16 / 0 / 0 (0) | 1.16 / 0 / 0 (0) | 1.16 / 0 / 0 (0) |
| OR-12 | 1.31 / 0 / 20 (14) | 1.32 / 0 / 26 (19) | 1.32 / 0 / 23 (17) | 1.27 / 0 / 5 (9) | 1.23 / 0 / 6 (2) | 1.33 / 4 / 11 (24) | 1.21 / 0 / 4 (2) | 1.21 / 0 / 4 (2) |

**The computer driver as a second opinion.** `AiDriver` with skill 0.95 and no ABS, traction or stability control drove the six club and sport cars for two laps on the same three circuits: no spins, 4 times off the road (Arc Quad 2, Tramontane 2), flying laps up to 6 % slower than the ideal (11 % for the Tramontane at Saltmarrow, where it left the road). With factory aids and skill 1 it lapped all 11 cars there without a spin, once off the road. So the cars can be driven at the limit without aids. The simulated expert falls short of that: once a slide is more than about 12 degrees, their hands arrive too late and they swing it the other way.

## Full aids since 25 December 2026
The tables above are from before this change. Columns without stability control and steering help are not touched by it.

What pushed people off the road with full aids was rarely too much speed. On the way out of a corner two wheels touched the kerb or the grass, dragged the nose outwards against the steering, and nothing reacted, because the tyres still had grip in hand. In the fast cars the steering help was also too gentle to matter near the edge.
- **Stability control** now brakes the other side and closes the throttle a little as soon as the car turns against the wheel above 43 km/h, slide or no slide (`assists.ts`).
- **Steering help** looks half a second ahead: the sooner the car would be over the edge, the more it leans in, up to three times as hard in cars that corner at 3 g and more (`steer-help.ts`). It still only adds, and still lets go when the player insists.

No car, tyre or setup was changed, and nothing changes with these two aids off.

| Beginner, full aids, 3 circuits x 2 seeds | Off the road before | Now | Seconds off before | Now | Hits before | Now |
|---|---|---|---|---|---|---|
| Tramontane (18 runs) | 53 | 29 | 163 | 143 | 14 | 13 |
| Tramontane GT | 83 | 49 | 99 | 78 | 2 | 3 |
| Nightjar P1 | 74 | 20 | 59 | 14 | 4 | 3 |
| OR-12 | 145 | 63 | 112 | 33 | 7 | 1 |
| Runs without spin, hit, off or reset | 0 of 72 | 16 of 72 | | | | |

All 11 cars, one seed, 33 runs each:

| Player, full aids | Spins | Off the road (before) | Time off (before) | Hits (before) | Lap / ideal |
|---|---|---|---|---|---|
| Beginner, keyboard | 0 | 38 (68) | 90 s (93) | 8 (8) | 1.19 |
| Beginner, pad | 1 | 37 (95) | 50 s (120) | 3 (8) | 1.18 |
| Beginner, wheel | 0 | 31 (92) | 73 s (168) | 6 (12) | 1.18 |
| Expert, keyboard | 1 | 63 (64) | 182 s (173) | 21 (13) | 1.16 |
| Expert, wheel | 1 | 62 (73) | 131 s (107) | 12 (9) | 1.16 |

The simulated experts gain nothing: they drive closer to the edge on purpose and fight the help.

**Who gets what.** Until a player has chosen, the settings are full aids (with normal tyre wear and fuel use). The first-run screen proposes full help for keyboard and gamepad, some help for a wheel. The gamepad got "some" before, where even the simulated expert spun 32 times.

## What was wrong and what changed
| Seen | Cause | Change |
|---|---|---|
| Experts spun everything but the Kite at Arvenna | The simulated person: thought the path turns as soon as the nose does, used full throttle in mid-corner, saw kinks in the line near the road edge, never lifted when running wide | Fixed in `tests/feel-humans.ts`. The cars were not touched for it |
| Keyboard beginners wove down the straights, five key changes a second | The person pressed a key for every small error | Fingers leave small errors alone |
| Two wheels on the grass on full throttle pulled the Tramontane round against its steering | One driven wheel had all the grip. Stability control waited until the rear tyres were nearly gone | It now steps in sooner when a car turns against the wheel. Only matters with stability control on, so computer drivers are unchanged |
| `reset()` then `place()` did not repeat a new car's run | Old tyre outputs, contact shares, a half-finished shift and brake heat stayed behind | All cleared. Identical to the last bit for all 11 cars |
| Turning the wheel of a parked car met nothing | No friction from twisting the contact patch | Added to the steering torque only: 2.8 to 5.3 N m parked, less than half of that at 5 km/h |

None of this changes lap times.

## Force feedback, through the real engine to a made-up USB wheel
Share of the device's full force, gain at its default 0.5, one expert drive of up to 60 s at Thistledown and a slowly tightened turn at 120 km/h.

| Car | Middle | 95 % | Most | Clipped | Peak in the turn (at slip) | At slip 1 | At slip 1.5 | Parked |
|---|---|---|---|---|---|---|---|---|
| Kite R16 | 0.20 | 0.27 | 0.30 | 0.0% | 0.26 (0.49) | 0.22 | 0.21 | 0.06 |
| Wisp 20 | 0.22 | 0.27 | 0.31 | 0.0% | 0.26 (0.54) | 0.22 | 0.19 | 0.07 |
| Stallard 428 | 0.22 | 0.28 | 0.80 | 0.0% | 0.67 (2.29) | 0.22 | 0.20 | 0.06 |
| Sabrine S | 0.20 | 0.27 | 0.29 | 0.0% | 0.26 (0.53) | 0.22 | 0.20 | 0.06 |
| Arc Quad | 0.20 | 0.27 | 0.31 | 0.0% | 0.26 (0.54) | 0.22 | 0.20 | 0.06 |
| Tramontane | 0.19 | 0.27 | 0.80 | 0.0% | 0.25 (0.52) | 0.21 | 0.19 | 0.06 |
| Linnet FJ4 | 0.14 | 0.21 | 0.25 | 0.0% | 0.21 (0.57) | 0.19 | 0.18 | 0.06 |
| Bulwark GT | 0.16 | 0.23 | 0.27 | 0.0% | 0.22 (0.56) | 0.20 | 0.18 | 0.05 |
| Tramontane GT | 0.17 | 0.23 | 0.34 | 0.0% | 0.22 (0.57) | 0.20 | 0.18 | 0.05 |
| Nightjar P1 | 0.14 | 0.24 | 0.31 | 0.0% | 0.20 (0.60) | 0.19 | 0.18 | 0.05 |
| OR-12 | 0.14 | 0.22 | 0.34 | 0.0% | 0.19 (0.60) | 0.18 | 0.17 | 0.04 |

- The force peaks at about half the slip where grip peaks, then falls by 10 to 27 % at 1.5 times that slip. The two fastest cars drop least, because the caster share of the torque stays.
- The 0.80 and the Stallard's 0.67 are the soft lock at the end of the wheel's rotation, not the road.
- No clipping at the default gain. Parked steering reaches the hands at only 0.04 to 0.07, because the signal keeps a quarter of the torque below walking pace.

## Kerbs
Crossed at 4 degrees with one side of the car, vertical g at the CG, 90 and 180 km/h: flat kerb 0.1 to 0.7, ripple 0.1 to 0.7, sausage 0.4 to 2.3, hardest in the prototype and the big single-seater. A front tyre peaks at 1.1 to 7 times its standing load. That is firm but believable, and averaging the ground over a 14 cm contact patch would take only about 8 % off the ripples, so the single contact point stays.

## Tyres, fuel, brakes
`AiDriver` at skill 0.95 at Saltmarrow Head (4.08 km). "From cold" starts at 30 degC. The game itself always fits tyres 6 degC below their best, so they are in the window at once.

| Car | In the window from cold, laps | Tyre life, laps (km) | Fuel per lap | Per 100 km | Full tank, laps |
|---|---|---|---|---|---|
| Kite R16 | 1.7 | 17 (69) | 1.03 kg | 34 l | 33 |
| Wisp 20 | 0.4 | 21 (85) | 0.96 kg | 32 l | 33 |
| Stallard 428 | 0.4 | 18 (72) | 1.84 kg | 61 l | 30 |
| Sabrine S | 1.4 | 17 (67) | 1.61 kg | 53 l | 30 |
| Arc Quad | 0.8 | 14 (56) | 7.7 kWh | 188 kWh | 12 |
| Tramontane | 0.8 | 15 (61) | 1.96 kg | 65 l | 28 |
| Linnet FJ4 | 2.7 | 23 (95) | 0.94 kg | 31 l | 34 |
| Bulwark GT | over 3 | 15 (59) | 2.14 kg | 71 l | 41 |
| Tramontane GT | over 3 | 16 (65) | 1.86 kg | 62 l | 47 |
| Nightjar P1 | over 3 | 20 (83) | 1.88 kg | 62 l | 35 |
| OR-12 | over 3 | 24 (99) | 1.84 kg | 61 l | 52 |

Life is counted to 78 % wear, where grip starts to drop off. Driven on, the single-seaters, the Bulwark GT and the Nightjar settle at 0 to 0.7 of a window below their best temperature and stay there. Race tyres from cold miss the one to two laps that were asked for. Warming them faster would need less rubber than they have, and nothing in the game starts them cold, so that was left.

## Nothing breaks
`tools/feel-chaos.mjs`: 12 cars, 60 s, random hands, shoves of up to several m/s, and a car thrown at a wall at 145 to 305 km/h every 8 s. All seven circuits, two seeds: no NaN, no solver recovery, no car's CG under the ground or beyond a barrier, 65 to 161 hits a run.

## Cost
`tools/feel-speed.mjs`, bundled, Node 22, while other work kept the machine busy: 42 to 70 us for a world step with 12 cars, about 5 us per car, 2 to 3.5 % of one core at 500 steps a second. The time is spread over the vehicle, tyre and ground code with no single hot spot, so nothing was rewritten. A step leaves some 30 kB of boxed numbers behind for 12 cars, most of it round the ground queries, which costs about an eighth of the time. The tool prints a hash of the final state, to prove that a change alters nothing.

## Tools
All run with `node --import ./tools/drive-ts.mjs`, except `feel-speed.mjs`, which needs only `node`.

| Tool | Question |
|---|---|
| `feel-laps.mjs` | Who gets round, with which device and aids? |
| `feel-trace.mjs` | What happened at that corner? `--mind` shows what the person was thinking |
| `feel-balance.mjs`, `feel-turn.mjs`, `feel-step.mjs` | Lift and brake in a turn, understeer, quickness |
| `feel-bumps.mjs` | Where does the road throw cars up? |
| `feel-ffb.mjs` | What does the motor in the wheel do? |
| `feel-stint.mjs` | Tyres, fuel, brakes over laps |
| `feel-chaos.mjs`, `feel-speed.mjs` | Does it break, what does it cost? |

`tests/feel.test.ts` runs a sample in about 20 s.

## Known weaknesses
- Beginners with full aids still leave the road about once in a run of two to three laps. The OR-12 and the Tramontane GT are the worst. The Tramontane leaves it less often but for longer: at Saltmarrow it swings back too far after a wide exit and ends in the wall.
- Without stability control the simulated expert spins the Stallard, Sabrine and Tramontane, and with a pad all but the Kite, Wisp and Nightjar.
- Keyboard without aids was not tuned for. The FJ4 and OR-12, which have neither ABS nor traction control, are not drivable that way by these people.
- The people are a model tuned until it drove sensibly. Read the tables as comparisons, not as promises.
