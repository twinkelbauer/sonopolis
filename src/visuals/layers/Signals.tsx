import { useControls } from 'leva'
import type { FeatureCollection, Point } from 'geojson'
import type { ExpressionSpecification } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { Layer, Source, useMap, type LayerProps } from 'react-map-gl/maplibre'
import { getTrafficSignals, onPhaseChange, onSignalsChanged, type Phase } from '../../core/traffic'
import { PHASE_COLORS, SIGNALS_SOURCE } from '../map/config'

/**
 * Traffic signals as glowing points.
 * Color comes from feature-state `phase` (falls back to the GeoJSON property),
 * a pulse on every phase change is driven by feature-state `pulse` (1 -> 0).
 */

const pulse: ExpressionSpecification = ['coalesce', ['feature-state', 'pulse'], 0]
const phaseColor: ExpressionSpecification = [
  'match',
  ['coalesce', ['feature-state', 'phase'], ['get', 'phase']],
  ...(Object.entries(PHASE_COLORS).flat() as [string, string]),
  PHASE_COLORS.unknown,
] as unknown as ExpressionSpecification

const haloLayer: LayerProps = {
  id: 'signals-halo',
  type: 'circle',
  paint: {
    'circle-color': phaseColor,
    'circle-blur': 1,
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, ['+', 4, ['*', 10, pulse]], 18, ['+', 16, ['*', 40, pulse]]],
    'circle-opacity': ['+', 0.2, ['*', 0.7, pulse]],
  },
}

const coreLayer: LayerProps = {
  id: 'signals-core',
  type: 'circle',
  paint: {
    'circle-color': phaseColor,
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 1.5, 18, ['+', 4, ['*', 3, pulse]]],
    // Dim below the sound zoom so the overview shows where data exists without shouting.
    'circle-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0.4, 14, 0.95],
  },
}

const subscribeSignals = (cb: () => void) => onSignalsChanged(cb)

export function Signals() {
  const { current: mapRef } = useMap()
  const signals = useSyncExternalStore(subscribeSignals, getTrafficSignals)
  const { pulseDecayMs } = useControls('map', { pulseDecayMs: { value: 600, min: 100, max: 3000, step: 50 } })
  const decay = useRef(pulseDecayMs)
  decay.current = pulseDecayMs

  const data = useMemo<FeatureCollection<Point>>(
    () => ({
      type: 'FeatureCollection',
      features: signals.map((s) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: { id: s.id, kind: s.kind, phase: s.phase },
      })),
    }),
    [signals],
  )

  // Phase changes -> color + pulse, decayed in one rAF loop that only touches pulsing features.
  useEffect(() => {
    if (!mapRef) return
    const map = mapRef.getMap()
    const active = new Map<string, number>()
    let raf = 0
    let last = performance.now()

    const setState = (id: string, state: { phase?: Phase; pulse?: number }) => {
      if (map.getSource(SIGNALS_SOURCE)) map.setFeatureState({ source: SIGNALS_SOURCE, id }, state)
    }

    const tick = (now: number) => {
      const k = Math.exp(-(now - last) / decay.current)
      last = now
      for (const [id, v] of active) {
        const next = v * k
        if (next < 0.01) {
          active.delete(id)
          setState(id, { pulse: 0 })
        } else {
          active.set(id, next)
          setState(id, { pulse: next })
        }
      }
      raf = active.size ? requestAnimationFrame(tick) : 0
    }

    const off = onPhaseChange((e) => {
      active.set(e.id, 1)
      setState(e.id, { phase: e.phase, pulse: 1 })
      if (!raf) {
        last = performance.now()
        raf = requestAnimationFrame(tick)
      }
    })

    return () => {
      off()
      cancelAnimationFrame(raf)
    }
  }, [mapRef])

  return (
    <Source id={SIGNALS_SOURCE} type="geojson" data={data} promoteId="id">
      <Layer {...haloLayer} />
      <Layer {...coreLayer} />
    </Source>
  )
}
