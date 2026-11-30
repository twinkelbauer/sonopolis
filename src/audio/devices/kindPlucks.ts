import * as Tone from 'tone'
import { clock, onStep } from '../clock'
import { getSignalById, onPhaseChange, type PhaseChange, type SignalKind } from '../../core/traffic'
import { screenPosition } from '../../core/viewport'
import { createGateDeduper, GATES, gateGain, voiceFor } from '../gate'
import { createVoicePool } from '../voicePool'
import { db, fixed } from './format'
import type { DeviceDef, ParamValue } from './types'

const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const
const SCALES: Record<string, number[]> = {
  dorian: [0, 2, 3, 5, 7, 9, 10],
  'minor penta': [0, 3, 5, 7, 10],
  'major penta': [0, 2, 4, 7, 9],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
}
/** Base octave per kind: cars low, bikes mid, pedestrians high. */
const OCTAVE: Record<SignalKind, number> = { car: 3, bike: 4, pedestrian: 5, other: 4 }
/** Notes per quantize slot; the rest of a burst is dropped. */
const MAX_PER_SLOT = 6

function hash(id: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * Traffic lights as plucks, one instrument per signal kind (needs `kind` from the backend):
 * cars = muted string pluck (low), bikes = glassy FM pluck (mid), pedestrians = bright FM chime (high).
 * Green plays the light's note, red a soft note an octave down, red-amber a quiet pickup one scale step
 * below, amber a tiny noise tick. Notes snap to the global clock (16ths or 8ths) when it runs.
 */
export const kindPlucks: DeviceDef = {
  id: 'kind-plucks',
  name: 'Kind Plucks',
  description: 'Pluck per traffic light, instrument by kind (car, bike, pedestrian), quantized',
  kind: 'source',
  params: [
    { type: 'select', key: 'root', label: 'Root', options: ROOTS, default: 'D' },
    { type: 'select', key: 'scale', label: 'Scale', options: Object.keys(SCALES), default: 'dorian' },
    { type: 'select', key: 'quantize', label: 'Grid', options: ['16n', '8n', 'off'], default: '16n' },
    { type: 'select', key: 'gate', label: 'Gate', options: GATES, default: 'focus' },
    { type: 'knob', key: 'length', label: 'Length', min: 0.3, max: 3, default: 1, format: fixed(2) },
    { type: 'knob', key: 'ticks', label: 'Ticks', min: -60, max: 0, default: -30, format: db },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -10, format: db },
  ],

  create(initial) {
    const v: Record<string, ParamValue> = { ...initial }
    const out = new Tone.Volume()

    // Cars: Karplus-Strong plucks. PluckSynth has no release trigger, so round-robin a small pool,
    // each voice with its own panner.
    const carPool = Array.from({ length: 6 }, () => {
      const panner = new Tone.Panner().connect(out)
      const gain = new Tone.Gain(0.8).connect(panner)
      const synth = new Tone.PluckSynth({ attackNoise: 1, dampening: 2600, resonance: 0.93, release: 1.2 }).connect(gain)
      return { synth, gain, panner }
    })
    let rr = 0

    // Bikes and pedestrians: FM pools that steal their oldest voice instead of dropping notes.
    const bells = createVoicePool(6, () => new Tone.FMSynth(), out)
    const chimes = createVoicePool(6, () => new Tone.FMSynth(), out)
    // Length reaches a voice right before it plays, only if it changed since that voice's last note.
    let version = 0
    const bellTuned = new Array<number>(6).fill(-1)
    const chimeTuned = new Array<number>(6).fill(-1)
    const tuneBell = (synth: Tone.FMSynth, i: number) => {
      if (bellTuned[i] === version) return
      bellTuned[i] = version
      const len = v.length as number
      synth.set({
        harmonicity: 5,
        modulationIndex: 3,
        envelope: { attack: 0.002, decay: 0.5 * len, sustain: 0, release: 0.5 * len },
        modulationEnvelope: { attack: 0.002, decay: 0.2 * len, sustain: 0, release: 0.3 * len },
      })
    }
    const tuneChime = (synth: Tone.FMSynth, i: number) => {
      if (chimeTuned[i] === version) return
      chimeTuned[i] = version
      const len = v.length as number
      synth.set({
        harmonicity: 7.01,
        modulationIndex: 5,
        envelope: { attack: 0.002, decay: 2.5 * len, sustain: 0, release: 2.5 * len },
        modulationEnvelope: { attack: 0.002, decay: 1 * len, sustain: 0, release: 1 * len },
      })
    }

    const tickVol = new Tone.Volume().connect(out)
    const tickFilter = new Tone.Filter({ type: 'highpass', frequency: 6500 }).connect(tickVol)
    const tick = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.03, sustain: 0 } }).connect(tickFilter)

    function apply() {
      const len = v.length as number
      version++
      carPool.forEach((c) => (c.synth.release = 1.2 * len))
      tickVol.volume.rampTo(v.ticks as number, 0.05)
      out.volume.rampTo(v.volume as number, 0.05)
    }
    apply()

    const firstOfGroup = createGateDeduper()

    function play(e: PhaseChange, time: number, tickPlayed: { done: boolean }) {
      const s = getSignalById(e.id)
      const kind: SignalKind = s?.kind ?? 'other'

      if (e.phase === 'amber') {
        if (!tickPlayed.done) tick.triggerAttackRelease(0.03, time, 0.6)
        tickPlayed.done = true
        return
      }
      if (e.phase !== 'green' && e.phase !== 'red' && e.phase !== 'redAmber') return

      const scale = SCALES[v.scale as string]
      const h = hash(voiceFor(v.gate as string, e.id))
      let degree = h % scale.length
      let octave = OCTAVE[kind] + ((h >>> 8) % 2)
      let vel = 0.8 * Math.max(0.3, gateGain(v.gate as string, e.id))
      if (e.phase === 'red') {
        octave -= 1
        vel *= 0.4
      } else if (e.phase === 'redAmber') {
        degree -= 1
        if (degree < 0) {
          degree += scale.length
          octave -= 1
        }
        vel *= 0.3
      }
      const midi = 12 * (octave + 1) + ROOTS.indexOf(v.root as (typeof ROOTS)[number]) + scale[degree]
      const freq = Tone.Frequency(midi, 'midi').toFrequency()

      const pos = s && screenPosition(s.lon, s.lat)
      const pan = pos ? Math.max(-1, Math.min(1, pos.x)) : 0

      const len = v.length as number
      if (kind === 'car') {
        const c = carPool[rr++ % carPool.length]
        c.panner.pan.setValueAtTime(pan, time)
        c.gain.gain.setValueAtTime(vel, time)
        c.synth.triggerAttack(freq, time)
      } else if (kind === 'pedestrian') {
        chimes.play({ freq, time, dur: 0.05, vel: vel * 0.7, pan, hold: 5 * len }, tuneChime)
      } else {
        bells.play({ freq, time, dur: 0.05, vel, pan, hold: len }, tuneBell)
      }
    }

    let queue: PhaseChange[] = []
    function flush(time: number) {
      const batch = queue.slice(0, MAX_PER_SLOT)
      queue = []
      const tickPlayed = { done: false }
      batch.forEach((e, i) => play(e, time + i * 0.004, tickPlayed))
    }

    const unsubPhase = onPhaseChange((e) => {
      if (gateGain(v.gate as string, e.id) <= 0 || !firstOfGroup(v.gate as string, e)) return
      if (v.quantize === 'off' || !clock.getState().running) {
        queue.push(e)
        flush(Tone.immediate() + 0.005)
        return
      }
      if (queue.length < MAX_PER_SLOT * 2) queue.push(e)
    })

    const unsubStep = onStep((step, time) => {
      if (!queue.length) return
      if (v.quantize === '8n' && step % 2 !== 0) return
      flush(time)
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
        carPool.forEach((c) => {
          c.synth.dispose()
          c.gain.dispose()
          c.panner.dispose()
        })
        bells.dispose()
        chimes.dispose()
        ;[tick, tickFilter, tickVol, out].forEach((n) => n.dispose())
      },
    }
  },
}
