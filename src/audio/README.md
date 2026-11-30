# audio/ — signals → sound (Tone.js)

**Reads:** `getSignal()` · **Entry:** `engine.ts` → `startAudio()` (called on the enter click)

Signal flow: `voices/* + rack devices → fx/chain.ts (filter → FeedbackDelay → Reverb 14s → Limiter) → speakers`

## Device rack (Ableton-style, docked at the bottom)

`rack/DeviceRack.tsx` starts empty. The "+" button adds devices from `devices/index.ts`. Each device gets a header with an on/off switch and a remove button, plus knobs and choosers generated from its param specs. Knobs: drag up or down, hold Shift for fine control, double-click to reset.

- **Serial chain per track:** signal flows left → right, then into the track bus and master FX. ◀ ▶ in a device header reorders it. A `kind: 'source'` device adds its sound on top of whatever comes from the left, and its power switch mutes it. A `kind: 'effect'` device processes the incoming signal, and its power switch bypasses it with a crossfade. Wiring lives in `addSlot()` and `relink()` in `rack/graph.ts`.
- **Mixer view:** the "Mixer" button next to "Devices" switches the rack to one channel strip per track tab, for balancing levels. Each strip has pan, a volume fader with a peak meter, mute (M) and solo (S). Double-click a slider to reset it, and click a track name to jump to its devices. The tab's power dot is the same mute. UI in `rack/Mixer.tsx`.
- **Rack code:** `rack/graph.ts` holds all audio wiring: slots, chain linking, and the per-track channel strip (`Tone.Channel` + meter) that replaces the old track bus. `rack/Chain.tsx` renders a track's device chain. `rack/DeviceRack.tsx` owns the state.
- **New device:** create `devices/<name>.ts` exporting a `DeviceDef` (`kind`, `params`, `create()` → `{ input?, output, set, dispose }`), then add one line to `devices/index.ts`. Effects must return an `input`. Devices contain no UI code; the rack renders them from `params`. Shared formatters (`hz`, `db`, `pct`, …) live in `devices/format.ts`.
- **Displays:** every device automatically gets a live oscilloscope and spectrum of its own (wet) output. A device can also declare data-only `displays` (`DisplaySpec` in `devices/types.ts`): `lfo` (a scrolling LFO shape) and `filter` (frequency response, optionally animated by the LFO). `rack/Displays.tsx` draws them. Add new display types there.
- `devices/lfoSynth.ts`: drone oscillator → lowpass → amp, with an LFO targeting pitch, filter or amp.
- Sources: `unison.ts` (detuned oscillator stack spread in stereo), `voicing.ts` (sustained chord pad with root, chord type, inversion and spread), `noise.ts` (white/pink/brown noise through a swept filter), `granular.ts` (grain cloud over a rendered chord, with position and window), `signalBells.ts` (FM bell per traffic light on `onPhaseChange`; only visible lights sound, pan follows screen x, rate-limited).
- Ambient sources: `shruti.ts` (reed drone of sub, root, interval and octave, with drifting tuning and a bellows swell), `overtones.ts` (harmonic-series drone, each partial shimmering on its own LFO; "Follow" signal speeds it up), `choir.ts` (formant-filtered choir pad with vowel drift), `bowls.ts` (randomly struck singing bowls with beating inharmonic tails; "Follow" signal sets density), `tapeLoops.ts` (Eno-style notes repeating on incommensurate loop lengths). Shared roots and scales live in `devices/scales.ts`.
- Effects: `filter.ts` (multimode filter with cutoff LFO), `amp.ts` (drive, tone, gain, pan), `delay.ts` (mono or ping-pong, synced or free, damped feedback), `reverb.ts` (convolution; decay changes are debounced because each one regenerates the impulse response), `chorus.ts`, `phaser.ts`, `crusher.ts` (bitcrusher), `autoPan.ts`.
- Track buses connect to `getMasterInput()` from `engine.ts`.
- `devices/stepSequencer.ts`: 16-step grid on the global clock with a built-in synth (pluck, bass, bell, kick, hat). Notes walk a minor pentatonic scale. "Density" can let a signal thin out the hits. Use it for rhythm when no data source delivers events.
- `devices/drumKit.ts` ("909 Kit"): TR-909 samples, one step row per drum (BD, SD, CP, HH, OH, LT, RIM, RD), with closed hat choking open hat. Samples stream at runtime from `raw.githubusercontent.com/ritchse/tidal-drum-machines` (jsDelivr rejects that repo for size). Other machines there (TR-808, TR-707, LinnDrum, …) only need a different `BASE` and file names.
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
