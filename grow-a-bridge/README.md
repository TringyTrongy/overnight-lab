# Grow a Bridge

**A root bridge that works out its own shape. Cut it, and it heals.**

[Grow one](https://tringytrongy.github.io/overnight-lab/grow-a-bridge/). Then drag across a root to cut it.

![People with umbrellas crossing a gorge on a bridge of thick, branching roots](docs/card.jpg)

- **Wood** sets how much there is to grow with. It never uses more.
- **Gap** and **Path** change the gorge. The bridge finds a new shape for each.
- The people are really on it. As they walk, their weight moves, and the bridge bends with them. The bending is drawn much bigger than life.
- The lines in the bark follow the forces. Dark lines run the way the wood is squeezed, light ones the way it's stretched.

## Where the idea comes from

In Meghalaya, in the north-east of India, the Khasi and Jaintia people grow bridges. They guide the roots of living fig trees across a river on bamboo frames, and over the years the roots thicken and fuse. [A 2019 study](https://doi.org/10.1038/s41598-019-48652-w) looked at more than 70 of them, up to about 53 metres long, and found that roots which have to bend grow a different cross-section from ones that hang.

This page doesn't copy how roots grow. It uses a method engineers have for designing light, stiff parts, called topology optimisation. The two ideas rhyme, and the results look surprisingly alike.

## How it works

It starts with a thin haze of wood everywhere in the gorge. Then it repeats two steps, many times a second:

1. Work out how the whole thing bends when people stand on the left half, and when they stand on the right half.
2. Take a little wood from the places that hardly help, and give it to the places that help the most.

After 50 rounds or so, the haze has turned into an arch with branches. Nobody drew the arch. It's just where the wood was worth the most.

A cut is the same thing again: some wood is gone, the rest has to carry more, and the growing starts over from there.

[`src/solve.js`](src/solve.js) does the bending, on a grid of 128 by 64 cells. [`src/grow.js`](src/grow.js) moves the wood. The method follows the well-known [88-line program](https://doi.org/10.1007/s00158-010-0594-7) by Andreassen and colleagues, rewritten here to run in the background of a web page.

The tests check the bending against beam theory, check that the growing rule matches what really happens when one cell changes, and check that a cut bridge heals.

## What's simplified

- It's flat. The solver sees a sheet from the side, and the depth you see is only drawn.
- The wood is perfectly springy and equally strong in every direction. Real wood isn't.
- It grows the stiffest shape, not the strongest one. It knows nothing about breaking, swaying, wind or its own weight.
- "A flat plank made from the same wood" is one solid beam under the path, worked out by the same solver.
- The rock never moves, and a strip above the path is kept clear so that people can walk.

So please don't build one of these.

## Run it

```sh
cd grow-a-bridge
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

No dependencies and no build step.

## Credits

The typefaces are Caprasimo by the Caprasimo Project Authors and Hind by the Indian Type Foundry, both under the SIL Open Font License. Code is MIT.
