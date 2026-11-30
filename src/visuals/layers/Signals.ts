import { IconLayer, ScatterplotLayer } from '@deck.gl/layers'
import type { SignalKind, TrafficSignal } from '../../core/traffic'
import { ADDITIVE, phaseRgb, type DeckLayerFactory } from '../map/deck'
import { closeUpMix } from '../three/closeUp'
import { listening } from '../../core/listening'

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

/**
 * Kinds differ by weight, not color (phase color carries the sound link):
 * cars are big soft glows, bikes medium, pedestrians small sharp points.
 * glow/flare in px (rest size / extra size on a pulse), alpha = glow alpha at rest, core = dot radius in px.
 */
const KIND_STYLE: Record<SignalKind, { glow: number; flare: number; alpha: number; core: number }> = {
  car: { glow: 36, flare: 110, alpha: 50, core: 2 },
  bike: { glow: 20, flare: 60, alpha: 70, core: 2.5 },
  pedestrian: { glow: 10, flare: 24, alpha: 110, core: 2.2 },
  other: { glow: 18, flare: 60, alpha: 55, core: 2 },
}

/** Brightness of lights outside the listening focus while sound is active, so you can see what you hear. */
const OUT_OF_FOCUS = 0.22

/** Smaller at overview zooms, bigger close up. */
const zoomScale = (zoom: number) => Math.min(1.6, Math.max(0.35, (zoom - 11) / 4))

export const Signals: DeckLayerFactory = (ctx) => {
  // Zoomed in, the three.js close-up glow (three/SignalGlowLayer.ts) takes over.
  const keep = 1 - closeUpMix(ctx.zoom)
  if (keep <= 0) return null
  const s = zoomScale(ctx.zoom) * ctx.glowScale
  const pos = (d: TrafficSignal) => [d.lon, d.lat] as [number, number]
  const { active, gains, version } = listening.getState()
  const lit = (d: TrafficSignal) => (!active || gains.has(d.id) ? 1 : OUT_OF_FOCUS)

  return [
    new IconLayer<TrafficSignal>({
      id: 'signals-glow',
      data: ctx.signals,
      iconAtlas: GLOW_ATLAS,
      iconMapping: GLOW_MAPPING,
      getIcon: () => 'glow',
      getPosition: pos,
      sizeUnits: 'pixels',
      getSize: (d) => (KIND_STYLE[d.kind].glow + KIND_STYLE[d.kind].flare * ctx.pulse(d.id)) * s,
      getColor: (d) => {
        const a = KIND_STYLE[d.kind].alpha
        return [...phaseRgb(d.phase), (a + (255 - a) * ctx.pulse(d.id)) * keep * lit(d)]
      },
      billboard: true,
      parameters: ADDITIVE,
      updateTriggers: { getSize: ctx.frame, getColor: ctx.frame },
    }),
    new ScatterplotLayer<TrafficSignal>({
      id: 'signals-core',
      data: ctx.signals,
      getPosition: pos,
      radiusUnits: 'pixels',
      getRadius: (d) => (KIND_STYLE[d.kind].core + 2 * ctx.pulse(d.id)) * s,
      getFillColor: (d) => [...phaseRgb(d.phase), 240 * keep * lit(d)],
      updateTriggers: { getRadius: ctx.frame, getFillColor: [ctx.phaseVersion, keep, version] },
    }),
  ]
}
