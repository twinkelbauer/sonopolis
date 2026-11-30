# audio/ — signals → sound (Tone.js)

**Reads:** `getSignal()` · **Entry:** `engine.ts` → `startAudio()` (called on the enter click)

Signal flow: `voices/* + rack devices → fx/chain.ts (filter → FeedbackDelay → Reverb 14s → Limiter) → speakers`

## Device rack (Ableton-style, docked at the bottom)

`rack/DeviceRack.tsx` starts empty. The "+" button adds devices from `devices/index.ts`. Each device gets a header with an on/off switch and a remove button, plus knobs and choosers generated from its param specs. Knobs: drag up or down, hold Shift for fine control, double-click to reset.

- **New device:** create `devices/<name>.ts` exporting a `DeviceDef` (`params` + `create()` → `{ output, set, dispose }`), then add one line to `devices/index.ts`. Devices contain no UI code; the rack renders them from `params`.
- **Displays:** every device automatically gets a live oscilloscope and spectrum of its output (analysers tapped off its rack channel). A device can also declare data-only `displays` (`DisplaySpec` in `devices/types.ts`): `lfo` (a scrolling LFO shape) and `filter` (frequency response, optionally animated by the LFO). `rack/Displays.tsx` draws them. Add new display types there.
- `devices/lfoSynth.ts`: drone oscillator → lowpass → amp, with an LFO targeting pitch, filter or amp.
- Rack devices connect to `getMasterInput()` from `engine.ts`.
- `devices/stepSequencer.ts`: 16-step grid on the global clock with a built-in synth (pluck, bass, bell, kick, hat). Notes walk a minor pentatonic scale. "Density" can let a signal thin out the hits. Use it for rhythm when no data source delivers events.
- Param type `steps` (pattern string, `x` = on, `.` = off) renders as a toggle row. Devices can expose `currentStep()` to show a playhead.

## Global clock

`clock.ts` wraps Tone's Transport and ticks every 16th note. It starts with `startAudio()`. Play/stop and BPM live in the rack's tab bar.

- Audio: `onStep((step, time) => ...)`, then always schedule at `time`.
- UI: `useClock((s) => s.step)` stays in sync with what you hear.

## Always-on voices

- **New voice:** create `voices/<name>.ts` that returns a `Voice` (`{ output, update }`), then add one line to `voices/index.ts`. The list is empty for now so the rack starts silent. `voices/granular.ts` (ambient pad) is ready to re-enable.
- **Mappings:** set them inside each `update()`, which runs 20x/s. Use `param.rampTo(v, 0.1)` for Tone signals and plain assignment for numbers.
- `voices/granular.ts` renders its own chord with `Tone.Offline`. For real samples, put files in `public/samples/` and use `url: '/samples/x.wav'`.
- Upgrade path: custom granular/reverb as AudioWorklets (Faust → WASM) when Tone isn't enough.
