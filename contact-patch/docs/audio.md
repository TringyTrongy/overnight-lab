# Sound

Everything is computed while it plays: no samples, no downloads. Two files go to the browser's audio thread as one bundle of about 38 kB.

```
page thread                                   audio thread
AudioEngine ── AudioScene ── one frame ─────▶ Mixer (cp-mixer) ─ near mix ───────────────┐
 (context,      snapshots,    (Float32Array    ├ followed car: engine, whine, chassis     ├▶ Master (cp-master) ─▶ out
  panners)      listener,      + one-shots)    ├ followed car seen from outside ─ panner ─┤   compressor, limiter
                events                         ├ 6 opponents ───────────────── 6 panners ─┤
                                               └ interface sounds ────────────────────────┘
```

| File | What |
|---|---|
| `engine.ts` | `AudioEngine`: context, first gesture, panners. The only file with Web Audio |
| `scene.ts` | snapshot + listener + events → frame. Camera mixes, distance, choice of opponents |
| `voice.ts` | data sheet (`CarSpec`) → layout and voice numbers |
| `dsp/engine.ts` | combustion, electric drive, turbo and gears, the light opponent voice, level calibration |
| `dsp/chassis.ts` | tyres per surface, kerbs, wind, rain, scrape, crowd |
| `dsp/shots.ts` | impacts, clunks, beeps, interface sounds |
| `dsp/mixer.ts`, `dsp/master.ts` | mixing, travel time and Doppler; compressor and limiter |
| `offline.ts` | runs all of it in Node (tests and tools only) |

## Using it
```ts
import { AudioEngine } from '../audio';
const audio = new AudioEngine({ quality: 'high' });  // 'high' = HRTF, 'low' = stereo panning. Starts itself on the first click or key
audio.setSettings(settings.audio);
audio.setCars(entries.map(e => spec(e.carId)));       // snapshot order; about 10 ms per car model the first time, so call it while loading
audio.setCrowd([{ x, y, z, size: 1 }]);               // optional, grandstands
audio.update({ listener: { pos, forward, up, vel }, camera, focus, snaps, carCount, events, env, dt, paused }); // once per drawn frame
audio.reset();                                        // after a restart or a jump in a replay
audio.ui('select');                                   // also while paused
audio.suspend(); audio.resume();                      // hidden tab
audio.dispose();
```
- `listener` is the drawn camera; `vel` its velocity (needed for Doppler). `focus` is the followed car or -1.
- `events` must be the same list the renderer gets: everything since the last frame, once.
- Keep calling `update` while paused with `paused: true`. If calls stop, the sound fades out after 0.4 s.
- `state` says `waiting`, `loading`, `running`, `suspended`, `failed` or `disposed`; `meter` has the gain reduction in dB.

## How a voice is made
Each combustion is a pressure pulse placed on the crank angle. Pulses of one bank run through a header and a tailpipe (delay lines with reflecting ends), saturate as hot gas does, and radiate. Firing intervals per bank, header lengths and small differences between cylinders give each layout its character. Load makes pulses steeper and lets more treble through.

`CarSpec` has only a cylinder count, so the layout is inferred: a six is flat if the car is tail-heavy (`frontWeight` under 0.44), a V6 in prototypes and single-seaters, otherwise straight; an eight is flat-plane above 7900 rpm or in prototypes and single-seaters, otherwise cross-plane. Small fixed differences come from the car's id. `calibrate` measures each voice and sets its gain, so new cars need no tuning by hand.

To change a character: `BASE` (per layout) and `CLASS` (per class) in `voice.ts`. To change a balance: `CAMERA_MIX` in `scene.ts`.

## Checking it
- `npx vitest run tests/audio-engine.test.ts tests/audio-mix.test.ts`
- `node tools/audio-measure.mjs [--cpu]`: harmonics, levels, aliasing, cost
- `node tools/audio-spectrogram.mjs shots/audio [--wav] [--car gt-v8] [--camera cockpit]`: pictures, and WAV files to listen to
- `node tools/audio-browser.mjs [--build]`: the real worklet in Chromium, from the dev server or from a production build
- `dev/audio-lab.html`: listening bench with sliders

## Known limits
- **Nobody has listened to it.** It was tuned from spectra and numbers. Expect to adjust timbre and balance by ear.
- The snapshot does not say which kind of kerb a wheel is on, so flat kerbs drum like ripple kerbs. Tyre compound is not in it either: slicks and road tyres are told apart by the car's compound list.
- Slow motion in replays keeps the pitch of the engine.
- Only the followed car has gear whine, crackle detail, kerb and shift sounds. Opponents share a simpler voice, and cars beyond the nearest six are silent.
- Hearing distance ends at 330 m. There is no occlusion by hills or buildings.
