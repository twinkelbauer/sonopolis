import { IconLayer, ScatterplotLayer } from '@deck.gl/layers'
import { carLoad, type CarCounter } from '../../core/cars'
import { ADDITIVE, type DeckLayerFactory } from '../map/deck'
import { GLOW_ATLAS, GLOW_MAPPING } from './Signals'

/**
 * Car counting stations: a cool blue haze whose size and brightness follow the 5-minute count
 * (deep blue = quiet street, icy white = busy), drawn under the traffic lights so the two read apart.
 * A station flares briefly when its count changes.
 */

type RGB = [number, number, number]
const QUIET: RGB = [40, 70, 210]
const BUSY: RGB = [200, 235, 255]
const ramp = (t: number): RGB => QUIET.map((q, i) => Math.round(q + (BUSY[i] - q) * t)) as RGB

/** Stations are spread city-wide, so they stay visible further out than the lights. */
const zoomScale = (zoom: number) => Math.min(1.5, Math.max(0.45, (zoom - 9) / 5))

export const Cars: DeckLayerFactory = (ctx) => {
  if (!ctx.cars.length) return null
  const s = zoomScale(ctx.zoom) * ctx.glowScale
  const pos = (d: CarCounter) => [d.lon, d.lat] as [number, number]
  const pulse = (d: CarCounter) => ctx.pulse(`car:${d.id}`)

  return [
    new IconLayer<CarCounter>({
      id: 'cars-glow',
      data: ctx.cars,
      iconAtlas: GLOW_ATLAS,
      iconMapping: GLOW_MAPPING,
      getIcon: () => 'glow',
      getPosition: pos,
      sizeUnits: 'pixels',
      getSize: (d) => (18 + 70 * carLoad(d.count) + 40 * pulse(d)) * s,
      getColor: (d) => [...ramp(carLoad(d.count)), 50 + 110 * carLoad(d.count) + 90 * pulse(d)],
      billboard: true,
      parameters: ADDITIVE,
      updateTriggers: { getSize: ctx.frame, getColor: ctx.frame },
    }),
    new ScatterplotLayer<CarCounter>({
      id: 'cars-core',
      data: ctx.cars,
      getPosition: pos,
      radiusUnits: 'pixels',
      getRadius: (d) => (1.5 + 2 * carLoad(d.count)) * s,
      getFillColor: (d) => [...ramp(carLoad(d.count)), 200],
      updateTriggers: { getRadius: ctx.frame, getFillColor: ctx.frame },
    }),
  ]
}
