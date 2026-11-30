import { ScatterplotLayer } from '@deck.gl/layers'
import type { TrafficSignal } from '../../core/traffic'
import { ADDITIVE, phaseRgb, type DeckLayerFactory } from '../map/deck'
import { heard } from './focus'

/** Bike signals: a thin ring ripples outward on each phase change and fades. */
export const PulseRings: DeckLayerFactory = (ctx) => {
  const pulsing = ctx.signals.filter((d) => d.kind === 'bike' && ctx.pulse(d.id) > 0.02 && heard(d.id))
  if (!pulsing.length) return null
  const s = Math.min(1.6, Math.max(0.35, (ctx.zoom - 11) / 4)) * ctx.glowScale

  return new ScatterplotLayer<TrafficSignal>({
    id: 'signals-rings',
    data: pulsing,
    getPosition: (d) => [d.lon, d.lat],
    radiusUnits: 'pixels',
    getRadius: (d) => (4 + 38 * (1 - ctx.pulse(d.id))) * s,
    filled: false,
    stroked: true,
    lineWidthUnits: 'pixels',
    getLineWidth: 1.5,
    getLineColor: (d) => [...phaseRgb(d.phase), 255 * ctx.pulse(d.id)],
    parameters: ADDITIVE,
    updateTriggers: { getRadius: ctx.frame, getLineColor: ctx.frame },
  })
}
