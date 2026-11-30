import { ColumnLayer } from '@deck.gl/layers'
import type { TrafficSignal } from '../../core/traffic'
import { ADDITIVE, phaseRgb, type DeckLayerFactory } from '../map/deck'

/**
 * A thin beam of light shoots up from a signal when it changes phase, then sinks back.
 * Only visible when the map is tilted (right-drag or ctrl-drag).
 */
export const PulseColumns: DeckLayerFactory = (ctx) => {
  const pulsing = ctx.signals.filter((d) => ctx.pulse(d.id) > 0.02)
  if (!pulsing.length) return null

  return new ColumnLayer<TrafficSignal>({
    id: 'signals-beams',
    data: pulsing,
    diskResolution: 12,
    radius: 2.5,
    extruded: true,
    getPosition: (d) => [d.lon, d.lat],
    getElevation: (d) => 140 * ctx.pulse(d.id),
    getFillColor: (d) => [...phaseRgb(d.phase), 60 + 160 * ctx.pulse(d.id)],
    material: false,
    parameters: ADDITIVE,
    updateTriggers: { getElevation: ctx.frame, getFillColor: ctx.frame },
  })
}
