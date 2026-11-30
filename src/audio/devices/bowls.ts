import * as Tone from 'tone'
import { getSignal } from '../../core/signalBus'
import { SIGNAL_NAMES, type SignalName } from '../../core/signals'
import { db, fixed, hz, int, pct, sec } from './format'
import { ROOTS, SCALE_NAMES, SCALES, degree, mtof, rand, rootMidi } from './scales'
import type { DeviceDef, ParamValue } from './types'

const SOURCES = ['none', ...SIGNAL_NAMES] as const
/** Inharmonic partial ratios and relative levels of a singing bowl. */
const PARTIALS = [
  [1, 1],
  [2.71, 0.5],
  [5.15, 0.25],
  [8.43, 0.12],
]

/**
 * Singing bowls struck at random moments, pitched from a scale. Each strike rings with inharmonic
 * partials; every partial is a detuned pair, so it beats (the typical wobble). "Follow" lets a signal set the density.
 */
export const bowls: DeviceDef = {
  id: 'bowls',
  name: 'Singing Bowls',
  description: 'Randomly struck bowls with long, beating inharmonic tails',
  kind: 'source',
  params: [
    { type: 'select', key: 'root', label: 'Root', options: ROOTS, default: 'D' },
    { type: 'select', key: 'scale', label: 'Scale', options: SCALE_NAMES, default: 'pent min' },
    { type: 'knob', key: 'octave', label: 'Octave', min: 2, max: 6, default: 4, format: int },
    { type: 'knob', key: 'range', label: 'Range', min: 1, max: 12, default: 6, format: int },
    { type: 'knob', key: 'density', label: 'Density', min: 1, max: 60, default: 8, log: true, format: (v) => `${Math.round(v)}/min` },
    { type: 'knob', key: 'decay', label: 'Decay', min: 1, max: 20, default: 8, log: true, format: sec },
    { type: 'knob', key: 'beat', label: 'Beat', min: 0, max: 6, default: 1.5, format: hz },
    { type: 'knob', key: 'shine', label: 'Shine', min: 0, max: 1, default: 0.5, format: pct },
    { type: 'knob', key: 'soft', label: 'Mallet', min: 0.002, max: 0.5, default: 0.01, log: true, format: fixed(3) },
    { type: 'select', key: 'signal', label: 'Follow', options: SOURCES, default: 'none' },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 6, default: -8, format: db },
  ],

  create(initial) {
    const v: Record<string, ParamValue> = { ...initial }
    const out = new Tone.Volume(v.volume as number)
    const live = new Set<() => void>()

    function strike() {
      const n = (k: string) => v[k] as number
      const scale = v.scale as string
      const steps = Math.round(n('range'))
      const note = rootMidi(v.root as string, n('octave')) + degree(scale, Math.floor(Math.random() * steps))
      const f = mtof(note)
      const t = Tone.now() + 0.05
      const decay = n('decay') * rand(0.7, 1.3)
      const attack = n('soft')
      const peak = rand(0.5, 1) * 0.25

      const pan = new Tone.Panner(rand(-0.7, 0.7)).connect(out)
      const nodes: { dispose(): void }[] = [pan]
      PARTIALS.forEach(([ratio, level], i) => {
        if (i > 0 && Math.random() > 0.3 + n('shine') * 0.7) return
        const fp = f * ratio
        if (fp > 16000) return
        const amp = new Tone.Gain(0).connect(pan)
        const lvl = peak * level * (i === 0 ? 1 : n('shine') * 1.5)
        amp.gain.setValueAtTime(0, t)
        amp.gain.linearRampToValueAtTime(lvl, t + attack)
        // higher partials die faster
        amp.gain.setTargetAtTime(0, t + attack, decay / (3 * (1 + i * 0.8)))
        nodes.push(amp)
        for (const side of [-0.5, 0.5]) {
          const osc = new Tone.Oscillator({ frequency: fp + side * n('beat'), type: 'sine', volume: -6 }).connect(amp)
          osc.start(t).stop(t + decay * 1.2 + attack)
          nodes.push(osc)
        }
      })

      const cleanup = () => {
        clearTimeout(timer)
        live.delete(cleanup)
        nodes.forEach((node) => node.dispose())
      }
      const timer = setTimeout(cleanup, (decay * 1.2 + attack + 0.5) * 1000)
      live.add(cleanup)
    }

    let next: ReturnType<typeof setTimeout>
    function schedule() {
      const s = v.signal as string
      const scale = s === 'none' ? 1 : 0.1 + 1.9 * getSignal(s as SignalName)
      const perMin = (v.density as number) * scale
      // exponential gaps → natural, unpredictable strikes
      const gap = (-Math.log(1 - Math.random()) * 60) / perMin
      next = setTimeout(() => {
        if (live.size < 24) strike()
        schedule()
      }, Math.min(gap, 30) * 1000)
    }

    if (!SCALES[v.scale as string]) v.scale = 'pent min'
    strike()
    schedule()

    return {
      output: out,
      set(key, value) {
        v[key] = value
        out.volume.rampTo(v.volume as number, 0.05)
      },
      dispose() {
        clearTimeout(next)
        ;[...live].forEach((c) => c())
        out.dispose()
      },
    }
  },
}
