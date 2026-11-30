# Sonopolis

Hamburg open data → granular/ambient synths + 3D visuals.

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck  # run before pushing
```

## Who works where

| Folder | Owner | Does |
|---|---|---|
| `src/data/` | Data | fetch Hamburg feeds, normalize to 0..1, `setSignal()` |
| `src/audio/` | Audio | Tone.js voices + FX, read `getSignal()` |
| `src/visuals/` | Visuals | R3F scene, layers, post FX, read `getSignal()` |
| `src/ui/` | UI | enter screen, overlay, debug panel |
| `src/core/` | everyone | signal bus contract, change carefully |

Teams only talk through **signals** (`src/core/signals.ts`). Nobody waits on anybody:

- Data isn't ready? Every signal is mocked by default.
- Need a specific value? Open the debug panel (top right), turn on `<signal> override` and drag the slider.
- New voice or layer? Add one line to the folder's own `index`. `App.tsx` stays untouched.

## Signals

| Name | Meaning (0 → 1) | Audio | Visuals |
|---|---|---|---|
| `traffic` | empty → rush hour | grain density/size | spin speed |
| `waterLevel` | low → high tide | filter cutoff | wave height |
| `airQuality` | clean → bad | detune | color cyan → orange |
| `bikes` | none → busy | playback rate, delay feedback | particle size |

Stack: Vite 5 · React 18 · three.js / React Three Fiber · @react-three/postprocessing · Tone.js · leva. Node 18+.
