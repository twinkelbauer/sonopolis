import * as Tone from 'tone'
import { db } from './format'
import type { DeviceDef } from './types'

/**
 * Container for parallel chains, like Ableton's Instrument Rack. The rack builds the chains and
 * their channel strips (see `rack/graph.ts`). This device only sums the strips.
 */
export const mixer: DeviceDef = {
  id: 'mixer',
  name: 'Mixer',
  description: 'Parallel chains of sources, each with volume, pan, mute and solo',
  kind: 'mixer',
  params: [{ type: 'knob', key: 'volume', label: 'Master', min: -48, max: 6, default: 0, format: db }],

  create(initial) {
    const out = new Tone.Volume(initial.volume as number)
    return {
      output: out,
      set(key, value) {
        if (key === 'volume') out.volume.rampTo(value as number, 0.05)
      },
      dispose() {
        out.dispose()
      },
    }
  },
}
