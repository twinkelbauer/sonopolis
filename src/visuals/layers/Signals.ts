import { IconLayer, ScatterplotLayer } from '@deck.gl/layers'
import type { TrafficSignal } from '../../core/traffic'
import { ADDITIVE, phaseRgb, type DeckLayerFactory } from '../map/deck'
import { closeUpMix } from '../three/closeUp'

/**
 * Traffic lights: a soft additive glow sprite (grows and brightens on each phase change)
 * plus a small crisp core dot in the current phase color.
 */

/** Radial gradient sprite, white so getColor can tint it. */
function makeGlowSprite(size = 128): string {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)')
  grad.addColorStop(0.6, 'rgba(255,255,255,0.12)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return c.toDataURL()
}

/** Shared with other glow layers (e.g. Cars). */
export const GLOW_ATLAS = makeGlowSprite()
export const GLOW_MAPPING = { glow: { x: 0, y: 0, width: 128, height: 128, mask: true } }

/** Smaller at overview zooms, bigger close up. */
const zoomScale = (zoom: number) => Math.min(1.6, Math.max(0.35, (zoom - 11) / 4))

export const Signals: DeckLayerFactory = (ctx) => {
  // Zoomed in, the three.js close-up glow (three/SignalGlowLayer.ts) takes over.
  const keep = 1 - closeUpMix(ctx.zoom)
  if (keep <= 0) return null
  const s = zoomScale(ctx.zoom) * ctx.glowScale
  const pos = (d: TrafficSignal) => [d.lon, d.lat] as [number, number]

  return [
    new IconLayer<TrafficSignal>({
      id: 'signals-glow',
      data: ctx.signals,
      iconAtlas: GLOW_ATLAS,
      iconMapping: GLOW_MAPPING,
      getIcon: () => 'glow',
      getPosition: pos,
      sizeUnits: 'pixels',
      getSize: (d) => (22 + 90 * ctx.pulse(d.id)) * s,
      getColor: (d) => [...phaseRgb(d.phase), (70 + 185 * ctx.pulse(d.id)) * keep],
      billboard: true,
      parameters: ADDITIVE,
      updateTriggers: { getSize: ctx.frame, getColor: ctx.frame },
    }),
    new ScatterplotLayer<TrafficSignal>({
      id: 'signals-core',
      data: ctx.signals,
      getPosition: pos,
      radiusUnits: 'pixels',
      getRadius: (d) => (2.5 + 2 * ctx.pulse(d.id)) * s,
      getFillColor: (d) => [...phaseRgb(d.phase), 240 * keep],
      updateTriggers: { getRadius: ctx.frame, getFillColor: [ctx.phaseVersion, keep] },
    }),
  ]
}
