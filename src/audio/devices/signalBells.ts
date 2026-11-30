import * as Tone from 'tone'
import { getSignalById, onPhaseChange } from '../../core/traffic'
import { setFocusSize } from '../../core/listening'
import { screenPosition } from '../../core/viewport'
import { gridTime, GRIDS } from '../clock'
import { createGateDeduper, GATES, gateGain, SCREEN_FOCUS, voiceFor } from '../gate'
import { isChordTone, noteFor } from '../harmony'
import { createVoicePool } from '../voicePool'
import { db, fixed, int, pct, sec } from './format'
import type { DeviceDef, ParamValue } from './types'

/** Bell voices; the oldest is stolen when all ring, so bursts never drop notes. */
const BELL_VOICES = 16
const PLUCK_VOICES = 8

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

/** Stable hash of a signal id (FNV-1a), so each light keeps its pitch across sessions. */
function hash(id: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * FM bells triggered by traffic light phase changes (src/core/traffic.ts).
 * Pitch is fixed per light (hashed id → scale degree), green rings, red answers softer an octave down.
 * Which lights sound is set by the Gate (default: the focused intersections, see ../gate.ts); one note per
 * signal group switch, louder toward the map center; stereo pan follows their screen x. The Focus knob sets
 * how many intersections are in focus (shared with the map highlight).
 */
export const signalBells: DeviceDef = {
  id: 'signal-bells',
  name: 'Signal Bells',
  description: 'Bell per traffic light, rings on phase changes',
  kind: 'source',
  params: [
    { type: 'select', key: 'harmony', label: 'Harmony', options: ['follow', 'manual'], default: 'follow' },
    { type: 'select', key: 'gate', label: 'Gate', options: GATES, default: 'focus' },
    { type: 'select', key: 'quantize', label: 'Grid', options: GRIDS, default: 'off' },
    { type: 'knob', key: 'focus', label: 'Focus', min: 1, max: 12, default: 4, format: int },
    { type: 'select', key: 'scale', label: 'Scale', options: Object.keys(SCALES), default: 'pentatonic' },
    { type: 'knob', key: 'octave', label: 'Octave', min: 2, max: 6, default: 4, format: int },
    { type: 'knob', key: 'decay', label: 'Decay', min: 0.05, max: 6, default: 1.2, log: true, format: sec },
    { type: 'knob', key: 'harm', label: 'Harm', min: 0.5, max: 8, default: 3.01, format: fixed(2) },
    { type: 'knob', key: 'index', label: 'FM', min: 0, max: 30, default: 8, format: fixed(1) },
    { type: 'knob', key: 'shine', label: 'Shine', min: 0, max: 1, default: 0, format: pct },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -12, format: db },
  ],

  create(initial) {
    const out = new Tone.Volume()
    // Bells steal their oldest voice instead of dropping notes, and every note pans on its own.
    const bells = createVoicePool(BELL_VOICES, () => new Tone.FMSynth(), out)
    // Amber / red-amber in follow mode: short soft pluck on a chord tone.
    const plucks = createVoicePool(
      PLUCK_VOICES,
      () =>
        new Tone.Synth({
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.003, decay: 0.25, sustain: 0, release: 0.2 },
        }),
      out,
    )

    const v: Record<string, ParamValue> = { ...initial }
    const n = (k: string) => v[k] as number
    let recent: number[] = []
    const firstOfGroup = createGateDeduper()

    // Timbre knobs reach a voice right before it plays (and only if they changed since its last note),
    // so a knob mapped at 30 Hz costs nothing and ringing notes keep their envelope.
    let version = 0
    const tunedTo = new Array<number>(BELL_VOICES).fill(-1)
    const tune = (synth: Tone.FMSynth, i: number) => {
      if (tunedTo[i] === version) return
      tunedTo[i] = version
      const decay = n('decay')
      synth.set({
        harmonicity: n('harm'),
        modulationIndex: n('index'),
        // short release so a ring never outlives its decay by much
        envelope: { attack: 0.002, decay, sustain: 0, release: decay * 0.5 },
        modulationEnvelope: { attack: 0.002, decay: decay * 0.6, sustain: 0, release: decay * 0.5 },
      })
    }
    /** Seconds a bell voice stays busy: decay plus its half-decay release. */
    const hold = () => n('decay') * 1.5

    const applyGate = () => setFocusSize(v.gate === 'screen' ? SCREEN_FOCUS : n('focus'))
    out.volume.value = n('volume')
    applyGate()

    const unsubscribe = onPhaseChange((e) => {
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
      // Grid off: play on the audio clock itself (Tone.now() adds 100 ms lookahead) so the note lands with the flash.
      // Grid on: wait for the next 16th/8th so the bells sit in the beat.
      const t = gridTime(v.quantize as string)

      const s = getSignalById(e.id)
      const pos = s && screenPosition(s.lon, s.lat)
      const pan = pos ? pos.x : 0

      if (follow) {
        const midi = noteFor(voiceFor(v.gate as string, e.id), e.phase)
        const freq = Tone.Frequency(midi, 'midi').toFrequency()
        if (e.phase === 'green') {
          const vel = (isChordTone(midi) ? 0.9 : 0.55) * gain
          bells.play({ freq, time: t, dur: 0.05, vel, pan, hold: hold() }, tune)
          // Shine: octave sparkle on top, like the splash bling
          const shine = v.shine as number
          if (shine > 0) bells.play({ freq: freq * 2, time: t + 0.008, dur: 0.05, vel: vel * shine * 0.5, pan, hold: hold() }, tune)
        } else plucks.play({ freq, time: t, dur: 0.1, vel: 0.3 * gain, pan, hold: 0.5 })
        return
      }

      const scale = SCALES[v.scale as string]
      const h = hash(voiceFor(v.gate as string, e.id))
      const degree = scale[h % scale.length]
      const octave = Math.round(v.octave as number) + ((h >>> 8) % 2) - (e.phase === 'red' ? 1 : 0)
      const midi = 12 * (octave + 1) + degree
      const freq = Tone.Frequency(midi, 'midi').toFrequency()
      bells.play({ freq, time: t, dur: 0.05, vel: (e.phase === 'green' ? 0.8 : 0.35) * gain, pan, hold: hold() }, tune)
    })

    return {
      output: out,
      set(key, value) {
        v[key] = value
        if (key === 'volume') out.volume.rampTo(value as number, 0.05)
        else if (key === 'gate' || key === 'focus') applyGate()
        else if (key === 'harm' || key === 'index' || key === 'decay') version++
      },
      dispose() {
        unsubscribe()
        bells.dispose()
        plucks.dispose()
        out.dispose()
      },
    }
  },
}
