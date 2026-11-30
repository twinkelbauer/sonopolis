---
name: audio-devices
description: How the Sonopolis audio rack devices (synths, effects, modulators) work and how to add, tweak or wire them without re-reading the code. Covers the DeviceDef contract, param specs, voice pools, the gate, shared harmony, the beat clock, Faust worklet devices, presets, share links and Signal modulator mappings, plus a catalog of every device id and param key. Use whenever the task touches src/audio/, adds or changes a synth, instrument, voice, effect, modulator or preset, mentions Tone.js, Faust, the rack, the mixer, the master chain, sound design, "make it sound better", or traffic-light sounds.
---

# Audio rack devices (Tone.js)

The sound is an Ableton-style rack docked at the bottom: tracks of serial device chains (left → right) → per-track channel strip → sum bus → master track chain (default: just `dynamics`) → master strip → splash lowpass → speakers. Full detail lives in `src/audio/README.md`; this skill is the working summary. Stay inside `src/audio/`; read map/traffic data only through `src/core/`.

## Add a device (the only pattern)

1. Create `src/audio/devices/<name>.ts` exporting a `DeviceDef` (types in `devices/types.ts`).
2. Add one import + one line to `DEVICES` in `devices/index.ts` (grouped: sources, effects, modulators).
3. Add one line to `src/audio/README.md`.
4. Check it in the running dev server (don't start one), then `npm run typecheck`.

Copy the closest existing device instead of starting from scratch:

| Want | Copy |
|---|---|
| Continuous drone / oscillator source | `unison.ts`, `lfoSynth.ts` |
| Sustained chord pad following harmony | `voicing.ts` |
| Ambient generative texture | `shruti.ts`, `overtones.ts`, `choir.ts`, `bowls.ts`, `tapeLoops.ts` |
| Notes triggered by traffic-light switches | `lightClicks.ts` (instant), `signalBells.ts` (with Grid), `signalBass.ts` (mono) |
| Rhythm on the clock | `stepSequencer.ts` (built-in synth), `drumKit.ts` (samples, step rows) |
| Insert effect | `filter.ts` (with LFO + displays), `delay.ts`, `amp.ts` |
| Map data → knob control value | `signal.ts` (modulator) |
| Sample-accurate polyphonic voices on the audio thread | `signalBellsFaust.ts` + `faust/dsp/bell.dsp` |

## DeviceDef contract

```ts
export const myDevice: DeviceDef = {
  id: 'my-device',            // stable: presets and share links reference it, never rename
  name: 'My Device',
  description: 'One line for the + menu',
  kind: 'source',             // 'source' | 'effect' | 'modulator'
  params: [
    { type: 'select', key: 'wave', label: 'Wave', options: WAVES, default: 'sawtooth' },
    { type: 'knob', key: 'cutoff', label: 'Cutoff', min: 60, max: 16000, default: 3000, log: true, format: hz },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -14, format: db },
    { type: 'steps', key: 'pattern', label: 'BD', hint: 'Bass drum', default: 'x...x...x...x...' },
  ],
  displays: [{ type: 'filter', cutoff: 'cutoff', reso: 'reso', filterType: 'lowpass' }], // optional
  create(initial) {
    const out = new Tone.Volume()
    const v: Record<string, ParamValue> = { ...initial }
    const n = (k: string) => v[k] as number
    // build nodes, apply(v) …
    return {
      output: out,              // effects must also return `input`
      set(key, value) { v[key] = value; /* rampTo the affected param */ },
      dispose() { /* unsubscribe listeners, dispose every node */ },
      // optional: currentStep() for 'steps' playhead, modValue() for modulators, reduction() for dynamics
    }
  },
}
```

- **Sources** have no `input`: the rack passes upstream audio around them and mixes `output` on top. Power switch = mute.
- **Effects** must return `input` (can be the same node as `output`). Power switch = crossfaded bypass.
- **Modulators** make no sound, pass audio through, and expose `modValue()` (0..1).
- No UI code in devices. The rack renders knobs/selects/step rows from `params`, and every device gets an oscilloscope + spectrum automatically. Extra displays (`lfo`, `filter`, `signal`) are data-only `DisplaySpec`s; new display types go in `rack/Displays.tsx`.
- Formatters in `devices/format.ts`: `hz`, `pct`, `db`, `sec`, `ms`, `cents`, `int`, `fixed(n)`, plus `WAVES`. Use `log: true` for frequencies and rates.
- Roots/scales for devices with their own key: `devices/scales.ts` (`ROOTS`, `SCALES`, `SCALE_NAMES`, `rootMidi`, `degree`, `mtof`, `rand`).

## `set()` rules (common gotchas)

- `set()` can run 30x/s when a Signal modulator is mapped to a knob. Keep it cheap: `param.rampTo(v, 0.05)`, never rebuild nodes per call. Rebuild only when a structural value actually changed (e.g. `unison.ts` rebuilds only when the voice count changes).
- Expensive params (reverb decay regenerates the impulse response) must be debounced.
- Select values arrive as strings, knobs as numbers. Store everything in `v` and read with `n(key)`.

## Event-driven voices

- **Use `createVoicePool(n, make, out)` from `voicePool.ts`, not `Tone.PolySynth`.** PolySynth drops notes ("Max polyphony exceeded") and shares one panner. The pool steals the oldest voice and pans each note.
- `pool.play({ freq, time, dur, vel, pan, hold }, tune)`. `hold` = full decay + release so the voice counts as busy. Apply timbre knobs in the `tune(synth, i)` callback with a version counter (see `lightClicks.ts`), not to all voices on every `set()`.
- Traffic events: `onPhaseChange((e) => …)` from `core/traffic` (phases `green`, `red`, `amber`, `redAmber`). Unsubscribe in `dispose()`. Position: `getSignalById(id)` + `screenPosition(lon, lat)` from `core/viewport` (x, y in -1..1; y = -1 is the top).
- Always rate-limit bursts (sliding window, `MAX_NOTES` per `WINDOW_MS`) and dedupe lanes of one signal group (`voiceId(id)` in `gate.ts`, or `createGateDeduper()`).

### Gate (`gate.ts`): which lights are audible

`GATES = ['screen', 'focus', 'zoom', 'cap 40']`, read with `gateGain(gate, id)` (0 = silent, else a loudness weight).
- `screen`: the `SCREEN_FOCUS` (16) intersections nearest the center from `MIN_SOUND_ZOOM` up, louder toward the center; call `setFocusSize(n)` from `core/listening` so the map highlights them.
- `focus`: only the intersections nearest the map center (count from the Focus knob).
- `zoom`: every visible light, equal loudness (can be 40+ events/s).
- `cap 40`: silent above `MAX_AUDIBLE` visible lights.

### Timing

- Instant (land with the visual flash): `Tone.immediate() + 0.005`.
- On the beat: `gridTime(grid)` from `clock.ts` with `GRIDS = ['off', '16n', '8n']` (returns now when off or clock stopped). Expose it as a `grid`/`quantize` select.
- Sequenced: `onStep((step, time) => …)` from `clock.ts`, ticks every 16th; always schedule at `time`. UI side: `useClock((s) => s.step)`. BPM via `setBpm`, synced delay times follow it live.

## Shared harmony (`harmony.ts`)

Key D everywhere (`ROOT = 62`). Map north/south picks the mode (lydian → aeolian), west/east the chord color; a two-chord vamp flips every 4 bars, changes land on bar lines and log `[harmony] …`.
- `root()`, `scale()`, `pentatonic()` (intervals), `chordTones()` (midi), `bassNote(useFifth)`, `isChordTone(midi)`.
- `noteFor(id, phase)`: stable per-light note; red → bass, amber → chord tone, green → pentatonic.
- Devices that have their own key expose a `harmony` select (`'follow'` default, `'manual'` uses their own root/scale).

## Faust worklet devices

For dense, sample-accurate polyphony as one WASM AudioWorklet. DSP in `faust/dsp/<name>.dsp`, compile with `npm run faust` (or `npm run faust -- bell`), **commit** `faust/build/<name>/dsp-module.wasm` + `dsp-meta.json`. Voices are spelled out as `par(i, N, voice(i))` with params `b<i>/freq|gate|gain|pan`. Wrap with `faustDevice({ id, name, dsp, params, faustParams, bind })` from `faust/faustDevice.ts`; `bind(hooks)` gets `param(label, value, time?)` and returns `{ start, set }` (subscribe to events in `start`). Allocate voices with `createAllocator` from `voiceAlloc.ts`. Notes before the worklet loads are dropped. Don't touch the private-field bridge in `faust/bridge.ts` unless it throws.

## Presets, share links, mappings

`rack/presets.ts`: add one entry to `PRESETS` (the first one loads on startup).

```ts
{
  name: 'My Preset', bpm: 96,
  tracks: [
    { name: 'Pad', volume: -3, devices: [
      { device: 'signal', values: { source: 'lights: activity', smooth: 0.6 } },
      { device: 'voicing', values: { chord: 'min9', bright: 900 } },
      { device: 'reverb', values: { decay: 7, mix: 0.35 } },
    ] },
  ],
  master: { name: 'Master', devices: [{ device: 'reverb', values: { decay: 3.5, mix: 0.22 } }, ...DEFAULT_MASTER] }, // optional
  mappings: [{ mod: [0, 0], target: [0, 1], key: 'bright', min: 400, max: 4000 }], // [track, device]; track -1 = master
}
```

- Only list params that differ from the defaults. Unknown device ids or keys log a warning on load, so check the catalog below.
- Optional track fields: `on` (per device), `pan`, `muted`, `solo`.
- Share links (`rack/share.ts`) store the same `Preset` shape as base64url JSON in `#rack=…`, so ids and keys must stay stable.
- Signal modulator sources live in `modulation/sources.ts` (`SOURCES`; prefixes `map:`, `lights:`, `cars:`, `bus:`, `time:`). New source: one entry with `level` (0..1) or `trigger` (hit counter). Mappings run in a 30 Hz loop in `modulation/mappings.ts` calling `inst.set(key, value)`, so any knob works.

## Device catalog (id · kind · param keys with defaults)

Snapshot; the device file is authoritative. Regenerate with a grep over `src/audio/devices/*.ts` if it looks stale.

**Sources**
- `lfo-synth`: wave=sawtooth, pitch=110, cutoff=900, reso=1, lfoWave=sine, target=filter, rate=0.5, depth=0.5, volume=-14
- `step-sequencer`: pattern, harmony=follow, sound=pluck (pluck|bass|bell|kick|hat), mode=up, rate=16n, note=57, length, prob=1, signal=none, decay=0.25, volume=-12
- `drum-kit-909`: step-row keys bd, sd, cp, hh, oh, lt, rim, rd (pattern strings), kick=0 (dB), tune=1, length, prob=1, signal=none, volume=-8
- `unison`: wave, pitch=110, voices=5, detune=25, spread=0.8, cutoff=3000, reso=0.7, volume=-16
- `voicing`: harmony=follow, root=D, octave=3, chord=min9, inversion=0, spread=open, wave=sawtooth, attack=1.5, release=3, bright=1500, volume=-20
- `noise`: color=pink, filterType=bandpass, cutoff=800, reso=1, lfoWave=sine, rate=0.1, depth=0.4, volume=-4
- `granular`: grain=0.2, overlap=0.1, position=0, window, rate=1, detune=0, reverse=off, volume=-10
- `light-clicks`: gate=screen, focus=16, decay=0.5, red=0.6, shine=0.3, volume=-10
- `signal-bells` / `signal-bells-faust`: harmony=follow, gate=focus, quantize=off (Tone only), focus=4, scale=pentatonic, octave=4, decay=1.2, harm=3.01, index=8, shine=0, volume=-12
- `signal-bass` / `signal-bass-faust`: gate=focus, grid=8n (Tone only), cutoff=260, decay=0.6, glide=0.04, volume=-14
- `kind-plucks` / `kind-plucks-faust`: root=D, scale=dorian, quantize=16n, gate=focus, length=1, ticks=-30, volume=-10
- `shruti`: root=D, octave=2, interval=fifth, reed=sawtooth, sub=0.4, drift=8, breath=0.4, breathRate=0.08, bright=1200, volume=-16
- `overtones`: harmony=follow, pitch=73.4, partials=10, tilt=0.55, shimmer=0.12, depth=0.85, odd=0.5, signal=none, volume=-14
- `choir`: root=D, octave=3, chord=minor, vowel=drift, morph=6, detune=14, vibrato=0.3, air=0.25, volume=-6
- `bowls`: root=D, scale=pent min, octave=4, range=6, density=8, decay=8, beat=1.5, shine=0.5, soft=0.01, signal=none, volume=-8
- `tape-loops`: root=F, scale=lydian, octave=4, voices=5, period=9, tone=glass, attack=0.4, release=5, bright=3500, volume=-14
- `district-drone`: district=auto, fade=4, bright=1, activity=0.6, noise=1, volume=-18

**Effects**
- `filter`: filterType=lowpass, slope=-24, cutoff=2000, reso=1, lfoWave=sine, rate=0.25, depth=0
- `amp`: drive=0, tone=20000, gain=0, pan=0
- `delay`: mode=ping-pong, sync=4n., time=350, feedback=0.45, damp=6000, mix=0.3
- `reverb`: decay=4, preDelay=0.02, mix=0.35
- `chorus`: rate=0.8, depth=0.6, delay=3.5, spread=180, mix=0.5
- `phaser`: rate=0.3, octaves=3, base=350, q=5, mix=0.5
- `crusher`: bits=6, mix=0.6
- `auto-pan`: wave=sine, rate=0.2, depth=0.8
- `dynamics`: trim=-6, threshold=-18, ratio=3, knee=10, attack=10, release=250, ceiling=-1

**Modulators**
- `signal`: source, invert=off, lo=0, hi=1, curve=1, smooth=0.3, decay=0.5, quantize=off

## Sound-design defaults that work here

- Leave headroom: device volumes around -10 to -20 dB; track strips sum at 0 dB into the master's trim → compressor → limiter.
- Busy light views fire many notes: keep decays short, clamp pan to ±0.8, scale velocity by `gateGain`.
- Glue ambient presets with a short master reverb; keep groove presets (drums, plucks) dry.
- Normalize stacked voices by power: `-10 * log10(count)` dB per voice.

## Don't

- Don't use `Tone.PolySynth` for event-driven voices.
- Don't rename device ids or param keys (breaks presets and share links); for a Faust replacement, point the old id at the new `create`.
- Don't add voices or devices in `App.tsx`; use `devices/index.ts` (rack) or `voices/index.ts` (always-on).
- Don't put UI code in devices, don't start the dev server, don't write tests.
