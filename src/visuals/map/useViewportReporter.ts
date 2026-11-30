import { useCallback, useEffect, useRef } from 'react'
import type { MapRef } from 'react-map-gl/maplibre'
import { getTrafficSignals, onSignalsChanged } from '../../core/traffic'
import { MAX_AUDIBLE, MIN_SOUND_ZOOM, setProjector, viewport, type Bounds } from '../../core/viewport'
import { VIEWPORT_DEBOUNCE_MS } from './config'

/**
 * Publishes what the map shows to the core viewport store (bounds, zoom, visible signal ids)
 * and registers the screen projector. Returns a handler for the map's onMoveEnd.
 */
export function useViewportReporter(mapRef: React.RefObject<MapRef | null>) {
  const timer = useRef<number | undefined>(undefined)

  const report = useCallback(() => {
    const map = mapRef.current
    if (!map) return
    const b = map.getBounds()
    const bounds: Bounds = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]
    const [w, s, e, n] = bounds
    // A few thousand points at most: a linear bbox check is plenty.
    const visibleIds = getTrafficSignals()
      .filter((sig) => sig.lon >= w && sig.lon <= e && sig.lat >= s && sig.lat <= n)
      .map((sig) => sig.id)
    const zoom = map.getZoom()
    const c = map.getCenter()
    viewport.setState({
      bounds,
      zoom,
      center: [c.lng, c.lat],
      visibleIds,
      audible: zoom >= MIN_SOUND_ZOOM && visibleIds.length > 0 && visibleIds.length <= MAX_AUDIBLE,
    })
  }, [mapRef])

  const scheduleReport = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(report, VIEWPORT_DEBOUNCE_MS)
  }, [report])

  // Re-report when the set of known signals changes (e.g. data finished loading).
  useEffect(() => onSignalsChanged(scheduleReport), [scheduleReport])

  const onLoad = useCallback(() => {
    const map = mapRef.current
    if (!map) return
    setProjector((lon, lat) => {
      const p = map.project([lon, lat])
      const el = map.getContainer()
      return { x: p.x, y: p.y, width: el.clientWidth, height: el.clientHeight }
    })
    report()
  }, [mapRef, report])

  useEffect(() => () => setProjector(null), [])

  return { onLoad, onMoveEnd: scheduleReport }
}
