# Nobody Built These Bumps

Dirt roads grow rows of bumps by themselves. All it takes is traffic. You set the speed of a bus in the mountains, and watch the road change under it.

**[Drive the bus](https://tringytrongy.github.io/overnight-lab/nobody-built-these-bumps/)**

![A painted bus with a goat on its roof on a bumpy dirt road, with the ground cut away](docs/card.jpg)

Drag the speed, or use the arrow keys.

## What it found

The road starts flat, apart from a millimetre or so of roughness. Nothing in the code tells it to make ripples.

- **Up to about 15 km/h** it stays flat, however many buses go by.
- **From 20 km/h up** it grows bumps, slowly at first. At 40, they're 4 centimetres tall after 400 buses.
- **Faster traffic puts them further apart:** about 70 cm at 20 km/h, 1.5 metres at 40 and 3 metres at 80.

Here's how the finished bumps feel at different speeds:

| Speed | Shaking | Wheels off the ground |
| --- | --- | --- |
| 20 km/h | 1.4 m/s² | 0% |
| 40 km/h | 4.3 m/s² | 22% |
| 50 km/h | 4.4 m/s² | 37% |
| 80 km/h | 2.5 m/s² | 25% |
| 100 km/h | 1.9 m/s² | 22% |

That's why people speed up on roads like this. It really does shake less. But the wheels are in the air for a quarter of the time, and a wheel in the air can't steer or brake.

## How it works

`src/road.js` drives one wheel over a strip of dirt, thousands of times. The tyre is a spring, the axle sits on it, and the bus sits on softer springs above that.

- A wheel going over a tiny bump comes down harder just after it, so it digs a little more there.
- The dirt also slumps back towards flat, a little with each bus.
- Below a certain speed the slumping wins. Above it, the digging does.

Real washboard does the same. In [a 2007 lab experiment](https://arxiv.org/abs/0711.3872), a wheel rolling over sand only made ripples above about 1.5 metres a second, and they stopped growing at up to 5 centimetres tall. The grains didn't need to be packed down or sorted by size.

## What's simplified

- **How fast the dirt digs and slumps is my guess.** I set those two numbers so that bumps start at around 15 km/h and take a few hundred buses. The speed where they start on a real road depends on the dirt, the tyres and the load.
- **Every bus is the same**, and they all drive at the same speed. Mixed traffic would blur the pattern.
- **The road is a loop** 24 metres long, seen from the side. It has no left and right wheel tracks.
- **Bumps and bouncing are drawn three times taller** than they are, or you'd struggle to see them.
- **You only see one bus.** Up to 18 more go by unseen every second, so you don't have to wait all day.

## Run it

No build step. Serve the folder with any static server and open it. `npm test` runs the checks, including the speeds and distances above.

The 3D is three.js. The fonts are Dela Gothic One and Rubik.
