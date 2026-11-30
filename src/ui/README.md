# ui/ — shell, overlay, debug

- `EnterScreen.tsx`: splash screen, click to enter (browsers only allow audio after a user gesture). Bouncing title (CSS) over a WebGL rings shader.
- `fx/`: three.js effects. `ShaderCanvas.tsx` renders any fullscreen fragment shader; add new shaders next to `splashRings.ts`. Guide: [docs/frontend-effects.md](../../docs/frontend-effects.md).
- `DebugPanel.tsx`: leva panel (top right). Turn on `<signal> override` to fake a value with its slider. Hide it with `?nodebug`.
- `styles.css`: global styles.
