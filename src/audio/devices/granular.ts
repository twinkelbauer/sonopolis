import * as Tone from 'tone'
import { renderSource } from '../voices/granular'
import { cents, db, fixed, pct, sec } from './format'
import type { DeviceDef, ParamValue } from './types'

const BUFFER_SECONDS = 8

/** Granular cloud over a rendered chord buffer. Position/window pick the slice that the grains loop over. */
export const granular: DeviceDef = {
  id: 'granular',
  name: 'Granular',
  description: 'Grain cloud over an ambient chord buffer',
  kind: 'source',
  params: [
    { type: 'knob', key: 'grain', label: 'Grain', min: 0.01, max: 1, default: 0.2, log: true, format: sec },
    { type: 'knob', key: 'overlap', label: 'Overlap', min: 0.005, max: 1, default: 0.1, log: true, format: sec },
    { type: 'knob', key: 'position', label: 'Position', min: 0, max: 1, default: 0, format: pct },
    { type: 'knob', key: 'window', label: 'Window', min: 0.1, max: BUFFER_SECONDS, default: BUFFER_SECONDS, log: true, format: sec },
    { type: 'knob', key: 'rate', label: 'Rate', min: 0.1, max: 2, default: 1, log: true, format: fixed(2) },
    { type: 'knob', key: 'detune', label: 'Detune', min: -1200, max: 1200, default: 0, format: cents },
    { type: 'select', key: 'reverse', label: 'Reverse', options: ['off', 'on'], default: 'off' },
    { type: 'knob', key: 'volume', label: 'Volume', min: -48, max: 6, default: -10, format: db },
  ],

  create(initial) {
    const player = new Tone.GrainPlayer({ loop: true })
    const out = new Tone.Volume()
    player.connect(out)

    const v: Record<string, ParamValue> = { ...initial }
    let ready = false
    let disposed = false

    function apply() {
      const n = (k: string) => v[k] as number
      player.grainSize = n('grain')
      player.overlap = n('overlap')
      player.playbackRate = n('rate')
      player.detune = n('detune')
      player.reverse = v.reverse === 'on'
      out.volume.rampTo(n('volume'), 0.05)
      if (!ready) return
      const win = Math.min(n('window'), player.buffer.duration)
      const start = n('position') * (player.buffer.duration - win)
      player.loopStart = start
      player.loopEnd = start + win
    }

    apply()
    // render the source buffer offline (takes a moment), then start the grains
    renderSource().then((buffer) => {
      if (disposed) return
      player.buffer = buffer
      ready = true
      apply()
      player.start()
    })

    return {
      output: out,
      set(key, value) {
        v[key] = value
        apply()
      },
      dispose() {
        disposed = true
        player.dispose()
        out.dispose()
      },
    }
  },
}
