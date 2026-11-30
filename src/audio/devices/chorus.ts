import * as Tone from 'tone'
import { hz, int, ms, pct } from './format'
import type { DeviceDef, ParamValue } from './types'

/** Stereo chorus: thickens and widens anything in front of it. */
export const chorus: DeviceDef = {
  id: 'chorus',
  name: 'Chorus',
  description: 'Stereo chorus, thickens and widens',
  kind: 'effect',
  params: [
    { type: 'knob', key: 'rate', label: 'Rate', min: 0.05, max: 10, default: 0.8, log: true, format: hz },
    { type: 'knob', key: 'depth', label: 'Depth', min: 0, max: 1, default: 0.6, format: pct },
    { type: 'knob', key: 'delay', label: 'Delay', min: 2, max: 20, default: 3.5, format: ms },
    { type: 'knob', key: 'spread', label: 'Spread', min: 0, max: 180, default: 180, format: (v) => `${int(v)}°` },
    { type: 'knob', key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.5, format: pct },
  ],

  create(initial) {
    const fx = new Tone.Chorus().start()
    const v: Record<string, ParamValue> = { ...initial }

    function apply() {
      const n = (k: string) => v[k] as number
      fx.frequency.rampTo(n('rate'), 0.05)
      fx.depth = n('depth')
      fx.delayTime = n('delay')
      fx.spread = n('spread')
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
