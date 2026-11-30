import * as Tone from 'tone'
import { WAVES, db, fixed, hz, pct } from './format'
import type { DeviceDef, ParamValue } from './types'

const COLORS = ['white', 'pink', 'brown'] as const
const TYPES = ['lowpass', 'bandpass', 'highpass', 'notch'] as const

/** Noise → resonant filter with a slow LFO sweep → volume. Wind, surf, tyre hiss. */
export const noise: DeviceDef = {
  id: 'noise',
  name: 'Noise',
  description: 'Filtered noise with a slow sweep (wind, surf, hiss)',
  kind: 'source',
  params: [
    { type: 'select', key: 'color', label: 'Color', options: COLORS, default: 'pink' },
    { type: 'select', key: 'filterType', label: 'Filter', options: TYPES, default: 'bandpass' },
    { type: 'knob', key: 'cutoff', label: 'Cutoff', min: 60, max: 16000, default: 800, log: true, format: hz },
    { type: 'knob', key: 'reso', label: 'Reso', min: 0.1, max: 15, default: 2, log: true, format: fixed(1) },
    { type: 'select', key: 'lfoWave', label: 'Sweep', options: WAVES, default: 'sine' },
    { type: 'knob', key: 'rate', label: 'Rate', min: 0.02, max: 10, default: 0.1, log: true, format: hz },
    { type: 'knob', key: 'depth', label: 'Depth', min: 0, max: 1, default: 0.4, format: pct },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -18, format: db },
  ],
  displays: [
    { type: 'lfo', wave: 'lfoWave', rate: 'rate', depth: 'depth' },
    { type: 'filter', cutoff: 'cutoff', reso: 'reso', typeKey: 'filterType', mod: { depth: 'depth', octaves: 3 } },
  ],

  create(initial) {
    const src = new Tone.Noise(initial.color as Tone.NoiseType)
    const filter = new Tone.Filter()
    const out = new Tone.Volume()
    src.chain(filter, out)

    const lfo = new Tone.LFO({ min: -1, max: 1 })
    const toCutoff = new Tone.Gain(0).connect(filter.detune) // cents
    lfo.connect(toCutoff)

    const v: Record<string, ParamValue> = { ...initial }
    const ramp = 0.05

    function apply() {
      const n = (k: string) => v[k] as number
      if (src.type !== v.color) src.type = v.color as Tone.NoiseType
      filter.type = v.filterType as BiquadFilterType
      filter.frequency.rampTo(n('cutoff'), ramp)
      filter.Q.rampTo(n('reso'), ramp)
      lfo.type = v.lfoWave as OscillatorType
      lfo.frequency.rampTo(n('rate'), ramp)
      toCutoff.gain.rampTo(n('depth') * 3600, ramp) // up to ±3 octaves
      out.volume.rampTo(n('volume'), ramp)
    }

    apply()
    src.start()
    lfo.start()

    return {
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        ;[src, filter, out, lfo, toCutoff].forEach((node) => node.dispose())
      },
    }
  },
}
