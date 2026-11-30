import 'maplibre-gl/dist/maplibre-gl.css'
import './worker'
import { useRef } from 'react'
import MapGL, { type MapRef } from 'react-map-gl/maplibre'
import { LAYERS } from '../layers'
import { BASEMAP_STYLE, INITIAL_VIEW } from './config'
import { useViewportReporter } from './useViewportReporter'

/** Full-screen dark map of Hamburg. Layers from layers/index.tsx are rendered inside it. */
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
      dragRotate={false}
      pitchWithRotate={false}
      attributionControl={{ compact: true }}
      onLoad={onLoad}
      onMoveEnd={onMoveEnd}
    >
      {LAYERS.map((Layer, i) => (
        <Layer key={i} />
      ))}
    </MapGL>
  )
}
