# core/ — shared contract (everyone)

The only shared code. Change it in small commits and tell the team.

- `signals.ts`: the list of signals. **Adding a signal = one line.** Every value is a number from 0 to 1.
- `signalBus.ts`:
  - `setSignal(name, v)`: data writes
  - `getSignal(name)`: audio and visuals read (smoothed, cheap, call it every frame)
  - `overrideSignal(name, v | null)`: debug panel
  - `useSignal(name)`: React hook for UI

Rule: `audio/`, `visuals/` and `ui/` never import from `data/`. Everything goes through the bus.

## Traffic lights (event-based)

- `traffic.ts`: one entry per traffic light plus phase-change events.
  - `setTrafficSignals(list)`: data registers the known lights (id, lon/lat, kind, last phase)
  - `emitPhaseChange({ id, phase, prev, ts })`: data publishes each change (live, mock or replay, same call)
  - `onPhaseChange(cb)`: audio and visuals react to changes
  - `getTrafficSignals()`, `getSignalById(id)`, `onSignalsChanged(cb)`
  - Raw TLD state values are decoded to `Phase` before they reach this bus.
- `cars.ts`: car counting stations (~830 infrared detectors), latest 5-minute vehicle count each.
  - `setCarCounters(list)`: data writes (merged by id), `getCarCounters()`, `onCarsChanged(cb)`
  - `carLoad(count)`: raw count to 0..1 (sqrt, full at `CAR_COUNT_FULL` = 250)
- `app.ts`: app lifecycle. `emitEnter()` (ui, when the splash exits), `onEnter(cb)` (e.g. visuals zoom the map in).
- `viewport.ts`: what the map shows, written by visuals.
  - `viewport.getState()` / `viewport.subscribe(fn)` outside React, `useViewport(selector)` in React
  - `visibleIds`: lights on screen (data subscribes to these), `audible`: zoomed in enough and at most `MAX_AUDIBLE` visible
  - `screenPosition(lon, lat)`: normalized -1..1 screen position (for pan and distance-to-center volume)
