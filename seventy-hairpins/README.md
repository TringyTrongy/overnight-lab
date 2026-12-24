# Seventy Hairpins

**Drive an auto up seventy hairpin bends, from rain in the dark to sunrise above the clouds. It has three wheels, so go too fast into a bend and it tips.**

[Drive it](https://tringytrongy.github.io/overnight-lab/seventy-hairpins/)

![A yellow and green auto rickshaw on a mountain road at sunrise](docs/card.jpg)

| | Steer | Go | Brake | Horn |
|---|---|---|---|---|
| **Keyboard** | left and right arrows | up arrow | down arrow | space |
| **Phone** | drag with your left thumb | by itself | hold the right side | |
| **Gamepad** | left stick | right trigger | left trigger | X |
| **Steering wheel** | the wheel | pedal | pedal | any button |

The first time you plug in a steering wheel it asks you to press each pedal once, because every wheel numbers them differently. This part has only been tried with a pretend wheel so far.

If it starts to tip, straighten up or slow down and it drops back onto three wheels. Your passengers lean to help.

## The road

There are ghat roads in the south of India with a numbered sign at every hairpin. The one up the [Kolli Hills](https://tamilnadutourism.tn.gov.in/blogs/explore-the-surreal-kolli-hills) in Tamil Nadu has seventy of them, and that's where the number comes from.

This isn't a map of that road. It's made up by [`src/road.js`](src/road.js): about 10 km, climbing 670 metres, with bends you'd take at under 30 km/h. The signs say "hairpin bend" in Tamil and English.

## Why three wheels tip

A car resists tipping with the full width between its wheels. An auto has two wheels at the back and one in the middle at the front, so the line it tips over runs from a back wheel to that front one. The weight sits closer to that line than to the side of a car.

In [`src/auto.js`](src/auto.js), the weight is 56 cm off the ground and 42 cm inside that line. So a wheel lifts when it's pulled sideways at 42 / 56, or 0.75 of its own weight. In a hairpin with a 10 metre radius, that's about 31 km/h.

On a wet road the tyres let go at almost the same point. That's why the bottom of the hill is slippery and the top is tippy.

The tests check that a wheel lifts at exactly that pull and no sooner, that it falls away from the bend, that a careful driver gets all the way up in the dry and the wet, and that a reckless one doesn't.

## What's simplified

- The tyres give sideways grip up to a limit and then slide a little wide. There's no real drifting.
- It tips more slowly than a real one would, so that you get a chance to save it.
- With keys, a full press asks for a bit more turn than the auto can take, not for full lock.
- The sizes and weights are sensible guesses for an auto, not taken from a real model.
- Hit the side and you only lose speed. Tip over and everyone gets out and pushes it back up.

Please don't try this in a real one.

## Run it

```sh
cd seventy-hairpins
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

No build step.

## Credits

[three.js](https://threejs.org) draws it, cut down to the parts used here (MIT). The typefaces are Bungee by David Jonathan Ross and Baloo Thambi 2 by Ek Type, both under the SIL Open Font License. Everything else, the sounds included, is made by the code here. Code is MIT.
