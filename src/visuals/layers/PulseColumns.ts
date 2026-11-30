import { ColumnLayer } from '@deck.gl/layers'
import type { TrafficSignal } from '../../core/traffic'
import { ADDITIVE, phaseRgb, type DeckLayerFactory } from '../map/deck'
import { heard } from './focus'

/**
 * A thin beam of light shoots up from a signal when it changes phase, then sinks back.
 * Only visible when the map is tilted (right-drag or ctrl-drag).
 */
export const PulseColumns: DeckLayerFactory = (ctx) => {
  // Bikes ripple (PulseRings) and pedestrians sparkle (PulseSparkles) instead.
  const pulsing = ctx.signals.filter((d) => (d.kind === 'car' || d.kind === 'other') && ctx.pulse(d.id) > 0.02 && heard(d.id))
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
