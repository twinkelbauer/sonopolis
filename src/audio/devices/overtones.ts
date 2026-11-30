import * as Tone from 'tone'
import { getSignal } from '../../core/signalBus'
import { SIGNAL_NAMES, type SignalName } from '../../core/signals'
import { harmony, root as keyRoot } from '../harmony'
import { db, hz, int, pct } from './format'
import type { DeviceDef, ParamValue } from './types'

const SOURCES = ['none', ...SIGNAL_NAMES] as const

/**
 * Additive drone: a fundamental plus its harmonic series. Every harmonic swells on its own slow LFO,
 * so the timbre shimmers like overtone singing or a bowed metal plate. "Follow" lets a signal speed up the shimmer.
 * Harmony "follow" snaps the fundamental to the shared key root nearest the Pitch knob and glides on key changes.
 */
export const overtones: DeviceDef = {
  id: 'overtones',
  name: 'Overtone Drone',
  description: 'Harmonic series drone with independently shimmering partials',
  kind: 'source',
  params: [
    { type: 'select', key: 'harmony', label: 'Harmony', options: ['follow', 'manual'], default: 'follow' },
    { type: 'knob', key: 'pitch', label: 'Pitch', min: 30, max: 400, default: 73.4, log: true, format: hz },
    { type: 'knob', key: 'partials', label: 'Partials', min: 2, max: 16, default: 10, format: int },
    { type: 'knob', key: 'tilt', label: 'Tilt', min: 0, max: 1, default: 0.55, format: pct },
    { type: 'knob', key: 'shimmer', label: 'Shimmer', min: 0.01, max: 2, default: 0.12, log: true, format: hz },
    { type: 'knob', key: 'depth', label: 'Depth', min: 0, max: 1, default: 0.85, format: pct },
    { type: 'knob', key: 'odd', label: 'Odd/Even', min: 0, max: 1, default: 0.5, format: pct },
    { type: 'select', key: 'signal', label: 'Follow', options: SOURCES, default: 'none' },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -14, format: db },
  ],

  create(initial) {
    const out = new Tone.Volume()
    let partials: { osc: Tone.Oscillator; amp: Tone.Gain; lfo: Tone.LFO; pan: Tone.Panner; rate: number }[] = []
    const v: Record<string, ParamValue> = { ...initial }
    const ramp = 0.1

    function build(count: number) {
      partials.forEach(({ osc, amp, lfo, pan }) => [osc, amp, lfo, pan].forEach((node) => node.dispose()))
      partials = Array.from({ length: count }, (_, i) => {
        const pan = new Tone.Panner(i === 0 ? 0 : (i % 2 ? -1 : 1) * Math.min(0.8, i * 0.08)).connect(out)
        const amp = new Tone.Gain(0).connect(pan)
        const osc = new Tone.Oscillator({ type: 'sine', phase: Math.random() * 360 }).connect(amp)
        // LFO drives the partial's gain directly (base 0); min/max set in apply()
        const lfo = new Tone.LFO({ phase: Math.random() * 360 }).connect(amp.gain)
        osc.start()
        lfo.start()
        return { osc, amp, lfo, pan, rate: 0.6 + Math.random() * 0.8 }
      })
    }

    function follow() {
      const s = v.signal as string
      return s === 'none' ? 1 : 0.3 + 2.2 * getSignal(s as SignalName)
    }

    /** Fundamental: the knob as is, or the key root's pitch class in the octave nearest the knob. */
    function fundamental(knob: number): number {
      if (v.harmony !== 'follow') return knob
      const pc = keyRoot() % 12
      const m = 69 + 12 * Math.log2(knob / 440)
      return 440 * 2 ** ((pc + 12 * Math.round((m - pc) / 12) - 69) / 12)
    }

    let lastF0 = 0
    let lastCount = 0

    function apply(glide = ramp) {
      const n = (k: string) => v[k] as number
      const count = Math.round(n('partials'))
      if (count !== partials.length) build(count)
      const f0 = fundamental(n('pitch'))
      // retune only on a real change, so frequent knob updates (mappings) don't cut a key glide short
      const retune = f0 !== lastF0 || count !== lastCount
      lastF0 = f0
      lastCount = count
      const nyquist = Tone.getContext().sampleRate / 2
      const speed = n('shimmer') * follow()
      partials.forEach(({ osc, lfo, rate }, i) => {
        const k = i + 1
        if (retune) osc.frequency.rampTo(f0 * k, glide)
        // spectral tilt: 1/k^(tilt*2), odd/even balance, silence above nyquist
        let level = (1 / k ** (n('tilt') * 2)) * 0.35
        if (k > 1) level *= k % 2 ? 2 * n('odd') : 2 * (1 - n('odd'))
        if (f0 * k > nyquist * 0.9) level = 0
        lfo.max = level
        lfo.min = level * (1 - n('depth'))
        lfo.frequency.rampTo(speed * rate * (k === 1 ? 0.3 : 1), ramp)
      })
      out.volume.rampTo(n('volume'), ramp)
    }

    const poll = setInterval(() => {
      if (v.signal !== 'none') apply()
    }, 250)

    apply()
    const unsubHarmony = harmony.subscribe((s, prev) => {
      if (v.harmony === 'follow' && s.root !== prev.root) apply(2)
    })

    return {
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        clearInterval(poll)
        unsubHarmony()
        build(0)
        out.dispose()
      },
    }
  },
}
