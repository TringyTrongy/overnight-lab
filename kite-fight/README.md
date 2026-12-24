# Kite Fight

**A rooftop kite fight on one button. Cross another kite's string with yours, keep yours running, and cut it.**

[Fly](https://tringytrongy.github.io/overnight-lab/kite-fight/)

![Paper kites over an old town at sunset, with their strings crossing](docs/card.jpg)

Hold anywhere on the screen, or the space bar, to pull. Let go to give string. There's nothing else to press.

It starts in the afternoon and ends in the dark, under paper lanterns. You have three kites.

## How a fighter kite steers

An Indian fighter kite, a patang, has no tail to steady it and only one string.

- **Pull**, and the paper bends into a bow and holds steady. The kite flies wherever its nose is pointing.
- **Let the string go slack**, and the paper goes flat. The kite spins, and drifts away on the wind.

So you steer by timing. Let it spin until it points where you want to go, then pull.

## How a string gets cut

The strings are coated with something gritty, so when two of them cross and move, they saw at each other. [Flyers have two ways to win](https://en.wikipedia.org/wiki/Fighter_kite): pull in fast, or let string run out fast.

Nothing in the code says that the faster string wins. In [`src/kites.js`](src/kites.js), both strings get exactly the same rubbing, and each one keeps count of its wear along every 30 cm of its length. A string that's running spreads the wear along itself. A string that's still takes it all in one place, and that place gives way first.

That's enough to make the rest happen by itself:

- If you pull, you run out of string to pull. If you let go, you come to the end of the reel. The bar at the bottom shows how much is out.
- If you change your mind halfway, your string has to stop before it can run the other way.
- If you both keep running, nobody gets cut until one of you has to stop.

The tests check that a running string cuts a still one and never the other way round, that two still strings do each other no harm, and that the wear on both adds up to the same.

## What's simplified

- The kites are drawn more than twice their real size, so you can see them, and turned a little towards you, so you can see which way they point.
- When two strings cross on your screen, the kites ease together by themselves. In a real sky you'd have to judge the depth.
- The strings are straight, apart from a drawn sag and a kink where they touch. The numbers for grit and strength are tuned by playing, not measured.
- The crossing stays put on a string that's being held. In real life it would also slip a little.
- The wind never changes, and time slows down while your string is touching another.

The town is made up. "Kai po che!" is what people shout in Gujarat when they cut a kite.

## A word about real string

Gritty string hurts people and birds. India's National Green Tribunal [banned nylon and synthetic manja in 2017](https://www.business-standard.com/article/current-affairs/ngt-bans-use-of-nylon-and-synthetic-manja-117071100517_1.html). If you fly a real one, use plain cotton.

## Run it

```sh
cd kite-fight
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

No build step.

## Credits

[three.js](https://threejs.org) draws it, cut down to the parts used here (MIT). The typefaces are Modak and Mukta, both by Ek Type, under the SIL Open Font License. The kites, the town and the sounds are all made by the code here. Code is MIT.
