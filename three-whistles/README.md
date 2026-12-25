# Three Whistles

A pressure cooker, cut in half. Pick a flame, turn it off when you think it's had enough, and see what comes out.

**[Cook something](https://tringytrongy.github.io/overnight-lab/three-whistles/)**

![A pressure cooker cut in half on a gas stove, whistling, with dal boiling inside](docs/card.jpg)

Tap High, Medium, Low or Off. On a keyboard, 1, 2, 3 and 0 do the same. There are four dishes.

## What it found

Three whistles on the same dal, on three different flames:

| Flame | Off after | Cooked as long as this in an open pot | Comes out | Cooking done after the flame went off |
| --- | --- | --- | --- | --- |
| High | 8 minutes | 22 minutes | Still raw | 57% |
| Medium | 15 minutes | 30 minutes | Just right | 41% |
| Low | 40 minutes | 65 minutes | Too soft | 19% |

A whistle tells you that the pressure hit one bar. It doesn't tell you how long it took to get there. On high the whistles come about twice as fast as on medium, and on low about three times slower.

And the pot stays above 100 degrees for six to ten minutes after you turn it off, so it carries on cooking.

## How it works

`src/cooker.js` keeps track of the heat in the pot, second by second: what the flame puts in, what leaks out through the sides, and what leaves as steam.

- **Pressure** comes from the temperature, through the Antoine equation for water.
- **The weight** lifts at one bar and drops back at 0.7. Steam rushes out in between and takes heat with it, which is what a whistle is.
- **Cooking speed** follows a published table: twice as fast as open boiling at 0.4 bar, 2.6 times at 0.6 and 4.3 times at one bar.

The usual whistle counts aren't built in. But on a medium flame, the ones people go by come out right: two to four for dal, one or two for rice, seven to nine for beans. In here dal needs at least three.

## What's simplified

- **Kitchen guesses:** how much heat each flame gives, how fast the pot loses it, and how long each dish takes in an open pot. I picked the open-pot times so that the usual whistle counts work on medium. So that match shows the numbers hang together. It isn't proof.
- **One temperature:** everything in the pot is as hot as everything else. A real potato is cooler in the middle.
- **The pressure drops by itself.** Nobody runs the lid under the tap.
- **The clock** runs 13 to 45 times faster than real life, and slows down for each whistle.
- Cookers and flames differ, so go by yours, not this one. And don't cut one in half.

## Run it

Nothing to build. Serve the folder and open it:

```
python3 -m http.server
```

`npm test` runs the checks, which need Node 20 or later.

## Sources

- Cooking speed at each pressure, and how long the pressure takes to fall: [Pressure cooker, Wikipedia](https://en.wikipedia.org/wiki/Pressure_cooker)
- The usual whistle counts: [Pots and Pans India](https://potsandpans.in/blogs/articles/pressure-cooker-whistles-what-do-they-mean)

Made with [three.js](https://threejs.org) (MIT). Type is Modak and Mukta by Ek Type (SIL Open Font License). The code is under the MIT License.
