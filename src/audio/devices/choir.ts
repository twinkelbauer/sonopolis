import * as Tone from 'tone'
import { cents, db, int, pct, sec } from './format'
import { ROOTS, mtof, rand, rootMidi } from './scales'
import type { DeviceDef, ParamValue } from './types'

/** Formant frequencies (F1, F2, F3) for sung vowels. */
const VOWELS: Record<string, [number, number, number]> = {
  a: [800, 1150, 2900],
  e: [400, 1700, 2600],
  i: [300, 2200, 3000],
  o: [450, 800, 2830],
  u: [325, 700, 2530],
}
const VOWEL_OPTS = [...Object.keys(VOWELS), 'drift'] as const
const FORMANT_GAIN = [1, 0.5, 0.25]
const FORMANT_Q = [6, 9, 12]

/** Four voices per chord; three-note chords double the root an octave up. */
const CHORDS: Record<string, number[]> = {
  unison: [0, 0, 12, 12],
  fifth: [0, 7, 12, 19],
  minor: [0, 3, 7, 12],
  major: [0, 4, 7, 12],
  sus2: [0, 2, 7, 14],
  min7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
}

/**
 * Wordless choir pad: detuned sawtooth voices with gentle vibrato through three parallel formant
 * filters. "drift" slowly morphs between vowels at random.
 */
export const choir: DeviceDef = {
  id: 'choir',
  name: 'Choir',
  description: 'Formant-filtered "aah/ooh" choir pad with vowel drift',
  kind: 'source',
  params: [
    { type: 'select', key: 'root', label: 'Root', options: ROOTS, default: 'D' },
    { type: 'knob', key: 'octave', label: 'Octave', min: 2, max: 4, default: 3, format: int },
    { type: 'select', key: 'chord', label: 'Chord', options: Object.keys(CHORDS), default: 'minor' },
    { type: 'select', key: 'vowel', label: 'Vowel', options: VOWEL_OPTS, default: 'drift' },
    { type: 'knob', key: 'morph', label: 'Morph', min: 1, max: 20, default: 6, log: true, format: sec },
    { type: 'knob', key: 'detune', label: 'Detune', min: 0, max: 40, default: 14, format: cents },
    { type: 'knob', key: 'vibrato', label: 'Vibrato', min: 0, max: 1, default: 0.3, format: pct },
    { type: 'knob', key: 'air', label: 'Air', min: 0, max: 1, default: 0.25, format: pct },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 6, default: -6, format: db },
  ],

  create(initial) {
    const out = new Tone.Volume()
    const bus = new Tone.Gain(0.5)
    const formants = FORMANT_GAIN.map((g, i) => {
      const level = new Tone.Gain(g).connect(out)
      const bp = new Tone.Filter({ type: 'bandpass', Q: FORMANT_Q[i] }).connect(level)
      bus.connect(bp)
      return { bp, level }
    })

    // breath noise through the same formants
    const breath = new Tone.Noise('pink')
    const breathLevel = new Tone.Gain(0).connect(bus)
    breath.connect(breathLevel)

    const vib = new Tone.LFO({ frequency: 5, min: -1, max: 1 })
    const vibDepth = new Tone.Gain(0)
    vib.connect(vibDepth)

    const voices = [0, 1, 2, 3].map((i) => {
      const pan = new Tone.Panner((i / 3) * 1.2 - 0.6).connect(bus)
      const osc = new Tone.FatOscillator({ type: 'sawtooth', count: 3, spread: 14, volume: -10 }).connect(pan)
      vibDepth.connect(osc.detune)
      osc.start()
      return { osc, pan }
    })

    const v: Record<string, ParamValue> = { ...initial }
    const ramp = 0.1
    let vowel = 'a'

    function setVowel(name: string, time: number) {
      vowel = name
      VOWELS[name].forEach((f, i) => formants[i].bp.frequency.rampTo(f, time))
    }

    function apply() {
      const n = (k: string) => v[k] as number
      const root = rootMidi(v.root as string, n('octave'))
      CHORDS[v.chord as string].forEach((iv, i) => {
        voices[i].osc.frequency.rampTo(mtof(root + iv), 0.4)
        voices[i].osc.spread = n('detune')
      })
      vibDepth.gain.rampTo(n('vibrato') * 30, ramp) // up to ±30 cents
      breathLevel.gain.rampTo(n('air') * 0.4, ramp)
      out.volume.rampTo(n('volume'), ramp)
      if (v.vowel !== 'drift' && v.vowel !== vowel) setVowel(v.vowel as string, 0.5)
    }

    // drift: glide to a random other vowel every morph period (± jitter)
    let timer: ReturnType<typeof setTimeout>
    function drift() {
      const m = v.morph as number
      if (v.vowel === 'drift') {
        const others = Object.keys(VOWELS).filter((k) => k !== vowel)
        setVowel(others[Math.floor(Math.random() * others.length)], m)
      }
      timer = setTimeout(drift, m * rand(800, 1300))
    }

    setVowel(v.vowel === 'drift' ? 'a' : (v.vowel as string), 0.01)
    apply()
    breath.start()
    vib.start()
    drift()

    return {
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        clearTimeout(timer)
        voices.forEach(({ osc, pan }) => {
          osc.dispose()
          pan.dispose()
        })
        formants.forEach(({ bp, level }) => {
          bp.dispose()
          level.dispose()
        })
        ;[out, bus, breath, breathLevel, vib, vibDepth].forEach((node) => node.dispose())
      },
    }
  },
}
