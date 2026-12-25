# Each One Bigger

A domino can knock over one that's bigger than itself. So start with one as small as a grain of rice, make each one a bit bigger than the last, and see if you can knock over something taller than the Burj Khalifa.

**[Flick the first one](https://tringytrongy.github.io/overnight-lab/each-one-bigger/)**

![A row of ivory dominoes on a pink floor, from tiny ones lying flat to ones taller than a goat and a house](docs/card.jpg)

You choose how much bigger each one is, and how far apart they stand. Fewer dominoes is better, but if each step is too big, the line stops. When a line is done, you can copy a link to it, so someone else can flick the same one.

## What it shows

- **31 dominoes get there**, if each is 1.5 times the size of the last. The first is 6 millimetres tall and weighs about as much as a few mosquitoes. The last is over a kilometre tall.
- **You can't rush it.** If each is 1.9 times the last, the first one hits the second, which barely moves.
- **Flicking harder doesn't help.** After a few dominoes, the line has forgotten how you started it. The push isn't coming from you: each domino was stood up on its end, and that's where the energy is.
- **The gap matters as much as the size.** Close together, each one hits before it has picked up any speed.
- **Bigger ones fall more slowly.** In real time, the small ones are done in a second or so, and the last takes over half a minute. The page speeds up time as it goes, and the clock shows the real time.

## How it works

`src/fall.js` turns each domino about its bottom front edge under its own weight. Where the top corner of one touches the back of the next, a stiff spring pushes them apart, with a little rubbing. Everything else follows from that, in steps of about a thousandth of the time the domino takes to fall. A whole line takes under a tenth of a second to work out, and it's played back from a record.

The tests check a single falling domino against the pendulum equation, that smaller time steps give the same answers, and every setting on the sliders.

Real lines like this exist: Lorne Whitehead [described one](https://doi.org/10.1119/1.13456) in 1983 with each domino 1.5 times the last. Hans van Leeuwen [worked out the theory](https://arxiv.org/abs/1301.0615) of how fast they can grow.

## What's simplified

- **Bases never slip**, and the dominoes only fall forwards, in a straight line.
- **There's no air**, and nothing bends or breaks. A real slab a kilometre tall would crush itself long before you could stand it up.
- **The spring and the rubbing are my choices.** They move the limit on how much each can grow a little, so take it as roughly right.
- **All of them have the shape of an ordinary domino** and weigh what wood does.
- **The things beside them are for scale.** The one that looks like a tall brick tower is about as tall as the Qutub Minar, and isn't a model of it.

## Run it

No build step. Serve the folder with any static server and open it. `npm test` runs the checks.

The 3D is three.js. The fonts are Bowlby One and Instrument Sans.
