# core/ — shared contract (everyone)

The only shared code. Change it in small commits and tell the team.

- `signals.ts`: the list of signals. **Adding a signal = one line.** Every value is a number from 0 to 1.
- `signalBus.ts`:
  - `setSignal(name, v)`: data writes
  - `getSignal(name)`: audio and visuals read (smoothed, cheap, call it every frame)
  - `overrideSignal(name, v | null)`: debug panel
  - `useSignal(name)`: React hook for UI

Rule: `audio/`, `visuals/` and `ui/` never import from `data/`. Everything goes through the bus.
