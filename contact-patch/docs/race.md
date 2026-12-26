# The race session

`src/race/session.ts` runs one session: practice, time trial or race. It owns the world, the clock, the timing, the stewards and the pit lane. It imports no physics and no AI: they come in through `SessionDeps`. `src/race/create.ts` joins it to the real ones.

```ts
const ses = createRaceSession(config, track, { ai: r => new AiDriver({ skill: r.skill, aggression: r.aggression, seed: r.seed, line }), line: i => lines[i] });
const view = makeLiveView(ses);
// every frame
Object.assign(ses.playerInput, input);          // never write vehicle.controls of the player: the session overwrites them each step
for (; acc >= PHYS_DT; acc -= PHYS_DT) ses.step();
const events = ses.drainEvents();               // once a frame, share the array with sound, HUD and telemetry
fillLiveView(ses, view, events);
```

| Call | What it does |
|---|---|
| `restart()` | Same field from the start, identical result. World and vehicles are new objects: read `ses.world` and `entries[i].vehicle` again |
| `requestPit(plan or null)` | Ask for a stop, or take it back. `plan.fuel` is kg to **add** |
| `autoPit`, `autoLimiter` | Autopilot from 100 m before the entry (off by default); limiter by itself in the lane (on by default) |
| `setPitLimiter(on)`, `resetToTrack()`, `retire(i)`, `setAssists()`, `setReference(i, lap)` | As named. A reset in a race holds the car for 4 s |
| `begin()` | Leaves the grid when built with `waitForBegin` |
| `result()` | Classification at any time |

`phase` turns `finished` when the player is home or out; `complete` when everybody is. Keep stepping between the two to let the others finish, otherwise `result()` gives them an estimated time and the status `running`. Places in that early result go by the estimated times, so a penalty counts at once.

## Conventions
- A `penalty` event with `seconds: 0` is a **message** from the stewards (warnings, "slow down to give the time back").
- `result().rows[].time` includes `penalty`. `bestLap` is 0 when there is none.
- The world's own `offtrack` events are dropped. The session sends its own, where kerbs count as track.
- Lap 1 of a race runs from the green light. In practice and time trials the first crossing of the line starts lap 1.

## Timing
Each car is one number, `progress`: metres driven along the road, unwrapped, negative on the grid. It goes down when reversing, so jitter, spins and reversing over the line cannot make laps. A crossing is interpolated inside its step. The time each car first passed every 5 m point of the last two laps is kept in a ring; gaps, the live delta and the best-lap trace all read from it.
When `s` jumps much further than the car moved, the road between counts as skipped. More than a quarter of the circuit skipped: the lap is not counted.

## Rules (numbers in `RULES` and `PIT`)
- **Track limits:** the innermost wheel beyond road plus kerb. The lap is invalid at once. In a race, three warnings, then 5 s each. Going off and losing a fifth of the speed, or hitting something, is not punished. Neither is a car that another one pushed: hit from behind or leaned on up to 2 s before leaving the road (`pushTime`).
- **Cutting:** metres saved on the inside, against the shortest legal path. Above 4 m the driver has 6 s to lift; if not, 3 to 10 s. More than 60 m left out is a skipped piece of circuit: it costs the time saved, a fifth on top and 1 s, also after a slow return or a reset.
- **Jump start** 5 s. With the rule off, the car is held until green. With the automatic clutch, holding any brake during the lights keeps the clutch in, so revving against the brake is safe. **Pit speeding** 5 s, or 10 s when more than 6 m/s over.
- **Contact:** closing speed before the hit and who was behind. Side by side is a racing incident. Every third warning costs 5 s.
- **Yellow** by sector for slow or stopped cars, **blue** for lapped cars with a faster one within 1.1 s.
- **Mandatory stop** missed: 45 s, more than a stop costs.
- **Retirement:** fuel (6 s of grace in the pit lane, to roll into the box), engine, heavy damage (computer cars), or stuck after three resets. The car stays 8 s under yellow, is then parked by the barrier and taken out of the simulation.

## Pits
The autopilot follows a path sampled from `TrackModel.pitOffset` with its own speed profile, eases the throttle on wheelspin, takes a free box near its own, waits for a clear lane, and hands back at the exit. Single-seaters refuel and change tyres together; other cars refuel first. Damage repair runs beside the tyres.
A player who runs wide over the mouth of the lane and comes back is not in the pits: no limiter, no speeding fine, and a stop that was asked for still stands.
Computer drivers decide once a lap: fuel, tyre wear against the laps left, rain or a drying road, damage, a mandatory stop, or an undercut when stuck behind somebody. Every threshold varies a little per driver, from the seed.
