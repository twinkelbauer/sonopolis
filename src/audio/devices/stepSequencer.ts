import * as Tone from 'tone'
import { clock, onStep } from '../clock'
import { ROOT, pentatonic, root as keyRoot } from '../harmony'
import { getSignal } from '../../core/signalBus'
import { SIGNAL_NAMES, type SignalName } from '../../core/signals'
import type { DeviceDef, ParamValue } from './types'

const SOUNDS = ['pluck', 'bass', 'bell', 'kick', 'hat'] as const
const MODES = ['fixed', 'up', 'down', 'random'] as const
const RATES = ['16n', '8n', '4n'] as const
const RATE_DIV: Record<string, number> = { '16n': 1, '8n': 2, '4n': 4 }
const SOURCES = ['none', ...SIGNAL_NAMES] as const
const STEPS = 16

/** Minor pentatonic over two octaves, so every mode stays consonant. */
const SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22]
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const noteName = (m: number) => NAMES[Math.round(m) % 12] + (Math.floor(Math.round(m) / 12) - 1)

type Sound = (typeof SOUNDS)[number]

type AnySynth = Tone.Synth | Tone.MonoSynth | Tone.FMSynth | Tone.MembraneSynth | Tone.MetalSynth

function makeSynth(sound: Sound): AnySynth {
  switch (sound) {
    case 'bass':
      return new Tone.MonoSynth({
        oscillator: { type: 'sawtooth' },
        filter: { Q: 4 },
        filterEnvelope: { attack: 0.005, decay: 0.15, sustain: 0.2, baseFrequency: 120, octaves: 3 },
      })
    case 'bell':
      return new Tone.FMSynth({ harmonicity: 3.01, modulationIndex: 12 })
    case 'kick':
      return new Tone.MembraneSynth({ pitchDecay: 0.04, octaves: 6 })
    case 'hat':
      return new Tone.MetalSynth({ harmonicity: 5.1, modulationIndex: 32, resonance: 6000, octaves: 1.5 })
    default:
      return new Tone.Synth({ oscillator: { type: 'triangle' } })
  }
}

/**
 * 16-step sequencer on the global clock. Plays a built-in synth, so it makes rhythm
 * even when no data source delivers events. Optionally a signal (0..1) thins out the hits.
 */
export const stepSequencer: DeviceDef = {
  id: 'step-sequencer',
  name: 'Step Sequencer',
  description: '16 steps on the global clock, with its own synth',
  kind: 'source',
  params: [
    { type: 'steps', key: 'pattern', label: 'Steps', default: 'x...x...x...x...' },
    { type: 'select', key: 'harmony', label: 'Harmony', options: ['follow', 'manual'], default: 'follow' },
    { type: 'select', key: 'sound', label: 'Sound', options: SOUNDS, default: 'pluck' },
    { type: 'select', key: 'mode', label: 'Notes', options: MODES, default: 'up' },
    { type: 'select', key: 'rate', label: 'Rate', options: RATES, default: '16n' },
    { type: 'knob', key: 'note', label: 'Root', min: 24, max: 84, default: 57, format: noteName },
    { type: 'knob', key: 'length', label: 'Length', min: 1, max: STEPS, default: STEPS, format: (v) => `${Math.round(v)}` },
    { type: 'knob', key: 'prob', label: 'Chance', min: 0, max: 1, default: 1, format: (v) => `${Math.round(v * 100)} %` },
    { type: 'select', key: 'signal', label: 'Density', options: SOURCES, default: 'none' },
    { type: 'knob', key: 'decay', label: 'Decay', min: 0.02, max: 2, default: 0.25, log: true, format: (v) => `${(v * 1000).toFixed(0)} ms` },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -12, format: (v) => `${v.toFixed(1)} dB` },
  ],

  create(initial) {
    const out = new Tone.Volume()
    const v: Record<string, ParamValue> = { ...initial }
    const n = (k: string) => v[k] as number
    let synth = makeSynth(v.sound as Sound).connect(out)
    let hits = 0

    const div = () => RATE_DIV[v.rate as string] ?? 1
    const len = () => Math.max(1, Math.round(n('length')))
    const posAt = (step: number) => Math.floor(step / div()) % len()

    function applyEnvelope() {
      const d = n('decay')
      synth.envelope.decay = d
      synth.envelope.release = d
      if (v.sound !== 'bass' && v.sound !== 'kick') synth.envelope.sustain = 0
    }

    function pitch(): Tone.Unit.Frequency {
      if (v.sound === 'hat') return 300
      // follow: walk the shared harmony's pentatonic over two octaves; the Root knob only picks the octave
      const follow = v.harmony === 'follow'
      const p = pentatonic()
      const scale = follow ? [...p, ...p.map((x) => x + 12)] : SCALE
      const root = follow ? keyRoot() + 12 * Math.round((n('note') - ROOT) / 12) : Math.round(n('note'))
      const mode = v.mode
      const i =
        mode === 'up' ? hits % scale.length
        : mode === 'down' ? scale.length - 1 - (hits % scale.length)
        : mode === 'random' ? Math.floor(Math.random() * scale.length)
        : 0
      return Tone.Frequency(root + scale[i], 'midi').toFrequency()
    }

    applyEnvelope()
    out.volume.value = n('volume')

    const off = onStep((step, time) => {
      if (step % div() !== 0) return
      const pos = posAt(step)
      if ((v.pattern as string)[pos] !== 'x') return
      const sig = v.signal === 'none' ? 1 : getSignal(v.signal as SignalName)
      if (Math.random() > n('prob') * sig) return
      synth.triggerAttackRelease(pitch(), Math.min(n('decay'), 0.2), time)
      hits++
    })

    return {
      output: out,
      set(key, value) {
        v[key] = value
        if (key === 'sound') {
          const old = synth
          synth = makeSynth(value as Sound).connect(out)
          setTimeout(() => old.dispose(), 2500)
        }
        if (key === 'sound' || key === 'decay') applyEnvelope()
        if (key === 'volume') out.volume.rampTo(value as number, 0.05)
      },
      dispose() {
        off()
        setTimeout(() => {
          synth.dispose()
          out.dispose()
        }, 2500)
      },
      currentStep() {
        const s = clock.getState().step
        return s < 0 ? -1 : posAt(s)
      },
    }
  },
}
