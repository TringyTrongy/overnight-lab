# The Last 30 Kilometres

Land on the Moon with one button, down the same path India's Vikram lander took on 23 August 2023.

**[Fly it](https://tringytrongy.github.io/overnight-lab/last-30-km/)**

![A gold and blue lander coming down over grey craters](docs/card.jpg)

You start 30 km up, doing 1,680 metres a second sideways. Hold anywhere on the screen, or any key, to climb. Let go to sink. The line along the bottom is where Vikram was at each speed, and the dot is you. Or press "Let it land itself" and watch.

## How it works

**The way down.** `src/descent.js` flies the lander under the Moon's real gravity, on a round Moon, with an engine that gets more effective as the fuel burns off. At the start you're going nearly fast enough to stay in orbit, so you hardly fall at all. Every bit of sideways speed you lose makes you heavier.

**The trade.** All four engines burn the whole way through the braking, and you only choose where they point. Pointed level, they slow you down. Tipped up, they hold you off the ground. They can't do both at full strength.

**Vikram's path.** The dashed line isn't a recording. It's a smooth curve through published marks, flown with the same physics:

| | Time since the start | Height | Sideways | Sinking |
| --- | --- | --- | --- | --- |
| Start | 0 s | 30 km | 1,680 m/s | 0 |
| End of rough braking | 690 s | 7.42 km | 358 m/s | 61 m/s |
| End of attitude hold | 700 s | 6.8 km | 336 m/s | 59 m/s |
| End of fine braking | 875 s | 800 m | about 0 | about 0 |

**The Moon.** There are no pictures of the surface in here. `src/ground.js` makes it from eighteen layers of rolling ground and craters, from 60 km across down to half a metre, worked out on the graphics card as you go. Positions are kept as whole squares plus a remainder, so a pebble is still sharp 700 km from the start.

## What's simplified

- **Time:** the braking took eleven and a half minutes, so it runs at 20 times real speed, then 8, 6 and 2. The last 260 metres are in real time.
- **The controls:** a computer keeps it steady, and your button asks for a bit more or a bit less height. The real landing was fully automatic, and it hovered at about 800 m and 150 m, which this skips.
- **Numbers I had to guess:** how much thrust the engines gave at each stage, how efficient they are, and how much fuel was on board. They're picked so that the published marks come out right.
- **The ground:** the craters are made up. It isn't a map of the landing site.
- **The look:** the lander is loosely modelled on Vikram. Exhaust hardly shows in a vacuum, so I made it much brighter than it would be. The Earth is its true size and about the right height in the sky, but I chose which side it's on. The sun is about 12 degrees up.
- **The sound:** there's none in space. This is roughly what you'd hear through the frame.

## Run it

Nothing to build. Serve the folder and open it:

```
python3 -m http.server
```

`npm test` runs the checks, which need Node 20 or later.

## Sources

- The starting point, masses, engines and the order of the phases: [arXiv 2511.03594](https://arxiv.org/abs/2511.03594)
- The speeds and heights at the end of each phase, and the 3 m/s limit on the legs: [Swarajya's explainer](https://swarajyamag.com/science/explained-how-chandrayaan-3-lander-will-navigate-through-its-final-descent-to-the-moons-surface), August 2023

Made with [three.js](https://threejs.org) (MIT). Type is Khand and Hind by the Indian Type Foundry (SIL Open Font License). Not connected with ISRO. The code is under the MIT License.
