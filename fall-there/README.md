# Fall There

**Pick two cities, dig a tunnel between them, and let go. Gravity does the rest.**

[Fall somewhere](https://tringytrongy.github.io/overnight-lab/fall-there/). There's no engine. You fall in at one end, coast up to the other, and stop exactly at the surface.

![The Earth cut in half, with a straight tunnel and a deeper curved one between Bengaluru and San Francisco, and a car in each](docs/card.jpg)

Two tunnels race a plane. The straight one is the shortest way. The curved one is the quickest: it dives deeper to pick up speed early, and wins although it's longer.

| Bengaluru to San Francisco | Time |
| --- | --- |
| Quickest tunnel | 36 min 47 s |
| Straight tunnel | 39 min 10 s |
| Plane | about 16 and a half hours |

## Odd things that turn out to be true

- A straight tunnel takes about 42 minutes whether it joins two streets or two countries. Longer ones pass closer to the dense core and get a little faster, down to 38 minutes 11 seconds straight through the middle.
- The quickest tunnel gets much better for short trips. Going 100 km takes just over 4 minutes.
- Gravity gets stronger as you go down, not weaker. It peaks at the edge of the core, 2,900 km down.
- In a tunnel through the middle you float all the way. At the bottom of a short, quick dive you weigh twice as much.

## How it works

1. **The Earth's insides** come from PREM, the standard model of density by depth, measured with earthquake waves. Adding up the mass below you gives gravity at every depth.
2. **Speed** depends only on how deep you are, as for a ball in a bowl.
3. **The quickest path** is the brachistochrone problem from 1696, solved for a round Earth of layers. The path bends like light through glass whose speed changes with depth, so one number fixes the whole curve. The page looks for the number that comes up in the right city.

The page does this on the spot for each pair, in [`src/tunnel.js`](src/tunnel.js). Falling right through the Earth takes 38 min 11 s here, the same as in Alexander Klotz's paper [The Gravity Tunnel in a Non-Uniform Earth](https://arxiv.org/abs/1308.1342).

The tests check that number, the textbook answer for short trips, and that bending the quickest path in any of twelve ways makes it slower.

## How far to trust it

- No air, no friction, and walls that don't melt. Nobody could dig this: the deepest hole so far is about 12 km.
- The Earth here is a perfect ball. The times leave out its spin. "Your weight" does include the sideways push the spin gives you.
- Temperatures are rough. Those of the core are uncertain by hundreds of degrees.
- The plane is an estimate: the shortest route at 870 km/h, plus half an hour for climbing and landing. Real trips take longer.
- Distances use city centres, and bigger cities only.

## Run it

```sh
cd fall-there
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

No dependencies and no build step. The picture is drawn pixel by pixel in plain JavaScript, in [`src/paint.js`](src/paint.js).

## Credits

- Density: Dziewonski and Anderson, *Preliminary reference Earth model*, 1981.
- Coasts: [Natural Earth](https://www.naturalearthdata.com/), public domain.
- Cities: [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), cut down to about 1,300.
- Typefaces: Bagel Fat One and Familjen Grotesk, under the SIL Open Font License.

Code is MIT.
