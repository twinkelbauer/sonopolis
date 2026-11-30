import { ScatterplotLayer } from '@deck.gl/layers'
import { listening, type ListeningState } from '../../core/listening'
import { ADDITIVE, type DeckLayerFactory } from '../map/deck'

type Focus = ListeningState['focus'][number]

/** Debug only: the rings show which intersections the audio picked. Enable with ?debug=true */
const SHOW = new URLSearchParams(location.search).get('debug') === 'true'

/** A thin ring around each intersection you can hear (core/listening.ts); brighter = louder. */
export const FocusRings: DeckLayerFactory = () => {
  if (!SHOW) return null
  const { active, focus, version } = listening.getState()
  if (!active || !focus.length) return null

  return new ScatterplotLayer<Focus>({
    id: 'focus-rings',
    data: focus,
    getPosition: (d) => [d.lon, d.lat],
    radiusUnits: 'meters',
    getRadius: 45,
    radiusMinPixels: 14,
    filled: false,
    stroked: true,
    lineWidthUnits: 'pixels',
    getLineWidth: 1.5,
    getLineColor: (d) => [235, 240, 255, 40 + 110 * d.gain],
    parameters: ADDITIVE,
    updateTriggers: { getLineColor: version },
  })
}
