import * as Tone from 'tone'
import { WAVES, fixed, hz, pct } from './format'
import type { DeviceDef, ParamValue } from './types'

const TYPES = ['lowpass', 'highpass', 'bandpass', 'notch'] as const
const SLOPES = ['-12', '-24', '-48'] as const

/** Resonant multimode filter with an optional LFO on the cutoff (auto-filter). */
export const filter: DeviceDef = {
  id: 'filter',
  name: 'Filter',
  description: 'Multimode filter with cutoff LFO',
  kind: 'effect',
  params: [
    { type: 'select', key: 'filterType', label: 'Type', options: TYPES, default: 'lowpass' },
    { type: 'select', key: 'slope', label: 'Slope', options: SLOPES, default: '-24' },
    { type: 'knob', key: 'cutoff', label: 'Cutoff', min: 30, max: 18000, default: 2000, log: true, format: hz },
    { type: 'knob', key: 'reso', label: 'Reso', min: 0.1, max: 15, default: 1, log: true, format: fixed(1) },
    { type: 'select', key: 'lfoWave', label: 'LFO', options: WAVES, default: 'sine' },
    { type: 'knob', key: 'rate', label: 'Rate', min: 0.02, max: 20, default: 0.25, log: true, format: hz },
    { type: 'knob', key: 'depth', label: 'Depth', min: 0, max: 1, default: 0, format: pct },
  ],
  displays: [
    { type: 'lfo', wave: 'lfoWave', rate: 'rate', depth: 'depth' },
    { type: 'filter', cutoff: 'cutoff', reso: 'reso', typeKey: 'filterType', mod: { depth: 'depth', octaves: 3 } },
  ],

  create(initial) {
    const f = new Tone.Filter()
    const lfo = new Tone.LFO({ min: -1, max: 1 })
    const toCutoff = new Tone.Gain(0).connect(f.detune) // cents
    lfo.connect(toCutoff)

    const v: Record<string, ParamValue> = { ...initial }
    const ramp = 0.05

    function apply() {
      const n = (k: string) => v[k] as number
      f.type = v.filterType as BiquadFilterType
      const rolloff = Number(v.slope) as Tone.FilterRollOff
      if (f.rolloff !== rolloff) f.rolloff = rolloff
      f.frequency.rampTo(n('cutoff'), ramp)
      f.Q.rampTo(n('reso'), ramp)
      lfo.type = v.lfoWave as OscillatorType
      lfo.frequency.rampTo(n('rate'), ramp)
      toCutoff.gain.rampTo(n('depth') * 3600, ramp) // up to ±3 octaves
    }

    apply()
    lfo.start()

    return {
      input: f,
      output: f,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        ;[f, lfo, toCutoff].forEach((node) => node.dispose())
      },
    }
  },
}
