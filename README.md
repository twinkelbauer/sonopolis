# Streetlight Symphony

*Hamburg, as sound.*

Hamburg's ~20k traffic lights, live, on a dark map, and every phase change becomes music. Pan and zoom to choose what you hear: the lights near the screen center ring as bells, plucks and bass notes in a shared harmony, and car counts, light activity and map position drive the knobs of an Ableton-style device rack.

## Run it

Needs Node 22.12+ (`.nvmrc`) and, for live data, Go.

```bash
npm install
cd server && go run .   # backend on :8080 (live traffic lights + car counts)
npm run dev             # http://localhost:5173, proxies /api to the backend
```

| Command | Does |
|---|---|
| `npm run dev` | Vite dev server. `npm run dev -- --no-map --no-data` switches parts off (`map`, `data`, `debug`, `rack`) |
| `npm run dev:docker` | same in Docker (frontend + backend), syncs/restarts on file changes |
| `npm run start:docker` | release build (nginx + backend) for demos: http://localhost:5173 |
| `npm run check:images` | base images and GitHub Actions are pinned to digests / commit SHAs (also a pre-commit hook and CI job) |
| `npm run typecheck` | run before every push |
| `npm run build` | typecheck + production build |
| `npm run faust` | compile `src/audio/faust/dsp/*.dsp` to WASM (commit the output) |

Dependencies reinstall themselves after a pull when `package.json` or the lockfile changed (git hooks in `.githooks/`).

### URL flags

- `?source=fake`: fake lights and car counters around the Rathaus, no backend needed
- `?nomap`, `?nodata`, `?nodebug`, `?norack`: switch parts off in one tab
- `?debug=true`: show the listening-focus rings on the map
- `#rack=…`: a shared rack (the "Share" button in the rack creates these)

## How it fits together

```
Hamburg TLD (MQTT) + SensorThings ─► server/ (Go) ─► /api/ws ─► src/data ─► src/core ─┬─► src/audio   (Tone.js + Faust worklets)
                                                                                       └─► src/visuals (MapLibre + deck.gl + three.js)
```

| Folder | Does | Docs |
|---|---|---|
| `server/` | Go backend: ingests the traffic-light firehose and car counts, serves `docs/api/openapi.yaml` + a WebSocket | [server/README.md](server/README.md) |
| `src/data/` | subscribes to the backend for the current viewport, decodes phases, writes the bus | [src/data/README.md](src/data/README.md) |
| `src/core/` | shared contract: signals, traffic-light events, car counts, viewport. Change carefully | [src/core/README.md](src/core/README.md) |
| `src/audio/` | device rack, presets, modulators, shared harmony, Faust devices | [src/audio/README.md](src/audio/README.md) |
| `src/visuals/` | dark map, glowing lights, pulses, long-exposure traffic flow | [src/visuals/README.md](src/visuals/README.md) |
| `src/ui/` | splash screen, debug panels, legal, easter egg | [src/ui/README.md](src/ui/README.md) |
| `docs/` | API spec, planning notes and decisions | [docs/README.md](docs/README.md) |

Areas only talk through `src/core/`, so nobody waits on anybody:

- No backend running? Use `?source=fake`. Every bus signal is mocked until a real source exists.
- Need a specific value? Open the debug panel (top right), turn on `<signal> override` and drag the slider.
- New voice, device or layer? Add one line to the folder's own `index`. `App.tsx` stays untouched.

## Signals

Continuous values on the bus (`src/core/signals.ts`), all 0..1. In the rack they are available as `bus:` sources on a Signal modulator.

| Name | Meaning (0 → 1) |
|---|---|
| `traffic` | empty → rush hour |
| `waterLevel` | low → high tide |
| `airQuality` | clean → bad |
| `bikes` | none → busy |

Traffic lights and car counts are event-based instead: `src/core/traffic.ts` (phase changes per light), `src/core/cars.ts` (5-min counts per station) and `src/core/viewport.ts` (what the map shows).

## Deploying

Push an annotated tag named after a rare animal on `main` (see `CLAUDE.md`). The release image serves on port 5173.

Base images are pinned by digest, so a commit always builds the same image. Dependabot bumps the digests weekly; `node scripts/image-pins.mjs update` does it on demand.

Stack: Vite 8 · React 19 · TypeScript 7 · MapLibre GL 5 + react-map-gl · deck.gl 9 · three.js · Tone.js · Faust (faustwasm) · zustand · leva · Go.
