import 'maplibre-gl/dist/maplibre-gl.css'
import { useCallback, useEffect, useRef } from 'react'
import MapGL, { type MapRef } from 'react-map-gl/maplibre'
import { onEnter } from '../../core/app'
import { BASEMAP_STYLE, ENTER_ZOOM_MS, ENTER_ZOOM_OFFSET, INITIAL_VIEW } from './config'
import { ThreeSignalGlow } from '../three/ThreeSignalGlow'
import { ThreeTrafficFlow } from '../three/ThreeTrafficFlow'
import { DeckOverlay } from './DeckOverlay'
import { useViewportReporter } from './useViewportReporter'

/** Full-screen dark map of Hamburg. deck.gl layers from layers/index.ts are drawn on top via DeckOverlay. */
export function MapView() {
  const mapRef = useRef<MapRef>(null)
  const { onLoad: reportLoad, onMoveEnd } = useViewportReporter(mapRef)
  const loaded = useRef(false)
  const entered = useRef(false)

  // Small zoom-in when the splash exits; waits for map load if enter comes first.
  const zoomIn = useCallback(() => {
    if (!loaded.current || !entered.current) return
    mapRef.current?.easeTo({
      zoom: INITIAL_VIEW.zoom,
      duration: ENTER_ZOOM_MS,
      easing: (t) => 1 - Math.pow(1 - t, 3),
    })
  }, [])

  useEffect(
    () =>
      onEnter(() => {
        entered.current = true
        zoomIn()
      }),
    [zoomIn],
  )

  const onLoad = useCallback(() => {
    loaded.current = true
    reportLoad()
    zoomIn()
  }, [reportLoad, zoomIn])

  return (
    <MapGL
      ref={mapRef}
      initialViewState={{ ...INITIAL_VIEW, zoom: INITIAL_VIEW.zoom - ENTER_ZOOM_OFFSET }}
      mapStyle={BASEMAP_STYLE}
      style={{ position: 'fixed', inset: 0 }}
      minZoom={10}
      maxZoom={19}
      maxPitch={60}
      attributionControl={{ compact: true }}
      onLoad={onLoad}
      onMoveEnd={onMoveEnd}
    >
      <ThreeTrafficFlow />
      <DeckOverlay />
      <ThreeSignalGlow />
    </MapGL>
  )
}
