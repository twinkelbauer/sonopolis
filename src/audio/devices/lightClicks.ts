import * as Tone from 'tone'
import { setFocusSize } from '../../core/listening'
import { getSignalById, onPhaseChange } from '../../core/traffic'
import { screenPosition } from '../../core/viewport'
import { GATES, gateGain, SCREEN_FOCUS, voiceId } from '../gate'
import { pentatonic, root } from '../harmony'
import { createVoicePool } from '../voicePool'
import { db, int, pct, sec } from './format'
import type { DeviceDef, ParamValue } from './types'

const VOICES = 16
/** At most this many clicks per window, so a burst of switches doesn't turn into noise. */
const MAX_NOTES = 16
const WINDOW_MS = 250
/** Lanes of one signal group report the same switch within a few ms; they play once. */
const SAME_SWITCH_MS = 150

/**
 * The splash-screen bling, played by the traffic lights: every audible light switch (green, red and amber)
 * clicks the moment its glow flashes, with no beat grid. Like the splash click, the light's height on screen
 * picks a pentatonic note of the current harmony (top = high) and its x the pan, so you can hear where it
 * blinked. Green rings brightest, red answers an octave lower, amber is a soft tick. Every signal group
 * that flashes gets its own click; only lanes of one group switching together play once.
 */
export const lightClicks: DeviceDef = {
  id: 'light-clicks',
  name: 'Light Clicks',
  description: 'Splash bling on every light switch, in sync with the flash',
  kind: 'source',
  params: [
    { type: 'select', key: 'gate', label: 'Gate', options: GATES, default: 'screen' },
    { type: 'knob', key: 'focus', label: 'Focus', min: 1, max: 32, default: SCREEN_FOCUS, format: int },
    { type: 'knob', key: 'decay', label: 'Decay', min: 0.1, max: 3, default: 0.5, log: true, format: sec },
    { type: 'knob', key: 'red', label: 'Red', min: 0, max: 1, default: 0.6, format: pct },
    { type: 'knob', key: 'shine', label: 'Shine', min: 0, max: 1, default: 0.3, format: pct },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 0, default: -10, format: db },
  ],

  create(initial) {
    const out = new Tone.Volume()
    // Same FM bell as splashBling.ts, with a shorter decay so busy views stay clear.
    const pool = createVoicePool(
      VOICES,
      () =>
        new Tone.FMSynth({
          harmonicity: 3.01,
          modulationIndex: 9,
          oscillator: { type: 'sine' },
          modulation: { type: 'sine' },
        }),
      out,
    )

    const v: Record<string, ParamValue> = { ...initial }
    const n = (k: string) => v[k] as number
    let recent: number[] = []
    // per signal group, short window: a group's lanes arrive together, a different group's flash is its own click
    const lastSwitch = new Map<string, number>()
    const firstOfSwitch = (id: string, phase: string) => {
      const key = `${voiceId(id)}|${phase}`
      const now = performance.now()
      const t = lastSwitch.get(key)
      if (t !== undefined && now - t < SAME_SWITCH_MS) return false
      lastSwitch.set(key, now)
      if (lastSwitch.size > 5000) lastSwitch.clear()
      return true
    }

    let version = 0
    const tunedTo = new Array<number>(VOICES).fill(-1)
    const tune = (synth: Tone.FMSynth, i: number) => {
      if (tunedTo[i] === version) return
      tunedTo[i] = version
      const decay = n('decay')
      synth.set({
        envelope: { attack: 0.002, decay, sustain: 0, release: decay * 0.5 },
        modulationEnvelope: { attack: 0.002, decay: decay * 0.35, sustain: 0, release: decay * 0.35 },
      })
    }
    const hold = () => n('decay') * 1.5

    // "screen" widens the listening focus, so the map lights up exactly the intersections that click.
    const applyGate = () => {
      if (v.gate === 'screen') setFocusSize(n('focus'))
    }
    out.volume.value = n('volume')
    applyGate()

    const unsubscribe = onPhaseChange((e) => {
      const green = e.phase === 'green'
      const red = e.phase === 'red'
      const amber = e.phase === 'amber' || e.phase === 'redAmber'
      if (!green && !red && !amber) return
      const gain = gateGain(v.gate as string, e.id)
      if (gain <= 0 || !firstOfSwitch(e.id, e.phase)) return

      const now = performance.now()
      recent = recent.filter((t) => now - t < WINDOW_MS)
      if (recent.length >= MAX_NOTES) return
      recent.push(now)

      const s = getSignalById(e.id)
      const pos = s && screenPosition(s.lon, s.lat)
      const x = pos ? pos.x : 0
      // screen y is -1 at the top; the splash maps 0 (bottom) .. 1 (top) onto two pentatonic octaves
      const y = pos ? Math.max(0, Math.min(1, (1 - pos.y) / 2)) : 0.5
      const penta = pentatonic()
      const steps = penta.length * 2
      const i = Math.max(0, Math.min(steps - 1, Math.floor(y * steps)))
      let midi = root() + 12 + penta[i % penta.length] + 12 * Math.floor(i / penta.length)
      if (red) midi -= 12

      // right now on the audio clock, so the click lands with the flash
      const t = Tone.immediate() + 0.005
      const pan = Math.max(-0.8, Math.min(0.8, x))
      const vel = (green ? 0.7 : red ? 0.6 * n('red') : 0.18) * gain
      if (vel <= 0) return
      const freq = Tone.Frequency(midi, 'midi').toFrequency()
      pool.play({ freq, time: t, dur: 0.05, vel, pan, hold: hold() }, tune)
      // the splash's soft octave shimmer on top
      const shine = n('shine')
      if (green && shine > 0) pool.play({ freq: freq * 2, time: t + 0.01, dur: 0.05, vel: vel * shine, pan, hold: hold() * 0.6 }, tune)
    })

    return {
      output: out,
      set(key, value) {
        v[key] = value
        if (key === 'volume') out.volume.rampTo(value as number, 0.05)
        else if (key === 'gate' || key === 'focus') applyGate()
        else if (key === 'decay') version++
      },
      dispose() {
        unsubscribe()
        pool.dispose()
        out.dispose()
      },
    }
  },
}
