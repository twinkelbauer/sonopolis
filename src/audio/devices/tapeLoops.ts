import * as Tone from 'tone'
import { db, int, sec } from './format'
import { ROOTS, SCALE_NAMES, degree, mtof, rootMidi } from './scales'
import type { DeviceDef, ParamValue } from './types'

const TONES = ['glass', 'soft', 'reed', 'felt'] as const
/** Incommensurate loop lengths: the voices drift in and out of phase and never repeat as a whole. */
const RATIOS = [1, 1.37, 1.618, 1.93, 2.33, 2.71, 3.17]

function makeSynth(tone: string, attack: number, release: number): Tone.PolySynth {
  const envelope = { attack, decay: 1.5, sustain: 0.3, release }
  if (tone === 'glass')
    return new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3.5,
      modulationIndex: 1.6,
      envelope,
      modulationEnvelope: { attack: attack * 0.5, decay: 2, sustain: 0.1, release },
    })
  if (tone === 'felt')
    return new Tone.PolySynth(Tone.AMSynth, { harmonicity: 2, envelope, oscillator: { type: 'sine' } })
  return new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: tone === 'reed' ? 'fattriangle' : 'sine' } as Tone.OmniOscillatorOptions,
    envelope,
  })
}

/**
 * Generative "Music for Airports" style loops: each voice owns one scale note and repeats it on its own
 * loop length. The lengths share no common period, so the phrase keeps recombining without repeating.
 */
export const tapeLoops: DeviceDef = {
  id: 'tape-loops',
  name: 'Tape Loops',
  description: 'Eno-style phase loops: notes repeating on incommensurate periods',
  kind: 'source',
  params: [
    { type: 'select', key: 'root', label: 'Root', options: ROOTS, default: 'F' },
    { type: 'select', key: 'scale', label: 'Scale', options: SCALE_NAMES, default: 'lydian' },
    { type: 'knob', key: 'octave', label: 'Octave', min: 2, max: 6, default: 4, format: int },
    { type: 'knob', key: 'voices', label: 'Voices', min: 2, max: RATIOS.length, default: 5, format: int },
    { type: 'knob', key: 'period', label: 'Loop', min: 2, max: 30, default: 9, log: true, format: sec },
    { type: 'select', key: 'tone', label: 'Tone', options: TONES, default: 'glass' },
    { type: 'knob', key: 'attack', label: 'Attack', min: 0.005, max: 4, default: 0.4, log: true, format: sec },
    { type: 'knob', key: 'release', label: 'Release', min: 0.5, max: 12, default: 5, log: true, format: sec },
    { type: 'knob', key: 'bright', label: 'Bright', min: 300, max: 12000, default: 3500, log: true, format: (v) => `${Math.round(v)} Hz` },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -14, format: db },
  ],

  create(initial) {
    const v: Record<string, ParamValue> = { ...initial }
    const filter = new Tone.Filter({ type: 'lowpass', Q: 0.3 })
    const out = new Tone.Volume()
    filter.connect(out)

    let synth: Tone.PolySynth | null = null
    let synthKey = ''
    // next trigger time per voice (seconds, Tone clock); staggered so they don't start together
    let next: number[] = []

    function apply() {
      const n = (k: string) => v[k] as number
      const key = `${v.tone}|${n('attack').toFixed(3)}|${n('release').toFixed(2)}`
      if (key !== synthKey) {
        const old = synth
        if (old) {
          old.releaseAll()
          setTimeout(() => old.dispose(), n('release') * 1000 + 500)
        }
        synth = makeSynth(v.tone as string, n('attack'), n('release')).connect(filter)
        synth.maxPolyphony = 16
        synth.volume.value = -8
        synthKey = key
      }
      const count = Math.round(n('voices'))
      const now = Tone.now()
      while (next.length < count) next.push(now + 0.2 + Math.random() * n('period') * RATIOS[next.length])
      next.length = count
      filter.frequency.rampTo(n('bright'), 0.05)
      out.volume.rampTo(n('volume'), 0.05)
    }

    const tick = setInterval(() => {
      if (!synth) return
      const now = Tone.now()
      const base = rootMidi(v.root as string, v.octave as number)
      next.forEach((t, i) => {
        if (t > now + 0.1) return
        // voices stack every other scale degree (thirds-ish), climbing over ~2 octaves
        const note = base + degree(v.scale as string, i * 2 - 2)
        const len = (v.period as number) * RATIOS[i]
        synth!.triggerAttackRelease(mtof(note), Math.min(len * 0.4, 3), Math.max(t, now + 0.02), 0.35 + Math.random() * 0.25)
        next[i] = Math.max(t, now) + len
      })
    }, 50)

    apply()

    return {
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        clearInterval(tick)
        synth?.dispose()
        filter.dispose()
        out.dispose()
      },
    }
  },
}
