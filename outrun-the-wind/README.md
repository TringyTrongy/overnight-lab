# Outrun the Wind

**A cart with no engine, blown along by the wind, that goes nearly three times as fast as the wind.**

[Race it against a balloon](https://tringytrongy.github.io/overnight-lab/outrun-the-wind/). The balloon drifts with the wind, so it can only ever go as fast as the wind. You have one lever, which sets the angle of the propeller blades.

![An orange three-wheeled cart with a tall propeller speeds across a dry lake, with 2.7 times the wind written in the sky and a balloon falling behind](docs/card.jpg)

Watch the streamer on the cart. At first it blows forwards. When you match the wind it hangs limp and the dust around you stands still. Then it flips, and you're driving into a headwind made by outrunning the wind that drives you.

## It's real

- In July 2010 a cart called Blackbird averaged 27.7 mph straight downwind in a 10.0 mph wind, on El Mirage dry lake in California. That's 2.8 times the wind. [The record report](https://v1.nalsa.org/BlackBirdDDWSR/NALSA%20Submision%20report.pdf) is public.
- In 2021 the physicist Alexander Kusenko bet the YouTuber Derek Muller $10,000 that it couldn't be so. [He lost](https://www.sciencealert.com/a-youtuber-just-won-10-000-from-a-scientist-in-a-crazy-bet-over-the-laws-of-physics).

## Why it works

Above the speed of the wind, the wind doesn't turn the propeller. The wheels do, through a chain. The ground takes power out at the wheels at a high speed, and the propeller spends it on air that's moving past much more slowly. The same power gives more push at a lower speed, so the propeller pushes forward harder than the wheels drag back.

The energy still comes from the wind. Behind the cart, the air moves more slowly than before. In still air the cart just slows down.

The reel of thread on the page works the same way, and you can try it at home. Pull the thread from under the axle, and the reel rolls towards your hand faster than your hand moves.

## What's in the model

[`src/cart.js`](src/cart.js) splits each blade into nine pieces and works out the push on each one from its angle to the air, along with how much the propeller speeds that air up. The chain, the tyres and the cart's own drag take their share.

| | |
| --- | --- |
| From the record report | Propeller 17.5 ft across, 650 lb, drag of the body, a 10 mph wind |
| Chosen by me, as I found no figures | Width of the blades, gearing, losses in the chain, rolling resistance |

I set the second group so that a perfect run tops out at Blackbird's 2.8. So the top speed isn't a prediction. What the model shows by itself is that the cart starts from rest, passes the wind and keeps pulling, with nothing but ordinary propeller theory.

The tests check that the energy adds up to within 0.2%, that the cart never speeds up without wind, that the wheels drive the propeller above wind speed, and that a hovering propeller matches the textbook.

## What's simplified

- The wind is perfectly steady, and the same at every height. The lake is flat and the cart only goes straight.
- Below the speed of the wind the propeller sits in its own churned-up air. The model uses an old rule of thumb there, so the first half minute is the roughest part.
- Time runs ten times faster. The propeller and wheels are drawn slower than they'd turn, or you'd see only a blur.
- The cart is my own drawing. It isn't a copy of Blackbird.

## Run it

```sh
cd outrun-the-wind
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

There's no build step. `vendor/three.js` is [three.js](https://threejs.org) 0.188 cut down to the parts used here; `vendor/three.entry.js` lists them, for any bundler.

## Credits

three.js, MIT. The typeface is Anybody by Etcetera Type Company, under the SIL Open Font License. Code is MIT.
