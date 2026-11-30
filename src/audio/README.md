# audio/ — signals → sound (Tone.js)

**Reads:** `getSignal()` · **Entry:** `engine.ts` → `startAudio()` (called on page load from `App.tsx`, again on the enter click)

Signal flow: `voices/* + rack devices → fx/chain.ts (filter → FeedbackDelay → Reverb 3.5s → trim -6 dB → Compressor → Limiter) → splash lowpass → speakers`

Track strips sum at 0 dB, so the trim gives the dynamics headroom: the compressor (threshold -18 dB, 3:1, 250 ms release) levels gently and the limiter only catches peaks. Without it the limiter ducked the whole mix on every loud hit. The tab bar shows master peak and gain reduction (`rack/MasterMeter.tsx` reading `getMasterStats()`); the console logs `[audio] master GR …` whenever reduction passes -6 dB.

## Startup and splash

The graph builds on page load and the rack loads the first preset ("Streetlight Symphony"). Browsers keep audio suspended until a user gesture, so it becomes audible on the first click or key anywhere (one-time listener in `engine.ts`). Until the user enters, the master runs through a 380 Hz lowpass; `onEnter` sweeps it open over 2.5 s. Clicking the splash plays `splashBling.ts`: an FM bell from the current pentatonic (height picks the note, x the pan) through its own delay and reverb, bypassing the lowpass so it stays crisp.

## Device rack (Ableton-style, docked at the bottom)

`rack/DeviceRack.tsx` starts empty. The "+" button adds devices from `devices/index.ts`. Each device gets a header with an on/off switch and a remove button, plus knobs and choosers generated from its param specs. Knobs: drag up or down, hold Shift for fine control, double-click to reset.

- **Serial chain per track:** signal flows left → right, then into the track bus and master FX. ◀ ▶ in a device header reorders it. A `kind: 'source'` device adds its sound on top of whatever comes from the left, and its power switch mutes it. A `kind: 'effect'` device processes the incoming signal, and its power switch bypasses it with a crossfade. Wiring lives in `addSlot()` and `relink()` in `rack/graph.ts`.
- **Mixer view:** the "Mixer" button next to "Devices" switches the rack to one channel strip per track tab, for balancing levels. Each strip has pan, a volume fader with a peak meter, mute (M) and solo (S). Double-click a slider to reset it, and click a track name to jump to its devices. The tab's power dot is the same mute. UI in `rack/Mixer.tsx`.
- **Rack code:** `rack/graph.ts` holds all audio wiring: slots, chain linking, and the per-track channel strip (`Tone.Channel` + meter) that replaces the old track bus. `rack/Chain.tsx` renders a track's device chain. `rack/DeviceRack.tsx` owns the state.
- **New device:** create `devices/<name>.ts` exporting a `DeviceDef` (`kind`, `params`, `create()` → `{ input?, output, set, dispose }`), then add one line to `devices/index.ts`. Effects must return an `input`. Devices contain no UI code; the rack renders them from `params`. Shared formatters (`hz`, `db`, `pct`, …) live in `devices/format.ts`.
- **Polyphony:** for event-driven voices use `voicePool.ts` (`createVoicePool(n, make, out)`), not `Tone.PolySynth`. PolySynth drops notes once its voices are busy (console: "Max polyphony exceeded") and shares one panner per device; the pool steals the oldest voice (`voiceAlloc.ts`, also used by the Faust devices) and pans each note on its own. Pass timbre knobs through the `tune` callback so they reach a voice right before it plays, not all voices at 30 Hz.
- **Displays:** every device automatically gets a live oscilloscope and spectrum of its own (wet) output. A device can also declare data-only `displays` (`DisplaySpec` in `devices/types.ts`): `lfo` (a scrolling LFO shape) and `filter` (frequency response, optionally animated by the LFO). `rack/Displays.tsx` draws them. Add new display types there.
- `devices/lfoSynth.ts`: drone oscillator → lowpass → amp, with an LFO targeting pitch, filter or amp.
- Sources: `unison.ts` (detuned oscillator stack spread in stereo), `voicing.ts` (sustained chord pad with root, chord type, inversion and spread), `noise.ts` (white/pink/brown noise through a swept filter), `granular.ts` (grain cloud over a rendered chord, with position and window), `signalBells.ts` (FM bell per traffic light on `onPhaseChange`; only visible lights sound, pan follows screen x, rate-limited; with Harmony "follow", green rings from the shared pentatonic and amber plucks a chord tone; "Shine" adds an octave sparkle on green, release is half the decay so rings stay short), `lightClicks.ts` ("Light Clicks": the splash bling on every green, red and amber switch of an audible light, played the instant it flashes with no grid; screen height picks the pentatonic note like the splash, x the pan; red an octave lower, amber a soft tick; its Focus knob sets how many intersections the "screen" gate highlights), `signalBass.ts` (one mono bass voice on red phases: root or fifth of the shared harmony, quantized to 8ths, at most one note per beat), `kindPlucks.ts` (prototype: instrument per light kind, car pluck, bike bell, pedestrian chime), `districtDrone.ts` (prototype: chord and timbre by the Bezirk at the map center, polygons in `core/districts.ts`; while it exists the map outlines the districts).
- **Gate** (bells, bass, kind plucks; logic in `gate.ts`): "screen" plays the 16 intersections nearest the center (`SCREEN_FOCUS`) from `MIN_SOUND_ZOOM` up, louder toward the center, with each intersection clustered into one voice: one pitch, one note per switch for all its lights (`voiceFor`, `createGateDeduper`). Signal Bells widens the listening focus to those 16, so the map highlights them too; "focus" (device default) plays only the intersections nearest the map center (`core/listening.ts`, count set by the Focus knob on Signal Bells), louder toward the center; both play one note per signal-group switch. "zoom" plays every visible light from `MIN_SOUND_ZOOM` up at equal loudness (40+ events/s at zoom 15, so the limiters flatten it); "cap 40" is the old rule, silent above `MAX_AUDIBLE` visible lights.
- Ambient sources: `shruti.ts` (reed drone of sub, root, interval and octave, with drifting tuning and a bellows swell), `overtones.ts` (harmonic-series drone, each partial shimmering on its own LFO; "Follow" signal speeds it up), `choir.ts` (formant-filtered choir pad with vowel drift), `bowls.ts` (randomly struck singing bowls with beating inharmonic tails; "Follow" signal sets density), `tapeLoops.ts` (Eno-style notes repeating on incommensurate loop lengths). Shared roots and scales live in `devices/scales.ts`.
- **Beat grid:** `gridTime(grid)` in `clock.ts` returns the audio time of the next 16th/8th (or now when the grid is off or the clock stopped). Signal Bells and the Signal modulator expose it as a **Grid** select (default off). Synced delay times follow the clock's BPM live.
- Effects: `filter.ts` (multimode filter with cutoff LFO), `amp.ts` (drive, tone, gain, pan), `delay.ts` (mono or ping-pong, synced or free, damped feedback), `reverb.ts` (convolution; decay changes are debounced because each one regenerates the impulse response), `chorus.ts`, `phaser.ts`, `crusher.ts` (bitcrusher), `autoPan.ts`.
- Track buses connect to `getMasterInput()` from `engine.ts`.
- `devices/stepSequencer.ts`: 16-step grid on the global clock with a built-in synth (pluck, bass, bell, kick, hat). Notes walk a minor pentatonic scale. "Density" can let a signal thin out the hits. Use it for rhythm when no data source delivers events.
- `devices/drumKit.ts` ("909 Kit"): TR-909 samples, one step row per drum (BD, SD, CP, HH, OH, LT, RIM, RD), with closed hat choking open hat. Samples stream at runtime from `raw.githubusercontent.com/ritchse/tidal-drum-machines` (jsDelivr rejects that repo for size). Other machines there (TR-808, TR-707, LinnDrum, …) only need a different `BASE` and file names.
- Param type `steps` (pattern string, `x` = on, `.` = off) renders as a toggle row. Devices can expose `currentStep()` to show a playhead.

## Faust worklet devices

Event-driven voices can run as one Faust-compiled AudioWorklet instead of a bank of Tone nodes: a 16-voice FM bank is one WASM node on the audio thread, nothing is scheduled from the main thread, and every trigger lands sample-accurately on the audio clock.

- **DSP sources:** `faust/dsp/<name>.dsp`. `npm run faust` (or `npm run faust -- bell`) compiles them with faustwasm's own compiler in Node (no Faust install) into `faust/build/<name>/dsp-module.wasm` + `dsp-meta.json`. **Commit those artifacts**; the browser loads only the small `@grame/faustwasm` runtime (its own `faust` vendor chunk), never the 6.8 MB compiler.
- **Per-voice pan:** Faust's built-in polyphony makes only freq/gate/gain per voice, so the DSPs spell their voices out with `par(i, N, voice(i))` and params `b<i>/freq|gate|gain|pan`. The TypeScript side allocates voices with `voiceAlloc.ts` and sets those paths with a time: `param('b3/gate', 1, t)`.
- **Device:** `faust/faustDevice.ts` → `faustDevice({ id, name, dsp, params, faustParams, bind })` returns a `DeviceDef`. `faustParams` are knobs that map 1:1 onto Faust params of the same label; `bind(hooks)` gets `param(label, value, time?)` and returns `{ start, set }` (`start` runs once the worklet is live, subscribe to events there). `create()` is synchronous: the device returns a bridge node at once and attaches the worklet when loaded (`faust/loader.ts`); notes before that are dropped, like the 909 kit before its samples.
- **Bridge:** `faust/bridge.ts`. Tone's wrapper (standardized-audio-context) refuses native nodes in `connect()` and drops outgoing connections of a Gain without a tracked input, so the worklet connects straight into the Gain's native node and a silent `Tone.Signal` keeps the Gain active. It reads two private fields (`rawContext._nativeContext`, `input._nativeAudioNode`) and throws a clear error if they vanish.
- **Faust devices, next to their Tone twins for A/B listening:** `devices/signalBellsFaust.ts` ("Signal Bells (Faust)", `faust/dsp/bell.dsp`, 16 bells + 8 plucks), `devices/signalBassFaust.ts` ("Signal Bass (Faust)", `faust/dsp/bass.dsp`), `devices/kindPlucksFaust.ts` ("Kind Plucks (Faust)", `faust/dsp/plucks.dsp`, Karplus-Strong cars, FM bikes and pedestrians, amber tick). Same gate, dedupe, harmony, quantize and pan logic as the Tone devices. Once one sounds right, point the Tone device's id at the Faust `create` and delete the Tone body, so presets and share links keep loading.
- **Offline check without a browser:** faustwasm's `createOfflineProcessor` renders a DSP in Node. Handy to confirm a new `.dsp` makes sound and pans before wiring it up.
- Licence: `@grame/faustwasm` is LGPL-2.1, used unmodified as a dependency; the compiled wasm is output of our own `.dsp`.

## Shared harmony

`harmony.ts` implements `docs/planning/audio-harmony.md`: key D everywhere, map center north/south picks the mode (lydian → aeolian), west/east the chord color (triad, add9, 7th, sus2), and a two-chord vamp flips every 4 bars. Band changes need 15% hysteresis plus one held bar and land on a bar line; each change logs `[harmony] ...` to the console. Devices call `noteFor(id, phase)`, `chordTones()`, `bassNote()` or `pentatonic()`. Devices with a **Harmony** select (`signalBells`, `voicing`, `stepSequencer`) follow by default; "manual" restores their own root and scale.

## Presets

`rack/presets.ts` lists ready-made racks (tracks, devices with param overrides, mixer volume, BPM). The "Preset…" select in the tab bar replaces all tracks and starts the clock. The first entry ("Streetlight Symphony", named after the app) loads on startup: Light Clicks and bass on the "screen" gate, and two Signal modulators (light activity → pad brightness, green share → overtone shimmer) wired via the preset's `mappings`. "City House" (124 BPM) is a 909 four-on-the-floor beat with offbeat bass that the lights play along with through Signal modulators: light activity → hi-hat density, green share → bass filter, every green/red switch → chord filter stab, amber switches → noise swell. Bells (screen gate) and bike/walk plucks sound on top. Everything light-driven lands on the beat grid: bells and stab/swell triggers use their **Grid** option (16th or 8th), the plucks quantize already. Unknown device ids or param keys log a warning on load. **New preset:** add one entry to `PRESETS`.

**Share links:** the "Share" button in the tab bar copies a URL with the whole rack in its hash (`#rack=…`, a `Preset` as base64url JSON). It stores tracks, devices with non-default params, power switches, mixer settings, modulator mappings and BPM. It also puts the link in the address bar, so a reload restores the rack. Opening a link loads the rack right after the enter click, the same way a preset loads. Code in `rack/share.ts`. Optional preset fields (`on`, `pan`, `muted`, `solo`, `mappings`) work in hand-written presets too.

## Modulators: map data onto knobs

- **Signal device** (`devices/signal.ts`, group "Modulators"): makes no sound, turns map data into a 0..1 control value and shows it as a scrolling trace. Audio from the left passes through. Processing: source → Lo/Hi (stretch a narrow range to 0..1) → Curve → Invert → Smooth. Decay shapes the envelope of trigger sources. Its power switch freezes the mapped knobs.
- **Sources** (`modulation/sources.ts`), grouped by prefix in the menu. Almost all of them only look at what is on screen, so panning and zooming changes the sound:
  - `map:` zoom, west → east and south → north position in Hamburg, lights in view, audible (0/1)
  - `lights:` share of visible lights on green, red or amber, green share per kind (car, bike, walk), activity (changes per second)
  - `lights: last …` sample and hold, jumps on every visible change: screen x, screen y, closeness to the center, a random value per light, and how long its previous phase lasted (60 s = 1)
  - `lights: … hit` triggers (one envelope per change): any green/red, green only, red only, any change, per kind (car, bike, walk)
  - `cars:` mean load in view, busiest station in view, contrast (spread of loads) in view, station nearest the screen center, number of stations in view, city mean
  - `bus:` every signal-bus signal (`traffic`, `waterLevel`, …), `time: of day`
  - **New source:** add one entry to `SOURCES` (`level` returns 0..1, `trigger` returns a hit counter).
- **Map:** click "Map" on a Signal device, then click any knob in the rack (Esc cancels). The mapping starts at the knob's current position (signal 0) and sweeps to the top (signal 1). The two sliders per mapping row set those ends, so swapping them inverts the mapping. A mapped knob shows its range and live position in teal and can't be dragged. × removes the mapping and restores the knob's own value. A knob has at most one modulator: mapping it again replaces the old one.
- **Code:** `modulation/mappings.ts` holds the mappings (zustand store, outside React) and a 30 Hz loop that calls `inst.set(key, value)` on the target device. Any device with knobs works without changes. A modulator device is `kind: 'modulator'` and exposes `modValue()`.
- Device `set()` runs up to 30x/s on mapped knobs. Keep it cheap: ramp Tone params and don't rebuild nodes. Reverb Decay/Pre-delay only apply once they stop changing (debounced).

## Global clock

`clock.ts` wraps Tone's Transport and ticks every 16th note. It starts with `startAudio()`. Play/stop and BPM live in the rack's tab bar.

- Audio: `onStep((step, time) => ...)`, then always schedule at `time`.
- UI: `useClock((s) => s.step)` stays in sync with what you hear.

## Always-on voices

- **New voice:** create `voices/<name>.ts` that returns a `Voice` (`{ output, update }`), then add one line to `voices/index.ts`. The list is empty for now so the rack starts silent. `voices/granular.ts` (ambient pad) is ready to re-enable.
- **Mappings:** set them inside each `update()`, which runs 20x/s. Use `param.rampTo(v, 0.1)` for Tone signals and plain assignment for numbers.
- `voices/granular.ts` renders its own chord with `Tone.Offline`. For real samples, put files in `public/samples/` and use `url: '/samples/x.wav'`.
- Upgrade path: custom granular/reverb as AudioWorklets (Faust → WASM) when Tone isn't enough.
