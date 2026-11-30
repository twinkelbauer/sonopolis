import * as Tone from 'tone'
import { getSignalById, onPhaseChange } from '../../core/traffic'
import { setFocusSize } from '../../core/listening'
import { screenPosition } from '../../core/viewport'
import { createGateDeduper, GATES, gateGain, SCREEN_FOCUS, voiceFor } from '../gate'
import { isChordTone, noteFor } from '../harmony'
import { db, fixed, int, pct, sec } from './format'
import type { DeviceDef, ParamValue } from './types'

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
    const synth = new Tone.PolySynth(Tone.FMSynth)
    synth.maxPolyphony = 32
    const panner = new Tone.Panner()
    const out = new Tone.Volume()
    synth.chain(panner, out)
    // Amber / red-amber in follow mode: short soft pluck on a chord tone.
    const pluck = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.003, decay: 0.25, sustain: 0, release: 0.2 },
    }).connect(panner)
    pluck.maxPolyphony = 16

    const v: Record<string, ParamValue> = { ...initial }
    let recent: number[] = []
    const firstOfGroup = createGateDeduper()

    function apply() {
      const n = (k: string) => v[k] as number
      synth.set({
        harmonicity: n('harm'),
        modulationIndex: n('index'),
        // short release so a ring never outlives its decay by much
        envelope: { attack: 0.002, decay: n('decay'), sustain: 0, release: n('decay') * 0.5 },
        modulationEnvelope: { attack: 0.002, decay: n('decay') * 0.6, sustain: 0, release: n('decay') * 0.5 },
      })
      out.volume.rampTo(n('volume'), 0.05)
      setFocusSize(v.gate === 'screen' ? SCREEN_FOCUS : n('focus'))
    }

    apply()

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
      // Tone.now() adds the 100 ms scheduling lookahead; play on the audio clock itself so the note lands with the flash.
      const t = Tone.immediate() + 0.005

      if (follow) {
        const s = getSignalById(e.id)
        const pos = s && screenPosition(s.lon, s.lat)
        if (pos) panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pos.x)), t)
        const midi = noteFor(voiceFor(v.gate as string, e.id), e.phase)
        const freq = Tone.Frequency(midi, 'midi').toFrequency()
        if (e.phase === 'green') {
          const vel = (isChordTone(midi) ? 0.9 : 0.55) * gain
          synth.triggerAttackRelease(freq, 0.05, t, vel)
          // Shine: octave sparkle on top, like the splash bling
          const shine = v.shine as number
          if (shine > 0) synth.triggerAttackRelease(freq * 2, 0.05, t + 0.008, vel * shine * 0.5)
        }
        else pluck.triggerAttackRelease(freq, 0.1, t, 0.3 * gain)
        return
      }

      const scale = SCALES[v.scale as string]
      const h = hash(voiceFor(v.gate as string, e.id))
      const degree = scale[h % scale.length]
      const octave = Math.round(v.octave as number) + ((h >>> 8) % 2) - (e.phase === 'red' ? 1 : 0)
      const midi = 12 * (octave + 1) + degree

      const s = getSignalById(e.id)
      const pos = s && screenPosition(s.lon, s.lat)
      // one shared panner: good enough for sparse events, last note wins
      if (pos) panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pos.x)), t)

      synth.triggerAttackRelease(Tone.Frequency(midi, 'midi').toFrequency(), 0.05, t, (e.phase === 'green' ? 0.8 : 0.35) * gain)
    })

    return {
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        unsubscribe()
        ;[synth, pluck, panner, out].forEach((node) => node.dispose())
      },
    }
  },
}
