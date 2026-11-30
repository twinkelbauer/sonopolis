import { granular } from './granular'
import { lfoSynth } from './lfoSynth'
import { noise } from './noise'
import { stepSequencer } from './stepSequencer'
import type { DeviceDef } from './types'
import { unison } from './unison'
import { voicing } from './voicing'

/** Devices offered in the rack's "+" menu (grouped by `kind`). Add one line per new device. */
export const DEVICES: DeviceDef[] = [
  // sources
  lfoSynth,
  stepSequencer,
  unison,
  voicing,
  noise,
  granular,
]
