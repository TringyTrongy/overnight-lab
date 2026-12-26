# Input

`InputManager` (in `src/input`) implements `InputApi`. One object reads the keyboard and every controller, and hands out driving controls, menu actions and looking around.

## Using it
```ts
const input = new InputManager();
input.load(settings.get().input);                 // anything goes in, damaged parts fall back to defaults
input.setCar({ steerLock, steerRatio, wheelbase }); // optional: tunes keyboard and stick limits to the car
// each drawn frame, before the physics steps
input.poll(dt, speed, slideAngle);                // slideAngle is optional: rad from the nose to the direction of travel, right positive
input.writeControls(vehicle.controls);            // shifts are set once per press
input.ffb.update(ffbInput, dt);                   // also in menus, with paused: true
```
- `look()` gives `yaw` in radians, positive to the LEFT (the world's yaw convention), `pitch` positive up, and `back`. The object is reused.
- `value('steer' | 'throttle' | 'brake' ...)` is what the car gets, after ramps and curves.
- `pressed()` holds for one `poll`. Menu directions and tabs repeat after 0.42 s, then about 12 times a second.
- Call `flushShifts()` when a menu closes, so a paddle pulled in the menu does not shift.
- Call `setImmersive(true)` in VR. The window often loses focus to the headset software, and without this every device is let go.
- Save after changes: `settings.patch({ input: input.save() })`.

Beyond the contract: `removeBinding(action, index)`, `conflictsFor(action)`, `capturing`, `lastConflicts`, `calibrate.progress`, `calibrate.stepId`, `deviceInfo(id)`, `setDeviceRotation(id, degrees)`, `carRotation`, `diagnostics()`, `ACTIONS` (labels and groups for the bindings screen).

## Keyboard
Keys only say on or off, so `keyboard.ts` moves a virtual wheel and pedals. The ramps are solved piece by piece, so the outcome is the same at 20 or 500 frames a second (tested to six decimals).
- Steering winds on in 0.26 to 0.40 s and returns in 0.15 to 0.22 s, both slower at speed.
- The most lock depends on speed: the angle for a 1.3 g corner plus 9.5 degrees of slip. `keyboardAssist` 0 removes the limit, 1 applies it fully.
- The limit opens on the side of a slide, and with help on, letting go of the keys steers into it.
- Throttle jumps to a third, then squeezes. The brake reaches three quarters quickly and the rest slowly.

Keys are ignored in text fields and with Ctrl, Alt or Meta held, unless Ctrl or Alt is itself bound to something. Letting go of Cmd lets go of every key, because macOS does not report the others. Arrows and Space do not scroll the page, but a focused button or slider still gets them. A tap shorter than a frame still counts. Losing focus releases everything, and whatever is still held when it returns must be let go first.

## Pads and wheels
Standard pads share one profile (`std`). Everything else has a profile per model, by USB id. Two identical devices get `#2` and so on. Several devices work at once: the strongest pedal wins, and steering belongs to whichever device was turned last.

**Sleeping axes.** Until a device sends its first report the browser shows every axis as exactly 0. For a pedal that rests at +1 that would be half throttle. An axis counts as asleep, and reads nothing pressed, until its value has been anything but 0. Pedals that are not plugged in never wake.

**Reversed pedals.** If an uncalibrated pedal wakes up already fully pressed, its direction is turned over.

**Steering range.** `steeringRange` is how many degrees the wheel turns, lock to lock, for the car's full lock. The hardware's own rotation is in the profile. If the owner's control panel limits the wheel, set it with `setDeviceRotation`.

**Calibration** walks through: rest, full left, full right, throttle, brake, clutch. It finds the axes by itself, asks again if nothing moved, and writes only at the end. `resetBindings()` keeps the result.

### Default layouts and where they come from
Chromium on Windows and macOS numbers an axis by its HID usage minus 0x30, so X is 0, Rz is 5, the slider is 6 and a hat is 9. ([Chromium source](https://chromium.googlesource.com/chromium/src/+/69.0.3497.67/device/gamepad/raw_input_gamepad_device_win.cc)) The macOS half of that is from memory. On Linux the axes that exist are packed in order.

| Wheel | Throttle, brake, clutch | Source | Confidence |
|---|---|---|---|
| T248, T150, TMX | Rz, Y, slider | [Oversteer](https://github.com/berarma/oversteer) axis handling, [hid-tmff2](https://github.com/Kimplul/hid-tmff2) descriptor | Documented on Linux. On Windows it follows from the rule above, not seen on a real wheel. |
| T300, TX, TS-XW, TS-PC, T500 | Rz, Y, slider (Linux driver: Z, Rz, Y) | Linux: hid-tmff2. Windows: carried over from the family. | Windows is a guess |
| G29 | Z, Rz, Y | Oversteer | Known |
| G920, G923 Xbox | Y, Z, Rz | Oversteer | Known |
| Unknown wheel | by axis count | none | Guess, asks for calibration |

Pedals read +1 released and -1 pressed. **Button numbers are from memory and are guesses for Thrustmaster wheels, apart from the paddles (1 left, 2 right), which are only likely.** The screen where bindings are edited fixes any of it.

## Checked and not checked
Tests use made-up Gamepad objects. No real controller has been used with this code. Firefox numbers axes in its own way, so wheels there need calibration.
Try things out in `dev/input-lab.html` (`?demo` plays a made-up T248).
