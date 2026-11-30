import * as Tone from 'tone'
import type { DeviceDef, ParamValue } from './types'

const WAVES = ['sine', 'triangle', 'sawtooth', 'square'] as const
const TARGETS = ['pitch', 'filter', 'amp'] as const

const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v >= 10 ? v.toFixed(0) : v.toFixed(2)) + ' Hz'

/** Drone oscillator → lowpass → amp, with one LFO that modulates pitch, filter cutoff or amplitude. */
export const lfoSynth: DeviceDef = {
  id: 'lfo-synth',
  name: 'LFO Synth',
  description: 'Drone oscillator modulated by an LFO',
  params: [
    { type: 'select', key: 'wave', label: 'Wave', options: WAVES, default: 'sawtooth' },
    { type: 'knob', key: 'pitch', label: 'Pitch', min: 30, max: 1000, default: 110, log: true, format: hz },
    { type: 'knob', key: 'cutoff', label: 'Cutoff', min: 60, max: 12000, default: 900, log: true, format: hz },
    { type: 'knob', key: 'reso', label: 'Reso', min: 0.1, max: 15, default: 1, log: true, format: (v) => v.toFixed(1) },
    { type: 'select', key: 'lfoWave', label: 'LFO', options: WAVES, default: 'sine' },
    { type: 'select', key: 'target', label: 'Target', options: TARGETS, default: 'filter' },
    { type: 'knob', key: 'rate', label: 'Rate', min: 0.05, max: 20, default: 0.5, log: true, format: hz },
    { type: 'knob', key: 'depth', label: 'Depth', min: 0, max: 1, default: 0.5, format: (v) => `${Math.round(v * 100)} %` },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -14, format: (v) => `${v.toFixed(1)} dB` },
  ],
  displays: [
    { type: 'lfo', wave: 'lfoWave', rate: 'rate', depth: 'depth', target: 'target' },
    {
      type: 'filter',
      cutoff: 'cutoff',
      reso: 'reso',
      mod: { depth: 'depth', octaves: 3, when: { key: 'target', equals: 'filter' } },
    },
  ],

  create(initial) {
    const osc = new Tone.Oscillator()
    const filter = new Tone.Filter({ type: 'lowpass' })
    const amp = new Tone.Gain(1)
    const out = new Tone.Volume()
    osc.chain(filter, amp, out)

    // LFO swings -1..1. One depth gain per target; plain Gain→Param connections add to the
    // param's base value, so the knobs keep setting the centre and the LFO wobbles around it.
    const lfo = new Tone.LFO({ min: -1, max: 1 })
    const toPitch = new Tone.Gain(0).connect(osc.detune) // cents
    const toFilter = new Tone.Gain(0).connect(filter.detune) // cents
    const toAmp = new Tone.Gain(0).connect(amp.gain)
    lfo.fan(toPitch, toFilter, toAmp)

    const v: Record<string, ParamValue> = { ...initial }
    const ramp = 0.05

    function apply() {
      const n = (k: string) => v[k] as number
      osc.type = v.wave as OscillatorType
      lfo.type = v.lfoWave as OscillatorType
      osc.frequency.rampTo(n('pitch'), ramp)
      filter.frequency.rampTo(n('cutoff'), ramp)
      filter.Q.rampTo(n('reso'), ramp)
      lfo.frequency.rampTo(n('rate'), ramp)
      out.volume.rampTo(n('volume'), ramp)

      const d = n('depth')
      const t = v.target
      toPitch.gain.rampTo(t === 'pitch' ? d * 1200 : 0, ramp) // up to ±1 octave
      toFilter.gain.rampTo(t === 'filter' ? d * 3600 : 0, ramp) // up to ±3 octaves
      // tremolo: gain moves between 1 - depth and 1
      amp.gain.rampTo(t === 'amp' ? 1 - d / 2 : 1, ramp)
      toAmp.gain.rampTo(t === 'amp' ? d / 2 : 0, ramp)
    }

    apply()
    osc.start()
    lfo.start()

    return {
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        ;[osc, lfo, filter, amp, out, toPitch, toFilter, toAmp].forEach((node) => node.dispose())
      },
    }
  },
}
