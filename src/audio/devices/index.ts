import { amp } from './amp'
import { bowls } from './bowls'
import { choir } from './choir'
import { autoPan } from './autoPan'
import { chorus } from './chorus'
import { crusher } from './crusher'
import { districtDrone } from './districtDrone'
import { kindPlucks } from './kindPlucks'
import { kindPlucksFaust } from './kindPlucksFaust'
import { delay } from './delay'
import { drumKit } from './drumKit'
import { dynamics } from './dynamics'
import { filter } from './filter'
import { granular } from './granular'
import { phaser } from './phaser'
import { lfoSynth } from './lfoSynth'
import { lightClicks } from './lightClicks'
import { noise } from './noise'
import { overtones } from './overtones'
import { reverb } from './reverb'
import { shruti } from './shruti'
import { signal } from './signal'
import { signalBass } from './signalBass'
import { signalBassFaust } from './signalBassFaust'
import { signalBells } from './signalBells'
import { signalBellsFaust } from './signalBellsFaust'
import { stepSequencer } from './stepSequencer'
import { tapeLoops } from './tapeLoops'
import type { DeviceDef } from './types'
import { unison } from './unison'
import { voicing } from './voicing'

/** Devices offered in the rack's "+" menu (grouped by `kind`). Add one line per new device. */
export const DEVICES: DeviceDef[] = [
  // sources
  lfoSynth,
  stepSequencer,
  drumKit,
  unison,
  voicing,
  noise,
  granular,
  lightClicks,
  signalBells,
  signalBellsFaust,
  signalBass,
  signalBassFaust,
  shruti,
  overtones,
  choir,
  bowls,
  tapeLoops,
  kindPlucks,
  kindPlucksFaust,
  districtDrone,
  // effects
  filter,
  amp,
  delay,
  reverb,
  chorus,
  phaser,
  crusher,
  autoPan,
  dynamics,
  // modulators
  signal,
]
