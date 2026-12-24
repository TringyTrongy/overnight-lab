# One Good Driver

**Twenty-two cars, one ring road, and a jam that nobody caused. You're in the white car. Make it disappear.**

[Drive it](https://tringytrongy.github.io/overnight-lab/one-good-driver/). Hold the screen, the mouse button or the space bar to go, and let go to slow down.

![Left: a red spiral winds out from the ring road. Right: the spiral has gone and the rings are yellow](docs/before-after.jpg)

When the jam is gone, the page shows your time. Cars drive clockwise round the road in the middle. Every ring outside it is a moment earlier, and red is where cars were crawling. A jam rolls backwards while the cars drive forwards, so it draws a spiral. When you drive well, the spiral fades out. The white thread is you.

## This really happens

In 2008, Yuki Sugiyama's team put 22 cars on a 230 m circle in Japan and asked everyone to drive at a steady speed. With no lights, no junctions and no accident, a jam appeared and rolled backwards at about 20 km/h.

Later, Raphael Stern, Daniel Work and others did it again on a 260 m circle in Arizona, with one self-driving car among 21 or 22. Once that single car stopped rushing to close gaps, the jam went away. In their best run the whole group used about 40% less fuel ([paper](https://arxiv.org/abs/1705.01693)).

This page is the size of the second experiment, and "Someone patient" uses its control rule.

| | Jam rolls back at | Spread of speeds in the jam | With one patient car |
| --- | --- | --- | --- |
| Real cars | about 20 km/h | 3.3 m/s | 0.6 m/s |
| This page, 20 runs | 18 km/h | 3.3 m/s | 0.7 m/s |

The real spreads are from that paper's experiment A. I tuned the drivers to jam at about the right size and pace. The size of the improvement came out by itself.

## How it works

- **Ordinary drivers** do two things: they aim for the speed that suits the gap ahead, and they match the car in front, more firmly the closer it is. That's an optimal velocity and follow-the-leader model. A pinch of random wandering stands in for attention.
- **Nobody plans the jam.** The cars start evenly spaced and it takes about a minute to grow from nothing. A small slowdown gets a bit bigger with each driver who reacts to it.
- **The patient driver** holds one steady speed and only gives way when the gap gets short. The jam runs into the gap in front of it and has nothing left to feed on.
- **The rings** are one texture, angle by time, wrapped into a circle by a short shader. Without a graphics card it falls back to plain JavaScript.

The model is in [`src/ring.js`](src/ring.js), about 120 lines.

## How far to trust it

- It's one lane with no overtaking. Real roads have both, and lane changes start jams of their own.
- Every ordinary driver here behaves alike. Real people don't.
- One car in 22 is a big share. The experiments say nothing about one car in a thousand.
- In this model the patient car makes the traffic smooth, not faster: the average drops from 23.8 to 23 km/h. In the real experiment's best run, the flow went up by 14%.
- The page runs at twice real speed.

## Run it

```sh
cd one-good-driver
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

No dependencies and no build step. The tests check that the jam forms by itself and rolls backwards at the right pace, that one patient car clears it and a hurried one doesn't, that a person with one pedal can do it too, and that nobody ever hits the car ahead.

## Credits

Typefaces: Shrikhand by Jonny Pinhorn and Anek Latin by Ek Type, both under the SIL Open Font License. Code is MIT.
