# Circuits

All circuits are invented: places, names and layouts. Data is in `src/track/library/`, one file each, collected in `src/track/library.ts` (`TRACKS`, `trackById`).

| id | Name | Theme | Length | Corners | Height | What it asks of a driver |
|---|---|---|---|---|---|---|
| `thistledown` | Thistledown Proving Ground | forest | 1.85 km | 6 | 2 m | One lesson per corner, flat, nothing solid near the road. Start here. |
| `saltmarrow` | Saltmarrow Head | coast | 4.08 km | 12 | 28 m | Rhythm: each sweeper sets up the next, then a 170 degree right round a lighthouse straight into the tightest corner. |
| `zafraan` | Zafraan International | desert | 5.02 km | 10 | 12 m | Late braking from top speed at Falcon and Well, wide tarmac runoff, night by default. |
| `arvenna` | Arvenna | alpine | 2.39 km | 11 | 38 m | Camber: Trough and Waterfall hold the car up, Meadow, Off Camber and Cowbell tip it off. |
| `kestrelquay` | Kestrel Quay | city | 3.78 km | 12 | 5 m | Right angles 1.6 m from concrete, then flat out round the harbour (310 m radius) into a chicane. |
| `varnholt` | Varnholt Ring | forest | 6.11 km | 16 | 45 m | Commitment: blind crests before fast corners. Cars go light over the crest before Blind Brow. |
| `panimalai` | Panimalai Ghat | teahills | 4.45 km | 17 | 116 m | Hairpins stacked up a 9 percent slope, a ridge, and a fast fall to the longest corner. |

Lap estimates, passing places and radii: `node tools/track-report.mjs [file] --corners`. Pictures: `dev/track-gallery.html` (`?id=`, `&zoom=4&s=1200`), or `tools/track-shots.sh [id]`.

On `saltmarrow` the terrain base is below zero, so the land falls away to a sea at height 0 all round the island. No road is lower than 10 m.

## Drawing a circuit (`layout.ts`)
A circuit is a list of corners in driving order: `turn('R', x, z, radius)` is a circle to drive round, `bend(x, z, radius)` rounds off the point where two straights meet. The straights are the tangents between them, so the lap always closes. Entry and exit of every corner are eased, then the straights are nudged (by about a metre in all) to close the loop exactly. `y` gives the height in the corner, `rise` adds heights along the straight after it, and vertical curves join the grades. Runoff, barriers and names hang on the corners. `buildLayout` throws a `LayoutError` that says which corner is in the way.

## Checking and sharing
- `validateTrack(anything): TrackIssue[]` never throws. No `error` means the circuit can be raced. Each issue has plain text, a place `s` and the nearest control `point`. Codes: `shape range points length radius wobble grade width crest dip crossing gap grid sectors pit`.
- `sanitizeTrack(unknown): TrackDef` clamps numbers, cleans text, drops unknown fields, and throws a `TrackError` (message meant for the player) if there is no circuit in the input.
- `encodeTrack(def): string`, `decodeTrack(code): TrackDef`, both synchronous. Codes look like `CP1.` plus letters, digits, `-` and `_`, 0.9 to 2.2 thousand characters for the built-in circuits, and carry a checksum. Rounding: positions 2 mm, widths 1 cm, banking 0.1 degree, places 0.001 of a point, pit speed 1 km/h. `decodeTrack` also finds a code inside a link or message. Run `validateTrack` on the result before racing on it.

## Drawing the map (`draw2d.ts`)
- `drawTrackMap(ctx, track, opts): MapView`. `style: 'line'` is the clean ribbon for the HUD and menus, `'full'` shows everything. `rotation: 'auto'` fills the frame. `colourAt(s)` colours the ribbon.
- `viewX(view, x, z)`, `viewY(view, x, z)` place a car on the map; `unview(view, px, py)` goes back for the editor; `fitTrack` gives the view without drawing. Draw the map once to an offscreen canvas and only move the dots.
- `drawTrackProfile(ctx, track, { kind: 'elevation' | 'curvature', x, y, w, h, cursor? })`.

`stats.ts` has `trackStats(track)` (length, corners, height, rough lap time) and `brakingZones(track)`. Its speeds come from a point-mass guess at a GT car on the centreline: good for comparing layouts, not for setting lap targets.
