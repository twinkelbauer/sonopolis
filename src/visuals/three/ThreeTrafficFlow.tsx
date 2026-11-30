import { useControls } from 'leva'
import { useEffect, useRef } from 'react'
import { useMap } from 'react-map-gl/maplibre'
import { createTrafficFlowLayer, type TrafficFlowSettings } from './TrafficFlowLayer'

/** Mounts the three.js traffic flow streaks as a MapLibre custom layer, below the map labels. */
export function ThreeTrafficFlow() {
  const { current: ref } = useMap()
  const settings = useRef<TrafficFlowSettings>({ enabled: true, brightness: 0.6 }).current
  const { trafficFlow, flowBrightness } = useControls('map', {
    trafficFlow: true,
    flowBrightness: { value: 0.6, min: 0, max: 3, step: 0.05 },
  })
  settings.enabled = trafficFlow
  settings.brightness = flowBrightness

  useEffect(() => {
    const map = ref?.getMap()
    if (!map) return
    const layer = createTrafficFlowLayer(settings)
    const add = () => {
      if (map.getLayer(layer.id)) return
      const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id
      map.addLayer(layer, firstLabel)
    }
    if (map.isStyleLoaded()) add()
    else map.once('load', add)
    return () => {
      map.off('load', add)
      if (map.getStyle() && map.getLayer(layer.id)) map.removeLayer(layer.id)
    }
  }, [ref, settings])

  // Toggling rebuilds the roads (the layer skips building while disabled).
  useEffect(() => {
    const map = ref?.getMap()
    map?.fire('moveend')
    map?.triggerRepaint()
  }, [ref, trafficFlow, flowBrightness])

  return null
}
