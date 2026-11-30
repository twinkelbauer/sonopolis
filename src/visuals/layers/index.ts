import type { DeckLayerFactory } from '../map/deck'
import { PulseColumns } from './PulseColumns'
import { Signals } from './Signals'

/** Register new deck.gl map layers here (add one line). Drawn in order, later = on top. */
export const DECK_LAYERS: DeckLayerFactory[] = [PulseColumns, Signals]
