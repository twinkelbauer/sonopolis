import { useEffect } from 'react'
import { shouldUseFakeTraffic, startFakeTraffic } from './dev/fakeTraffic'
import { MapView } from './map/MapView'

/** Visuals entry point: the map is the instrument. */
export function Scene() {
  useEffect(() => {
    if (shouldUseFakeTraffic()) startFakeTraffic()
  }, [])
  return <MapView />
}
