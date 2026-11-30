# audio/ — signals → sound (Tone.js)

**Reads:** `getSignal()` · **Entry:** `engine.ts` → `startAudio()` (called on the enter click)

Signal flow: `voices/* → fx/chain.ts (filter → FeedbackDelay → Reverb 14s → Limiter) → speakers`

- **New sound source:** create `voices/<name>.ts` that returns a `Voice` (`{ output, update }`), then add one line to `voices/index.ts`.
- **Mappings:** set them inside each `update()`, which runs 20x/s. Use `param.rampTo(v, 0.1)` for Tone signals and plain assignment for numbers.
- `voices/granular.ts` renders its own chord with `Tone.Offline`. For real samples, put files in `public/samples/` and use `url: '/samples/x.wav'`.
- Upgrade path: custom granular/reverb as AudioWorklets (Faust → WASM) when Tone isn't enough.
