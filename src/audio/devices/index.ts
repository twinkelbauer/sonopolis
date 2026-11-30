import { amp } from './amp'
import { autoPan } from './autoPan'
import { chorus } from './chorus'
import { crusher } from './crusher'
import { delay } from './delay'
import { filter } from './filter'
import { granular } from './granular'
import { phaser } from './phaser'
import { lfoSynth } from './lfoSynth'
import { mixer } from './mixer'
import { noise } from './noise'
import { reverb } from './reverb'
import { signalBells } from './signalBells'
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
  signalBells,
  // effects
  filter,
  amp,
  delay,
  reverb,
  chorus,
  phaser,
  crusher,
  autoPan,
  // racks
  mixer,
]
