# Force feedback

**No real wheel has been driven by this code.** It was written from documentation and tested against simulated devices. It is off until the player switches on `ffbEnabled` and connects the wheel.

## What the T248 owner should expect
The wheel may well refuse, most likely on Windows. Every force message of the T300 family travels in HID report 0x60. The Linux driver replaces the wheel’s own descriptor, and its comment on this report reads "prev 10". I take that to mean the wheel itself lists 0x0A and not 0x60.
- **Linux:** the browser passes reports that the descriptor does not list, so this can work. The wheel must already be out of its start-up mode (USB id `044f:b696`, not `b65d`).
- **Windows:** Chromium itself allows the write ([its checks](https://chromium.googlesource.com/chromium/src/+/256e7a4929a60f8ad33d2b8c154034af3371a40a/services/device/hid/hid_connection.cc) look only at length, blocked reports and whether ids are used at all). I expect the Windows HID driver to reject an unlisted report. That is my understanding of Windows, not something I found written down. Thrustmaster's driver may change the picture in either direction.

If it is refused, `status` becomes `unsupported`, `message` says why, and steering and pedals carry on. Then open `dev/input-lab.html`, connect, and send back the diagnostics text: it shows which reports the wheel really lists. If Windows does block it, the way forward is a small helper program on the PC that talks DirectInput and listens to the game on localhost.

## Three layers
1. **Rumble** for pads, `ffb/rumble.ts`: `dual-rumble`, and `trigger-rumble` where offered. Kerbs and hits on the heavy motor, road and sliding on the light one, front slip under braking on the left trigger. Each effect lasts 110 ms and is renewed, so it ends by itself.
2. **USB standard (PID)**, `ffb/pid.ts`: for wheels with usage page 0x0F. Reports are laid out from the device's own descriptor.
3. **Thrustmaster**, `ffb/thrustmaster.ts`: T248, T300, TX, TS-XW, TS-PC. The T150 and TMX speak another protocol and are not supported. Neither are Logitech wheels.

If a device offers PID, that is used first.

## The signal
`ffb/signal.ts` turns `FfbInput` into -1..1, right positive: torque divided by 14 N m (`setTorqueReference`), plus road, kerb, slide and knock, times strength, soft clipping, minimum force, damping, centring when parked and the soft lock.
- `ffb.sample(torque)` once per physics step is better than one value per frame. Samples go through a 70 Hz second-order low-pass and are played back in real time, about one frame late. Without it, `steerTorque` from `update` is used and smoothed.
- `roadShake`, `kerb` and `impact` are read as 0..1. `slipFront` is combined slip, 1 at the limit.
- `ffb.clip` is the clip meter, `ffb.force` the force sent. `ffb.pulse('shift' | 'impact', 0..1)` adds a knock.
- Soft lock: nothing inside the range, full force 12 degrees past it.

## Safety
| Measure | Value |
|---|---|
| Hard cap, whatever the settings | 80 % |
| Cap until the direction test has passed, and whenever the game cannot see the wheel's angle | 25 % |
| Fastest change | zero to cap in about 35 ms (much slower before the test) |
| Fade-in after every start, pause or fault | 2.5 s |
| Frames stop | fades out after 150 ms |
| Pause, lost focus | fades to zero in about 35 ms, then stop |
| Page hidden or closed | zero and stop written at once |
| Browser dies | effects last 1 s on the wheel and are restarted every 0.4 s, so they should run out |
| Wheel spinning over 1400 degrees/s with the motor pushing it | let go for 1.5 s, switched off after three times |
| Five failed writes in a row, or one that is never answered (0.25 to 0.5 s) | stop written, switched off |
| Any NaN or infinity | counts as 0 |

**The direction test** (`ffb.test()`) nudges the wheel right then left, from 12 % up to 33 % until it moves 5 degrees. If it moves the wrong way the sign is turned round and remembered. Until it passes, nothing that reacts to the wheel's own position is used, because a spring with the wrong sign pushes the wheel away instead of holding it.

Writes never queue: one under way, and only the newest value waits. PID runs every 4 ms, Thrustmaster every 8 ms, the pace of the Linux driver.

## Thrustmaster messages
Report 0x60, 63 bytes after the id (31 for the T300 in PS4 mode), low byte first, the rest zero. Slots count from 1.

| Bytes | Meaning | Status |
|---|---|---|
| `01 04`, `01 05` | open (T300: only `01 05`) | Linux driver |
| `01 05`, `01 00` | close (T300: only `01 00`) | Linux driver |
| `02 gg` | gain, 0 to FF | capture notes and driver |
| `08 04 01 00`, `08 03 00 00` | own centring spring off | driver, second half also in captures |
| `08 11 lo hi` | rotation, 60 per degree | captures and driver |
| `00 id 6a level(2) envelope(8) 00 4f ms(2) 00 00 delay(2) 00 ff ff` | new constant force | captures and driver |
| `00 id 0a level(2)` | change the level, ±16381 | captures. The Linux driver sends a longer form. |
| `00 id 89 41 count(2)` | play, 0 is for ever | captures and driver |
| `00 id 89 00` | stop and forget | captures and driver |
| reports 0x42 and 0x0A, seven messages | wake-up for all but the T300 | driver only, meaning unknown. Failure is ignored. |

**Guesses of mine:** that a 1 s effect can be replayed while it runs without a bump (if there is a tick about twice a second, this is it: raise `EFFECT_MS`), that positive level means right (the test settles it), and that no pause is needed between set-up messages. The wheel's damper is not used: the notes give damper, friction and inertia the same type number. Damping is computed here instead. The centring spring stays off after closing, until the wheel is plugged in again or its driver sets it.

## PID messages
Set-up order: reset, actuators on, ask for a slot, gain, set effect, zero force, start. A damper is added if the wheel has one. The report meanings are from the USB document. That direction 90 degrees is the steering axis is common practice, and the test catches it if reversed. Wheels that describe force without a sign are refused.

## Sources
Read for facts, no code copied:
- [hid-tmff2](https://github.com/Kimplul/hid-tmff2) (GPL): `docs/FFBEFFECTS.md` with USB captures, and the T248 and T300 sources for ids, ranges and order
- [hid-tminit](https://github.com/Kimplul/hid-tminit): start-up mode and model switch, which needs a USB control request that WebHID cannot send
- [USB PID 1.01](https://usb.org/sites/default/files/pid1_01.pdf)
- [WebHID draft and blocklist](https://github.com/WICG/webhid): joysticks and wheels are not blocked
