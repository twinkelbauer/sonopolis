# Frontend stack plan (drafted 2026-11-30)

Plan for the browser side of the traffic light synth described in [base-concept.md](base-concept.md). The backend (traffic light abstraction, database, shielding us from TLD rate limits and dropped messages) is owned by someone else; this doc only defines what the frontend expects from it.

## Key realization: the scaffold does not fit the concept yet

The current scaffold is an ambient 3D scene (React Three Fiber) driven by a handful of continuous 0..1 signals (`traffic`, `waterLevel`, ...). The concept is different in two ways:

1. **The view is a 2D map**, not a 3D scene. The map viewport is the instrument.
2. **The data is discrete events from hundreds of individual signals**, not a few smoothed scalars. A note plays at the exact moment one specific light changes phase.

So the stack change is mostly about the map library and a second, event-based contract next to the scalar bus.

## Stack

| Concern | Choice | Why |
| --- | --- | --- |
| Build / framework | Vite + React + TypeScript (keep; upgrade to React 19 / Vite 8 pending team agreement) | Already set up, team knows it |
| Map | **MapLibre GL JS 5.x** via **react-map-gl** (`react-map-gl/maplibre`); pinned to 5 because deck.gl does not support MapLibre 6 yet | WebGL, fast with thousands of points, free, declarative `<Source>`/`<Layer>` in React, imperative `map` ref when we need it |
| Basemap | CARTO Dark Matter (`https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json`) | Free vector dark style, no API key; attribution must stay visible |
| Signal rendering | **deck.gl 9** (`@deck.gl/core`, `layers`, `mapbox`) interleaved into MapLibre: additive glow sprites, core dots, light beams on phase change | GPU effects (glow, 3D beams, arcs or heatmaps later) beyond what MapLibre circles can do; shares MapLibre's camera and WebGL context |
| Audio | Tone.js (keep) | Already set up; scheduling, synths, panning, limiter built in |
| Music theory helper | `tonal` (optional) | Scale/note math for "ID to pentatonic degree"; tiny, saves bugs |
| App state | **zustand** | Small store for UI-level state (mode, viewport, audible count, mute); readable outside React (audio, map callbacks) without re-render storms |
| Dev tuning | leva (keep), shown only with `?debug` | Tune the sound mapping by ear live, hide for the demo |
| Styling | Plain CSS (keep `src/ui/styles.css`), no component library | A start screen and a small HUD do not justify one |
| UI effects | **three.js** (plain, no R3F) via `src/ui/fx/ShaderCanvas.tsx` | Fullscreen GLSL shaders for the splash and other non-map effects; see [../frontend-effects.md](../frontend-effects.md) |

### Dropped / parked

- **@react-three/fiber, drei, postprocessing**: removed. 3D effects on the map (beams, extrusions) go through deck.gl layers, not a separate canvas.
- **three** (2026-11-30): back, but only for UI effects not tied to map coordinates (splash screen shader). See [../frontend-effects.md](../frontend-effects.md).
- **MapLibre 6**: deck.gl 9.4's MapLibre integration reads `map.transform`, which MapLibre 6 removed (crashes every frame). Stay on 5.x until deck.gl supports 6.
- **mqtt.js in the browser**: only needed if we ever talk to TLD directly (fallback, see below). The backend should hand us a simpler realtime channel.

### Packages

Installed for the map (done):

```
npm i maplibre-gl@^5 react-map-gl zustand @deck.gl/core @deck.gl/layers @deck.gl/mapbox
```

`tonal` is up to the audio owner.

## Architecture

```
            ┌──────────────── TrafficSource (interface) ────────────────┐
            │  BackendSource  │  MockSource (fake cycles)  │  ReplaySource │
            └────────┬────────────────────────────────────────────────────┘
                     │ loadSignals(bbox) / subscribe(ids)
                     ▼
              src/core/traffic.ts   ← event bus: PhaseChange events + signal registry
                 │            │
     ┌───────────┘            └────────────┐
     ▼                                      ▼
src/visuals (MapLibre + deck.gl)      src/audio (Tone.js)
 - glow, pulses, beams                 - note per event
 - reports viewport ──► store ──►      - pan/volume from screen position
                                       - voice cap
                         ▲
                    src/ui (start screen, HUD, presets, debug)
```

The concept requires that live and replay feed "the same pipeline": everything downstream of `TrafficSource` must not know which source is active.

### New core contract: `src/core/traffic.ts`

Lives next to the existing scalar bus (which stays for global ambient values, e.g. overall density as a filter cutoff).

```ts
export type Phase = 'red' | 'amber' | 'redAmber' | 'green' | 'off' | 'unknown'
export type SignalKind = 'car' | 'bike' | 'pedestrian' | 'other'

export interface TrafficSignal {
  id: string               // stable, used for pitch hashing
  lon: number; lat: number // point; lanes reduced to a point by the backend or us
  kind: SignalKind
  intersectionId?: string
  phase: Phase             // last known
}

export interface PhaseChange {
  id: string
  phase: Phase
  prev: Phase
  ts: number               // ms epoch, source time
}

export interface TrafficSource {
  loadSignals(bbox: [number, number, number, number]): Promise<TrafficSignal[]>
  subscribe(ids: string[], onEvent: (e: PhaseChange) => void): () => void
}

// bus
export function emitPhaseChange(e: PhaseChange): void
export function onPhaseChange(cb: (e: PhaseChange) => void): () => void
export function getSignalById(id: string): TrafficSignal | undefined
```

Phase encoding (raw TLD values to `Phase`) is translated once, in the data layer or the backend, never in audio/visuals.

### Viewport logic (owned by visuals, published via store)

- On `moveend`, debounced ~250 ms: compute visible signal ids from the in-memory registry with a plain bbox check (a few thousand points, no spatial index needed).
- Publish `{ visibleIds, bounds, zoom }` to the zustand store.
- Data layer diffs `visibleIds` against current subscriptions and calls `subscribe` / unsubscribe.
- Rules from the concept: `MIN_SOUND_ZOOM` (start ~14) below which nothing plays, `MAX_AUDIBLE` (start 40) above which the HUD shows "zoom in" and audio stays silent. Both live in leva while tuning.

### Map rendering details (implemented)

- MapLibre draws the basemap and owns the camera. deck.gl renders into the same WebGL context via `MapboxOverlay({ interleaved: true })` (`src/visuals/map/DeckOverlay.tsx`).
- Layers are factories `(ctx: FrameContext) => deck layer(s) | null`, registered in `src/visuals/layers/index.ts`. The context carries signals, zoom, a pulse lookup and update triggers.
- Pulse clock (`map/pulses.ts`): each `PhaseChange` starts a pulse at 1 that decays exponentially (decay time in leva). The overlay rebuilds layers only while pulses fade, phases change, signals load or the camera moves.
- `Signals`: additive glow sprite (canvas radial gradient in an `IconLayer`, tinted by phase) plus a crisp `ScatterplotLayer` core dot. Both grow on a pulse; sizes scale with zoom.
- `PulseColumns`: a thin `ColumnLayer` beam rises on phase change and sinks back; best with the map tilted (right-drag, max pitch 60).
- Still open: outside-coverage hint at low zoom (faint heat/dot layer so users see where to go), hover tooltips (deck picking).

### Audio mapping (owned by audio, first proposal from the concept)

- **Voice pool**, not one PolySynth: ~16 `Synth → Panner → Gain` voices, round-robin. PolySynth cannot pan per note.
- Pitch: hash `id` → degree in a pentatonic scale (`tonal`), octave by `kind` (pedestrian high, car low) as a cheap timbre split.
- Pan: signal's screen x (`map.project([lon, lat]).x / width * 2 - 1`).
- Volume: distance from viewport center.
- Green = note on; red = softer/lower or release. Amber ignored at first.
- Per-signal rate limit (e.g. min 300 ms between notes) to survive bursts after reconnects.
- Schedule at `Tone.now() + 0.03`; the visual pulse is triggered from the same handler so they stay in sync.
- Master `Limiter` (keep the existing FX chain idea: reverb + delay suit the drifting cycles).

### Data sources (owned by data)

| Source | Purpose |
| --- | --- |
| `BackendSource` | Production path, talks to the teammate's backend (contract below) |
| `MockSource` | Fake signals around the Rathaus with randomized cycle lengths (60 to 90 s). Unblocks audio and visuals from minute one |
| `ReplaySource` | Plays a recorded JSON log (from the backend or captured in-browser) at 1x or faster. Demo insurance |
| `TldDirectSource` (only if needed) | Browser talks to TLD via HTTP + mqtt.js. Fallback if the backend is late; same interface |

Choose via URL: `?source=mock|replay|live`. Default for development is `mock`.

> **Backend status (2026-11-30):** built in `server/`, contract in `docs/api/openapi.yaml`. Signals are points with label `traffic lights`; `value` is the raw TLD state (decode to `Phase` in the data layer: 0 off, 1 red, 2 amber, 3 green, 4 redAmber, 5/6 flashing, 9 unknown). Realtime is `GET /ws`: send `{type:"subscribe",labels,bbox}`, receive a `snapshot`, then one `update` per phase change (`prev` included). No replay endpoint yet.

## What we need from the backend (proposal, to agree with the backend owner)

- `GET /signals?bbox=minLon,minLat,maxLon,maxLat` → `TrafficSignal[]` (or GeoJSON FeatureCollection with the same props). Whole coverage area in one call is also fine; it is small.
- Realtime: one WebSocket (or SSE) connection.
  - Client sends `{ "type": "subscribe", "ids": [...] }` / `{ "type": "unsubscribe", "ids": [...] }`, or simply a bbox.
  - Server pushes `PhaseChange` JSON, already decoded to our `Phase` values.
- `GET /replay/:name` → recorded `PhaseChange[]` for the demo fallback.
- CORS open for the dev origin, or we proxy through Vite (`server.proxy`).

Open questions for the backend owner:

- Point or lane geometry? (We want one point per signal head or per lane group.)
- Do they decode TLD state values, or do we?
- Server time vs. arrival time in `ts`, and expected latency.
- Is a bbox subscription easier for them than id lists?

## Team mapping

Same four areas as [team-split.md](team-split.md), with new content:

- **Data**: `TrafficSource` implementations, subscription diffing, replay.
- **Audio**: voice pool, sound mapping, tuning by ear.
- **Visuals**: MapLibre basemap, deck.gl signal layers (glow, pulses, beams), viewport reporting (replaced the R3F scene).
- **UI**: start screen (audio unlock), HUD (audible count, zoom hint, live/replay badge), preset locations, `?debug` leva panel, attribution.

## Build order

1. **Contract first** (30 min, one person): `src/core/traffic.ts`, zustand store, `MockSource`. Push so everyone can build against it.
2. In parallel:
   - Visuals: map with dark basemap, mock signals rendered and recolored live.
   - Audio: notes on mock `PhaseChange` events, voice pool, pan/volume stubbed.
   - UI: start screen wired to `Tone.start()`, HUD skeleton.
   - Data: `ReplaySource`, then `BackendSource` as soon as the backend has an endpoint.
3. Viewport logic: visible ids, subscriptions follow the map, cap + zoom hint.
4. Swap mock for live backend; compare by ear (live must sound different from mock).
5. Tuning pass with leva; pick 2 to 3 demo locations as presets; record a replay of each.
6. Final polish, rehearse.

Visuals status: steps 1 (contract) and the visuals parts of 2 and 3 are done, running on a dev-only fake feed (`src/visuals/dev/fakeTraffic.ts`) until data delivers. R3F is removed.
