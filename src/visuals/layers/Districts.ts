import { PolygonLayer, TextLayer } from '@deck.gl/layers'
import { DISTRICTS, districtView } from '../../core/districts'
import type { DeckLayerFactory } from '../map/deck'

/**
 * Faint district (Bezirk) borders, shown only while a district-driven sound plays (District Drone).
 * The district under the map center gets a brighter outline, a barely visible fill and its name.
 */

interface Part {
  name: string
  rings: [number, number][][]
}

const PARTS: Part[] = DISTRICTS.flatMap((d) => d.polygons.map((rings) => ({ name: d.name, rings })))

/** Label anchor: vertex average of the district's largest polygon (good enough for these compact shapes). */
const LABELS = DISTRICTS.map((d) => {
  const outer = d.polygons.map((p) => p[0]).sort((a, b) => b.length - a.length)[0]
  const lon = outer.reduce((s, p) => s + p[0], 0) / outer.length
  const lat = outer.reduce((s, p) => s + p[1], 0) / outer.length
  return { name: d.name, position: [lon, lat] as [number, number] }
})

const TINT: [number, number, number] = [170, 190, 255]

export const Districts: DeckLayerFactory = () => {
  const { users, current } = districtView.getState()
  if (users === 0) return null

  return [
    new PolygonLayer<Part>({
      id: 'districts',
      data: PARTS,
      getPolygon: (d) => d.rings,
      filled: true,
      stroked: true,
      getFillColor: (d) => [...TINT, d.name === current ? 10 : 0],
      getLineColor: (d) => [...TINT, d.name === current ? 70 : 22],
      lineWidthUnits: 'pixels',
      getLineWidth: (d) => (d.name === current ? 1.5 : 1),
      updateTriggers: { getFillColor: current, getLineColor: current, getLineWidth: current },
    }),
    new TextLayer<(typeof LABELS)[number]>({
      id: 'district-label',
      data: LABELS.filter((l) => l.name === current),
      getPosition: (d) => d.position,
      getText: (d) => d.name.toUpperCase(),
      characterSet: 'auto',
      getSize: 13,
      getColor: [...TINT, 90],
      fontWeight: 600,
      updateTriggers: { getText: current },
    }),
  ]
}
