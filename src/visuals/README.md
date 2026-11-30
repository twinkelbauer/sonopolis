# visuals/: the map (MapLibre via react-map-gl)

**Reads:** `onPhaseChange()` and `getTrafficSignals()` from `core/traffic.ts` · **Writes:** `core/viewport.ts` · **Entry:** `Scene.tsx`

- `map/MapView.tsx`: full-screen dark map (CARTO Dark Matter, attribution stays visible).
- `map/config.ts`: basemap, initial view, phase colors, debounce.
- `map/useViewportReporter.ts`: publishes bounds, zoom, visible ids and the screen projector after panning.
- `layers/Signals.tsx`: traffic lights as glowing points. Color and pulse use MapLibre feature-state, so events never re-upload the GeoJSON.
- **New layer:** create `layers/<Name>.tsx` returning react-map-gl `<Source>`/`<Layer>` elements, then add one line to `layers/index.tsx`.
- `dev/fakeTraffic.ts`: fake lights around the Rathaus so the map works before real data. Active with `?source=fake`, or in dev when no `?source` is given. Delete once data delivers.
- Tuning: the `map` folder in the leva panel (hide the panel with `?nodebug`).
