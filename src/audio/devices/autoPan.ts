import * as Tone from 'tone'
import { WAVES, hz, pct } from './format'
import type { DeviceDef, ParamValue } from './types'

/** LFO-driven stereo panning. */
export const autoPan: DeviceDef = {
  id: 'auto-pan',
  name: 'Auto Pan',
  description: 'Moves the sound between left and right',
  kind: 'effect',
  params: [
    { type: 'select', key: 'wave', label: 'Wave', options: WAVES, default: 'sine' },
    { type: 'knob', key: 'rate', label: 'Rate', min: 0.02, max: 10, default: 0.2, log: true, format: hz },
    { type: 'knob', key: 'depth', label: 'Depth', min: 0, max: 1, default: 0.8, format: pct },
  ],
  displays: [{ type: 'lfo', wave: 'wave', rate: 'rate', depth: 'depth' }],

  create(initial) {
    const fx = new Tone.AutoPanner().start()
    const v: Record<string, ParamValue> = { ...initial }

    function apply() {
      fx.type = v.wave as OscillatorType
      fx.frequency.rampTo(v.rate as number, 0.05)
      fx.depth.rampTo(v.depth as number, 0.05)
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
