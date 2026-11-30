import * as Tone from 'tone'
import { clock, onStep } from '../clock'
import { getSignalById, onPhaseChange, type PhaseChange, type SignalKind } from '../../core/traffic'
import { screenPosition } from '../../core/viewport'
import { faustDevice } from '../faust/faustDevice'
import { createGateDeduper, GATES, gateGain, voiceFor } from '../gate'
import { createAllocator } from '../voiceAlloc'
import { db, fixed } from './format'
import type { ParamValue } from './types'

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
/** Voice banks in faust/dsp/plucks.dsp. */
const BANK = { c: 6, b: 4, h: 4 } as const
const GATE_S = 0.05

function hash(id: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * Kind Plucks on a Faust AudioWorklet (faust/dsp/plucks.dsp): the same rules as kindPlucks.ts
 * (instrument by light kind, red an octave down, red-amber a pickup, amber a tick, notes snapped to
 * the clock), with all three instruments in one WASM node and per-note panning.
 */
export const kindPlucksFaust = faustDevice({
  id: 'kind-plucks-faust',
  name: 'Kind Plucks (Faust)',
  description: 'Pluck per traffic light on a Faust worklet, instrument by kind, quantized',
  dsp: 'plucks',
  params: [
    { type: 'select', key: 'root', label: 'Root', options: ROOTS, default: 'D' },
    { type: 'select', key: 'scale', label: 'Scale', options: Object.keys(SCALES), default: 'dorian' },
    { type: 'select', key: 'quantize', label: 'Grid', options: ['16n', '8n', 'off'], default: '16n' },
    { type: 'select', key: 'gate', label: 'Gate', options: GATES, default: 'focus' },
    { type: 'knob', key: 'length', label: 'Length', min: 0.3, max: 3, default: 1, format: fixed(2) },
    { type: 'knob', key: 'ticks', label: 'Ticks', min: -60, max: 0, default: -30, format: db },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -10, format: db },
  ],
  faustParams: ['length'],

  bind({ values: v, param, ready }) {
    const n = (k: string) => v[k] as number
    const alloc = { c: createAllocator(BANK.c), b: createAllocator(BANK.b), h: createAllocator(BANK.h) }
    const firstOfGroup = createGateDeduper()
    const applyTicks = () => param('tick', Tone.dbToGain(n('ticks')))

    const ring = (bank: keyof typeof BANK, hold: number, freq: number, t: number, vel: number, pan: number) => {
      const i = alloc[bank].alloc(t, hold)
      param(`${bank}${i}/freq`, freq, t)
      param(`${bank}${i}/gain`, vel, t)
      param(`${bank}${i}/pan`, (Math.max(-1, Math.min(1, pan)) + 1) / 2, t)
      param(`${bank}${i}/gate`, 1, t)
      param(`${bank}${i}/gate`, 0, t + GATE_S)
    }

    function play(e: PhaseChange, time: number, tickPlayed: { done: boolean }) {
      const s = getSignalById(e.id)
      const kind: SignalKind = s?.kind ?? 'other'

      if (e.phase === 'amber') {
        if (!tickPlayed.done) {
          param('tick/gate', 1, time)
          param('tick/gate', 0, time + 0.01)
        }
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
      const pan = pos ? pos.x : 0
      const len = n('length')

      if (kind === 'car') ring('c', 1.2 * len, freq, time, vel, pan)
      else if (kind === 'pedestrian') ring('h', 5 * len, freq, time, vel * 0.7, pan)
      else ring('b', len, freq, time, vel, pan)
    }

    let queue: PhaseChange[] = []
    function flush(time: number) {
      const batch = queue.slice(0, MAX_PER_SLOT)
      queue = []
      const tickPlayed = { done: false }
      batch.forEach((e, i) => play(e, time + i * 0.004, tickPlayed))
    }

    return {
      set(key: string, _value: ParamValue) {
        if (key === 'ticks' && ready()) applyTicks()
      },
      start() {
        applyTicks()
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
        return () => {
          unsubPhase()
          unsubStep()
        }
      },
    }
  },
})
