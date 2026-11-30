import * as Tone from 'tone'
import { clock, onStep } from '../clock'
import { onPhaseChange } from '../../core/traffic'
import { createGateDeduper, GATES, gateGain, voiceFor } from '../gate'
import { bassNote, hashId } from '../harmony'
import { db, hz, sec } from './format'
import type { DeviceDef, ParamValue } from './types'

/** Without the clock, at most one bass note per this many ms. */
const FREE_GAP_MS = 600
/** Grid off: at most one note per this many ms, short enough that nearly every red gets its note. */
const TIGHT_GAP_MS = 120

/**
 * One mono bass voice played by red phases of lights inside the Gate (default: focused intersections) (docs/planning/audio-harmony.md):
 * root or fifth of the current chord in octave 2. Grid 8n: quantized to the next 8th, at most one note per beat;
 * more reds in a beat raise velocity and filter instead of adding notes. Grid off: plays the moment the light flashes.
 */
export const signalBass: DeviceDef = {
  id: 'signal-bass',
  name: 'Signal Bass',
  description: 'Mono bass on red phases, root or fifth of the shared harmony',
  kind: 'source',
  params: [
    { type: 'select', key: 'gate', label: 'Gate', options: GATES, default: 'focus' },
    { type: 'select', key: 'grid', label: 'Grid', options: ['8n', 'off'], default: '8n' },
    { type: 'knob', key: 'cutoff', label: 'Cutoff', min: 80, max: 2000, default: 260, log: true, format: hz },
    { type: 'knob', key: 'decay', label: 'Decay', min: 0.1, max: 3, default: 0.6, log: true, format: sec },
    { type: 'knob', key: 'glide', label: 'Glide', min: 0, max: 0.3, default: 0.04, format: sec },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -14, format: db },
  ],

  create(initial) {
    const v: Record<string, ParamValue> = { ...initial }
    const out = new Tone.Volume()
    const synth = new Tone.MonoSynth({
      oscillator: { type: 'sawtooth' },
      filter: { type: 'lowpass', Q: 2 },
      envelope: { attack: 0.01, decay: 0.6, sustain: 0.15, release: 0.4 },
      filterEnvelope: { attack: 0.005, decay: 0.3, sustain: 0.3, baseFrequency: 260, octaves: 2.5 },
    }).connect(out)

    function apply() {
      const d = v.decay as number
      synth.envelope.decay = d
      synth.envelope.release = d * 0.7
      synth.filterEnvelope.baseFrequency = v.cutoff as number
      synth.portamento = v.glide as number
      out.volume.rampTo(v.volume as number, 0.05)
    }
    apply()

    const firstOfGroup = createGateDeduper()

    let pending: string[] = []
    let lastBeat = -1
    let lastFree = 0

    function play(time: number | undefined) {
      const n = pending.length
      const useFifth = hashId(voiceFor(v.gate as string, pending[0])) % 2 === 1
      pending = []
      const vel = Math.min(1, 0.45 + 0.15 * n)
      synth.filterEnvelope.octaves = Math.min(5, 2.5 + 0.5 * (n - 1))
      synth.triggerAttackRelease(Tone.Frequency(bassNote(useFifth), 'midi').toFrequency(), '8n', time, vel)
    }

    const unsubPhase = onPhaseChange((e) => {
      if (e.phase !== 'red' || gateGain(v.gate as string, e.id) <= 0 || !firstOfGroup(v.gate as string, e)) return
      if (v.grid === 'off') {
        const now = performance.now()
        if (now - lastFree < TIGHT_GAP_MS) return
        lastFree = now
        pending = [e.id]
        play(Tone.immediate() + 0.005)
        return
      }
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

    return {
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        unsubPhase()
        unsubStep()
        ;[synth, out].forEach((n) => n.dispose())
      },
    }
  },
}
