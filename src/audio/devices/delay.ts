import * as Tone from 'tone'
import { clock } from '../clock'
import { hz, ms, pct } from './format'
import type { DeviceDef, ParamValue } from './types'

const MODES = ['mono', 'ping-pong'] as const
const TIMES = ['16n', '8n', '8n.', '8t', '4n', '4n.', '2n', 'free'] as const
/** Quarter-note beats per synced time; seconds come from the clock's BPM, not the (possibly mid-ramp) transport. */
const BEATS: Record<string, number> = { '16n': 0.25, '8n': 0.5, '8n.': 0.75, '8t': 1 / 3, '4n': 1, '4n.': 1.5, '2n': 2 }

/**
 * Echo with tempo-synced or free time. Two fully wet delay lines (mono, ping-pong); the mode
 * crossfades between them, only the active one gets input, and the dry signal is mixed outside.
 */
export const delay: DeviceDef = {
  id: 'delay',
  name: 'Delay',
  description: 'Mono or ping-pong echo, synced or free',
  kind: 'effect',
  params: [
    { type: 'select', key: 'mode', label: 'Mode', options: MODES, default: 'ping-pong' },
    { type: 'select', key: 'sync', label: 'Time', options: TIMES, default: '4n.' },
    { type: 'knob', key: 'time', label: 'Free', min: 10, max: 2000, default: 350, log: true, format: ms },
    { type: 'knob', key: 'feedback', label: 'Feedback', min: 0, max: 0.95, default: 0.45, format: pct },
    { type: 'knob', key: 'damp', label: 'Damp', min: 500, max: 18000, default: 6000, log: true, format: hz },
    { type: 'knob', key: 'mix', label: 'Mix', min: 0, max: 1, default: 0.3, format: pct },
  ],

  create(initial) {
    const input = new Tone.Gain(1)
    const out = new Tone.Gain(1)
    const dry = new Tone.Gain(1)
    const damp = new Tone.Filter({ type: 'lowpass' }) // darkens the echoes (in front of both lines)
    const mono = new Tone.FeedbackDelay({ maxDelay: 2, wet: 1 })
    const pp = new Tone.PingPongDelay({ maxDelay: 2, wet: 1 })
    const monoGain = new Tone.Gain(0)
    const ppGain = new Tone.Gain(0)
    input.connect(dry)
    dry.connect(out)
    input.connect(damp)
    mono.chain(monoGain, out)
    pp.chain(ppGain, out)

    const v: Record<string, ParamValue> = { ...initial }
    const ramp = 0.05
    const line = (mode: ParamValue) => (mode === 'mono' ? mono : pp)
    // Only the active line gets input; the other idles on silence after the crossfade (ping-pong
    // alone is two delay lines, so feeding both all the time doubled the work).
    let active = v.mode
    damp.connect(line(active))
    let idleTimer: ReturnType<typeof setTimeout> | undefined

    function apply() {
      const n = (k: string) => v[k] as number
      const t = v.sync === 'free' ? n('time') / 1000 : (BEATS[v.sync as string] ?? 1) * (60 / clock.getState().bpm)
      mono.delayTime.rampTo(t, ramp)
      pp.delayTime.rampTo(t, ramp)
      mono.feedback.rampTo(n('feedback'), ramp)
      pp.feedback.rampTo(n('feedback'), ramp)
      damp.frequency.rampTo(n('damp'), ramp)
      const mix = n('mix')
      dry.gain.rampTo(1 - mix, ramp)
      monoGain.gain.rampTo(v.mode === 'mono' ? mix : 0, ramp)
      ppGain.gain.rampTo(v.mode === 'ping-pong' ? mix : 0, ramp)
      if (v.mode !== active) {
        const old = line(active)
        active = v.mode
        damp.connect(line(active))
        clearTimeout(idleTimer)
        idleTimer = setTimeout(() => damp.disconnect(old), ramp * 1000 + 50)
      }
    }

    apply()
    // synced echoes follow tempo changes (preset loads, the BPM control)
    const offBpm = clock.subscribe((st, prev) => {
      if (st.bpm !== prev.bpm) apply()
    })

    return {
      input,
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        offBpm()
        clearTimeout(idleTimer)
        ;[input, out, dry, damp, mono, pp, monoGain, ppGain].forEach((node) => node.dispose())
      },
    }
  },
}
