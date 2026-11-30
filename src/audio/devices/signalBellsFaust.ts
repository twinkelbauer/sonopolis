import * as Tone from 'tone'
import { getSignalById, onPhaseChange } from '../../core/traffic'
import { setFocusSize } from '../../core/listening'
import { screenPosition } from '../../core/viewport'
import { faustDevice } from '../faust/faustDevice'
import { createGateDeduper, GATES, gateGain, SCREEN_FOCUS, voiceFor } from '../gate'
import { isChordTone, noteFor } from '../harmony'
import { createAllocator } from '../voiceAlloc'
import { db, fixed, int, pct, sec } from './format'
import type { ParamValue } from './types'

const SCALES: Record<string, number[]> = {
  pentatonic: [0, 2, 4, 7, 9],
  'minor penta': [0, 3, 5, 7, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  'whole tone': [0, 2, 4, 6, 8, 10],
}
/** At most this many notes per window, so a burst of phase changes doesn't flood the synth. */
const MAX_NOTES = 12
const WINDOW_MS = 250
/** Voice banks in faust/dsp/bell.dsp ("b<i>/…" and "p<i>/…"). */
const BELL_VOICES = 16
const PLUCK_VOICES = 8
/** Gate pulse; the envelope has no sustain, so the length only has to pass the attack. */
const GATE_S = 0.05

/** Stable hash of a signal id (FNV-1a), so each light keeps its pitch across sessions. */
function hash(id: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * Signal Bells on a Faust AudioWorklet (faust/dsp/bell.dsp): same musical logic as signalBells.ts
 * (gate, dedupe, harmony, pan by screen x), but all voices run as one WASM node. Voice allocation
 * and stealing happen here (voiceAlloc.ts); every trigger is scheduled on the audio clock.
 */
export const signalBellsFaust = faustDevice({
  id: 'signal-bells-faust',
  name: 'Signal Bells (Faust)',
  description: 'Bell per traffic light on a Faust worklet, rings on phase changes',
  dsp: 'bell',
  params: [
    { type: 'select', key: 'harmony', label: 'Harmony', options: ['follow', 'manual'], default: 'follow' },
    { type: 'select', key: 'gate', label: 'Gate', options: GATES, default: 'focus' },
    { type: 'knob', key: 'focus', label: 'Focus', min: 1, max: 12, default: 4, format: int },
    { type: 'select', key: 'scale', label: 'Scale', options: Object.keys(SCALES), default: 'pentatonic' },
    { type: 'knob', key: 'octave', label: 'Octave', min: 2, max: 6, default: 4, format: int },
    { type: 'knob', key: 'decay', label: 'Decay', min: 0.05, max: 6, default: 1.2, log: true, format: sec },
    { type: 'knob', key: 'harm', label: 'Harm', min: 0.5, max: 8, default: 3.01, format: fixed(2) },
    { type: 'knob', key: 'index', label: 'FM', min: 0, max: 30, default: 8, format: fixed(1) },
    { type: 'knob', key: 'shine', label: 'Shine', min: 0, max: 1, default: 0, format: pct },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -12, format: db },
  ],
  faustParams: ['harm', 'index', 'decay'],

  bind({ values: v, param }) {
    const n = (k: string) => v[k] as number
    const bells = createAllocator(BELL_VOICES)
    const plucks = createAllocator(PLUCK_VOICES)
    const applyGate = () => setFocusSize(v.gate === 'screen' ? SCREEN_FOCUS : n('focus'))
    applyGate()

    /** Trigger one voice of a bank: pitch, level and pan land at `t`, the gate pulses right after. */
    const ring = (bank: 'b' | 'p', i: number, freq: number, t: number, vel: number, pan: number) => {
      param(`${bank}${i}/freq`, freq, t)
      param(`${bank}${i}/gain`, vel, t)
      param(`${bank}${i}/pan`, (Math.max(-1, Math.min(1, pan)) + 1) / 2, t)
      param(`${bank}${i}/gate`, 1, t)
      param(`${bank}${i}/gate`, 0, t + GATE_S)
    }
    const bell = (freq: number, t: number, vel: number, pan: number) => ring('b', bells.alloc(t, n('decay') * 1.5), freq, t, vel, pan)
    const pluck = (freq: number, t: number, vel: number, pan: number) => ring('p', plucks.alloc(t, 0.5), freq, t, vel, pan)

    return {
      set(key: string, _value: ParamValue) {
        if (key === 'gate' || key === 'focus') applyGate()
      },
      start() {
        let recent: number[] = []
        const firstOfGroup = createGateDeduper()
        return onPhaseChange((e) => {
          const follow = v.harmony === 'follow'
          // Follow: red belongs to the Signal Bass device; green rings, amber plucks.
          const wanted = follow ? e.phase === 'green' || e.phase === 'amber' || e.phase === 'redAmber' : e.phase === 'green' || e.phase === 'red'
          if (!wanted) return
          const gain = gateGain(v.gate as string, e.id)
          if (gain <= 0 || !firstOfGroup(v.gate as string, e)) return

          const now = performance.now()
          recent = recent.filter((t) => now - t < WINDOW_MS)
          if (recent.length >= MAX_NOTES) return
          recent.push(now)
          // Tone.now() adds the 100 ms scheduling lookahead; play on the audio clock itself so the note lands with the flash.
          const t = Tone.immediate() + 0.005

          const s = getSignalById(e.id)
          const pos = s && screenPosition(s.lon, s.lat)
          const pan = pos ? pos.x : 0

          if (follow) {
            const midi = noteFor(voiceFor(v.gate as string, e.id), e.phase)
            const freq = Tone.Frequency(midi, 'midi').toFrequency()
            if (e.phase === 'green') {
              const vel = (isChordTone(midi) ? 0.9 : 0.55) * gain
              bell(freq, t, vel, pan)
              // Shine: octave sparkle on top, like the splash bling
              const shine = n('shine')
              if (shine > 0) bell(freq * 2, t + 0.008, vel * shine * 0.5, pan)
            } else pluck(freq, t, 0.3 * gain, pan)
            return
          }

          const scale = SCALES[v.scale as string]
          const h = hash(voiceFor(v.gate as string, e.id))
          const degree = scale[h % scale.length]
          const octave = Math.round(n('octave')) + ((h >>> 8) % 2) - (e.phase === 'red' ? 1 : 0)
          const midi = 12 * (octave + 1) + degree
          bell(Tone.Frequency(midi, 'midi').toFrequency(), t, (e.phase === 'green' ? 0.8 : 0.35) * gain, pan)
        })
      },
    }
  },
})
