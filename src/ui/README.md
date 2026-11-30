# ui/ — shell, overlay, debug

- `EnterScreen.tsx`: splash screen, click to enter (browsers only allow audio after a user gesture). Bouncing title (CSS) over a WebGL rings shader.
- `fx/`: three.js effects. `ShaderCanvas.tsx` renders any fullscreen fragment shader; add new shaders next to `splashRings.ts`. Guide: [docs/frontend-effects.md](../../docs/frontend-effects.md).
- `DebugPanel.tsx`: leva panel (top right). Turn on `<signal> override` to fake a value with its slider. Hide it with `?nodebug`.
- `Legal.tsx`: GitHub link plus Impressum and Datenschutz modals (top left). Operator contact data lives in `OPERATOR` at the top.
- `EasterEgg.tsx`: type the Konami code (↑↑↓↓←→←→BA) for a "Grüne Welle".
- `styles.css`: global styles.
