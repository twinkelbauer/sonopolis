import { useEffect } from 'react'
import { startFakeCars } from './dev/fakeCars'
import { shouldUseFakeTraffic, startFakeTraffic } from './dev/fakeTraffic'
import { MapView } from './map/MapView'

/** Visuals entry point: the map is the instrument. */
export function Scene() {
  useEffect(() => {
    if (shouldUseFakeTraffic()) {
      startFakeTraffic()
      startFakeCars()
    }
  }, [])
  return <MapView />
}
