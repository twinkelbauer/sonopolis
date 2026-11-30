import * as Tone from 'tone'
import { fixed, hz, pct } from './format'
import type { DeviceDef, ParamValue } from './types'

/** Sweeping allpass phaser. */
export const phaser: DeviceDef = {
  id: 'phaser',
  name: 'Phaser',
  description: 'Sweeping phaser',
  kind: 'effect',
  params: [
    { type: 'knob', key: 'rate', label: 'Rate', min: 0.02, max: 10, default: 0.3, log: true, format: hz },
    { type: 'knob', key: 'octaves', label: 'Octaves', min: 0.5, max: 6, default: 3, format: fixed(1) },
    { type: 'knob', key: 'base', label: 'Base', min: 50, max: 2000, default: 350, log: true, format: hz },
    { type: 'knob', key: 'q', label: 'Q', min: 0.5, max: 20, default: 5, log: true, format: fixed(1) },
    { type: 'knob', key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.5, format: pct },
  ],

  create(initial) {
    const fx = new Tone.Phaser()
    const v: Record<string, ParamValue> = { ...initial }

    function apply() {
      const n = (k: string) => v[k] as number
      fx.frequency.rampTo(n('rate'), 0.05)
      fx.octaves = n('octaves')
      fx.baseFrequency = n('base')
      fx.Q.rampTo(n('q'), 0.05)
      fx.wet.rampTo(n('mix'), 0.05)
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
