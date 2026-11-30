---
name: map-visuals
description: How to add or tweak Sonopolis visuals quickly. Map effects are deck.gl 9 layers inside MapLibre (WebGL); full-screen UI effects use the three.js ShaderCanvas in src/ui/fx. Use whenever the task touches src/visuals/ or src/ui/fx/, adds a map layer or effect (glow, pulse, beam, trail, heatmap, arcs, particles), a shader, splash or overlay effect, changes how data or signals look, mentions deck.gl, WebGL, GLSL, shaders, three.js or "make it look nicer".
---

# Map visuals (deck.gl on MapLibre)

The map is the instrument. Everything visual is a deck.gl layer drawn into MapLibre's own WebGL2 context (`MapboxOverlay`, `interleaved: true`), so layers share the map camera and tilt for free.

Read `src/visuals/README.md` first; it lists every file. Stay inside `src/visuals/`; read data only through `src/core/`.

## Add a layer (the only pattern)

1. Create `src/visuals/layers/<Name>.ts` exporting a `DeckLayerFactory`: `(ctx: FrameContext) => Layer | Layer[] | null`.
2. Add it to `DECK_LAYERS` in `src/visuals/layers/index.ts` (order = draw order, later is on top).
3. Add one line to `src/visuals/README.md`.
4. Check in the running dev server (don't start one). Use `?source=fake` for fake data, tilt with right-drag or ctrl-drag. Then `npm run typecheck`.

Copy the closest existing layer instead of starting from scratch:

| Want | Copy | Layers used |
|---|---|---|
| Soft glowing points | `layers/Signals.ts` | `IconLayer` with `GLOW_ATLAS` + `ScatterplotLayer` core dot |
| Value-driven haze (size/brightness by a number) | `layers/Cars.ts` | same, plus a color ramp |
| Light beams on events (visible when tilted) | `layers/PulseColumns.ts` | `ColumnLayer`, `extruded: true` |

## What `ctx` gives you (`map/deck.ts`)

- `ctx.signals`, `ctx.cars`: current data from core.
- `ctx.pulse(id)`: 0..1, jumps to 1 on an event and decays (`map/pulses.ts`). Car stations use `car:<id>`. To pulse on a new kind of event, add an `onX(...)` listener in `pulses.ts` that calls `startedAt.set(key, performance.now())`.
- `ctx.zoom`, `ctx.now`, `ctx.glowScale` (debug panel size multiplier, multiply your pixel sizes by it).
- `ctx.frame`: changes every rebuilt frame. Put it in `updateTriggers` for any accessor that animates, or deck.gl caches the old values.
- `ctx.phaseVersion`: changes only when phases change; use it for accessors that don't need per-frame updates (cheaper).

## Redraw rule (common gotcha)

`map/DeckOverlay.tsx` only rebuilds layers when something is dirty: data changed, a pulse is fading (`isAnimating()`), phases changed, or the camera moved. A layer that animates continuously on its own (time-based wobble, flowing trails, ambient values from `getSignal()`) will freeze. Fix by extending the dirty check in `DeckOverlay.tsx`, e.g. a flag that a layer is continuously animated, rather than redrawing everything every frame by default.

Ambient city values (`traffic`, `waterLevel`, `airQuality`, `bikes`, all 0..1, smoothed) come from `getSignal(name)` in `src/core/signalBus.ts`; safe to call inside a factory.

## Making it look good (cheap wins)

- **Additive blending**: `parameters: ADDITIVE` (from `map/deck.ts`). Overlapping light adds up, which looks like real lamps on the dark basemap. Use it for anything glowy; skip it for solid shapes.
- **Glow + core**: a big soft additive sprite plus a small crisp dot on top reads much better than either alone.
- **Pixel units + zoom scale**: `sizeUnits/radiusUnits: 'pixels'` and a clamped `zoomScale(zoom)` keep things readable at every zoom (see `Signals.ts`).
- **Alpha carries intensity**: drive alpha by the value or pulse (`[r, g, b, 60 + 190 * v]`) instead of only size.
- **Color ramps**: lerp between two RGB stops (see `ramp` in `Cars.ts`). Keep phase colors from `phaseRgb()`; don't hardcode them.
- **Tilted 3D**: `ColumnLayer`/`extruded` heights pay off when the map is pitched; keep `material: false` for flat, emissive-looking color.
- **Tuning knobs**: add sliders with `useControls('map', {...})` in `DeckOverlay.tsx` and pass values through `FrameContext`. Hidden with `?nodebug`.

Other stock deck.gl layers worth reaching for (all in `@deck.gl/layers` unless noted, no new install needed for those): `ArcLayer` (connections), `PathLayer` (streets, routes, with `widthUnits: 'pixels'`), `TextLayer`, `PolygonLayer`. `HeatmapLayer` lives in `@deck.gl/aggregation-layers` and `TripsLayer` (animated trails) in `@deck.gl/geo-layers`; those need an `npm install` at the same version as `@deck.gl/core`.

## Performance

- Never create new data arrays every frame for large sets; filter only when it shrinks the set a lot (`PulseColumns` only draws pulsing signals).
- Return `null` when there is nothing to draw.
- Keep layer `id`s stable so deck.gl reuses GPU buffers.
- Prefer accessor + `updateTriggers` over rebuilding `data`.

## Custom shaders (only if accessors can't do it)

Subclass a layer and inject GLSL through deck.gl's hooks; this keeps all picking/projection logic:

```ts
import { ScatterplotLayer } from '@deck.gl/layers'

class SoftScatter extends ScatterplotLayer {
  getShaders() {
    const s = super.getShaders()
    return { ...s, inject: { ...s.inject, 'fs:DECKGL_FILTER_COLOR': 'color.rgb = pow(color.rgb, vec3(0.8));' } }
  }
}
SoftScatter.layerName = 'SoftScatter'
```

Hooks: `vs:DECKGL_FILTER_SIZE`, `vs:DECKGL_FILTER_COLOR`, `fs:DECKGL_FILTER_COLOR`. Custom uniforms in deck.gl 9 need a shader module with `uniformTypes`; avoid that unless it's really needed and drive values through accessors instead.

## three.js (UI effects, not the map)

three.js is installed (plain three, no React Three Fiber) and used in `src/ui/fx/` for full-screen shader effects that aren't tied to map coordinates (splash screen, transitions, overlays). Full guide: `docs/frontend-effects.md`. Pick the tool by what the effect is anchored to:

| Effect | Use |
|---|---|
| Anything at a map position (glow, beams, arcs, heatmaps) | deck.gl layer in `src/visuals/layers/` (this skill) |
| Full-screen backgrounds, splash, transitions, overlays | `ShaderCanvas` + a fragment shader in `src/ui/fx/<name>.ts` (`uTime`, `uRes`, `uMouse` built in; write premultiplied color; animate uniforms in `onFrame`, not React state) |
| Text, buttons, small UI motion | CSS keyframes in `src/ui/styles.css` |

`src/ui/` belongs to a teammate; follow their guide there. Don't put a three.js canvas over the map for map-anchored things (it would need its own camera sync). If real 3D meshes on the map are ever needed, use a MapLibre custom layer (`map.addLayer({ type: 'custom', render(gl, matrix) {...} })`) sharing the map's GL context, sync the camera from `matrix`, and call `renderer.resetState()` each frame so it doesn't break deck.gl's GL state. Project with `options.defaultProjectionData.mainMatrix` (mercator 0..1); `modelViewProjectionMatrix` expects world pixels in MapLibre 5. Working examples: `src/visuals/three/TrafficFlowLayer.ts`, `SignalGlowLayer.ts`. Map-wide post-processing (bloom etc.) goes through deck.gl `PostProcessEffect`, not three. Each `ShaderCanvas` costs one WebGL context (browsers allow about 16) and full-screen pixel cost, so don't stack them.

## Don't

- Don't upgrade MapLibre to 6.x (deck.gl 9.4's integration breaks).
- Don't touch `src/data/`, `src/audio/`, `src/ui/`; if you need a new signal, add a line in `src/core/signals.ts` and tell the team.
- Don't write tests.
