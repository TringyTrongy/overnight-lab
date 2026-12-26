# Contact Patch

**[Play it](https://tringytrongy.github.io/overnight-lab/contact-patch/)** in a desktop browser with WebGL 2.

![From the driver's seat](public/cover.jpg)

A racing simulator that runs in a browser tab. No install, no server, no downloaded models or sounds: the cars, circuits, scenery and engine notes are all made by code when the page loads.

The name is the four palm-sized pieces of rubber that decide everything in a car. The physics starts there, and so does the display.

## What is in it
- **Physics at 500 steps a second.** Magic Formula tyres with load sensitivity, combined slip, relaxation, heat across the tread, pressure and wear. Suspension with anti-roll bars, bump stops and geometric load paths. Ground effect and slipstream. Engine, clutch, gearbox and limited-slip differential. Brake heat, fuel, damage, rain and a drying road.
- **Eleven invented cars** from a front-wheel drive club hatch to a formula car, with a full garage.
- **Seven original circuits** with rubber, kerbs, run-off, pit lanes and weather, and a **track editor** with share codes and test drives.
- **Rivals that drive the same car you do.** The game solves a racing line for lap time, and computer drivers follow it with steering, pedals and gears only. They use the tow, attack, defend, and leave you a car's width.
- **Race against rivals, time trial with ghosts, and a career** of seven seasons with money, upgrades, repairs and rivals who remember.
- **Telemetry** that compares laps by distance and says in one line where the time went. **Replays** with trackside cameras.
- **Keyboard, gamepad, steering wheel, VR headset** (WebXR).

## Run it
```
npm install
npm run dev        # http://localhost:5173
npm test           # about 1,200 checks
npm run build      # static files in dist/, works from any folder
```

## What has and has not been proven
Everything here was built and tested on a machine with no graphics card, no speakers, no wheel and no headset.
- Tests cover the physics against published ranges for each class of car, all 77 car and circuit pairs driven clean by the computer drivers, race rules, storage and hostile share codes.
- **Frame rate on a real graphics card has not been measured.** Medium draws about 240 calls and 670,000 triangles with 12 cars in view.
- **Nobody has listened to the sound.** It was tuned from spectra and levels.
- **No real wheel, pad or headset has been connected.** True force feedback for the Thrustmaster T248 is experimental, off by default and capped. Windows may refuse it. See `docs/force-feedback.md`.
- Tyre figures are typical values, not a fit to a real tyre.

## How it is put together
`docs/ARCHITECTURE.md` is the map. Each part has its own page in `docs/`.

Cars, makers, circuits, sponsors and drivers are invented. three.js (MIT) draws the picture and Saira (OFL) is the typeface; see `public/licences.txt`.
