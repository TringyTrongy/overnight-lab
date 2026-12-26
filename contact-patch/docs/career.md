# Career

Rules and money live in `race/career-data.ts`, the logic in `race/career.ts`. `new Career({ cars, tracks, now, seed, assists, player })`: give it `CARS`, `TRACKS`, `Date.now`, a random seed and the player's assists and number.

## Shape
| Season | Tier | Cars | Rounds | Opens after | Reputation |
|---|---|---|---|---|---|
| Club Cup | 1 | club | 4 | start | 0 |
| Sport Series | 2 | sport, slowest group | 5 | Club Cup | 14 |
| Junior Formula | 3 | formula, slower group | 5 | Sport Series | 40 |
| GT Sprint | 3 | GT, or a quick sport car as underdog | 5 | Sport Series | 60 |
| GT Endurance | 4 | GT, compulsory stop | 4 | GT Sprint | 90 |
| Prototype Cup | 4 | prototypes | 5 | GT Endurance | 118 |
| Premier Formula | 5 | formula, faster group | 6, last one double | Prototype Cup and Junior Formula | 150 |

34 rounds if nothing is repeated. Finishing Premier Formula completes the career; winning it makes a champion.

## No names in the data
Seasons ask for a class, a rating group and a theme. `resolve()` matches that with the cars and circuits that exist. A missing class falls back to the nearest car by rating. Laps come from the season's length in minutes and the circuit's length.

## Money
Every amount is a multiple of car prices. The average race money of a season is the price of the car the next step needs, times `funds.share`, over the number of rounds. Change the price list and the balance stays.
- Winner 1.75 times the average, last place 0.3 times, and a bonus for the first five of the season.
- A title already won pays 55 %.
- Selling gives 55 % of the price (less for a worn car) and 35 % of the parts. No sequence of deals makes money: this is tested.
- Wear is 5 % per race plus half of the body damage (`finishRace(result, { damage })`). Below 60 % condition every part works one level lower, below 30 % two.
- The club car cannot be sold, the Club Cup is free, and the club patches the car to 60 % before a season. So there is always a race to enter.

## Rivals
64 fixed people with a talent and one of eight characters (consistency, aggression, love of rain). Talent moves a little after every season. The closest rival in the table becomes the nemesis and follows the player into the next season with two of the front runners. The same person has the same talent everywhere.

Difficulty: the skill of the whole field moves by at most +0.05 and -0.07, about 0.01 per race.

## Balance
`tests/career-sim.ts` plays careers on paper: a result follows from skill, car, grid place and luck. 2300 careers, real cars and circuits:

| Player | Finish the career | Races, 10 % / median / 90 % / most | Champion on the first try |
|---|---|---|---|
| weak (skill 0.28 to 0.50) | 100 % | 73 / 79 / 88 / 99 | 0 % |
| average (0.44 to 0.77) | 100 % | 38 / 38 / 43 / 48 | 0.3 % |
| strong (0.66 to 0.98) | 100 % | 34 / 34 / 34 / 38 | 98 % |
| spends everything, breaks a lot | 100 % | 38 / 43 / 48 / 57 | 0.2 % |

The skill scale is assumed to match `AiDriver`. If real opponents turn out faster or slower at the same number, change `skill` per season in the data.

## Saving
`serialize()` / `load()` for the store, `exportSave()` / `importSave()` for codes (`CPC1.…`, about 1,400 characters early on, 16,000 at most seen). Both go through the same checks. Codes are not secret or signed: a player can edit their own save.
