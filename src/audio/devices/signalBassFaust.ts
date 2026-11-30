import * as Tone from 'tone'
import { clock, onStep } from '../clock'
import { onPhaseChange } from '../../core/traffic'
import { faustDevice } from '../faust/faustDevice'
import { createGateDeduper, GATES, gateGain, voiceFor } from '../gate'
import { bassNote, hashId } from '../harmony'
import { db, hz, sec } from './format'

/** Without the clock, at most one bass note per this many ms. */
const FREE_GAP_MS = 600

/**
 * Signal Bass on a Faust AudioWorklet (faust/dsp/bass.dsp): the same rules as signalBass.ts
 * (red phases inside the Gate, root or fifth of the shared harmony, quantized to 8ths, one note per
 * beat, more reds raise velocity and filter depth), with the note scheduled on the audio clock.
 */
export const signalBassFaust = faustDevice({
  id: 'signal-bass-faust',
  name: 'Signal Bass (Faust)',
  description: 'Mono bass on red phases on a Faust worklet, root or fifth of the shared harmony',
  dsp: 'bass',
  params: [
    { type: 'select', key: 'gate', label: 'Gate', options: GATES, default: 'focus' },
    { type: 'knob', key: 'cutoff', label: 'Cutoff', min: 80, max: 2000, default: 260, log: true, format: hz },
    { type: 'knob', key: 'decay', label: 'Decay', min: 0.1, max: 3, default: 0.6, log: true, format: sec },
    { type: 'knob', key: 'glide', label: 'Glide', min: 0, max: 0.3, default: 0.04, format: sec },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -14, format: db },
  ],
  faustParams: ['cutoff', 'decay', 'glide'],

  bind({ values: v, param }) {
    const firstOfGroup = createGateDeduper()
    let pending: string[] = []
    let lastBeat = -1
    let lastFree = 0

    function play(time: number) {
      const n = pending.length
      const useFifth = hashId(voiceFor(v.gate as string, pending[0])) % 2 === 1
      pending = []
      const vel = Math.min(1, 0.45 + 0.15 * n)
      param('octaves', Math.min(5, 2.5 + 0.5 * (n - 1)), time)
      param('freq', Tone.Frequency(bassNote(useFifth), 'midi').toFrequency(), time)
      param('gain', vel, time)
      param('gate', 1, time)
      param('gate', 0, time + Tone.Time('8n').toSeconds())
    }

    return {
      start() {
        const unsubPhase = onPhaseChange((e) => {
          if (e.phase !== 'red' || gateGain(v.gate as string, e.id) <= 0 || !firstOfGroup(v.gate as string, e)) return
          if (clock.getState().running) {
            if (pending.length < 16) pending.push(e.id)
            return
          }
          const now = performance.now()
          if (now - lastFree < FREE_GAP_MS) return
          lastFree = now
          pending.push(e.id)
          play(Tone.immediate() + 0.005)
        })
        const unsubStep = onStep((step, time) => {
          if (!pending.length || step % 2 !== 0) return
          const beat = Math.floor(step / 4)
          if (beat === lastBeat) return
          lastBeat = beat
          play(time)
        })
        return () => {
          unsubPhase()
          unsubStep()
        }
      },
    }
  },
})
