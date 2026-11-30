import type { Voice } from './types'

/**
 * Always-on voices, routed into the master FX chain. Add one line per voice.
 * Empty for now: sound comes from the device rack (src/audio/rack). Re-enable the ambient pad with `createGranular` from './granular'.
 */
export const VOICES: Array<() => Promise<Voice>> = []
