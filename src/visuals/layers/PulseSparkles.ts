import { IconLayer } from '@deck.gl/layers'
import type { TrafficSignal } from '../../core/traffic'
import { ADDITIVE, phaseRgb, type DeckLayerFactory } from '../map/deck'
import { heard } from './focus'

/** Four-pointed star: two thin stretched glows plus a bright center. White so getColor can tint it. */
function makeStarSprite(size = 128): string {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const r = size / 2
  const glow = (stops: [number, string][]) => {
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r)
    for (const [o, col] of stops) grad.addColorStop(o, col)
    g.fillStyle = grad
    g.fillRect(-r, -r, size, size)
  }
  g.translate(r, r)
  for (const angle of [0, Math.PI / 2]) {
    g.save()
    g.rotate(angle)
    g.scale(1, 0.07)
    glow([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']])
    g.restore()
  }
  g.save()
  g.scale(0.25, 0.25)
  glow([[0, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']])
  g.restore()
  return c.toDataURL()
}

const STAR_ATLAS = makeStarSprite()
const STAR_MAPPING = { star: { x: 0, y: 0, width: 128, height: 128, mask: true } }

/** Pedestrian signals: a short, sharp star flash on each phase change. */
export const PulseSparkles: DeckLayerFactory = (ctx) => {
  const pulsing = ctx.signals.filter((d) => d.kind === 'pedestrian' && ctx.pulse(d.id) > 0.05 && heard(d.id))
  if (!pulsing.length) return null
  const s = Math.min(1.6, Math.max(0.35, (ctx.zoom - 11) / 4)) * ctx.glowScale
  // pulse^3 makes the flash about three times shorter than the shared decay.
  const flash = (d: TrafficSignal) => ctx.pulse(d.id) ** 3

  return new IconLayer<TrafficSignal>({
    id: 'signals-sparkles',
    data: pulsing,
    iconAtlas: STAR_ATLAS,
    iconMapping: STAR_MAPPING,
    getIcon: () => 'star',
    getPosition: (d) => [d.lon, d.lat],
    sizeUnits: 'pixels',
    getSize: (d) => (18 + 44 * flash(d)) * s,
    getColor: (d) => [...phaseRgb(d.phase), 255 * flash(d)],
    billboard: true,
    parameters: ADDITIVE,
    updateTriggers: { getSize: ctx.frame, getColor: ctx.frame },
  })
}
