# visuals/: the map (MapLibre basemap + deck.gl layers)

**Reads:** `onPhaseChange()` and `getTrafficSignals()` from `core/traffic.ts`, `getCarCounters()` from `core/cars.ts` · **Writes:** `core/viewport.ts` · **Entry:** `Scene.tsx`

- `map/MapView.tsx`: full-screen dark map (CARTO Dark Matter, attribution stays visible). Right-drag or ctrl-drag tilts it.
- `map/DeckOverlay.tsx`: deck.gl drawn into MapLibre's WebGL context (interleaved). Rebuilds layers only while something changes.
- `map/pulses.ts`: shared pulse clock, `pulseOf(id, now)` is 1 right after a phase change and decays to 0.
- `map/deck.ts`: `FrameContext`, `DeckLayerFactory`, phase colors as RGB, additive blending preset.
- `map/config.ts`: basemap, initial view, phase colors, debounce.
- `map/useViewportReporter.ts`: publishes bounds, zoom, visible ids and the screen projector after panning.
- `layers/Signals.ts`: traffic lights as soft additive glow sprites plus a crisp core dot; both flare up on each phase change.
- `three/SignalGlowLayer.ts`: close-up traffic light glow in three.js (MapLibre custom layer sharing the map's WebGL context, one instanced draw call, all animation in the shader), with synthwave-style horizontal light streaks. Fades in from zoom 15.5 to 16.5 (`three/closeUp.ts`) while the deck sprites in `layers/Signals.ts` fade out. Size via `closeUpGlow`, streak length via `streaks` in the leva `map` folder.
- `three/TrafficFlowLayer.ts`: long-exposure traffic in three.js (MapLibre custom layer, below the labels): light streaks flow along the basemap's real roads, white one way, magenta tail lights the other. Density and speed per street from the nearest car counting station (busy = packed and slow). Cars stop at red lights: each road end is matched to the nearest car traffic light (within 18 m); cars queue bumper to bumper with red brake lights and pull away with acceleration on green. Light states reach the shader through a small float texture of red/green switch times. Fades in from zoom 12.5; minor roads from 14.5. Toggle `trafficFlow`, brightness `flowBrightness` in the leva `map` folder.
- **three.js custom layers:** project mercator 0..1 with `options.defaultProjectionData.mainMatrix`. `options.modelViewProjectionMatrix` expects world pixels in MapLibre 5 and draws nothing visible.
- `layers/Cars.ts`: car counting stations as a blue haze under the lights, size and brightness by 5-min count, flares when a count changes. Toggle with `showCars` in the leva `map` folder.
- `layers/PulseColumns.ts`: a beam of light rises from a car signal on phase change (best seen with the map tilted).
- `layers/PulseRings.ts`: bike signals ripple a thin ring outward on phase change.
- `layers/PulseSparkles.ts`: pedestrian signals flash a short four-pointed star on phase change.
- `layers/FocusRings.ts`: a thin ring around each intersection in the listening focus (`core/listening.ts`), debug only: shown with `?debug=true`; `layers/Signals.ts` dims lights outside it while zoomed in enough for sound.
- `layers/Districts.ts`: faint Bezirk borders (`core/districts.ts`), only while a District Drone plays; the district under the map center gets a brighter outline and its name.
- **New layer:** create `layers/<Name>.ts` exporting a `DeckLayerFactory` (`(ctx) => deck layer(s) | null`), then add one line to `layers/index.ts`.
- MapLibre is pinned to 5.x: deck.gl 9.4's MapLibre integration reads internals that MapLibre 6 removed.
- `dev/fakeTraffic.ts`: fake lights around the Rathaus so the map works before real data. Active only with `?source=fake`; the default is the live backend.
- `dev/fakeCars.ts`: fake car counting stations with drifting counts, active with `?source=fake`.
- Tuning: the `map` folder in the leva panel (hide the panel with `?nodebug`).
