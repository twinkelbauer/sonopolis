import 'maplibre-gl/dist/maplibre-gl.css'
import { useRef } from 'react'
import MapGL, { type MapRef } from 'react-map-gl/maplibre'
import { BASEMAP_STYLE, INITIAL_VIEW } from './config'
import { DeckOverlay } from './DeckOverlay'
import { useViewportReporter } from './useViewportReporter'

/** Full-screen dark map of Hamburg. deck.gl layers from layers/index.ts are drawn on top via DeckOverlay. */
export function MapView() {
  const mapRef = useRef<MapRef>(null)
  const { onLoad, onMoveEnd } = useViewportReporter(mapRef)

  return (
    <MapGL
      ref={mapRef}
      initialViewState={INITIAL_VIEW}
      mapStyle={BASEMAP_STYLE}
      style={{ position: 'fixed', inset: 0 }}
      minZoom={10}
      maxZoom={19}
      maxPitch={60}
      attributionControl={{ compact: true }}
      onLoad={onLoad}
      onMoveEnd={onMoveEnd}
    >
      <DeckOverlay />
    </MapGL>
  )
}
