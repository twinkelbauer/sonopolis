# Streetlight Symphony

*Hamburg, as sound.*

Hamburg open data → granular/ambient synths + a live map of Hamburg's traffic lights.

```bash
npm install
npm run dev        # http://localhost:5173
npm run dev:docker   # same, in Docker; syncs/restarts on file changes
npm run start:docker # release build (nginx + backend) for demos: http://localhost:5173
npm run typecheck  # run before pushing
```

## Who works where

| Folder | Owner | Does |
|---|---|---|
| `src/data/` | Data | fetch Hamburg feeds, normalize to 0..1, `setSignal()` |
| `src/audio/` | Audio | Tone.js voices + FX, read `getSignal()` |
| `src/visuals/` | Visuals | MapLibre map + deck.gl layers, react to `onPhaseChange()`, publish the viewport |
| `src/ui/` | UI | enter screen, overlay, debug panel |
| `src/core/` | everyone | signal bus contract, change carefully |

Teams only talk through **signals** (`src/core/signals.ts`). Nobody waits on anybody:

- Data isn't ready? Every signal is mocked by default.
- Need a specific value? Open the debug panel (top right), turn on `<signal> override` and drag the slider.
- New voice or layer? Add one line to the folder's own `index`. `App.tsx` stays untouched.

## Signals

| Name | Meaning (0 → 1) | Audio |
|---|---|---|
| `traffic` | empty → rush hour | grain density/size |
| `waterLevel` | low → high tide | filter cutoff |
| `airQuality` | clean → bad | detune |
| `bikes` | none → busy | playback rate, delay feedback |

Traffic lights are separate, event-based: `src/core/traffic.ts` (phase changes per light) and `src/core/viewport.ts` (what the map shows). See `src/core/README.md`.

Stack: Vite 5 · React 18 · MapLibre GL 5 + react-map-gl · deck.gl 9 · zustand · Tone.js · leva. Node 18+.
