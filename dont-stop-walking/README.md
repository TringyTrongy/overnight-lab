# Don't Stop Walking

Cross six Indian roads in the rain, with one button. Nobody's going to stop for you. They'll go round you, if they can tell where you're headed.

**[Cross the road](https://tringytrongy.github.io/overnight-lab/dont-stop-walking/)**

![Someone under a yellow umbrella crossing a wet road at night between autos and scooters](docs/card.jpg)

Hold anywhere on the screen, or any key, to walk. Let go to stop. Each road is busier than the one before.

## What it found

There's no rule in the code that says walking steadily is good. Every driver just looks at where you'll be by the time they reach you, and steers for the space you'll have left. I ran two kinds of walker over the busiest road, a hundred times each:

| | Bumped, out of 100 | Hard braking per crossing |
| --- | --- | --- |
| Walks straight across and never stops | 5, all by buses | 0.3 |
| Stops for a moment whenever something comes close | 65 | 1.8 |

Stopping feels careful. But the driver had already planned to pass behind you, and now you're standing there.

**This is a game, not road safety advice.** On a real road, use the crossing.

## How it works

- **Drivers** (`src/street.js`) see you about a third of a second late. They take your speed at that moment and assume you'll keep it. Eight times a second, each one compares thirteen paths a little to the left and right, weighs up everyone nearby, and takes the best.
- **Braking** is the last resort. If there's no way round, they put it off, because most of the time you'll have moved.
- **Buses** can hardly swerve. Wait for those.
- **The lines** on the road are where everyone's tail lights have just been. When you get across, the camera goes up, and you can see how the traffic bent round you.

## What's simplified

- The way drivers think is my own simple model. It isn't fitted to real traffic, and how fast each vehicle goes, swerves and brakes is an estimate.
- Everyone keeps to their own half. Real roads aren't that tidy.
- Nobody else is on foot, and there are no cows.
- Getting bumped only sends you back to the kerb.

## Run it

Nothing to build. Serve the folder and open it:

```
python3 -m http.server
```

`npm test` runs the checks, which need Node 20 or later.

Made with [three.js](https://threejs.org) (MIT). Type and shop signs are in Baloo Thambi 2 by Ek Type (SIL Open Font License). The shops are made up. The code is under the MIT License.
