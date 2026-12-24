# Sixteen Tunnels

**Start with a brick. Sixteen wind tunnels breed it into a car.**

[Open it](https://tringytrongy.github.io/overnight-lab/sixteen-tunnels/). It needs no graphics card and runs on a phone.

![Sixteen wind tunnels with smoke flowing over sixteen clay car shapes](public/card.jpg)

Each tunnel tests one body shape. The slipperiest eight become the parents of the next sixteen. Nobody tells it what a car looks like: it only knows that the body has to cover a motor, four people and their luggage. You can start from a brick, a saloon, a pickup or a roof you draw yourself.

## What it finds

After sixteen generations from the brick, one programme ended with 55% less drag than it started with. I checked that shape again in a finer tunnel and in faster air, with much longer runs:

| Drag, on a 1.5 m high reference | Brick | Saloon | Bred shape | Bred shape, tail cut flat | Bred against brick |
| --- | --- | --- | --- | --- | --- |
| The page's grid, Re 5,000 | 2.19 | 1.48 | 0.99 | 1.05 | −55% |
| Twice as fine, Re 5,000 | 1.79 | 1.33 | 0.81 | 0.91 | −55% |
| Twice as fine, Re 20,000 | 1.63 | 1.25 | 0.79 | 0.88 | −51% |

The numbers themselves move with the grid, but the order never changes. Every run breeds a slightly different car. Two of them, checked this way, came out between 47% and 55% below the brick. The page itself can say as much as 61%, because the brick's wake flips between a calmer and a rougher state and the check may catch the rougher one. The kicked-up tail is the part it found by itself, and it is worth 5 to 10% here.

## How it works

1. **The air** is a lattice Boltzmann simulation: 208 by 96 cells per tunnel, nine directions of travel per cell, and a car 64 cells long. It uses two-relaxation-time collisions, a Smagorinsky model for eddies smaller than a cell, and Bouzidi's interpolated bounce-back so that slopes aren't staircases. The road moves with the wind. It's AssemblyScript compiled to 3 kB of WebAssembly with SIMD, in [`assembly/flow.ts`](assembly/flow.ts).
2. **The drag** is the momentum that the air hands to the body, added up link by link and averaged after the flow has settled.
3. **A design** is ten numbers: how much bodywork to add at eight places above the least that covers the load, and how far the floor lifts at each end. See [`src/sim/car.js`](src/sim/car.js).
4. **The breeding** is CMA-ES, an evolution strategy. It never sees a slope or a formula, only which designs beat which, and it learns which changes work well together. See [`src/sim/evolve.js`](src/sim/evolve.js).

The tunnels are shared out between web workers and run as fast as your processor allows.

## How far to trust it

The solver is tested against a published benchmark, the flow past a cylinder at Re 100 (Schäfer and Turek, case 2D-2). With 20 cells across the cylinder it gives a Strouhal number of 0.300 (published: 0.295 to 0.305) and a largest drag of 3.39 (published: 3.22 to 3.24), so about 5% high.

What isn't like a real wind tunnel:

- **It's a flat slice.** Real air also goes around the sides of a car, and real wakes are three-dimensional. Flat flow exaggerates drag and makes the big, regular swirls you see.
- **It's slow air.** The Reynolds number is 5,000. A real car on a motorway is at several million.
- **The wheels are only drawn.** They aren't in the airflow.
- **Short tests are noisy.** Each design gets about six car lengths of air, and a wake never quite settles. The big number shows the luckiest reading so far, and that's why the last step runs the first and the final shape again for longer.

So the percentages compare shapes inside this page. They aren't drag figures for a real car.

## Run it

```sh
cd sixteen-tunnels
npm ci
npm run dev
npm test
node tools/breed.mjs pickup 7     # breed without the page: start, seed
```

## Credits

The typeface is [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), under the SIL Open Font License. Code is MIT.
