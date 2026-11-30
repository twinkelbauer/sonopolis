import * as Tone from 'tone'
import { pct, sec } from './format'
import type { DeviceDef, ParamValue } from './types'

/** Convolution reverb. Decay/pre-delay changes regenerate the impulse response, so they are debounced. */
export const reverb: DeviceDef = {
  id: 'reverb',
  name: 'Reverb',
  description: 'Convolution reverb, from room to endless hall',
  kind: 'effect',
  params: [
    { type: 'knob', key: 'decay', label: 'Decay', min: 0.2, max: 30, default: 4, log: true, format: sec },
    { type: 'knob', key: 'preDelay', label: 'Pre-delay', min: 0, max: 0.25, default: 0.02, format: sec },
    { type: 'knob', key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.35, format: pct },
  ],

  create(initial) {
    const v: Record<string, ParamValue> = { ...initial }
    const rev = new Tone.Reverb({ decay: v.decay as number, preDelay: v.preDelay as number, wet: v.mix as number })
    let timer: ReturnType<typeof setTimeout> | undefined

    return {
      input: rev,
      output: rev,
      set(key, value) {
        v[key] = value
        if (key === 'mix') {
          rev.wet.rampTo(value as number, 0.05)
          return
        }
        clearTimeout(timer)
        timer = setTimeout(() => {
          rev.decay = v.decay as number
          rev.preDelay = v.preDelay as number
        }, 200)
      },
      dispose() {
        clearTimeout(timer)
        rev.dispose()
      },
    }
  },
}
