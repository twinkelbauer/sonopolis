import * as Tone from 'tone'
import { gridTime, GRIDS } from '../clock'
import { SOURCE_NAMES, SOURCES } from '../modulation/sources'
import { fixed, pct, sec } from './format'
import type { DeviceDef, ParamValue } from './types'

const TICK_MS = 33

/**
 * Turns map data (signal bus, cars, traffic lights in view) into a 0..1 control value.
 * Makes no sound: use "Map" on the device card to route the value onto any knob in the rack.
 *
 * Processing: source → (trigger sources: envelope with Decay) → Lo/Hi range → Curve → Invert → Smooth.
 */
export const signal: DeviceDef = {
  id: 'signal',
  name: 'Signal',
  description: 'Map data as a control value, map it onto any knob',
  kind: 'modulator',
  params: [
    { type: 'select', key: 'source', label: 'Source', options: SOURCE_NAMES, default: SOURCE_NAMES[0] },
    { type: 'select', key: 'invert', label: 'Invert', options: ['off', 'on'], default: 'off' },
    { type: 'knob', key: 'lo', label: 'Lo', min: 0, max: 1, default: 0, format: pct },
    { type: 'knob', key: 'hi', label: 'Hi', min: 0, max: 1, default: 1, format: pct },
    { type: 'knob', key: 'curve', label: 'Curve', min: 0.25, max: 4, default: 1, log: true, format: fixed(2) },
    { type: 'knob', key: 'smooth', label: 'Smooth', min: 0, max: 10, default: 0.3, format: sec },
    { type: 'knob', key: 'decay', label: 'Decay', min: 0.05, max: 4, default: 0.5, log: true, format: sec },
    { type: 'select', key: 'quantize', label: 'Grid', options: GRIDS, default: 'off' },
  ],
  displays: [{ type: 'signal' }],

  create(initial) {
    const v: Record<string, ParamValue> = { ...initial }
    const n = (k: string) => v[k] as number
    let out = 0
    let env = 0
    let lastHits = -1

    const timer = setInterval(() => {
      const dt = TICK_MS / 1000
      const src = SOURCES[v.source as string]
      if (!src) return
      let x: number
      if (src.kind === 'trigger') {
        const hits = src.read()
        env *= Math.exp(-dt / n('decay'))
        if (lastHits >= 0 && hits !== lastHits) {
          // Grid on: restart the envelope when the next 16th/8th is heard, so mapped knobs move on the beat
          if (v.quantize === 'off') env = 1
          else Tone.getDraw().schedule(() => (env = 1), gridTime(v.quantize as string))
        }
        lastHits = hits
        x = env
      } else {
        x = src.read()
      }
      const lo = n('lo')
      const hi = n('hi')
      x = hi === lo ? (x >= lo ? 1 : 0) : (x - lo) / (hi - lo)
      x = Math.min(1, Math.max(0, x)) ** n('curve')
      if (v.invert === 'on') x = 1 - x
      // trigger envelopes stay snappy: smoothing only applies to their release
      const tau = src.kind === 'trigger' && x > out ? 0 : n('smooth')
      out = tau <= 0 ? x : out + (x - out) * (1 - Math.exp(-dt / tau))
    }, TICK_MS)

    // silent: modulators only pass upstream audio through
    const output = new Tone.Gain(0)

    return {
      output,
      modValue: () => out,
      set(key, value) {
        v[key] = value
        if (key === 'source') lastHits = -1
      },
      dispose() {
        clearInterval(timer)
        output.dispose()
      },
    }
  },
}
