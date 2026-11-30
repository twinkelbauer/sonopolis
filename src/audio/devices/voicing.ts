import * as Tone from 'tone'
import { chordTones, harmony } from '../harmony'
import { WAVES, db, hz, int, sec } from './format'
import type { DeviceDef, ParamValue } from './types'

const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const
const CHORDS: Record<string, number[]> = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  dom7: [0, 4, 7, 10],
  maj9: [0, 4, 7, 11, 14],
  min9: [0, 3, 7, 10, 14],
  '6/9': [0, 4, 9, 14],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  add9: [0, 4, 7, 14],
  quartal: [0, 5, 10, 15],
}
const SPREADS = ['close', 'open', 'wide'] as const

/** MIDI notes of the voiced chord. */
function voice(v: Record<string, ParamValue>): number[] {
  const root = 12 * ((v.octave as number) + 1) + ROOTS.indexOf(v.root as (typeof ROOTS)[number])
  // follow: the shared harmony's chord (around D4), moved to this device's octave
  let notes =
    v.harmony === 'follow'
      ? chordTones().map((n) => n + 12 * ((v.octave as number) - 4))
      : CHORDS[v.chord as string].map((i) => root + i)
  // inversion k: move the k lowest notes up an octave
  const inv = Math.round(v.inversion as number) % notes.length
  notes = [...notes.slice(inv), ...notes.slice(0, inv).map((n) => n + 12)]
  if (v.spread !== 'close') notes = notes.map((n, i) => (i % 2 === 1 ? n + 12 : n)) // drop/raise every second note
  if (v.spread === 'wide') notes = [notes[0] - 12, ...notes] // add a sub bass
  return notes
}

/** Sustained chord pad (detuned fat oscillators, slow envelope). Root, chord type, inversion and spread form the voicing. */
export const voicing: DeviceDef = {
  id: 'voicing',
  name: 'Voicing',
  description: 'Sustained chord pad with chord type, inversion and spread',
  kind: 'source',
  params: [
    { type: 'select', key: 'harmony', label: 'Harmony', options: ['follow', 'manual'], default: 'follow' },
    { type: 'select', key: 'root', label: 'Root', options: ROOTS, default: 'D' },
    { type: 'knob', key: 'octave', label: 'Octave', min: 1, max: 5, default: 3, format: int },
    { type: 'select', key: 'chord', label: 'Chord', options: Object.keys(CHORDS), default: 'min9' },
    { type: 'knob', key: 'inversion', label: 'Invert', min: 0, max: 4, default: 0, format: int },
    { type: 'select', key: 'spread', label: 'Spread', options: SPREADS, default: 'open' },
    { type: 'select', key: 'wave', label: 'Wave', options: WAVES, default: 'sawtooth' },
    { type: 'knob', key: 'attack', label: 'Attack', min: 0.01, max: 8, default: 1.5, log: true, format: sec },
    { type: 'knob', key: 'release', label: 'Release', min: 0.05, max: 10, default: 3, log: true, format: sec },
    { type: 'knob', key: 'bright', label: 'Bright', min: 100, max: 12000, default: 1500, log: true, format: hz },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -20, format: db },
  ],

  create(initial) {
    const synth = new Tone.PolySynth(Tone.Synth)
    synth.maxPolyphony = 24
    const filter = new Tone.Filter({ type: 'lowpass', Q: 0.5 })
    const out = new Tone.Volume()
    synth.chain(filter, out)

    const v: Record<string, ParamValue> = { ...initial }
    const n = (k: string) => v[k] as number
    const ramp = 0.05
    let held: number[] = []
    let heldKey = ''
    let wave = ''
    let envKey = ''

    // Each knob touches only what it changes: synth.set() walks all 24 voices, so Bright and Volume
    // (the ones presets map at 30 Hz) must ramp directly and never go through it.
    function applyTimbre() {
      if (v.wave !== wave) {
        wave = v.wave as string
        synth.set({ oscillator: { type: `fat${wave}`, count: 3, spread: 18 } as Tone.OmniOscillatorOptions })
      }
      const env = `${n('attack')},${n('release')}`
      if (env !== envKey) {
        envKey = env
        synth.set({ envelope: { attack: n('attack'), decay: 0.5, sustain: 1, release: n('release') } })
      }
    }
    function applyLevels() {
      filter.frequency.rampTo(n('bright'), ramp)
      out.volume.rampTo(n('volume'), ramp)
    }
    // re-voice only when the notes actually change
    function revoice() {
      const notes = voice(v)
      const key = notes.join(',')
      if (key === heldKey) return
      const freqs = (ms: number[]) => ms.map((m) => Tone.Frequency(m, 'midi').toFrequency())
      if (held.length) synth.triggerRelease(freqs(held))
      synth.triggerAttack(freqs(notes), undefined, 0.6)
      held = notes
      heldKey = key
    }

    applyTimbre()
    applyLevels()
    revoice()
    const unsubHarmony = harmony.subscribe(() => {
      if (v.harmony === 'follow') revoice()
    })

    return {
      output: out,
      set(key, value) {
        v[key] = value
        if (key === 'wave' || key === 'attack' || key === 'release') applyTimbre()
        else if (key === 'bright' || key === 'volume') applyLevels()
        else revoice()
      },
      dispose() {
        unsubHarmony()
        synth.releaseAll()
        ;[synth, filter, out].forEach((node) => node.dispose())
      },
    }
  },
}
