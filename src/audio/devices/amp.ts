import * as Tone from 'tone'
import { db, fixed, hz, pct } from './format'
import type { DeviceDef, ParamValue } from './types'

/** Drive (waveshaper) → tone (lowpass) → gain → pan. */
export const amp: DeviceDef = {
  id: 'amp',
  name: 'Amp',
  description: 'Drive, tone, gain and pan',
  kind: 'effect',
  params: [
    { type: 'knob', key: 'drive', label: 'Drive', min: 0, max: 1, default: 0, format: pct },
    { type: 'knob', key: 'tone', label: 'Tone', min: 200, max: 20000, default: 20000, log: true, format: hz },
    { type: 'knob', key: 'gain', label: 'Gain', min: -36, max: 12, default: 0, format: db },
    { type: 'knob', key: 'pan', label: 'Pan', min: -1, max: 1, default: 0, format: fixed(2) },
  ],

  create(initial) {
    const dist = new Tone.Distortion({ distortion: 0, oversample: '2x', wet: 0 })
    const tone = new Tone.Filter({ type: 'lowpass', Q: 0.7 })
    const gain = new Tone.Volume()
    const pan = new Tone.Panner()
    dist.chain(tone, gain, pan)

    const v: Record<string, ParamValue> = { ...initial }
    const ramp = 0.05

    function apply() {
      const n = (k: string) => v[k] as number
      dist.distortion = n('drive')
      dist.wet.rampTo(Math.min(1, n('drive') * 4), ramp) // fully clean at 0
      tone.frequency.rampTo(n('tone'), ramp)
      gain.volume.rampTo(n('gain'), ramp)
      pan.pan.rampTo(n('pan'), ramp)
    }

    apply()

    return {
      input: dist,
      output: pan,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        ;[dist, tone, gain, pan].forEach((node) => node.dispose())
      },
    }
  },
}
