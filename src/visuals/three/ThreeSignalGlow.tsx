import { useControls } from 'leva'
import { useEffect, useRef } from 'react'
import { useMap } from 'react-map-gl/maplibre'
import { createSignalGlowLayer, type SignalGlowSettings } from './SignalGlowLayer'

/** Mounts the three.js close-up signal glow as a MapLibre custom layer on top of the map. */
export function ThreeSignalGlow() {
  const { current: ref } = useMap()
  const settings = useRef<SignalGlowSettings>({ scale: 1, streak: 2.5, intensity: 0.35 }).current
  const { closeUpGlow, glowIntensity, streaks } = useControls('map', {
    closeUpGlow: { value: 1, min: 0.3, max: 3, step: 0.05 },
    glowIntensity: { value: 0.35, min: 0, max: 1.5, step: 0.05 },
    streaks: { value: 2.5, min: 1, max: 10, step: 0.25 },
  })
  settings.scale = closeUpGlow
  settings.intensity = glowIntensity
  settings.streak = streaks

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

  useEffect(() => ref?.getMap().triggerRepaint(), [ref, closeUpGlow, glowIntensity, streaks])

  return null
}
