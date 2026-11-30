import * as Tone from 'tone'
import { db, ms } from './format'
import type { DeviceDef, ParamValue } from './types'

/**
 * Trim → compressor → brickwall limiter. The master track's safety net (every preset puts one last
 * on the master), also usable on a track. Trim gives the compressor headroom: track strips sum at
 * 0 dB. The limiter alone (ratio 20, 10 ms release) used to duck the whole mix on every loud hit.
 * The display scrolls the gain reduction, so pumping is visible.
 */
export const dynamics: DeviceDef = {
  id: 'dynamics',
  name: 'Dynamics',
  description: 'Trim, gentle compressor and brickwall limiter',
  kind: 'effect',
  params: [
    { type: 'knob', key: 'trim', label: 'Trim', min: -24, max: 12, default: -6, format: db },
    { type: 'knob', key: 'threshold', label: 'Thresh', min: -60, max: 0, default: -18, format: db },
    { type: 'knob', key: 'ratio', label: 'Ratio', min: 1, max: 20, default: 3, log: true, format: (v) => `${v.toFixed(1)}:1` },
    { type: 'knob', key: 'knee', label: 'Knee', min: 0, max: 40, default: 10, format: db },
    { type: 'knob', key: 'attack', label: 'Attack', min: 1, max: 100, default: 10, log: true, format: ms },
    { type: 'knob', key: 'release', label: 'Release', min: 20, max: 1000, default: 250, log: true, format: ms },
    { type: 'knob', key: 'ceiling', label: 'Ceiling', min: -12, max: 0, default: -1, format: db },
  ],
  /** Scrolling gain reduction (0 = none, 1 = -24 dB). */
  displays: [{ type: 'signal' }],

  create(initial) {
    const v: Record<string, ParamValue> = { ...initial }
    const n = (k: string) => v[k] as number
    const trim = new Tone.Volume(n('trim'))
    const comp = new Tone.Compressor({
      threshold: n('threshold'),
      ratio: n('ratio'),
      knee: n('knee'),
      attack: n('attack') / 1000,
      release: n('release') / 1000,
    })
    const limiter = new Tone.Limiter(n('ceiling'))
    trim.chain(comp, limiter)
    const ramp = 0.05
    const reduction = () => comp.reduction + limiter.reduction

    return {
      input: trim,
      output: limiter,
      set(key, value) {
        v[key] = value
        const x = value as number
        if (key === 'trim') trim.volume.rampTo(x, ramp)
        else if (key === 'threshold') comp.threshold.rampTo(x, ramp)
        else if (key === 'ratio') comp.ratio.rampTo(x, ramp)
        else if (key === 'knee') comp.knee.rampTo(x, ramp)
        else if (key === 'attack') comp.attack.rampTo(x / 1000, ramp)
        else if (key === 'release') comp.release.rampTo(x / 1000, ramp)
        else if (key === 'ceiling') limiter.threshold.rampTo(x, ramp)
      },
      reduction,
      modValue: () => Math.min(1, Math.max(0, -reduction() / 24)),
      dispose() {
        ;[trim, comp, limiter].forEach((node) => node.dispose())
      },
    }
  },
}
