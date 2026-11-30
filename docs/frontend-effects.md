# Frontend effects (three.js / WebGL)

How to add GPU effects to the UI (splash screen, overlays, transitions). The map has its own GPU path; see "Which tool for what" below.

## Stack

- **three.js** (`three`, `@types/three`): plain three, no React Three Fiber. We only need fullscreen shaders and maybe a few meshes, so a thin wrapper is enough and keeps the bundle and the learning curve small.
- **GLSL fragment shaders**: written as template strings in `.ts` files (tag them with `/* glsl */` for editor highlighting).
- **CSS animations** for everything that is DOM (text, buttons). Cheap, crisp, and they respect `prefers-reduced-motion`.

## Which tool for what

| Effect | Use |
| --- | --- |
| Anything positioned on the map (glow, beams, arcs, heatmaps) | deck.gl layers in `src/visuals/layers/` (shares MapLibre's camera and WebGL context) |
| Fullscreen backgrounds, splash, transitions, overlays not tied to map coordinates | `ShaderCanvas` + a fragment shader in `src/ui/fx/` |
| Text, buttons, small UI motion | CSS keyframes in `src/ui/styles.css` |

Do not put a three.js canvas on top of the map for map-anchored things: it would need its own camera sync. Use deck.gl there.

For effects deck.gl can't express (e.g. light flowing along the basemap's own road geometry), use three.js as a **MapLibre custom layer** that shares the map's WebGL context and camera: see `src/visuals/three/TrafficFlowLayer.ts` (traffic streaks) and `SignalGlowLayer.ts` (close-up signal glow). Gotchas:

- Project with `options.defaultProjectionData.mainMatrix` (mercator 0..1 to clip). `options.modelViewProjectionMatrix` expects world pixels in MapLibre 5; with mercator input everything lands off screen.
- Store positions relative to a local origin and fold the origin into the matrix on the CPU, or vertices jitter at high zoom.
- Call `renderer.resetState()` before and after rendering so three and deck.gl don't corrupt each other's GL state.
- Insert below the labels: `map.addLayer(layer, firstSymbolLayerId)`.
- Road geometry is available via `map.querySourceFeatures('protomaps', { sourceLayer: 'roads' })` (`kind`: `highway`, `major_road`, `minor_road`).

## `ShaderCanvas` (`src/ui/fx/ShaderCanvas.tsx`)

A React component that renders one fullscreen quad with your fragment shader.

Built-in uniforms:

- `uTime` (float): seconds since mount
- `uRes` (vec2): drawing buffer size in pixels
- `uMouse` (vec2): eased pointer position, -1..1, y up

Props:

- `fragmentShader`: GLSL source. Write **premultiplied** color to `gl_FragColor` (rgb must not exceed alpha), so the canvas blends correctly over the map.
- `uniforms`: extra uniforms, created once (wrap in `useMemo`).
- `onFrame(u, dt)`: runs every frame before rendering; animate your uniforms here, not via React state (no re-renders).

The pixel ratio is capped at 2 and everything is disposed on unmount.

### Add a new effect

1. Write the shader in `src/ui/fx/<name>.ts`:

   ```ts
   export const myFrag = /* glsl */ `
     precision highp float;
     uniform float uTime;
     uniform vec2 uRes;
     void main() {
       vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y; // centered, aspect-correct
       float g = exp(-length(uv) * 6.0) * (0.5 + 0.5 * sin(uTime));
       gl_FragColor = vec4(vec3(0.37, 0.83, 1.0) * g, g); // premultiplied
     }
   `
   ```

2. Render it: `<ShaderCanvas className="my-fx" fragmentShader={myFrag} />`, with `.my-fx { position: absolute; inset: 0; }`.

Tip: prototype shaders on shadertoy.com; `iTime` maps to `uTime`, `iResolution.xy` to `uRes`, `fragColor` to `gl_FragColor`.

## Splash screen (`src/ui/EnterScreen.tsx`)

- Background shader `src/ui/fx/splashRings.ts`: sound-wave rings that drift out slowly with a soft ease-out, a breathing ring hugging the title, a ripple field and a center bloom. Parallax follows the pointer.
- On enter, `uBurst` ramps 0 to 1 over `EXIT_MS`: rings blow outward and the overlay fades to reveal the map. The ring clock `uPhase` is advanced in JS (`splashRingSpeed`) so speeding it up does not make rings jump.
- At the same moment the splash calls `emitEnter()` (`src/core/app.ts`) and the map eases in by `ENTER_ZOOM_OFFSET` over `ENTER_ZOOM_MS` (`src/visuals/map/config.ts`).
- Title letters drop in one by one with a squash-and-stretch bounce, then float; the button has two "ping" rings. All CSS.

## Performance notes

- One fullscreen shader is fine; keep loops short (the splash uses 6 rings). Cost scales with pixels, so avoid stacking several fullscreen canvases.
- Unmount effects when they are hidden (the splash returns `null` after entering, which stops its render loop and frees the GL context).
- Browsers limit live WebGL contexts (about 16). MapLibre/deck.gl uses one; each `ShaderCanvas` adds one.

## Ideas for later

- Post-processing on the map (bloom, chromatic aberration) via deck.gl `PostProcessEffect` rather than three.
- Audio-reactive shaders: feed a 0..1 signal from `src/core` (e.g. overall level) into a uniform in `onFrame`.
- If we ever need real 3D scenes in React, add `@react-three/fiber` then; for shaders alone it is not needed.
