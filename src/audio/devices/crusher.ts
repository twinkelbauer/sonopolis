import * as Tone from 'tone'
import { fixed, pct } from './format'
import type { DeviceDef, ParamValue } from './types'

/** Bit-depth reduction for lo-fi grit. */
export const crusher: DeviceDef = {
  id: 'crusher',
  name: 'Bitcrusher',
  description: 'Lo-fi bit reduction',
  kind: 'effect',
  params: [
    { type: 'knob', key: 'bits', label: 'Bits', min: 1, max: 16, default: 6, format: fixed(1) },
    { type: 'knob', key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.6, format: pct },
  ],

  create(initial) {
    const fx = new Tone.BitCrusher()
    const v: Record<string, ParamValue> = { ...initial }

    function apply() {
      fx.bits.rampTo(v.bits as number, 0.05)
      fx.wet.rampTo(v.mix as number, 0.05)
    }

    apply()

    return {
      input: fx,
      output: fx,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        fx.dispose()
      },
    }
  },
}
