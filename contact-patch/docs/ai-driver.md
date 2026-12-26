# AI drivers

The computer drivers work the same steering wheel, pedals and gearbox as a person, in the same physics, with the factory ABS and traction control of their car and nothing else. No extra grip, no rubber band.

| File | Job |
|---|---|
| `src/ai/grip.ts` | The road on the grid of the racing line, what the car can do right now (fuel, water, tyres), the plan of path and speed, what was learnt corner by corner |
| `src/ai/control.ts` | Hands and feet: path and speed into steering, throttle and brake |
| `src/ai/racecraft.ts` | Who is around, whom to follow, when to pass, when to give room. Never touches the pedals: it hands over a corridor and a limit on acceleration |
| `src/ai/driver.ts` | Puts them together, plus skill, form of the day, mistakes, and getting out of trouble |

```ts
const d = new AiDriver({ skill: 0.8, aggression: 0.5, seed: 7, line: lines.ideal, defend: lines.defend });
d.drive(vehicle, index, world, dt);   // every physics step; writes vehicle.controls
```
Clocks: hands 125 Hz, eyes 50 Hz, a new plan about 16 times a second, spread over the cars. No random numbers but the seeded `Rng`.

- **skill** 0..1: share of the grip used, how late the brakes, how steady from corner to corner, how many mistakes. A car close behind makes mistakes more likely.
- **aggression** 0..1: following distance, how sure a chance must be, defending, and how long a slower driver holds up a queue before giving in.

## How they race
- **Following.** Slow enough to stay clear if the car ahead brakes as hard as it can, but only down to half its speed, and less strictly where no corner is near. The driver knows that it brakes and turns worse in the wake than the car ahead does in clean air.
- **Tow.** On a straight it may close right up, then pulls out when the closing speed is enough, or at the latest about three seconds before the braking point.
- **Choosing a side.** Inside first. No move where the road bends too much, or where the other car's own line leaves no room at the braking point (for the outside: through the whole braking zone).
- **Braking.** Next to the other car it brakes later than usual, by more in a car with much downforce. Not far enough alongside when the corner comes: tuck in.
- **Side by side.** A car more than half a metre clear to the side gets its lane as soon as its nose is near the other's tail. The one in front at the corner gets the better of it, the other eases off a little.
- **Giving in.** A driver with a free road and a queue behind stops defending after 5 to 16 % of a lap (more with aggression) and lifts on the next straight that is long enough for the other to get by. Afterwards it does not fight back for 12 s and does not give in again for half a lap. Without this, cars of nearly equal pace follow each other for a whole race, as in real life.
- **Stopped or spinning cars** are steered round. Several close together count as one obstacle. In a jam nobody reverses into the car behind.

## Measured
All with `tools/ai-lab.ts`, seed 1 unless it says otherwise, default setups, calm air. The tables of solo laps, bad drivers, first lap and rain were made before the changes of 25 December 2026; solo laps have moved by 0.6 % at most since. Contacts count when the change of speed is over 0.6 m/s.

### Alone, skill 1: best lap against the solver's prediction, percent
Two laps (Nightjar four). 77 of 77 without a spin, a hit or an off-track.

| Circuit | Kite | Wisp | Stallard | Sabrine | Arc | Tramontane | FJ4 | Bulwark GT | Tramontane GT | Nightjar | OR-12 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| thistledown | 0.5 | 1.8 | 1.9 | 1.4 | 2.9 | 2.4 | 1.4 | 2.0 | 2.7 | 2.4 | 3.4 |
| saltmarrow | 0.2 | 0.4 | 1.9 | 0.3 | 2.3 | 2.0 | 0.6 | 1.2 | 1.6 | 1.0 | 0.9 |
| zafraan | 0.6 | 0.7 | 1.7 | 1.2 | 1.9 | 1.9 | 1.2 | 2.1 | 2.3 | 2.3 | 3.0 |
| arvenna | 1.0 | 1.2 | 2.9 | 2.0 | 2.2 | 2.8 | 5.1 | 3.7 | 3.3 | 5.2 | 5.8 |
| kestrelquay | 0.9 | 1.3 | 2.9 | 2.2 | 2.3 | 2.9 | 3.4 | 3.0 | 3.3 | 4.5 | 5.2 |
| varnholt | -0.3 | -0.2 | 0.7 | -0.0 | 2.1 | 1.4 | -0.4 | 0.6 | 1.1 | 0.7 | 1.3 |
| panimalai | 0.5 | 2.0 | 3.1 | 2.2 | 2.9 | 2.7 | 4.2 | 4.1 | 4.0 | 5.4 | 6.5 |

The prediction assumes a car in perfect balance at every moment and tyres at their best, so a few percent on the tight circuits is the price of real weight transfer and tyre heat. Braking up to 8 % harder in the plan gained nothing there (tried and dropped).

### Races with the quickest driver at the back
12 cars, 5 laps, skill 0.6 on pole to 0.95 last, seeds 1 / 2 / 3. "Done" counts attacks completed. Contacts are per car. Before = the wake and drivers up to commit f746a64.

| Circuit, car | Done before | Done now | Contacts before | Contacts now | Off-tracks now |
|---|---|---|---|---|---|
| varnholt OR-12 | 3 / 4 / 3 | 12 / 18 / 11 | 0 / 0 / 0 | 0.33 / 0.50 / 0.58 | 0 / 0 / 1 |
| varnholt Nightjar | 2 / 3 / 3 | 8 / 10 / 7 | 0 / 0 / 0.17 | 0.08 / 0.42 / 0.17 | 0 |
| saltmarrow OR-12 | 1 / 3 / 1 | 6 / 6 / 8 | 0.08 / 0.08 / 0.08 | 0.08 / 0.25 / 0.08 | 0 |
| saltmarrow Nightjar | 4 / 4 / 4 | 2 / 5 / 5 | 0 / 0 / 0.08 | 0 / 0 / 0 | 0 |
| arvenna OR-12 | 2 / 6 / 2 | 16 / 15 / 15 | 0.08 / 0.08 / 0 | 0.17 / 0.42 / 0.08 | 0 / 1 / 1 |
| arvenna Nightjar | 4 / 3 / 4 | 9 / 11 / 12 | 0.08 / 0 / 0 | 0 / 0.17 / 0.08 | 0 |
| thistledown OR-12 | 1 / 4 / 4 | 8 / 7 / 6 | 0.08 / 0.08 / 0 | 0 / 0.17 / 0.25 | 0 |
| thistledown Nightjar | 7 / 5 / 4 | 6 / 10 / 7 | 0.08 / 0 / 0.17 | 0 / 0 / 0 | 0 |
| panimalai OR-12 | 28 / 14 / 21 | 19 / 18 / 19 | 0.50 / 0.25 / 0.42 | 0.17 / 0.67 / 0.25 | 0 / 2 / 0 |
| kestrelquay FJ4 | 24 / 17 / 16 | 16 / 18 / 16 | 0.92 / 0.25 / 0.75 | 0.33 / 0.42 / 0.33 | 0 / 1 / 0 |
| saltmarrow FJ4 | 10 / 19 / 14 | 6 / 10 / 17 | 0.17 / 0.42 / 0.08 | 0.17 / 0.25 / 0.17 | 2 / 1 / 6 (before 6 / 5 / 12) |
| varnholt FJ4 | 22 / 15 / 8 | 16 / 24 / 20 | 0.08 / 0.42 / 0.33 | 0.17 / 0.92 / 0.58 | 1 / 2 / 2 |

Measured one commit earlier, before the last change to braking (which touches cars with little downforce): Kestrel Quay OR-12 16 / 19 / 10 done and 0.08 / 0.25 / 0.08 contacts, Kestrel Quay Bulwark GT 11 / 13 / 10 and 0.08 each, Varnholt Bulwark GT 4 / 7 / 3 and 0 / 0.08 / 0, Zafraan Nightjar 34 / 31 / 18 and 0.08 / 0.33 / 0.17.
Seeds differ by several passes and by up to 0.7 contacts per car: do not read anything into a single race.

What made the difference, in order of effect: the wake (see physics-world.md), and drivers in front who let others by only where there is time for it (before, the leader lifted with the next car 50 m behind, again and again, which slowed the whole field and let nobody through). The drop in contacts comes from expecting a car off its line to come back to it.

### A person who drives badly
10 cars, 2 laps at Saltmarrow. The "person" starts fourth. Contacts per car, and contacts with the person.

| Car | Slow (62 % of the speed) | Erratic (weaves, brakes at random) | Parks on the racing line on lap 1 |
|---|---|---|---|
| Kite R16 | 0, none | 0, none | 0.60, 2 |
| Tramontane | 0, none | 0, none | 0, none |
| Tramontane GT | 0, none | 0, none | 0.60, 4 |
| Nightjar P1 | 0, none | 0.10, 1 | 0, none |
| OR-12 | 0, none | 0, none | 0, none |

The parked car brakes to a stop in the middle of the pack, so some of those contacts cannot be avoided; the worst was 6.6 m/s.

### First lap
12 cars in random order, one lap at all seven circuits with Wisp, Tramontane GT, Nightjar and OR-12: 28 races, everybody finished, 0 to 0.17 contacts per car, 1 off-track.

### Rain
Wetness 0.6, wet tyres, 12 cars, 3 laps, Tramontane, Tramontane GT and OR-12 at Saltmarrow and Varnholt: 0 to 0.08 contacts per car, 1 off-track, nobody out.
Alone at skill 1, at Saltmarrow, Kestrel Quay and Varnholt, the laps are clean. Best lap at Saltmarrow in seconds:

| Car | Dry | Wetness 0.35 | Wetness 0.8 |
|---|---|---|---|
| Kite R16 | 111.9 | 119.1 (+6 %) | 124.9 (+12 %) |
| Tramontane GT | 81.8 | 89.2 (+9 %) | 97.8 (+20 %) |
| OR-12 | 54.4 | 64.0 (+18 %) | 78.5 (+44 %) |

## Known limits
- The Nightjar passes least at Saltmarrow (2 to 5 completed attacks in 5 laps): one good braking zone, and equal cars.
- FJ4s at Varnholt slipstream in packs of three and four and touch too often (0.17 to 0.92 per car, mostly under 1.5 m/s). At Saltmarrow they still run wide when boxed in on the outside.
- The OR-12 at Varnholt and Panimalai can go just over 0.5 contacts per car.
- Eight or nine of ten attacks end with tucking in again before the corner.
- On long full-throttle sections drivers sometimes pull out with too little closing speed and drop back.
- Passes come from the inside or on speed. There is no planned over-and-under.
- In standing water the OR-12 is up to 14 % off the prediction: it keeps a wide margin against aquaplaning.
- The line `attack` is accepted but not used.

## Commands
```
node tools/line-run.mjs tools/ai-lab.ts solo [track ...] [car ...] [skill=1] [laps=2] [wet=0] [trace=from-to] [part=0 parts=2]
node tools/line-run.mjs tools/ai-lab.ts race <track> <car ...> [cars=12] [laps=5] [wet=0] [seed=1] [lo=0.6] [hi=0.95] [order=random]
     [human=slow|erratic|stopped] [verbose] [ends] [moves] [car=index:from-to]
npx vitest run tests/ai.test.ts        about 25 s
```
`moves` prints every start and end of an attack with the reason, `car=` traces one driver, `verbose` lists contacts and off-tracks.
