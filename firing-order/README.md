# Firing Order

**Every engine is a rhythm, played too fast to count.**

[Start one](https://tringytrongy.github.io/overnight-lab/firing-order/) with the sound on. Slow a V8 down until you can count its bangs, then speed it up until they turn into a note. Then move the bangs and build an engine nobody has made.

![A dial with eight red and blue dots, and two heat-tinted exhaust pipes swelling as each puff of gas goes by](docs/card.jpg)

A four-stroke engine repeats itself every two turns of the crank. Once round the dial is those two turns, each dot is a cylinder firing, and its colour says which exhaust pipe it goes to. Drag a dot to move it. Tap it to send it to the other pipe. The address bar keeps your engine, so you can share it.

## Why a V8 burbles

Two V8s can fire just as evenly, eight bangs spaced 90 degrees apart, and still sound nothing alike. What differs is how the bangs are dealt to the two pipes.

| | Gaps in one pipe | What you hear |
| --- | --- | --- |
| Crossplane V8, firing 1-8-4-3-6-5-7-2 | 270, 180, 90, 180 | A slow, lumpy beat under the note |
| Flat-plane V8 | 180, 180, 180, 180 | One clean note |

It shows up in measurements of the sound this page makes. At 3,000 rpm, the slow beats in one crossplane pipe are about as strong as its main note. In a flat-plane pipe they're more than 18 dB weaker.

## How the sound is made

There are no recordings. Each bang is a short puff of gas with a steep front and some hiss. It goes down a header pipe of its own length into one of two exhaust pipes. The pipe is a loop: the puff runs to the open end, partly bounces back upside down, and returns. That gives the exhaust its pitch and boom. A silencer takes off the top, two resonances add body, and a small courtyard adds echoes. You're standing behind the car, a little nearer to the left pipe.

It runs in an AudioWorklet and is about 200 lines: [`src/engine.js`](src/engine.js).

## How far to trust it

- The timing is real. The firing gaps are the real ones for each layout, and the rhythm and the low notes follow from them.
- The tone is a sketch. Real engines add intake roar, valve gear, gears and turbos, and every exhaust is shaped differently. No pipe here is a measured one.
- Below about 1,700 rpm each bang keeps its length, so that you hear a clean beat. A real engine turned that slowly would mostly wheeze.
- Above 100 rpm the picture is slowed down, because no screen could show it. The sound isn't.
- The volume is evened out, so a single is as loud as a V12.

## Run it

```sh
cd firing-order
python3 -m http.server 8000     # then open http://localhost:8000
npm test
```

No dependencies and no build step.

## Credits

The typeface is Archivo by Omnibus-Type, under the SIL Open Font License. Code is MIT.
