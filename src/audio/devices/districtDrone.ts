import * as Tone from 'tone'
import { createDeduper, inFocus } from '../../core/listening'
import { onPhaseChange } from '../../core/traffic'
import { viewport } from '../../core/viewport'
import { DISTRICTS, districtAt, districtView, showDistricts } from '../../core/districts'
import { db, fixed, pct, sec } from './format'
import type { DeviceDef, ParamValue } from './types'

interface Preset {
  /** MIDI note of the chord root */
  root: number
  /** Chord intervals; every second note is raised an octave for an open voicing */
  chord: number[]
  wave: 'sawtooth' | 'triangle' | 'sine' | 'square'
  /** Detune spread of the fat oscillator in cents */
  spread: number
  cutoff: number
  q: number
  /** Brown noise level 0..1 */
  noise: number
  /** Sine sub one octave below the root, 0..1 */
  sub: number
}

/**
 * One chord per district, all from the same key (D dorian = the white keys), so panning across a
 * border is a soft chord change and the Kind Plucks (default D dorian) always fit.
 */
const PRESETS: Record<string, Preset> = {
  // port and Elbe: deep, dark, water noise
  'Hamburg-Mitte': { root: 38, chord: [0, 7, 10, 14, 15], wave: 'sawtooth', spread: 20, cutoff: 600, q: 1, noise: 0.35, sub: 0.5 },
  // warm, detuned
  Altona: { root: 45, chord: [0, 3, 7, 10], wave: 'triangle', spread: 35, cutoff: 1300, q: 0.7, noise: 0.08, sub: 0.3 },
  // soft, choir-like
  'Eimsbüttel': { root: 53, chord: [0, 4, 7, 11], wave: 'sine', spread: 12, cutoff: 2000, q: 0.5, noise: 0, sub: 0.2 },
  // airport: airy, high
  'Hamburg-Nord': { root: 60, chord: [0, 4, 7, 11, 14], wave: 'triangle', spread: 25, cutoff: 3800, q: 0.5, noise: 0.12, sub: 0 },
  // calm, wide unison
  Wandsbek: { root: 43, chord: [0, 2, 7, 12, 14], wave: 'sawtooth', spread: 40, cutoff: 1000, q: 0.7, noise: 0.05, sub: 0.35 },
  // rural: open fifths
  Bergedorf: { root: 50, chord: [0, 7, 14, 21], wave: 'triangle', spread: 8, cutoff: 1600, q: 0.5, noise: 0.05, sub: 0.25 },
  // industry south of the Elbe: dark, resonant, metallic
  Harburg: { root: 40, chord: [0, 3, 7, 10, 13], wave: 'square', spread: 15, cutoff: 850, q: 7, noise: 0.2, sub: 0.4 },
}
const DISTRICT_OPTIONS = ['auto', ...DISTRICTS.map((d) => d.name)]
/** Group switches per second at the focused intersections that count as full activity (measured ~1.7/s for 4 busy junctions). */
const BUSY_RATE = 1.5
const ACTIVITY_WINDOW_MS = 10_000

const notesOf = (p: Preset) =>
  p.chord.map((i, idx) => Tone.Frequency(p.root + i + (idx % 2 === 1 ? 12 : 0), 'midi').toFrequency())

/**
 * Background drone that follows the district at the map center (Hamburg's 7 Bezirke, see ../districts.ts).
 * Each district has its own chord and timbre; switching crossfades between two pads.
 * Activity (group switches at the focused intersections, core/listening.ts) opens or closes the filter by up to ±1 octave.
 */
export const districtDrone: DeviceDef = {
  id: 'district-drone',
  name: 'District Drone',
  description: 'Drone chord and timbre by the district at the map center, brighter when busy',
  kind: 'source',
  params: [
    { type: 'select', key: 'district', label: 'District', options: DISTRICT_OPTIONS, default: 'auto' },
    { type: 'knob', key: 'fade', label: 'Fade', min: 0.5, max: 12, default: 4, log: true, format: sec },
    { type: 'knob', key: 'bright', label: 'Bright', min: 0.25, max: 4, default: 1, log: true, format: fixed(2) },
    { type: 'knob', key: 'activity', label: 'Activity', min: 0, max: 1, default: 0.6, format: pct },
    { type: 'knob', key: 'noise', label: 'Noise', min: 0, max: 2, default: 1, format: fixed(2) },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -18, format: db },
  ],

  create(initial) {
    const v: Record<string, ParamValue> = { ...initial }
    const out = new Tone.Volume()
    const filter = new Tone.Filter({ type: 'lowpass', frequency: 1000, Q: 1 }).connect(out)

    // Two pads, alternating: the new district attacks on one while the old one releases on the other.
    const pads = [0, 1].map(() => {
      const p = new Tone.PolySynth(Tone.Synth).connect(filter)
      p.maxPolyphony = 8
      p.volume.value = -8
      return p
    })
    let active = 0

    const subGain = new Tone.Gain(0).connect(out)
    const sub = new Tone.Oscillator({ type: 'sine', frequency: 40 }).connect(subGain).start()
    const noiseGain = new Tone.Gain(0).connect(out)
    const noiseFilter = new Tone.Filter({ type: 'lowpass', frequency: 450 }).connect(noiseGain)
    const noise = new Tone.Noise('brown').connect(noiseFilter).start()

    let current: string | null = null
    let preset: Preset | null = null
    let activity = 0

    function applyLevels(ramp: number) {
      if (!preset) return
      const cutoff = preset.cutoff * (v.bright as number) * 2 ** ((v.activity as number) * (activity * 2 - 1))
      filter.frequency.rampTo(Math.min(16000, cutoff), ramp)
      filter.Q.rampTo(preset.q, ramp)
      noiseGain.gain.rampTo(preset.noise * (v.noise as number) * 0.5, ramp)
      subGain.gain.rampTo(preset.sub * 0.35, ramp)
    }

    function switchTo(name: string) {
      if (name === current || !PRESETS[name]) return
      current = name
      preset = PRESETS[name]
      const fade = v.fade as number
      const now = Tone.now()
      pads[active].releaseAll(now)
      active = 1 - active
      const pad = pads[active]
      pad.set({
        oscillator: { type: `fat${preset.wave}`, count: 3, spread: preset.spread } as Tone.OmniOscillatorOptions,
        envelope: { attack: fade, decay: 0.5, sustain: 1, release: fade },
      })
      pad.triggerAttack(notesOf(preset), now + 0.05, 0.6)
      sub.frequency.rampTo(Tone.Frequency(preset.root - 12, 'midi').toFrequency(), fade)
      applyLevels(fade)
      districtView.setState({ current: name })
      console.info(`[audio] district drone: ${name}`)
    }

    function follow() {
      if (v.district !== 'auto') return switchTo(v.district as string)
      const [lon, lat] = viewport.getState().center
      const name = districtAt(lon, lat)
      if (name) switchTo(name) // outside Hamburg: keep the last district
    }

    let lastCenter = viewport.getState().center
    const unsubViewport = viewport.subscribe((s) => {
      if (s.center === lastCenter) return
      lastCenter = s.center
      follow()
    })

    const firstOfGroup = createDeduper()
    let events: number[] = []
    const unsubPhase = onPhaseChange((e) => {
      if (inFocus(e.id) && firstOfGroup(e)) events.push(performance.now())
    })
    const timer = setInterval(() => {
      const now = performance.now()
      events = events.filter((t) => now - t < ACTIVITY_WINDOW_MS)
      activity = Math.min(1, events.length / (ACTIVITY_WINDOW_MS / 1000) / BUSY_RATE)
      applyLevels(1.5)
    }, 500)

    out.volume.value = v.volume as number
    const hideDistricts = showDistricts()
    follow()

    return {
      output: out,
      set(key, value) {
        v[key] = value
        if (key === 'volume') out.volume.rampTo(value as number, 0.05)
        if (key === 'district') {
          current = null
          follow()
        }
        applyLevels(0.2)
      },
      dispose() {
        unsubViewport()
        unsubPhase()
        clearInterval(timer)
        hideDistricts()
        ;[...pads, sub, subGain, noise, noiseFilter, noiseGain, filter, out].forEach((n) => n.dispose())
      },
    }
  },
}
