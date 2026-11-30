import * as Tone from 'tone'
import { WAVES, cents, db, fixed, hz, int, pct } from './format'
import type { DeviceDef, ParamValue } from './types'

/** Supersaw-style stack: N detuned oscillators spread across the stereo field → lowpass → volume. */
export const unison: DeviceDef = {
  id: 'unison',
  name: 'Unison',
  description: 'Stack of detuned oscillators spread in stereo',
  kind: 'source',
  params: [
    { type: 'select', key: 'wave', label: 'Wave', options: WAVES, default: 'sawtooth' },
    { type: 'knob', key: 'pitch', label: 'Pitch', min: 30, max: 1000, default: 110, log: true, format: hz },
    { type: 'knob', key: 'voices', label: 'Voices', min: 1, max: 9, default: 5, format: int },
    { type: 'knob', key: 'detune', label: 'Detune', min: 0, max: 100, default: 25, format: cents },
    { type: 'knob', key: 'spread', label: 'Spread', min: 0, max: 1, default: 0.8, format: pct },
    { type: 'knob', key: 'cutoff', label: 'Cutoff', min: 60, max: 16000, default: 3000, log: true, format: hz },
    { type: 'knob', key: 'reso', label: 'Reso', min: 0.1, max: 15, default: 0.7, log: true, format: fixed(1) },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -16, format: db },
  ],
  displays: [{ type: 'filter', cutoff: 'cutoff', reso: 'reso', filterType: 'lowpass' }],

  create(initial) {
    const filter = new Tone.Filter({ type: 'lowpass' })
    const out = new Tone.Volume()
    filter.connect(out)

    let stack: { osc: Tone.Oscillator; pan: Tone.Panner }[] = []
    const v: Record<string, ParamValue> = { ...initial }
    const ramp = 0.05

    function build(n: number) {
      stack.forEach(({ osc, pan }) => {
        osc.stop()
        osc.dispose()
        pan.dispose()
      })
      stack = Array.from({ length: n }, () => {
        const pan = new Tone.Panner(0).connect(filter)
        const osc = new Tone.Oscillator({ type: v.wave as OscillatorType, phase: Math.random() * 360 }).connect(pan)
        osc.start()
        return { osc, pan }
      })
    }

    function apply() {
      const n = (k: string) => v[k] as number
      const count = Math.round(n('voices'))
      if (count !== stack.length) build(count)
      // keep loudness roughly constant as voices are added (uncorrelated → power sum)
      const perVoice = -10 * Math.log10(count)
      stack.forEach(({ osc, pan }, i) => {
        const t = count === 1 ? 0 : (i / (count - 1)) * 2 - 1 // -1..1
        osc.type = v.wave as OscillatorType
        osc.frequency.rampTo(n('pitch'), ramp)
        osc.detune.rampTo((t * n('detune')) / 2, ramp)
        osc.volume.rampTo(perVoice, ramp)
        pan.pan.rampTo(t * n('spread'), ramp)
      })
      filter.frequency.rampTo(n('cutoff'), ramp)
      filter.Q.rampTo(n('reso'), ramp)
      out.volume.rampTo(n('volume'), ramp)
    }

    apply()

    return {
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        build(0)
        filter.dispose()
        out.dispose()
      },
    }
  },
}
