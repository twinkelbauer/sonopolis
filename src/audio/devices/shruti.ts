import * as Tone from 'tone'
import { cents, db, hz, int, pct } from './format'
import { ROOTS, mtof, rand, rootMidi } from './scales'
import type { DeviceDef, ParamValue } from './types'

const INTERVALS: Record<string, number> = { fifth: 7, fourth: 5, octave: 12, 'min 3rd': 3, 'maj 3rd': 4 }
const REEDS = ['sawtooth', 'square', 'triangle'] as const

/**
 * Shruti box / tanpura style drone: sub, root, an interval and the upper octave, each a pair of
 * reeds panned apart that wander slightly in pitch. A slow "bellows" swell breathes the level.
 */
export const shruti: DeviceDef = {
  id: 'shruti',
  name: 'Shruti Drone',
  description: 'Reed drone (root, interval, octave) with drifting tuning and a bellows swell',
  kind: 'source',
  params: [
    { type: 'select', key: 'root', label: 'Root', options: ROOTS, default: 'D' },
    { type: 'knob', key: 'octave', label: 'Octave', min: 1, max: 4, default: 2, format: int },
    { type: 'select', key: 'interval', label: 'Interval', options: Object.keys(INTERVALS), default: 'fifth' },
    { type: 'select', key: 'reed', label: 'Reed', options: REEDS, default: 'sawtooth' },
    { type: 'knob', key: 'sub', label: 'Sub', min: 0, max: 1, default: 0.4, format: pct },
    { type: 'knob', key: 'drift', label: 'Drift', min: 0, max: 30, default: 8, format: cents },
    { type: 'knob', key: 'breath', label: 'Breath', min: 0, max: 1, default: 0.4, format: pct },
    { type: 'knob', key: 'breathRate', label: 'Bellows', min: 0.02, max: 1, default: 0.08, log: true, format: hz },
    { type: 'knob', key: 'bright', label: 'Bright', min: 150, max: 8000, default: 1200, log: true, format: hz },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -16, format: db },
  ],

  create(initial) {
    const filter = new Tone.Filter({ type: 'lowpass', Q: 0.6, rolloff: -24 })
    const bellows = new Tone.Gain(1)
    const out = new Tone.Volume()
    filter.chain(bellows, out)

    const lfo = new Tone.LFO({ min: -1, max: 1, frequency: 0.08, phase: 270 })
    const toBellows = new Tone.Gain(0).connect(bellows.gain)
    lfo.connect(toBellows)

    // voices: 0 = sub, 1 = root, 2 = interval, 3 = octave. Two reeds each, panned apart.
    const voices = [0, 1, 2, 3].map((i) => {
      const level = new Tone.Gain(1).connect(filter)
      const reeds = [-1, 1].map((side) => {
        const pan = new Tone.Panner(side * (0.15 + i * 0.12)).connect(level)
        const osc = new Tone.Oscillator({ phase: Math.random() * 360, volume: -12 }).connect(pan)
        osc.start()
        return { osc, pan }
      })
      return { level, reeds }
    })

    const v: Record<string, ParamValue> = { ...initial }
    const ramp = 0.1

    function apply() {
      const n = (k: string) => v[k] as number
      const root = rootMidi(v.root as string, n('octave'))
      const notes = [root - 12, root, root + INTERVALS[v.interval as string], root + 12]
      voices.forEach(({ level, reeds }, i) => {
        reeds.forEach(({ osc }) => {
          osc.type = v.reed as OscillatorType
          osc.frequency.rampTo(mtof(notes[i]), ramp)
        })
        if (i === 0) level.gain.rampTo(n('sub'), ramp)
      })
      filter.frequency.rampTo(n('bright'), ramp)
      lfo.frequency.rampTo(n('breathRate'), ramp)
      // swell: gain moves between 1 - breath and 1
      bellows.gain.rampTo(1 - n('breath') / 2, ramp)
      toBellows.gain.rampTo(n('breath') / 2, ramp)
      out.volume.rampTo(n('volume'), ramp)
    }

    // each reed glides to a new random detune every few seconds, never in sync
    const wander = setInterval(() => {
      const d = v.drift as number
      voices.forEach(({ reeds }) =>
        reeds.forEach(({ osc }) => {
          if (Math.random() < 0.35) osc.detune.rampTo(rand(-d, d), rand(2, 6))
        }),
      )
    }, 1000)

    apply()
    lfo.start()

    return {
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        clearInterval(wander)
        voices.forEach(({ level, reeds }) => {
          reeds.forEach(({ osc, pan }) => {
            osc.dispose()
            pan.dispose()
          })
          level.dispose()
        })
        ;[filter, bellows, out, lfo, toBellows].forEach((node) => node.dispose())
      },
    }
  },
}
