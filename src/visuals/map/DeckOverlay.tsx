import { MapboxOverlay } from '@deck.gl/mapbox'
import { useControls } from 'leva'
import { useEffect } from 'react'
import { useControl, useMap } from 'react-map-gl/maplibre'
import { getCarCounters, onCarsChanged } from '../../core/cars'
import { districtView } from '../../core/districts'
import { listening } from '../../core/listening'
import { getTrafficSignals, onSignalsChanged } from '../../core/traffic'
import { DECK_LAYERS } from '../layers'
import type { FrameContext } from './deck'
import { isAnimating, phaseVersion, pulseOf, pulseSettings } from './pulses'

/**
 * deck.gl drawn into MapLibre's own WebGL context (interleaved), so deck layers
 * sit between basemap layers and share its camera. Rebuilds layers only when
 * something changed: pulses fading, phases changing, signals loading, or the debug panel.
 */
export function DeckOverlay() {
  const overlay = useControl(
    () =>
      new MapboxOverlay({
        interleaved: true,
        layers: [],
        // StrictMode mounts the overlay twice; both attach to MapLibre's WebGL context asynchronously.
        // Without this, the second attach throws "WebGL context already attached to device" (seen in Firefox).
        deviceProps: { _reuseDevices: true },
      }) as never,
  ) as MapboxOverlay
  const { current: map } = useMap()

  const { pulseDecayMs, glowScale, showCars } = useControls('map', {
    pulseDecayMs: { value: 700, min: 100, max: 3000, step: 50 },
    glowScale: { value: 1, min: 0.3, max: 3, step: 0.05 },
    showCars: true,
  })
  pulseSettings.decayMs = pulseDecayMs

  useEffect(() => {
    let raf = 0
    let frame = 0
    let lastVersion = -1
    let dirty = true

    const offSignals = onSignalsChanged(() => (dirty = true))
    const offCars = onCarsChanged(() => (dirty = true))
    const offListening = listening.subscribe(() => (dirty = true))
    const offDistricts = districtView.subscribe(() => (dirty = true))

    const tick = () => {
      raf = requestAnimationFrame(tick)
      const version = phaseVersion()
      if (!dirty && !isAnimating() && version === lastVersion) return
      dirty = false
      lastVersion = version

      const now = performance.now()
      const ctx: FrameContext = {
        now,
        zoom: map?.getZoom() ?? 15,
        signals: getTrafficSignals(),
        cars: showCars ? getCarCounters() : [],
        pulse: (id) => pulseOf(id, now),
        phaseVersion: version,
        frame: frame++,
        glowScale,
      }
      const layers = DECK_LAYERS.flatMap((make) => make(ctx) ?? [])
      overlay.setProps({ layers })
    }
    raf = requestAnimationFrame(tick)

    // Zoom changes sizes, so redraw while the camera moves.
    const onMove = () => (dirty = true)
    map?.on('move', onMove)

    return () => {
      cancelAnimationFrame(raf)
      offSignals()
      offCars()
      offListening()
      offDistricts()
      map?.off('move', onMove)
    }
  }, [overlay, map, glowScale, showCars])

  return null
}
