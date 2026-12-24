# Reverse Swing

**Bowl a cricket ball a little faster, with the same grip, and it bends the other way.**

[Bowl one](https://tringytrongy.github.io/overnight-lab/reverse-swing/). You're behind the stumps. Set the speed, turn the seam, and pick a new ball or an old one with a rough side. The big screen shows where every speed ends up.

![Three trails down a crimson cricket pitch at night: a gold one bending right, one nearly straight, and a pale blue one bending left](docs/card.jpg)

| Seam 20 degrees towards slip | 110 km/h | 135 km/h | 160 km/h |
| --- | --- | --- | --- |
| New ball | 68 cm away | 68 cm away | 18 cm in |
| Old ball, one side rough | 54 cm away | 50 cm in | 50 cm in |

That's how far the ball has moved sideways when it reaches the batter.

## Why it happens

Air clings to a ball for a while and then lets go. Stirred-up air clings for longer than smooth air.

- **Ordinary swing.** The seam stirs up the air on its side. That side lets go later, the wake is thrown the other way, and the ball moves the way the seam points.
- **Reverse swing.** At a high enough speed the air is already stirred up when it reaches the seam. Now the seam only thickens it, so that side lets go first and the ball goes the other way.
- **An old ball.** A rough side stirs up the air by itself, at a much lower speed. That's why reverse swing is known as an old-ball trick, and why fielders polish only one side.

A new ball at about 150 km/h starts out reversed. It loses speed on the way, drops below the switch, and starts to swing the ordinary way. You can see its trail change colour.

## Where the numbers come from

The sideways push is not worked out from scratch. It follows wind tunnel measurements collected in [A review and reassessment of the aerodynamics of cricket ball swing](https://doi.org/10.1017/flo.2024.4) (Grimshaw, Briggs and Atkins, 2024) and tests of a new Test match ball in [Is a baseball-like knuckleball possible in cricket?](https://doi.org/10.1017/flo.2023.12) (2023):

- New balls: a push of 0.25 to 0.35 (as a share of the push of the oncoming air) up to a Reynolds number of 180,000 to 215,000, then -0.05 to -0.12.
- Old balls: 0.2 to 0.35, switching below about 150,000, then -0.1 to -0.3.

[`src/ball.js`](src/ball.js) uses values from the middle of those ranges, adds drag and gravity, and flies the ball one millisecond at a time. The tests check the ranges above and the review's own example, half a metre of swing in 15 metres.

## How far to trust it

- Real balls differ a lot. The speed where a new ball switches varies by 20% from ball to ball, and most balls bowled in matches swing far less than this. This is a good day with a perfect seam.
- The seam never wobbles here, there's no wind, and the ball stops swinging once it has bounced.
- The studies disagree about how the seam angle shifts the switch, so it doesn't here.
- The picture of the air is a sketch. It leans the right way, but it isn't a flow simulation.
- "Away" and "in" are for a right-handed batter.

## Run it

```sh
cd reverse-swing
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

There's no build step. `vendor/three.js` is [three.js](https://threejs.org) 0.188 cut down to the parts used here; `vendor/three.entry.js` lists them, for any bundler.

## Credits

three.js, MIT. The typefaces are Rozha One and Hind by Indian Type Foundry, under the SIL Open Font License. Code is MIT.
