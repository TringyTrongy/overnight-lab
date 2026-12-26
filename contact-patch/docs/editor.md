# Track editor

`createEditor(root, app)` in `src/ui/editor/index.ts` fills `root` and returns `{ update(dt), handle(action), dispose() }` (plus `core` and `plan` for tests). Test page: `dev/editor-main.html` (`?fresh` clears this browser's drafts, `?track=<id>` opens a copy of a built-in circuit).

## Files
| File | What it is | DOM |
|---|---|---|
| `doc.ts` | Every edit as a pure function `TrackDef -> TrackDef` | no |
| `history.ts` | Undo and redo over immutable states | no |
| `shape.ts` | Fast centreline sampler for drawing and hit tests, crossings, tightness | no |
| `fit.ts` | Freehand stroke to circuit, redraw a section, fewer points, easing corners | no |
| `checks.ts` | `validateTrack` results in place, and the one-click repairs | no |
| `core.ts` | State: document, selection, tool, view, derived geometry | no |
| `plan.ts`, `profile.ts` | Map and height canvases with their pointer handling | yes |
| `panel.ts`, `index.ts` | Side panel, bars, dialogs, keys, saving, test drive | yes |
| `lap.worker.ts`, `check.worker.ts` | Racing line and inspection off the page | worker |
| `drafts.ts` | Drafts in `localStorage` (`contact-patch.editor.drafts`, newest eight) | storage only |

## The document
- States are never changed in place, so undo returns the very same object. Steps share whatever did not change; the oldest go when the estimate passes 24 MB.
- A drag is `preview(...)` many times and one `commit(label)`. Sliders, typing and arrow keys join into one step when they follow within 0.9 s.
- `replaceSpan(def, a, b, mids)` is the one structural edit: inserting, deleting and redrawing are all calls to it. Positions (`u`) inside the span keep their share of its arc length, positions elsewhere keep their points. That is what holds kerbs in place.
- Ranges live on a loop. `to < from` wraps, `to === from` is the whole lap. `subtract`, `clip` and `paint` are the only code that cuts them.
- Turning the direction round and untangling a crossing swap sides, widths and banking with the points.

## Drawing speed
While something is dragged only `Shape` is rebuilt (about 1 ms for 6 km). Automatic kerbs and barrier distances come from the last full `TrackModel`, stored by `u`, so they ride along. The full model is rebuilt once after the drag, the inspection and the racing line run in workers.

## Leaving and coming back
The session (history, selection, view, tool) is kept in the module. `Test drive` calls `app.start(...)`, then asks the frame for the `hud` screen with a `ui-go` event. When the editor is created again it continues where it was. After a page reload the draft is offered under Open.

## Input
Keys are listed under Help in the editor. With a gamepad the map is one control: left and right step through the points, choose picks a point up, directions move it, choose drops it, back puts it back. `handle` returns false for anything the frame should do itself (moving focus, going back).
