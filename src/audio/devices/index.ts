import { lfoSynth } from './lfoSynth'
import type { DeviceDef } from './types'

/** Devices offered in the rack's "+" menu. Add one line per new device. */
export const DEVICES: DeviceDef[] = [lfoSynth]
