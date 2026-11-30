import { useControls } from 'leva'
import { useEffect, useRef } from 'react'
import { useMap } from 'react-map-gl/maplibre'
import { createSignalGlowLayer, type SignalGlowSettings } from './SignalGlowLayer'

/** Mounts the three.js close-up signal glow as a MapLibre custom layer on top of the map. */
export function ThreeSignalGlow() {
  const { current: ref } = useMap()
  const settings = useRef<SignalGlowSettings>({ scale: 1 }).current
  const { closeUpGlow } = useControls('map', { closeUpGlow: { value: 1, min: 0.3, max: 3, step: 0.05 } })
  settings.scale = closeUpGlow

  useEffect(() => {
    const map = ref?.getMap()
    if (!map) return
    const layer = createSignalGlowLayer(settings)
    const add = () => {
      if (!map.getLayer(layer.id)) map.addLayer(layer)
    }
    if (map.isStyleLoaded()) add()
    else map.once('load', add)
    return () => {
      map.off('load', add)
      if (map.getStyle() && map.getLayer(layer.id)) map.removeLayer(layer.id)
    }
  }, [ref, settings])

  useEffect(() => ref?.getMap().triggerRepaint(), [ref, closeUpGlow])

  return null
}
