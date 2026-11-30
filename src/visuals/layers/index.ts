import type { DeckLayerFactory } from '../map/deck'
import { Cars } from './Cars'
import { Districts } from './Districts'
import { FocusRings } from './FocusRings'
import { PulseColumns } from './PulseColumns'
import { PulseRings } from './PulseRings'
import { PulseSparkles } from './PulseSparkles'
import { Signals } from './Signals'

/** Register new deck.gl map layers here (add one line). Drawn in order, later = on top. */
export const DECK_LAYERS: DeckLayerFactory[] = [Districts, Cars, FocusRings, PulseColumns, PulseRings, Signals, PulseSparkles]
