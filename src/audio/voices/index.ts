import { createGranular } from './granular'
import type { Voice } from './types'

/** Register new voices here (add one line). Each gets routed into the master FX chain. */
export const VOICES: Array<() => Promise<Voice>> = [createGranular]
